/**
 * End to end against a real Postgres: DATABASE_URL=postgres://... bun test
 * A fixture PWA is served locally and the inspector is allowed to fetch it.
 * Without DATABASE_URL these tests are skipped (the unit tests still run).
 */
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test';
import { createHash, createHmac, generateKeyPairSync, randomBytes } from 'node:crypto';

const HAS_DB = Boolean(process.env.DATABASE_URL);
const d = HAS_DB ? describe : describe.skip;

let app, auth, db, close, inspectMod, fixture, base;
const token = { value: '' };
const fixtureApps = new Map();
// Extra HTML a fixture app's page carries (the badge backlink tests put a link here).
const fixtureExtra = new Map();

function fixturePage(name, { manifest = true } = {}) {
  return `<!doctype html><html><head><title>${name}</title>
  ${manifest ? `<link rel="manifest" href="/${name}/manifest.json">` : ''}
  <meta name="description" content="${name} does things">
  <meta name="theme-color" content="#123456">
  <script>navigator.serviceWorker.register('/${name}/sw.js')</script></head><body>${name}</body></html>`;
}

// notes works offline (a fetch handler answering from caches); todo's worker only passes requests through.
const FIXTURE_SW = {
  notes: `self.addEventListener('install', (e) => e.waitUntil(caches.open('v1').then((c) => c.addAll(['/notes/']))));
self.addEventListener('fetch', (e) => e.respondWith(caches.match(e.request).then((r) => r || fetch(e.request))));`,
  todo: `self.addEventListener('fetch', (e) => e.respondWith(fetch(e.request)));`,
};

beforeAll(async () => {
  if (!HAS_DB) return;
  process.env.SITE_URL = 'http://localhost:3999';
  process.env.ADMIN_EMAILS = 'staff@example.test';
  process.env.COINPAY_API_KEY = 'test';
  process.env.COINPAY_BUSINESS_ID = 'biz';
  process.env.COINPAY_WEBHOOK_SECRET = 'whsec_test';
  const dbm = await import('../packages/db/src/index.js');
  db = dbm.db;
  close = dbm.close;
  const sql = db();
  await sql.unsafe('drop schema public cascade; create schema public;');
  await (await import('../packages/db/src/migrate.js')).migrate({ log: () => {} });
  const { configurePayments } = await import('../packages/payments/src/index.js');
  const { config } = await import('../apps/web/src/config.js');
  configurePayments({ sql, coinpay: config.coinpay, siteUrl: config.siteUrl });
  inspectMod = await import('../apps/web/src/inspect.js');
  inspectMod.setAllowLocal(true);
  app = (await import('../apps/web/src/app.js')).app;
  auth = await import('../apps/web/src/auth.js');

  fixture = Bun.serve({
    port: 0,
    fetch(req) {
      const u = new URL(req.url);
      if (u.pathname === '/.well-known/pwamart.txt') return new Response(token.value);
      const [, name, file] = u.pathname.split('/');
      if (!name) return new Response('root');
      if (name === 'broken') return new Response(fixturePage(name, { manifest: false }), { headers: { 'content-type': 'text/html' } });
      if (file === 'manifest.json')
        return Response.json({
          name: name,
          short_name: name,
          start_url: `/${name}/?pwa`,
          display: 'standalone',
          description: `The ${name} app.`,
          categories: ['productivity'],
          ...(name === 'mf' && { pwamart: { verification: 'mf-manifest-token' } }),
          icons: [
            { src: `/${name}/i192.png`, sizes: '192x192', type: 'image/png' },
            { src: `/${name}/i512.png`, sizes: '512x512', type: 'image/png' },
          ],
        });
      if (file === 'sw.js')
        return FIXTURE_SW[name]
          ? new Response(FIXTURE_SW[name], { headers: { 'content-type': 'text/javascript' } })
          : new Response('not found', { status: 404, headers: { 'content-type': 'text/plain' } });
      if (file?.endsWith('.png')) return new Response(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0]), { headers: { 'content-type': 'image/png' } });
      fixtureApps.set(name, true);
      return new Response(fixturePage(name).replace('</body>', `${fixtureExtra.get(name) ?? ''}</body>`), { headers: { 'content-type': 'text/html' } });
    },
  });
  base = `http://localhost:${fixture.port}`;
});

afterAll(async () => {
  fixture?.stop(true);
  inspectMod?.setAllowLocal(false);
  await close?.();
});

