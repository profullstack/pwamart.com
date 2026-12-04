import { promoBlock } from '@profullstack/cross-promo';
import {
  isDue,
  isSuppressingEvent,
  issueKey,
  makeToken,
  rankListings,
  renderDigest,
  resendLastEvent,
  sendBatches,
  unsubscribeHeaders,
  weekWindow,
} from '@profullstack/weekly-digest';
import { db } from '@pwamart/db';
import { config } from './config.js';
import { send } from './mail.js';
import { excluded, outreachConfig, ownerTargets } from './outreach.js';

const BATCH = 60;
const LISTING_LIMIT = 10;

const lower = (value) => String(value ?? '').trim().toLowerCase();
const asRows = (value) => (typeof value === 'string' ? JSON.parse(value) : value ?? []);
const dateLabel = (since, until) => {
  const fmt = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
  return `${fmt.format(new Date(since))}–${fmt.format(new Date(until))}`;
};

/** Existing registered users and listing contacts become digest recipients once. */
export async function syncSubscribers(sql = db()) {
  const candidates = await sql`
    select lower(email) as email from users where email is not null and not is_admin
    union
    select lower(contact_email) as email from publishers where contact_email is not null
  `;
  const emails = [...new Set(candidates.map((row) => lower(row.email)).filter((email) => !excluded(email)))];
  if (!emails.length) return 0;
  const optOutRows = await sql`
    select lower(email) as email from outreach_recipients where opted_out_at is not null
    union
    select lower(email) as email from newsletter_subscribers where unsubscribed_at is not null
  `;
  const optedOut = new Set(optOutRows.map((row) => lower(row.email)));
  const inserts = emails.map((email) => ({
    email,
    token: makeToken(),
    status: optedOut.has(email) ? 'unsubscribed' : 'subscribed',
    source: 'account_or_owner',
  }));
  let added = 0;
  for (let i = 0; i < inserts.length; i += 500) {
    const rows = await sql`
      insert into weekly_digest_subscribers ${sql(inserts.slice(i, i + 500))}
      on conflict ((lower(email))) do nothing
      returning id
    `;
    added += rows.length;
  }
  return added;
}

async function allListingSignals(sql, since, until) {
  return sql`
    with
      installs as (
        select app_id, count(*)::int as n from app_installs
        where created_at >= ${since} and created_at < ${until} group by app_id
      ),
      votes as (
        select app_id, count(*)::int as n from app_votes
        where created_at >= ${since} and created_at < ${until} group by app_id
      ),
      comments as (
        select app_id, count(*)::int as n from app_comments
        where created_at >= ${since} and created_at < ${until} and deleted_at is null group by app_id
      ),
      reviews as (
        select app_id, count(*)::int as n from reviews
        where created_at >= ${since} and created_at < ${until} group by app_id
      )
    select a.id::text as id, a.slug, a.name as title, a.summary as tagline, a.category,
           a.icon_url as logo, a.status::text as status, a.published_at,
           coalesce(i.n, 0)::int as installs, coalesce(v.n, 0)::int as votes,
           coalesce(c.n, 0)::int as comments, coalesce(r.n, 0)::int as reviews,
           (a.published_at >= ${since} and a.published_at < ${until}) as is_new
    from apps a
    left join installs i on i.app_id = a.id
    left join votes v on v.app_id = a.id
    left join comments c on c.app_id = a.id
    left join reviews r on r.app_id = a.id
    where a.status in ('published', 'draft') and a.category <> 'adult'
    order by a.name
  `;
}

async function listingOwners(sql) {
  return sql`
    select distinct lower(u.email) as email, a.id::text as app_id,
           false as claimable, p.slug as publisher_slug
    from users u
    join org_members m on m.user_id = u.id and m.role in ('owner', 'admin')
    join publishers p on p.org_id = m.org_id and not p.claimable
    join apps a on a.publisher_id = p.id and a.status in ('published', 'draft') and a.category <> 'adult'
    where not u.is_admin
    union
    select distinct lower(p.contact_email) as email, a.id::text as app_id,
           true as claimable, p.slug as publisher_slug
    from publishers p
    join apps a on a.publisher_id = p.id and a.status in ('published', 'draft') and a.category <> 'adult'
    where p.claimable and p.contact_email is not null
  `;
}

