import { createHash } from 'node:crypto';
import { db } from '@pwamart/db';
import { Rejection, clientIp, createBulkSubmit, createDefaultAi, createScreenshotter, pgStore, pingIndexNow } from '@profullstack/bulk-submit';
import { createHandler } from '@profullstack/bulk-submit/hono';
import { renderGuidedWidget } from '@profullstack/bulk-submit/guided';
import { renderWidget } from '@profullstack/bulk-submit/ui';
import { appBadgeRow, checkBadge, siteSnippet } from './badge.js';
import { ADULT, ADULT_LABEL, CATEGORIES, config } from './config.js';
import { staffListing } from './imports.js';
import { InspectError, inspect } from './inspect.js';

/**
 * Bulk submit: paste a list of domains at /submit/bulk (or POST them to
 * /api/submit/bulk) and each one is validated, scanned, described, screenshotted
 * and listed with no human step, through @profullstack/bulk-submit (the engine
 * behind the bulk pages across the fleet; Unraid Community Apps' Validate, Scan,
 * Submit flow without the person clicking through it).
 *
 * The engine owns intake, DNS/SSRF/HTTPS/parked/duplicate checks, ThreatCrush
 * reputation, adult and noindex detection, the one AI call (c0mpute first, then
 * Anthropic/OpenAI: short and long description, a category from ours, tags,
 * quality, spam), screenshots, retries and progress over SSE. Its queue lives in
 * Postgres (bulk_submit_batches, bulk_submit_items).
 *
 * pwamart's side:
 *  - pwamart lists installable web apps. `exists()` runs in the engine's validate
 *    stage, so that is where our own inspector (inspect.js) runs too: a site with
 *    no web app manifest is rejected there ("no web app manifest") before any AI
 *    call, and one whose manifest fails a required check is rejected with the
 *    checks it failed. upsert() checks again on the inspection it lists from.
 *  - Listings go through staffListing (imports.js), source 'bulk': published under
 *    an unclaimed publisher for the domain, which the real owner claims later with
 *    the usual proof (DNS TXT, manifest, well-known file, meta tag).
 *  - The home page screenshot is kept in bulk_images and served at /shots/<id>.<ext>
 *    (the container has no volume), first in the listing's screenshots.
 *  - Adult sites (the engine's detector or the model's own pick) go in Adult (18+),
 *    which signed-out readers never see, and are never pinged to IndexNow.
 *  - Caps per 24 h: 50 domains per address without an account, 1,000 per account
 *    (session or pm_live_ key), none for staff.
 *
 * The guided flow (/submit) is the same engine for one app: Website, Screenshot,
 * Review, Badge, Live. POST { url, review: true } holds the listing before publish
 * until its submitter has read it (POST {base}/:batchId/review, with edits or {}),
 * or for 30 minutes. It lists through the same adapter, so every rule above holds.
 * The badge step offers our by-site badge (badge.js siteSnippet); it is optional,
 * and the listing only gets its check mark from our own backlink check.
 */

export const BULK_BASE = '/api/submit/bulk';
/** The same API under /api/v1, where the CLI client and the MCP tools call. */
export const BULK_V1 = '/api/v1/submit/bulk';
export const BULK_PAGE = '/submit/bulk';
/** The guided page: one app, five steps. */
export const GUIDED_PAGE = '/submit';
export const BULK_CAPS = { anonymous: 50, member: 1000, maxPerSubmit: 1000 };
/** Accounts with this prefix never use up an allowance (staff). */
export const UNLIMITED_PREFIX = 'admin:';
/** The house 4B models that answer on c0mpute (the 7B/9B defaults often have no live node). */
export const BULK_C0MPUTE_MODELS = ['huihui_ai/qwen3.5-abliterated:4b', 'qwen3:4b', 'gemma3:4b'];
/** Below this a PNG is a blank or error page, not a screenshot (example.com is 77 KB). */
export const MIN_SHOT_BYTES = 12_000;

const EXT = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };
export const SHOT_FILE = /^([a-f0-9]{24})\.(png|jpg|webp)$/;

/** The labels the model chooses from: our 18 categories, then Adult (18+). */
export const bulkCategories = () => [...CATEGORIES.map(([, label]) => label), ADULT_LABEL];
const BY_LABEL = new Map([...CATEGORIES.map(([k, l]) => [l.toLowerCase(), k]), [ADULT_LABEL.toLowerCase(), ADULT]]);
const KEYS = new Set([...CATEGORIES.map(([k]) => k), ADULT]);

