import { describe, expect, test } from 'bun:test';
import { gamesDirectoryPage } from '../apps/web/src/pages.js';

describe('pwamart games directory page', () => {
  test('puts the original daily game first and provides the weekly new-games waitlist', () => {
    const html = gamesDirectoryPage({
      stats: { apps: 10, publishers: 4, installs: 20 },
      count: 2,
      priceCents: 1900,
      apps: [{ slug: 'space-garden', name: 'Space Garden', summary: 'A tiny PWA game.', publisher: { name: 'Ada' }, category_name: 'Games', votes: 0, rating: 0, installs: 0 }],
    });
    expect(html.indexOf('Pit World Daily Games')).toBeLessThan(html.indexOf('Space Garden'));
    expect(html).toContain('href="/console/submit"');
    expect(html).toContain('Games');
    expect(html).toContain('name="source" value="games-directory"');
    expect(html).toContain('One weekly pwamart digest at most');
    expect(html).toContain('unsubscribe from any issue in one click');
    expect(html).toContain('featured listing is $19');
    expect(html).toContain('No new game-specific price is set here');
    expect(html).toContain('No prize pots or crypto payouts');
  });

  test('escapes user-submitted game copy', () => {
    const html = gamesDirectoryPage({ apps: [{ slug: 'x', name: '<script>', summary: 'No <b>markup</b>', publisher: { name: 'Dev' }, category_name: 'Games', votes: 0, rating: 0, installs: 0 }] });
    expect(html).not.toContain('<div class="name"><a href="/apps/x"><script>');
    expect(html).toContain('&lt;script&gt;');
  });
});
