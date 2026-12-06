import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { gamesDirectoryPage } from '../apps/web/src/pages.js';

describe('pwamart games directory page', () => {
  test('plays the daily round on pwamart itself, before the directory, with both opt-ins', () => {
    const html = gamesDirectoryPage({
      stats: { apps: 10, publishers: 4, installs: 20 },
      count: 2,
      priceCents: 1900,
      apps: [{ slug: 'space-garden', name: 'Space Garden', summary: 'A tiny PWA game.', publisher: { name: 'Ada' }, category_name: 'Games', votes: 0, rating: 0, installs: 0 }],
    });
    // The game is on this page: the panel, the board and the script, with no link out to another games site.
    expect(html).toContain('data-pf-games data-api="https://pit.world" data-site="pwamart.com"');
    expect(html).toContain('data-game-leaderboard');
    expect(html).toContain('<script src="/assets/games.js" type="module"></script>');
    expect(html).not.toContain('pit.world/games');
    expect(html.indexOf('data-pf-games')).toBeLessThan(html.indexOf('Space Garden'));
    expect(html).toContain('href="#daily-round"');
    // Daily round email opt-in and the weekly new-games digest.
    expect(html).toContain('data-games-subscribe');
    expect(html).toContain('name="source" value="games-directory"');
    expect(html).toContain('One weekly pwamart digest at most');
    expect(html).toContain('unsubscribe from any issue in one click');
    expect(html).toContain('href="/console/submit"');
    expect(html).toContain('featured listing is $19');
    expect(html).toContain('No new game-specific price is set here');
    expect(html).toContain('No prize pots or crypto payouts');
  });

  test('escapes user-submitted game copy', () => {
    const html = gamesDirectoryPage({ apps: [{ slug: 'x', name: '<script>', summary: 'No <b>markup</b>', publisher: { name: 'Dev' }, category_name: 'Games', votes: 0, rating: 0, installs: 0 }] });
    expect(html).not.toContain('<div class="name"><a href="/apps/x"><script>');
    expect(html).toContain('&lt;script&gt;');
  });

  test('the game client scores through the pit.world API under the pwamart.com board', () => {
    const js = readFileSync(new URL('../apps/web/public/games.js', import.meta.url), 'utf8');
    for (const path of ['/api/games/round', '/api/games/play', '/api/games/score', '/api/games/leaderboard', '/api/subscribe']) expect(js).toContain(path);
    expect(js).toContain("site: 'games.pit.world'");
    expect(js).not.toContain('innerHTML');
  });
});
