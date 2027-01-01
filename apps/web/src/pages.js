import { ADULT, ADULT_LABEL, CATEGORIES, CATEGORY_NAMES, PLANS, config } from './config.js';
import { siteFooter } from './footer.js';
import { publisherPosts } from './share-posts.js';
import { claudeMcpLines, mcpConfig } from './collections.js';
import { BADGE_H, BADGE_W, SQUARE_BADGE_SIZE, badgeSnippets } from './badge.js';
import { ACTIONS, perCredit } from './karma.js';
import { shareLinks } from '@profullstack/bulk-submit/share';

/**
 * Server-rendered store pages. Plain template strings: every value from the
 * database goes through `e()`, every URL through `safeUrl()`, nothing else is
 * trusted. The pages work with JavaScript off; store.js only adds the Install
 * sheet and search-as-you-type.
 */

export const e = (v) =>
  String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

export const safeUrl = (u) => {
  try {
    const x = new URL(String(u));
    return x.protocol === 'https:' || x.protocol === 'http:' ? x.href : '';
  } catch {
    return '';
  }
};

const MARK = `<svg viewBox="0 0 64 64" aria-hidden="true"><rect width="64" height="64" rx="15" fill="#16211d"/><ellipse cx="32" cy="32" rx="27" ry="10.5" transform="rotate(-28 32 32)" fill="none" stroke="#f6f4ed" stroke-opacity=".28" stroke-width="1.6"/><rect x="16" y="16" width="14" height="14" rx="4" fill="#f6f4ed"/><rect x="16" y="34" width="14" height="14" rx="4" fill="#f6f4ed"/><rect x="34" y="34" width="14" height="14" rx="4" fill="#f6f4ed"/><rect x="34" y="16" width="14" height="14" rx="7" fill="#e2582f"/><path d="M41 19.5v7M37.5 23h7" stroke="#16211d" stroke-width="2.2" stroke-linecap="round"/><circle cx="55.2" cy="18.6" r="2.6" fill="#e2582f"/></svg>`;
const SEARCH_ICON = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>`;
export const CHECK = `<svg class="verified" viewBox="0 0 24 24" fill="currentColor" aria-label="verified"><path d="M12 2l2.4 2.1 3.2-.4.9 3.1 2.8 1.6-1 3 1 3-2.8 1.6-.9 3.1-3.2-.4L12 22l-2.4-2.1-3.2.4-.9-3.1-2.8-1.6 1-3-1-3 2.8-1.6.9-3.1 3.2.4z"/><path d="m8.5 12.2 2.3 2.3 4.7-4.9" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

export function layout({ title, description, path = '/', body, stats, head = '', noindex = false }) {
  const url = `${config.siteUrl}${path}`;
  const t = title ? `${title} · pwamart` : 'pwamart: the app store for web apps';
  const d = description ?? 'Find and install Progressive Web Apps on any phone, tablet or computer. No app store review, no 30% cut, nothing to root.';
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${e(t)}</title>
<meta name="description" content="${e(d)}">
<link rel="canonical" href="${e(url)}">
<meta property="og:title" content="${e(t)}">
<meta property="og:description" content="${e(d)}">
<meta property="og:url" content="${e(url)}">
<meta property="og:image" content="${e(config.siteUrl)}/icon-512.png">
<meta name="twitter:card" content="summary">
${noindex ? `<meta name="robots" content="${noindex === 'adult' ? 'noindex, nofollow' : 'noindex'}">` : ''}
<meta name="theme-color" content="#f6f4ed" media="(prefers-color-scheme: light)">
<meta name="theme-color" content="#101814" media="(prefers-color-scheme: dark)">
<link rel="manifest" href="/manifest.webmanifest">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="icon" href="/favicon-32.png" sizes="32x32" type="image/png">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-title" content="pwamart">
<link rel="stylesheet" href="/assets/store.css">
<link rel="alternate" type="application/rss+xml" title="pwamart: new apps" href="/feed.xml">
<link rel="alternate" type="application/rss+xml" title="pwamart: app updates" href="/releases.xml">
<script data-site="${e(config.crawlproof.site)}" src="https://crawlproof.com/stats.js" async></script>
<!-- WebMCP (@profullstack/webmcp): site tools, the /mcp catalog tools and the search/newsletter forms for the AI agent in the visitor's browser. -->
<script type="module" data-webmcp src="https://cdn.jsdelivr.net/npm/@profullstack/webmcp@0/src/embed.js" data-mcp="/mcp" data-search-api="/api/v1/apps?q={query}&amp;limit={limit}" data-search="/apps?q={query}" data-pages='{"apps":"/apps","games":"/games","publishers":"/publishers","newsletter":"/newsletter"}'></script>
${head}
</head>
<body>
<header class="top"><div class="wrap">
  <a class="brand" href="/" aria-label="pwamart home">${MARK}<span>pwamart<b>.</b></span></a>
  <form class="search" action="/apps" role="search" toolname="search_apps_page" tooldescription="Search the pwamart web app store and show the results page" toolautosubmit>${SEARCH_ICON}<input name="q" type="search" placeholder="Search web apps" aria-label="Search web apps" autocomplete="off"></form>
  <nav class="nav">
    <a href="/apps">Browse</a>
    <a href="/games">Games</a>
    <a href="/collections">Collections</a>
    <a href="/publishers">Publishers</a>
    <a href="/leaderboard">Leaderboard</a>
    <a href="/developers">Developers</a>
    <a href="/pricing">Pricing</a>
    <a class="keep" href="/console">Console</a>
    <a class="cta" href="/submit">Submit app</a>
  </nav>
</div></header>
${
  stats
    ? `<div class="hq"><div class="wrap">
  <span class="live">Store online</span>
  <span><b>${e(stats.apps)}</b> apps</span>
  <span><b>${e(stats.publishers)}</b> publishers</span>
  <span><b>${e(stats.installs)}</b> installs</span>
  <span>surfaces: web · pwa · cli · tui · mcp · api · desktop</span>
</div></div>`
    : ''
}
<main>${body}</main>
${siteFooter()}
<script src="/assets/store.js" type="module"></script>
</body>
</html>`;
}

/**
 * One subtle CrawlProof text-link ad. The frame endpoint, not ad.js: it is a
 * cross-origin document with its own CSP, so ours only needs frame-src, and the
 * creative follows the reader's light/dark preference itself (no theme param).
 * text_link is the one fluid format (40px, carries its own "Sponsored" mark).
 */
/** What a share says and links to: "<app name>, found on pwamart.com". */
export function appShare(app, site = config.siteUrl) {
  const url = `${site.replace(/\/$/, '')}/apps/${app.slug}`;
  const host = new URL(site).host;
  return { url, title: app.name, text: `${app.name}, found on ${host}`, links: shareLinks({ url, title: app.name, site: host }) };
}

// The share row's network ids -> the ids the karma ledger tracks (karma.js SHARE_NETWORKS).
const TRACKED_NET = { hackernews: 'hn' };

/**
 * The share row under an app's header: one plain link per network (X, Bluesky,
 * W3BS Social, Mastodon, LinkedIn, Reddit, Hacker News, Threads, Facebook,
 * Telegram, WhatsApp, email), so it works with JavaScript off. store.js adds
 * Copy link and counts the click for karma, as it does for the builder below.
 */
export function shareRow(app) {
  const s = appShare(app);
  return `<div class="share-row" aria-label="Share ${e(app.name)}">
        <span class="share-row-label">Share</span>
        ${s.links.map((l) => `<a data-net="${e(TRACKED_NET[l.id] ?? l.id)}" href="${e(l.href)}" target="_blank" rel="noopener nofollow" title="Share on ${e(l.label)}">${e(l.label)}</a>`).join('')}
        <button type="button" data-copy-link="${e(s.url)}" hidden>Copy link</button>
      </div>`;
}

/**
 * The share + badge builder on an app page: the store-button badge (dark/light),
 * copyable Markdown / HTML / text / link snippets, and a ready post with share
 * links per network. Everything is server-rendered and works without JS; store.js
 * adds Copy buttons, the theme toggle and live-editing of the post.
 */
export function shareBuilder(app) {
  const site = config.siteUrl;
  const page = `${site}/apps/${app.slug}`;
  const alt = `Get ${app.name} on pwamart`;
  const snippets = (theme) => {
    const src = `${site}/badges/get-it-on-pwamart${theme === 'light' ? '-light' : ''}.svg`;
    return {
      markdown: `[![${alt}](${src})](${page})`,
      html: `<a href="${page}"><img src="${src}" alt="${alt}" width="135" height="40"></a>`,
      text: `Get ${app.name} on pwamart: ${page}`,
      link: page,
    };
  };
  const dark = snippets('dark');
  const light = snippets('light');
  const post = `${app.name}${app.summary ? `: ${app.summary}` : ''}\n\nInstall it on any device, no app store needed:\n${page}`;
  const enc = encodeURIComponent;
  const nets = [
    ['x', 'X', `https://x.com/intent/post?text=${enc(post)}`],
    ['bluesky', 'Bluesky', `https://bsky.app/intent/compose?text=${enc(post)}`],
    ['linkedin', 'LinkedIn', `https://www.linkedin.com/sharing/share-offsite/?url=${enc(page)}`],
    ['reddit', 'Reddit', `https://www.reddit.com/submit?url=${enc(page)}&title=${enc(`${app.name}: install it on any device`)}`],
    ['hn', 'Hacker News', `https://news.ycombinator.com/submitlink?u=${enc(page)}&t=${enc(app.name)}`],
    ['mastodon', 'Mastodon', `https://mastodonshare.com/?text=${enc(post)}`],
    ['facebook', 'Facebook', `https://www.facebook.com/sharer/sharer.php?u=${enc(page)}`],
    ['email', 'Email', `mailto:?subject=${enc(app.name)}&body=${enc(post)}`],
  ];
  const block = (kind, label, val) => `
      <div class="snip" data-kind="${kind}">
        <div class="snip-head"><span>${label}</span><button class="btn sm" type="button" data-copy>Copy</button></div>
        <pre><code data-dark="${e(dark[kind])}" data-light="${e(light[kind])}">${e(val)}</code></pre>
      </div>`;
  return `<section class="share" id="share">
    <h2 style="margin:36px 0 6px">Share this app</h2>
    <p class="muted" style="margin:0 0 16px">Put the badge in your README, site or socials. It links straight to this page.</p>
    <div class="share-grid">
      <div class="panel">
        <div class="badge-row">
          <a href="${e(page)}" class="badge-preview" data-badge><img src="/badges/get-it-on-pwamart.svg" alt="${e(alt)}" width="135" height="40" data-dark="/badges/get-it-on-pwamart.svg" data-light="/badges/get-it-on-pwamart-light.svg"></a>
          <div class="seg" role="radiogroup" aria-label="Badge style">
            <button type="button" class="on" data-theme="dark" aria-pressed="true">Dark</button>
            <button type="button" data-theme="light" aria-pressed="false">Light</button>
          </div>
        </div>
        ${block('markdown', 'Markdown (GitHub README)', dark.markdown)}
        ${block('html', 'HTML', dark.html)}
        ${block('text', 'Text', dark.text)}
        ${block('link', 'Link', dark.link)}
        <p class="muted" style="font-size:12.5px;margin:10px 0 0">PNG: <a href="/badges/get-it-on-pwamart.png">1x</a> · <a href="/badges/get-it-on-pwamart@2x.png">2x</a> · <a href="/badges/get-it-on-pwamart@3x.png">3x</a> · light <a href="/badges/get-it-on-pwamart-light@2x.png">2x</a></p>
      </div>
      <div class="panel">
        <label class="post-label" for="share-post">Post</label>
        <textarea id="share-post" rows="6" data-page="${e(page)}" data-title="${e(app.name)}">${e(post)}</textarea>
        <div class="share-nets">
          <button class="btn sm dark" type="button" data-copy-post>Copy post</button>
          <button class="btn sm" type="button" data-native-share hidden>Share…</button>
          ${nets.map(([k, n, href]) => `<a class="btn sm" data-net="${k}" href="${e(href)}" target="_blank" rel="noopener">${n}</a>`).join('')}
        </div>
        <p class="muted" style="font-size:12.5px;margin:10px 0 0">Threads, Discord or anywhere else: Copy post and paste. Signed in, sharing earns <a href="/leaderboard#earn">karma</a> (+1 per network a day).</p>
      </div>
    </div>
  </section>`;
}

/**
 * The live badge (rating + installs) for the publisher's own site, with the
 * backlink state: a homepage that links back earns the ✓ and a followed link.
 */
export function badgeSection(app) {
  const site = config.siteUrl;
  const s = badgeSnippets(app, site);
  const row = (label, val) => `
      <div class="snip"><div class="snip-head"><span>${label}</span><button class="btn sm" type="button" data-copy-text="${e(val)}">Copy</button></div>
        <pre><code>${e(val)}</code></pre></div>`;
  const state = app.badge_verified
    ? `<p><span class="ok-msg" style="color:#2f7d4f;font-weight:600">✓ ${e(app.name)}’s site links back.</span> <span class="muted">Its website link here is followed.</span></p>`
    : `<p class="muted" style="margin:0 0 12px">Put it on <b>${e(app.url)}</b>. Once that page links here, the listing gets the ✓ and a followed link to your site. We check daily; the console (or <code class="inline">pwamart badge ${e(app.slug)} --check</code>) checks now.</p>`;
  return `<section class="share" id="badge">
    <h2 style="margin:36px 0 6px">Badge for your site</h2>
    <p class="muted" style="margin:0 0 12px">A live badge: it shows the rating and installs and links to this page.</p>
    ${state}
    <div class="panel">
      <p style="display:flex;gap:12px;flex-wrap:wrap;margin:0 0 12px">
        <img src="${e(s.dark.image)}" alt="${e(s.alt)}" width="${BADGE_W}" height="${BADGE_H}" loading="lazy">
        <img src="${e(s.light.image)}" alt="${e(s.alt)} (light)" width="${BADGE_W}" height="${BADGE_H}" loading="lazy">
      </p>
      ${row('HTML', s.dark.html)}
      ${row('Markdown (GitHub README)', s.dark.markdown)}
      ${row('HTML, light', s.light.html)}
      <h3 style="margin:24px 0 8px">Square pwamart icon badge</h3>
      <p class="muted" style="font-size:13px;margin:0 0 10px">Pwamart’s square brand icon, linking to this listing.</p>
      <p style="display:flex;gap:12px;flex-wrap:wrap;align-items:center;margin:0 0 12px">
        <img src="${e(s.square.image)}" alt="pwamart square icon badge" width="${SQUARE_BADGE_SIZE}" height="${SQUARE_BADGE_SIZE}" loading="lazy">
      </p>
      ${row('Square icon HTML', s.square.html)}
      ${row('Square icon Markdown (GitHub README)', s.square.markdown)}
    </div>
  </section>`;
}