async function keyFor(email) {
  const user = await auth.findOrCreateUser(email);
  const { key } = await auth.createApiKey({ userId: user.id });
  return { user, key };
}
const req = (key) => async (method, path, body) => {
  const res = await app.request(`/api/v1${path}`, {
    method,
    headers: { ...(key ? { authorization: `Bearer ${key}` } : {}), ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, body: await res.json().catch(() => ({})) };
};

d('store end to end', () => {
  let alice, call, anon;

  test('health answers with the database up', async () => {
    const res = await app.request('/api/v1/health');
    expect(res.status).toBe(200);
    expect((await res.json()).database).toBe('ok');
  });

  test('a signed-in account is on the free plan with a personal org', async () => {
    alice = await keyFor('alice@example.test');
    call = req(alice.key);
    anon = req(null);
    const r = await call('GET', '/me');
    expect(r.status).toBe(200);
    expect(r.body.plan.key).toBe('free');
    expect(r.body.plan.publishers).toBe(1);
    expect(r.body.plan.apps).toBe(10);
    expect(r.body.orgs.some((o) => o.personal)).toBe(true);
    expect((await anon('GET', '/me')).status).toBe(401);
  });

  test('the free plan allows exactly one publisher', async () => {
    const a = await call('POST', '/publishers', { name: 'Alice Apps' });
    expect(a.status).toBe(201);
    expect(a.body.publisher.slug).toBe('alice-apps');
    const b = await call('POST', '/publishers', { name: 'Second' });
    expect(b.status).toBe(402);
    expect(b.body.error).toContain('Pro');
  });

  test('inspect grades a fixture PWA and refuses a page with no manifest', async () => {
    const ok = await call('POST', '/inspect', { url: `${base}/notes/` });
    expect(ok.status).toBe(200);
    expect(ok.body.installable).toBe(true);
    expect(ok.body.app.name).toBe('notes');
    const bad = await call('POST', '/inspect', { url: `${base}/broken/` });
    expect(bad.body.installable).toBe(false);
    expect(bad.body.checks.find((c) => c.id === 'manifest').ok).toBe(false);
  });

  test('submit -> draft; publish refuses until the origin is verified', async () => {
    const s = await call('POST', '/apps', { url: `${base}/notes/`, publisher: 'alice-apps' });
    expect(s.status).toBe(201);
    expect(s.body.app.slug).toBe('notes');
    expect(s.body.app.status).toBe('draft');
    expect(s.body.verify.verified).toBe(false);
    expect((await call('POST', '/apps/notes/publish')).status).toBe(409);
    expect((await call('POST', '/apps/notes/verify')).status).toBe(409);
    token.value = s.body.verify.token;
    const v = await call('POST', '/apps/notes/verify');
    expect(v.body).toMatchObject({ verified: true, method: 'well-known' });
    const p = await call('POST', '/apps/notes/publish');
    expect(p.body.status).toBe('published');
  });

  test('a second app on a verified origin is verified already', async () => {
    const s = await call('POST', '/apps', { url: `${base}/todo/`, publisher: 'alice-apps', category: 'utilities' });
    expect(s.body.verify.verified).toBe(true);
    expect((await call('POST', '/apps/todo/publish')).body.status).toBe('published');
  });

  test('the manifest proves an app; a shared host is never offered DNS', async () => {
    const noDns = async () => [];
    expect(await inspectMod.verifyOrigin({ origin: base, url: `${base}/mf/`, token: 'mf-manifest-token', txt: noDns })).toBe('manifest');
    expect(await inspectMod.verifyOrigin({ origin: base, url: `${base}/mf/`, token: 'some-other-token', txt: noDns })).toBe(null);
    const { verifyHelp } = await import('../apps/web/src/api.js');
    const own = verifyHelp({ origin: 'https://notes.example', verify_token: 't' });
    expect(own.options.map((o) => o.method)).toEqual(['badge', 'manifest', 'well-known', 'meta', 'dns']);
    const shared = verifyHelp({ origin: 'https://me.vercel.app', verify_token: 't' });
    expect(shared.options.map((o) => o.method)).toEqual(['badge', 'manifest', 'well-known', 'meta']);
    expect(shared.note).toContain('vercel.app');
  });

  test('publisher: fill from website suggests the manifest icon and the site description', async () => {
    const r = await call('POST', '/publishers/alice-apps/autofill', { url: `${base}/notes/` });
    expect(r.status).toBe(200);
    expect(r.body.suggestion).toMatchObject({
      website: base,
      logo: `${base}/notes/i512.png`,
      logo_source: 'manifest',
      bio: 'The notes app.',
      bio_source: 'site',
    });
    // Nothing saved until the publisher presses Save.
    const [p] = await db()`select avatar_url from publishers where slug = 'alice-apps'`;
    expect(p.avatar_url).toBe(null);
    const saved = await call('PATCH', '/publishers/alice-apps', { avatar_url: 'https://cdn.example/logo.png', bio: 'We make notes.' });
    expect(saved.body.publisher).toMatchObject({ avatar_url: 'https://cdn.example/logo.png', bio: 'We make notes.' });
    const page = await (await app.request('/publishers/alice-apps')).text();
    expect(page).toContain('https://cdn.example/logo.png');
    expect(page).toContain('/console/publishers/alice-apps');
    expect(page).toContain('data-share-posts=');
    expect(page).toContain('We make notes.');
    expect((await call('PATCH', '/publishers/alice-apps', { avatar_url: '' })).body.publisher.avatar_url).toBe(null);
  });

  test('publisher: verify the website, by a verified app on the same host; moving the website resets it', async () => {
    expect((await call('POST', '/publishers/alice-apps/verify')).status).toBe(409); // no website yet
    const m = await call('GET', '/publishers/alice-apps/manage');
    expect(m.body.verify.options).toEqual([]);
    expect(m.body.publisher.verified).toBe(false);
    await db()`update publishers set website = ${`${base}/`} where slug = 'alice-apps'`;
    const help = (await call('GET', '/publishers/alice-apps/manage')).body.verify;
    expect(help.domain).toBe('localhost');
    expect(help.options.map((o) => o.method)).toContain('manifest');
    // notes was verified on this origin by its /.well-known file: that proves the host.
    const v = await call('POST', '/publishers/alice-apps/verify');
    expect(v.body).toMatchObject({ verified: true, method: 'app', publisher: { verified_domain: 'localhost', verified_by: 'app' } });
    const page = await (await app.request('/publishers/alice-apps')).text();
    expect(page).toContain('proved it runs <b>localhost</b>');
    const moved = await call('PATCH', '/publishers/alice-apps', { website: 'https://elsewhere.example/' });
    expect(moved.body.publisher.verified).toBe(false);
    expect(moved.body.notice).toContain('reset');
    // An outsider cannot read or change it.
    const bob = req((await keyFor('bob-outsider@example.test')).key);
    expect((await bob('GET', '/publishers/alice-apps/manage')).status).toBe(404);
    expect((await bob('POST', '/publishers/alice-apps/autofill', { url: `${base}/notes/` })).status).toBe(404);
  });

  test('the public catalog lists, searches and shows published apps only', async () => {
    await call('POST', '/apps', { url: `${base}/secret/`, publisher: 'alice-apps' });
    const list = await anon('GET', '/apps');
    expect(list.body.apps.map((a) => a.slug).sort()).toEqual(['notes', 'todo']);
    const found = await anon('GET', '/apps?q=notes');
    expect(found.body.apps[0].slug).toBe('notes');
    const weird = await anon('GET', `/apps?q=${encodeURIComponent('C++ (beta) & "quotes" -- ;')}`);
    expect(weird.status).toBe(200);
    expect((await anon('GET', '/apps/secret')).status).toBe(404);
    const one = await anon('GET', '/apps/notes');
    expect(one.body.app.installable).toBe(true);
    expect(one.body.app.publisher.slug).toBe('alice-apps');
    expect(one.body.app.links.ios_profile).toBe('/apps/notes/install.mobileconfig');
    const cats = await anon('GET', '/categories');
    expect(cats.body.categories.find((c) => c.slug === 'utilities').apps).toBe(1);
  });

  test('works offline: detected on submit, filterable by ?feature=offline, shown on the pages', async () => {
    const notes = await anon('GET', '/apps/notes');
    expect(notes.body.app.features).toEqual(['offline']);
    expect(notes.body.app.offline).toBe(true);
    expect(notes.body.app.offline_reason).toBe('fetch+cache');
    expect(notes.body.app.checks.find((c) => c.id === 'offline').ok).toBe(true);
    const todo = await anon('GET', '/apps/todo');
    expect(todo.body.app.features).toEqual([]);
    expect(todo.body.app.offline_reason).toBe('fetch handler without a cache');
    expect(todo.body.app.checks.find((c) => c.id === 'offline').ok).toBe(false);

    const off = await anon('GET', '/apps?feature=offline');
    expect(off.body.apps.map((a) => a.slug)).toEqual(['notes']);
    expect(off.body.total).toBe(1);
    expect((await anon('GET', '/apps?offline=1')).body.apps.map((a) => a.slug)).toEqual(['notes']);
    expect((await anon('GET', '/apps?feature=offline&category=utilities')).body.total).toBe(0);
    expect((await anon('GET', '/apps?feature=teleport')).status).toBe(400);

    const browse = await (await app.request('/apps?feature=offline&sort=new')).text();
    expect(browse).toContain('data-feature="offline"');
    expect(browse).toContain('Web apps that work offline');
    expect(browse).toContain('href="/apps/notes"');
    expect(browse).not.toContain('href="/apps/todo"');
    expect(browse).toContain('class="chip on" data-feature="offline" href="/apps?sort=new"'); // the toggle turns it off and keeps sort
    const all = await (await app.request('/apps?category=productivity&q=notes')).text();
    expect(all).toContain('data-feature="offline" href="/apps?q=notes&amp;category=productivity&amp;feature=offline"');
    expect(await (await app.request('/')).text()).toContain('href="/apps?feature=offline"');
    expect(await (await app.request('/apps/notes')).text()).toContain('Works offline');
    expect(await (await app.request('/apps/todo')).text()).not.toContain('class="tag offline"');
  });

  test('the backfill tags listings never checked for features, a few at a time', async () => {
    const sql = db();
    await sql`update apps set features = '{}', offline_reason = null, features_checked_at = null where slug in ('notes', 'todo')`;
    expect((await anon('GET', '/apps?feature=offline')).body.total).toBe(0);
    const { runFeatureBackfill } = await import('../apps/web/src/daemon.js');
    const r = await runFeatureBackfill({ batch: 10 });
    expect(r.offline).toBe(1);
    expect((await anon('GET', '/apps?feature=offline')).body.apps.map((a) => a.slug)).toEqual(['notes']);
    expect((await runFeatureBackfill()).checked).toBe(0);
  });

  test('another account cannot touch the app', async () => {
    const bob = req((await keyFor('bob@example.test')).key);
    expect((await bob('PATCH', '/apps/notes', { name: 'pwned' })).status).toBe(404);
    expect((await bob('POST', '/apps', { url: `${base}/x/`, publisher: 'alice-apps' })).status).toBe(404);
  });

  test('installs count and reviews average', async () => {
    await anon('POST', '/apps/notes/installs', { method: 'android' });
    await anon('POST', '/apps/notes/installs', { method: 'open' });
    expect((await anon('POST', '/apps/notes/reviews', { rating: 5 })).status).toBe(401);
    await call('POST', '/apps/notes/reviews', { rating: 4, body: 'good' });
    await call('POST', '/apps/notes/reviews', { rating: 2, body: 'changed my mind' });
    const one = await anon('GET', '/apps/notes');
    expect(one.body.app.installs).toBe(1);
    expect(one.body.app.rating).toBe(2);
    expect(one.body.app.rating_count).toBe(1);
    expect(one.body.reviews[0].body).toBe('changed my mind');
  });

  test('the store pages render and the details page has an Install button', async () => {
    const home = await app.request('/');
    expect(home.status).toBe(200);
    const page = await (await app.request('/apps/notes')).text();
    expect(page).toContain('id="install"');
    expect(page).toContain('application/ld+json');
    expect(page).toContain('The notes app.');
    expect((await app.request('/apps/secret')).status).toBe(404);
    expect((await app.request('/pricing')).status).toBe(200);
    const sm = await (await app.request('/sitemap.xml')).text();
    expect(sm).toContain('/apps/notes');
    expect(sm).not.toContain('/apps/secret');
  });

  test('pages carry CrawlProof tracking and one text-link ad the CSP allows', async () => {
    const res = await app.request('/apps/notes');
    const page = await res.text();
    expect(page).toContain('src="https://crawlproof.com/stats.js"');
    expect(page.match(/api\/ads\/frame\?slot=/g).length).toBe(1);
    expect(page).toContain('format=text_link');
    const csp = res.headers.get('content-security-policy');
    expect(csp).toContain('frame-src https://crawlproof.com');
    expect(csp).toContain('script-src \'self\' \'unsafe-inline\' https://crawlproof.com');
  });

  test('app pages carry the badge builder and the badges are served', async () => {
    const page = await (await app.request('/apps/notes')).text();
    expect(page).toContain('id="share"');
    expect(page).toContain('Square pwamart icon badge');
    expect(page).toContain('http://localhost:3999/apps/notes/icon-badge.svg');
    expect(page).toContain('[![Get notes on pwamart](http://localhost:3999/badges/get-it-on-pwamart.svg)](http://localhost:3999/apps/notes)');
    expect(page).toContain('https://x.com/intent/post?text=');
    expect(page).toContain('https://bsky.app/intent/compose?text=');
    for (const f of ['get-it-on-pwamart.svg', 'get-it-on-pwamart-light.svg', 'get-it-on-pwamart@2x.png', 'install-icon.svg', 'install-icon-512.png']) {
      const r = await app.request(`/badges/${f}`);
      expect(r.status).toBe(200);
    }
    expect((await app.request('/badges/..%2Fapi.js')).status).toBe(404);
  });

  test('badge: live SVG per listing and by site; /for redirects; unlisted invites to list', async () => {
    const svg = await app.request('/apps/notes/badge.svg');
    expect(svg.status).toBe(200);
    expect(svg.headers.get('content-type')).toContain('image/svg+xml');
    expect(svg.headers.get('access-control-allow-origin')).toBe('*');
    const body = await svg.text();
    expect(body).toContain('width="200" height="44"');
    expect(body).toContain('install');
    expect(await (await app.request('/apps/notes/badge.svg?theme=light')).text()).toContain('fill="#fff"');
    expect((await app.request('/apps/nope-nope/badge.svg')).status).toBe(404);

    const square = await app.request('/apps/notes/icon-badge.svg');
    expect(square.status).toBe(302);
    expect(square.headers.get('location')).toBe('https://logicsrc.com/openicon/set/hq/svg/pwamart.svg');
    expect(square.headers.get('cache-control')).toContain('max-age=86400');
    expect((await app.request('/apps/nope-nope/icon-badge.svg')).status).toBe(404);

    const site = encodeURIComponent(`${base}/`);
    const listed = await (await app.request(`/for.svg?site=${site}`)).text();
    expect(listed).toContain('GET IT ON');
    const go = await app.request(`/for?site=${site}`);
    expect(go.status).toBe(302);
    expect(go.headers.get('location')).toMatch(/^\/apps\/(notes|todo)\?ref=badge$/);

    const none = await app.request('/for.svg?site=https://not-listed.example/');
    expect(none.status).toBe(200);
    expect(await none.text()).toContain('LIST YOUR PWA FREE');
    expect((await app.request('/for?site=https://not-listed.example/')).headers.get('location')).toBe('/console/submit?ref=badge');
    expect((await app.request('/for')).headers.get('location')).toBe('/console/submit?ref=badge');
  });

  test('badge: API snippets, owner check verifies a backlink, removing it un-verifies; MCP + page follow', async () => {
    const r = await anon('GET', '/apps/notes/badge');
    expect(r.status).toBe(200);
    expect(r.body.html).toContain('http://localhost:3999/apps/notes/badge.svg');
    expect(r.body.markdown).toContain('(http://localhost:3999/apps/notes?ref=badge)');
    expect(r.body.square_html).toContain('http://localhost:3999/apps/notes/icon-badge.svg');
    expect(r.body.square_image).toBe('http://localhost:3999/apps/notes/icon-badge.svg');
    expect(r.body.verified).toBe(false);
    const bySite = await anon('GET', `/badge?site=${encodeURIComponent(`${base}/notes/`)}`);
    expect(bySite.body.listed).toBe(true);
    expect((await anon('GET', '/badge?site=https://not-listed.example/')).body.listed).toBe(false);
    expect((await anon('GET', '/badge')).status).toBe(400);

    // Only the owner can ask for a check.
    expect((await anon('POST', '/apps/notes/badge/check')).status).toBe(401);
    const miss = await call('POST', '/apps/notes/badge/check');
    expect(miss.status).toBe(200);
    expect(miss.body.verified).toBe(false);
    let page = await (await app.request('/apps/notes')).text();
    expect(page).toContain('id="badge"');
    expect(page).toContain('rel="noopener nofollow ugc"');

    fixtureExtra.set('notes', `<a href="http://localhost:3999/apps/notes?ref=badge"><img src="http://localhost:3999/apps/notes/badge.svg"></a>`);
    const hit = await call('POST', '/apps/notes/badge/check');
    expect(hit.body.verified).toBe(true);
    expect(hit.body.found_on).toContain('/notes/');
    page = await (await app.request('/apps/notes')).text();
    expect(page).toContain('links back');
    expect((await anon('GET', '/apps/notes')).body.app.badge_verified).toBe(true);

    // The footer's by-site link counts too.
    fixtureExtra.set('notes', `<a href="https://pwamart.com/for?site=${encodeURIComponent(`${base}/`)}">x</a>`);
    expect((await call('POST', '/apps/notes/badge/check')).body.verified).toBe(true);

    fixtureExtra.delete('notes');
    expect((await call('POST', '/apps/notes/badge/check')).body.verified).toBe(false);

    const mcp = await app.request('/mcp', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'get_badge', arguments: { slug: 'notes' } } }),
    });
    expect((await mcp.json()).result.content[0].text).toContain('/apps/notes/badge.svg');
  });

  test('badge: the daemon checks never-checked listings first', async () => {
    const { runBadgeChecks } = await import('../apps/web/src/badge.js');
    await db()`update apps set badge_checked_at = null`;
    fixtureExtra.set('todo', '<a href="http://localhost:3999/apps/todo">todo on pwamart</a>');
    const r = await runBadgeChecks({ batch: 50, siteUrl: 'http://localhost:3999' });
    expect(r.checked).toBeGreaterThan(0);
    const [t] = await db()`select badge_verified_at from apps where slug = 'todo'`;
    expect(t.badge_verified_at).not.toBeNull();
    expect((await runBadgeChecks({ batch: 50, siteUrl: 'http://localhost:3999' })).checked).toBe(0);
    fixtureExtra.delete('todo');
  });

  test('page values are escaped', async () => {
    await call('PATCH', '/apps/notes', { summary: '<script>alert(1)</script>' });
    const page = await (await app.request('/apps/notes')).text();
    expect(page).not.toContain('<script>alert(1)</script>');
    expect(page).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
  });

  test('the iOS profile is a web clip for the app', async () => {
    const res = await app.request('/apps/notes/install.mobileconfig');
    expect(res.headers.get('content-type')).toBe('application/x-apple-aspen-config');
    const body = await res.text();
    expect(body).toContain('com.apple.webClip.managed');
    expect(body).toContain(`${base}/notes/?pwa`);
    const bundle = await (await app.request('/bundle.mobileconfig?apps=notes,todo')).text();
    expect(bundle.match(/com\.apple\.webClip\.managed/g).length).toBe(2);
  });

  test('the free plan stops at 10 apps', async () => {
    // notes, todo, secret exist; seven more fills it.
    for (let i = 0; i < 7; i++) expect((await call('POST', '/apps', { url: `${base}/fill${i}/`, publisher: 'alice-apps' })).status).toBe(201);
    const over = await call('POST', '/apps', { url: `${base}/eleven/`, publisher: 'alice-apps' });
    expect(over.status).toBe(402);
    expect(over.body.limit).toBe(10);
  });

  test('shared orgs, teams and projects need Unlimited', async () => {
    expect((await call('POST', '/orgs', { name: 'Acme' })).status).toBe(402);
  });

  test('a signed CoinPay webhook grants the plan once', async () => {
    const sql = db();
    const ref = `pay_${randomBytes(6).toString('hex')}`;
    await sql`insert into payments (user_id, provider, provider_ref, amount_cents, status) values (${alice.user.id}, 'coinpay', ${ref}, 19900, 'pending')`;
    const payload = JSON.stringify({ type: 'payment.confirmed', data: { payment_id: ref, status: 'confirmed', metadata: { user_id: alice.user.id, plan: 'unlimited' } } });
    const t = Math.floor(Date.now() / 1000);
    const sig = createHmac('sha256', 'whsec_test').update(`${t}.${payload}`).digest('hex');
    const send = (s) => app.request('/webhooks/coinpay', { method: 'POST', headers: { 'content-type': 'application/json', 'x-coinpay-signature': s }, body: payload });
    expect((await send(`t=${t},v1=${'0'.repeat(64)}`)).status).toBe(401);
    expect((await send(`t=${t},v1=${sig}`)).status).toBe(200);
    expect((await (await send(`t=${t},v1=${sig}`)).json()).result.result.already).toBe(true);
    const me = await call('GET', '/me');
    expect(me.body.plan.key).toBe('unlimited');
    expect(new Date(me.body.plan.paid_through) > new Date(Date.now() + 360 * 86400_000)).toBe(true);
  });

  test('on Unlimited: orgs, invites, teams, projects and more publishers', async () => {
    const o = await call('POST', '/orgs', { name: 'Acme' });
    expect(o.status).toBe(201);
    const slug = o.body.org.slug;
    expect((await call('POST', `/orgs/${slug}/invites`, { email: 'carol@example.test' })).status).toBe(201);
    expect((await call('POST', `/orgs/${slug}/teams`, { name: 'Design' })).status).toBe(201);
    expect((await call('POST', `/orgs/${slug}/projects`, { name: 'Mobile' })).status).toBe(201);
    expect((await call('POST', '/publishers', { name: 'Acme Studio', org: slug })).status).toBe(201);
    expect((await call('POST', '/apps', { url: `${base}/eleven/`, publisher: 'acme-studio', project: 'mobile' })).status).toBe(201);
    // Carol signs in and lands in the org through the invite.
    const carol = await auth.findOrCreateUser('carol@example.test');
    const carolCall = req((await auth.createApiKey({ userId: carol.id })).key);
    const me = await carolCall('GET', '/me');
    expect(me.body.orgs.some((x) => x.slug === slug && x.role === 'member')).toBe(true);
    expect(me.body.publishers.some((p) => p.slug === 'acme-studio')).toBe(true);
  });

  test('staff can feature an app; others cannot reach admin', async () => {
    expect((await call('POST', '/admin/apps/notes', { featured: true })).status).toBe(404);
    const staff = req((await keyFor('staff@example.test')).key);
    expect((await staff('POST', '/admin/apps/notes', { featured: true })).body.app.featured).toBe(true);
    expect((await anon('GET', '/apps?featured=1')).body.apps[0].slug).toBe('notes');
  });

  test('MCP: initialize, list and call tools over POST /mcp', async () => {
    const rpc = async (body, key) =>
      (await app.request('/mcp', { method: 'POST', headers: { 'content-type': 'application/json', ...(key ? { authorization: `Bearer ${key}` } : {}) }, body: JSON.stringify(body) })).json();
    const init = await rpc({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} });
    expect(init.result.serverInfo.name).toBe('pwamart');
    const list = await rpc({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
    expect(list.result.tools.map((t) => t.name)).toContain('install_app');
    const found = await rpc({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'search_apps', arguments: { query: 'todo' } } });
    expect(JSON.parse(found.result.content[0].text).apps[0].slug).toBe('todo');
    const inst = await rpc({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'install_app', arguments: { slug: 'todo', platform: 'ios' } } });
    expect(JSON.parse(inst.result.content[0].text).steps[1]).toContain('install.mobileconfig');
    const anonSubmit = await rpc({ jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'submit_app', arguments: { url: `${base}/z/`, publisher: 'alice-apps' } } });
    expect(anonSubmit.result.isError).toBe(true);
    const mine = await rpc({ jsonrpc: '2.0', id: 6, method: 'tools/call', params: { name: 'verify_app', arguments: { slug: 'notes' } } }, alice.key);
    expect(JSON.parse(mine.result.content[0].text).verified).toBe(true);
  });

  test('surfaces: the publisher sets CLI / MCP / API; filters, pages, collections and MCP follow', async () => {
    expect((await anon('GET', '/apps?surface=tui')).status).toBe(400);
    expect((await call('PATCH', '/apps/notes', { surfaces: { cli: { script: 'http://notes.example/i.sh' } } })).status).toBe(400);
    const set = await call('PATCH', '/apps/notes', {
      surfaces: { cli: { script: 'https://notes.example/install.sh', w3bs: 'notes.example/notes', commands: ['notes'] }, mcp: { url: 'https://notes.example/mcp' } },
    });
    expect(set.status).toBe(200);
    expect(set.body.app.surfaces.cli.install).toBe('curl -fsSL https://notes.example/install.sh | sh');
    expect(set.body.app.surfaces.cli.w3bs_install).toBe('w3bs install notes.example/notes');
    expect((await anon('GET', '/apps?surface=cli')).body.apps.map((a) => a.slug)).toEqual(['notes']);
    expect((await anon('GET', '/apps?surface=api')).body.total).toBe(0);
    const counts = Object.fromEntries((await anon('GET', '/surfaces')).body.surfaces.map((s) => [s.key, s.apps]));
    expect(counts.cli).toBe(1);
    expect(counts.mcp).toBe(1);
    expect(counts.pwa).toBeGreaterThanOrEqual(2);

    const page = await (await app.request('/apps/notes')).text();
    expect(page).toContain('curl -fsSL https://notes.example/install.sh | sh');
    expect(page).toContain('w3bs install notes.example/notes');
    expect(page).toContain('claude mcp add --transport http notes https://notes.example/mcp');
    expect(await (await app.request('/apps?surface=mcp')).text()).toContain('/apps/notes');

    const script = await app.request('/collections/clis/install.sh');
    expect(script.headers.get('content-type')).toContain('shellscript');
    expect(await script.text()).toContain("run 'notes' 'https://notes.example/install.sh' sh");
    expect(await (await app.request('/collections/mcp-servers/mcp.json')).json()).toEqual({ mcpServers: { notes: { type: 'http', url: 'https://notes.example/mcp' } } });
    expect((await app.request('/collections/nope')).status).toBe(404);
    const listing = await (await app.request('/collections')).text();
    expect(listing).toContain('/collections/clis');
    const colPage = await (await app.request('/collections/mcp-servers')).text();
    expect(colPage).toContain('data-col-app="notes"');
    expect((await anon('GET', '/collections/clis')).body.collection.install.cli).toBe('curl -fsSL http://localhost:3999/collections/clis/install.sh | sh');

    const rpc = async (body) => (await app.request('/mcp', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).json();
    const found = await rpc({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'search_apps', arguments: { surface: 'mcp' } } });
    expect(JSON.parse(found.result.content[0].text).apps[0].surfaces.mcp.url).toBe('https://notes.example/mcp');
    const cols = await rpc({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'list_collections', arguments: {} } });
    expect(JSON.parse(cols.result.content[0].text).some((c) => c.slug === 'clis')).toBe(true);

    // Detection never overrides the publisher: a probe that finds an API adds it, and a hidden CLI stays hidden.
    await call('PATCH', '/apps/notes', { surfaces: { cli: false } });
    const { runSurfaceProbe } = await import('../apps/web/src/daemon.js');
    await db()`update apps set surfaces_checked_at = null`;
    const r = await runSurfaceProbe({
      catalog: [],
      detectFn: async ({ origin }) => ({ cli: { install: `curl -fsSL ${origin}/install.sh | sh`, script: `${origin}/install.sh` }, api: { base: `${origin}/api/v1`, openapi: null, docs: null }, mcp: null }),
    });
    expect(r.checked).toBeGreaterThanOrEqual(2);
    const notes = (await anon('GET', '/apps/notes')).body.app.surfaces;
    expect(notes.cli).toBeNull();
    expect(notes.api.base).toContain('/api/v1');
    expect(notes.mcp.url).toBe('https://notes.example/mcp');
    expect((await anon('GET', '/apps?surface=cli')).body.apps.map((a) => a.slug)).not.toContain('notes');
    await call('PATCH', '/apps/notes', { surfaces: { cli: null } });
    expect((await anon('GET', '/apps/notes')).body.app.surfaces.cli.script).toContain('/install.sh');
  });

  test('the inspector refuses private addresses outside tests', async () => {
    inspectMod.setAllowLocal(false);
    try {
      expect((await call('POST', '/inspect', { url: 'https://127.0.0.1/' })).status).toBe(422);
      expect((await call('POST', '/inspect', { url: 'http://example.com/' })).status).toBe(422);
      expect((await call('POST', '/inspect', { url: 'https://169.254.169.254/latest/meta-data' })).status).toBe(422);
    } finally {
      inspectMod.setAllowLocal(true);
    }
  });
});

