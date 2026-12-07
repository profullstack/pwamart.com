/**
 * pwamart's MCP tools, one definition for both transports:
 *  - stdio (src/server.js, `npx @profullstack/pwamart-mcp`): `call` goes over the
 *    network to /api/v1 with PWAMART_API_KEY;
 *  - hosted (POST https://pwamart.com/mcp, in the web app): `call` is an in-process
 *    request to /api/v1 carrying the caller's Authorization header.
 * Either way a tool can do nothing the API would refuse. No imports, so the web
 * app can load it without the CLI package.
 */

export const PROTOCOL_VERSION = '2025-06-18';

export const TOOLS = [
  {
    name: 'search_apps',
    title: 'Search Apps',
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false, idempotentHint: true },
    description: 'Search the pwamart catalog of installable web apps (PWAs). Returns name, slug, summary, publisher, rating, installs and the URL to open.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'free text, e.g. "markdown notes"' },
        category: { type: 'string', description: 'category slug from list_categories. "adult" (Adult 18+) answers only with an account API key or sign-in; adult apps are in no other search' },
        sort: { type: 'string', enum: ['top', 'votes', 'new', 'rating', 'name'], description: 'votes = most upvoted' },
        feature: { type: 'string', enum: ['offline'], description: 'only apps with this detected feature; offline = its service worker answers from a cache' },
        offline: { type: 'boolean', description: 'shorthand for feature: "offline"' },
        surface: { type: 'string', enum: ['cli', 'api', 'mcp', 'desktop'], description: 'only apps that are also a CLI (curl | sh installer), an HTTP API, an MCP server or a native desktop app' },
        limit: { type: 'integer', minimum: 1, maximum: 50 },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'get_app',
    title: 'Get App',
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false, idempotentHint: true },
    description: 'Full details of one app by slug: description, screenshots, installability checks, publisher and install instructions for every platform.',
    inputSchema: { type: 'object', properties: { slug: { type: 'string' } }, required: ['slug'], additionalProperties: false },
  },
  {
    name: 'list_collections',
    title: 'List Collections',
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false, idempotentHint: true },
    description: 'Collections of apps for agentic workflows (coding, payments, ops, growth, research, talking to humans; every MCP server, CLI or API). Each has one command that installs every CLI in it and one MCP config for every server.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'get_collection',
    title: 'Get Collection',
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false, idempotentHint: true },
    description: "One collection's apps, with each app's surfaces (CLI install command, MCP endpoint, API base) and the collection's one-command installs.",
    inputSchema: { type: 'object', properties: { slug: { type: 'string' } }, required: ['slug'], additionalProperties: false },
  },
  {
    name: 'list_categories',
    title: 'List Categories',
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false, idempotentHint: true },
    description: 'Every category with how many apps it has. The Adult (18+) category is listed only for a signed-in account.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'install_app',
    title: 'How to Install App',
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false, idempotentHint: true },
    description:
      'How to install an app on a given platform, plus the URL to open. An agent with a shell can run the returned command; otherwise show the steps to the user.',
    inputSchema: {
      type: 'object',
      properties: {
        slug: { type: 'string' },
        platform: { type: 'string', enum: ['ios', 'android', 'desktop', 'linux', 'macos', 'windows', 'tron'] },
      },
      required: ['slug'],
      additionalProperties: false,
    },
  },
  {
    name: 'submit_app',
    title: 'Submit App',
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
    description: 'List a PWA: inspects the URL and creates a draft under one of your publishers. Needs PWAMART_API_KEY (Bearer pm_live_...).',
    inputSchema: {
      type: 'object',
      properties: {
        url: { type: 'string' },
        publisher: { type: 'string', description: 'publisher slug' },
        category: { type: 'string' },
        slug: { type: 'string' },
      },
      required: ['url', 'publisher'],
      additionalProperties: false,
    },
  },
  {
    name: 'verify_app',
    title: 'Verify App Domain',
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true, idempotentHint: true },
    description: 'Check the domain-ownership token for a draft app. Needs an API key.',
    inputSchema: { type: 'object', properties: { slug: { type: 'string' } }, required: ['slug'], additionalProperties: false },
  },
  {
    name: 'fill_publisher',
    title: 'Fill Publisher Profile',
    annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: true },
    description:
      'Read a website and suggest a publisher name, logo and bio (from its manifest and page; the bio is written by AI only when the site has no description). Saves only when save is true. Needs an API key.',
    inputSchema: {
      type: 'object',
      properties: { slug: { type: 'string', description: 'publisher slug' }, url: { type: 'string', description: 'website to read; defaults to the publisher website' }, save: { type: 'boolean' } },
      required: ['slug'],
      additionalProperties: false,
    },
  },
  {
    name: 'verify_publisher',
    title: 'Verify Publisher',
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true, idempotentHint: true },
    description: 'Prove the publisher runs its website (manifest token, /.well-known file, meta tag or DNS TXT). Without the token in place, returns how to add it. Needs an API key.',
    inputSchema: { type: 'object', properties: { slug: { type: 'string' } }, required: ['slug'], additionalProperties: false },
  },
  {
    name: 'publish_app',
    title: 'Publish App',
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false, idempotentHint: true },
    description: 'Publish a verified, installable app to the store. Needs an API key.',
    inputSchema: { type: 'object', properties: { slug: { type: 'string' } }, required: ['slug'], additionalProperties: false },
  },
  {
    name: 'feature_app',
    title: 'Feature App',
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
    description:
      'Get a published app featured for $19: 7 days on the pwamart home page and a slot in the next newsletter. Returns a CoinPay crypto checkout URL for a human to pay; with credit: true it spends a free Featured week earned with karma instead (no payment). Needs an API key.',
    inputSchema: {
      type: 'object',
      properties: { slug: { type: 'string' }, credit: { type: 'boolean', description: 'spend a karma credit (every 500 karma earns one)' } },
      required: ['slug'],
      additionalProperties: false,
    },
  },
  {
    name: 'get_badge',
    title: 'Get Badge',
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: true, idempotentHint: true },
    description:
      'The live "Get it on pwamart" badge (rating + installs) for a listing, as HTML and Markdown snippets to paste on the app\'s site, plus whether its homepage links back (the ✓ and a followed link). Pass slug, or site (a homepage URL) to find which listing a site is.',
    inputSchema: {
      type: 'object',
      properties: { slug: { type: 'string' }, site: { type: 'string', description: 'a homepage URL, instead of slug' } },
      additionalProperties: false,
    },
  },
  {
    name: 'check_badge',
    title: 'Check Badge Link',
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true, idempotentHint: true },
    description: "Re-check the app's homepage for a link back to its pwamart listing now (the badge). Verified earns the ✓ and a followed link. Needs an API key for an app you publish.",
    inputSchema: { type: 'object', properties: { slug: { type: 'string' } }, required: ['slug'], additionalProperties: false },
  },
  {
    name: 'get_releases',
    title: 'Get Releases',
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false, idempotentHint: true },
    description: "What's new in an app: its releases (published by the developer or detected from manifest changes), newest first.",
    inputSchema: { type: 'object', properties: { slug: { type: 'string' } }, required: ['slug'], additionalProperties: false },
  },
  {
    name: 'follow',
    title: 'Follow App or Publisher',
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false, idempotentHint: true },
    description: 'Get notified when an app updates, or when a publisher ships a new app or update. Needs an API key or `pwamart login` (or pass an email for a confirmation link).',
    inputSchema: {
      type: 'object',
      properties: { slug: { type: 'string' }, kind: { type: 'string', enum: ['app', 'publisher'] }, email: { type: 'string' } },
      required: ['slug'],
      additionalProperties: false,
    },
  },
  {
    name: 'redeem_credit_code',
    title: 'Redeem Credit Code',
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    description: 'Redeem a pwamart credit code (PM-XXXX-XXXX-XXXX-XXXX) for days of the Pro plan, added after any time the account already has. Each code works once per account. Needs an API key or `pwamart login`.',
    inputSchema: { type: 'object', properties: { code: { type: 'string' } }, required: ['code'], additionalProperties: false },
  },
  {
    name: 'my_invites',
    title: 'My Invites',
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false, idempotentHint: true },
    description: 'Your pwamart invites: how many are left, each one\'s state, how many were accepted, and your open ?ref= link. Needs an API key.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'create_invite',
    title: 'Create Invite',
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    description: 'Make a single-use pwamart invite link for a new account (3 per account, 30 days). When the invitee confirms their account, both of you get Pro days. The link is returned once. Needs an API key.',
    inputSchema: { type: 'object', properties: { note: { type: 'string', description: 'who it is for (only you see it)' } }, additionalProperties: false },
  },
  {
    name: 'my_karma',
    title: 'My Karma',
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false, idempotentHint: true },
    description: 'Your pwamart karma: total, this week, rank, badges, free Featured week credits, karma to the next one, recent history and how to earn more. Needs an API key or `pwamart login`.',
    inputSchema: { type: 'object', properties: { limit: { type: 'integer', minimum: 1, maximum: 200, description: 'history rows' } }, additionalProperties: false },
  },
  {
    name: 'leaderboard',
    title: 'Karma Leaderboard',
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false, idempotentHint: true },
    description: 'The public karma leaderboard: members ranked by karma earned upvoting, reviewing, commenting on, sharing and publishing apps. Falls back to all time when the period is empty.',
    inputSchema: {
      type: 'object',
      properties: { period: { type: 'string', enum: ['week', 'month', 'all'] }, limit: { type: 'integer', minimum: 1, maximum: 100 } },
      additionalProperties: false,
    },
  },
  {
    name: 'upvote_app',
    title: 'Upvote App',
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false, idempotentHint: true },
    description: 'Upvote an app (one per member per app; earns +1 karma, +1 to its owner, not on your own apps). remove: true takes the vote back. Needs an API key.',
    inputSchema: { type: 'object', properties: { slug: { type: 'string' }, remove: { type: 'boolean' } }, required: ['slug'], additionalProperties: false },
  },
  {
    name: 'review_app',
    title: 'Review App',
    annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false, idempotentHint: true },
    description: 'Rate an app 1 to 5 with an optional review (30+ characters earns 5 karma, once per app, not your own). Posting again updates your review. Needs an API key.',
    inputSchema: {
      type: 'object',
      properties: { slug: { type: 'string' }, rating: { type: 'integer', minimum: 1, maximum: 5 }, text: { type: 'string' } },
      required: ['slug', 'rating'],
      additionalProperties: false,
    },
  },
  {
    name: 'comment',
    title: 'Comment on App',
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    description: "Comment on an app's page, or reply to a comment (parent = its id; one level). 10+ characters earns 2 karma (up to 10 a day). Rate limited. Needs an API key.",
    inputSchema: {
      type: 'object',
      properties: { slug: { type: 'string' }, text: { type: 'string' }, parent: { type: 'string', description: 'comment id to reply to' } },
      required: ['slug', 'text'],
      additionalProperties: false,
    },
  },
  {
    name: 'list_comments',
    title: 'List Comments',
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false, idempotentHint: true },
    description: "An app's comments with their replies, each author's name and karma.",
    inputSchema: { type: 'object', properties: { slug: { type: 'string' } }, required: ['slug'], additionalProperties: false },
  },
  {
    name: 'subscribe_newsletter',
    title: 'Subscribe to Newsletter',
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true, idempotentHint: true },
    description: 'Subscribe an email address to the pwamart newsletter. A confirmation email is sent; nothing else is until it is tapped.',
    inputSchema: { type: 'object', properties: { email: { type: 'string' } }, required: ['email'], additionalProperties: false },
  },
  {
    name: 'bulk_submit',
    title: 'Bulk Submit Web Apps',
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true, idempotentHint: false },
    description:
      'List many web apps at once: pass domains (newline, comma or space separated, or an array). Each is validated (DNS, HTTPS, not parked, not already listed, an installable web app manifest), scanned (reputation, adult, noindex), described by AI, screenshotted and published under an unclaimed publisher its owner can claim, with no human step. Sites without a web app manifest are rejected with that reason. Returns a batchId at once; the work runs in the background, so follow it with bulk_status. With review=true each listing is held before publish: read it with bulk_status, then publish it with bulk_review (it publishes itself after 30 minutes). Caps per day: 50 domains anonymously, 1,000 with an API key.',
    inputSchema: {
      type: 'object',
      properties: {
        domains: {
          oneOf: [{ type: 'string' }, { type: 'array', items: { type: 'string' } }],
          description: 'e.g. "notes.app\\nhttps://another.app" or ["notes.app", "another.app"]',
        },
        review: { type: 'boolean', description: 'hold each listing before publish so it can be read and edited with bulk_review' },
      },
      required: ['domains'],
      additionalProperties: false,
    },
  },
  {
    name: 'bulk_status',
    title: 'Bulk Submit Status',
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false, idempotentHint: true },
    description: 'Where a bulk submit is: counts (queued, running, done, rejected, failed), finished, and per domain its stage, pass/fail reason and listing URL. full=false (default) lists only domains that are finished or waiting for bulk_review (those carry the written listing under review).',
    inputSchema: {
      type: 'object',
      properties: { batchId: { type: 'string' }, full: { type: 'boolean', description: 'every domain, unfinished ones too' } },
      required: ['batchId'],
      additionalProperties: false,
    },
  },
  {
    name: 'bulk_review',
    title: 'Review and Publish a Held Listing',
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true, idempotentHint: false },
    description: 'Publish a listing that bulk_submit held with review=true, with optional edits to its name, descriptions, category and tags. Text is plain (no links) and the category must be one of ours (the names bulk_status returns). Left alone, a held listing publishes itself after 30 minutes.',
    inputSchema: {
      type: 'object',
      properties: {
        batchId: { type: 'string', description: 'the id bulk_submit returned' },
        name: { type: 'string' },
        shortDescription: { type: 'string', description: 'one line, up to 200 characters' },
        longDescription: { type: 'string', description: 'up to 2000 characters' },
        category: { type: 'string', description: 'a category name, e.g. "Productivity"' },
        tags: { type: 'array', items: { type: 'string' } },
      },
      required: ['batchId'],
      additionalProperties: false,
    },
  },
  {
    name: 'bulk_badge',
    title: 'Check a Submission for the Badge',
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true, idempotentHint: true },
    description: 'Read the submitted site homepage and look for the pwamart badge (a link back to pwamart). Returns verified, the reason and the HTML snippet to add. Optional: a listing publishes without it; with it the listing gets the check mark and a followed link. For a listing you own, use check_badge.',
    inputSchema: { type: 'object', properties: { batchId: { type: 'string', description: 'the id bulk_submit returned' } }, required: ['batchId'], additionalProperties: false },
  },
  {
    name: 'share_links',
    title: 'Share Links for an App',
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false, idempotentHint: true },
    description: 'Links that open a ready post about a pwamart listing on X, Bluesky, W3BS Social, Mastodon, LinkedIn, Reddit, Hacker News, Threads, Facebook, Telegram, WhatsApp and email. Nothing is posted.',
    inputSchema: { type: 'object', properties: { slug: { type: 'string' } }, required: ['slug'], additionalProperties: false },
  },
];