/** An imported listing nobody has claimed yet: who can claim it, and how. */
export function claimNote(publisher) {
  return `<div class="claim-note"><span class="pill-unclaimed">Unclaimed</span>
    Imported from a public directory. Do you run <b>${e(publisher.claim_domain)}</b>?
    <a href="/console/claim/${e(publisher.slug)}">Claim it →</a></div>`;
}

/** "Get notified" for an app or a publisher: email, this browser, or one click when signed in. store.js wires it. */
export function followButton(kind, slug, name) {
  return `<div class="follow" data-follow-kind="${e(kind)}" data-follow-slug="${e(slug)}" data-follow-name="${e(name)}">
    <button class="btn" type="button" data-follow-open>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.94 1.94 0 0 0 3.4 0"/></svg>
      <span data-follow-label>Get notified</span>
    </button>
    <form class="follow-form" hidden>
      <p class="muted" style="margin:0 0 8px;font-size:13.5px">Hear about ${kind === 'publisher' ? `new apps and updates from ${e(name)}` : `updates to ${e(name)}`}.</p>
      <button class="btn sm dark" type="button" data-follow-push hidden>Notify me in this browser</button>
      <div class="follow-email"><input type="email" name="email" placeholder="you@example.com" autocomplete="email" aria-label="Email"><button class="btn sm" type="submit">Email me</button></div>
      <p class="follow-msg muted" style="margin:6px 0 0;font-size:13px"></p>
    </form>
  </div>`;
}

const RELEASE_KIND = { launched: 'New on pwamart', publisher: 'Release', detected: 'Updated' };

export function releaseItem(r) {
  const when = new Date(r.created_at).toISOString().slice(0, 10);
  return `<li class="release" id="${e(r.id)}">
    <div class="release-head"><span class="pill-kind kind-${e(r.kind)}">${RELEASE_KIND[r.kind] ?? r.kind}</span>${r.version ? `<code>${e(r.version)}</code>` : ''}<time datetime="${e(new Date(r.created_at).toISOString())}">${when}</time></div>
    <b>${e(r.kind === 'launched' ? 'Now on pwamart' : r.title)}</b>
    ${r.notes ? `<div class="prose" style="font-size:14.5px">${e(r.notes)}</div>` : ''}
  </li>`;
}

export function whatsNew(app, releases) {
  if (!releases.length) return '';
  return `<section class="whats-new">
    <div class="block-head" style="margin:36px 0 8px"><h2>What's new</h2><a href="/apps/${e(app.slug)}/releases">All releases →</a></div>
    <ul class="releases">${releases.map(releaseItem).join('')}</ul>
  </section>`;
}

export function releasesPage({ app, releases, stats }) {
  const body = `<div class="wrap" style="max-width:820px">
  <section class="block" style="padding-top:44px">
    <div class="row" style="display:flex;gap:16px;align-items:center">${icon(app, 'icon', 64)}<div><div class="eyebrow">Releases</div><h1 style="font-size:clamp(30px,4.6vw,46px);margin-top:6px">${e(app.name)}</h1></div></div>
    <div style="display:flex;gap:10px;flex-wrap:wrap;margin:18px 0 6px;align-items:center">
      <a class="btn sm" href="/apps/${e(app.slug)}">Back to the app</a>
      ${followButton('app', app.slug, app.name)}
      <a class="btn sm" href="/apps/${e(app.slug)}/releases.xml">RSS</a>
    </div>
  </section>
  ${releases.length ? `<ul class="releases">${releases.map(releaseItem).join('')}</ul>` : '<div class="empty">No releases yet.</div>'}
</div>
<dialog class="sheet" id="sheet"><div class="sheet-in" id="sheet-in"></div></dialog>`;
  return layout({
    title: `${app.name} releases`,
    description: `What's new in ${app.name}, and how to get notified.`,
    path: `/apps/${app.slug}/releases`,
    body,
    stats,
    head: `<link rel="alternate" type="application/rss+xml" title="${e(app.name)} releases" href="/apps/${e(app.slug)}/releases.xml">`,
  });
}

export function adSlot(placement) {
  const src = `https://crawlproof.com/api/ads/frame?slot=${encodeURIComponent(config.crawlproof.slot)}&format=text_link`;
  return `<div class="cp-ad cp-ad-${e(placement)}"><iframe src="${e(src)}" title="Sponsored" loading="lazy" referrerpolicy="strict-origin-when-cross-origin" scrolling="no"></iframe></div>`;
}

export function icon(app, cls = 'icon', size = 58) {
  const src = safeUrl(app.icon);
  if (src)
    return `<img class="${cls}" src="${e(src)}" alt="" width="${size}" height="${size}" loading="lazy" referrerpolicy="no-referrer" style="background:${e(app.background_color || 'var(--paper-2)')}">`;
  return `<span class="${cls} ph" style="width:${size}px;height:${size}px">${e((app.name || '?').slice(0, 1).toUpperCase())}</span>`;
}

const stars = (r) => (r ? `★ ${Number(r).toFixed(1)}` : 'new');
const fmt = (n) => (n >= 1000 ? `${(n / 1000).toFixed(n >= 10_000 ? 0 : 1)}k` : String(n ?? 0));

export function card(app) {
  return `<article class="card app-card">
  ${icon(app)}
  <div class="body">
    <div class="name"><a href="/apps/${e(app.slug)}">${e(app.name)}</a></div>
    <div class="by">${e(app.publisher.name)} ${app.publisher.verified ? CHECK : ''}</div>
    <div class="sum">${e(app.summary ?? '')}</div>
    <div class="meta"><button class="card-vote" type="button" data-card-vote="${e(app.slug)}" aria-pressed="false" title="Upvote ${e(app.name)} (+1 karma)">▲ <b>${fmt(app.votes ?? 0)}</b></button><span>${stars(app.rating)}</span><span>${fmt(app.installs)} installs</span><span>${e(app.category_name)}</span></div>
    <div class="flags">${surfaceFlags(app)}${app.offline ? OFFLINE_TAG : ''}</div>
  </div>
</article>`;
}

/** PWA / CLI / API / MCP / Desktop: what an app can be used as. `all` also shows the ones it is not. */
export const SURFACE_NAMES = { pwa: 'PWA', cli: 'CLI', api: 'API', mcp: 'MCP', desktop: 'Desktop' };
const SURFACE_TITLES = {
  pwa: 'Installs as an app from the browser',
  cli: 'Has a command line tool, installed with curl | sh',
  api: 'Has an HTTP API',
  mcp: 'Has an MCP server for AI agents',
  desktop: 'Has a native desktop app to download',
};
export function surfaceFlags(app, { all = false } = {}) {
  const s = app.surfaces ?? { pwa: true };
  return Object.keys(SURFACE_NAMES)
    .filter((k) => all || s[k])
    .map((k) => `<span class="tag surf s-${k}${s[k] ? '' : ' off'}" title="${e(s[k] ? SURFACE_TITLES[k] : `No ${SURFACE_NAMES[k]} found`)}">${s[k] ? '' : '<span class="sr-only">no </span>'}${SURFACE_NAMES[k]}</span>`)
    .join('');
}

/** The small "Works offline" tag on cards and the details page. */
export const OFFLINE_TAG = '<span class="tag offline" title="Its service worker answers from a cache, so it opens without a connection">Works offline</span>';

export function grid(apps, emptyText = 'No apps here yet.') {
  if (!apps.length) return `<div class="empty">${e(emptyText)} <a href="/console/submit">Submit one</a>.</div>`;
  return `<div class="grid">${apps.map(card).join('')}</div>`;
}

/** The one-line 18+ notice a member sees the first time they open the adult category in a session. */
export const adultNote = (notice) => (notice ? `<p class="notice adult-notice" role="note" style="margin:0 0 16px;padding:10px 14px;border:1px solid currentColor;border-radius:10px;font-size:14px;max-width:max-content"><b>18+</b> ${e(notice)}</p>` : '');

// `adult`: the reader is signed in, so the Adult (18+) entry is listed (last, and
// even when empty). It is never in the chips an anonymous reader gets.
function categoryChips(counts, active, keep = {}, adult = false) {
  const href = (category) => {
    const p = new URLSearchParams({ ...(category ? { category } : {}), ...keep });
    return p.size ? `/apps?${p}` : '/apps';
  };
  return `<div class="chips">
  <a class="chip${active ? '' : ' on'}" href="${e(href(null))}">All</a>
  ${CATEGORIES.filter(([slug]) => counts[slug] || slug === active)
    .map(([slug, name]) => `<a class="chip${slug === active ? ' on' : ''}" href="${e(href(slug))}">${e(name)} <small>${counts[slug] ?? 0}</small></a>`)
    .join('')}
  ${adult ? `<a class="chip${active === ADULT ? ' on' : ''}" data-adult rel="nofollow" href="${e(href(ADULT))}">${e(ADULT_LABEL)} <small>${counts[ADULT] ?? 0}</small></a>` : ''}
</div>`;
}

/* --------------------------------------------------------------- home -- */

/** A one-line command with a Copy button. */
export const cmdLine = (cmd, label = 'Copy the command') =>
  `<div class="install-line"><code>${e(cmd)}</code><button class="btn sm" type="button" data-copy-text="${e(cmd)}" aria-label="${e(label)}">Copy</button></div>`;

/** The one-line install, copyable, with the sign-in / upgrade / uninstall commands under it. */
function installBar() {
  const cmd = `curl -fsSL ${config.siteUrl}/install.sh | sh`;
  return `<div class="install-bar">
        <div class="install-line"><code>${e(cmd)}</code><button class="btn sm" type="button" data-copy-text="${e(cmd)}" aria-label="Copy the install command">Copy</button></div>
        <p class="install-more">Then <code>pwamart login</code> · <a href="/developers#cli">upgrade, uninstall, logout</a> · or <code>npm i -g @profullstack/pwamart</code></p>
      </div>`;
}

export function homePage({ featured, top, fresh, counts, stats, features = {}, surfaces = {}, collections = [], karma = null, adult = false }) {
  const tints = ['#e5eadb', '#f3e2d6', '#e1e6ee', '#efe6cf'];
  const body = `
<div class="wrap">
  <section class="hero">
    <div>
      <div class="eyebrow">The app store for the open web</div>
      <h1>Every web app, <em>installable</em> anywhere.</h1>
      <p class="lede">pwamart lists Progressive Web Apps and installs them on iPhone, Android, Mac, Windows and Linux, from a browser, a terminal, a desktop app or an AI agent. No app store review, no 30% cut, no rooting.</p>
      <div class="hero-actions">
        <a class="btn primary lg" href="/apps">Browse apps</a>
        <a class="btn lg" href="/console/submit">List your PWA free</a>
      </div>
      ${installBar()}
    </div>
    <div class="term" aria-label="pwamart from a terminal">
      <div class="dots"><i></i><i></i><i></i></div>
      <div><span class="p">$</span> curl -fsSL ${e(config.siteUrl)}/install.sh | sh</div>
      <div><span class="p">$</span> pwamart login <span class="p"># OAuth in your browser</span></div>
      <div><span class="p">$</span> pwamart search notes</div>
      <div class="g">  ✓ ${e(stats.apps)} apps indexed</div>
      <div><span class="p">$</span> pwamart install <span class="o">${e(top[0]?.slug ?? 'your-app')}</span></div>
      <div class="g">  ✓ opened as an app window · desktop entry written</div>
      <div><span class="p">$</span> pwamart tui</div>
      <div class="p">  # browse the store in your terminal</div>
      <div><span class="p">$</span> claude mcp add pwamart -- npx -y @profullstack/pwamart-mcp</div>
    </div>
  </section>

  ${
    featured.length
      ? `<section class="block"><div class="block-head"><h2>Featured</h2><a href="/featured">Get featured · $19 →</a></div>
  <div class="feature-grid">${featured
    .slice(0, 4)
    .map(
      (a, i) => `<a class="feature" href="/apps/${e(a.slug)}" style="--tint:${tints[i % tints.length]}">
      ${icon(a, 'icon', 76)}
      <div><div class="eyebrow">${e(a.category_name)}</div><h3 style="margin:6px 0 4px">${e(a.name)}</h3><div class="muted" style="font-size:14px">${e(a.summary ?? '')}</div></div>
    </a>`,
    )
    .join('')}</div></section>`
      : ''
  }

  <section class="block"><div class="block-head"><h2>Categories</h2><a href="/apps">All apps →</a></div>${categoryChips(counts, null, {}, adult)}
    <div class="chips" style="margin-top:12px"><a class="chip" href="/apps?feature=offline">Works offline <small>${e(features.offline ?? 0)}</small></a>${['cli', 'mcp', 'api', 'desktop']
      .map((k) => `<a class="chip" href="/apps?surface=${k}">Has ${SURFACE_NAMES[k]} <small>${e(surfaces[k] ?? 0)}</small></a>`)
      .join('')}</div></section>
  ${
    collections.length
      ? `<section class="block"><div class="block-head"><h2>Collections for agentic workflows</h2><a href="/collections">All collections →</a></div><div class="col-grid">${collections.slice(0, 6).map(collectionCard).join('')}</div></section>`
      : ''
  }
  <section class="block"><div class="block-head"><h2>Top apps</h2><a href="/apps?sort=top">See all →</a></div>${grid(top)}</section>
  <section class="block"><div class="block-head"><h2>New this week</h2><a href="/apps?sort=new">See all →</a></div>${grid(fresh)}</section>
  ${karmaWidget(karma)}

  <section class="block">
    <div class="block-head"><h2>One store, every surface</h2></div>
    <div class="bigrow">
      <div class="tile"><div class="k">Phone</div><h3>One tap on Android</h3><p>Chrome installs a real app. On iPhone, Add to Home Screen or a one-tap profile.</p></div>
      <div class="tile"><div class="k">Desktop</div><h3>pwamart Desktop</h3><p>Install web apps as windows with their own icons on Mac, Windows and Linux.</p></div>
      <div class="tile"><div class="k">Terminal</div><h3>CLI + TUI</h3><p><code>pwamart</code> searches and installs; <code>pwamart tui</code> is the whole store on hqtui.</p></div>
      <div class="tile"><div class="k">Agents</div><h3>MCP + API</h3><p>Agents search the catalog and install apps through MCP or <code>/api/v1</code>.</p></div>
      <div class="tile"><div class="k">TronBrowser</div><h3>Built in</h3><p>Install opens the app in its own TronBrowser window with the launcher's settings.</p></div>
    </div>
  </section>
</div>`;
  return layout({ body, stats });
}