d('saasrow import + DNS claims', () => {
  let imports, inspectFn;

  test('a pass imports complete PWAs only, records the rest, and does not redo them', async () => {
    imports = await import('../apps/web/src/imports.js');
    inspectFn = Object.assign((url) => inspectMod.inspect(url), { allowHttp: true });
    // The importer dedupes by origin, as it must, so each product gets its own port.
    const mirror = () => Bun.serve({ port: 0, fetch: (r) => fetch(`${base}${new URL(r.url).pathname}`) });
    const [m1, m2] = [mirror(), mirror()];
    const products = [
      { id: 'p1', name: 'Imported Notes', website: `http://localhost:${m1.port}/imp1/`, description: 'Notes from a directory.', category: 'Productivity', tags: ['notes'] },
      { id: 'p2', name: 'No Manifest', website: `http://localhost:${m2.port}/broken/` },
      { id: 'p3', name: 'Already here', website: `${base}/notes/` },
    ];
    const r = await imports.runSaasrowImport({ products, inspectFn });
    expect(r).toMatchObject({ considered: 3, imported: 1, not_installable: 1, exists: 1 });
    const again = await imports.runSaasrowImport({ products, inspectFn });
    expect(again.considered).toBe(0);
    const [row] = await db()`select a.slug, a.status, a.verified_at, p.claimable, p.claim_domain, p.slug as pslug from apps a join publishers p on p.id = a.publisher_id where a.source = 'saasrow'`;
    expect(row).toMatchObject({ status: 'published', verified_at: null, claimable: true, claim_domain: 'localhost' });
    const page = await (await app.request(`/apps/${row.slug}`)).text();
    expect(page).toContain('Unclaimed');
    expect(page).toContain(`/console/claim/${row.pslug}`);
  });

  test('claim: TXT record, pending until it appears, then the publisher is yours', async () => {
    const [pub] = await db()`select slug, id from publishers where source = 'saasrow'`;
    const gus = await keyFor('gus@example.test');
    const gcall = req(gus.key);
    const started = await gcall('POST', `/publishers/${pub.slug}/claim`);
    expect(started.status).toBe(201);
    const claim = started.body.claim;
    expect(claim.record).toEqual({ type: 'TXT', name: '_pwamart.localhost', value: expect.stringMatching(/^pwamart-verification=[0-9a-f]{32}$/) });
    expect(claim.interval_seconds).toBe(15);
    // Same user again: the same live claim, not a second token.
    expect((await gcall('POST', `/publishers/${pub.slug}/claim`)).body.claim.id).toBe(claim.id);

    let txt = [];
    imports.setTxtLookup(async () => txt.map((t) => [t]));
    imports.setSiteProof(async () => null);
    const pending = await gcall('POST', `/claims/${claim.id}/check`);
    expect(pending.body.claim.status).toBe('pending');
    expect(pending.body.claim.last_result).toBe('no TXT record yet');

    txt = [claim.record.value];
    await db()`update publisher_claims set next_check_at = now() where id = ${claim.id}`;
    const turn = await imports.runClaimChecks();
    expect(turn.verified).toBe(1);
    const [after] = await db()`select p.claimable, p.org_id, a.verified_by from publishers p join apps a on a.publisher_id = p.id where p.id = ${pub.id}`;
    expect(after).toMatchObject({ claimable: false, verified_by: 'dns' });
    const me = (await gcall('GET', '/me')).body;
    expect(me.publishers.some((p) => p.slug === pub.slug)).toBe(true);
    // Nobody else can claim it now.
    const hal = req((await keyFor('hal@example.test')).key);
    expect((await hal('POST', `/publishers/${pub.slug}/claim`)).status).toBe(409);
  });

  test('claim on a shared host: no DNS record, the token on the site proves it', async () => {
    const [house] = await db()`select org_id from publishers limit 1`;
    const [pub] = await db()`
      insert into publishers (org_id, slug, name, claimable, claim_domain, source)
      values (${house.org_id}, 'vercel-thing', 'Vercel Thing', true, 'thing.vercel.app', 'saasrow') returning id, slug`;
    const ivy = req((await keyFor('ivy@example.test')).key);
    const claim = (await ivy('POST', `/publishers/${pub.slug}/claim`)).body.claim;
    expect(claim.record).toBe(null);
    expect(claim.alternatives.map((o) => o.method)).toEqual(['manifest', 'well-known', 'meta']);
    let dnsAsked = false;
    imports.setTxtLookup(async () => {
      dnsAsked = true;
      return [];
    });
    let proof = null;
    imports.setSiteProof(async ({ origin, token }) => (origin === 'https://thing.vercel.app' && token === proof ? 'manifest' : null));
    expect((await ivy('POST', `/claims/${claim.id}/check`)).body.claim.status).toBe('pending');
    const [row] = await db()`select * from publisher_claims where id = ${claim.id}`;
    proof = row.token;
    // "Check now" waits 5 seconds between checks; the daemon's path has no such wait.
    expect((await imports.checkClaim(row)).status).toBe('verified');
    const [after] = await db()`select claimable from publishers where id = ${pub.id}`;
    expect(after.claimable).toBe(false);
    expect(dnsAsked).toBe(false);
    imports.setSiteProof(null);
  });
});