function ownerNotes(owner) {
  if (!owner) return '';
  const notes = [];
  if (owner.comments?.length) notes.push(`${owner.comments.reduce((sum, row) => sum + row.count, 0)} unanswered comments are waiting in your console.`);
  if (owner.badge?.length) notes.push(`Add the pwamart badge to ${owner.badge.slice(0, 2).map((row) => row.name).join(' and ')} to verify those listings.`);
  if (owner.drafts?.length) notes.push(`${owner.drafts.length} draft listing${owner.drafts.length === 1 ? ' is' : 's are'} waiting to be verified and published.`);
  if (owner.profile?.length) notes.push(`Complete the profile for ${owner.profile[0].name} in your console.`);
  if (owner.credits) notes.push(`You have ${owner.credits} free Featured week${owner.credits === 1 ? '' : 's'} available.`);
  return notes.slice(0, 3).join(' ');
}

function buildOwned(email, rows, signalsById, ownerByEmail, siteUrl) {
  return rows
    .filter((row) => row.email === email && signalsById.has(row.app_id))
    .map((row, index) => {
      const listing = signalsById.get(row.app_id);
      const claimUrl = `${siteUrl}/console/claim/${encodeURIComponent(row.publisher_slug)}`;
      const manageUrl = `${siteUrl}/console/apps/${encodeURIComponent(listing.slug)}`;
      const claimable = row.claimable;
      return {
        title: listing.title,
        url: claimable ? claimUrl : manageUrl,
        statusLabel: claimable ? 'Claim your listing' : listing.status === 'published' ? 'Live' : 'Draft',
        statusTone: claimable ? 'hidden' : listing.status === 'published' ? 'live' : 'review',
        installs: listing.installs,
        votes: listing.votes,
        comments: listing.comments,
        reviews: listing.reviews,
        note: index === 0 ? (claimable ? 'Claim this listing to manage it.' : ownerNotes(ownerByEmail.get(email))) : '',
        cta: { label: claimable ? 'Claim listing' : 'Manage listing', url: claimable ? claimUrl : manageUrl },
      };
    });
}

export function buildDigestMessage({ email, token, issue, top, owned = [], promo = {}, siteUrl = config.siteUrl, postal = outreachConfig.postal }) {
  const unsubscribe = `${siteUrl}/digest/unsubscribe?t=${encodeURIComponent(token)}`;
  const preferences = `${siteUrl}/digest/preferences?t=${encodeURIComponent(token)}`;
  const rendered = renderDigest({
    site: { name: 'pwamart', url: siteUrl, accent: '#e2582f' },
    issue: { key: issue.issue_key, dateLabel: dateLabel(issue.since_at, issue.until_at) },
    top,
    owned,
    promo,
    links: { unsubscribe, preferences, browse: `${siteUrl}/apps` },
    reason: 'You get this because you have a pwamart account or a listing here.',
    postal,
  });
  return {
    to: email,
    ...rendered,
    headers: unsubscribeHeaders({ url: unsubscribe }),
  };
}

async function ensureIssue(sql, now) {
  const key = issueKey(now);
  const window = weekWindow(now);
  await sql`
    insert into weekly_digest_issues (issue_key, since_at, until_at)
    values (${key}, ${window.since}, ${window.until})
    on conflict (issue_key) do nothing
  `;
  let [issue] = await sql.unsafe('select * from weekly_digest_issues where issue_key = $1', [key]);
  if (!issue.listings || !asRows(issue.listings).length) {
    const signals = await allListingSignals(sql, issue.since_at, issue.until_at);
    const top = rankListings(signals.filter((row) => row.status === 'published'), { limit: LISTING_LIMIT });
    if (!top.length) return { issue, top: [] };
    [issue] = await sql`
      update weekly_digest_issues
      set listings = ${sql.json(top)}, status = 'sending'
      where issue_key = ${key} and status = 'open'
      returning *
    `;
    if (!issue) [issue] = await sql.unsafe('select * from weekly_digest_issues where issue_key = $1', [key]);
  }
  return { issue, top: asRows(issue.listings) };
}

