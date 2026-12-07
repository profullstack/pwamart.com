/**
 * Bulk submit (apps/web/src/bulk.js). The unit tests need nothing; the end-to-end
 * ones run the real engine against Postgres (DATABASE_URL) with the network faked:
 * a page fetcher, an inspector, a screenshotter and an AI that answer from fixtures.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import {
  BULK_CAPS,
  Rejection,
  MIN_SHOT_BYTES,
  UNLIMITED_PREFIX,
  bulkCategories,
  cachedInspector,
  categoryKey,
  imageId,
  nonBlankScreenshots,
  pwaProblem,
  uncappedStaff,
  whoFor,
} from '../apps/web/src/bulk.js';
import { InspectError } from '../apps/web/src/inspect.js';

// The engine's in-memory store, from the copy the web app resolves (one module instance).
const { memoryStore } = await import(Bun.resolveSync('@profullstack/bulk-submit', `${import.meta.dir}/../apps/web/src`));

const installable = (origin, extra = {}) => ({
  url: `${origin}/`,
  origin,
  installable: true,
  score: 90,
  checks: [{ id: 'manifest', ok: true, label: 'Links a web app manifest', level: 'required' }],
  manifestUrl: `${origin}/manifest.json`,
  manifest: { name: 'Fixture', icons: [] },
  offline: { offline: false, reason: 'no service worker' },
  features: [],
  app: {
    name: extra.name ?? 'Fixture App',
    description: 'From the manifest.',
    startUrl: `${origin}/`,
    manifestId: `${origin}/`,
    icon: `${origin}/icon-512.png`,
    themeColor: '#123456',
    backgroundColor: '#ffffff',
    display: 'standalone',
    categories: [],
    screenshots: extra.screenshots ?? [],
  },
});
const noManifest = (origin) => ({ ...installable(origin), installable: false, manifest: null, manifestUrl: null, checks: [{ id: 'manifest', ok: false, label: 'Links a web app manifest', level: 'required' }] });

describe('bulk: rules', () => {
  test('the model picks from our 18 category labels plus Adult (18+)', () => {
    const cats = bulkCategories();
    expect(cats).toHaveLength(19);
    expect(cats).toContain('Developer tools');
    expect(cats.at(-1)).toBe('Adult (18+)');
  });

  test('a label, a key or nothing maps to a category key; adult always wins', () => {
    expect(categoryKey('Developer tools')).toBe('developer-tools');
    expect(categoryKey('finance & crypto')).toBe('finance');
    expect(categoryKey('games')).toBe('games');
    expect(categoryKey('Adult (18+)')).toBe('adult');
    expect(categoryKey('nonsense')).toBe('productivity');
    expect(categoryKey('Games', { adult: true })).toBe('adult');
  });

  test('pwaProblem: no manifest, not installable, or fine', () => {
    expect(pwaProblem(noManifest('https://a.app'))).toBe('no web app manifest');
    const r = installable('https://a.app');
    expect(pwaProblem(r)).toBeNull();
    const broken = { ...r, installable: false, checks: [...r.checks, { id: 'display', ok: false, label: 'Opens in its own window', level: 'required' }, { id: 'sw', ok: false, label: 'Registers a service worker', level: 'recommended' }] };
    expect(pwaProblem(broken)).toBe('not installable: opens in its own window');
  });

  test('cachedInspector turns an inspector refusal into a Rejection, keeps other errors, and remembers', async () => {
    let calls = 0;
    const read = cachedInspector(async (url) => {
      calls++;
      if (url.includes('refused')) throw new InspectError('refused.app answered HTTP 403');
      if (url.includes('slow')) throw Object.assign(new Error('timeout'), { name: 'TimeoutError' });
      return installable(new URL(url).origin);
    });
    await expect(read('https://refused.app/')).rejects.toBeInstanceOf(Rejection);
    await expect(read('https://slow.app/')).rejects.not.toBeInstanceOf(Rejection);
    await read('https://ok.app/');
    await read('https://ok.app/');
    expect(calls).toBe(3);
    await read('https://ok.app/', { fresh: true });
    expect(calls).toBe(4);
  });

  test('blank screenshots are dropped, real ones kept', async () => {
    const shot = (n) => ({ bytes: new Uint8Array(n), mime: 'image/png', width: 1280, height: 900, via: 'fake' });
    const blank = nonBlankScreenshots({ capture: async () => ({ desktop: shot(900), errors: [] }) });
    const r1 = await blank.capture('https://a.app/');
    expect(r1.desktop).toBeUndefined();
    expect(r1.errors[0]).toContain('blank page');
    const real = nonBlankScreenshots({ capture: async () => ({ desktop: shot(MIN_SHOT_BYTES + 1), errors: [] }) });
    expect((await real.capture('https://a.app/')).desktop.via).toBe('fake');
    const broken = nonBlankScreenshots({ capture: async () => Promise.reject(new Error('relay down')) });
    expect((await broken.capture('https://a.app/')).errors).toEqual(['relay down']);
  });

  test('caps: staff never use up an allowance, members are counted by account, anonymous by address', async () => {
    expect(whoFor(null, '1.2.3.4')).toEqual({ account: null, ip: '1.2.3.4' });
    expect(whoFor({ id: 'u1', is_admin: false }, '1.2.3.4').account).toBe('user:u1');
    expect(whoFor({ id: 'u2', is_admin: true }, '1.2.3.4').account).toBe(`${UNLIMITED_PREFIX}u2`);
    const inner = memoryStore();
    const store = uncappedStaff(inner);
    await store.createBatch({ id: 'b1', account: 'admin:u2', ip: null, createdAt: Date.now(), total: 1, rejected: [], meta: {} }, [
      { id: 'b1_0', batchId: 'b1', seq: 0, origin: 'https://a.app', input: 'a.app', state: 'queued', stage: null, stages: {}, data: {}, attempts: 0, nextAt: 0, leaseUntil: 0, url: null, reason: null, account: 'admin:u2', ip: null, createdAt: Date.now(), updatedAt: Date.now() },
    ]);
    expect(await store.countItems({ account: 'admin:u2', since: 0 })).toBe(0);
    expect(await inner.countItems({ account: 'admin:u2', since: 0 })).toBe(1);
    expect(BULK_CAPS).toMatchObject({ anonymous: 50, member: 1000 });
  });

  test('a screenshot id is stable per origin', () => {
    expect(imageId('https://a.app')).toMatch(/^[a-f0-9]{24}$/);
    expect(imageId('https://a.app')).toBe(imageId('https://a.app'));
    expect(imageId('https://a.app')).not.toBe(imageId('https://b.app'));
  });
});

/* ------------------------------------------------------------ end to end -- */

