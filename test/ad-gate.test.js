/**
 * Ads: visitors and free accounts see one, an account on a paid plan sees none,
 * and the two copies never share a cache. The plan half needs a real Postgres
 * (DATABASE_URL), like api.test.js.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { randomBytes } from 'node:crypto';
import { browsePage } from '../apps/web/src/pages.js';

const FRAME = 'crawlproof.com/api/ads/frame';
const stats = { apps: 1, publishers: 1, installs: 0 };
const app1 = { slug: 'x', name: 'X', origin: 'https://x.example', category: 'games', category_name: 'Games', publisher: { slug: 'p', name: 'P' } };
const browse = (over) => browsePage({ list: { apps: [app1], total: 1 }, counts: {}, offset: 0, limit: 24, stats, ...over });

test('the browse page carries one ad, and none when ads are off', () => {
  expect(browse({}).split(FRAME).length - 1).toBe(1);
  expect(browse({ ads: false })).not.toContain(FRAME);
});

const d = process.env.DATABASE_URL ? describe : describe.skip;
d('who sees the ad', () => {
  const run = randomBytes(4).toString('hex');
  let app, sql, user, cookie;
  const get = async (path, headers = {}) => {
    const res = await app.request(path, { headers });
    return { ads: (await res.text()).split(FRAME).length - 1, cache: res.headers.get('cache-control') };
  };

  beforeAll(async () => {
    sql = (await import('../packages/db/src/index.js')).db();
    await (await import('../packages/db/src/migrate.js')).migrate({ log: () => {} });
    ({ app } = await import('../apps/web/src/app.js'));
    const auth = await import('../apps/web/src/auth.js');
    const { config } = await import('../apps/web/src/config.js');
    user = await auth.findOrCreateUser(`ads-${run}@example.test`);
    cookie = `${config.session.cookie}=${await auth.startSessionFor(user.id, 'test')}`;
    const [org] = await sql`insert into organizations (slug, name) values (${`org-${run}`}, 'Ads') returning id`;
    const [pub] = await sql`insert into publishers (org_id, slug, name) values (${org.id}, ${`pub-${run}`}, 'Ads') returning id`;
    await sql`insert into apps (publisher_id, slug, name, url, origin, status, verify_token)
      values (${pub.id}, ${`ads-${run}`}, 'Ads app', 'https://ads.example', 'https://ads.example', 'published', 't')`;
  });
  afterAll(async () => {
    await (await import('../packages/db/src/index.js')).close();
  });

  test('a visitor and a free account see one, a paid plan sees none', async () => {
    for (const path of ['/apps', `/apps/ads-${run}`]) {
      const anon = await get(path);
      expect(anon.ads).toBe(1);
      expect(anon.cache).toContain('public');
      expect((await get(path, { cookie })).ads).toBe(1);
    }
    await sql`insert into plan_periods (user_id, plan, starts_at, ends_at)
      values (${user.id}, 'pro', now() - interval '1 day', now() + interval '1 day')`;
    for (const path of ['/apps', `/apps/ads-${run}`]) {
      const paid = await get(path, { cookie });
      expect(paid.ads).toBe(0);
      expect(paid.cache).toBe('private, no-store');
      expect((await get(path)).ads).toBe(1);
    }
  });
});