/** The model's label (or a key) -> our category key; adult wins over anything else. */
export function categoryKey(label, { adult = false } = {}) {
  if (adult) return ADULT;
  const s = String(label ?? '').trim().toLowerCase();
  return BY_LABEL.get(s) ?? (KEYS.has(s) ? s : 'productivity');
}

/** Why an inspection is not a listable PWA, or null when it is. */
export function pwaProblem(report) {
  if (!report?.manifest) return 'no web app manifest';
  if (report.installable) return null;
  const failed = (report.checks ?? []).filter((c) => c.level === 'required' && !c.ok).map((c) => c.label.toLowerCase());
  return `not installable: ${failed.join(', ') || 'a required check failed'}`;
}

export const imageId = (origin) => createHash('sha256').update(String(origin)).digest('hex').slice(0, 24);

/**
 * The inspector with a short memory: validate (exists) and publish (upsert) read
 * the same site minutes apart. Inspector refusals become rejections; anything else
 * (a timeout) is thrown as it is, for the engine to retry.
 */
export function cachedInspector(inspectFn = inspect, { ttlMs = 15 * 60_000, max = 500 } = {}) {
  const cache = new Map();
  return async function inspectOrigin(url, { fresh = false } = {}) {
    const key = String(url);
    const hit = cache.get(key);
    if (!fresh && hit && Date.now() - hit.at < ttlMs) return hit.report;
    let report;
    try {
      report = await inspectFn(key);
    } catch (err) {
      if (err instanceof InspectError) throw new Rejection(err.message);
      throw err;
    }
    if (cache.size >= max) cache.delete(cache.keys().next().value);
    cache.set(key, { at: Date.now(), report });
    return report;
  };
}