export function installInstructions(app, platform = 'desktop') {
  const url = app.start_url ?? app.url;
  const by = {
    ios: [
      `Open ${url} in Safari, tap Share, then Add to Home Screen.`,
      `Or download the one-tap profile: ${app.profile_url}`,
    ],
    android: [`Open ${url} in Chrome and tap Install (or menu → Add to Home screen → Install).`],
    tron: [`tron --app=${url}`, 'Then `tron pwa sync` keeps the icon pointed at TronBrowser.'],
    desktop: [`npx -y @profullstack/pwamart install ${app.slug}`, `Or open ${url} in Chrome/Edge and click Install in the address bar.`],
  };
  const key = ['linux', 'macos', 'windows'].includes(platform) ? 'desktop' : platform;
  return { app: app.slug, name: app.name, url, platform, steps: by[key] ?? by.desktop, command: key === 'desktop' ? by.desktop[0] : key === 'tron' ? by.tron[0] : null };
}

const text = (value, isError = false) => ({
  content: [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) }],
  ...(isError ? { isError: true } : {}),
});

/** `call(path, init)` is an in-process fetch against /api/v1 carrying the caller's auth. */
export async function callTool(name, args, call, siteUrl) {
  const q = (o) => new URLSearchParams(Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== '')).toString();
  const json = (method, body) => ({ method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body ?? {}) });
  switch (name) {
    case 'search_apps': {
      const feature = args.feature ?? (args.offline ? 'offline' : undefined);
      const r = await call(`/apps?${q({ q: args.query, category: args.category, sort: args.sort, feature, surface: args.surface, limit: args.limit ?? 10 })}`);
      return text({
        total: r.total,
        apps: r.apps.map((a) => ({ slug: a.slug, name: a.name, summary: a.summary, publisher: a.publisher.name, category: a.category, features: a.features ?? [], surfaces: a.surfaces, rating: a.rating, installs: a.installs, url: a.start_url, page: `${siteUrl}/apps/${a.slug}` })),
      });
    }
    case 'get_app': {
      const r = await call(`/apps/${encodeURIComponent(args.slug)}`);
      return text({ ...r.app, page: `${siteUrl}/apps/${r.app.slug}`, publisher: r.publisher, reviews: r.reviews.slice(0, 5) });
    }
    case 'list_categories':
      return text((await call('/categories')).categories);
    case 'list_collections':
      return text((await call('/collections')).collections);
    case 'get_collection':
      return text((await call(`/collections/${encodeURIComponent(args.slug)}`)).collection);
    case 'install_app': {
      const r = await call(`/apps/${encodeURIComponent(args.slug)}`);
      await call(`/apps/${encodeURIComponent(args.slug)}/installs`, json('POST', { method: 'mcp' })).catch(() => {});
      return text(installInstructions({ ...r.app, profile_url: `${siteUrl}/apps/${r.app.slug}/install.mobileconfig` }, args.platform));
    }
    case 'submit_app':
      return text(await call('/apps', json('POST', args)));
    case 'verify_app':
      return text(await call(`/apps/${encodeURIComponent(args.slug)}/verify`, json('POST')));
    case 'fill_publisher': {
      const p = `/publishers/${encodeURIComponent(args.slug)}`;
      const { suggestion } = await call(`${p}/autofill`, json('POST', args.url ? { url: args.url } : {}));
      if (!args.save) return text({ suggestion });
      const saved = await call(p, json('PATCH', { website: suggestion.website, ...(suggestion.logo && { avatar_url: suggestion.logo }), ...(suggestion.bio && { bio: suggestion.bio }) }));
      return text({ suggestion, publisher: saved.publisher });
    }
    case 'verify_publisher': {
      const p = `/publishers/${encodeURIComponent(args.slug)}`;
      try {
        return text(await call(`${p}/verify`, json('POST')));
      } catch {
        return text(await call(`${p}/manage`));
      }
    }
    case 'publish_app':
      return text(await call(`/apps/${encodeURIComponent(args.slug)}/publish`, json('POST')));
    case 'feature_app':
      return text(await call(`/apps/${encodeURIComponent(args.slug)}/feature`, json('POST', args.credit ? { credit: true } : {})));
    case 'get_badge': {
      if (args.site) return text(await call(`/badge?${q({ site: args.site })}`));
      if (!args.slug) throw new Error('pass slug or site');
      return text(await call(`/apps/${encodeURIComponent(args.slug)}/badge`));
    }
    case 'check_badge':
      return text(await call(`/apps/${encodeURIComponent(args.slug)}/badge/check`, json('POST')));
    case 'redeem_credit_code':
      return text(await call('/credits/redeem', json('POST', { code: args.code })));
    case 'my_invites':
      return text(await call('/invites'));
    case 'create_invite':
      return text(await call('/invites', json('POST', { note: args.note ?? '' })));
    case 'my_karma':
      return text(await call(`/karma?${q({ limit: args.limit ?? 20 })}`));
    case 'leaderboard': {
      const r = await call(`/leaderboard?${q({ board: 'karma', period: args.period, limit: args.limit ?? 10 })}`);
      return text({ period: r.period, fallback: r.fallback, rows: r.rows.map((x) => ({ rank: x.rank, name: x.name, karma: x.value, badges: x.badges.map((b) => b.label), card: `${siteUrl}${x.url}` })), how_to_earn: r.how_to_earn, page: `${siteUrl}/leaderboard` });
    }
    case 'upvote_app':
      return text(await call(`/apps/${encodeURIComponent(args.slug)}/vote`, args.remove ? { method: 'DELETE' } : json('POST')));
    case 'review_app':
      return text(await call(`/apps/${encodeURIComponent(args.slug)}/reviews`, json('POST', { rating: args.rating, body: args.text })));
    case 'comment':
      return text(await call(`/apps/${encodeURIComponent(args.slug)}/comments`, json('POST', { body: args.text, parent: args.parent })));
    case 'list_comments':
      return text(await call(`/apps/${encodeURIComponent(args.slug)}/comments`));
    case 'get_releases':
      return text(await call(`/apps/${encodeURIComponent(args.slug)}/releases`));
    case 'follow':
      return text(await call('/follow', json('POST', { kind: args.kind ?? 'app', slug: args.slug, email: args.email })));
    case 'bulk_submit': {
      const r = await call('/submit/bulk', json('POST', { domains: args.domains, ...(args.review ? { review: true } : {}) }));
      return text({ ...r, next: `bulk_status { "batchId": "${r.batchId}" }${args.review ? ', then bulk_review to publish' : ''}`, page: `${siteUrl}/submit/bulk` });
    }
    case 'bulk_status': {
      const s = await call(`/submit/bulk/${encodeURIComponent(args.batchId)}`);
      const items = (args.full ? s.items : s.items.filter((i) => ['done', 'rejected', 'failed'].includes(i.state) || i.awaiting)).map((i) => ({
        domain: i.origin,
        state: i.state,
        stage: i.stage,
        reason: i.reason,
        url: i.url,
        category: i.category,
        screenshot: i.screenshot,
        ...(i.awaiting ? { awaiting: i.awaiting, holdUntil: i.holdUntil, review: i.review } : {}),
        ...(i.badge ? { badge: i.badge } : {}),
      }));
      return text({ batchId: s.id, total: s.total, finished: s.finished, counts: s.counts, items, ...(s.guided ? { categories: s.guided.categories, badge: s.guided.badge } : {}) });
    }
    case 'bulk_review': {
      const { batchId, ...edits } = args;
      const i = await call(`/submit/bulk/${encodeURIComponent(batchId)}/review`, json('POST', edits));
      return text({ domain: i.origin, state: i.state, title: i.title, category: i.category, next: `bulk_status { "batchId": "${batchId}" } for the listing URL` });
    }
    case 'bulk_badge':
      return text(await call(`/submit/bulk/${encodeURIComponent(args.batchId)}/badge`, json('POST', {})));
    case 'share_links':
      return text(await call(`/apps/${encodeURIComponent(args.slug)}/share`));
    case 'subscribe_newsletter':
      return text(await call('/newsletter/subscribe', json('POST', { email: args.email, source: 'mcp' })));
    default:
      throw Object.assign(new Error(`unknown tool ${name}`), { code: -32602 });
  }
}

export async function handleRpc(req, { call, siteUrl, version }) {
  switch (req.method) {
    case 'initialize':
      return {
        protocolVersion: PROTOCOL_VERSION,
        capabilities: { tools: {} },
        serverInfo: { name: 'pwamart', version },
        instructions: 'pwamart is an app store for installable web apps (PWAs). Search with search_apps (surface=cli|api|mcp|desktop for apps that are also a CLI, API, MCP server or desktop app), read one with get_app, use install_app for platform steps, and list_collections / get_collection for agentic workflow bundles that install in one command. Publishing tools need an API key. bulk_submit lists many installable web apps at once (each checked, described and screenshotted with no human step); follow it with bulk_status. With review=true a listing waits for bulk_review; bulk_badge checks for the badge and share_links gives share links for a listing.',
      };
    case 'tools/list':
      return { tools: TOOLS };
    case 'tools/call':
      try {
        return await callTool(req.params?.name, req.params?.arguments ?? {}, call, siteUrl);
      } catch (err) {
        if (err.code === -32602) throw err;
        return text(String(err?.message ?? err), true);
      }
    case 'ping':
      return {};
    default:
      throw Object.assign(new Error(`method not found: ${req.method}`), { code: -32601 });
  }
}