/** Prepare and freeze this week's ranking once real weekly signals exist. */
async function prepareDigest(sql = db(), now = new Date()) {
  if (!isDue(now)) return null;
  await syncSubscribers(sql);
  return ensureIssue(sql, now);
}

/** One bounded batch per daemon turn; the issue and recipient claims are idempotent. */
export async function runWeeklyDigest({ sql = db(), now = new Date(), batch = BATCH, sendFn = send } = {}) {
  const prepared = await prepareDigest(sql, now);
  if (!prepared || !prepared.top.length || prepared.issue.status === 'sent') {
    return { sent: 0, failed: 0, waiting: !prepared || !prepared.top.length };
  }
  const { issue, top } = prepared;
  const due = await sql`
    select s.id, lower(s.email) as email, s.token
    from weekly_digest_subscribers s
    where s.status = 'subscribed'
      and not exists (
        select 1 from outreach_sends o
        where lower(o.email) = lower(s.email) and o.sent_at > now() - interval '156 hours'
      )
      and not exists (
        select 1 from weekly_digest_deliveries d
        where d.issue_key = ${issue.issue_key} and d.subscriber_id = s.id
      )
    order by s.created_at, s.id
    limit ${Math.min(Math.max(Number(batch) || BATCH, 1), 200)}
  `;
  if (!due.length) {
    await sql.unsafe("update weekly_digest_issues set status = 'sent', sent_at = coalesce(sent_at, now()) where issue_key = $1", [issue.issue_key]);
    return { sent: 0, failed: 0, waiting: false };
  }

  const signals = await allListingSignals(sql, issue.since_at, issue.until_at);
  const signalsById = new Map(signals.map((row) => [row.id, row]));
  const [listingOwnerRows, ownerContexts] = await Promise.all([listingOwners(sql), ownerTargets(sql)]);
  const messages = [];
  const claims = [];
  for (const recipient of due) {
    const [claim] = await sql`
      insert into weekly_digest_deliveries (issue_key, subscriber_id, status)
      values (${issue.issue_key}, ${recipient.id}, 'sending')
      on conflict do nothing
      returning subscriber_id
    `;
    if (!claim) continue;
    claims.push(recipient);
    const promo = await promoBlock({ site: 'pwamart.com', audience: 'makers', seed: recipient.email }).catch(() => ({}));
    messages.push(buildDigestMessage({
      email: recipient.email,
      token: recipient.token,
      issue,
      top,
      owned: buildOwned(recipient.email, listingOwnerRows, signalsById, ownerContexts, config.siteUrl),
      promo,
    }));
  }

  const results = await sendBatches(messages, {
    send: sendFn,
    batchSize: 5,
    concurrency: 1,
    pauseMs: 600,
  });
  let sent = 0;
  let failed = 0;
  for (let i = 0; i < results.length; i++) {
    const result = results[i];
    const recipient = claims[i];
    if (result.error) {
      failed++;
      await sql`
        update weekly_digest_deliveries set status = 'failed', error = ${result.error}
        where issue_key = ${issue.issue_key} and subscriber_id = ${recipient.id}
      `;
      continue;
    }
    sent++;
    await sql`
      update weekly_digest_deliveries
      set status = 'sent', provider_id = ${result.id}, sent_at = now()
      where issue_key = ${issue.issue_key} and subscriber_id = ${recipient.id}
    `;
    await sql`
      insert into outreach_sends (email, kinds, subject)
      values (${recipient.email}, ${['weekly_digest']}::text[], ${messages[i].subject})
    `;
  }
  const [{ remaining }] = await sql`
    select count(*)::int as remaining
    from weekly_digest_subscribers s
    where s.status = 'subscribed'
      and not exists (
        select 1 from weekly_digest_deliveries d
        where d.issue_key = ${issue.issue_key} and d.subscriber_id = s.id
      )
  `;
  if (!remaining) {
    await sql.unsafe("update weekly_digest_issues set status = 'sent', sent_at = coalesce(sent_at, now()) where issue_key = $1", [issue.issue_key]);
  }
  return { sent, failed, waiting: false, remaining };
}