/** The site contract: our categories, our duplicate and PWA checks, our listing, our picture storage. */
export function bulkAdapter({ sql = db(), inspectFn = inspect, siteUrl = () => config.siteUrl, indexNow = null, ping = pingIndexNow, badgeRow = appBadgeRow, badgeCheck = checkBadge } = {}) {
  const read = cachedInspector(inspectFn);
  const site = () => (typeof siteUrl === 'function' ? siteUrl() : siteUrl).replace(/\/$/, '');
  // threatcrush-disable-next-line sql-template-interpolation  postgres.js tagged template: ${} is a bound parameter
  const listed = async (origin) => (await sql`select 1 as x from apps where origin = ${origin} and status <> 'removed' limit 1`).length > 0;
  // The engine saw a link to us on the homepage. Our own check (badge.js) decides the
  // check mark: it wants the link to be the listing or the by-site badge.
  const confirmBadge = async (url) => {
    const slug = String(url ?? '').split('/apps/')[1]?.split(/[/?#]/)[0];
    const row = slug ? await badgeRow(slug).catch(() => null) : null;
    if (row) await badgeCheck(row, { siteUrl: site() }).catch((err) => console.error(`[bulk] badge ${slug}: ${err.message}`));
  };
  return {
    name: 'pwamart.com, the app store for installable web apps (PWAs)',
    categories: bulkCategories,
    async exists(origin) {
      if (await listed(origin)) return true;
      // Called in the validate stage: the PWA check runs here so a site with no
      // manifest is turned away before the AI call, with the reason on screen.
      const report = await read(`${origin}/`);
      if (report.origin !== origin && (await listed(report.origin))) return true;
      const problem = pwaProblem(report);
      if (problem) throw new Rejection(problem);
      return false;
    },
    async saveImage({ origin, kind, bytes, mime, width, height }) {
      const ext = EXT[String(mime).split(';')[0].trim().toLowerCase()];
      if (kind !== 'screenshot' || !ext || !bytes?.length || bytes.length > 4_000_000) return null;
      const id = imageId(origin);
      await sql`
        insert into bulk_images (id, origin, kind, mime, width, height, bytes)
        values (${id}, ${origin}, ${kind}, ${mime}, ${width ?? null}, ${height ?? null}, ${Buffer.from(bytes)})
        on conflict (id) do update set mime = excluded.mime, width = excluded.width, height = excluded.height,
          bytes = excluded.bytes, created_at = now()`;
      return `${site()}/shots/${id}.${ext}`;
    },
    async upsert(record) {
      const report = await read(`${record.origin}/`);
      const problem = pwaProblem(report);
      if (problem) throw new Rejection(problem);
      const adult = Boolean(record.adult) || categoryKey(record.category) === ADULT;
      const category = categoryKey(record.category, { adult });
      const desktop = record.screenshots?.desktop;
      const ours = desktop?.url?.startsWith(`${site()}/shots/`)
        ? [{ src: desktop.url, sizes: `${desktop.width}x${desktop.height}`, label: 'Home page', form: 'wide' }]
        : [];
      const host = new URL(report.origin).hostname.replace(/^www\./, '');
      const list = () => staffListing(
        // A submitter who edited the listing in the guided flow chose the name; otherwise the manifest's.
        { name: (record.edited && record.name) || report.app.name || record.name, url: report.url, description: record.longDescription, tags: record.tags },
        {
          category,
          sql,
          source: 'bulk',
          report,
          summary: record.shortDescription,
          screenshots: [...ours, ...(report.app.screenshots ?? [])].slice(0, 8),
          bio: `Listed through pwamart bulk submit. Unclaimed: the owner of ${host} can claim it.`,
        },
      );
      // Two apps of the same name listed at once can race for a slug: the loser picks the next one.
      let r;
      for (let attempt = 0; ; attempt++) {
        try {
          r = await list();
          break;
        } catch (err) {
          if (err?.code !== '23505' || attempt >= 2) throw err;
        }
      }
      if (r.result === 'exists') throw new Rejection(`already listed (${site()}/apps/${r.slug})`);
      if (r.result !== 'published') throw new Rejection(r.detail ?? `not listed (${r.result})`);
      const url = `${site()}/apps/${r.slug}`;
      // Adult listings stay out of every index; everything else is pinged to Bing and Yandex.
      if (!adult && indexNow?.key) ping(indexNow, [url]).catch(() => {});
      if (record.badgeVerified) await confirmBadge(url);
      return { url };
    },
    /** The badge was found after the listing went live (guided flow, Verify). */
    badgeVerified: ({ url }) => confirmBadge(url),
    // Adult sites are listed under Adult (18+) rather than refused; noindex sites asked not to be listed.
    policy: { adult: 'flag', noindex: 'reject', minQuality: 35 },
  };
}

/** The engine's screenshotter, minus blank pictures (a site that answers a headless browser "Not found"). */
export function nonBlankScreenshots(inner = createScreenshotter({ sizes: ['desktop'] }), min = MIN_SHOT_BYTES) {
  return {
    providers: inner.providers ?? [],
    async capture(url) {
      const r = await inner.capture(url).catch((err) => ({ errors: [err.message] }));
      if (r.desktop && r.desktop.bytes.length < min) return { errors: [...(r.errors ?? []), `${r.desktop.via}: blank page (${r.desktop.bytes.length} bytes)`] };
      return { desktop: r.desktop, errors: r.errors ?? [] };
    },
    close: () => inner.close?.(),
  };
}

/** The store, except that staff accounts never use up an allowance. */
export function uncappedStaff(store) {
  return {
    get kind() {
      return store.kind;
    },
    init: () => store.init(),
    createBatch: (batch, items) => store.createBatch(batch, items),
    getBatch: (id) => store.getBatch(id),
    listItems: (id) => store.listItems(id),
    getItem: (id) => store.getItem(id),
    claim: (opts) => store.claim(opts),
    updateItem: (id, patch) => store.updateItem(id, patch),
    countItems: async (opts) => (opts.account?.startsWith(UNLIMITED_PREFIX) ? 0 : store.countItems(opts)),
    pending: () => store.pending(),
  };
}

export const indexNowConfig = (env = process.env, siteUrl = config.siteUrl) =>
  env.INDEXNOW_KEY ? { key: env.INDEXNOW_KEY, keyLocation: `${siteUrl.replace(/\/$/, '')}/${env.INDEXNOW_KEY}.txt` } : null;

/** The engine. Tests pass their own store, fetcher, screenshotter, AI and inspector. */
export function createBulk({ sql = db(), env = process.env, inspectFn, badgeCheck, store, ...options } = {}) {
  const models = (env.PWAMART_BULK_C0MPUTE_MODELS ?? '').split(',').map((m) => m.trim()).filter(Boolean);
  // Someone is usually watching the paste page: c0mpute gets 30 s before Anthropic is asked.
  const timeoutMs = Number(env.PWAMART_BULK_C0MPUTE_TIMEOUT_MS) || 30_000;
  const ai = options.ai ?? createDefaultAi({ env, c0mpute: { models: models.length ? models : BULK_C0MPUTE_MODELS, timeoutMs, stallMs: Math.min(timeoutMs, 30_000) } });
  return createBulkSubmit({
    adapter: bulkAdapter({ sql, ...(inspectFn && { inspectFn }), ...(badgeCheck && { badgeCheck }), indexNow: indexNowConfig(env) }),
    badge: guidedBadge(),
    store: store ?? uncappedStaff(pgStore((text, params) => sql.unsafe(text, params ?? []))),
    screenshot: nonBlankScreenshots(),
    // upsert pings IndexNow itself, for the listing page and never for an adult one.
    indexNow: false,
    limits: { maxPerSubmit: BULK_CAPS.maxPerSubmit, perAccountPerDay: BULK_CAPS.member, perIpPerDay: BULK_CAPS.anonymous, anonymous: true },
    concurrency: Number(env.PWAMART_BULK_CONCURRENCY) || 3,
    onEvent: (e) => {
      if (e.type === 'error') console.error(`[bulk] ${e.error?.message ?? e.error}`);
    },
    ...options,
    ai,
  });
}

/**
 * The Badge step: our existing by-site badge (the one the shared footer uses), so
 * the snippet is known before the listing has a slug. Optional, as it always was.
 */
export function guidedBadge(siteUrl = config.siteUrl) {
  const site = siteUrl.replace(/\/$/, '');
  return {
    url: `${site}/`,
    host: new URL(site).hostname,
    html: (record) => {
      let host = 'your-app.example';
      try {
        host = new URL(record.origin).hostname.replace(/^www\./, '');
      } catch {}
      return siteSnippet(site, host);
    },
    required: false,
    dofollow: false,
  };
}

let engine = null;
/** The process-wide engine (created on first use, so the app loads without a database). */
export const bulk = () => (engine ??= createBulk());
/** Tests swap in their own engine. */
export const setBulk = (b) => {
  engine = b;
};

/**
 * Mount the API at /api/submit/bulk and /api/v1/submit/bulk: POST a list, GET
 * {base}/:batchId for status, ?stream=1 for SSE. `identify(c)` says who is asking:
 * { account, ip }, or null to refuse (a bad API key).
 */
export function mountBulk(app, { identify, engine: get = bulk, worker = true, publicOrigin = () => config.siteUrl } = {}) {
  const who = new WeakMap();
  // Built per request (a closure, nothing more), so a swapped engine (setBulk) is the one used.
  const handler = (base) =>
    createHandler(get(), { basePath: base, identify: (req) => who.get(req) ?? null, page: false, guided: false, worker, maxBodyBytes: 1_000_000, publicOrigin: publicOrigin() });
  for (const base of [BULK_BASE, BULK_V1]) {
    const route = async (c) => {
      if (c.req.method === 'GET' && c.req.path.replace(/\/$/, '') === base) return c.redirect(BULK_PAGE, 302);
      if (c.req.method === 'GET' && c.req.path.replace(/\/$/, '') === `${base}/guided`) return c.redirect(GUIDED_PAGE, 302);
      if (c.req.method === 'POST') who.set(c.req.raw, await identify(c));
      return (await handler(base)(c.req.raw)) ?? c.json({ error: 'not found' }, 404);
    };
    app.all(base, route);
    app.all(`${base}/*`, route);
  }
}

/** Who a request is, for the caps: staff are unlimited, an account gets 1,000 a day, an address 50. */
export function whoFor(user, ip) {
  if (!user) return { account: null, ip };
  return { account: `${user.is_admin ? UNLIMITED_PREFIX : 'user:'}${user.id}`, ip };
}
export { clientIp, Rejection };

/* -------------------------------------------------------------- the page -- */

/** pwamart's colors for the widget (store.css custom properties), after the package's own rules. */
export const BULK_THEME = `
.bulk-submit{--bs-accent:var(--orange);--bs-pass:var(--green);--bs-fail:#b3261e;--bs-flag:var(--warn);--bs-bg:var(--card);--bs-fg:var(--ink);--bs-muted:var(--muted);--bs-border:var(--line);--bs-radius:var(--radius);--bs-font:var(--sans);--bs-mono:var(--mono);max-width:none}
.bulk-submit button{color:#fff}
.bulk-submit .bs-title{font:600 22px/1.2 var(--sans);margin:0 0 8px;letter-spacing:0}
`;

export function bulkWidget() {
  // The page has its own h1; the widget's heading becomes a section heading.
  return renderWidget({
    action: BULK_BASE,
    title: 'Paste your list',
    intro:
      'Paste one domain or a thousand: one per line, or separated by commas or spaces (CSV, JSON and OPML work too). Each one is validated (DNS, HTTPS, not parked, not already listed, has an installable web app manifest), scanned (reputation, adult, noindex), read and described, screenshotted and listed on its own. Nothing waits for a person, and every pass or fail says why.',
    placeholder: 'yourapp.com\nhttps://another.app\nthird.dev',
    button: 'Validate, scan and list',
  }).replace(/<h1>([\s\S]*?)<\/h1>/, '<h2 class="bs-title">$1</h2>');
}

/** pwamart's colors for the guided widget and its share row. */
export const GUIDED_THEME = `
.guided-submit{--bs-accent:var(--orange);--bs-pass:var(--green);--bs-fail:#b3261e;--bs-bg:var(--card);--bs-fg:var(--ink);--bs-muted:var(--muted);--bs-border:var(--line);--bs-radius:var(--radius);--bs-font:var(--sans);--bs-mono:var(--mono);max-width:none;padding:0;background:transparent}
.guided-submit .gs-title{font:600 22px/1.2 var(--sans);margin:0 0 6px;letter-spacing:0;text-align:center}
.guided-submit .gs-panel{background:var(--card)}
.guided-submit input[type=text],.guided-submit select,.guided-submit textarea{background:var(--paper)}
.guided-submit .pf-share{--sh-border:var(--line);--sh-accent:var(--orange)}
`;

/** The five-step widget (Website, Screenshot, Review, Badge, Live) for /submit. */
export function guidedWidget(siteUrl = config.siteUrl) {
  return renderGuidedWidget({
    action: BULK_BASE,
    site: new URL(siteUrl).host,
    badge: true,
    title: 'Paste your app\u2019s URL',
    intro: 'We check that it installs, take a screenshot and write the listing. You review it, and it goes live.',
    placeholder: 'https://yourapp.com',
    rules: 'Installable web apps only: the site needs a web app manifest that passes the install checks. Parked, spam and unsafe sites are turned away automatically.',
  }).replace(/<h1>([\s\S]*?)<\/h1>/, '<h2 class="gs-title">$1</h2>');
}

/* --------------------------------------------------------------- images -- */

/** A stored screenshot, or null. */
export async function readImage(file, sql = db()) {
  const m = SHOT_FILE.exec(String(file));
  if (!m) return null;
  // threatcrush-disable-next-line sql-template-interpolation  postgres.js tagged template: ${} is a bound parameter
  const [row] = await sql`select mime, bytes from bulk_images where id = ${m[1]}`;
  return row ? { mime: row.mime, bytes: row.bytes } : null;
}

/** Screenshots no listing uses (the domain was rejected after enrich, or the listing went), after a day. */
export async function sweepImages({ sql = db(), olderThan = '1 day' } = {}) {
  const gone = await sql`
    delete from bulk_images b where b.created_at < now() - ${olderThan}::interval
      and not exists (select 1 from apps a where a.screenshots::text like '%/shots/' || b.id || '.%')
    returning b.id`;
  return gone.length;
}

/**
 * A bulk listing whose screenshot failed (a blank page, the relay busy) gets
 * another try every few hours for its first two days: the picture goes first in
 * its screenshots once one is taken. Nothing waits for a person.
 */
export async function retryScreenshots({ sql = db(), shooter = nonBlankScreenshots(), max = 5, withinDays = 2 } = {}) {
  const adapter = bulkAdapter({ sql });
  // threatcrush-disable-next-line sql-template-interpolation  postgres.js tagged template: ${} is a bound parameter
  const due = await sql`
    select id, url, origin, screenshots from apps
    where source = 'bulk' and status = 'published' and published_at > now() - make_interval(days => ${withinDays})
      and screenshots::text not like '%/shots/%'
    order by published_at limit ${max}`;
  let taken = 0;
  for (const a of due) {
    const r = await shooter.capture(a.url).catch(() => ({}));
    if (!r.desktop) continue;
    const src = await adapter.saveImage({ origin: a.origin, kind: 'screenshot', ...r.desktop });
    if (!src) continue;
    const shots = [{ src, sizes: `${r.desktop.width}x${r.desktop.height}`, label: 'Home page', form: 'wide' }, ...(a.screenshots ?? [])].slice(0, 8);
    // threatcrush-disable-next-line sql-template-interpolation  postgres.js tagged template: ${} is a bound parameter
    await sql`update apps set screenshots = ${sql.json(shots)}, updated_at = now() where id = ${a.id}`;
    taken++;
  }
  return { due: due.length, taken };
}