/* ------------------------------------------------------------- browse -- */

export function browsePage({ q, category, sort, list, counts, offset, limit, stats, publisher = null, feature = null, features = {}, surface = null, surfaces = {}, adult = false, notice = null, ads = true }) {
  const base = publisher ? `Apps by ${publisher.name}` : q ? `“${q}”` : category ? CATEGORY_NAMES[category] ?? 'Apps' : 'All web apps';
  const offlineTitle = feature === 'offline' ? (q || category || publisher ? `${base} · works offline` : 'Web apps that work offline') : base;
  const title = surface && surface !== 'pwa' ? `${offlineTitle} · with ${{ cli: 'a CLI', api: 'an API', mcp: 'an MCP server' }[surface]}` : offlineTitle;
  const qs = (o, { feat = feature, surf = surface } = {}) => {
    const p = new URLSearchParams();
    if (q) p.set('q', q);
    if (category) p.set('category', category);
    if (publisher) p.set('publisher', publisher.slug);
    if (sort) p.set('sort', sort);
    if (feat) p.set('feature', feat);
    if (surf) p.set('surface', surf);
    if (o) p.set('offset', o);
    return `/apps?${p}`;
  };
  const keep = { ...(publisher ? { publisher: publisher.slug } : {}), ...(sort ? { sort } : {}), ...(feature ? { feature } : {}), ...(surface ? { surface } : {}) };
  const surfaceChips = ['cli', 'mcp', 'api', 'desktop']
    .map((k) => `<a class="chip${surface === k ? ' on' : ''}" data-surface="${k}" href="${e(qs(0, { surf: surface === k ? null : k }))}">${surface === k ? '✕ ' : ''}Has ${SURFACE_NAMES[k]} <small>${e(surfaces[k] ?? 0)}</small></a>`)
    .join('');
  const offlineChip = `<div class="chips" style="margin-top:12px"><a class="chip${feature === 'offline' ? ' on' : ''}" data-feature="offline" href="${e(qs(0, { feat: feature === 'offline' ? null : 'offline' }))}">${feature === 'offline' ? '✕ ' : ''}Works offline <small>${e(features.offline ?? 0)}</small></a>${surfaceChips}</div>`;
  const sorts = [['top', 'Top'], ['votes', 'Top voted'], ['new', 'Newest'], ['rating', 'Top rated'], ['name', 'A–Z']];
  const body = `<div class="wrap">
  <section class="block" style="padding-top:40px">
    <div class="eyebrow">${e(list.total)} result${list.total === 1 ? '' : 's'}</div>
    <h1 style="font-size:clamp(34px,5vw,56px);margin:8px 0 10px">${e(title)}</h1>
    <p class="muted" style="font-size:13.5px;margin:0 0 18px">Tap ▲ on any app you like: +${ACTIONS.vote.points} karma a vote, up to ${ACTIONS.vote.daily} a day. Every ${perCredit()} karma is a free Featured week. <a href="/leaderboard#earn">How to earn</a></p>
    ${publisher ? `<div class="chips" style="margin-bottom:12px"><a class="chip on" href="/publishers/${e(publisher.slug)}">${e(publisher.name)}</a><a class="chip" href="/apps">✕ all publishers</a><a class="chip" href="/publishers">Browse publishers →</a></div>` : ''}
    ${adultNote(notice)}
    ${categoryChips(counts, category, keep, adult)}
    ${offlineChip}
    ${q ? '' : `<div class="chips" style="margin-top:12px">${sorts.map(([k, n]) => `<a class="chip${(sort || 'top') === k ? ' on' : ''}" href="/apps?${new URLSearchParams({ ...(category ? { category } : {}), ...(publisher ? { publisher: publisher.slug } : {}), ...(feature ? { feature } : {}), ...(surface ? { surface } : {}), sort: k })}">${n}</a>`).join('')}</div>`}
  </section>
  ${ads && list.apps.length ? adSlot('browse') : ''}
  <section class="block" style="padding-top:0">${grid(list.apps, q ? 'Nothing matches that search.' : 'No apps in this category yet.')}</section>
  <div class="pager">
    ${offset > 0 ? `<a class="btn" href="${e(qs(Math.max(0, offset - limit)))}">← Previous</a>` : ''}
    ${offset + limit < list.total ? `<a class="btn" href="${e(qs(offset + limit))}">Next →</a>` : ''}
  </div>
</div>`;
  return layout({ title, path: category === ADULT ? `/apps?category=${ADULT}` : feature ? `/apps?feature=${feature}` : surface ? `/apps?surface=${surface}` : '/apps', body, stats, noindex: category === ADULT ? 'adult' : Boolean(q) });
}

/** The games directory: the original daily trivia round plays right here first, then published developer PWAs.
 *  pwamart.com/games is the ONE home for games (Anthony 2026-12-06). The round, play, score and leaderboard
 *  API stays on pit.world (CORS *, already in connect-src); /assets/games.js drives it. The directory works
 *  without JS; the round needs it. */
export function gamesDirectoryPage({ stats, apps = [], featured = [], count = 0, priceCents = 0, gameApi = 'https://pit.world' } = {}) {
  const price = priceCents ? `$${(priceCents / 100).toFixed(priceCents % 100 ? 2 : 0)}` : null;
  const body = `<div class="wrap">
  <section class="games-hero">
    <div>
      <div class="eyebrow">pwamart · Games</div>
      <h1>Good games, <em>one tap away.</em></h1>
      <p class="lede">Play today's original trivia round right here, then browse browser games from independent developers that install as PWAs.</p>
      <div class="hero-actions"><a class="btn primary lg" href="#daily-round">Play today's daily round</a><a class="btn lg" href="/console/submit">Submit a PWA game</a></div>
      <p class="muted">${e(count)} published games · Free to browse · No prize pots or crypto payouts</p>
    </div>
    <article class="games-own card games-play" id="daily-round" aria-labelledby="daily-round-title" data-pf-games data-api="${e(gameApi)}" data-site="pwamart.com">
      <div class="eyebrow">Original · Daily trivia</div>
      <h2 id="daily-round-title">Today's quick round</h2>
      <p class="games-topic" data-game-topic>Ten questions, a few minutes, a fresh round every day.</p>
      <p class="games-status" data-game-status role="status" aria-live="polite">Loading today's round…</p>
      <div class="games-content" data-game-content><noscript><p>Turn on JavaScript to play the daily round.</p></noscript></div>
    </article>
  </section>

  <section class="games-daily block">
    <div class="games-board card"><div class="eyebrow">Play fair</div><h2>Today's leaderboard</h2><ol data-game-leaderboard><li>Loading the board…</li></ol></div>
    <form class="games-digest-form" data-games-subscribe data-api="${e(gameApi)}" toolname="get_daily_game_email" tooldescription="Opt in to one short daily trivia round by email (confirm first)">
      <div class="eyebrow">Daily round by email</div>
      <label for="games-daily-email">Get one short round a day. We send a confirmation link first; every game email has a one-click unsubscribe.</label>
      <div class="field-group"><input id="games-daily-email" name="email" type="email" autocomplete="email" placeholder="you@example.com" required><button class="btn primary" type="submit">Send me the daily round</button></div>
      <small data-games-subscribe-status role="status" aria-live="polite"></small>
    </form>
  </section>

  <p class="games-premium"><span class="eyebrow">Optional publisher spotlight</span> The existing pwamart featured listing is ${price ?? 'available at current pricing'}; <a href="/featured">see the current terms</a>. No new game-specific price is set here.</p>

  ${featured.length ? `<section class="block"><div class="block-head"><div><div class="eyebrow">Independent developers</div><h2>Featured games</h2></div><a href="/featured">Current featured options${price ? ` · ${price}` : ''} →</a></div>${grid(featured)}</section>` : ''}
  <section class="block" id="directory"><div class="block-head"><div><div class="eyebrow">The directory</div><h2>Browser games</h2></div><a href="/apps?category=games">All game listings →</a></div>
    <p class="muted">Every card below is a game submitted by its developer and published on pwamart.</p>
    ${grid(apps, 'No developer games are listed yet. Submit an installable PWA game and it can appear here.')}
  </section>
  <section class="games-digest block" id="game-digest">
    <div><div class="eyebrow">A weekly note, only if you ask</div><h2>New games in your inbox.</h2><p>Join the waitlist for a short weekly digest of newly published browser games. Confirm your email first; unsubscribe from any issue in one click.</p></div>
    <form method="post" action="/newsletter" class="games-digest-form" toolname="join_games_waitlist" tooldescription="Join the opt-in weekly waitlist for newly published PWA games">
      <input type="hidden" name="source" value="games-directory"><label for="games-digest-email">Email address</label>
      <div class="field-group"><input id="games-digest-email" name="email" type="email" autocomplete="email" placeholder="you@example.com" required><button class="btn primary" type="submit">Join the waitlist</button></div>
      <small>One weekly pwamart digest at most. No separate daily mail from this form.</small>
    </form>
  </section>
  <section class="games-submit block"><div><div class="eyebrow">For developers</div><h2>Got a game that installs?</h2><p>Submit its PWA URL in the console and choose Games. Published listings join this directory and the weekly new-games digest.</p></div><a class="btn" href="/console/submit">List your game free</a></section>
</div>`;
  return layout({
    title: 'Browser Games Directory',
    description: 'Play the daily trivia round, discover installable PWA browser games, and join the opt-in weekly digest of new games.',
    path: '/games',
    body,
    stats,
    head: '<script src="/assets/games.js" type="module"></script>',
  });
}

/* ------------------------------------------------------------ details -- */

const SURFACE_ICONS = {
  phone: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="6" y="2" width="12" height="20" rx="3"/><path d="M11 18h2"/></svg>',
  desk: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="4" width="20" height="13" rx="2"/><path d="M8 21h8M12 17v4"/></svg>',
  term: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="3" width="20" height="18" rx="2"/><path d="m6 9 3 3-3 3M12 15h5"/></svg>',
  bot: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="4" y="8" width="16" height="12" rx="3"/><path d="M12 4v4M9 13h.01M15 13h.01"/></svg>',
};