const HAS_DB = Boolean(process.env.DATABASE_URL);
const d = HAS_DB ? describe : describe.skip;

const WORDS = Array.from({ length: 300 }, (_, i) => `word${i % 40}`).join(' ');
const page = (title) =>
  `<!doctype html><html lang="en"><head><title>${title}</title><meta name="description" content="${title} keeps your notes in sync."><link rel="manifest" href="/manifest.json"></head><body><h1>${title}</h1><p>${WORDS}</p></body></html>`;

d('bulk: end to end against Postgres', () => {
  let app, db, close, bulkMod, engine, engineOptions, sql;
  const SITE = 'http://localhost:3999';
  const reports = new Map();
  const pinged = [];
  // What a fixture site's homepage carries besides the page (the badge, once its owner adds it).
  const homepageExtra = new Map();
  const badgeChecks = [];

  beforeAll(async () => {
    process.env.SITE_URL = SITE;
    process.env.ADMIN_EMAILS = 'staff@example.test';
    process.env.PWAMART_BULK = 'off';
    const dbm = await import('../packages/db/src/index.js');
    db = dbm.db;
    close = dbm.close;
    sql = db();
    await sql.unsafe('drop schema public cascade; create schema public;');
    await (await import('../packages/db/src/migrate.js')).migrate({ log: () => {} });
    bulkMod = await import('../apps/web/src/bulk.js');
    app = (await import('../apps/web/src/app.js')).app;

    reports.set('https://notes-fixture.app', installable('https://notes-fixture.app', { name: 'Notes Fixture', screenshots: [{ src: 'https://notes-fixture.app/shot.png', sizes: '1080x1920', label: null, form: 'narrow' }] }));
    reports.set('https://plain-fixture.app', noManifest('https://plain-fixture.app'));
    reports.set('https://games-fixture.app', installable('https://games-fixture.app', { name: 'Games Fixture' }));
    reports.set('https://guided-fixture.app', installable('https://guided-fixture.app', { name: 'Guided Fixture' }));
    reports.set('https://badge-fixture.app', installable('https://badge-fixture.app', { name: 'Badge Fixture' }));

    const fetcher = {
      check: async (u) => new URL(u),
      page: async (url) => ({ url, status: 200, headers: { 'content-type': 'text/html; charset=utf-8' }, text: page(new URL(url).hostname) + (homepageExtra.get(new URL(url).hostname) ?? ''), via: 'test' }),
      json: async () => ({ name: 'Fixture', display: 'standalone', start_url: '/', icons: [{ src: '/icon-512.png', sizes: '512x512' }] }),
    };
    const ai = {
      async generateObject(req) {
        const text = JSON.stringify(req);
        const games = text.includes('games-fixture');
        return {
          object: {
            short: games ? 'A browser game collection.' : 'A notes app that syncs across devices.',
            long: games ? 'Games Fixture is a set of puzzle games that run in the browser and install as an app.' : 'Notes Fixture keeps plain text notes, works offline and installs on any device as a web app.',
            category: games ? 'Games' : 'Productivity',
            tags: ['notes', 'sync', 'offline'],
            quality: 80,
            spam: false,
            reason: 'A working app.',
          },
          provider: 'test',
          model: 'fixture',
        };
      },
    };
    const png = new Uint8Array(20_000);
    png.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    engineOptions = {
      sql,
      env: { INDEXNOW_KEY: 'k' },
      inspectFn: async (url) => {
        const r = reports.get(new URL(url).origin);
        if (!r) throw new InspectError(`${new URL(url).hostname} does not resolve`);
        return r;
      },
      // Our own backlink check (badge.js) reads the live homepage; here it reads the fixture's.
      badgeCheck: async (row, { siteUrl }) => {
        const { linksBack } = await import('../apps/web/src/badge.js');
        const found = linksBack(homepageExtra.get(new URL(row.origin).hostname) ?? '', row.slug, siteUrl);
        badgeChecks.push({ slug: row.slug, found });
        // threatcrush-disable-next-line sql-template-interpolation  postgres.js tagged template: ${} is a bound parameter
        await sql`update apps set badge_verified_at = ${found ? new Date() : null}, badge_checked_at = now() where id = ${row.id}`;
        return { verified: found };
      },
      fetcher,
      ai,
      reputation: false,
      screenshot: { capture: async () => ({ desktop: { bytes: png, mime: 'image/png', width: 1440, height: 900, via: 'fake' }, errors: [] }) },
      backoffMs: 10,
      pollMs: 20,
    };
    engine = bulkMod.createBulk(engineOptions);
    bulkMod.setBulk(engine);
  });

  afterAll(async () => {
    await engine?.stop();
    await close?.();
  });

  test('POST a paste: installable apps are listed with AI words, category, icon and our screenshot; a site with no manifest is rejected', async () => {
    const res = await app.request('/api/submit/bulk', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-real-ip': '203.0.113.7' },
      body: JSON.stringify({ domains: 'notes-fixture.app\nplain-fixture.app, games-fixture.app\nnot a domain' }),
    });
    expect(res.status).toBe(202);
    const r = await res.json();
    expect(r.accepted).toBe(3);
    expect(r.statusUrl).toBe(`${SITE}/api/submit/bulk/${r.batchId}`);
    await engine.drain({ timeoutMs: 20_000 });

    const s = await (await app.request(`/api/submit/bulk/${r.batchId}`)).json();
    expect(s.finished).toBe(true);
    const by = Object.fromEntries(s.items.map((i) => [new URL(i.origin).hostname, i]));
    expect(by['plain-fixture.app'].state).toBe('rejected');
    expect(by['plain-fixture.app'].reason).toBe('no web app manifest');
    expect(by['plain-fixture.app'].stages.validate.status).toBe('fail');
    expect(by['notes-fixture.app'].state).toBe('done');
    expect(by['notes-fixture.app'].url).toBe(`${SITE}/apps/notes-fixture`);

    const [a] = await sql`select a.*, p.claimable, p.claim_domain, p.source as pub_source from apps a join publishers p on p.id = a.publisher_id where a.slug = 'notes-fixture'`;
    expect(a.status).toBe('published');
    expect(a.source).toBe('bulk');
    expect(a.verified_by).toBe('staff');
    expect(a.category).toBe('productivity');
    expect(a.summary).toBe('A notes app that syncs across devices.');
    expect(a.description).toContain('installs on any device');
    expect(a.icon_url).toBe('https://notes-fixture.app/icon-512.png');
    expect(a.claimable).toBe(true);
    expect(a.claim_domain).toBe('notes-fixture.app');
    expect(a.pub_source).toBe('bulk');
    // Ours first, then the manifest's own.
    expect(a.screenshots).toHaveLength(2);
    expect(a.screenshots[0].src).toBe(`${SITE}/shots/${bulkMod.imageId('https://notes-fixture.app')}.png`);
    expect(a.screenshots[1].src).toBe('https://notes-fixture.app/shot.png');

    const [g] = await sql`select category from apps where slug = 'games-fixture'`;
    expect(g.category).toBe('games');

    // The screenshot is served from the database.
    const img = await app.request(new URL(a.screenshots[0].src).pathname);
    expect(img.status).toBe(200);
    expect(img.headers.get('content-type')).toBe('image/png');
    expect((await img.arrayBuffer()).byteLength).toBe(20_000);
    expect((await app.request('/shots/nothere.png')).status).toBe(404);
  });

  test('pasting a listed app again is rejected as already listed', async () => {
    const res = await app.request('/api/v1/submit/bulk', {
      method: 'POST',
      headers: { 'content-type': 'text/plain', 'x-real-ip': '203.0.113.8' },
      body: 'https://notes-fixture.app/',
    });
    expect(res.status).toBe(202);
    const r = await res.json();
    await engine.drain({ timeoutMs: 20_000 });
    const s = await engine.status(r.batchId);
    expect(s.items[0].state).toBe('rejected');
    expect(s.items[0].reason).toContain('already listed');
  });

  test('anonymous callers get 50 a day per address; a bad API key is refused', async () => {
    const many = Array.from({ length: 60 }, (_, i) => `cap${i}-fixture.app`).join('\n');
    const res = await app.request('/api/submit/bulk', { method: 'POST', headers: { 'content-type': 'text/plain', 'x-real-ip': '198.51.100.1' }, body: many });
    expect(res.status).toBe(202);
    const r = await res.json();
    expect(r.accepted).toBe(50);
    expect(r.truncated).toBe(10);
    const again = await app.request('/api/submit/bulk', { method: 'POST', headers: { 'content-type': 'text/plain', 'x-real-ip': '198.51.100.1' }, body: 'one-more-fixture.app' });
    expect(again.status).toBe(429);
    const bad = await app.request('/api/submit/bulk', { method: 'POST', headers: { 'content-type': 'text/plain', authorization: 'Bearer pm_live_nope' }, body: 'x-fixture.app' });
    expect(bad.status).toBe(401);
    await engine.drain({ timeoutMs: 30_000 });
  });

  test('the page, the bare API address and /submit', async () => {
    const pageRes = await app.request('/submit/bulk');
    expect(pageRes.status).toBe(200);
    const html = await pageRes.text();
    expect(html).toContain('class="bulk-submit');
    expect(html.match(/<h1[\s>]/g)).toHaveLength(1);
    expect(html).toContain('<h2 class="bs-title">Paste your list</h2>');
    expect(html).toContain('/api/submit/bulk');
    expect(html).toContain('50 domains a day');
    expect(html).not.toContain('—');
    const bare = await app.request('/api/submit/bulk');
    expect(bare.status).toBe(302);
    expect(bare.headers.get('location')).toBe('/submit/bulk');
    expect((await app.request('/publish')).headers.get('location')).toBe('/console/submit');
  });

  test('/submit is the five-step page: Website, Screenshot, Review, Badge, Live', async () => {
    const res = await app.request('/submit');
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('class="guided-submit"');
    expect(html).toContain('data-action="/api/submit/bulk"');
    expect(html).toContain('data-site="localhost:3999"');
    expect([...html.matchAll(/<li data-step="(\w+)"/g)].map((m) => m[1])).toEqual(['website', 'screenshot', 'review', 'badge', 'live']);
    expect(html.match(/<h1[\s>]/g)).toHaveLength(1);
    expect(html).toContain('href="/console/submit"');
    expect(html).toContain('social.w3bs.org/intent/compose');
    expect(html).not.toContain('\u2014');
    // The header button leads here; the package's bare page is not served.
    expect(html).toContain('<a class="cta" href="/submit">Submit app</a>');
    const bare = await app.request('/api/submit/bulk/guided');
    expect(bare.status).toBe(302);
    expect(bare.headers.get('location')).toBe('/submit');
  });

  const post = (path, body, ip = '203.0.113.20') =>
    app.request(path, { method: 'POST', headers: { 'content-type': 'application/json', 'x-real-ip': ip }, body: JSON.stringify(body) });
  const waitFor = async (batchId, done, ms = 20_000) => {
    for (const end = Date.now() + ms; Date.now() < end; ) {
      await engine.tick();
      const s = await (await app.request(`/api/submit/bulk/${batchId}`)).json();
      if (done(s)) return s;
      await new Promise((r) => setTimeout(r, 30));
    }
    throw new Error('timed out');
  };

  test('guided: a review:true submission waits for its submitter, takes edits, then lists through the same rules', async () => {
    const res = await post('/api/submit/bulk', { url: 'https://guided-fixture.app', review: true });
    expect(res.status).toBe(202);
    const { batchId } = await res.json();
    const held = await waitFor(batchId, (s) => s.items[0]?.awaiting === 'review');
    expect(held.finished).toBe(false);
    expect(held.items[0].review.shortDescription).toBe('A notes app that syncs across devices.');
    expect(held.items[0].screenshot).toBe(`${SITE}/shots/${bulkMod.imageId('https://guided-fixture.app')}.png`);
    expect(held.guided.categories).toContain('Productivity');
    expect(held.guided.badge.required).toBe(false);
    // The badge step offers our by-site badge for this very site.
    expect(held.guided.badge.html).toBe(`<a href="${SITE}/for?site=guided-fixture.app"><img src="${SITE}/for.svg?site=guided-fixture.app" alt="Get it on pwamart" width="200" height="44" loading="lazy"></a>`);
    expect((await sql`select 1 as x from apps where origin = 'https://guided-fixture.app'`).length).toBe(0);

    // No badge on the homepage yet: not verified, and still publishable.
    const nb = await (await post(`/api/submit/bulk/${batchId}/badge`, {})).json();
    expect(nb.verified).toBe(false);

    // Links are refused in edits; a category that is not ours too.
    expect((await post(`/api/submit/bulk/${batchId}/review`, { shortDescription: 'Buy at https://spam.example' })).status).toBe(400);
    expect((await post(`/api/submit/bulk/${batchId}/review`, { category: 'Nonsense' })).status).toBe(400);

    const ok = await post(`/api/submit/bulk/${batchId}/review`, { name: 'Guided Notes', shortDescription: 'Notes that follow you.', category: 'Utilities', tags: 'notes, sync' });
    expect(ok.status).toBe(200);
    const done = await waitFor(batchId, (s) => s.finished);
    expect(done.items[0].state).toBe('done');
    expect(done.items[0].url).toBe(`${SITE}/apps/guided-notes`);
    const [a] = await sql`select a.*, p.claimable from apps a join publishers p on p.id = a.publisher_id where a.slug = 'guided-notes'`;
    expect(a).toMatchObject({ status: 'published', source: 'bulk', name: 'Guided Notes', summary: 'Notes that follow you.', category: 'utilities', claimable: true, badge_verified_at: null });
    // Publishing twice is refused.
    expect((await post(`/api/submit/bulk/${batchId}/review`, {})).status).toBe(409);
  });

  test('guided: a site that is not an installable web app is turned away before review', async () => {
    const { batchId } = await (await post('/api/submit/bulk', { url: 'plain-fixture.app', review: true })).json();
    const s = await waitFor(batchId, (x) => x.finished);
    expect(s.items[0]).toMatchObject({ state: 'rejected', reason: 'no web app manifest' });
  });

  test('guided: the badge on the homepage is found, and our own backlink check gives the listing its check mark', async () => {
    homepageExtra.set('badge-fixture.app', `<footer><a href="https://pwamart.com/for?site=badge-fixture.app"><img src="https://pwamart.com/for.svg?site=badge-fixture.app" alt="Get it on pwamart"></a></footer>`);
    // The engine looks for a link to the site's own host; SITE is localhost here, so name pwamart.com.
    const withBadge = bulkMod.createBulk({ ...engineOptions, badge: { ...bulkMod.guidedBadge(SITE), host: 'pwamart.com' } });
    bulkMod.setBulk(withBadge);
    try {
      const { batchId } = await (await post('/api/submit/bulk', { url: 'https://badge-fixture.app', review: true })).json();
      const wait = async (done) => {
        for (const end = Date.now() + 20_000; Date.now() < end; ) {
          await withBadge.tick();
          const s = await withBadge.status(batchId);
          if (done(s)) return s;
          await new Promise((r) => setTimeout(r, 30));
        }
        throw new Error('timed out');
      };
      await wait((s) => s.items[0]?.awaiting === 'review');
      const b = await (await post(`/api/submit/bulk/${batchId}/badge`, {})).json();
      expect(b.verified).toBe(true);
      expect((await post(`/api/submit/bulk/${batchId}/review`, {})).status).toBe(200);
      const s = await wait((x) => x.finished);
      expect(s.items[0].url).toBe(`${SITE}/apps/badge-fixture`);
      expect(badgeChecks).toContainEqual({ slug: 'badge-fixture', found: true });
      const [a] = await sql`select badge_verified_at from apps where slug = 'badge-fixture'`;
      expect(a.badge_verified_at).not.toBeNull();
    } finally {
      await withBadge.stop();
      bulkMod.setBulk(engine);
    }
  });

  test('an app page carries the share row: every network as a plain link, "<name>, found on <site>"', async () => {
    const res = await app.request('/apps/notes-fixture');
    expect(res.status).toBe(200);
    const html = await res.text();
    const row = /<div class="share-row"[\s\S]*?<\/div>/.exec(html)[0];
    const hrefs = [...row.matchAll(/<a data-net="([\w-]+)" href="([^"]+)"/g)].map((m) => [m[1], m[2].replace(/&amp;/g, '&')]);
    expect(hrefs.map(([id]) => id)).toEqual(['x', 'bluesky', 'w3bs', 'mastodon', 'linkedin', 'reddit', 'hn', 'threads', 'facebook', 'telegram', 'whatsapp', 'email']);
    const by = Object.fromEntries(hrefs);
    const said = encodeURIComponent('Notes Fixture, found on localhost:3999');
    const link = encodeURIComponent(`${SITE}/apps/notes-fixture`);
    expect(by.w3bs).toBe(`https://social.w3bs.org/intent/compose?text=${encodeURIComponent(`Notes Fixture, found on localhost:3999 ${SITE}/apps/notes-fixture`)}`);
    expect(by.x).toBe(`https://x.com/intent/post?text=${said}&url=${link}`);
    expect(by.bluesky).toStartWith('https://bsky.app/intent/compose?text=');
    expect(row).toContain(`data-copy-link="${SITE}/apps/notes-fixture"`);
    expect(row).not.toContain('<script');
    // The share and badge builder below is still there.
    expect(html).toContain('id="share"');
    expect(html).toContain('id="badge"');

    const api = await (await app.request('/api/v1/apps/notes-fixture/share')).json();
    expect(api.text).toBe('Notes Fixture, found on localhost:3999');
    expect(api.links.find((l) => l.id === 'w3bs').href).toBe(by.w3bs);
    expect((await app.request('/api/v1/apps/nothing-here/share')).status).toBe(404);
  });

  test('the IndexNow key file is served only for the configured key', async () => {
    process.env.INDEXNOW_KEY = 'abcdef0123456789';
    const res = await app.request('/abcdef0123456789.txt');
    expect(res.status).toBe(200);
    expect(await res.text()).toBe('abcdef0123456789');
    expect((await app.request('/0123456789abcdef.txt')).status).toBe(404);
    delete process.env.INDEXNOW_KEY;
  });

  test('unused screenshots are swept after a day; used ones stay', async () => {
    await sql`insert into bulk_images (id, origin, kind, mime, bytes, created_at) values (${bulkMod.imageId('https://gone.app')}, 'https://gone.app', 'screenshot', 'image/png', ${Buffer.from([1])}, now() - interval '2 days')`;
    await sql`update bulk_images set created_at = now() - interval '2 days'`;
    expect(await bulkMod.sweepImages({ sql })).toBe(1);
    const left = await sql`select id from bulk_images`;
    expect(left.map((x) => x.id)).toContain(bulkMod.imageId('https://notes-fixture.app'));
  });

  test('a bulk listing without a screenshot gets one on a later try', async () => {
    // threatcrush-disable-next-line sql-template-interpolation  postgres.js tagged template: ${} is a bound parameter
    await sql`update apps set screenshots = ${sql.json([{ src: 'https://games-fixture.app/m.png' }])} where slug = 'games-fixture'`;
    const png = new Uint8Array(30_000);
    const blank = { capture: async () => ({ errors: ['blank page'] }) };
    expect(await bulkMod.retryScreenshots({ sql, shooter: blank })).toEqual({ due: 1, taken: 0 });
    const real = { capture: async () => ({ desktop: { bytes: png, mime: 'image/png', width: 1280, height: 900, via: 'fake' }, errors: [] }) };
    expect(await bulkMod.retryScreenshots({ sql, shooter: real })).toEqual({ due: 1, taken: 1 });
    const [g] = await sql`select screenshots from apps where slug = 'games-fixture'`;
    expect(g.screenshots[0].src).toBe(`${SITE}/shots/${bulkMod.imageId('https://games-fixture.app')}.png`);
    expect(g.screenshots[1].src).toBe('https://games-fixture.app/m.png');
    expect(await bulkMod.retryScreenshots({ sql, shooter: real })).toEqual({ due: 0, taken: 0 });
  });

  test('MCP bulk_submit and bulk_status', async () => {
    const rpc = async (name, args) =>
      (await (await app.request('/mcp', { method: 'POST', headers: { 'content-type': 'application/json', 'x-real-ip': '192.0.2.9' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }) })).json()).result;
    const sub = await rpc('bulk_submit', { domains: ['plain-fixture.app'] });
    expect(sub.isError).toBeFalsy();
    const { batchId } = JSON.parse(sub.content[0].text);
    await engine.drain({ timeoutMs: 20_000 });
    const st = JSON.parse((await rpc('bulk_status', { batchId })).content[0].text);
    expect(st.finished).toBe(true);
    expect(st.items[0]).toMatchObject({ state: 'rejected', reason: 'no web app manifest' });
  });

  test('MCP: bulk_submit review=true, bulk_status shows the held listing, bulk_badge, bulk_review, share_links', async () => {
    reports.set('https://mcp-fixture.app', installable('https://mcp-fixture.app', { name: 'Mcp Fixture' }));
    const rpc = async (name, args) =>
      (await (await app.request('/mcp', { method: 'POST', headers: { 'content-type': 'application/json', 'x-real-ip': '192.0.2.10' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }) })).json()).result;
    const read = (r) => JSON.parse(r.content[0].text);
    const { batchId } = read(await rpc('bulk_submit', { domains: 'mcp-fixture.app', review: true }));
    let st;
    for (const end = Date.now() + 20_000; Date.now() < end; ) {
      await engine.tick();
      st = read(await rpc('bulk_status', { batchId }));
      if (st.items[0]?.awaiting) break;
      await new Promise((r) => setTimeout(r, 30));
    }
    expect(st.items[0]).toMatchObject({ awaiting: 'review', review: { category: 'Productivity' } });
    expect(st.categories).toContain('Games');
    expect(read(await rpc('bulk_badge', { batchId })).verified).toBe(false);
    const pub = await rpc('bulk_review', { batchId, name: 'Mcp Fixture', shortDescription: 'Listed by an agent.' });
    expect(pub.isError).toBeFalsy();
    await engine.drain({ timeoutMs: 20_000 });
    st = read(await rpc('bulk_status', { batchId }));
    expect(st.items[0]).toMatchObject({ state: 'done', url: `${SITE}/apps/mcp-fixture` });
    const share = read(await rpc('share_links', { slug: 'mcp-fixture' }));
    expect(share.text).toBe('Mcp Fixture, found on localhost:3999');
    expect(share.links.map((l) => l.id)).toContain('w3bs');
  });
});
