import { createHash, createHmac, randomBytes } from 'node:crypto';
import { configured, db } from '@pwamart/db';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { config } from './config.js';

/**
 * CrawlProof Conversions, the merchant side.
 *
 *   visit      crawlproof.com/go/<code> sends a visitor here with ?cp_ref=<token>. We
 *              trade it, server to server, for a referral id, keep that under a random
 *              cookie, and redirect to the clean address before any page or script runs.
 *   checkout   the signed-in buyer is tied to the referral and the order is written down
 *              before they leave for CoinPay.
 *   webhook    CoinPay's verified webhook queues settled and fulfilled in the same
 *              transaction as the grant; the daemon sends them.
 *
 * The one rule: none of this may stop, slow or change a sale. CrawlProof being down
 * means an event goes out later, or a visitor is not credited to anybody. Without
 * CONVERSIONS_MERCHANT_SECRET nothing here runs at all.
 */
export const COOKIE = 'pm_cv';
const MERCHANT = 'pwamart';
const secret = () => process.env.CONVERSIONS_MERCHANT_SECRET ?? '';
export const enabled = () => secret().length >= 32 && configured();

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** One inbox, one buyer: case, +tags and Gmail dots do not make a new customer. Same rule as CrawlProof's. */
export function customerKey(email) {
  const [local = '', domain = ''] = String(email).trim().toLowerCase().split('@');
  const host = domain === 'googlemail.com' ? 'gmail.com' : domain;
  const base = local.split('+')[0];
  return createHash('sha256').update(`${host === 'gmail.com' ? base.replace(/\./g, '') : base}@${host}`).digest('hex');
}