export function appPage({ app, publisher, reviews, related, releases = [], comments = [], stats, notice = null, ads = true }) {
  const start = safeUrl(app.start_url) || safeUrl(app.url);
  const host = (() => {
    try {
      return new URL(app.origin).host;
    } catch {
      return app.origin;
    }
  })();
  const data = {
    slug: app.slug,
    name: app.name,
    start_url: start,
    manifest_id: app.manifest_id,
    icon: safeUrl(app.icon),
    installable: app.installable,
  };
  const required = (app.checks ?? []).filter((c) => c.level === 'required');
  const recommended = (app.checks ?? []).filter((c) => c.level !== 'required');
  const ld = {
    '@context': 'https://schema.org',
    '@type': 'WebApplication',
    name: app.name,
    url: start,
    applicationCategory: app.category_name,
    operatingSystem: 'Any (web browser)',
    description: app.summary ?? app.description ?? '',
    image: safeUrl(app.icon) || undefined,
    author: { '@type': 'Organization', name: publisher?.name ?? app.publisher.name },
    offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
    ...(app.rating_count ? { aggregateRating: { '@type': 'AggregateRating', ratingValue: app.rating, ratingCount: app.rating_count } } : {}),
  };
  const body = `<div class="wrap">
  ${notice ? `<div style="padding-top:20px">${adultNote(notice)}</div>` : ''}
  <section class="app-head">
    ${icon(app, 'icon', 128)}
    <div>
      <div class="eyebrow"><a href="/apps?category=${e(app.category)}" style="text-decoration:none">${e(app.category_name)}</a>${app.featured ? ' · <a href="/featured" style="text-decoration:none;color:#e2582f">★ Featured</a>' : ''}</div>
      <h1 style="margin-top:8px">${e(app.name)}</h1>
      <div class="by">by <a href="/publishers/${e(app.publisher.slug)}">${e(app.publisher.name)}</a> ${app.publisher.verified ? CHECK : ''} <span class="muted">· ${e(host)}</span></div>
      <div class="flags" style="margin-top:8px">${surfaceFlags(app, { all: true })}${app.offline ? `<a href="/apps?feature=offline" style="text-decoration:none">${OFFLINE_TAG}</a>` : ''}</div>
      ${app.summary ? `<p class="lede" style="margin:12px 0 0;font-size:17px">${e(app.summary)}</p>` : ''}
      ${app.publisher.claimable ? claimNote(app.publisher) : ''}
      <div class="stats">
        <div><b>${app.rating ? `${Number(app.rating).toFixed(1)} ★` : '–'}</b><span>${e(app.rating_count)} ratings</span></div>
        <div><b>${fmt(app.installs)}</b><span>installs</span></div>
        <div><b data-votes>${fmt(app.votes ?? 0)}</b><span>upvotes</span></div>
        <div><b>${app.score ?? '–'}${app.score !== null ? '%' : ''}</b><span>pwa score</span></div>
        <div><b>${app.verified ? 'Yes' : 'No'}</b><span>verified</span></div>
      </div>
      ${app.category === ADULT ? '' : shareRow(app)}
    </div>
    <div class="install-box">
      <button class="btn primary lg" id="install" type="button" data-app='${e(JSON.stringify(data))}'>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M12 4v11m0 0-4.5-4.5M12 15l4.5-4.5M5 20h14"/></svg>
        Install
      </button>
      <a class="btn" id="open" href="${e(start)}" target="_blank" rel="noopener">Open in browser</a>
      <div class="hint" id="install-hint">Free · works on phone, tablet and desktop</div>
      <button class="btn upvote" type="button" id="upvote" data-slug="${e(app.slug)}" aria-pressed="false" title="Upvote ${e(app.name)}">▲ Upvote <b data-votes>${fmt(app.votes ?? 0)}</b></button>
      ${followButton('app', app.slug, app.name)}
    </div>
  </section>

  ${
    app.screenshots?.length
      ? `<div class="shots">${app.screenshots
          .map((s) => safeUrl(s.src))
          .filter(Boolean)
          .map((src) => `<img src="${e(src)}" alt="Screenshot of ${e(app.name)}" loading="lazy" referrerpolicy="no-referrer">`)
          .join('')}</div>`
      : ''
  }

  <div class="cols">
    <div>
      <h2 style="margin-bottom:12px">About</h2>
      <div class="prose">${e(app.description || app.summary || 'No description yet.')}</div>

      <h2 id="use" style="margin:36px 0 12px">Install it your way</h2>
      <h3 class="surf-head"><span class="tag surf s-pwa">PWA</span> As an app</h3>
      <div class="surfaces panel">
        <div class="surface"><span class="glyph">${SURFACE_ICONS.phone}</span><div><b>iPhone &amp; iPad</b> · Share → Add to Home Screen, or <a href="/apps/${e(app.slug)}/install.mobileconfig">the one-tap profile</a></div></div>
        <div class="surface"><span class="glyph">${SURFACE_ICONS.phone}</span><div><b>Android</b> · Install, then confirm in Chrome; it lands in your app drawer</div></div>
        <div class="surface"><span class="glyph">${SURFACE_ICONS.desk}</span><div><b>Desktop</b> · Chrome or Edge install it as a window; <a href="/developers#desktop">pwamart Desktop</a> does it for any browser</div></div>
        <div class="surface"><span class="glyph">${SURFACE_ICONS.term}</span><div><b>Terminal</b><code>npx -y @profullstack/pwamart install ${e(app.slug)}</code></div></div>
        <div class="surface"><span class="glyph">${SURFACE_ICONS.term}</span><div><b>TronBrowser</b><code>tron --app=${e(start)}</code></div></div>
        <div class="surface"><span class="glyph">${SURFACE_ICONS.bot}</span><div><b>Agents</b> · ask any MCP client to “install ${e(app.name)} from pwamart”</div></div>
      </div>
      ${surfaceInstructions(app)}

      ${whatsNew(app, releases)}

      ${shareBuilder(app)}
      ${badgeSection(app)}

      <h2 style="margin:36px 0 4px">Ratings &amp; reviews</h2>
      ${reviews.length ? reviews.map((r) => `<div class="review"><span class="stars">${'★'.repeat(r.rating)}${'☆'.repeat(5 - r.rating)}</span> <b>${e(r.author)}</b>${karmaChip(r.karma)}<div class="prose">${e(r.body)}</div></div>`).join('') : '<p class="muted">No reviews yet.</p>'}
      <form id="review" class="panel" style="margin-top:16px;display:grid;gap:10px" data-slug="${e(app.slug)}">
        <label>Your rating <select name="rating" required><option value="5">★★★★★</option><option value="4">★★★★</option><option value="3">★★★</option><option value="2">★★</option><option value="1">★</option></select></label>
        <textarea name="body" rows="3" placeholder="What is it like to use? (sign in to post)" style="font:inherit;padding:10px;border-radius:10px;border:1px solid var(--line);background:var(--paper);color:var(--ink)"></textarea>
        <button class="btn sm dark" style="justify-self:start">Post review</button>
        <p class="muted" style="margin:0;font-size:12.5px">A rating with 30+ characters earns 5 <a href="/leaderboard#earn">karma</a>.</p>
      </form>
      ${commentsSection(app, comments)}
    </div>
    <aside style="display:grid;gap:14px;align-content:start">
      <div class="panel">
        <h3>Information</h3>
        <dl class="kv">
          <dt>Publisher</dt><dd><a href="/publishers/${e(app.publisher.slug)}">${e(app.publisher.name)}</a></dd>
          <dt>Website</dt><dd><a href="${e(safeUrl(app.origin))}" rel="${app.badge_verified ? 'noopener' : 'noopener nofollow ugc'}" target="_blank">${e(host)}</a>${app.badge_verified ? ' <span title="Their site links back to pwamart" style="color:#2f7d4f">✓</span>' : ''}</dd>
          <dt>Category</dt><dd>${e(app.category_name)}</dd>
          <dt>Opens as</dt><dd>${e(app.display ?? 'browser')}</dd>
          <dt>Surfaces</dt><dd>${['PWA', ...['cli', 'api', 'mcp', 'desktop'].filter((k) => app.surfaces?.[k]).map((k) => SURFACE_NAMES[k])].join(' · ')}</dd>
          <dt>Offline</dt><dd>${app.offline ? 'Works offline' : app.offline_reason && !app.offline_reason.startsWith('not checked') ? `No (${e(app.offline_reason)})` : '–'}</dd>
          <dt>Price</dt><dd>Free to install</dd>
          ${app.updated_at ? `<dt>Checked</dt><dd>${e(new Date(app.checked_at ?? app.updated_at).toISOString().slice(0, 10))}</dd>` : ''}
          <dt>Manifest</dt><dd>${app.manifest_url ? `<a href="${e(safeUrl(app.manifest_url))}" rel="noopener nofollow" target="_blank">view</a>` : '–'}</dd>
        </dl>
      </div>
      <div class="panel">
        <h3>Installability</h3>
        <ul class="checks">
          ${required.map((c) => `<li><span class="${c.ok ? 'ok' : 'no'}">${c.ok ? '✓' : '✕'}</span>${e(c.label)}</li>`).join('')}
          ${recommended.map((c) => `<li><span class="${c.ok ? 'ok' : 'rec'}">${c.ok ? '✓' : '○'}</span>${e(c.label)}</li>`).join('')}
        </ul>
      </div>
      ${
        publisher
          ? `<div class="panel"><h3 style="display:flex;gap:10px;align-items:center">${safeUrl(publisher.avatar_url) ? `<img src="${e(safeUrl(publisher.avatar_url))}" width="32" height="32" alt="" referrerpolicy="no-referrer" style="border-radius:8px;object-fit:cover">` : ''}${e(publisher.name)} ${publisher.verified ? CHECK : ''}</h3>${publisher.bio ? `<p class="muted" style="margin:0 0 8px;font-size:14px">${e(publisher.bio)}</p>` : ''}<a href="/publishers/${e(publisher.slug)}">More from this publisher →</a></div>`
          : ''
      }
      ${ads ? adSlot('app') : ''}
    </aside>
  </div>
  ${related.length ? `<section class="block"><div class="block-head"><h2>More in ${e(app.category_name)}</h2></div>${grid(related)}</section>` : ''}
</div>
<dialog class="sheet" id="sheet"><div class="sheet-in" id="sheet-in"></div></dialog>`;
  return layout({
    title: `${app.name}: install the web app`,
    description: app.summary ?? `Install ${app.name} on any device from pwamart.`,
    path: `/apps/${app.slug}`,
    body,
    stats,
    noindex: app.category === ADULT ? 'adult' : app.status !== 'published',
    head: `<link rel="alternate" type="application/rss+xml" title="${e(app.name)} releases" href="/apps/${e(app.slug)}/releases.xml"><script type="application/ld+json">${JSON.stringify(ld).replace(/</g, '\\u003c')}</script>`,
  });
}

