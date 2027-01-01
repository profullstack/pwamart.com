import { randomBytes } from 'node:crypto';
import { db, orgs } from '@pwamart/db';
import { createCheckout, paymentsEnabled, settleWebhook, verifyWebhook } from '@pwamart/payments';
import { Hono } from 'hono';
import { getCookie } from 'hono/cookie';
import * as auth from './auth.js';
import { applyPurchase, billingState, currentPlan, quote, setRenew } from './billing.js';
import { checkClaim, shapeClaim, staffListing, startClaim } from './imports.js';
import { follow as followFn } from './releases.js';
import { vapidKeysFromEnv } from '@profullstack/notifications/server';
import { FEATURES, PUBLISHER_FILTERS, PUBLISHER_SORTS, categoryCounts, featureKey, surfaceCounts, getApp, getPublisher, isAdult, listApps, listPublishers, publisherIsAdult, recordInstall, reviewsFor, shape, slugIsAdult } from './catalog.js';
import { ADULT, ADULT_LABEL, ADULT_SIGNIN, CATEGORIES, CATEGORY_NAMES, PLANS, config } from './config.js';
import { InspectError, featureColumns, inspect, verifyOrigin } from './inspect.js';
import { SURFACES, cleanSurfaceSet, detectSurfaces, keysOf, mergeSurfaces, surfaceKey, w3bsCatalog } from './surfaces.js';
import { allCollections, collectionApps, getCollection, summarize } from './collections.js';
import { sharedHost } from './shared-hosts.js';
import { send, sendAppPublished, sendAppSubmitted, sendLoginLink, sendOrgInvite } from './mail.js';
import * as newsletter from './newsletter.js';
import { appBadgeRow, appBySite, badgeSnippets, checkBadge, siteHost, siteSnippet } from './badge.js';
import * as karma from './karma.js';
import { CommentError, addComment, commentsFor, deleteComment, payReview, share as shareApp, unvote, upvote, votedSlugs, voteState } from './community.js';
import { mountProfileRoutes, validateProfile } from '@profullstack/profile';
import { profiles } from './user-profile.js';
import * as credits from './credits.js';
import { COINPAY_EMAIL_DOMAIN } from './coinpay-signin.js';
import * as conversions from './conversions.js';

/**
 * /api/v1: the only thing any client talks to. The store pages, the publisher
 * console, the CLI, the TUI, the desktop app and the MCP servers all use these
 * routes, with a session cookie or a `pm_live_` API key.
 */
export const api = new Hono();

class HttpError extends Error {
  constructor(status, message, extra) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}
const fail = (status, message, extra) => {
  throw new HttpError(status, message, extra);
};

api.onError((err, c) => {
  if (err instanceof HttpError) return c.json({ error: err.message, ...(err.extra ?? {}) }, err.status);
  if (err instanceof InspectError) return c.json({ error: err.message }, 422);
  if (err?.status === 403 && err?.code === 'FORBIDDEN') return c.json({ error: err.message }, 403);
  if (err?.code === '23505') return c.json({ error: 'that name is taken' }, 409);
  if (err?.code === '23514') return c.json({ error: 'a value is not allowed (slugs are a-z, 0-9 and dashes)' }, 400);
  if (err?.code === '22P02') return c.json({ error: 'invalid value' }, 400);
  console.error('[api]', err);
  return c.json({ error: 'internal error' }, 500);
});

