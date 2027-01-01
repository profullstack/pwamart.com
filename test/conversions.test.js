/**
 * The CrawlProof Conversions adapter, against a real Postgres (DATABASE_URL) and a fake
 * CrawlProof and CoinPay. What matters most is at the bottom: a sale must go through
 * unchanged whatever this does.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test';
import { createHmac, randomUUID } from 'node:crypto';

const HAS_DB = Boolean(process.env.DATABASE_URL);
const d = HAS_DB ? describe : describe.skip;
const SECRET = 'm'.repeat(64);

d('CrawlProof Conversions', () => {
  let app, auth, db, cv, close, realFetch;
  const world = { calls: [], sessions: [], mode: 'up', bind: null };

  beforeAll(async () => {
    Object.assign(process.env, { SITE_URL: 'http://localhost:3999', COINPAY_API_KEY: 'test', COINPAY_BUSINESS_ID: 'biz', COINPAY_WEBHOOK_SECRET: 'whsec_test', CONVERSIONS_MERCHANT_SECRET: SECRET, CRAWLPROOF_API_URL: 'https://crawlproof.test', ADMIN_EMAILS: 'staff@example.test' });
    ({ db, close } = await import('../packages/db/src/index.js'));
    await db().unsafe('drop schema public cascade; create schema public;');
    await (await import('../packages/db/src/migrate.js')).migrate({ log: () => {} });
    const { configurePayments } = await import('../packages/payments/src/index.js');
    const { config } = await import('../apps/web/src/config.js');
    configurePayments({ sql: db(), coinpay: config.coinpay, siteUrl: config.siteUrl });
    app = (await import('../apps/web/src/app.js')).app;
    auth = await import('../apps/web/src/auth.js');
    cv = await import('../apps/web/src/conversions.js');
    realFetch = globalThis.fetch;
    globalThis.fetch = async (url, init) => {
      const u = new URL(String(url));
      if (u.hostname === 'crawlproof.test') {
        if (world.mode === 'down') throw new TypeError('fetch failed');
        const [t, v1] = init.headers['x-conversions-signature'].split(',').map((x) => x.split('=')[1]);
        expect(createHmac('sha256', SECRET).update(`${t}.pwamart.${init.body}`).digest('hex')).toBe(v1);
        const call = { path: u.pathname, body: JSON.parse(init.body) };
        world.calls.push(call);
        if (world.mode === 500) return new Response('{}', { status: 500 });
        if (u.pathname.endsWith('/exchange')) return Response.json(call.body.token === 'x'.repeat(32) || call.body.code === 'DEADCODE99' ? { referralId: null, reason: 'token_used' } : { referralId: world.referral, reason: 'ok', expiresAt: new Date(Date.now() + 30 * 864e5).toISOString() });
        if (u.pathname.endsWith('/bind')) return Response.json(world.bind ?? { referralId: call.body.referralId, status: 'reserved', reason: null });
        return Response.json({ ok: true, result: 'created' });
      }
      if (u.hostname === 'coinpayportal.com') {
        const id = `cs_${randomUUID().replaceAll('-', '')}`;
        world.sessions.push({ id, body: JSON.parse(init.body) });
        return Response.json({ id, url: `https://coinpayportal.com/checkout/${id}` });
      }
      return realFetch(url, init);
    };
  }, 60_000);
  afterAll(async () => {
    if (realFetch) globalThis.fetch = realFetch;
    delete process.env.CONVERSIONS_MERCHANT_SECRET;
    await close?.();
  });
  beforeEach(async () => {
    Object.assign(world, { calls: [], mode: 'up', bind: null, referral: randomUUID() });
    await db()`delete from conversion_events`;
  });

  async function seller(name) {
    const user = await auth.findOrCreateUser(`${name}-${randomUUID().slice(0, 6)}@example.test`);
    const { key } = await auth.createApiKey({ userId: user.id });
    const call = async (method, path, body, cookie) => {
      const res = await app.request(`/api/v1${path}`, { method, headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json', ...(cookie ? { cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
      return { status: res.status, body: await res.json().catch(() => ({})), cookie: res.headers.get('set-cookie') };
    };
    const slug = `app-${randomUUID().slice(0, 8)}`;
    await call('POST', '/publishers', { name: slug });
    const [pub] = await db()`select id from publishers where slug = ${slug}`;
    await db()`insert into apps (publisher_id, slug, name, url, origin, category, status, verify_token) values (${pub.id}, ${slug}, ${slug}, ${`https://${slug}.test/`}, ${`https://${slug}.test`}, 'productivity', 'published', 'x')`;
    return { user, slug, call };
  }
  const follow = async (path = `/featured?cp_ref=${'a'.repeat(32)}`, headers = {}) => app.request(path, { headers: { 'user-agent': 'Mozilla/5.0 Firefox/150.0', ...headers } });
  const cookieOf = (res) => /pm_cv=[^;]+/.exec(res.headers.get('set-cookie') ?? '')?.[0];
  async function pay(slug, { status = 'confirmed', paymentId = randomUUID() } = {}) {
    const s = world.sessions.at(-1);
    const raw = JSON.stringify({ id: `evt_${paymentId}`, type: `payment.${status}`, data: { payment_id: paymentId, status, checkout_session_id: s.id, metadata: s.body.metadata } });
    const t = Math.floor(Date.now() / 1000);
    const res = await app.request('/webhooks/coinpay', { method: 'POST', headers: { 'x-coinpay-signature': `t=${t},v1=${createHmac('sha256', 'whsec_test').update(`${t}.${raw}`).digest('hex')}` }, body: raw });
    return { ref: s.id, result: (await res.json()).result, status: res.status };
  }
  const queued = async () => (await db()`select payload from conversion_events order by id`).map((r) => r.payload);

  test('a referral token is traded on the server and gone before any page is served', async () => {
    const res = await follow(`/featured?a=1&cp_ref=${'a'.repeat(32)}&b=2`);
    expect(res.status).toBe(303);
    expect(res.headers.get('location')).toBe('/featured?a=1&b=2');
    expect(res.headers.get('set-cookie')).toMatch(/pm_cv=.*HttpOnly.*SameSite=Lax/);
    expect(res.headers.get('set-cookie')).not.toContain(world.referral);
    expect((await follow('/featured?cp_ref=%3Cscript%3E')).headers.get('location')).toBe('/featured');
    expect((await follow(`//evil.test/?cp_ref=${'a'.repeat(32)}`)).headers.get('location')).not.toMatch(/^\/\//);
    expect(cookieOf(await follow(`/featured?cp_ref=${'x'.repeat(32)}`))).toBeUndefined();
  });

  test('$19, referred: the order is written before checkout and reported once, settled and delivered', async () => {
    const s = await seller('buyer');
    const cookie = cookieOf(await follow());
    const decision = randomUUID();
    const r = await s.call('POST', `/apps/${s.slug}/feature`, { decision }, cookie);
    expect(r.status).toBe(200);
    const bind = world.calls.find((c) => c.path.endsWith('/bind')).body;
    expect(bind).toMatchObject({ referralId: world.referral, priorOrders: 0, internal: false });
    expect(JSON.stringify(world.calls)).not.toContain('@example.test');
    const first = await pay(s.slug);
    expect(first.result.granted).toBe(true);
    await pay(s.slug, { status: 'forwarded' });
    await pay(s.slug);
    const e = await queued();
    expect(e.map((x) => x.status)).toEqual(['created', 'settled', 'fulfilled']);
    expect(e[1]).toMatchObject({ schema: 1, merchantId: 'pwamart', orderId: first.ref, product: 'featured_week', currency: 'USD', eligibleNetMinor: 1900, priorOrders: 0, referralId: world.referral, decisionId: decision });
    expect((await cv.sendEvents()).sent).toBe(3);
    expect((await cv.sendEvents()).sent).toBe(0);
    // Their next order says it is not their first.
    await s.call('POST', `/apps/${s.slug}/feature`, {}, cookie);
    await pay(s.slug);
    expect((await queued()).at(-1 - 1)).toMatchObject({ status: 'settled', priorOrders: 1 });
  });

  test('one browser, two people: the second account cannot use the first one\'s referral', async () => {
    const a = await seller('a');
    const b = await seller('b');
    const cookie = cookieOf(await follow());
    await a.call('POST', `/apps/${a.slug}/feature`, {}, cookie);
    world.calls.length = 0;
    await b.call('POST', `/apps/${b.slug}/feature`, {}, cookie);
    expect(world.calls.some((c) => c.path.endsWith('/bind'))).toBe(false);
  });

  test('a refused referral still sells, and is credited to nobody', async () => {
    world.bind = { referralId: null, status: 'rejected', reason: 'self_referral' };
    const s = await seller('self');
    const r = await s.call('POST', `/apps/${s.slug}/feature`, {}, cookieOf(await follow()));
    expect(r.status).toBe(200);
    expect(r.cookie).toMatch(/pm_cv=;/);
    await pay(s.slug);
    expect((await queued())[1].referralId).toBeUndefined();
  });

  test('a typed code works before paying, and a bad one says so', async () => {
    const s = await seller('code');
    expect((await s.call('POST', '/referral', { code: 'nope' })).status).toBe(400);
    expect((await s.call('POST', '/referral', { code: 'DEADCODE99' })).status).toBe(404);
    const ok = await s.call('POST', '/referral', { code: 'GOODCODE2345' });
    expect(ok.status).toBe(200);
    expect(ok.cookie).toContain('pm_cv=');
  });

  test('a failed payment is one safe word; a later payment still settles', async () => {
    const s = await seller('fail');
    await s.call('POST', `/apps/${s.slug}/feature`, {});
    await pay(s.slug, { status: 'expired' });
    await pay(s.slug);
    expect((await queued()).map((x) => [x.status, x.reason])).toEqual([['created', undefined], ['failed', 'expired'], ['settled', undefined], ['fulfilled', undefined]]);
  });

  test('only staff record a refund, once per refund, never more than was paid', async () => {
    const s = await seller('refund');
    await s.call('POST', `/apps/${s.slug}/feature`, {});
    const { ref } = await pay(s.slug);
    expect((await s.call('POST', `/admin/payments/${ref}/refund`, { refund_id: 'r1', amount_cents: 400 })).status).toBe(404);
    const staffUser = await auth.findOrCreateUser('staff@example.test');
    const { key } = await auth.createApiKey({ userId: staffUser.id });
    const staff = (body) => app.request(`/api/v1/admin/payments/${ref}/refund`, { method: 'POST', headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' }, body: JSON.stringify(body) }).then(async (r) => [r.status, await r.json()]);
    expect(await staff({ refund_id: 'r1', amount_cents: 400 })).toEqual([200, { ok: true, already: false }]);
    expect(await staff({ refund_id: 'r1', amount_cents: 400 })).toEqual([200, { ok: true, already: true }]);
    expect((await staff({ refund_id: 'r2', amount_cents: 1901 }))[0]).toBe(400);
    expect((await queued()).filter((e) => e.status === 'refunded')).toHaveLength(1);
  });

  for (const mode of ['down', 500]) {
    test(`CrawlProof ${mode === 'down' ? 'unreachable' : 'answering 500'}: the page, the checkout, the payment and the week all still work`, async () => {
      world.mode = mode;
      expect((await follow()).status).toBe(303);
      world.mode = 'up';
      const cookie = cookieOf(await follow());
      world.mode = mode;
      const s = await seller('outage');
      expect((await s.call('POST', `/apps/${s.slug}/feature`, {}, cookie)).body.checkout_url).toContain('https://coinpayportal.com/checkout/');
      expect((await pay(s.slug)).result.granted).toBe(true);
      expect((await db()`select featured from apps where slug = ${s.slug}`)[0].featured).toBe(true);
      expect(await cv.sendEvents()).toEqual({ sent: 0, failed: 3 });
      expect(await cv.sendEvents()).toEqual({ sent: 0, failed: 0 });
      world.mode = 'up';
      await db()`update conversion_events set next_at = now()`;
      const both = await Promise.all([cv.sendEvents(), cv.sendEvents()]);
      expect(both[0].sent + both[1].sent).toBe(3);
    });
  }

  test('our own tables failing does not cost a buyer what they paid for', async () => {
    const s = await seller('broken');
    await s.call('POST', `/apps/${s.slug}/feature`, {});
    await db()`alter table conversion_events rename to conversion_events_gone`;
    try {
      expect((await pay(s.slug)).result.granted).toBe(true);
      expect((await db()`select featured from apps where slug = ${s.slug}`)[0].featured).toBe(true);
      const t = await seller('broken2');
      expect((await t.call('POST', `/apps/${t.slug}/feature`, {})).status).toBe(200);
    } finally {
      await db()`alter table conversion_events_gone rename to conversion_events`;
    }
  });

  test('without the secret it does nothing at all', async () => {
    delete process.env.CONVERSIONS_MERCHANT_SECRET;
    try {
      const res = await follow();
      expect([res.status, cookieOf(res)]).toEqual([303, undefined]);
      const s = await seller('off');
      await s.call('POST', `/apps/${s.slug}/feature`, {});
      expect((await pay(s.slug)).result.granted).toBe(true);
      expect(await queued()).toEqual([]);
      expect(world.calls).toEqual([]);
    } finally {
      process.env.CONVERSIONS_MERCHANT_SECRET = SECRET;
    }
  });
});