/** Resend event sweep: bounced or complained addresses are suppressed permanently. */
export async function sweepWeeklyDigestBounces({ sql = db(), apiKey = config.mail.resendKey, limit = 100 } = {}) {
  if (!apiKey) return { checked: 0, suppressed: 0 };
  const due = await sql`
    select d.issue_key, d.subscriber_id, d.provider_id
    from weekly_digest_deliveries d
    where d.status = 'sent' and d.provider_id is not null and d.provider_checked_at is null
      and d.sent_at < now() - interval '24 hours'
    order by d.sent_at
    limit ${Math.min(Math.max(Number(limit) || 100, 1), 200)}
  `;
  let suppressed = 0;
  let checked = 0;
  for (const delivery of due) {
    const event = await resendLastEvent(delivery.provider_id, { apiKey });
    if (!event) continue;
    checked++;
    if (isSuppressingEvent(event)) {
      await sql.unsafe("update weekly_digest_subscribers set status = 'suppressed', updated_at = now() where id = $1", [delivery.subscriber_id]);
      suppressed++;
    }
    await sql`
      update weekly_digest_deliveries set provider_checked_at = now()
      where issue_key = ${delivery.issue_key} and subscriber_id = ${delivery.subscriber_id}
    `;
  }
  return { checked, suppressed };
}

export async function subscriberByToken(token, sql = db()) {
  if (!token) return null;
  const [row] = await sql.unsafe('select email, status from weekly_digest_subscribers where token = $1', [String(token)]);
  return row ?? null;
}

export async function setWeeklyDigestPreference(token, enabled, sql = db()) {
  if (!token) return null;
  const status = enabled ? 'subscribed' : 'unsubscribed';
  const [row] = await sql`
    update weekly_digest_subscribers
    set status = ${status}, updated_at = now()
    where token = ${String(token)}
    returning email, status
  `;
  if (row && !enabled) {
    await sql`
      insert into outreach_recipients (email, token, opted_out_at)
      values (lower(${row.email}), ${makeToken()}, now())
      on conflict (email) do update set opted_out_at = coalesce(outreach_recipients.opted_out_at, now())
    `;
  }
  return row ?? null;
}

/** A production-only test entry point used by the deploy host's existing mail transport. */
export async function sendTestDigest({ email = 'riotcoder@profullstack.com', sql = db(), sendFn = send, now = new Date() } = {}) {
  email = lower(email);
  if (email !== 'riotcoder@profullstack.com') throw new Error('weekly digest preview is restricted to riotcoder@profullstack.com');
  const prepared = await prepareDigest(sql, now);
  if (!prepared?.top.length) throw new Error('no real weekly listing signals are available yet');
  const [subscriber] = await sql`
    insert into weekly_digest_subscribers (email, token, status, source)
    values (${email}, ${makeToken()}, 'unsubscribed', 'test_preview')
    on conflict ((lower(email))) do update set status = 'unsubscribed', updated_at = now()
    returning token
  `;
  const recipient = { email, token: subscriber.token };
  const promo = await promoBlock({ site: 'pwamart.com', audience: 'makers', seed: recipient.email }).catch(() => ({}));
  const message = buildDigestMessage({ ...recipient, issue: prepared.issue, top: prepared.top, promo });
  const result = await sendFn(message);
  return { to: recipient.email, id: typeof result === 'string' ? result : result?.id ?? null, subject: message.subject };
}