async function post(path, payload, timeout = 3000) {
  const body = JSON.stringify(payload);
  const t = String(Math.floor(Date.now() / 1000));
  const v1 = createHmac('sha256', secret()).update(`${t}.${MERCHANT}.${body}`).digest('hex');
  const res = await fetch(`${config.crawlproof.apiUrl}/api/conversions/${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-conversions-merchant': MERCHANT, 'x-conversions-signature': `t=${t},v1=${v1}` },
    body,
    signal: AbortSignal.timeout(timeout),
  });
  if (!res.ok) throw Object.assign(new Error(`conversions ${path}: ${res.status}`), { status: res.status });
  return res.json();
}

/** Keep a referral for this browser, and hand the id of our row to its cookie. */
async function remember(c, { referralId, expiresAt }) {
  const id = randomBytes(24).toString('base64url');
  await db()`insert into conversion_visits (id, referral_id, expires_at) values (${id}, ${referralId}, ${expiresAt})`;
  setCookie(c, COOKIE, id, { path: '/', httpOnly: true, sameSite: 'Lax', secure: config.isProd, expires: new Date(expiresAt) });
}

/** ?cp_ref=<token> on any page: trade it, then redirect to the same address without it. */
export async function referralVisit(c, next) {
  const token = c.req.query('cp_ref');
  if (token === undefined || c.req.method !== 'GET') return next();
  // The first referral a browser followed is the one that counts.
  if (enabled() && /^[A-Za-z0-9_-]{32}$/.test(token) && !getCookie(c, COOKIE)) {
    try {
      const r = await post('exchange', { token });
      if (r.referralId) await remember(c, r);
    } catch (err) {
      console.error(`[conversions] exchange: ${err.message}`);
    }
  }
  const url = new URL(c.req.url);
  url.searchParams.delete('cp_ref');
  c.header('cache-control', 'no-store');
  c.header('referrer-policy', 'no-referrer');
  return c.redirect(url.pathname.replace(/^\/{2,}/, '/') + url.search, 303);
}

/** A referral code somebody typed, before they pay. */
export async function useCode(c, code) {
  if (!enabled()) return { ok: false, status: 503, error: 'Referral codes are not switched on yet.' };
  if (!/^[A-Za-z0-9]{10,32}$/.test(String(code ?? ''))) return { ok: false, status: 400, error: 'That does not look like a referral code.' };
  try {
    const r = await post('exchange', { code });
    if (!r.referralId) return { ok: false, status: 404, error: 'That code is not active here.' };
    await remember(c, r);
    return { ok: true };
  } catch {
    return { ok: false, status: 503, error: 'Could not check the code. You can still buy without it.' };
  }
}

/**
 * How many things this account has paid real money for. Karma weeks are not
 * purchases. This is what makes a "new customer" a fact instead of a new cookie.
 */
async function priorOrders(userId) {
  const [r] = await db()`select count(*)::int as n from payments where user_id = ${userId} and provider = 'coinpay'
    and status in ('paid', 'completed', 'confirmed', 'forwarded', 'succeeded', 'settled')`;
  return r.n;
}

const queue = (sql, payload) =>
  sql`insert into conversion_events (event_id, payload) values (${payload.eventId}, ${sql.json({ schema: 1, merchantId: MERCHANT, source: 'coinpay', ...payload })}) on conflict (event_id) do nothing`;

/** Before checkout opens: who is buying, and whose referral they came through. Never throws. */
export async function beforeCheckout(c, user, decision) {
  if (!enabled()) return null;
  try {
    const prior = await priorOrders(user.id);
    const visitId = getCookie(c, COOKIE);
    const internal = Boolean(user.is_admin);
    let referralId = null;
    const [visit] = visitId ? await db()`select * from conversion_visits where id = ${visitId} and expires_at > now() and (user_id is null or user_id = ${user.id})` : [];
    if (visit) {
      const r = await post('bind', { referralId: visit.referral_id, customerKey: customerKey(user.email), priorOrders: prior, internal }).catch((err) => {
        console.error(`[conversions] bind: ${err.message}`);
        return null;
      });
      // No answer: the order still names the referral, and CrawlProof sorts it out or leaves it.
      referralId = r ? r.referralId : visit.referral_id;
      if (r) await db()`update conversion_visits set user_id = ${user.id}, bound_status = ${r.status}, bound_reason = ${r.reason} where id = ${visit.id}`;
      if (r?.status === 'rejected') deleteCookie(c, COOKIE, { path: '/' });
    }
    return { prior, internal, referralId, decisionId: UUID.test(decision ?? '') ? decision : null };
  } catch (err) {
    console.error(`[conversions] before checkout: ${err.message}`);
    return null;
  }
}

/** Checkout is open: write the order down and queue `created`. Never throws. */
export async function checkoutOpened(facts, { paymentRef, user, product, amountCents }) {
  if (!facts) return;
  try {
    await db().begin(async (tx) => {
      await tx`insert into conversion_orders ${tx({
        payment_ref: paymentRef, user_id: user.id, product, amount_cents: amountCents, referral_id: facts.referralId, decision_id: facts.decisionId, prior_orders: facts.prior, internal: facts.internal,
      })} on conflict do nothing`;
      await queue(tx, { eventId: `${paymentRef}:created`, orderId: paymentRef, status: 'created', ...orderFields(facts, user, product, amountCents) });
    });
  } catch (err) {
    console.error(`[conversions] checkout opened: ${err.message}`);
  }
}
const orderFields = (f, user, product, amountCents) => ({
  customerKey: customerKey(user.email), product, currency: 'USD', eligibleNetMinor: amountCents, priorOrders: f.prior, internal: f.internal,
  ...(f.referralId ? { referralId: f.referralId } : {}), ...(f.decisionId ? { decisionId: f.decisionId } : {}),
});

/**
 * Inside the webhook's transaction, after the grant: the sale and its delivery are
 * queued if and only if they happened. A savepoint keeps a fault here from undoing
 * what the customer bought.
 */
export async function settled(tx, { payment, fulfilled }) {
  if (!enabled()) return;
  await tx.savepoint(async (sp) => {
    const [p] = await sp`select provider_ref, user_id, amount_cents, currency from payments where id = ${payment.id}`;
    const [o] = await sp`select * from conversion_orders where payment_ref = ${p.provider_ref}`;
    const [user] = await sp`select email, is_admin from users where id = ${p.user_id}`;
    // A checkout opened before this existed has no facts: it is a sale, credited to nobody.
    if (!o || !user) return;
    const facts = { prior: o.prior_orders, internal: o.internal, referralId: o.referral_id, decisionId: o.decision_id };
    await queue(sp, { eventId: `${o.payment_ref}:settled`, orderId: o.payment_ref, status: 'settled', ...orderFields(facts, user, o.product, p.amount_cents), currency: String(p.currency).toUpperCase(), occurredAt: new Date(o.created_at).toISOString() });
    if (fulfilled) await queue(sp, { eventId: `${o.payment_ref}:fulfilled`, orderId: o.payment_ref, status: 'fulfilled' });
  }).catch((err) => console.error(`[conversions] settled: ${err.message}`));
}

/** A payment that ended without money, in one safe word. */
export async function failed(ref, status) {
  if (!enabled() || !ref) return;
  const reason = { expired: 'expired', cancelled: 'cancelled', canceled: 'cancelled', underpaid: 'underpaid' }[status] ?? 'unknown';
  try {
    const [o] = await db()`select payment_ref from conversion_orders where payment_ref = ${ref}`;
    if (o) await queue(db(), { eventId: `${ref}:failed:${reason}`, orderId: ref, status: 'failed', reason });
  } catch (err) {
    console.error(`[conversions] failed: ${err.message}`);
  }
}

/** Staff recorded a refund they made in CoinPay. `refundId` is CoinPay's, so twice is once. */
export async function refunded(ref, { refundId, amountCents }) {
  if (!enabled()) return { ok: false, error: 'conversions are not configured' };
  const [o] = await db()`select amount_cents from conversion_orders where payment_ref = ${ref}`;
  if (!o) return { ok: false, error: 'no such order' };
  if (!Number.isInteger(amountCents) || amountCents < 1 || amountCents > o.amount_cents) return { ok: false, error: 'the amount must be whole cents, up to the order total' };
  if (!/^[\w.:-]{1,100}$/.test(String(refundId ?? ''))) return { ok: false, error: 'refund_id is required' };
  const [fresh] = await db()`insert into conversion_events (event_id, payload) values (${`${ref}:refund:${refundId}`}, ${db().json({ schema: 1, merchantId: MERCHANT, source: 'coinpay', eventId: `${ref}:refund:${refundId}`, orderId: ref, status: 'refunded', refundId, refundMinor: amountCents })}) on conflict do nothing returning id`;
  return { ok: true, already: !fresh };
}

/** One daemon turn. Each row is claimed by moving its clock, so two processes never send it together. */
export async function sendEvents(limit = 25) {
  if (!enabled()) return { sent: 0, failed: 0 };
  const sql = db();
  const rows = await sql`update conversion_events set attempts = attempts + 1, next_at = now() + least(interval '6 hours', interval '30 seconds' * power(2, least(attempts, 10)))
    where id in (select id from conversion_events where sent_at is null and next_at <= now() order by id limit ${limit} for update skip locked) returning id, payload`;
  const out = { sent: 0, failed: 0 };
  for (const r of rows.sort((a, b) => Number(a.id) - Number(b.id))) {
    try {
      await post('orders', r.payload, 10_000);
      await sql`update conversion_events set sent_at = now(), error = null where id = ${r.id}`;
      out.sent++;
    } catch (err) {
      await sql`update conversion_events set error = ${String(err.message).slice(0, 200)} where id = ${r.id}`;
      out.failed++;
    }
  }
  await sql`delete from conversion_visits where expires_at < now() - interval '7 days'`;
  return out;
}