async function body(c) {
  try {
    const b = await c.req.json();
    return b && typeof b === 'object' ? b : {};
  } catch {
    return {};
  }
}
const str = (v, max = 500) => {
  if (v === undefined || v === null) return null;
  const s = String(v).trim();
  return s ? s.slice(0, max) : null;
};
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const slugify = (s) =>
  String(s ?? '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
const httpsUrl = (v) => {
  const s = str(v, 2000);
  if (!s) return null;
  try {
    const u = new URL(s);
    return u.protocol === 'https:' ? u.href : null;
  } catch {
    return null;
  }
};

/* ------------------------------------------------------------------ who -- */

export async function currentUser(c) {
  const bearer = c.req.header('authorization');
  // Three ways in: a browser session, an API key (pm_live_…), or an OAuth 2.1
  // access token from `pwamart login` (pm_at_…).
  const user = !bearer
    ? await auth.userFromSession(getCookie(c, config.session.cookie))
    : /^Bearer\s+pm_at_/i.test(bearer)
      ? await (await import('./oauth.js')).userFromAccessToken(bearer)
      : await auth.userFromApiKey(bearer);
  // Staff by address only when the address was proved here (magic link). A CoinPay
  // account carries a placeholder address, so CoinPay's unverified email never counts.
  const address = user?.email?.toLowerCase() ?? '';
  if (user && !user.is_admin && !address.endsWith(`@${COINPAY_EMAIL_DOMAIN}`) && config.adminEmails.includes(address)) {
    await db()`update users set is_admin = true where id = ${user.id}`;
    user.is_admin = true;
  }
  return user;
}

async function requireUser(c) {
  const u = await currentUser(c);
  if (!u) fail(401, 'sign in first');
  return u;
}

/* ----------------------------------------------------- adult category -- */

const ROBOTS_OFF = 'noindex, nofollow';

/**
 * Every /apps/:slug route, read or write: an adult listing answers only a
 * signed-in member or a valid account key. Never a 404, so a member following a
 * link is told to sign in. What it does answer is marked noindex.
 */
async function adultGate(c, next) {
  if (!(await slugIsAdult(c.req.param('slug')))) return next();
  const user = await currentUser(c).catch(() => null);
  if (!user) return c.json({ error: ADULT_SIGNIN, signin: `${config.siteUrl}/signin` }, 401, { 'x-robots-tag': ROBOTS_OFF });
  await next();
  c.header('x-robots-tag', ROBOTS_OFF);
}
// In Hono this pattern also matches /apps/<slug> itself.
api.use('/apps/:slug/*', adultGate);

/** For a route that names an adult thing some other way (a site, a publisher): 401 unless signed in. */
async function requireMemberForAdult(c) {
  const user = await currentUser(c).catch(() => null);
  if (!user) fail(401, ADULT_SIGNIN, { signin: `${config.siteUrl}/signin` });
  c.header('x-robots-tag', ROBOTS_OFF);
  return user;
}

/* ---------------------------------------------------------------- plans -- */

/** The account's plan right now (billing.js: paid periods; staff are unlimited). */
export const planFor = (userId) => currentPlan(userId);

/** Publishers and apps across every org this account created. */
export async function usageFor(userId) {
  const [u] = await db()`
    select
      (select count(*) from publishers p join organizations o on o.id = p.org_id where o.created_by = ${userId})::int as publishers,
      (select count(*) from apps a join publishers p on p.id = a.publisher_id join organizations o on o.id = p.org_id
        where o.created_by = ${userId} and a.status <> 'removed')::int as apps`;
  return u;
}

/** Limits are charged to the account that created the org the thing lives in. */
async function assertRoom(orgId, what) {
  const [o] = await db()`select created_by from organizations where id = ${orgId}`;
  const plan = await planFor(o.created_by);
  const usage = await usageFor(o.created_by);
  const limit = plan[what];
  if (limit !== null && usage[what] >= limit) {
    const next = what === 'publishers' ? (plan.key === 'free' ? 'Pro ($10/yr) for 10' : 'Unlimited ($199/yr)') : plan.key === 'free' ? 'Pro ($10/yr) for 100' : 'Unlimited ($199/yr)';
    fail(402, `the ${plan.name} plan allows ${limit} ${what}; upgrade to ${next}`, { plan: plan.key, limit, upgrade: '/pricing' });
  }
}

async function requireTeamsPlan(userId) {
  const plan = await planFor(userId);
  if (!plan.teams) fail(402, 'shared orgs, teams and projects are on the Unlimited plan ($199/yr)', { upgrade: '/pricing' });
  return plan;
}

/* --------------------------------------------------------------- access -- */

async function orgRole(orgId, userId, role = 'member') {
  return orgs.requireRole(db(), { orgId, userId, role });
}

async function publisherFor(c, slug, role = 'member') {
  const user = await requireUser(c);
  const [p] = await db()`select * from publishers where slug = ${String(slug).toLowerCase()}`;
  if (!p) fail(404, 'no such publisher');
  if (!user.is_admin) await orgRole(p.org_id, user.id, role).catch(() => fail(404, 'no such publisher'));
  return { user, publisher: p };
}

async function appFor(c, slug) {
  const user = await requireUser(c);
  const row = await getApp(slug, { includeDrafts: true });
  if (!row) fail(404, 'no such app');
  const [p] = await db()`select org_id from publishers where id = ${row.publisher_id}`;
  if (!user.is_admin) await orgRole(p.org_id, user.id, 'member').catch(() => fail(404, 'no such app'));
  return { user, row, orgId: p.org_id };
}

async function personalOrg(user) {
  return orgs.ensurePersonalOrg(db(), { userId: user.id, name: user.email.split('@')[0] });
}

/* -------------------------------------------------------------- sign-in -- */

api.post('/auth/link', async (c) => {
  const fields = await body(c);
  const e = str(fields.email, 254)?.toLowerCase();
  if (!e || !EMAIL.test(e)) return c.json({ error: 'enter a valid email address' }, 400);
  // The sign-up form carries the shared profile fields (@profullstack/profile);
  // plain sign-in does not and is never asked for them. Checked before any link
  // exists; the fields ride the token and are saved when the link is spent.
  let profile = null;
  if (fields.signup === true) {
    const check = validateProfile({ ...fields, email: e });
    if (!check.ok) return c.json({ error: 'some fields need fixing', errors: check.errors }, 400);
    profile = check.profile;
  }
  // An invite (/i/<code>) or ?ref= this browser picked up rides the link, so the
  // email can be opened anywhere. Only a brand-new account ever uses them.
  const invite = credits.canonicalInvite(fields.invite ?? getCookie(c, credits.INVITE_COOKIE));
  const ref = credits.cleanRef(fields.ref ?? getCookie(c, credits.REF_COOKIE));
  // Same answer whether or not the address has an account.
  try {
    await sendLoginLink({ email: e, url: await auth.createLoginLink(e, { profile, invite, ref }) });
  } catch (err) {
    console.error(`[auth] could not send link: ${err?.message ?? err}`);
  }
  return c.json({ ok: true, sent: true });
});

api.post('/auth/signout', async (c) => {
  await auth.endSession(getCookie(c, config.session.cookie));
  c.header('set-cookie', auth.sessionCookie('', { clear: true }));
  return c.json({ ok: true });
});

api.post('/auth/passkey/register/options', async (c) => {
  const user = await requireUser(c);
  return c.json(await auth.passkeyRegistrationOptions(user));
});
api.post('/auth/passkey/register/verify', async (c) => {
  const user = await requireUser(c);
  const { response, challengeId } = await body(c);
  const ok = await auth.verifyPasskeyRegistration({ user, response, challengeId }).catch(() => false);
  return ok ? c.json({ ok: true }) : c.json({ error: 'that passkey could not be saved' }, 400);
});
api.post('/auth/passkey/login/options', async (c) => c.json(await auth.passkeyAuthenticationOptions()));
api.post('/auth/passkey/login/verify', async (c) => {
  const { response, challengeId } = await body(c);
  const s = await auth
    .verifyPasskeyAuthentication({ response, challengeId, userAgent: c.req.header('user-agent') })
    .catch(() => null);
  if (!s) return c.json({ error: 'that passkey did not work; use the email link instead' }, 401);
  c.header('set-cookie', auth.sessionCookie(s.sessionId));
  return c.json({ ok: true });
});

/* ------------------------------------------------------------- account -- */

// GET/PUT/PATCH /api/v1/me/profile: the package's own handlers, for any caller
// (session, API key or OAuth token). CoinPay and passkey accounts fill it here.
mountProfileRoutes(api, {
  path: '/me/profile',
  store: profiles,
  getUser: async (_req, c) => {
    const user = await currentUser(c);
    return user ? { id: user.id, email: user.email } : null;
  },
});

api.get('/me', async (c) => {
  const user = await requireUser(c);
  await personalOrg(user);
  const [plan, usage, myOrgs, publishers, passkeys] = await Promise.all([
    planFor(user.id),
    usageFor(user.id),
    orgs.listOrgsForUser(db(), user.id),
    db()`select p.slug, p.name, p.verified, p.verified_by, p.verified_domain, p.website, p.avatar_url, p.org_id, o.name as org_name,
                (select count(*) from apps a where a.publisher_id = p.id and a.status <> 'removed')::int as apps
         from publishers p join org_members m on m.org_id = p.org_id join organizations o on o.id = p.org_id
         where m.user_id = ${user.id} order by p.created_at`,
    db()`select count(*)::int as n from passkeys where user_id = ${user.id}`,
  ]);
  const [k] = await db()`select coalesce((select sum(points) from karma_events where user_id = ${user.id}), 0)::int as total,
                                (select count(*) from karma_credits where user_id = ${user.id} and spent_at is null)::int as credits`;
  return c.json({
    user: { id: user.id, email: user.email, name: user.name, admin: user.is_admin, passkeys: passkeys[0].n, coinpay: Boolean(user.coinpay_sub) },
    plan,
    usage,
    orgs: myOrgs.map((o) => ({ id: o.id, slug: o.slug, name: o.name, personal: o.is_personal, role: o.role })),
    publishers,
    karma: { total: k.total, credits_available: k.credits, player: karma.playerId(user.id) },
  });
});

api.get('/keys', async (c) => {
  const user = await requireUser(c);
  return c.json({
    keys: await db()`select id, name, prefix, created_at, last_used_at from api_keys
                     where user_id = ${user.id} and revoked_at is null order by created_at desc`,
  });
});
api.post('/keys', async (c) => {
  const user = await requireUser(c);
  const { name } = await body(c);
  return c.json(await auth.createApiKey({ userId: user.id, name: str(name, 60) ?? 'default' }), 201);
});
api.delete('/keys/:id', async (c) => {
  const user = await requireUser(c);
  await db()`update api_keys set revoked_at = now() where id = ${c.req.param('id')} and user_id = ${user.id}`;
  return c.json({ ok: true });
});

/* ------------------------------------------------------- public catalog -- */

// A signed-in caller also gets the Adult (18+) entry; an anonymous one never sees it or its count.
api.get('/categories', async (c) => {
  const user = await currentUser(c).catch(() => null);
  const counts = await categoryCounts({ adult: Boolean(user) });
  const categories = CATEGORIES.map(([slug, name]) => ({ slug, name, apps: counts[slug] ?? 0 }));
  if (user) categories.push({ slug: ADULT, name: ADULT_LABEL, apps: counts[ADULT] ?? 0, adult: true, signed_in_only: true });
  return c.json({ categories });
});

api.get('/plans', (c) =>
  c.json({ plans: Object.entries(PLANS).map(([key, p]) => ({ key, ...p })), payments_enabled: paymentsEnabled() }),
);

api.get('/apps', async (c) => {
  const q = c.req.query();
  const raw = q.feature || (q.offline === '1' || q.offline === 'true' ? 'offline' : null);
  const feature = featureKey(raw);
  if (raw && !feature) return c.json({ error: `unknown feature; one of: ${Object.keys(FEATURES).join(', ')}` }, 400);
  const surface = surfaceKey(q.surface);
  if (q.surface && !surface) return c.json({ error: `unknown surface; one of: ${Object.keys(SURFACES).join(', ')}` }, 400);
  // Adult listings come back only for an explicit category=adult from a signed-in
  // caller; every other list leaves them out (catalog.js listApps).
  const adult = q.category === ADULT;
  if (adult) await requireMemberForAdult(c);
  return c.json(
    await listApps({
      adult,
      q: q.q,
      category: q.category,
      publisher: q.publisher,
      featured: q.featured === '1' || q.featured === 'true',
      feature,
      surface,
      sort: q.sort,
      limit: q.limit,
      offset: q.offset,
    }),
  );
});

/** How many published apps are each surface: every one is a PWA; some are also a CLI, API, MCP server or desktop app. */
api.get('/surfaces', async (c) => {
  const n = await surfaceCounts();
  return c.json({ surfaces: Object.entries(SURFACES).map(([key, name]) => ({ key, name, apps: n[key] ?? 0 })) });
});

api.get('/collections', async (c) => {
  const all = await allCollections(config.siteUrl);
  return c.json({ collections: all.map(({ apps, ...x }) => ({ ...x, apps: apps.map((a) => a.slug) })) });
});

api.get('/collections/:slug', async (c) => {
  const col = getCollection(c.req.param('slug'));
  if (!col) return c.json({ error: 'no such collection' }, 404);
  return c.json({ collection: summarize(col, await collectionApps(col), config.siteUrl) });
});

api.get('/apps/:slug', async (c) => {
  const row = await getApp(c.req.param('slug'));
  if (!row) return c.json({ error: 'no such app' }, 404);
  const [reviews, publisher] = await Promise.all([reviewsFor(row.id), getPublisher(row.publisher_slug)]);
  return c.json({ app: shape(row), publisher, reviews });
});

api.post('/apps/:slug/installs', async (c) => {
  const row = await getApp(c.req.param('slug'));
  if (!row) return c.json({ error: 'no such app' }, 404);
  const { method } = await body(c);
  const user = await currentUser(c).catch(() => null);
  const m = await recordInstall(row.id, str(method, 20) ?? 'web', user?.id ?? null);
  return c.json({ ok: true, method: m, start_url: row.start_url ?? row.url, manifest_id: row.manifest_id });
});

/* ---------------------------------------------------------------- badge -- */

/** Everything to put the live badge on a site: image URLs, HTML + Markdown, the backlink state. */
export function badgePayload(row, siteUrl = config.siteUrl) {
  const snip = badgeSnippets(row, siteUrl);
  return {
    app: row.slug,
    name: row.name,
    page: snip.page,
    image: snip.dark.image,
    image_light: snip.light.image,
    square_image: snip.square.image,
    html: snip.dark.html,
    markdown: snip.dark.markdown,
    html_light: snip.light.html,
    markdown_light: snip.light.markdown,
    square_html: snip.square.html,
    square_markdown: snip.square.markdown,
    // One line for any site, keyed by its homepage (what the Profullstack footer uses).
    by_site: siteSnippet(siteUrl, row.url),
    verified: Boolean(row.badge_verified_at),
    verified_at: row.badge_verified_at ?? null,
    checked_at: row.badge_checked_at ?? null,
    how: `Put the HTML (or Markdown) on ${row.url}. Once that page links to ${siteUrl}/apps/${row.slug} (or ${siteUrl}/for), the listing gets the ✓ and a followed link to your site. We re-check daily; POST /api/v1/apps/${row.slug}/badge/check checks now.`,
  };
}

api.get('/badge', async (c) => {
  const site = c.req.query('site');
  if (!siteHost(site)) fail(400, 'pass ?site=<homepage URL>');
  const row = await appBySite(site);
  const s = encodeURIComponent(site);
  // The badge image itself stays public (/for.svg); which listing a site is does not.
  if (row && (await slugIsAdult(row.slug))) await requireMemberForAdult(c);
  if (!row)
    return c.json({ listed: false, site, image: `${config.siteUrl}/for.svg?site=${s}`, link: `${config.siteUrl}/for?site=${s}`, submit: `${config.siteUrl}/console/submit?ref=badge` });
  return c.json({ listed: true, site, ...badgePayload(row), by_site: siteSnippet(config.siteUrl, site) });
});

api.get('/apps/:slug/badge', async (c) => {
  const row = await appBadgeRow(c.req.param('slug'));
  if (!row) return c.json({ error: 'no such published app' }, 404);
  return c.json(badgePayload(row));
});

api.post('/apps/:slug/badge/check', async (c) => {
  const { row: app } = await appFor(c, c.req.param('slug'));
  const row = await appBadgeRow(app.slug);
  if (!row) fail(409, 'publish the app first: only published listings have a badge');
  const r = await checkBadge(row, { siteUrl: config.siteUrl });
  return c.json({ ...badgePayload({ ...row, badge_verified_at: r.verified_at, badge_checked_at: r.checked_at }), found_on: r.found_on, looked: r.looked });
});

api.get('/apps/:slug/reviews', async (c) => {
  const row = await getApp(c.req.param('slug'));
  if (!row) return c.json({ error: 'no such app' }, 404);
  return c.json({ reviews: await reviewsFor(row.id, 100) });
});

api.post('/apps/:slug/reviews', async (c) => {
  const user = await requireUser(c);
  const row = await getApp(c.req.param('slug'));
  if (!row) return c.json({ error: 'no such app' }, 404);
  const { rating, body: text_ } = await body(c);
  const r = Number(rating);
  if (!Number.isInteger(r) || r < 1 || r > 5) return c.json({ error: 'rating is 1 to 5' }, 400);
  const text = str(text_, 4000);
  const isNew = await db().begin(async (tx) => {
    const [old] = await tx`select rating from reviews where app_id = ${row.id} and user_id = ${user.id} for update`;
    await tx`insert into reviews (app_id, user_id, rating, body) values (${row.id}, ${user.id}, ${r}, ${text})
             on conflict (app_id, user_id) do update set rating = excluded.rating, body = excluded.body, updated_at = now()`;
    await tx`update apps set rating_sum = rating_sum + ${r} - ${old?.rating ?? 0},
                             rating_count = rating_count + ${old ? 0 : 1} where id = ${row.id}`;
    return !old;
  });
  const paid = await payReview(row, user, { body: text, isNew });
  return c.json({ ok: true, karma: paid }, 201);
});

/* ------------------------------------------- upvotes, comments, shares -- */

api.get('/apps/:slug/vote', async (c) => {
  const row = await getApp(c.req.param('slug'));
  if (!row) return c.json({ error: 'no such app' }, 404);
  return c.json(await voteState(row, await currentUser(c).catch(() => null)));
});

/** The card grids: which of `?apps=a,b,c` the reader has upvoted, in one request. */
api.get('/votes', async (c) => {
  const user = await currentUser(c).catch(() => null);
  const slugs = [...new Set((c.req.query('apps') ?? '').split(',').map((x) => x.trim()).filter(Boolean))].slice(0, 100);
  return c.json({ signed_in: Boolean(user), voted: await votedSlugs(user, slugs) });
});

/** Upvote: one per member per app. POST is idempotent; DELETE takes it back. */
api.post('/apps/:slug/vote', async (c) => {
  const user = await requireUser(c);
  const row = await getApp(c.req.param('slug'));
  if (!row) return c.json({ error: 'no such app' }, 404);
  return c.json(await upvote(row, user));
});
api.delete('/apps/:slug/vote', async (c) => {
  const user = await requireUser(c);
  const row = await getApp(c.req.param('slug'));
  if (!row) return c.json({ error: 'no such app' }, 404);
  return c.json(await unvote(row, user));
});

const commentFail = (err) => {
  if (err instanceof CommentError) fail(err.status, err.message);
  throw err;
};

api.get('/apps/:slug/comments', async (c) => {
  const row = await getApp(c.req.param('slug'));
  if (!row) return c.json({ error: 'no such app' }, 404);
  const user = await currentUser(c).catch(() => null);
  return c.json({ comments: await commentsFor(row.id, user), signed_in: Boolean(user) });
});

/** {body, parent?}: a comment, or a reply to one (one level deep). */
api.post('/apps/:slug/comments', async (c) => {
  const user = await requireUser(c);
  const row = await getApp(c.req.param('slug'));
  if (!row) return c.json({ error: 'no such app' }, 404);
  const b = await body(c);
  const r = await addComment(row, user, { body: b.body, parent: b.parent }).catch(commentFail);
  return c.json({ comment: r }, 201);
});

/** The author, or staff. The comment's karma is taken back. */
api.delete('/comments/:id', async (c) => {
  const user = await requireUser(c);
  return c.json(await deleteComment(c.req.param('id'), user).catch(commentFail));
});

/** Share links for a published listing: "<app name>, found on pwamart.com" on each network. Nothing is posted. */
api.get('/apps/:slug/share', async (c) => {
  const row = await getApp(c.req.param('slug'));
  if (!row) return c.json({ error: 'no such app' }, 404);
  const { appShare } = await import('./pages.js');
  return c.json(appShare(row));
});
/** A share-button click: {network: x|bluesky|linkedin|reddit|hn|mastodon|copy}. Anonymous works, earns nothing. */
api.post('/apps/:slug/share', async (c) => {
  const row = await getApp(c.req.param('slug'));
  if (!row) return c.json({ error: 'no such app' }, 404);
  const { network } = await body(c);
  return c.json(await shareApp(row, await currentUser(c).catch(() => null), network));
});

/* ---------------------------------------------------------------- karma -- */

/** Mine: total, this week, my rank, credits, the next free Featured week, history. */
api.get('/karma', async (c) => {
  const user = await requireUser(c);
  const s = await karma.summary(user.id, { limit: c.req.query('limit') });
  const lb = karma.leaderboard();
  const [week, all] = await Promise.all([
    lb.standing({ player: s.player, board: 'karma', period: 'week' }),
    lb.standing({ player: s.player, board: 'karma', period: 'all' }),
  ]);
  return c.json({ ...s, staff: Boolean(user.is_admin), rank: { week: week?.rank ?? null, all: all?.rank ?? null }, badges: all?.badges ?? [] });
});

/** Public: the karma board. period week|month|all; falls back to all time when a week is empty (fallback=1 default). */
api.get('/leaderboard', async (c) => {
  const board = c.req.query('board') || 'karma';
  if (board !== 'karma') return c.json({ error: 'unknown board; boards: karma' }, 404);
  const period = ['week', 'month', 'all'].includes(c.req.query('period')) ? c.req.query('period') : 'week';
  const limit = Math.min(Math.max(Number(c.req.query('limit')) || 25, 1), 100);
  const lb = karma.leaderboard();
  let r = await lb.top({ board, period, limit, offset: Number(c.req.query('offset')) || 0 });
  let fallback = false;
  if (!r.rows.length && period !== 'all' && c.req.query('fallback') !== '0') {
    r = await lb.top({ board, period: 'all', limit });
    fallback = true;
  }
  return c.json({ ...r, fallback, how_to_earn: karma.howToEarn(), per_credit: karma.perCredit() }, 200, { 'cache-control': 'public, max-age=30' });
});

/** Public: every publisher with a live app. filter: all | claimed | imported | verified. */
api.get('/publishers', async (c) => {
  const filter = PUBLISHER_FILTERS.includes(c.req.query('filter')) ? c.req.query('filter') : 'all';
  const sort = PUBLISHER_SORTS.includes(c.req.query('sort')) ? c.req.query('sort') : 'apps';
  return c.json(
    await listPublishers({
      q: c.req.query('q')?.trim().slice(0, 80) || null,
      filter,
      sort,
      limit: Number(c.req.query('limit')) || 48,
      offset: Number(c.req.query('offset')) || 0,
    }),
  );
});

api.get('/publishers/:slug', async (c) => {
  const p = await getPublisher(c.req.param('slug'));
  if (!p) return c.json({ error: 'no such publisher' }, 404);
  // A publisher with only adult listings is gated like them; a mixed one shows its other apps.
  const adult = await publisherIsAdult(p.slug);
  if (adult) await requireMemberForAdult(c);
  return c.json({ publisher: p, ...(await listApps({ publisher: p.slug, limit: 100, sort: 'top', ...(adult && { category: ADULT, adult: true }) })) });
});

/** Grade any URL's installability. Signed in, so the inspector is not an open proxy. */
api.post('/inspect', async (c) => {
  await requireUser(c);
  const { url } = await body(c);
  if (!str(url)) return c.json({ error: 'url is required' }, 400);
  const r = await inspect(url);
  return c.json({ ...r, manifest: undefined });
});

/* ----------------------------------------------------------- publishers -- */

api.post('/publishers', async (c) => {
  const user = await requireUser(c);
  const b = await body(c);
  const name = str(b.name, 80);
  if (!name) return c.json({ error: 'name is required' }, 400);
  let orgId = b.org ? String(b.org) : (await personalOrg(user)).id;
  if (b.org) {
    const [o] = await db()`select id from organizations where id::text = ${orgId} or slug = ${orgId}`;
    if (!o) fail(404, 'no such org');
    orgId = o.id;
    await orgRole(orgId, user.id, 'admin');
  }
  await assertRoom(orgId, 'publishers');
  const slug = slugify(b.slug ?? name);
  if (slug.length < 2) return c.json({ error: 'pick a longer name or slug' }, 400);
  const [p] = await db()`
    insert into publishers (org_id, slug, name, website, bio, avatar_url, created_by)
    values (${orgId}, ${slug}, ${name}, ${httpsUrl(b.website)}, ${str(b.bio, 1000)}, ${httpsUrl(b.avatar_url)}, ${user.id})
    returning slug, name, website, bio, avatar_url, verified, org_id`;
  return c.json({ publisher: p }, 201);
});

const PUBLISHER_FIELDS = (sql) => sql`slug, name, website, bio, avatar_url, verified, verified_by, verified_at, verified_domain`;

api.patch('/publishers/:slug', async (c) => {
  const { publisher } = await publisherFor(c, c.req.param('slug'), 'admin');
  const b = await body(c);
  const website = httpsUrl(b.website);
  // A proof covers one website host; pointing the publisher somewhere else drops it
  // (a staff verification is about who they are, not a domain, so it stays).
  const moved = website && hostOf(website) !== hostOf(publisher.website) && publisher.verified && publisher.verified_by !== 'staff';
  const [p] = await db()`
    update publishers set
      name = coalesce(${str(b.name, 80)}, name),
      website = coalesce(${website}, website),
      bio = ${b.bio === '' ? db()`null` : db()`coalesce(${str(b.bio, 1000)}, bio)`},
      avatar_url = ${b.avatar_url === '' ? db()`null` : db()`coalesce(${httpsUrl(b.avatar_url)}, avatar_url)`}
      ${moved ? db()`, verified = false, verified_by = null, verified_at = null, verified_domain = null` : db()``}
    where id = ${publisher.id}
    returning ${PUBLISHER_FIELDS(db())}`;
  return c.json({ publisher: p, ...(moved && { notice: 'The website changed, so its verification was reset. Verify the new domain.' }) });
});

const hostOf = (u) => {
  try {
    return new URL(u).hostname.replace(/^www\./, '').toLowerCase();
  } catch {
    return null;
  }
};

/** The publisher, with how to prove its website. */
api.get('/publishers/:slug/manage', async (c) => {
  const { publisher } = await publisherFor(c, c.req.param('slug'), 'member');
  let token = publisher.verify_token;
  if (!token) {
    token = randomBytes(12).toString('hex');
    await db()`update publishers set verify_token = ${token} where id = ${publisher.id} and verify_token is null`;
    [{ verify_token: token }] = await db()`select verify_token from publishers where id = ${publisher.id}`;
  }
  const [p] = await db()`select ${PUBLISHER_FIELDS(db())} from publishers where id = ${publisher.id}`;
  return c.json({ publisher: p, verify: publisherVerifyHelp({ ...publisher, verify_token: token }) });
});

export function publisherVerifyHelp(p) {
  if (!p.website) return { token: p.verify_token, verified: Boolean(p.verified), options: [], note: 'Add your website first: verification proves you run it.' };
  const origin = new URL(p.website).origin;
  return { ...verifyHelp({ origin, verify_token: p.verify_token, verified: p.verified }), domain: hostOf(p.website) };
}

/**
 * Prove the website. An app of this publisher already verified on the same host
 * counts (it proved that origin with its own token); otherwise any of the four
 * proofs, with the publisher's token.
 */
api.post('/publishers/:slug/verify', async (c) => {
  const { publisher } = await publisherFor(c, c.req.param('slug'), 'admin');
  if (!publisher.website) fail(409, 'add your website first: verification proves you run it');
  const host = hostOf(publisher.website);
  if (publisher.verified && (publisher.verified_by === 'staff' || publisher.verified_domain === host))
    return c.json({ verified: true, method: 'already' });
  const origin = new URL(publisher.website).origin;
  const viaApp = (
    await db()`select origin from apps where publisher_id = ${publisher.id} and verified_at is not null and verified_by <> 'staff'`
  ).some((a) => hostOf(a.origin) === host);
  // No token yet (the manage view mints it) means nothing to look for: never search for ''.
  const method = viaApp ? 'app' : publisher.verify_token ? await verifyOrigin({ origin, url: publisher.website, token: publisher.verify_token }) : null;
  if (!method)
    return c.json({ verified: false, error: 'the token was not found yet', verify: publisherVerifyHelp(publisher) }, 409);
  const [p] = await db()`
    update publishers set verified = true, verified_by = ${method}, verified_at = now(), verified_domain = ${host}
    where id = ${publisher.id} returning ${PUBLISHER_FIELDS(db())}`;
  return c.json({ verified: true, method, publisher: p });
});

/** "Fill from website": suggested name, logo and bio. Saves nothing. */
api.post('/publishers/:slug/autofill', async (c) => {
  const { publisher } = await publisherFor(c, c.req.param('slug'), 'admin');
  const b = await body(c);
  const url = str(b.url, 500) ?? publisher.website;
  if (!url) fail(400, 'give a website URL to read');
  const { fetchProfile } = await import('./profile.js');
  return c.json({ suggestion: await fetchProfile(url) });
});

api.delete('/publishers/:slug', async (c) => {
  const { publisher } = await publisherFor(c, c.req.param('slug'), 'owner');
  await db()`delete from publishers where id = ${publisher.id}`;
  return c.json({ ok: true });
});

/* ---------------------------------------------------------- my apps -- */

api.get('/me/apps', async (c) => {
  const user = await requireUser(c);
  const rows = await db()`
    select a.slug from apps a join publishers p on p.id = a.publisher_id
    join org_members m on m.org_id = p.org_id
    where m.user_id = ${user.id} and a.status <> 'removed' order by a.updated_at desc`;
  const apps = [];
  for (const r of rows) {
    const row = await getApp(r.slug, { includeDrafts: true });
    apps.push({ ...shape(row), verify_token: row.verify_token });
  }
  return c.json({ apps });
});

/** Inspection -> app columns. jsonb values go through sql.json: a bare JS array would bind as a Postgres array. */
function fromReport(r) {
  const sql = db();
  return {
    origin: r.origin,
    start_url: r.app.startUrl,
    manifest_url: r.manifestUrl,
    manifest_id: r.app.manifestId,
    manifest: r.manifest ? sql.json(r.manifest) : null,
    icon_url: r.app.icon,
    screenshots: sql.json(r.app.screenshots ?? []),
    theme_color: r.app.themeColor,
    background_color: r.app.backgroundColor,
    display: r.app.display,
    check_report: sql.json({ installable: r.installable, score: r.score, checks: r.checks }),
    ...featureColumns(r),
  };
}

/** Submit a URL. It is inspected now; the listing starts as a draft until the origin is verified. */
api.post('/apps', async (c) => {
  const b = await body(c);
  if (!b.publisher) return c.json({ error: 'publisher is required (its slug)' }, 400);
  const { user, publisher } = await publisherFor(c, b.publisher, 'member');
  const url = str(b.url, 2000);
  if (!url) return c.json({ error: 'url is required' }, 400);
  await assertRoom(publisher.org_id, 'apps');
  const r = await inspect(url);
  // Default slug: the listing name; a generic or tiny one falls back to the host's first label.
  let slug = slugify(b.slug ?? r.app.name);
  if (!b.slug && (slug.length < 3 || ['app', 'pwa', 'web', 'home', 'index'].includes(slug)))
    slug = slugify(new URL(r.origin).hostname.replace(/^www\./, '').split('.')[0]);
  if (slug.length < 2) return c.json({ error: 'pick a slug' }, 400);
  const category = CATEGORY_NAMES[b.category] ? b.category : guessCategory(r.app.categories);
  let projectId = null;
  if (b.project) {
    const [pr] = await db()`select id from projects where org_id = ${publisher.org_id} and (id::text = ${String(b.project)} or slug = ${String(b.project)})`;
    if (!pr) fail(404, 'no such project in this org');
    projectId = pr.id;
  }
  const f = fromReport(r);
  const token = randomBytes(12).toString('hex');
  // An origin someone already proved for another of this org's apps counts here too.
  const [prior] = await db()`
    select a.verified_by from apps a join publishers p on p.id = a.publisher_id
    where p.org_id = ${publisher.org_id} and a.origin = ${f.origin} and a.verified_at is not null limit 1`;
  const [row] = await db()`
    insert into apps ${db()({
      publisher_id: publisher.id,
      project_id: projectId,
      slug,
      name: str(b.name, 80) ?? r.app.name.slice(0, 80),
      summary: str(b.summary, 140) ?? r.app.description?.slice(0, 140) ?? null,
      description: str(b.description, 8000) ?? r.app.description ?? null,
      url: r.url,
      category,
      tags: Array.isArray(b.tags) ? b.tags.map((t) => slugify(t)).filter(Boolean).slice(0, 10) : [],
      verify_token: token,
      verified_at: prior ? new Date() : null,
      verified_by: prior?.verified_by ?? null,
      checked_at: new Date(),
      created_by: user.id,
      ...f,
    })}
    returning slug`;
  const fresh = await getApp(row.slug, { includeDrafts: true });
  const verify = verifyHelp(fresh);
  // Confirmation to the submitter: what to do next, plus the network block. Never blocks the response.
  sendAppSubmitted({ email: user.email, name: fresh.name, slug: fresh.slug, verified: verify.verified, verify }).catch((err) =>
    console.error(`[mail] app submitted ${fresh.slug}: ${err.message}`),
  );
  return c.json({ app: { ...shape(fresh), verify_token: token }, verify }, 201);
});

function guessCategory(cats = []) {
  const map = { productivity: 'productivity', developer: 'developer-tools', developer_tools: 'developer-tools', social: 'social',
    music: 'media', entertainment: 'media', news: 'news', books: 'news', finance: 'finance', business: 'business',
    education: 'education', health: 'health', fitness: 'health', lifestyle: 'lifestyle', shopping: 'shopping',
    travel: 'travel', navigation: 'travel', games: 'games', utilities: 'utilities', security: 'security',
    photo: 'design', graphics: 'design', design: 'design' };
  for (const c of cats) {
    const k = String(c).toLowerCase().replace(/[\s-]+/g, '_');
    if (map[k]) return map[k];
  }
  return 'productivity';
}

export function verifyHelp(row) {
  const host = new URL(row.origin).hostname;
  const shared = sharedHost(host);
  const options = [
    { method: 'badge', how: `Keep the footer badge linking to https://pwamart.com/for?site=${row.origin}/` },
    { method: 'manifest', how: `Add to your web app manifest: "pwamart": { "verification": "${row.verify_token}" }` },
    { method: 'well-known', how: `Serve ${row.origin}/.well-known/pwamart.txt containing: ${row.verify_token}` },
    { method: 'meta', how: `Add to the page head: <meta name="pwamart-verification" content="${row.verify_token}">` },
  ];
  if (!shared) options.push({ method: 'dns', how: `DNS TXT record _pwamart.${host} = pwamart-verification=${row.verify_token}` });
  return {
    token: row.verify_token,
    verified: Boolean(row.verified_at ?? row.verified),
    options,
    ...(shared && { note: `${host} is on ${shared}, whose DNS belongs to the platform, so prove it with the footer badge, manifest, file or meta tag.` }),
  };
}

api.get('/apps/:slug/manage', async (c) => {
  const { row } = await appFor(c, c.req.param('slug'));
  return c.json({ app: { ...shape(row), verify_token: row.verify_token }, verify: verifyHelp(row) });
});

api.patch('/apps/:slug', async (c) => {
  const { row, orgId } = await appFor(c, c.req.param('slug'));
  const b = await body(c);
  let projectId = row.project_id;
  if (b.project !== undefined) {
    projectId = null;
    if (b.project) {
      const [pr] = await db()`select id from projects where org_id = ${orgId} and (id::text = ${String(b.project)} or slug = ${String(b.project)})`;
      if (!pr) fail(404, 'no such project in this org');
      projectId = pr.id;
    }
  }
  let surfacesSet = null;
  if (b.surfaces !== undefined) {
    try {
      surfacesSet = { ...(row.surfaces_set ?? {}), ...cleanSurfaceSet(b.surfaces) };
    } catch (err) {
      fail(400, err.message);
    }
    for (const [k, v] of Object.entries(surfacesSet)) if (v === null) delete surfacesSet[k];
  }
  await db()`
    update apps set
      name = coalesce(${str(b.name, 80)}, name),
      summary = coalesce(${str(b.summary, 140)}, summary),
      description = coalesce(${str(b.description, 8000)}, description),
      category = coalesce(${CATEGORY_NAMES[b.category] ? b.category : null}, category),
      tags = coalesce(${Array.isArray(b.tags) ? b.tags.map((t) => slugify(t)).filter(Boolean).slice(0, 10) : null}, tags),
      project_id = ${projectId},
      ${surfacesSet ? db()`surfaces_set = ${db().json(surfacesSet)}, surface_keys = ${keysOf(mergeSurfaces(row.surfaces, surfacesSet))}::text[],` : db()``}
      updated_at = now()
    where id = ${row.id}`;
  return c.json({ app: shape(await getApp(row.slug, { includeDrafts: true })) });
});

/** Re-read the manifest: name, icons and screenshots follow the app's own manifest. */
api.post('/apps/:slug/refresh', async (c) => {
  const { row } = await appFor(c, c.req.param('slug'));
  const r = await inspect(row.url);
  if (r.origin !== row.origin) fail(409, `the URL now lands on ${r.origin}; submit it as a new app`);
  const f = fromReport(r);
  await db()`update apps set ${db()(f)}, checked_at = now(), updated_at = now() where id = ${row.id}`;
  // CLI / API / MCP too: a publisher who just added an install.sh or /mcp sees it now, not next week.
  const d = await detectSurfaces({ origin: row.origin, catalog: await w3bsCatalog(), slug: row.slug }).catch(() => null);
  if (d) await db()`update apps set surfaces = ${db().json(d)}, surface_keys = ${keysOf(mergeSurfaces(d, row.surfaces_set))}::text[], surfaces_checked_at = now() where id = ${row.id}`;
  return c.json({ app: shape(await getApp(row.slug, { includeDrafts: true })) });
});

api.post('/apps/:slug/verify', async (c) => {
  const { user, row } = await appFor(c, c.req.param('slug'));
  if (row.verified) return c.json({ verified: true, method: 'already' });
  const method = await verifyOrigin({ origin: row.origin, url: row.url, token: row.verify_token });
  if (!method) return c.json({ verified: false, error: 'the token was not found yet', verify: verifyHelp(row) }, 409);
  await db()`update apps set verified_at = now(), verified_by = ${method} where id = ${row.id}`;
  const paid = await karma.award({ userId: user.id, action: 'verify', ref: row.id, appId: row.id });
  return c.json({ verified: true, method, karma: paid });
});

api.post('/apps/:slug/:action{publish|unlist|unpublish}', async (c) => {
  const { user, row } = await appFor(c, c.req.param('slug'));
  const action = c.req.param('action');
  if (action === 'publish') {
    if (!row.verified) fail(409, 'verify that you own the origin first', { verify: verifyHelp(row) });
    if (row.check_report && row.check_report.installable === false)
      fail(409, 'the app is not installable yet; fix the required checks and refresh', { checks: row.check_report.checks });
  }
  const status = { publish: 'published', unlist: 'unlisted', unpublish: 'draft' }[action];
  await db()`update apps set status = ${status}::app_status, updated_at = now(),
             published_at = case when ${status} = 'published' then coalesce(published_at, now()) else published_at end
             where id = ${row.id}`;
  // +10 the first time a listing goes live (the ledger pays once per app; staff earn nothing).
  const paid = status === 'published' && !row.published_at ? await karma.award({ userId: user.id, action: 'publish', ref: row.id, appId: row.id }) : null;
  if (status === 'published' && !row.published_at)
    sendAppPublished({ email: user.email, name: row.name, slug: row.slug }).catch((err) => console.error(`[mail] app published ${row.slug}: ${err.message}`));
  return c.json({ ok: true, status, ...(paid && { karma: paid }) });
});

api.delete('/apps/:slug', async (c) => {
  const { row } = await appFor(c, c.req.param('slug'));
  // Removed rather than deleted: the slug stays taken so nobody can squat a known name.
  await db()`update apps set status = 'removed', updated_at = now() where id = ${row.id}`;
  return c.json({ ok: true });
});

/* -------------------------------------------------- releases + following -- */

const releaseShape = (r) => ({
  id: r.id,
  kind: r.kind,
  version: r.version,
  title: r.title,
  notes: r.notes,
  changes: r.changes ?? [],
  created_at: r.created_at,
  ...(r.slug ? { app: { slug: r.slug, name: r.name, icon: r.icon_url } } : {}),
});

api.get('/apps/:slug/releases', async (c) => {
  const row = await getApp(c.req.param('slug'));
  if (!row) return c.json({ error: 'no such app' }, 404);
  const rows = await db()`select * from app_releases where app_id = ${row.id} order by created_at desc limit 50`;
  return c.json({ app: row.slug, releases: rows.map(releaseShape) });
});

/** The publisher writes a release ("what's new"); followers are notified. */
api.post('/apps/:slug/releases', async (c) => {
  const { user, row } = await appFor(c, c.req.param('slug'));
  const b = await body(c);
  const title = str(b.title, 120);
  if (!title) return c.json({ error: 'title is required' }, 400);
  const [r] = await db()`
    insert into app_releases (app_id, kind, version, title, notes, created_by)
    values (${row.id}, 'publisher', ${str(b.version, 40)}, ${title}, ${str(b.notes, 4000)}, ${user.id})
    returning *`;
  if (row.status !== 'published') await db()`update app_releases set notified_at = now() where id = ${r.id}`;
  return c.json({ release: releaseShape(r) }, 201);
});

/** Recent releases across the store (the "recently updated" row and feed). */
api.get('/releases', async (c) => {
  const limit = Math.min(Math.max(Number(c.req.query('limit')) || 30, 1), 100);
  const rows = await db()`
    select r.*, a.slug, a.name, a.icon_url from app_releases r join apps a on a.id = r.app_id
    where a.status = 'published' and a.category <> ${ADULT} and r.kind <> 'launched' order by r.created_at desc limit ${limit}`;
  return c.json({ releases: rows.map(releaseShape) });
});

async function followTarget(c, kind, slug) {
  if (kind === 'publisher') {
    const [p] = await db()`select id, slug, name from publishers where slug = ${String(slug).toLowerCase()}`;
    if (!p) fail(404, 'no such publisher');
    if (await publisherIsAdult(p.slug)) await requireMemberForAdult(c);
    return { id: p.id, name: p.name };
  }
  const row = await getApp(slug);
  if (!row) fail(404, 'no such app');
  if (isAdult(row)) await requireMemberForAdult(c);
  return { id: row.id, name: row.name };
}

/**
 * Follow an app or publisher: { kind: 'app'|'publisher', slug, email?, push? }.
 * Signed in: confirmed now. Email only: a confirmation link is sent. Push: the
 * browser's own permission prompt is the consent.
 */
api.post('/follow', async (c) => {
  const b = await body(c);
  const kind = b.kind === 'publisher' ? 'publisher' : 'app';
  if (!str(b.slug)) return c.json({ error: 'slug is required' }, 400);
  const target = await followTarget(c, kind, b.slug);
  const user = await currentUser(c).catch(() => null);
  const email = user ? null : str(b.email, 254)?.toLowerCase() ?? null;
  if (email && !EMAIL.test(email)) return c.json({ error: 'enter a valid email address' }, 400);
  const r = await followFn({ kind, targetId: target.id, user, email, push: b.push && typeof b.push === 'object' ? b.push : null }).catch((err) =>
    fail(err.status ?? 500, err.message),
  );
  if (r.needsConfirm) {
    await send({
      to: email,
      subject: `Confirm: updates from ${target.name} on pwamart`,
      text: `Tap to get an email when ${target.name} ships something new on pwamart:\n\n${config.siteUrl}/follow/confirm?t=${r.follow.token}\n\nIf you did not ask for this, ignore it and nothing is sent.`,
    }).catch((err) => console.error(`[follow] confirm mail: ${err.message}`));
  }
  return c.json({ following: true, confirmed: !r.needsConfirm, id: r.follow.id, target: { kind, slug: b.slug, name: target.name } }, 201);
});

api.get('/me/follows', async (c) => {
  const user = await requireUser(c);
  const rows = await db()`
    select f.id, f.target_kind, f.created_at, f.push_id is not null as push,
           coalesce(a.slug, p.slug) as slug, coalesce(a.name, p.name) as name
    from follows f
    left join apps a on f.target_kind = 'app' and a.id = f.target_id
    left join publishers p on f.target_kind = 'publisher' and p.id = f.target_id
    where f.user_id = ${user.id} order by f.created_at desc`;
  return c.json({ follows: rows });
});

api.delete('/follows/:id', async (c) => {
  const user = await requireUser(c);
  await db()`delete from follows where id::text = ${c.req.param('id')} and user_id = ${user.id}`;
  return c.json({ ok: true });
});

/** Is this browser/user following? (for the button state) */
api.get('/follow/state', async (c) => {
  const kind = c.req.query('kind') === 'publisher' ? 'publisher' : 'app';
  const target = await followTarget(c, kind, c.req.query('slug'));
  const user = await currentUser(c).catch(() => null);
  const endpoint = c.req.query('endpoint');
  const [f] = user
    ? await db()`select id from follows where target_kind = ${kind} and target_id = ${target.id} and user_id = ${user.id}`
    : endpoint
      ? await db()`select f.id from follows f join push_subscriptions p on p.id = f.push_id where f.target_kind = ${kind} and f.target_id = ${target.id} and p.endpoint = ${endpoint}`
      : [];
  const [{ n }] = await db()`select count(*)::int as n from follows where target_kind = ${kind} and target_id = ${target.id} and confirmed_at is not null`;
  return c.json({ following: Boolean(f), id: f?.id ?? null, followers: n, signed_in: Boolean(user) });
});

api.get('/push/vapid-public-key', (c) => {
  const keys = vapidKeysFromEnv();
  return keys ? c.json({ publicKey: keys.publicKey }) : c.json({ error: 'push is not configured' }, 503);
});

/* ---------------------------------------------------------------- claims -- */

/** Claim an imported publisher: answers with the TXT record to add. */
api.post('/publishers/:slug/claim', async (c) => {
  const user = await requireUser(c);
  const r = await startClaim({ user, publisherSlug: c.req.param('slug').toLowerCase() });
  if (r.error) return c.json({ error: r.error }, r.status);
  return c.json({ claim: r.claim }, 201);
});

async function ownClaim(c) {
  const user = await requireUser(c);
  const [claim] = await db()`select * from publisher_claims where id::text = ${c.req.param('id')} and user_id = ${user.id}`;
  if (!claim) fail(404, 'no such claim');
  const [pub] = await db()`select slug, name from publishers where id = ${claim.publisher_id}`;
  return { claim, pub };
}

api.get('/claims/:id', async (c) => {
  const { claim, pub } = await ownClaim(c);
  return c.json({ claim: shapeClaim(claim, pub) });
});

/** Check now instead of waiting for the daemon (at most every 5 seconds). */
api.post('/claims/:id/check', async (c) => {
  const { claim, pub } = await ownClaim(c);
  if (claim.status === 'pending' && (!claim.last_checked_at || Date.now() - new Date(claim.last_checked_at).getTime() > 5000))
    await checkClaim(claim);
  const [fresh] = await db()`select * from publisher_claims where id = ${claim.id}`;
  return c.json({ claim: shapeClaim(fresh, pub) });
});

api.get('/me/claims', async (c) => {
  const user = await requireUser(c);
  const rows = await db()`
    select pc.*, p.slug as publisher_slug, p.name as publisher_name from publisher_claims pc
    join publishers p on p.id = pc.publisher_id where pc.user_id = ${user.id} order by pc.created_at desc limit 50`;
  return c.json({ claims: rows.map((r) => shapeClaim(r, { slug: r.publisher_slug, name: r.publisher_name })) });
});

/* -------------------------------------------- orgs, teams and projects -- */

api.get('/orgs', async (c) => {
  const user = await requireUser(c);
  return c.json({ orgs: await orgs.listOrgsForUser(db(), user.id) });
});

api.post('/orgs', async (c) => {
  const user = await requireUser(c);
  await requireTeamsPlan(user.id);
  const { name, slug } = await body(c);
  if (!str(name, 80)) return c.json({ error: 'name is required' }, 400);
  return c.json({ org: await orgs.createOrg(db(), { name: str(name, 80), slug: str(slug, 60), userId: user.id }) }, 201);
});

async function orgFor(c, ref, role = 'member') {
  const user = await requireUser(c);
  const [o] = await db()`select * from organizations where id::text = ${String(ref)} or slug = ${String(ref)}`;
  if (!o) fail(404, 'no such org');
  await orgRole(o.id, user.id, role).catch(() => fail(404, 'no such org'));
  return { user, org: o };
}

api.get('/orgs/:org', async (c) => {
  const { org } = await orgFor(c, c.req.param('org'));
  const sql = db();
  const [members, teams, projects, publishers, invites] = await Promise.all([
    sql`select u.email, m.role, m.created_at from org_members m join users u on u.id = m.user_id where m.org_id = ${org.id} order by m.created_at`,
    orgs.listTeams(sql, org.id),
    sql`select p.slug, p.name, (select count(*) from apps a where a.project_id = p.id and a.status <> 'removed')::int as apps
        from projects p where p.org_id = ${org.id} order by p.name`,
    sql`select slug, name, verified from publishers where org_id = ${org.id} order by name`,
    sql`select email, role, created_at from org_invites where org_id = ${org.id} and accepted_at is null and revoked_at is null`,
  ]);
  return c.json({ org, members, teams, projects, publishers, invites });
});

api.post('/orgs/:org/invites', async (c) => {
  const { user, org } = await orgFor(c, c.req.param('org'), 'admin');
  await requireTeamsPlan(org.created_by);
  const { email, role = 'member' } = await body(c);
  const e = str(email, 254)?.toLowerCase();
  if (!e || !EMAIL.test(e)) return c.json({ error: 'enter a valid email address' }, 400);
  if (!['member', 'admin'].includes(role)) return c.json({ error: 'role is member or admin' }, 400);
  await orgs.inviteToOrg(db(), { orgId: org.id, email: e, role, invitedBy: user.id });
  await sendOrgInvite({ email: e, orgName: org.name, url: await auth.createLoginLink(e) }).catch((err) =>
    console.error(`[invite] ${err.message}`),
  );
  return c.json({ ok: true }, 201);
});

api.post('/orgs/:org/teams', async (c) => {
  const { user, org } = await orgFor(c, c.req.param('org'), 'admin');
  await requireTeamsPlan(org.created_by);
  const { name } = await body(c);
  if (!str(name, 80)) return c.json({ error: 'name is required' }, 400);
  return c.json({ team: await orgs.createTeam(db(), { orgId: org.id, name: str(name, 80), userId: user.id }) }, 201);
});

api.post('/orgs/:org/projects', async (c) => {
  const { user, org } = await orgFor(c, c.req.param('org'), 'admin');
  await requireTeamsPlan(org.created_by);
  const { name, slug } = await body(c);
  if (!str(name, 80)) return c.json({ error: 'name is required' }, 400);
  const [p] = await db()`insert into projects (org_id, slug, name, created_by)
    values (${org.id}, ${slugify(slug ?? name)}, ${str(name, 80)}, ${user.id}) returning slug, name`;
  return c.json({ project: p }, 201);
});

/* -------------------------------------------------------------- featured -- */

/** What featuring this app costs, and whether it is featured now. */
api.get('/apps/:slug/featured', async (c) => {
  const { row } = await appFor(c, c.req.param('slug'));
  return c.json({ ...(await newsletter.featuredState(row.id)), payments_enabled: paymentsEnabled() });
});

/**
 * Get featured for $19: a week on the home page's Featured row (and at the top of
 * the default sort), plus a slot in the next newsletter issue. Paid once through
 * CoinPay in any major coin or PayPal; the webhook does the rest.
 */
api.post('/apps/:slug/feature', async (c) => {
  const { user, row } = await appFor(c, c.req.param('slug'));
  if (row.status !== 'published') return c.json({ error: 'publish the app first; only a live listing can be featured' }, 409);
  // Featured means the home page, the newsletter and an ad on the network: all public.
  if (isAdult(row)) return c.json({ error: 'Adult (18+) listings cannot be featured: they are shown only inside their category, to signed-in members.' }, 409);
  const b = await body(c);
  if (b.credit === true || b.credit === 'true') {
    // A free Featured week earned with karma: the same grant, no CoinPay.
    const r = await karma.spendCredit({ user, app: row });
    if (r.error) return c.json({ error: r.error, karma: await karma.karmaOf(user.id), per_credit: karma.perCredit() }, r.status);
    return c.json({ ...r, paid_with: 'credit', days: newsletter.FEATURED.days });
  }
  if (!paymentsEnabled()) return c.json({ error: 'payments are not switched on yet' }, 503);
  const facts = await conversions.beforeCheckout(c, user, b.decision);
  const { checkoutUrl, paymentRef } = await createCheckout({
    user,
    // A CoinPay hosted checkout session: who paid, any coin the business holds or PayPal.
    email: user.email,
    accountId: String(user.id),
    amountCents: newsletter.FEATURED.priceCents,
    description: `pwamart: feature ${row.name} for ${newsletter.FEATURED.days} days + the next newsletter`,
    metadata: { user_id: user.id, product: 'featured', app_id: row.id, app_slug: row.slug },
    successUrl: `${config.siteUrl}/console/apps/${row.slug}?featured=1`,
    cancelUrl: `${config.siteUrl}/console/apps/${row.slug}`,
  });
  await conversions.checkoutOpened(facts, { paymentRef, user, product: 'featured_week', amountCents: newsletter.FEATURED.priceCents });
  return c.json({ checkout_url: checkoutUrl, price_cents: newsletter.FEATURED.priceCents, days: newsletter.FEATURED.days });
});

/* ------------------------------------------------------------ newsletter -- */

/** Public: subscribe an address. A confirmation email goes out; nothing is sent until it is tapped. */
api.post('/newsletter/subscribe', async (c) => {
  const { email, source } = await body(c);
  const r = await newsletter.subscribe(email, { source: source ?? 'api' });
  if (!r.ok) return c.json({ error: r.error }, 400);
  return c.json({ ok: true, message: 'check your inbox for the confirmation link' });
});

/* ------------------------------------------------- credit codes + invites -- */

/** Pro days this account got from codes and invites (a code's days land on the plan, see billing). */
api.get('/credits', async (c) => {
  const user = await requireUser(c);
  return c.json(await credits.creditSummary(user.id));
});

/** Redeem a credit code (PM-XXXX-XXXX-XXXX-XXXX) for Pro days. */
api.post('/credits/redeem', async (c) => {
  const user = await requireUser(c);
  const code = credits.cleanCode((await body(c)).code);
  if (!code) return c.json({ error: 'enter a code', reason: 'invalid' }, 400);
  const r = await credits.redeemCode(user, code);
  if (!r.ok) return c.json({ error: r.message, reason: r.reason }, r.reason === 'invalid' ? 404 : 409);
  return c.json({ ...r, billing: await billingState(user.id) });
});

/** Your invites: quota, each invite's state, your open ?ref= link. */
api.get('/invites', async (c) => {
  const user = await requireUser(c);
  return c.json(await credits.inviteSummary(user.id, credits.originFor(c)));
});

/** Make an invite. The code is in this answer and nowhere else (only its hash is kept). */
api.post('/invites', async (c) => {
  const user = await requireUser(c);
  const r = await credits.createInvite(user.id, (await body(c)).note, credits.originFor(c));
  if (!r.ok) return c.json({ error: 'no invites left', reason: r.reason }, 409);
  return c.json(r, 201);
});

api.delete('/invites/:id', async (c) => {
  const user = await requireUser(c);
  const r = await credits.revokeInvite(user.id, c.req.param('id'));
  if (!r.ok) return c.json({ error: r.error }, r.status);
  return c.json(r);
});

/* --------------------------------------------------------------- billing -- */

api.get('/billing', async (c) => {
  const user = await requireUser(c);
  const [state, usage, payments] = await Promise.all([
    billingState(user.id),
    usageFor(user.id),
    db()`select p.amount_cents, p.status, p.created_at,
                coalesce(p.raw->'data'->'metadata', p.raw->'metadata')->>'plan' as plan,
                coalesce(p.raw->'data'->'metadata', p.raw->'metadata')->>'product' as product,
                coalesce(p.raw->'data'->'metadata', p.raw->'metadata')->>'app_slug' as app_slug,
                exists (select 1 from plan_grants g where g.payment_id = p.id)
                  or exists (select 1 from featured_slots f where f.payment_id = p.id) as applied
         from payments p where p.user_id = ${user.id} order by p.created_at desc limit 24`,
  ]);
  return c.json({ ...state, usage, payments, plans: PLANS, payments_enabled: paymentsEnabled() });
});

/** A friend's referral code, typed in before paying. */
api.post('/referral', async (c) => {
  await requireUser(c);
  const r = await conversions.useCode(c, (await body(c)).code);
  return r.ok ? c.json({ ok: true, message: 'Code added. Whoever sent you is credited when your first order settles.' }) : c.json({ error: r.error }, r.status);
});

/** Staff: record a refund made in CoinPay, so a referral reward for it is taken back. */
api.post('/admin/payments/:ref/refund', async (c) => {
  await requireAdmin(c);
  const b = await body(c);
  const r = await conversions.refunded(c.req.param('ref'), { refundId: b.refund_id, amountCents: b.amount_cents });
  return r.ok ? c.json(r) : c.json({ error: r.error }, 400);
});

/** Price and timing of buying a plan now, without starting a payment. */
api.get('/billing/quote', async (c) => {
  const user = await requireUser(c);
  const plan = c.req.query('plan');
  if (!['pro', 'unlimited'].includes(plan)) return c.json({ error: 'plan is pro or unlimited' }, 400);
  return c.json({ plan, ...(await quote(user.id, plan)) });
});

/** Buy a year: new, renewal, upgrade (prorated) or a prepaid downgrade queued after the current plan. */
api.post('/billing/checkout', async (c) => {
  const user = await requireUser(c);
  const { plan } = await body(c);
  if (!['pro', 'unlimited'].includes(plan)) return c.json({ error: 'plan is pro or unlimited' }, 400);
  if (!paymentsEnabled()) return c.json({ error: 'payments are not switched on yet' }, 503);
  const q = await quote(user.id, plan);
  if (q.kind === 'staff') return c.json({ error: 'staff accounts are not billed' }, 400);
  const facts = await conversions.beforeCheckout(c, user, null);
  const p = PLANS[plan];
  const what = { new: '1 year', renew: '1 more year', upgrade: 'upgrade, 1 year from today', downgrade: `1 year from ${q.starts_at.toISOString().slice(0, 10)}` }[q.kind];
  const { checkoutUrl, paymentRef } = await createCheckout({
    user,
    // A CoinPay hosted checkout session: who paid, any coin the business holds or PayPal.
    email: user.email,
    accountId: String(user.id),
    amountCents: q.amount_cents,
    description: `pwamart ${p.name}: ${what}`,
    metadata: { user_id: user.id, plan, kind: q.kind },
    successUrl: `${config.siteUrl}/console/billing?paid=1`,
    cancelUrl: `${config.siteUrl}/console/billing`,
  });
  // Plans are reported as sales; only a first featured week can earn a referral.
  await conversions.checkoutOpened(facts, { paymentRef, user, product: `plan_${plan}_${q.kind}`, amountCents: q.amount_cents });
  return c.json({ checkout_url: checkoutUrl, quote: q });
});

/**
 * What happens when the paid time runs out:
 *   renew: 'pro' | 'unlimited'  switch at renewal (a downgrade, or back up)
 *   renew: 'none'               cancel: the plan runs to its end, then free
 *   renew: 'same'               resume: renew as whatever is current
 */
api.post('/billing/renewal', async (c) => {
  const user = await requireUser(c);
  const { renew } = await body(c);
  if (!['same', 'pro', 'unlimited', 'none'].includes(renew)) return c.json({ error: 'renew is same, pro, unlimited or none' }, 400);
  await setRenew(db(), user.id, renew);
  return c.json(await billingState(user.id));
});
api.post('/billing/cancel', async (c) => {
  const user = await requireUser(c);
  await setRenew(db(), user.id, 'none');
  return c.json(await billingState(user.id));
});
api.post('/billing/resume', async (c) => {
  const user = await requireUser(c);
  await setRenew(db(), user.id, 'same');
  return c.json(await billingState(user.id));
});

/** Mounted outside /api/v1 at /webhooks/coinpay. A settled payment becomes one paid period. */
export async function coinpayWebhook(c) {
  const raw = await c.req.text();
  const ok = verifyWebhook({ rawBody: raw, signatureHeader: c.req.header('x-coinpay-signature') ?? c.req.header('coinpay-signature') });
  if (!ok) return c.json({ error: 'bad signature' }, 401);
  let payload;
  try {
    payload = JSON.parse(raw);
  } catch {
    return c.json({ error: 'bad json' }, 400);
  }
  const result = await settleWebhook(payload, {
    grant: async (tx, { meta, payment }) => {
      if (meta.product === 'featured') {
        const r = await newsletter.grantFeatured(tx, { meta, payment });
        await conversions.settled(tx, { payment, fulfilled: Boolean(r?.featured) });
        return r;
      }
      if (!meta.user_id || !payment || !PLANS[meta.plan] || meta.plan === 'free') return null;
      // The amount is the one WE recorded at checkout. An upgrade was priced with a
      // credit, so only a full-price purchase is held to the list price.
      if (meta.kind !== 'upgrade' && payment.amount_cents < PLANS[meta.plan].priceCents) return null;
      const [fresh] = await tx`insert into plan_grants (payment_id, user_id, plan) values (${payment.id}, ${meta.user_id}, ${meta.plan})
                               on conflict (payment_id) do nothing returning payment_id`;
      if (!fresh) return { already: true };
      const applied = await applyPurchase(tx, { userId: meta.user_id, plan: meta.plan, kind: meta.kind, paymentId: payment.id });
      await conversions.settled(tx, { payment, fulfilled: Boolean(applied) });
      return applied;
    },
  }).catch((err) => ({ error: err.message }));
  const bad = /^status (failed|expired|cancell?ed|underpaid)$/.exec(result?.reason ?? '');
  if (bad) await conversions.failed(payload?.data?.checkout_session_id ?? payload?.data?.payment_id, bad[1]);
  return c.json({ ok: true, result });
}

/* ----------------------------------------------------------------- admin -- */

async function requireAdmin(c) {
  const user = await requireUser(c);
  if (!user.is_admin) fail(404, 'not found');
  return user;
}

api.post('/admin/apps/:slug', async (c) => {
  await requireAdmin(c);
  const row = await getApp(c.req.param('slug'), { includeDrafts: true });
  if (!row) fail(404, 'no such app');
  const b = await body(c);
  // A staff toggle is a staff pick: no end date, so the expiry job leaves it alone.
  if (b.featured !== undefined) await db()`update apps set featured = ${Boolean(b.featured)}, featured_until = null where id = ${row.id}`;
  if (b.verified) await db()`update apps set verified_at = coalesce(verified_at, now()), verified_by = coalesce(verified_by, 'staff') where id = ${row.id}`;
  if (b.status && ['draft', 'published', 'unlisted', 'removed'].includes(b.status))
    await db()`update apps set status = ${b.status}::app_status, published_at = case when ${b.status} = 'published' then coalesce(published_at, now()) else published_at end where id = ${row.id}`;
  // Staff move a listing in or out of any category, Adult (18+) included.
  if (b.category !== undefined) {
    if (!CATEGORY_NAMES[b.category]) fail(400, `unknown category; one of: ${Object.keys(CATEGORY_NAMES).join(', ')}`);
    await db()`update apps set category = ${b.category}, updated_at = now() where id = ${row.id}`;
  }
  return c.json({ app: shape(await getApp(row.slug, { includeDrafts: true })) });
});

/**
 * Staff bulk listing: { category, items: [{ name, url, description, tags }] }, up
 * to 25 a call (each site is fetched). Every item is published under an unclaimed
 * publisher for its domain, staff-verified, whether or not the site passes the
 * installability checks: the answer says which did (`installable`) and whether the
 * site could be read at all (`inspected`). An origin already listed is left alone
 * and reported as `exists`. This is how the Adult (18+) category is seeded.
 */
api.post('/admin/listings', async (c) => {
  const user = await requireAdmin(c);
  const b = await body(c);
  if (!CATEGORY_NAMES[b.category]) fail(400, `category is required; one of: ${Object.keys(CATEGORY_NAMES).join(', ')}`);
  if (!Array.isArray(b.items) || !b.items.length) fail(400, 'items is required: [{ name, url, description, tags }]');
  if (b.items.length > 25) fail(400, 'at most 25 items a call');
  const results = [];
  for (const item of b.items) {
    const r = await staffListing(item ?? {}, { category: b.category, userId: user.id }).catch((err) => ({ result: 'error', detail: String(err.message).slice(0, 200) }));
    results.push({ url: item?.url ?? null, name: item?.name ?? null, ...r });
  }
  const count = (k) => results.filter((r) => r.result === k).length;
  return c.json({ category: b.category, published: count('published'), exists: count('exists'), skipped: count('skip'), errors: count('error'), results });
});

/* ------------------------------------------------- admin credit codes -- */

/** Mint a code: { days, label?, max_redemptions?, expires_in_days? }. The code is shown once. */
api.post('/admin/credit-codes', async (c) => {
  const user = await requireAdmin(c);
  const b = await body(c);
  try {
    const m = await credits.mintCode({ days: b.days, label: b.label, maxRedemptions: b.max_redemptions ?? 1, expiresInDays: b.expires_in_days ?? null, createdBy: user.email });
    return c.json({ code: m.code, id: m.id, label: m.label, days: m.grant.amount, max_redemptions: m.maxRedemptions, expires_at: m.expiresAt ? new Date(m.expiresAt).toISOString() : null }, 201);
  } catch (err) {
    if (err instanceof RangeError) return c.json({ error: err.message }, 400);
    throw err;
  }
});
api.get('/admin/credit-codes', async (c) => {
  await requireAdmin(c);
  return c.json({ codes: await credits.creditServices().credits.list() });
});
api.delete('/admin/credit-codes/:id', async (c) => {
  await requireAdmin(c);
  try {
    await credits.creditServices().credits.revoke(c.req.param('id'));
  } catch {
    fail(404, 'no such code');
  }
  return c.json({ ok: true });
});
/** Hand someone more invites: { total }. */
api.post('/admin/invite-quota/:userId', async (c) => {
  await requireAdmin(c);
  const total = Number((await body(c)).total);
  if (!Number.isInteger(total) || total < 0 || total > 1000) return c.json({ error: 'total is 0 to 1000' }, 400);
  await credits.creditServices().affiliates.setQuota(c.req.param('userId'), total);
  return c.json({ ok: true, quota: await credits.creditServices().affiliates.quota(c.req.param('userId')) });
});

/* ------------------------------------------------------ admin newsletter -- */

api.get('/admin/newsletter', async (c) => {
  await requireAdmin(c);
  return c.json({ subscribers: await newsletter.subscriberCounts(), issues: await newsletter.listIssues() });
});

/** Draft the next issue from the apps owed a paid slot and the week's new apps. */
api.post('/admin/newsletter/issues', async (c) => {
  const user = await requireAdmin(c);
  const { subject, intro } = await body(c);
  return c.json({ issue: await newsletter.draftIssue({ userId: user.id, subject, intro }) }, 201);
});

api.get('/admin/newsletter/issues/:id', async (c) => {
  await requireAdmin(c);
  const issue = await newsletter.getIssue(c.req.param('id'));
  if (!issue) fail(404, 'no such issue');
  return c.json({ issue });
});

api.patch('/admin/newsletter/issues/:id', async (c) => {
  await requireAdmin(c);
  const issue = await newsletter.updateIssue(c.req.param('id'), await body(c));
  if (!issue) fail(409, 'only a draft can be edited');
  return c.json({ issue });
});

/** Queue an issue; the daemon sends it in batches. A draft can be queued once. */
api.post('/admin/newsletter/issues/:id/send', async (c) => {
  await requireAdmin(c);
  const issue = await newsletter.queueIssue(c.req.param('id'));
  if (!issue) fail(409, 'only a draft can be sent, and only once');
  return c.json({ issue, subscribers: await newsletter.subscriberCounts() });
});

api.post('/admin/publishers/:slug', async (c) => {
  await requireAdmin(c);
  const { verified } = await body(c);
  const v = Boolean(verified);
  const [p] = await db()`
    update publishers set verified = ${v}, verified_by = ${v ? 'staff' : null}, verified_at = ${v ? new Date() : null}, verified_domain = null
    where slug = ${c.req.param('slug')} returning slug, verified, verified_by`;
  if (!p) fail(404, 'no such publisher');
  return c.json({ publisher: p });
});