/** CLI, MCP, API and desktop instructions for the surfaces an app has; a note for its publisher about the rest. */
export function surfaceInstructions(app) {
  const s = app.surfaces ?? {};
  const one = (mcp) => [{ slug: app.slug, surfaces: { mcp } }];
  const out = [];
  if (s.cli) {
    const c = s.cli;
    const script = safeUrl(c.script);
    out.push(`<h3 class="surf-head"><span class="tag surf s-cli">CLI</span> From a terminal</h3>
      <div class="surfaces panel">
        ${c.install ? `<div><b>Install</b> · the publisher's own installer${script ? ` (<a href="${e(script)}" rel="noopener nofollow" target="_blank">read it first</a>)` : ''}${cmdLine(c.install, `Copy the ${app.name} install command`)}</div>` : ''}
        ${c.w3bs ? `<div><b>${c.install ? 'Or with' : 'With'} w3bs</b>, which keeps it current with <code class="inline">w3bs update</code> · <a href="${e(safeUrl(c.w3bs_url))}" rel="noopener" target="_blank">on w3bs.org/packages ↗</a>${cmdLine(c.w3bs_install, 'Copy the w3bs install command')}<div class="muted" style="font-size:13px;margin-top:4px">No w3bs yet? <code class="inline">curl -fsSL https://w3bs.org/install.sh | sh</code></div></div>` : ''}
        ${c.commands?.length ? `<div><b>Then run</b> ${c.commands.map((x) => `<code class="inline">${e(x)}</code>`).join(' ')} · try <code class="inline">${e(c.commands[0])} --help</code></div>` : ''}
      </div>`);
  }
  if (s.mcp) {
    const m = s.mcp;
    const json = JSON.stringify(mcpConfig(one(m)), null, 2);
    out.push(`<h3 class="surf-head"><span class="tag surf s-mcp">MCP</span> For AI agents</h3>
      <div class="surfaces panel">
        <div><b>Claude Code</b>${cmdLine(claudeMcpLines(one(m))[0], 'Copy the claude mcp add command')}</div>
        ${m.url && m.stdio ? `<div><b>Or locally, over stdio</b>${cmdLine(m.stdio)}</div>` : ''}
        <div><b>Claude Desktop, Cursor and other clients</b> · add it under <code class="inline">mcpServers</code> (or a project's <code class="inline">.mcp.json</code>)<pre class="code">${e(json)}</pre></div>
        ${m.url ? `<div class="muted" style="font-size:13px">Streamable HTTP endpoint <code class="inline">${e(m.url)}</code>${m.name ? ` · server <code class="inline">${e(m.name)}</code>` : ''}${m.auth ? " · needs the app's API key (see its docs)" : ''}</div>` : ''}
      </div>`);
  }
  if (s.api) {
    const a = s.api;
    const docs = safeUrl(a.docs);
    const openapi = safeUrl(a.openapi);
    out.push(`<h3 class="surf-head"><span class="tag surf s-api">API</span> Over HTTP</h3>
      <div class="surfaces panel">
        <div><b>Base URL</b>${cmdLine(a.base, 'Copy the API base URL')}</div>
        ${openapi ? `<div><b>OpenAPI</b> · <a href="${e(openapi)}" rel="noopener nofollow" target="_blank">${e(openapi)}</a>: generate a client, or load it into an agent as tools</div>` : ''}
        ${docs ? `<div><b>Hand the docs to an agent</b>${cmdLine(`curl -fsSL ${docs}`, 'Copy the docs command')}</div>` : ''}
      </div>`);
  }
  if (s.desktop) {
    const d = s.desktop;
    const page = safeUrl(d.page);
    const files = (d.downloads ?? []).map((x) => ({ label: x.label, url: safeUrl(x.url) })).filter((x) => x.url);
    out.push(`<h3 class="surf-head"><span class="tag surf s-desktop">Desktop</span> On your computer</h3>
      <div class="surfaces panel">
        ${page ? `<div><b><a href="${e(page)}" rel="noopener nofollow" target="_blank">Download the desktop app ↗</a></b> · the publisher's own downloads</div>` : ''}
        ${files.length ? `<div><b>${page ? 'Or pick yours' : 'Downloads'}</b><ul class="downloads">${files.map((x) => `<li><a href="${e(x.url)}" rel="noopener nofollow">${e(x.label || x.url)}</a></li>`).join('')}</ul></div>` : ''}
      </div>`);
  }
  const missing = ['cli', 'api', 'mcp', 'desktop'].filter((k) => !s[k]).map((k) => SURFACE_NAMES[k]);
  if (missing.length)
    out.push(`<p class="muted" style="font-size:13px;margin:10px 0 0">No ${missing.join(', ')} found for this app. Publisher? Serve <code class="inline">/install.sh</code>, <code class="inline">/mcp</code> or <code class="inline">/openapi.json</code>, or list your downloads under a <code class="inline">## Desktop app</code> heading in <code class="inline">/llms.txt</code>, and press Refresh, or set them yourself (<a href="/developers#surfaces">how</a>).</p>`);
  return out.join('\n');
}

/* -------------------------------------------------------- collections -- */

export function collectionCard(c) {
  return `<a class="col-card" href="/collections/${e(c.slug)}">
    <div class="col-icons">${c.apps.slice(0, 5).map((a) => icon(a, 'icon', 36)).join('')}</div>
    <div class="eyebrow">${e(c.counts.apps)} app${c.counts.apps === 1 ? '' : 's'}${['cli', 'mcp', 'api', 'desktop'].map((k) => (c.counts[k] ? ` · ${c.counts[k]} ${SURFACE_NAMES[k]}` : '')).join('')}</div>
    <h3>${e(c.title)}</h3>
    <p class="muted">${e(c.subtitle)}</p>
    <span class="col-go">Explore collection →</span>
  </a>`;
}

export function collectionsPage({ sections, totals, stats }) {
  const body = `<div class="wrap">
  <section class="block" style="padding-top:40px">
    <div class="eyebrow">Collections</div>
    <h1 style="font-size:clamp(34px,5vw,56px);margin:8px 0 10px">Agentic workflows, <em>ready in one command</em>.</h1>
    <p class="lede" style="max-width:720px">Apps grouped by what your agents do. Open one, untick what you do not want, and copy a single line: every CLI installs with its publisher's own <code>curl | sh</code>, every MCP server lands in one config, and every PWA installs as an app.</p>
    <div class="stats" style="max-width:600px"><div><b>${e(totals.collections)}</b><span>collections</span></div><div><b>${e(totals.apps)}</b><span>apps</span></div><div><b>${e(totals.cli)}</b><span>CLIs</span></div><div><b>${e(totals.mcp)}</b><span>MCP servers</span></div><div><b>1</b><span>command</span></div></div>
  </section>
  ${sections
    .filter((s) => s.collections.length)
    .map((s) => `<section class="block"><div class="block-head"><h2>${e(s.title)}</h2></div><div class="col-grid">${s.collections.map(collectionCard).join('')}</div></section>`)
    .join('')}
</div>`;
  return layout({
    title: 'Collections: agentic workflows in one command',
    description: 'Apps for agentic workflows, grouped and installable in one command: CLIs, MCP servers, APIs and PWAs.',
    path: '/collections',
    body,
    stats,
  });
}

export function collectionPage({ col, summary, apps, stats }) {
  const mcpApps = apps.filter((a) => a.surfaces?.mcp);
  const apiApps = apps.filter((a) => a.surfaces?.api);
  const mcpText = claudeMcpLines(mcpApps).join('\n');
  const iosPath = `/bundle.mobileconfig?apps=${apps.map((a) => a.slug).join(',')}`;
  const body = `<div class="wrap" data-collection="${e(col.slug)}" data-site="${e(config.siteUrl)}">
  <section class="block" style="padding-top:40px">
    <div class="eyebrow"><a href="/collections" style="text-decoration:none">Collections</a> · ${e(summary.counts.apps)} apps</div>
    <h1 style="font-size:clamp(34px,5vw,56px);margin:8px 0 10px">${e(col.title)}</h1>
    <p class="lede">${e(col.subtitle)}</p>
    <div class="stats" style="max-width:560px"><div><b>${e(summary.counts.apps)}</b><span>apps</span></div><div><b>${e(summary.counts.cli)}</b><span>CLIs</span></div><div><b>${e(summary.counts.mcp)}</b><span>MCP servers</span></div><div><b>${e(summary.counts.api)}</b><span>APIs</span></div></div>
  </section>

  <section class="block" style="padding-top:0">
    <h2 style="margin-bottom:12px">Install the collection</h2>
    <div class="surfaces panel">
      <div><span class="tag surf s-cli">CLI</span> <b>Every CLI, one command</b> · runs each app's own installer in turn, and carries on past one that fails
        <div class="install-line"><code data-col-out="cli">${e(summary.install.cli)}</code><button class="btn sm" type="button" data-col-copy="cli" data-copy-text="${e(summary.install.cli)}" aria-label="Copy the collection install command">Copy</button></div>
        <div class="muted" style="font-size:13px;margin-top:4px">Read it first: <a data-col-href="install.sh" href="/collections/${e(col.slug)}/install.sh">install.sh</a></div></div>
      ${
        mcpApps.length
          ? `<div><span class="tag surf s-mcp">MCP</span> <b>Every MCP server</b> · paste into a terminal for Claude Code, or drop <a data-col-href="mcp.json" href="/collections/${e(col.slug)}/mcp.json">mcp.json</a> into Claude Desktop, Cursor or a project's <code class="inline">.mcp.json</code>
        <pre class="code" data-col-out="mcp">${e(mcpText)}</pre><button class="btn sm" type="button" data-col-copy="mcp" data-copy-text="${e(mcpText)}" aria-label="Copy the claude mcp add commands">Copy</button></div>`
          : ''
      }
      <div><span class="tag surf s-pwa">PWA</span> <b>Every app on iPhone and iPad</b> · <a data-col-href="ios" href="${e(iosPath)}">one profile</a> adds them all to the home screen; elsewhere, Install on each app's page</div>
      ${apiApps.length ? `<div><span class="tag surf s-api">API</span> <b>APIs</b> · ${apiApps.map((a) => `<a href="/apps/${e(a.slug)}#use">${e(a.name)}</a>`).join(', ')}: base URLs and docs on each page</div>` : ''}
    </div>
  </section>

  <section class="block" style="padding-top:0">
    <div class="block-head"><h2>In this collection</h2><span class="muted" style="font-size:14px">Untick an app to leave it out of the commands</span></div>
    <div class="col-list">${apps
      .map(
        (a) => `<label class="col-row"><input type="checkbox" checked data-col-app="${e(a.slug)}" data-mcp="${e(claudeMcpLines([a])[0] ?? '')}">
        ${icon(a, 'icon', 44)}
        <span class="col-row-body"><a href="/apps/${e(a.slug)}"><b>${e(a.name)}</b></a> <span class="muted">${e(a.summary ?? '')}</span><span class="flags">${surfaceFlags(a, { all: true })}</span></span></label>`,
      )
      .join('')}</div>
  </section>
</div>`;
  return layout({
    title: `${col.title}: a pwamart collection`,
    description: `${col.subtitle}. ${summary.counts.apps} apps, installable in one command.`,
    path: `/collections/${col.slug}`,
    body,
    stats,
  });
}

/* ---------------------------------------------------------- publisher -- */

export function publisherPage({ publisher, list, stats, adult = false }) {
  const body = `<div class="wrap">
  <section class="block" style="padding-top:44px">
    <div style="display:flex;gap:18px;align-items:center">
      ${safeUrl(publisher.avatar_url) ? `<img class="icon" src="${e(safeUrl(publisher.avatar_url))}" width="88" height="88" alt="${e(publisher.name)} logo" referrerpolicy="no-referrer" style="border-radius:20px;object-fit:cover;flex:none">` : ''}
      <div><div class="eyebrow">Publisher</div>
      <h1 style="font-size:clamp(34px,5vw,56px);margin:8px 0 10px">${e(publisher.name)} ${publisher.verified ? CHECK.replace('class="verified"', 'class="verified" style="width:28px;height:28px"') : ''}</h1></div>
    </div>
    ${publisher.verified ? `<p class="muted" style="margin:0 0 10px">Verified publisher${publisher.verified_domain ? `: proved it runs <b>${e(publisher.verified_domain)}</b>` : publisher.verified_by === 'staff' ? ': checked by pwamart staff' : ''}.</p>` : ''}
    ${publisher.claimable ? claimNote(publisher) : publisher.bio ? `<p class="lede">${e(publisher.bio)}</p>` : ''}
    <div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:14px">${followButton('publisher', publisher.slug, publisher.name)}<a class="btn sm" href="/publishers/${e(publisher.slug)}/feed.xml">RSS</a><button class="btn sm" type="button" data-share-posts="${e(JSON.stringify(publisherPosts({ name: publisher.name, bio: publisher.bio, apps: list.total, url: `${config.siteUrl}/publishers/${publisher.slug}` })))}" title="Copies a ready-made post with the link">Share</button></div>
    ${safeUrl(publisher.website) ? `<p><a href="${e(safeUrl(publisher.website))}" rel="noopener" target="_blank">${e(publisher.website)}</a></p>` : ''}
    ${publisher.claimable ? '' : `<p class="muted" style="font-size:13px">Yours? <a href="/console/publishers/${e(publisher.slug)}">Edit the logo and profile, or verify, in the console →</a></p>`}
  </section>
  <section class="block" style="padding-top:0"><div class="block-head"><h2>${e(list.total)} app${list.total === 1 ? '' : 's'}</h2></div>${grid(list.apps, 'No published apps yet.')}</section>
</div>`;
  return layout({ title: publisher.name, path: `/publishers/${publisher.slug}`, body, stats, noindex: adult ? 'adult' : false });
}

/* ------------------------------------------------------------- pricing -- */

export function pricingPage({ stats, net = null }) {
  const p = PLANS;
  const body = `<div class="wrap">
  <section class="block" style="padding-top:48px;text-align:center">
    <div class="eyebrow">Pricing for publishers</div>
    <h1 style="margin:10px auto 14px;max-width:820px">Installing is always free. Listing starts free too.</h1>
    <p class="lede" style="margin:0 auto">Pay by the year through CoinPay, in any major coin or PayPal. No cut of your sales, ever: your app takes its own payments.</p>
    <p class="muted" style="margin:.5rem auto 0;text-align:center">Deposit $99 in your CoinPay wallet and get a free month: <a href="https://coinpayportal.com/pass">CoinPay Pass</a> (Unlimited until it ends; sign in with CoinPay).</p>
  </section>
  <div class="plans">
    <div class="plan">
      <div class="eyebrow">${p.free.name}</div>
      <div class="price">$0</div>
      <ul><li>1 publisher</li><li>Up to 10 apps</li><li>Details page with the Install button</li><li>CLI, TUI, MCP and API listing</li><li>Domain-verified badge</li></ul>
      <a class="btn" href="/console/submit">Start free</a>
    </div>
    <div class="plan hot">
      <div class="eyebrow">${p.pro.name}</div>
      <div class="price">$10<small> / year</small></div>
      <ul><li>Up to 10 publishers</li><li>Up to 100 apps</li><li>Everything in Free</li><li>Run several brands from one account</li></ul>
      <a class="btn primary" href="/console/billing?plan=pro">Get Pro</a>
    </div>
    <div class="plan">
      <div class="eyebrow">${p.unlimited.name}</div>
      <div class="price">$199<small> / year</small></div>
      <ul><li>Unlimited publishers and apps</li><li>Shared orgs with invited members</li><li>Teams and projects</li><li>Everything in Pro</li></ul>
      <a class="btn dark" href="/console/billing?plan=unlimited">Get Unlimited</a>
    </div>
  </div>
  <section class="block"><div class="bigrow">
    <div class="tile"><div class="k">Limits</div><h3>Counted per account</h3><p>Publishers and apps across every org you created. A lapsed plan never takes a live listing down; it only stops new ones.</p></div>
    <div class="tile"><div class="k">Payments</div><h3>CoinPay</h3><p>USDC, BTC, ETH, SOL, PayPal and more. One payment adds a year.</p></div>
    <div class="tile"><div class="k">Get featured</div><h3>$19, one time</h3><p>A week on the home page's Featured row and at the top of the store, a slot in the next newsletter, and a free ad across our network. <a href="/advertise">See the reach →</a></p></div>
    <div class="tile"><div class="k">Your app</div><h3>Keep 100%</h3><p>pwamart only lists and installs. Subscriptions inside your app are between you and your users.</p></div>
  </div></section>
  ${reachTiles(net)}
</div>`;
  return layout({ title: 'Pricing', path: '/pricing', body, stats });
}

/* ---------------------------------------------------------- developers -- */

export function developersPage({ stats }) {
  const site = config.siteUrl;
  const body = `<div class="wrap" style="max-width:900px">
  <section class="block" style="padding-top:48px">
    <div class="eyebrow">Developers</div>
    <h1 style="margin:10px 0 14px">List a PWA in about two minutes.</h1>
    <p class="lede">Paste your app's URL. pwamart reads your manifest, grades installability, and builds the listing. Prove you own the domain and publish.</p>
  </section>
  <section class="block" id="submit"><h2>1 · Submit</h2>
    <p>In the <a href="/console/submit">console</a>, or from a terminal (many at once: <a href="/submit/bulk">bulk submit</a>):</p>
    <div class="term"><div><span class="p">$</span> curl -fsSL ${e(site)}/install.sh | sh</div><div><span class="p">$</span> pwamart login</div><div><span class="p">$</span> pwamart submit https://your.app --publisher you</div></div>
    <p>Required to publish: HTTPS, a linked manifest with <code>name</code>, 192 and 512px icons, <code>display: standalone</code> and a same-origin <code>start_url</code>. A service worker, a maskable icon, screenshots and an <code>id</code> are recommended and shown on your page.</p>
  </section>
  <section class="block" id="verify"><h2>2 · Verify the domain</h2>
    <p>Use the site-specific PwaMart footer badge, or any one of these token methods from your app's page in the console:</p>
    <ul>
      <li><code>"pwamart": { "verification": "TOKEN" }</code> in your web app manifest</li>
      <li><code>https://your.app/.well-known/pwamart.txt</code> containing the token</li>
      <li><code>&lt;meta name="pwamart-verification" content="TOKEN"&gt;</code> in the page head</li>
      <li>DNS TXT <code>_pwamart.your.app</code> = <code>pwamart-verification=TOKEN</code> (not on shared hosts like <code>*.vercel.app</code> or <code>*.github.io</code>, whose DNS belongs to the platform)</li>
    </ul>
    <p>Then <code>pwamart verify your-app</code> and <code>pwamart publish your-app</code>.</p>
  </section>
  <section class="block" id="badge"><h2>3 · Link to your listing</h2>
    <p>The same size as the App Store and Google Play buttons (135 × 40), in dark and light, as SVG or PNG at 1x/2x/3x. Every app page has a builder with the snippets filled in and a ready post for X, Bluesky, LinkedIn and the rest.</p>
    <p style="display:flex;gap:12px;flex-wrap:wrap"><img src="/badges/get-it-on-pwamart.svg" alt="Get it on pwamart" width="135" height="40"><img src="/badges/get-it-on-pwamart-light.svg" alt="Get it on pwamart" width="135" height="40"></p>
    <div class="term"><div>[![Get it on pwamart](${e(site)}/badges/get-it-on-pwamart.svg)](${e(site)}/apps/YOUR-SLUG)</div></div>
    <div class="term" style="margin-top:10px"><div>&lt;a href="${e(site)}/apps/YOUR-SLUG"&gt;&lt;img src="${e(site)}/badges/get-it-on-pwamart.svg" alt="Get it on pwamart" width="135" height="40"&gt;&lt;/a&gt;</div></div>
    <h3 style="margin-top:22px">The live badge (rating + installs) and the ✓</h3>
    <p><code>${e(site)}/apps/YOUR-SLUG/badge.svg</code> (add <code>?theme=light</code>) shows your rating and installs. <code>${e(site)}/apps/YOUR-SLUG/icon-badge.svg</code> is pwamart’s square brand icon linked to the listing. Or key the wide badge by your homepage, one line for any site: <code>${e(site)}/for.svg?site=https://your.app/</code> linking <code>${e(site)}/for?site=https://your.app/</code>; a site with no listing yet shows "List your PWA free". When your homepage links to your listing (or <code>/for</code>), the listing gets the ✓ and a followed link to your site. We re-check daily.</p>
    <div class="term"><div>&lt;a href="${e(site)}/for?site=https://your.app/"&gt;&lt;img src="${e(site)}/for.svg?site=https://your.app/" alt="Get it on pwamart" width="200" height="44" loading="lazy"&gt;&lt;/a&gt;</div></div>
    <p class="muted" style="margin-top:8px">API: <code>GET /api/v1/apps/YOUR-SLUG/badge</code>, <code>GET /api/v1/badge?site=</code>, <code>POST /api/v1/apps/YOUR-SLUG/badge/check</code>. CLI: <code>pwamart badge YOUR-SLUG [--check]</code>. MCP: <code>get_badge</code>, <code>check_badge</code>.</p>
  </section>
  <section class="block" id="surfaces"><h2>4 · Your CLI, API, MCP server and desktop app</h2>
    <p>Every listing is a PWA. If your app is also a <span class="tag surf s-cli">CLI</span>, an <span class="tag surf s-api">API</span>, an <span class="tag surf s-mcp">MCP</span> server or a <span class="tag surf s-desktop">Desktop</span> app, the listing says so, shows how to install and use each one, and puts it in the <a href="/collections">collections</a> that install in one command. We look for them on your app's own origin each week, and when you press Refresh:</p>
    <ul>
      <li><b>CLI</b>: a shell script at <code>/install.sh</code> (it must start with <code>#!</code>), shown as <code>curl -fsSL https://your.app/install.sh | sh</code>. If your tool is in the <a href="https://w3bs.org/packages" rel="noopener">w3bs package catalog</a>, its entry is used and the page adds <code>w3bs install your.app/tool</code>.</li>
      <li><b>MCP</b>: a streamable-HTTP server that answers <code>initialize</code> at <code>/mcp</code>, <code>/api/mcp</code>, or an MCP URL on your host named in <code>/llms.txt</code>; an <code>npx -y …mcp</code> line in llms.txt becomes the stdio command.</li>
      <li><b>API</b>: <code>/openapi.json</code> (or an OpenAPI link in llms.txt), a JSON <code>/api/v1/health</code>, or <code>/api/</code> paths in llms.txt.</li>
      <li><b>Desktop</b>: a heading with "Desktop" in it in <code>/llms.txt</code>, then one list line per download, <code>- macOS (Apple silicon): https://your.app/download/mac-arm64</code>. Links must be on your host or your GitHub releases; a <code>/download</code> link in the section becomes the "Download the desktop app" button. With no such section, installer links in llms.txt (<code>.dmg</code>, <code>.exe</code>, <code>.msi</code>, <code>.AppImage</code>, <code>.deb</code>, <code>.rpm</code>) are used.</li>
    </ul>
    <p>Somewhere else, or wrong? Set it yourself; what you set wins, and <code>false</code> hides one we found:</p>
    <div class="term"><div>pwamart surfaces your-app --cli https://your.app/install.sh --mcp https://your.app/mcp --api https://your.app/api/v1</div>
      <div>curl -X PATCH ${e(site)}/api/v1/apps/your-app -H "authorization: Bearer pm_live_…" -H "content-type: application/json" \\</div>
      <div>  -d '{"surfaces":{"cli":{"script":"https://your.app/install.sh","w3bs":"your.app/tool"},"mcp":{"url":"https://your.app/mcp"},"api":false,"desktop":{"page":"https://your.app/download","downloads":[{"label":"macOS","url":"https://your.app/app.dmg"}]}}}'</div></div>
  </section>
  <section class="block" id="cli"><h2>CLI &amp; TUI</h2>
    <p>One line installs it with bun or npm, whichever you have; nothing asks for root:</p>
    ${installBar()}
    <div class="term" style="margin-top:14px">
      <div><span class="p">$</span> curl -fsSL ${e(site)}/install.sh | sh</div>
      <div><span class="p">$</span> pwamart login              <span class="p"># OAuth 2.1 in your browser; --manual over SSH</span></div>
      <div><span class="p">$</span> pwamart search "markdown editor"</div>
      <div><span class="p">$</span> pwamart info &lt;slug&gt;</div>
      <div><span class="p">$</span> pwamart install &lt;slug&gt;   <span class="p"># opens as an app window, writes a launcher entry</span></div>
      <div><span class="p">$</span> pwamart tui                <span class="p"># the store on hqtui</span></div>
    </div>
    <p>Installs use TronBrowser (<code>tron --app=…</code>) when it is present, otherwise Chrome, Chromium, Edge or Brave in app mode.</p>
    <p><code>pwamart login</code> opens your browser, you click Allow, and the CLI, the TUI and the MCP server all share that sign-in (refreshed on their own; <code>pwamart logout</code> revokes it). Scripts and CI can still use an API key: <code>PWAMART_API_KEY=pm_live_…</code>.</p>
    <div class="term">
      <div><span class="p">$</span> pwamart whoami             <span class="p"># who the CLI, TUI and MCP are signed in as</span></div>
      <div><span class="p">$</span> pwamart logout             <span class="p"># revokes the sign-in</span></div>
      <div><span class="p">$</span> pwamart upgrade            <span class="p"># or: curl -fsSL ${e(site)}/upgrade.sh | sh</span></div>
      <div><span class="p">$</span> pwamart uninstall          <span class="p"># or: curl -fsSL ${e(site)}/uninstall.sh | sh   (--purge also drops sign-in + launchers)</span></div>
    </div>
  </section>
  <section class="block" id="mcp"><h2>MCP</h2>
    <div class="term"><div><span class="p">$</span> claude mcp add pwamart -- npx -y @profullstack/pwamart-mcp</div></div>
    <p>Or the hosted endpoint, no install: <code>${e(site)}/mcp</code> (streamable HTTP). Tools: <code>search_apps</code>, <code>get_app</code>, <code>list_categories</code>, <code>install_app</code>, plus <code>submit_app</code>, <code>verify_app</code> and <code>publish_app</code> with <code>PWAMART_API_KEY</code>.</p>
  </section>
  <section class="block" id="api"><h2>API</h2>
    <p>Base <code>${e(site)}/api/v1</code>. Reads are public; writes take <code>Authorization: Bearer pm_live_…</code> from the console's API keys page. The full list is in <a href="/llms.txt">llms.txt</a>.</p>
    <div class="term">
      <div><span class="p">GET</span>  /apps?q=&amp;category=&amp;sort=top|new|rating</div>
      <div><span class="p">GET</span>  /apps/:slug</div>
      <div><span class="p">POST</span> /apps                  <span class="p">{publisher, url}</span></div>
      <div><span class="p">POST</span> /apps/:slug/verify · /publish</div>
      <div><span class="p">POST</span> /apps/:slug/vote · /comments · /reviews · /share</div>
      <div><span class="p">GET</span>  /karma · /leaderboard?period=week</div>
    </div>
  </section>
  <section class="block" id="karma"><h2>Karma</h2>
    <p>Members earn karma for upvoting, reviewing, commenting on and sharing apps, and for publishing and verifying their own; every 500 is a free Featured week. The points and rules are on the <a href="/leaderboard#earn">leaderboard</a>.</p>
    <div class="term">
      <div><span class="p">$</span> pwamart karma               <span class="p"># total, rank, credits, history</span></div>
      <div><span class="p">$</span> pwamart leaderboard --period week</div>
      <div><span class="p">$</span> pwamart vote &lt;slug&gt; · pwamart review &lt;slug&gt; --rating 5 --text "…" · pwamart comment &lt;slug&gt; "…"</div>
      <div><span class="p">$</span> pwamart feature &lt;slug&gt; --credit   <span class="p"># spend a free Featured week</span></div>
    </div>
    <p>MCP tools: <code>my_karma</code>, <code>leaderboard</code>, <code>upvote_app</code>, <code>review_app</code>, <code>comment</code>, <code>list_comments</code>, and <code>feature_app</code> with <code>credit: true</code>.</p>
  </section>
  <section class="block" id="desktop"><h2>pwamart Desktop</h2>
    <p>An Electron app that browses the store and installs any listing as its own window with a launcher icon, on any OS, whatever your default browser is. It carries the CLI too. Downloads are on <a href="https://github.com/profullstack/pwamart.com/releases">GitHub releases</a>.</p>
  </section>
</div>`;
  return layout({ title: 'Developers', path: '/developers', body, stats });
}

/* ---------------------------------------------------------------- submit -- */

/** /submit: one app, five steps (Website, Screenshot, Review, Badge, Live), in our layout. */
export function guidedSubmitPage({ stats, widget, theme = '', user = null }) {
  const site = config.siteUrl;
  const body = `<div class="wrap" style="max-width:820px">
  <section class="block" style="padding-top:48px;text-align:center">
    <div class="eyebrow">Submit your app</div>
    <h1 style="margin:10px 0 14px">List your web app in five steps.</h1>
    <p class="lede" style="margin-inline:auto">Website, Screenshot, Review, Badge, Live. Free, no review queue, and no account needed to start.</p>
  </section>
  <section class="block" style="padding-top:0">
    <style>${theme}</style>
    ${widget}
    <noscript><p class="muted">This page needs JavaScript. Without it, post your URL to <code>${e(site)}/api/submit/bulk</code> or use <a href="/console/submit">the console</a>.</p></noscript>
  </section>
  <section class="block"><h2>What happens</h2>
    <ol class="prose" style="padding-left:20px;display:grid;gap:6px">
      <li><b>Website.</b> Paste the URL of your app. It must be reachable over HTTPS and link a web app manifest that passes the install checks.</li>
      <li><b>Screenshot.</b> We check and scan the site, take a screenshot of the home page and write a description and category.</li>
      <li><b>Review.</b> Read the listing and change the name, description, category or tags. If you leave, it publishes as written after 30 minutes.</li>
      <li><b>Badge.</b> Add the pwamart badge to your home page for the ✓ and a followed link to your site. You can skip this.</li>
      <li><b>Live.</b> Your listing is public, with links to share it.</li>
    </ol>
    <p>The listing goes up under an unclaimed publisher for your domain. ${user ? 'Claim it' : '<a href="/signin?next=/console">Sign in</a> and claim it'} from the listing page by proving the domain (DNS TXT, manifest, a well-known file or a meta tag) to edit it later, reply to reviews and see installs.</p>
    <p class="muted" style="font-size:14.5px">Want drafts and your own publisher from the start? Use <a href="/console/submit">the console</a>. Many apps at once: <a href="/submit/bulk">bulk submit</a>.</p>
  </section>
  <section class="block"><h2>From a terminal or an agent</h2>
    <div class="term"><div><span class="p">$</span> curl -X POST ${e(site)}/api/submit/bulk -H 'content-type: application/json' -d '{"url":"https://your.app","review":true}'</div><div><span class="p">$</span> curl -X POST ${e(site)}/api/submit/bulk/&lt;batchId&gt;/review -H 'content-type: application/json' -d '{}'</div></div>
    <p>MCP: <code>bulk_submit</code> with <code>review: true</code>, then <code>bulk_status</code>, <code>bulk_review</code> and <code>bulk_badge</code> on <code>${e(site)}/mcp</code>.</p>
  </section>
</div>`;
  return layout({
    title: 'Submit your web app',
    description: 'List an installable web app on pwamart in five steps: Website, Screenshot, Review, Badge, Live. Free, with no review queue.',
    path: '/submit',
    body,
    stats,
  });
}

/* ----------------------------------------------------------- bulk submit -- */

/** /submit/bulk: the paste box (@profullstack/bulk-submit's widget) inside our layout. */
export function bulkSubmitPage({ stats, widget, theme = '', caps, user = null }) {
  const n = (v) => Number(v).toLocaleString('en-US');
  const allowance = user
    ? user.is_admin
      ? 'You are signed in as staff: no daily limit.'
      : `You are signed in: up to ${n(caps.member)} domains a day.`
    : `Without an account: ${n(caps.anonymous)} domains a day per address. <a href="/signin?next=/submit/bulk">Sign in</a> (or send a <code>pm_live_</code> API key) for ${n(caps.member)}.`;
  const site = config.siteUrl;
  const body = `<div class="wrap" style="max-width:900px">
  <section class="block" style="padding-top:48px">
    <div class="eyebrow">Bulk submit</div>
    <h1 style="margin:10px 0 14px">Paste a list. Every web app lists itself.</h1>
    <p class="lede">pwamart lists installable web apps. Each domain you paste is checked for a web app manifest that passes the install checks, scanned, described, screenshotted and published under an unclaimed publisher, with no review queue. The owner claims it later by proving the domain. One app at a time, with drafts and your own publisher: <a href="/console/submit">the console</a>.</p>
    <p class="muted" style="font-size:14.5px">${allowance}</p>
  </section>
  <section class="block" style="padding-top:0">
    <style>${theme}</style>
    ${widget}
  </section>
  <section class="block"><h2>From a terminal or an agent</h2>
    <div class="term"><div><span class="p">$</span> pwamart bulk domains.txt</div><div><span class="p">$</span> curl -X POST ${e(site)}/api/submit/bulk -H 'content-type: text/plain' --data-binary @domains.txt</div></div>
    <p>MCP: <code>bulk_submit</code> and <code>bulk_status</code> on <code>${e(site)}/mcp</code> or <code>npx -y @profullstack/pwamart-mcp</code>. Status: <code>GET /api/submit/bulk/&lt;batchId&gt;</code>, <code>?stream=1</code> for live progress.</p>
  </section>
</div>`;
  return layout({
    title: 'Bulk submit web apps',
    description: 'Paste a list of domains: every installable web app is validated, scanned, described, screenshotted and listed on pwamart with no review queue.',
    path: '/submit/bulk',
    body,
    stats,
  });
}

export function notFoundPage({ stats }) {
  return layout({
    title: 'Not found',
    body: `<div class="wrap"><section class="block" style="padding:80px 0;text-align:center"><div class="eyebrow">404</div><h1 style="margin:10px 0 16px">That page is not in the store.</h1><a class="btn primary" href="/apps">Browse apps</a></section></div>`,
    stats,
    noindex: true,
  });
}

/* ---------------------------------------------------------------- invite -- */

/** /i/<code>: someone invited you. The code waits in a cookie (and then on the emailed link) until sign-up. */
export function invitePage({ code, state, signedIn = false, days = 30 }) {
  const gone = {
    used: 'That invite has already been used.',
    expired: 'That invite has expired.',
    revoked: 'That invite was withdrawn.',
    invalid: 'That invite code does not exist.',
  }[state];
  const bonus = days > 0 ? ` You both get ${e(days)} days of <b>Pro</b> (10 publishers, 100 apps) once your account is confirmed.` : '';
  const inner =
    state !== 'ok'
      ? `<div class="eyebrow">Invite</div><h1 style="margin:10px 0 16px">${e(gone)}</h1>
         <p class="lede">Ask whoever sent it for a fresh one, or join without one: listing an app is free.</p>
         <p style="margin-top:22px;display:flex;gap:10px;flex-wrap:wrap;justify-content:center"><a class="btn primary" href="/signup">Create an account</a><a class="btn" href="/apps">Browse apps</a></p>`
      : signedIn
        ? `<div class="eyebrow">Invite</div><h1 style="margin:10px 0 16px">You already have a pwamart account.</h1>
           <p class="lede">Invites are for new accounts, so this one stays unused for someone else. You can send your own from the console.</p>
           <p style="margin-top:22px;display:flex;gap:10px;flex-wrap:wrap;justify-content:center"><a class="btn primary" href="/invites">Your invites</a><a class="btn" href="/console">Console</a></p>`
        : `<div class="eyebrow">You're invited</div><h1 style="margin:10px 0 16px">Someone wants you on pwamart.</h1>
           <p class="lede">pwamart is the app store for web apps: list your PWAs, and install anyone's on any phone, tablet or computer.${bonus}</p>
           <p style="margin-top:22px;display:flex;gap:10px;flex-wrap:wrap;justify-content:center"><a class="btn primary" href="/signup">Accept the invite</a><a class="btn" href="/apps">Look around first</a></p>
           <p class="muted" style="font-size:13px;margin-top:18px">Invite <code>${e(code)}</code> is saved in this browser and on the sign-in email, so you can finish on another device.</p>`;
  return layout({
    title: state === 'ok' ? 'You are invited' : 'Invite',
    path: '/i/',
    body: `<div class="wrap" style="max-width:760px"><section class="block" style="padding:64px 0;text-align:center">${inner}</section></div>`,
    noindex: true,
  });
}

/* -------------------------------------------------- featured + newsletter -- */

const subscribeForm = (source) => `<form method="post" action="/newsletter" toolname="subscribe_newsletter" tooldescription="Fill in an email to subscribe to the pwamart newsletter; the person presses Subscribe" style="max-width:520px;margin:18px 0 0;display:flex;gap:8px;flex-wrap:wrap">
    <input type="hidden" name="source" value="${e(source)}">
    <input name="email" type="email" required placeholder="you@example.com" aria-label="Email address" autocomplete="email" style="flex:1;min-width:220px;padding:12px 14px;border-radius:12px;border:1px solid rgba(127,127,127,.35);font:inherit;background:transparent;color:inherit">
    <button class="btn primary" type="submit">Subscribe</button>
  </form>`;

export function featuredPage({ stats, net = null, featured = [], subscribers = 0, priceCents = 1900, days = 7 }) {
  const price = `$${priceCents / 100}`;
  const body = `<div class="wrap" style="max-width:900px">
  <section class="block" style="padding-top:48px">
    <div class="eyebrow">For publishers</div>
    <h1 style="margin:10px 0 14px">Get featured on pwamart and in our newsletter for ${price}.</h1>
    <p class="lede">One payment through CoinPay, in any major coin or PayPal. Your app gets the home page's Featured row and the top of the store for ${days} days, a spot at the top of the next pwamart newsletter, and a free ad across our CrawlProof ad network for the same ${days} days.</p>
    <p style="margin-top:22px;display:flex;gap:10px;flex-wrap:wrap"><a class="btn primary" href="/console/feature">Feature an app for ${price}</a><a class="btn" href="/console/submit">List an app first</a></p>
  </section>
  <section class="block"><div class="bigrow">
    <div class="tile"><div class="k">Home page</div><h3>${days} days</h3><p>The Featured row on pwamart.com, and first place in the default sort. Buy again while it runs and the time adds on.</p></div>
    <div class="tile"><div class="k">Newsletter</div><h3>The next issue</h3><p>Featured apps lead the issue, ahead of the week's new listings${subscribers ? `, to ${e(subscribers)} confirmed readers` : ''}.</p></div>
    <div class="tile"><div class="k">Ad network</div><h3>A free campaign</h3><p>A CrawlProof ad for your app across our sites for the same ${days} days${net?.sites ? ` (${e(net.sites)} sites, ${e(compact(net.impressions))} ad impressions a month)` : ''}. We write the creatives.</p></div>
    <div class="tile"><div class="k">Payment</div><h3>${price}, once</h3><p>Any major coin (USDC, BTC, ETH, SOL and more) or PayPal, through CoinPay. It goes live the moment the payment settles.</p></div>
  </div></section>
  ${reachTiles(net)}
  <section class="block">
    <h2>How it works</h2>
    <ol class="muted" style="line-height:1.8">
      <li>List your web app (free) and publish it.</li>
      <li>In the console, open the app and choose <b>Get featured · ${price}</b>, or run <code>pwamart feature &lt;slug&gt;</code>.</li>
      <li>Pay with CoinPay. The app is featured as soon as the payment settles, and its ad starts within minutes.</li>
    </ol>
  </section>
  ${
    featured.length
      ? `<section class="block"><div class="block-head"><h2>Featured right now</h2></div><p>${featured.map((a) => `<a href="/apps/${e(a.slug)}">${e(a.name)}</a>`).join(' · ')}</p></section>`
      : ''
  }
  <section class="block"><h2>Read it yourself</h2><p class="muted">New and featured web apps, about once a week.</p>${subscribeForm('featured')}</section>
</div>`;
  return layout({
    title: `Get featured for ${price}`,
    description: `Feature your web app on pwamart's home page for ${days} days, in the next pwamart newsletter and across our ad network for ${price}, paid in any major coin or PayPal.`,
    path: '/featured',
    body,
    stats,
  });
}

export function newsletterPage({ stats, notice = null, tone = '' }) {
  const body = `<div class="wrap" style="max-width:760px">
  <section class="block" style="padding-top:48px">
    <div class="eyebrow">Newsletter</div>
    <h1 style="margin:10px 0 14px">New and featured web apps, about once a week.</h1>
    <p class="lede">Apps you install from the browser, including new games. One email a week at most, and one tap to leave.</p>
    ${notice ? `<p role="status" style="font-weight:600;margin-top:18px;${tone === 'bad' ? 'color:#c0392b' : ''}">${e(notice)}</p>` : ''}
    ${subscribeForm('newsletter')}
  </section>
  <section class="block"><p class="muted">Publishers: <a href="/featured">get your app into the next issue and onto the home page for $19 →</a></p></section>
</div>`;
  return layout({ title: 'Newsletter', description: 'The pwamart newsletter: new apps and browser games, about once a week.', path: '/newsletter', body, stats });
}

/* ------------------------------------------------------------- network -- */

/** 8525 -> "8.5K", 702075 -> "702K", 1234567 -> "1.2M": never rounds a small number up a whole thousand. */
export const compact = (n) =>
  new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: n < 10_000 || n >= 1e6 ? 1 : 0 }).format(n);
const pct = (x) => `${(x * 100).toFixed(1)}%`;
const BIG = 'font:400 40px/1.1 var(--serif)';

/**
 * The network in four tiles, for the pages that sell featuring. Nothing renders
 * until the first CrawlProof refresh lands, rather than a row of zeros.
 */
export function reachTiles(net, { link = true } = {}) {
  if (!net || !net.impressions) return '';
  const tiles = [
    net.visitors ? ['People', compact(net.visitors), `human visitors in ${net.days} days across ${net.measuredSites} of our sites`] : null,
    ['Ad impressions', compact(net.impressions), `served on the CrawlProof network in ${net.days} days`],
    ['Ad clicks', compact(net.clicks), `${pct(net.ctr)} click-through, refused and bot clicks left out`],
    ['Ad slots', String(net.slots), `live on ${net.sites} sites, from blogs to terminal banners`],
  ].filter(Boolean);
  return `<section class="block"><div class="block-head"><h2>The network behind it</h2>${link ? '<a href="/advertise">All the numbers →</a>' : ''}</div><div class="bigrow">
    ${tiles.map(([k, v, p]) => `<div class="tile"><div class="k">${e(k)}</div><h3 style="${BIG}">${e(v)}</h3><p>${e(p)}.</p></div>`).join('')}
  </div></section>`;
}

export function advertisePage({ stats, net = null, subscribers = 0, priceCents = 1900, days = 7 }) {
  const price = `$${priceCents / 100}`;
  const p = PLANS;
  const top = (net?.properties ?? []).slice(0, 15);
  const cell = 'padding:8px 6px';
  const body = `<div class="wrap" style="max-width:980px">
  <section class="block" style="padding-top:48px">
    <div class="eyebrow">Advertise · Get featured</div>
    <h1 style="margin:10px 0 14px">Put your app in front of ${net?.visitors ? `${e(compact(net.visitors))} people a month` : 'the whole Profullstack network'}.</h1>
    <p class="lede">pwamart is one of ${net?.sites ? e(net.sites) : 'dozens of'} sites on our own ad network. Featuring an app for ${price} puts it on pwamart's home page and at the top of the next newsletter, and runs a free ad for it across the network for the same ${days} days.</p>
    <p style="margin-top:22px;display:flex;gap:10px;flex-wrap:wrap"><a class="btn primary" href="/console/feature">Feature an app for ${price}</a><a class="btn" href="/console/submit">List an app free</a></p>
  </section>
  ${reachTiles(net, { link: false })}
  <section class="block"><div class="block-head"><h2>pwamart itself</h2></div><div class="bigrow">
    <div class="tile"><div class="k">Apps</div><h3 style="${BIG}">${e(compact(stats?.apps ?? 0))}</h3><p>installable web apps listed.</p></div>
    <div class="tile"><div class="k">Publishers</div><h3 style="${BIG}">${e(compact(stats?.publishers ?? 0))}</h3><p>brands shipping on the open web.</p></div>
    <div class="tile"><div class="k">Installs</div><h3 style="${BIG}">${e(compact(stats?.installs ?? 0))}</h3><p>from the browser, CLI, TUI, desktop app and AI agents.</p></div>
    <div class="tile"><div class="k">Surfaces</div><h3 style="${BIG}">7</h3><p>web, PWA, CLI, TUI, MCP, API and desktop. A featured app comes first on all of them.</p></div>
  </div></section>
  <section class="block"><div class="block-head"><h2>What ${price} buys</h2></div><div class="bigrow">
    <div class="tile"><div class="k">Home page</div><h3>${days} days</h3><p>The Featured row on pwamart.com and first place in the default sort, in every client.</p></div>
    <div class="tile"><div class="k">Newsletter</div><h3>The next issue</h3><p>Featured apps lead the issue${subscribers ? `, to ${e(subscribers)} confirmed readers` : ''}.</p></div>
    <div class="tile"><div class="k">Ad network</div><h3>A free campaign</h3><p>A CrawlProof ad for your app across our sites for the same ${days} days. We write the creatives; it costs nothing extra.</p></div>
    <div class="tile"><div class="k">Payment</div><h3>${price}, once</h3><p>Any major coin (USDC, BTC, ETH, SOL and more) or PayPal, through CoinPay. Live the moment it settles.</p></div>
  </div></section>
  ${
    top.length
      ? `<section class="block"><div class="block-head"><h2>Where the ads run</h2></div>
  <div style="overflow-x:auto"><table style="width:100%;border-collapse:collapse;font-size:14.5px">
    <thead><tr style="text-align:left;color:var(--muted);font:12px var(--mono);text-transform:uppercase;letter-spacing:.06em"><th style="${cell}">Site</th><th style="${cell};text-align:right">Visitors · 30d</th><th style="${cell};text-align:right">Pageviews · 30d</th></tr></thead>
    <tbody>${top
      .map(
        (s) =>
          `<tr style="border-top:1px solid var(--line)"><td style="${cell}"><a href="https://${e(s.site)}" rel="noopener">${e(s.site)}</a></td><td style="${cell};text-align:right">${e(s.visitors.toLocaleString('en-US'))}</td><td style="${cell};text-align:right">${e(s.pageviews.toLocaleString('en-US'))}</td></tr>`,
      )
      .join('')}</tbody>
  </table></div>${net.properties.length > top.length ? `<p class="muted">And ${e(net.properties.length - top.length)} more.</p>` : ''}</section>`
      : ''
  }
  <section class="block"><div class="block-head"><h2>Listing more than one app?</h2><a href="/pricing">Pricing →</a></div><div class="bigrow">
    <div class="tile"><div class="k">${p.pro.name} · $10/yr</div><h3>10 publishers, 100 apps</h3><p>Run several brands from one account. <a href="/console/billing?plan=pro">Get Pro →</a></p></div>
    <div class="tile"><div class="k">${p.unlimited.name} · $199/yr</div><h3>No limits, plus teams</h3><p>Shared orgs, invited members, teams and projects. <a href="/console/billing?plan=unlimited">Get Unlimited →</a></p></div>
  </div></section>
  <p class="muted" style="font-size:13px">${
    net
      ? `Network figures from <a href="https://crawlproof.com">CrawlProof</a>: the last ${e(net.days)} days, people only (declared bots and crawlers removed), visitors summed site by site. Refreshed every few hours; last ${e(String(net.updatedAt ?? '').slice(0, 16).replace('T', ' '))} UTC.`
      : 'Network figures from CrawlProof appear here once they have loaded.'
  }</p>
</div>`;
  return layout({
    title: 'Advertise your web app',
    description: `Feature your web app on pwamart, in the newsletter and across the Profullstack ad network for ${price}.`,
    path: '/advertise',
    body,
    stats,
  });
}

/* ---------------------------------------------------------- publishers -- */

const host = (u) => {
  try {
    return new URL(u).host.replace(/^www\./, '');
  } catch {
    return '';
  }
};

export function publisherCard(p) {
  const tag = p.claimable ? '<span>unclaimed</span>' : p.verified ? '<span>verified</span>' : '';
  return `<a class="card" href="/publishers/${e(p.slug)}">
  ${icon({ icon: p.avatar_url || p.icon, name: p.name })}
  <div class="body">
    <div class="name">${e(p.name)} ${p.verified ? CHECK : ''}</div>
    <div class="by">${e(host(p.website) || p.slug)}</div>
    <div class="sum">${e(p.bio ?? '')}</div>
    <div class="meta"><span>${e(p.apps)} app${p.apps === 1 ? '' : 's'}</span><span>${fmt(p.installs)} installs</span>${tag}</div>
  </div>
</a>`;
}

export function publishersPage({ q, filter, sort, list, offset, limit, stats }) {
  const qs = (o = {}) => {
    const p = new URLSearchParams();
    const v = { q, filter, sort, ...o };
    if (v.q) p.set('q', v.q);
    if (v.filter && v.filter !== 'all') p.set('filter', v.filter);
    if (v.sort && v.sort !== 'apps') p.set('sort', v.sort);
    if (v.offset) p.set('offset', v.offset);
    const s = p.toString();
    return `/publishers${s ? `?${s}` : ''}`;
  };
  const filters = [
    ['all', 'All'],
    ['claimed', 'Claimed'],
    ['imported', 'Unclaimed'],
    ['verified', 'Verified'],
  ];
  const sorts = [
    ['apps', 'Most apps'],
    ['name', 'A–Z'],
    ['new', 'Newest'],
  ];
  const c = list.counts ?? {};
  const body = `<div class="wrap">
  <section class="block" style="padding-top:40px">
    <div class="eyebrow">${e(list.total)} publisher${list.total === 1 ? '' : 's'}</div>
    <h1 style="font-size:clamp(34px,5vw,56px);margin:8px 0 14px">${q ? `Publishers matching “${e(q)}”` : 'Publishers'}</h1>
    <p class="lede" style="margin:0 0 20px">Everyone with a live app on pwamart. <b>Unclaimed</b> publishers were listed from another directory; if one is yours, open it and claim it with a DNS record or a token on the site.</p>
    <form action="/publishers" role="search" style="display:flex;gap:8px;max-width:520px;margin:0 0 16px;flex-wrap:wrap">
      ${filter && filter !== 'all' ? `<input type="hidden" name="filter" value="${e(filter)}">` : ''}
      <input name="q" type="search" value="${e(q ?? '')}" placeholder="Search publishers" aria-label="Search publishers" style="flex:1;min-width:200px;padding:12px 14px;border-radius:12px;border:1px solid rgba(127,127,127,.35);font:inherit;background:transparent;color:inherit">
      <button class="btn" type="submit">Search</button>
    </form>
    <div class="chips">${filters
      .map(([k, n]) => `<a class="chip${(filter || 'all') === k ? ' on' : ''}" href="${e(qs({ filter: k, offset: 0 }))}">${n} <small>${e(c[k] ?? 0)}</small></a>`)
      .join('')}</div>
    <div class="chips" style="margin-top:12px">${sorts
      .map(([k, n]) => `<a class="chip${(sort || 'apps') === k ? ' on' : ''}" href="${e(qs({ sort: k, offset: 0 }))}">${n}</a>`)
      .join('')}</div>
  </section>
  <section class="block" style="padding-top:0">${
    list.publishers.length
      ? `<div class="grid">${list.publishers.map(publisherCard).join('')}</div>`
      : `<div class="empty">No publishers match. <a href="/publishers">See them all</a>.</div>`
  }</section>
  <div class="pager">
    ${offset > 0 ? `<a class="btn" href="${e(qs({ offset: Math.max(0, offset - limit) }))}">← Previous</a>` : ''}
    ${offset + limit < list.total ? `<a class="btn" href="${e(qs({ offset: offset + limit }))}">Next →</a>` : ''}
  </div>
</div>`;
  return layout({
    title: 'Publishers',
    description: 'Every publisher with a live web app on pwamart, claimed and unclaimed.',
    path: '/publishers',
    body,
    stats,
    noindex: Boolean(q),
  });
}

/* -------------------------------------------------------------- karma -- */

/** The small karma number next to a member's name on comments and reviews. */
export const karmaChip = (n) => (n === null || n === undefined ? '' : ` <span class="karma-chip" title="karma">${e(compact(Number(n)))} karma</span>`);

/**
 * The signed-out prompt: CoinPay or an emailed link, and either way back to `next`
 * (the page they were on). Server-rendered so it works with JS off; store.js hides
 * it once it knows the reader is signed in.
 */
export function signinPrompt(next, what = 'upvote, comment and earn karma') {
  const n = encodeURIComponent(next || '/');
  return `<div class="signin-prompt" data-signin-prompt>
    <span>Sign in to ${e(what)}:</span>
    <a class="btn sm dark" href="/api/v1/coinpay/login?next=${n}">Continue with CoinPay</a>
    <a class="btn sm" href="/signin?next=${n}">Email me a sign-in link</a>
  </div>`;
}

function commentItem(c, slug) {
  const when = new Date(c.created_at).toISOString().slice(0, 10);
  return `<li class="comment" id="c-${e(c.id)}" data-comment-id="${e(c.id)}">
    ${
      c.deleted
        ? '<div class="muted" style="font-size:13.5px">[deleted]</div>'
        : `<div class="comment-head"><a href="/leaderboard/u/${e(c.player)}"><b>${e(c.author)}</b></a>${karmaChip(c.karma)}<time datetime="${e(new Date(c.created_at).toISOString())}">${when}</time><span class="comment-acts" data-comment-acts></span></div>
    <div class="prose comment-body">${e(c.body)}</div>`
    }
    ${c.replies?.length ? `<ul class="comments replies">${c.replies.map((r) => commentItem(r, slug)).join('')}</ul>` : ''}
  </li>`;
}

/** Comments on an app page: server-rendered, posted through the API by store.js. */
export function commentsSection(app, comments = []) {
  const n = comments.reduce((k, c) => k + (c.deleted ? 0 : 1) + (c.replies?.length ?? 0), 0);
  return `<section class="comments-wrap" id="comments" data-slug="${e(app.slug)}">
    <h2 style="margin:36px 0 4px">Comments${n ? ` <small class="muted">${n}</small>` : ''}</h2>
    ${comments.length ? `<ul class="comments">${comments.map((c) => commentItem(c, app.slug)).join('')}</ul>` : '<p class="muted">No comments yet. Start the conversation.</p>'}
    <form id="comment-form" class="panel" style="margin-top:16px;display:grid;gap:10px" data-slug="${e(app.slug)}">
      <input type="hidden" name="parent" value="">
      <div class="replying muted" hidden style="font-size:13px">Replying to a comment · <a href="#comments" data-cancel-reply>cancel</a></div>
      <textarea name="body" rows="3" maxlength="2000" required placeholder="Ask a question or tell people what you think" style="font:inherit;padding:10px;border-radius:10px;border:1px solid var(--line);background:var(--paper);color:var(--ink)"></textarea>
      <div class="row" style="display:flex;gap:10px;align-items:center;flex-wrap:wrap"><button class="btn sm dark">Post comment</button><span class="muted" style="font-size:12.5px">10+ characters earns 2 <a href="/leaderboard#earn">karma</a>.</span></div>
    </form>
    ${signinPrompt(`/apps/${app.slug}#comments`)}
  </section>`;
}

/** The how-to-earn table (the same points as built.indie). */
export function howToEarnTable(rows, perCredit = 500) {
  return `<div class="table-wrap"><table class="table karma-table"><thead><tr><th>Do this</th><th>Karma</th><th>Rule</th></tr></thead><tbody>
    ${rows.map((r) => `<tr><td>${e(r.label)}</td><td><b>+${e(r.points)}</b></td><td class="muted">${e(r.rule)}</td></tr>`).join('')}
  </tbody></table></div>
  <p class="muted" style="font-size:13.5px">Every ${e(perCredit)} karma is a free <a href="/featured">Featured week</a> (worth $19) for one of your apps. Signed-in members only; your own apps and installs earn nothing; staff accounts are not ranked.</p>`;
}

function boardRows(rows) {
  return `<ol class="lb-rows">${rows
    .map(
      (r) => `<li><span class="lb-rank">${e(r.rank)}</span><a class="lb-name" href="/leaderboard/u/${e(r.id)}">${e(r.name)}</a><span class="lb-badges">${r.badges.map((b) => `<span title="${e(b.label)}">${e(b.emoji)}</span>`).join('')}</span><b class="lb-val">${e(r.display)}</b></li>`,
    )
    .join('')}</ol>`;
}

/** Home page: top karma this week (all time when the week is quiet), never empty. */
export function karmaWidget(board) {
  const rows = board?.rows ?? [];
  return `<section class="block"><div class="block-head"><h2>${board?.fallback ? 'Top karma, all time' : 'Top karma this week'}</h2><a href="/leaderboard">Leaderboard →</a></div>
    <div class="panel karma-widget">
      ${rows.length ? boardRows(rows) : '<p class="muted" style="margin:0 0 10px">Nobody has karma yet. Be the first on the board.</p>'}
      <p class="muted" style="font-size:13.5px;margin:12px 0 0">Upvote, review, comment and share apps to earn karma. Every 500 is a free Featured week. <a href="/leaderboard#earn">How to earn</a></p>
      ${signinPrompt('/leaderboard', 'start earning karma')}
    </div></section>`;
}

const PERIOD_NAMES = { week: 'This week', month: 'This month', all: 'All time' };

export function leaderboardPage({ board, period, fallback, earn, perCredit, stats }) {
  const tabs = Object.entries(PERIOD_NAMES)
    .map(([k, n]) => `<a class="chip${k === period ? ' on' : ''}" href="/leaderboard?period=${k}">${n}</a>`)
    .join('');
  const body = `<div class="wrap" style="max-width:860px">
  <section class="block" style="padding-top:44px">
    <div class="eyebrow">Karma</div>
    <h1 style="font-size:clamp(34px,5vw,56px);margin:8px 0 12px">Leaderboard</h1>
    <p class="lede">Members earn karma for upvoting, reviewing, commenting on and sharing web apps, and for publishing their own. Every ${e(perCredit)} karma is a free Featured week.</p>
    <div class="chips" style="margin:18px 0 0">${tabs}</div>
  </section>
  <section class="block" style="padding-top:0">
    ${fallback ? `<p class="muted">Nobody has earned karma ${period === 'month' ? 'this month' : 'this week'} yet, so this is the all-time board. Earn one point and you are on top.</p>` : ''}
    <div class="panel">${board.rows.length ? boardRows(board.rows) : '<p class="muted" style="margin:0">The board is empty. Upvote an app, write a review or leave a comment, and you are number one.</p>'}</div>
    <div style="margin-top:14px">${signinPrompt('/leaderboard', 'join the board')}</div>
    <p class="muted" style="font-size:13px;margin-top:10px"><a href="/leaderboard/karma.xml?period=${e(period)}">RSS</a> · <a href="/leaderboard/karma.json?period=${e(period)}">JSON</a> · <a href="/console/karma">Your karma</a></p>
  </section>
  <section class="block" id="earn"><h2 style="margin-bottom:10px">How to earn karma</h2>${howToEarnTable(earn, perCredit)}
    <div class="hero-actions" style="margin-top:16px"><a class="btn primary" href="/apps?sort=votes">Find apps to upvote</a><a class="btn" href="/console/submit">Publish your PWA (+10)</a></div>
  </section>
  <section class="block"><h2 style="margin-bottom:10px">Badges</h2>
    <p class="muted">✨ First karma (10) · 💯 100 karma · 🌟 1,000 karma · 🏅 Top ten this week · 👑 Number one. From the terminal: <code>pwamart karma</code>, <code>pwamart leaderboard</code>; agents: the <code>my_karma</code> and <code>leaderboard</code> MCP tools.</p>
  </section>
</div>`;
  return layout({ title: 'Karma leaderboard', description: 'Who is upvoting, reviewing, commenting on and sharing the most web apps on pwamart this week.', path: '/leaderboard', body, stats });
}

/** Public member profile, kept inside the same store shell as the leaderboard. */
export function leaderboardProfilePage({ profile, stats }) {
  const total = Number(profile.totals?.karma ?? 0);
  const fmt = (value) => Math.max(0, Number(value) || 0).toLocaleString('en-US');
  const periods = [
    ['week', 'This week'],
    ['month', 'This month'],
    ['all', 'All time'],
  ];
  const bestRank = Math.min(...periods.map(([period]) => profile.ranks?.karma?.[period] ?? Infinity));
  const headline = Number.isFinite(bestRank) ? `#${bestRank} on pwamart` : `${profile.name} on pwamart`;
  const description = `${profile.name}: ${fmt(total)} karma, a ${fmt(profile.streak)} day streak and ${profile.badges.length} badge${profile.badges.length === 1 ? '' : 's'}.`;
  const badges = profile.badges.length
    ? profile.badges.map((badge) => `<li class="profile-badge"><span class="profile-badge-emoji" aria-hidden="true">${e(badge.emoji)}</span><span><b>${e(badge.label)}</b><small>${e(badge.describe)}</small></span></li>`).join('')
    : '<li class="muted">No badges yet. Keep contributing to earn the first one.</li>';
  const standings = periods.map(([period, label]) => {
    const rank = profile.ranks?.karma?.[period];
    const value = profile.values?.karma?.[period] ?? 0;
    return `<li class="profile-rank"><span>${label}</span><b>${rank ? `#${fmt(rank)}` : '—'}</b><small>${fmt(value)} karma</small></li>`;
  }).join('');
  const head = `<meta property="og:type" content="profile">
<meta name="twitter:title" content="${e(`${profile.name}: ${headline}`)}">
<meta name="twitter:description" content="${e(description)}">
<link rel="alternate" type="application/json" href="/leaderboard/u/${e(encodeURIComponent(profile.id))}.json">`;
  const body = `<div class="wrap" style="max-width:860px">
  <section class="block" style="padding-top:44px">
    <div class="eyebrow">Karma · member profile</div>
    <h1 style="font-size:clamp(36px,5.4vw,60px);margin:10px 0 8px">${e(profile.name)}</h1>
    <p class="lede" style="margin:0">${e(headline)} · ${fmt(total)} karma earned in the pwamart community.</p>
    <div class="stats profile-stats">
      <div><b>${fmt(total)}</b><span>Total karma</span></div>
      <div><b>${fmt(profile.values?.karma?.week ?? 0)}</b><span>This week</span></div>
      <div><b>${fmt(profile.streak)}</b><span>Day streak</span></div>
      <div><b>${fmt(profile.badges.length)}</b><span>Badges</span></div>
    </div>
    <div class="hero-actions" style="margin-top:18px"><a class="btn dark" href="/leaderboard">Karma leaderboard</a><a class="btn" href="/leaderboard#earn">How to earn karma</a><a class="btn" href="/leaderboard/u/${e(encodeURIComponent(profile.id))}.json">Profile JSON</a></div>
  </section>
  <section class="block" style="padding-top:8px">
    <div class="block-head"><h2>Leaderboard standing</h2><a href="/leaderboard">See the full board →</a></div>
    <div class="panel"><ol class="profile-ranks">${standings}</ol></div>
  </section>
  <section class="block" style="padding-top:8px">
    <div class="block-head"><h2>Badges</h2><span class="muted">${fmt(profile.badges.length)} earned</span></div>
    <div class="panel"><ul class="profile-badges">${badges}</ul></div>
  </section>
</div>`;
  return layout({
    title: `${profile.name}: ${headline}`,
    description,
    path: `/leaderboard/u/${encodeURIComponent(profile.id)}`,
    body,
    stats,
    head,
  });
}