d('OAuth 2.1 sign-in for the CLI, TUI and MCP', () => {
  const b64 = (buf) => Buffer.from(buf).toString('base64url');
  const verifier = b64(randomBytes(48));
  const challenge = b64(createHash('sha256').update(verifier).digest());
  const redirect = 'http://127.0.0.1:53999/callback';
  const q = new URLSearchParams({ response_type: 'code', client_id: 'pwamart-cli', redirect_uri: redirect, code_challenge: challenge, code_challenge_method: 'S256', state: 'st8', scope: 'read write' });
  const formPost = (path, body, headers = {}) =>
    app.request(path, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', ...headers }, body: new URLSearchParams(body).toString() });
  let cookie, tokens;

  test('discovery metadata and the installer aliases', async () => {
    const m = await (await app.request('/.well-known/oauth-authorization-server')).json();
    expect(m).toMatchObject({ issuer: 'http://localhost:3999', code_challenge_methods_supported: ['S256'], grant_types_supported: ['authorization_code', 'refresh_token'] });
    expect(await (await app.request('/upgrade.sh')).text()).toContain('PWAMART_MODE=${PWAMART_MODE:-upgrade}');
    expect(await (await app.request('/uninstall.sh')).text()).toContain('PWAMART_MODE=${PWAMART_MODE:-uninstall}');
  });

  test('signed out: authorize sends you to sign in and back', async () => {
    const res = await app.request(`/oauth/authorize?${q}`);
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe(`/signin?next=${encodeURIComponent(`/oauth/authorize?${q}`)}`);
    // A bad request never reaches sign-in: no PKCE, no page.
    const bad = new URLSearchParams(q);
    bad.delete('code_challenge');
    expect((await app.request(`/oauth/authorize?${bad}`)).status).toBe(400);
  });

  test('consent -> code -> tokens; the API accepts them', async () => {
    const link = await auth.createLoginLink('ivy@example.test');
    const s = await auth.consumeLoginLink(new URL(link).searchParams.get('t'));
    cookie = `pm_session=${s.sessionId}`;
    const consent = await app.request(`/oauth/authorize?${q}`, { headers: { cookie } });
    expect(consent.status).toBe(200);
    expect(await consent.text()).toContain('ivy@example.test');
    // Another site cannot submit the consent form.
    expect((await formPost('/oauth/authorize', { ...Object.fromEntries(q), decision: 'allow' }, { cookie, origin: 'https://evil.example' })).status).toBe(403);
    const ok = await formPost('/oauth/authorize', { ...Object.fromEntries(q), decision: 'allow' }, { cookie, origin: 'http://localhost:3999' });
    const back = new URL(ok.headers.get('location'));
    expect(back.origin + back.pathname).toBe(redirect);
    expect(back.searchParams.get('state')).toBe('st8');
    const code = back.searchParams.get('code');
    const wrong = await formPost('/oauth/token', { grant_type: 'authorization_code', code, redirect_uri: redirect, client_id: 'pwamart-cli', code_verifier: b64(randomBytes(48)) });
    expect((await wrong.json()).error).toBe('invalid_grant');
    // That failed attempt spent the code; approve again for a fresh one.
    const ok2 = await formPost('/oauth/authorize', { ...Object.fromEntries(q), decision: 'allow' }, { cookie });
    const code2 = new URL(ok2.headers.get('location')).searchParams.get('code');
    tokens = await (await formPost('/oauth/token', { grant_type: 'authorization_code', code: code2, redirect_uri: redirect, client_id: 'pwamart-cli', code_verifier: verifier })).json();
    expect(tokens.access_token).toMatch(/^pm_at_/);
    const me = await req(tokens.access_token)('GET', '/me');
    expect(me.body.user.email).toBe('ivy@example.test');
  });

  test('refresh rotates; reuse and revoke end the sign-in', async () => {
    const r = await (await formPost('/oauth/token', { grant_type: 'refresh_token', refresh_token: tokens.refresh_token, client_id: 'pwamart-cli' })).json();
    expect(r.refresh_token).not.toBe(tokens.refresh_token);
    expect((await req(r.access_token)('GET', '/me')).status).toBe(200);
    await formPost('/oauth/revoke', { token: r.refresh_token });
    expect((await req(r.access_token)('GET', '/me')).status).toBe(401);
  });

  test('deny goes back with access_denied', async () => {
    const no = await formPost('/oauth/authorize', { ...Object.fromEntries(q), decision: 'deny' }, { cookie });
    expect(new URL(no.headers.get('location')).searchParams.get('error')).toBe('access_denied');
  });
});

d('Sign in with CoinPay', () => {
  let cp, claims, idToken, calls;
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const jwt = (payload) => `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64(payload)}.sig`;
  // The id_token CoinPay would mint for this sign-in; tests override fields to break it.
  const goodIdToken = (nonce, over = {}) =>
    jwt({ iss: 'https://coinpayportal.com', aud: 'cp_test', sub: claims.sub, exp: Math.floor(Date.now() / 1000) + 3600, nonce, ...over });
  const cookieFrom = (res, name) => (res.headers.getSetCookie?.() ?? [res.headers.get('set-cookie')]).map((h) => h?.split(';')[0]).find((h) => h?.startsWith(`${name}=`));
  async function roundTrip(extraCookie = '', { state: forceState } = {}) {
    const start = await app.request('/api/v1/coinpay/login?next=/console/apps');
    expect(start.status).toBe(302);
    const auth = new URL(start.headers.get('location'));
    expect(auth.origin + auth.pathname).toBe('https://coinpayportal.com/api/oauth/authorize');
    expect(auth.searchParams.get('code_challenge_method')).toBe('S256');
    expect(auth.searchParams.get('code_challenge')).toBeTruthy();
    expect(auth.searchParams.get('scope')).toBe('openid profile email');
    const nonce = auth.searchParams.get('nonce');
    expect(nonce?.length).toBeGreaterThan(20);
    const startCookie = (start.headers.getSetCookie?.() ?? []).find((h) => h.startsWith('pm_cp='));
    expect(startCookie).toContain('HttpOnly');
    expect(startCookie).toContain('SameSite=Lax');
    idToken = idToken === undefined ? goodIdToken(nonce) : typeof idToken === 'function' ? idToken(nonce) : idToken;
    const state = forceState ?? auth.searchParams.get('state');
    const jar = [cookieFrom(start, 'pm_cp'), extraCookie].filter(Boolean).join('; ');
    try {
      return await app.request(`/api/v1/coinpay/callback?code=abc&state=${state}`, { headers: { cookie: jar } });
    } finally {
      idToken = undefined;
    }
  }

  test('setup', async () => {
    process.env.COINPAY_OAUTH_CLIENT_ID = 'cp_test';
    process.env.COINPAY_OAUTH_CLIENT_SECRET = 'secret';
    cp = await import('../apps/web/src/coinpay-signin.js');
    cp.setCoinPayFetch(async (url) => {
      const u = new URL(url);
      calls.push(u.pathname);
      const json = (b) => new Response(JSON.stringify(b), { headers: { 'content-type': 'application/json' } });
      if (u.pathname === '/api/oauth/token') return json({ access_token: 'cp_access', token_type: 'Bearer', expires_in: 3600, ...(idToken ? { id_token: idToken } : {}) });
      if (u.pathname === '/api/oauth/userinfo') return json(claims);
      return new Response('{}', { status: 404 });
    });
  });
  beforeEach(() => {
    calls = [];
    idToken = undefined;
  });

  test('a new CoinPay user gets an account and a session; next time, the same one', async () => {
    claims = { sub: 'did:key:zJack', email: 'jack@example.test', name: 'Jack' };
    const res = await roundTrip();
    expect(res.headers.get('location')).toBe('/console/apps');
    expect(calls).toEqual(['/api/oauth/token', '/api/oauth/userinfo']);
    const session = cookieFrom(res, 'pm_session');
    expect(session).toBeTruthy();
    const me = await app.request('/api/v1/me', { headers: { cookie: session } });
    // CoinPay's email is unverified, so it never becomes the account's address.
    expect((await me.json()).user).toMatchObject({ email: 'didkeyzjack@coinpay.pwamart.com', coinpay: true });
    const again = await roundTrip();
    const [{ n }] = await db()`select count(*)::int as n from users where coinpay_sub = 'did:key:zJack'`;
    expect(n).toBe(1);
    expect(cookieFrom(again, 'pm_session')).toBeTruthy();
    const [{ id }] = await db()`select id from users where coinpay_sub = 'did:key:zJack'`;
    expect((await (await app.request('/api/v1/me', { headers: { cookie: cookieFrom(again, 'pm_session') } })).json()).user.id).toBe(id);
  });

  test("a CoinPay login carrying an existing user's email gets its own account, never theirs", async () => {
    const [alice] = await db()`select id from users where email = 'alice@example.test'`;
    claims = { sub: 'did:key:zMallory', email: 'alice@example.test' };
    const res = await roundTrip();
    // No refusal that would reveal alice has an account: a fresh one, bound by sub.
    expect(res.headers.get('location')).toBe('/console/apps');
    const session = cookieFrom(res, 'pm_session');
    expect(session).toBeTruthy();
    const me = (await (await app.request('/api/v1/me', { headers: { cookie: session } })).json()).user;
    expect(me.id).not.toBe(alice.id);
    expect(me.email).toBe('didkeyzmallory@coinpay.pwamart.com');
    const [{ coinpay_sub }] = await db()`select coinpay_sub from users where id = ${alice.id}`;
    expect(coinpay_sub).toBeNull();
  });

  test('a CoinPay email on ADMIN_EMAILS grants nothing and takes no invite or address', async () => {
    const before = process.env.ADMIN_EMAILS;
    process.env.ADMIN_EMAILS = `${before},boss@example.test`;
    try {
      claims = { sub: 'did:key:zBoss', email: 'boss@example.test', name: 'Not the boss' };
      const res = await roundTrip();
      const session = cookieFrom(res, 'pm_session');
      expect(session).toBeTruthy();
      const me = await (await app.request('/api/v1/me', { headers: { cookie: session } })).json();
      expect(me.user.admin).toBe(false);
      expect(me.user.email).not.toBe('boss@example.test');
      const [{ is_admin, email }] = await db()`select is_admin, email from users where coinpay_sub = 'did:key:zBoss'`;
      expect(is_admin).toBe(false);
      expect(email.endsWith('@coinpay.pwamart.com')).toBe(true);
      // The real owner signing in by email later gets their own account, not this one.
      const link = await auth.createLoginLink('boss@example.test');
      const real = await auth.consumeLoginLink(new URL(link).searchParams.get('t'));
      const [{ coinpay_sub }] = await db()`select coinpay_sub from users where id = ${real.user.id}`;
      expect(coinpay_sub).toBeNull();
    } finally {
      process.env.ADMIN_EMAILS = before;
    }
  });

  test('a signed-in user connects CoinPay', async () => {
    const link = await auth.createLoginLink('kim@example.test');
    const s = await auth.consumeLoginLink(new URL(link).searchParams.get('t'));
    claims = { sub: 'did:key:zKim', email: 'kim@coinpay.example' };
    const res = await roundTrip(`pm_session=${s.sessionId}`);
    expect(res.headers.get('location')).toBe('/console/apps');
    const [{ coinpay_sub }] = await db()`select coinpay_sub from users where email = 'kim@example.test'`;
    expect(coinpay_sub).toBe('did:key:zKim');
  });

  test('a state mismatch is refused before any token exchange', async () => {
    claims = { sub: 'did:key:zForged' };
    const forged = await roundTrip('', { state: 'nope' });
    expect(forged.headers.get('location')).toBe('/signin?error=coinpay-state');
    // No cookie at all: also refused, also without calling CoinPay.
    const bare = await app.request('/api/v1/coinpay/callback?code=abc&state=whatever');
    expect(bare.headers.get('location')).toMatch(/^\/signin\?error=coinpay-(expired|state)$/);
    expect(calls).toEqual([]);
    const [{ n }] = await db()`select count(*)::int as n from users where coinpay_sub = 'did:key:zForged'`;
    expect(n).toBe(0);
  });

  test('a bad id_token is a sign-in error, never a 500 or a session', async () => {
    claims = { sub: 'did:key:zToken', email: 'token@example.test' };
    const now = Math.floor(Date.now() / 1000);
    const cases = {
      'wrong nonce': () => goodIdToken('not-the-nonce'),
      'no nonce': (n) => goodIdToken(n, { nonce: undefined }),
      'no id_token': null,
      'wrong audience': (n) => goodIdToken(n, { aud: 'someone_else' }),
      'wrong issuer': (n) => goodIdToken(n, { iss: 'https://evil.example' }),
      expired: (n) => goodIdToken(n, { exp: now - 3600 }),
      'sub differs from userinfo': (n) => goodIdToken(n, { sub: 'did:key:zOther' }),
      'not a JWT': 'garbage',
    };
    for (const [why, token] of Object.entries(cases)) {
      idToken = token;
      const res = await roundTrip();
      expect({ why, status: res.status, location: res.headers.get('location') }).toEqual({ why, status: 302, location: '/signin?error=coinpay-failed' });
      expect(cookieFrom(res, 'pm_session')).toBeFalsy();
    }
    const [{ n }] = await db()`select count(*)::int as n from users where coinpay_sub = 'did:key:zToken'`;
    expect(n).toBe(0);
  });
});

d('releases, following and feeds', () => {
  let rel, pushed;
  const jwk = generateKeyPairSync('ec', { namedCurve: 'prime256v1' }).privateKey.export({ format: 'jwk' });
  const raw = (s) => Buffer.from(s, 'base64url');

  test('setup: VAPID keys and a fake push service', async () => {
    process.env.VAPID_PUBLIC_KEY = Buffer.concat([Buffer.from([4]), raw(jwk.x), raw(jwk.y)]).toString('base64url');
    process.env.VAPID_PRIVATE_KEY = jwk.d;
    rel = await import('../apps/web/src/releases.js');
    pushed = [];
    rel.setPushSender(async (sub, payload) => {
      pushed.push({ endpoint: sub.endpoint, payload: JSON.parse(payload) });
    });
    expect((await (await app.request('/api/v1/push/vapid-public-key')).json()).publicKey).toBe(process.env.VAPID_PUBLIC_KEY);
  });

  test('follow an app by account, a publisher by email (double opt-in) and by browser push', async () => {
    const gus = req((await keyFor('gus2@example.test')).key);
    const a = await gus('POST', '/follow', { kind: 'app', slug: 'notes' });
    expect(a.body).toMatchObject({ following: true, confirmed: true });
    const anon = req(null);
    const e = await anon('POST', '/follow', { kind: 'publisher', slug: 'alice-apps', email: 'fan@example.test' });
    expect(e.body.confirmed).toBe(false);
    const [f] = await db()`select token from follows where email = 'fan@example.test'`;
    expect((await app.request(`/follow/confirm?t=${f.token}`)).status).toBe(200);
    const p = await anon('POST', '/follow', {
      kind: 'app',
      slug: 'notes',
      push: { endpoint: 'https://push.example/abc', keys: { p256dh: 'BPk', auth: 'au' } },
    });
    expect(p.body.confirmed).toBe(true);
    const state = await anon('GET', `/follow/state?kind=app&slug=notes&endpoint=${encodeURIComponent('https://push.example/abc')}`);
    expect(state.body).toMatchObject({ following: true, followers: 2 });
  });

  test('a publisher release reaches every follower once, by every channel', async () => {
    await rel.backfillLaunches();
    await db()`update app_releases set notified_at = now() where kind = 'launched'`;
    const owner = req((await keyFor('alice@example.test')).key);
    const r = await owner('POST', '/apps/notes/releases', { version: '2.0', title: 'Dark mode', notes: 'Finally.' });
    expect(r.status).toBe(201);
    expect((await anon0('GET', '/apps/notes/releases')).body.releases[0]).toMatchObject({ kind: 'publisher', version: '2.0', title: 'Dark mode' });
    await rel.queueDeliveries();
    const out = await rel.sendDeliveries();
    // gus (email, app follow), fan (email, publisher follow), the browser (push).
    expect(out.sent).toBe(3);
    expect(pushed.map((p) => p.payload.title)).toEqual(['notes: Dark mode (2.0)']);
    // Nothing goes twice.
    await rel.queueDeliveries();
    expect((await rel.sendDeliveries()).sent).toBe(0);
  });

  test('detected: a changed manifest becomes an "Updated" release', async () => {
    const [n] = await db()`select url, origin from apps where slug = 'todo'`;
    const report = (icon) => ({ origin: n.origin, url: n.url, manifest: { name: 'todo', description: 'd' }, app: { icon, screenshots: [], startUrl: `${n.origin}/todo/`, display: 'standalone' } });
    await db()`update apps set release_checked_at = null`;
    await rel.runReleaseDetect({ batch: 100, inspectFn: async () => report('https://cdn.example/a.png') });
    await db()`update apps set release_checked_at = null where slug = 'todo'`;
    const second = await rel.runReleaseDetect({ batch: 100, inspectFn: async () => report('https://cdn.example/b.png') });
    expect(second.releases).toBeGreaterThanOrEqual(1);
    const [d] = await db()`select r.title, r.changes from app_releases r join apps a on a.id = r.app_id where a.slug = 'todo' and r.kind = 'detected'`;
    expect(d.title).toBe('Updated: new icon');
  });

  test('RSS: new apps, all releases, per app, per publisher', async () => {
    const feed = await app.request('/feed.xml');
    expect(feed.headers.get('content-type')).toContain('application/rss+xml');
    expect(await feed.text()).toContain('<atom:link href="http://localhost:3999/feed.xml" rel="self"');
    expect(await (await app.request('/releases.xml')).text()).toContain('notes: Dark mode (2.0)');
    expect(await (await app.request('/apps/notes/releases.xml')).text()).toContain('Finally.');
    expect(await (await app.request('/publishers/alice-apps/feed.xml')).text()).toContain('Dark mode');
    const page = await (await app.request('/apps/notes')).text();
    expect(page).toContain('data-follow-kind="app"');
    expect(page).toContain("What's new");
    expect(page).toContain('href="/apps/notes/releases.xml"');
    expect((await app.request('/apps/notes/releases')).status).toBe(200);
  });

  test('one-click unsubscribe', async () => {
    const [f] = await db()`select token from follows where email = 'fan@example.test'`;
    expect((await app.request(`/follow/unsubscribe?t=${f.token}`)).status).toBe(200);
    expect((await db()`select 1 from follows where email = 'fan@example.test'`).length).toBe(0);
  });

  const anon0 = (...a) => req(null)(...a);
});

d('throttle', () => {
  test('past the allowance an address is refused; open paths and other addresses are not', async () => {
    const t = await import('../apps/web/src/throttle.js');
    process.env.THROTTLE_LIMIT = '3';
    t.resetTrafficGuard();
    try {
      const hit = (path, ip) => app.request(path, { headers: { 'x-real-ip': ip } });
      // The shared throttle leaves 5x headroom for non-guard limits.
      for (let i = 0; i < 15; i++) expect((await hit('/apps', '203.0.113.9')).status).toBe(200);
      const over = await hit('/apps', '203.0.113.9');
      // No COINPAY_X402_KEY in tests, so the fallback answer: 429 with Retry-After.
      expect([402, 429]).toContain(over.status);
      expect(over.headers.get('ratelimit-remaining')).toBe('0');
      expect((await hit('/healthz', '203.0.113.9')).status).toBe(200);
      expect((await hit('/apps', '203.0.113.10')).status).toBe(200);
      // Sign-in links are capped per address at 10, whatever the general limit.
      process.env.THROTTLE_LIMIT = '1000';
      t.resetTrafficGuard();
      let last;
      for (let i = 0; i < 11; i++)
        last = await app.request('/api/v1/auth/link', { method: 'POST', headers: { 'x-real-ip': '203.0.113.11', 'content-type': 'application/json', authorization: `Bearer junk${i}` }, body: '{}' });
      expect([402, 429]).toContain(last.status);
    } finally {
      delete process.env.THROTTLE_LIMIT;
      t.resetTrafficGuard();
    }
  });
});

d('listing ads', () => {
  test('every published listing gets one CrawlProof campaign; failures wait a day', async () => {
    const { runListingAds } = await import('../apps/web/src/daemon.js');
    const made = [];
    const ok = async ({ url, name }) => {
      made.push(url);
      return { id: `c${made.length}`, ref: `crawlproof-ad-${made.length}` };
    };
    const published = (await db()`select count(*)::int as n from apps where status = 'published'`)[0].n;
    let total = 0;
    for (let i = 0; i < 50; i++) {
      const r = await runListingAds({ batch: 10, createCampaign: ok });
      total += r.created;
      if (!r.due) break;
    }
    expect(total).toBe(published);
    expect(new Set(made).size).toBe(made.length);
    expect(made[0]).toMatch(/^http:\/\/localhost:3999\/apps\//);
    // Nothing is due any more, so nothing is made twice.
    expect((await runListingAds({ createCampaign: ok })).due).toBe(0);
    // A failure is recorded and not retried in the same day.
    await db()`update apps set listing_ad_id = null where slug = 'notes'`;
    const boom = async () => {
      throw new Error('crawlproof down');
    };
    expect((await runListingAds({ createCampaign: boom })).created).toBe(0);
    expect((await runListingAds({ createCampaign: ok })).due).toBe(0);
    const [row] = await db()`select listing_ad_error from apps where slug = 'notes'`;
    expect(row.listing_ad_error).toContain('crawlproof down');
  });
});

d('billing: periods, upgrades, downgrades, cancel', () => {
  let user, call;
  const DAY = 86400_000;
  // A settled CoinPay webhook for `plan`, as the real one would arrive.
  async function pay(plan, kind, amount) {
    const ref = `pay_${randomBytes(6).toString('hex')}`;
    await db()`insert into payments (user_id, provider, provider_ref, amount_cents, status) values (${user.id}, 'coinpay', ${ref}, ${amount}, 'pending')`;
    const payload = JSON.stringify({ type: 'payment.confirmed', data: { payment_id: ref, status: 'confirmed', metadata: { user_id: user.id, plan, kind } } });
    const t = Math.floor(Date.now() / 1000);
    const sig = createHmac('sha256', 'whsec_test').update(`${t}.${payload}`).digest('hex');
    const res = await app.request('/webhooks/coinpay', { method: 'POST', headers: { 'content-type': 'application/json', 'x-coinpay-signature': `t=${t},v1=${sig}` }, body: payload });
    return (await res.json()).result;
  }

  test('a new account is free with quotes for both plans', async () => {
    const k = await keyFor('dana@example.test');
    user = k.user;
    call = req(k.key);
    const b = (await call('GET', '/billing')).body;
    expect(b.status).toBe('free');
    expect(b.plan.key).toBe('free');
    expect(b.quotes.pro).toMatchObject({ kind: 'new', amount_cents: 1000 });
    expect(b.quotes.unlimited).toMatchObject({ kind: 'new', amount_cents: 19900 });
  });

  test('buying Pro gives a year; renewing queues the next one after it', async () => {
    await pay('pro', 'new', 1000);
    let b = (await call('GET', '/billing')).body;
    expect(b.plan.key).toBe('pro');
    expect(b.status).toBe('active');
    const end1 = new Date(b.coverage_end).getTime();
    expect(Math.abs(end1 - (Date.now() + 365 * DAY))).toBeLessThan(DAY);
    expect(b.quotes.pro.kind).toBe('renew');
    await pay('pro', 'renew', 1000);
    b = (await call('GET', '/billing')).body;
    expect(b.periods.length).toBe(2);
    // A calendar year: 366 days when it spans a 29 February.
    expect(Math.abs(new Date(b.coverage_end).getTime() - (end1 + 365 * DAY))).toBeLessThanOrEqual(DAY + 60_000);
  });

  test('upgrading to Unlimited credits every unused Pro day and applies now', async () => {
    const q = (await call('GET', '/billing/quote?plan=unlimited')).body;
    expect(q.kind).toBe('upgrade');
    // Two unused Pro years: about $20 of credit.
    expect(q.credit_cents).toBeGreaterThan(1990);
    expect(q.amount_cents).toBe(19900 - q.credit_cents);
    // A discounted upgrade is still honoured by the webhook.
    await pay('unlimited', 'upgrade', q.amount_cents);
    const b = (await call('GET', '/billing')).body;
    expect(b.plan.key).toBe('unlimited');
    expect(b.periods.map((p) => p.plan)).toEqual(['unlimited']);
    expect(b.renew).toBe('same');
  });

  test('a full-price purchase paid short is not granted', async () => {
    const r = await pay('unlimited', 'renew', 500);
    expect(r.granted).toBe(false);
  });

  test('downgrade: switch at renewal, or prepay Pro to start when Unlimited ends', async () => {
    let b = (await call('POST', '/billing/renewal', { renew: 'pro' })).body;
    expect(b.renew_plan).toBe('pro');
    expect(b.plan.key).toBe('unlimited');
    const q = (await call('GET', '/billing/quote?plan=pro')).body;
    expect(q.kind).toBe('downgrade');
    expect(Math.abs(new Date(q.starts_at).getTime() - new Date(b.coverage_end).getTime())).toBeLessThan(5000);
    await pay('pro', 'downgrade', 1000);
    b = (await call('GET', '/billing')).body;
    expect(b.plan.key).toBe('unlimited');
    expect(b.periods.map((p) => p.plan)).toEqual(['unlimited', 'pro']);
  });

  test('cancel keeps the plan to its end, resume undoes it', async () => {
    let b = (await call('POST', '/billing/cancel')).body;
    expect(b.status).toBe('ending');
    expect(b.plan.key).toBe('unlimited');
    b = (await call('POST', '/billing/resume')).body;
    expect(b.status).toBe('active');
  });

  test('reminders: due 14 days out, sent once, never after cancelling', async () => {
    const { runReminders } = await import('../apps/web/src/daemon.js');
    const erin = await auth.findOrCreateUser('erin@example.test');
    await db()`insert into plan_periods (user_id, plan, starts_at, ends_at) values (${erin.id}, 'pro', now() - interval '355 days', now() + interval '10 days')`;
    expect(await runReminders()).toBeGreaterThanOrEqual(1);
    expect(await runReminders()).toBe(0);
    const [n] = await db()`select kind from renewal_notices where user_id = ${erin.id}`;
    expect(n.kind).toBe('14d');
    const fran = await auth.findOrCreateUser('fran@example.test');
    await db()`insert into plan_periods (user_id, plan, starts_at, ends_at) values (${fran.id}, 'pro', now() - interval '360 days', now() + interval '5 days')`;
    await db()`insert into account_billing (user_id, renew) values (${fran.id}, 'none')`;
    await runReminders();
    expect((await db()`select 1 from renewal_notices where user_id = ${fran.id}`).length).toBe(0);
  });

  test('the console billing page shell loads', async () => {
    expect((await app.request('/console/billing')).status).toBe(200);
  });
});

d('get featured for $19 + the newsletter', () => {
  let owner, call, staff, mock, slug;
  const created = [];
  // A settled CoinPay webhook for a featured purchase, as the real one arrives.
  async function payFeatured(ref, meta) {
    // A session payment carries its own payment id; the session id rides in the metadata.
    const session = String(ref).startsWith('cs_');
    const data = session
      ? { payment_id: `pay_${randomBytes(6).toString('hex')}`, status: 'confirmed', checkout_session_id: ref, metadata: { ...meta, checkout_session_id: ref } }
      : { payment_id: ref, status: 'confirmed', metadata: meta };
    const payload = JSON.stringify({ type: 'payment.confirmed', data });
    const t = Math.floor(Date.now() / 1000);
    const sig = createHmac('sha256', 'whsec_test').update(`${t}.${payload}`).digest('hex');
    const res = await app.request('/webhooks/coinpay', { method: 'POST', headers: { 'content-type': 'application/json', 'x-coinpay-signature': `t=${t},v1=${sig}` }, body: payload });
    return (await res.json()).result;
  }

  beforeAll(async () => {
    if (!HAS_DB) return;
    // CoinPay's checkout-sessions endpoint, so the checkout runs for real against it.
    mock = Bun.serve({
      port: 0,
      async fetch(r) {
        expect(new URL(r.url).pathname).toBe('/api/checkout/sessions');
        const b = await r.json();
        created.push(b);
        const id = `cs_${randomBytes(12).toString('hex')}`;
        return Response.json({ success: true, id, url: `http://localhost:${mock.port}/checkout/${id}` }, { status: 201 });
      },
    });
    process.env.COINPAY_API_URL = `http://localhost:${mock.port}`;
    const k = await keyFor('erin@example.test');
    owner = k.user;
    call = req(k.key);
    staff = req((await keyFor('staff@example.test')).key);
    expect((await call('POST', '/publishers', { name: 'Erin Studio' })).status).toBe(201);
    const s = await call('POST', '/apps', { url: `${base}/gallery/`, publisher: 'erin-studio' });
    expect(s.status).toBe(201);
    slug = s.body.app.slug;
  });
  afterAll(() => {
    mock?.stop(true);
    delete process.env.COINPAY_API_URL;
  });

  test('only a live listing can be featured, and only by its owner', async () => {
    expect((await call('POST', `/apps/${slug}/feature`)).status).toBe(409);
    expect((await staff('POST', `/admin/apps/${slug}`, { verified: true })).status).toBe(200);
    expect((await call('POST', `/apps/${slug}/publish`)).status).toBe(200);
    const stranger = req((await keyFor('mallory@example.test')).key);
    expect((await stranger('POST', `/apps/${slug}/feature`)).status).toBe(404);
    expect((await req(null)('POST', `/apps/${slug}/feature`)).status).toBe(401);
  });

  test('checkout: $19 hosted session, who paid, the app in the metadata, back to the console', async () => {
    const r = await call('POST', `/apps/${slug}/feature`);
    expect(r.status).toBe(200);
    expect(r.body.price_cents).toBe(1900);
    expect(r.body.checkout_url).toContain('/checkout/cs_');
    const sent = created.at(-1);
    expect(sent.amount).toBe(19);
    expect(sent.customer_email).toBe('erin@example.test');
    expect(sent.account_id).toBe(String(owner.id));
    expect(sent.property).toBeTruthy();
    expect(sent.blockchain).toBeUndefined();
    expect(sent.payment_method).toBeUndefined();
    expect(sent.metadata.product).toBe('featured');
    expect(sent.metadata.app_slug).toBe(slug);
    expect(sent.success_url).toContain(`/console/apps/${slug}?featured=1`);
    const st = await call('GET', `/apps/${slug}/featured`);
    expect(st.body.featured).toBe(false);
    expect(st.body.newsletter_owed).toBe(false);
  });

  test('the settled webhook features the app for 7 days and owes it a newsletter slot, once', async () => {
    const [row] = await db()`select provider_ref, raw from payments where user_id = ${owner.id} order by created_at desc limit 1`;
    const meta = created.at(-1).metadata;
    const first = await payFeatured(row.provider_ref, meta);
    expect(first.result.featured).toBe(true);
    const again = await payFeatured(row.provider_ref, meta);
    expect(again.result.already).toBe(true);
    const st = (await call('GET', `/apps/${slug}/featured`)).body;
    expect(st.featured).toBe(true);
    expect(st.newsletter_owed).toBe(true);
    const days = (new Date(st.featured_until) - Date.now()) / 86400_000;
    expect(days > 6.9 && days < 7.1).toBe(true);
    expect((await req(null)('GET', '/apps?featured=1')).body.apps.some((a) => a.slug === slug)).toBe(true);
    const billing = (await call('GET', '/billing')).body.payments;
    expect(billing.some((p) => p.product === 'featured' && p.applied)).toBe(true);
  });

  test('a second purchase adds 7 days onto the running feature', async () => {
    await call('POST', `/apps/${slug}/feature`);
    const [row] = await db()`select provider_ref from payments where user_id = ${owner.id} order by created_at desc limit 1`;
    await payFeatured(row.provider_ref, created.at(-1).metadata);
    const days = (new Date((await call('GET', `/apps/${slug}/featured`)).body.featured_until) - Date.now()) / 86400_000;
    expect(days > 13.9 && days < 14.1).toBe(true);
  });

  test('a payment recorded short of $19 grants nothing', async () => {
    const ref = `pay_${randomBytes(6).toString('hex')}`;
    await db()`insert into payments (user_id, provider, provider_ref, amount_cents, status) values (${owner.id}, 'coinpay', ${ref}, 100, 'pending')`;
    const r = await payFeatured(ref, { user_id: owner.id, product: 'featured', app_id: created.at(-1).metadata.app_id, app_slug: slug });
    expect(r.result ?? null).toBe(null);
    expect((await db()`select count(*)::int as n from featured_slots where payment_id = (select id from payments where provider_ref = ${ref})`)[0].n).toBe(0);
  });

  test('each paid feature gets a free CrawlProof ad, paused once no running feature uses it', async () => {
    const { syncFeaturedAds } = await import('../apps/web/src/newsletter.js');
    const calls = [];
    // CrawlProof answers `existing` with the same campaign for a URL it already runs.
    const ads = {
      mock: true,
      async createCampaign(c) {
        calls.push(['create', c]);
        return { id: 'cmp_1', ref: 'crawlproof-ad-1', existing: calls.filter((x) => x[0] === 'create').length > 1 };
      },
      async setCampaignStatus(id, status) {
        calls.push(['status', id, status]);
      },
    };
    // Two purchases above: both slots run, so both get the campaign and nothing pauses.
    expect(await syncFeaturedAds({ ads, siteUrl: 'https://pwamart.test' })).toEqual({ started: 2, paused: 0 });
    expect(calls[0][1]).toEqual({ url: `https://pwamart.test/apps/${slug}`, name: expect.stringContaining('featured on pwamart') });
    const st = (await call('GET', `/apps/${slug}/featured`)).body;
    expect(st.slots.every((s) => s.ad_status === 'active' && s.ad_campaign_ref === 'crawlproof-ad-1')).toBe(true);
    // Nothing left to start on the next turn.
    expect(await syncFeaturedAds({ ads })).toEqual({ started: 0, paused: 0 });

    // The first week ends while the second runs: the shared campaign keeps going.
    const slots = await db()`select payment_id from featured_slots s join apps a on a.id = s.app_id where a.slug = ${slug} order by s.starts_at`;
    await db()`update featured_slots set ends_at = now() - interval '1 minute' where payment_id = ${slots[0].payment_id}`;
    expect((await syncFeaturedAds({ ads })).paused).toBe(0);
    // Both over: paused once, and only once.
    await db()`update featured_slots set ends_at = now() - interval '1 minute' where payment_id = ${slots[1].payment_id}`;
    expect((await syncFeaturedAds({ ads })).paused).toBe(1);
    expect(calls.filter((x) => x[0] === 'status')).toEqual([['status', 'cmp_1', 'paused']]);
    expect((await syncFeaturedAds({ ads })).paused).toBe(0);

    // A failed create is retried, then given up on after 5 tries.
    await db()`update featured_slots set ends_at = now() + interval '1 day', ad_campaign_id = null, ad_status = null where payment_id = ${slots[1].payment_id}`;
    const broken = { mock: true, createCampaign: async () => { throw new Error('crawlproof down'); }, setCampaignStatus: async () => {} };
    for (let i = 0; i < 6; i++) await syncFeaturedAds({ ads: broken });
    const [row] = await db()`select ad_attempts, ad_status, ad_error from featured_slots where payment_id = ${slots[1].payment_id}`;
    expect(row).toEqual({ ad_attempts: 5, ad_status: 'failed', ad_error: 'crawlproof down' });
    // Put the week back as it was for the expiry test below.
    await db()`update featured_slots set ends_at = now() + interval '7 days' where payment_id = ${slots[1].payment_id}`;
  });

  test('expiry takes a paid feature down; a staff pick stays', async () => {
    const { expireFeatured } = await import('../apps/web/src/newsletter.js');
    await db()`update apps set featured_until = now() - interval '1 minute' where slug = ${slug}`;
    expect(await expireFeatured()).toBe(1);
    expect((await call('GET', `/apps/${slug}/featured`)).body.featured).toBe(false);
    // 'notes' was featured by staff earlier: no end date, never expires.
    expect(await expireFeatured()).toBe(0);
    expect((await db()`select featured from apps where slug = 'notes'`)[0].featured).toBe(true);
  });

  test('newsletter: subscribe, confirm, draft with the paid app first, send once, unsubscribe', async () => {
    const nl = await import('../apps/web/src/newsletter.js');
    // The form answers the same for a new and a repeat address.
    const form = (email) => app.request('/newsletter', { method: 'POST', body: new URLSearchParams({ email, source: 'test' }) });
    expect((await form('reader@example.test')).status).toBe(200);
    expect((await form('reader@example.test')).status).toBe(200);
    expect((await form('not-an-email')).status).toBe(400);
    expect((await req(null)('POST', '/newsletter/subscribe', { email: 'second@example.test' })).status).toBe(200);
    const [r1] = await db()`select token from newsletter_subscribers where email = 'reader@example.test'`;
    expect((await app.request(`/newsletter/confirm?t=${r1.token}`)).status).toBe(200);
    expect((await app.request('/newsletter/confirm?t=nope')).status).toBe(404);
    expect((await nl.subscriberCounts()).active).toBe(1);

    // Staff only.
    expect((await call('POST', '/admin/newsletter/issues', {})).status).toBe(404);
    await db().unsafe('update apps set category = $1 where slug = $2', ['games', slug]);
    const [publisher] = await db().unsafe('select publisher_id from apps where slug = $1', [slug]);
    const gameSlug = 'games-digest-fixture';
    await db().unsafe(
      'insert into apps (publisher_id, slug, name, url, origin, category, status, published_at, verify_token) values ($1, $2, $3, $4, $5, $6, $7, now(), $8)',
      [publisher.publisher_id, gameSlug, 'Game Digest Fixture', `${base}/games-digest/`, base, 'games', 'published', 'games-digest-fixture-token'],
    );
    const draft = await staff('POST', '/admin/newsletter/issues', { subject: 'pwamart this week' });
    expect(draft.status).toBe(201);
    expect(draft.body.issue.featured).toEqual([slug]);
    expect(draft.body.issue.body).toContain('NEW BROWSER GAMES THIS WEEK');
    expect(draft.body.issue.body).toContain(`/apps/${gameSlug}`);
    expect(draft.body.issue.games).toEqual([gameSlug]);
    expect(draft.body.issue.body.indexOf(`/apps/${slug}`)).toBeLessThan(draft.body.issue.body.indexOf('NEW THIS WEEK') === -1 ? Infinity : draft.body.issue.body.indexOf('NEW THIS WEEK'));
    await db().unsafe('update apps set category = $1 where slug = $2', ['productivity', slug]);
    expect((await call('GET', `/apps/${slug}/featured`)).body.newsletter_owed).toBe(false);
    // The next draft does not repeat a slot this one claimed.
    const second = await staff('POST', '/admin/newsletter/issues', {});
    expect(second.body.issue.featured).toEqual([]);

    const id = draft.body.issue.id;
    expect((await staff('PATCH', `/admin/newsletter/issues/${id}`, { body: 'Edited body.' })).body.issue.body).toBe('Edited body.');
    expect((await staff('POST', `/admin/newsletter/issues/${id}/send`)).status).toBe(200);
    expect((await staff('POST', `/admin/newsletter/issues/${id}/send`)).status).toBe(409);
    expect((await staff('PATCH', `/admin/newsletter/issues/${id}`, { body: 'too late' })).status).toBe(409);

    const mails = [];
    const mail = async (m) => mails.push(m);
    expect(await nl.sendBatch({ mail })).toBe(1);
    expect(mails[0].to).toBe('reader@example.test');
    expect(mails[0].text).toContain('Edited body.');
    expect(mails[0].text).toContain('/newsletter/unsubscribe?t=');
    expect(await nl.sendBatch({ mail })).toBe(0); // nobody left: marks the issue sent
    expect((await nl.getIssue(id)).status).toBe('sent');
    expect(mails.length).toBe(1);

    expect((await app.request(`/newsletter/unsubscribe?t=${r1.token}`)).status).toBe(200);
    expect((await nl.subscriberCounts()).active).toBe(0);
  });

  test('the pages: /featured sells it, /newsletter takes a subscription, the app shows its badge', async () => {
    const f = await (await app.request('/featured')).text();
    expect(f).toContain('Get featured on pwamart and in our newsletter for $19');
    expect(f).toContain('action="/newsletter"');
    expect((await app.request('/newsletter')).status).toBe(200);
    const home = await (await app.request('/')).text();
    expect(home).toContain('href="/featured"');
    const notes = await (await app.request('/apps/notes')).text();
    expect(notes).toContain('★ Featured');
    const llms = await (await app.request('/llms.txt')).text();
    expect(llms).toContain('/apps/:slug/feature');
    const games = await (await app.request('/games')).text();
    expect(games).toContain('data-pf-games');
    expect(games).not.toContain('pit.world/games');
    expect((await app.request('/assets/games.js')).status).toBe(200);
    expect(games).toContain('name="source" value="games-directory"');
    expect(games).toContain('weekly digest of newly published browser games');
    const sitemap = await (await app.request('/sitemap.xml')).text();
    expect(sitemap).toContain(`${process.env.SITE_URL}/games`);
  });

  test('MCP: feature_app and subscribe_newsletter', async () => {
    const rpc = async (body, key) =>
      (await app.request('/mcp', { method: 'POST', headers: { 'content-type': 'application/json', ...(key ? { authorization: `Bearer ${key}` } : {}) }, body: JSON.stringify(body) })).json();
    const list = await rpc({ jsonrpc: '2.0', id: 1, method: 'tools/list' });
    const names = list.result.tools.map((t) => t.name);
    expect(names).toContain('feature_app');
    expect(names).toContain('subscribe_newsletter');
    const sub = await rpc({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'subscribe_newsletter', arguments: { email: 'agent@example.test' } } });
    expect(JSON.parse(sub.result.content[0].text).ok).toBe(true);
  });
});

d('the publisher directory', () => {
  let anon;
  beforeAll(async () => {
    if (!HAS_DB) return;
    anon = req(null);
    const sql = db();
    // An unclaimed import with one live app, and a claimed publisher with only a draft.
    const [org] = await sql`select id from organizations limit 1`;
    const [imp] = await sql`insert into publishers (org_id, slug, name, website, claimable, source, source_ref)
                            values (${org.id}, 'imported-co', 'Imported Co', 'https://imported.example', true, 'saasrow', 'x1') returning id`;
    const [draftOnly] = await sql`insert into publishers (org_id, slug, name) values (${org.id}, 'drafts-only', 'Drafts Only') returning id`;
    const app = (pub, slug, status) =>
      sql`insert into apps (publisher_id, slug, name, url, origin, category, status, published_at, verify_token)
          values (${pub}, ${slug}, ${slug}, ${`https://${slug}.example/`}, ${`https://${slug}.example`}, 'productivity', ${status}::app_status, now(), ${`tok-${slug}`})`;
    await app(imp.id, 'imported-thing', 'published');
    await app(draftOnly.id, 'unfinished', 'draft');
  });

  test('the API lists publishers with a live app, with counts per filter', async () => {
    const all = (await anon('GET', '/publishers')).body;
    const slugs = all.publishers.map((p) => p.slug);
    expect(slugs).toContain('imported-co');
    expect(slugs).toContain('erin-studio');
    expect(slugs).not.toContain('drafts-only');
    expect(all.total).toBe(all.counts.all);
    expect(all.counts.all).toBe(all.counts.claimed + all.counts.imported);
    const imported = (await anon('GET', '/publishers?filter=imported')).body.publishers;
    expect(imported.map((p) => p.slug)).toEqual(['imported-co']);
    expect(imported[0].claimable).toBe(true);
    expect(imported[0].apps).toBe(1);
    expect((await anon('GET', '/publishers?filter=claimed')).body.publishers.some((p) => p.slug === 'imported-co')).toBe(false);
    expect((await anon('GET', '/publishers?filter=verified')).body.publishers.every((p) => p.verified)).toBe(true);
    expect((await anon('GET', '/publishers?q=imported%20co')).body.publishers.map((p) => p.slug)).toEqual(['imported-co']);
    // A LIKE wildcard in the query is a character, not "match everything".
    expect((await anon('GET', '/publishers?q=%25')).body.total).toBe(0);
    const byName = (await anon('GET', '/publishers?sort=name')).body.publishers.map((p) => p.name.toLowerCase());
    expect(byName).toEqual([...byName].sort());
  });

  test('/publishers is a page with filters, and Browse filters by publisher', async () => {
    const page = await (await app.request('/publishers')).text();
    expect(page).toContain('Imported Co');
    expect(page).toContain('unclaimed');
    expect(page).toContain('href="/publishers?filter=imported"');
    expect(page).not.toContain('Drafts Only');
    const only = await (await app.request('/publishers?filter=imported')).text();
    expect(only).not.toContain('Erin Studio');
    const browse = await (await app.request('/apps?publisher=imported-co')).text();
    expect(browse).toContain('Apps by Imported Co');
    expect(browse).toContain('href="/apps/imported-thing"');
    expect(browse).not.toContain('href="/apps/gallery"');
    expect(browse).toContain('publisher=imported-co&sort=new');
    const home = await (await app.request('/')).text();
    expect(home).toContain('href="/publishers"');
  });
});

d('signup profile (@profullstack/profile)', () => {
  const link = (body) =>
    app.request('/api/v1/auth/link', { method: 'POST', headers: { 'x-real-ip': '203.0.113.77', 'content-type': 'application/json' }, body: JSON.stringify(body) });

  test('the console shell carries the fields, and the helper script is served', async () => {
    const page = await (await app.request('/signup')).text();
    const signupFields = page.match(/<template id="profile-fields">([\s\S]*?)<\/template>/)?.[1] ?? '';
    for (const name of ['first_name', 'last_name', 'company_domain', 'job_title', 'linkedin_url'])
      expect(signupFields.match(new RegExp(`name="${name}"`, 'g'))?.length).toBe(1);
    expect(page).toContain('<template id="profile-fields">');
    expect(page).toContain('<template id="contact-profile-fields">');
    expect((await app.request('/signin')).status).toBe(200);
    expect((await app.request('/assets/profile.js')).headers.get('content-type')).toContain('javascript');
  });

  test('a signup without a last name is refused before any link exists', async () => {
    const res = await link({ signup: true, email: 'nolast@acme.example', first_name: 'Ada' });
    expect(res.status).toBe(400);
    expect((await res.json()).errors.last_name).toBeTruthy();
    const [{ n }] = await db()`select count(*)::int as n from login_tokens where email = 'nolast@acme.example'`;
    expect(n).toBe(0);
  });

  test('signup fields ride the token and are saved when the link is spent', async () => {
    const email = 'ada@acme.example';
    const res = await link({
      signup: true,
      email: 'Ada@Acme.example',
      first_name: 'Ada',
      last_name: 'Lovelace',
      company_domain: 'https://www.acme.example/about',
      job_title: 'VP Engineering',
      linkedin_url: 'in/ada-lovelace',
    });
    expect(res.status).toBe(200);
    const [token] = await db()`select profile from login_tokens where email = ${email}`;
    expect(token?.profile).toMatchObject({ first_name: 'Ada', last_name: 'Lovelace', job_title: 'VP Engineering' });

    // The route's link went to the mailer; mint one the same way to spend it here.
    const url = new URL(await auth.createLoginLink(email, { profile: token.profile }));
    const spent = await app.request(url.pathname + url.search);
    expect(spent.status).toBe(302);
    const cookie = spent.headers.get('set-cookie').split(';')[0];
    const me = await app.request('/api/v1/me/profile', { headers: { cookie } });
    expect(me.status).toBe(200);
    expect((await me.json()).profile).toMatchObject({
      email,
      first_name: 'Ada',
      last_name: 'Lovelace',
      company_domain: 'acme.example',
      job_title: 'VP Engineering',
      linkedin_url: 'https://www.linkedin.com/in/ada-lovelace',
    });
    const [{ n }] = await db()`select count(*)::int as n from login_tokens where email = ${email} and used_at is not null and profile is not null`;
    expect(n).toBe(0);

    const patched = await app.request('/api/v1/me/profile', {
      method: 'PATCH',
      headers: { cookie, 'content-type': 'application/json' },
      body: JSON.stringify({ job_title: 'CTO' }),
    });
    expect((await patched.json()).profile).toMatchObject({ job_title: 'CTO', last_name: 'Lovelace' });
  });

  test('plain sign-in carries no profile, and the profile API is 401 signed out', async () => {
    expect((await link({ email: 'plain@acme.example' })).status).toBe(200);
    const [row] = await db()`select profile from login_tokens where email = 'plain@acme.example'`;
    expect(row.profile).toBeNull();
    const res = await app.request('/api/v1/me/profile');
    expect(res.status).toBe(401);
  });
});
