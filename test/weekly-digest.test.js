import { describe, expect, test } from 'bun:test';
import { send } from '../apps/web/src/mail.js';
import { buildDigestMessage } from '../apps/web/src/weekly-digest.js';

describe('pwamart weekly digest message', () => {
  test('renders site signals, owner metrics, cross-promo and RFC 8058 preferences', () => {
    const message = buildDigestMessage({
      email: 'maker@example.test',
      token: 'test-token',
      siteUrl: 'https://pwamart.example',
      issue: {
        issue_key: '2026-W49',
        since_at: '2026-11-27T00:00:00.000Z',
        until_at: '2026-12-04T00:00:00.000Z',
      },
      top: [
        { id: 'a', rank: 1, title: 'Tool One', url: 'https://pwamart.example/apps/tool-one', installs: 12 },
        { id: 'b', rank: 2, title: 'Tool Two', url: 'https://pwamart.example/apps/tool-two', votes: 3 },
      ],
      owned: [
        { title: 'My tool', url: 'https://pwamart.example/console/apps/my-tool', statusLabel: 'Live', installs: 4, comments: 0 },
      ],
      promo: { text: 'More tools from the network', html: '<p>More tools from the network</p>' },
      postal: 'Profullstack, Inc.',
    });

    expect(message.to).toBe('maker@example.test');
    expect(message.subject).toContain('Top 2 on pwamart this week');
    expect(message.text).toContain('TOP 2 THIS WEEK');
    expect(message.text).toContain('This week: 4 installs · 0 comments');
    expect(message.text).toContain('Email preferences: https://pwamart.example/digest/preferences?t=test-token');
    expect(message.html).toContain('More tools from the network');
    expect(message.headers).toEqual({
      'List-Unsubscribe': '<https://pwamart.example/digest/unsubscribe?t=test-token>',
      'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
    });
  });

  test('the existing Resend transport preserves digest HTML, RFC headers, and provider id', async () => {
    const oldKey = process.env.RESEND_API_KEY;
    const oldFrom = process.env.MAIL_FROM;
    process.env.RESEND_API_KEY = 'test-key';
    process.env.MAIL_FROM = 'pwamart <test@example.test>';
    let request;
    try {
      const result = await send({
        to: 'riotcoder@profullstack.com',
        subject: 'Weekly digest test',
        text: 'Top ten',
        html: '<p>Top ten</p>',
        headers: {
          'List-Unsubscribe': '<https://pwamart.example/digest/unsubscribe?t=x>',
          'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
        },
        fetchImpl: async (_url, init) => {
          request = JSON.parse(init.body);
          return Response.json({ id: 'resend-test-id' }, { status: 200 });
        },
      });
      expect(result).toEqual({ id: 'resend-test-id' });
      expect(request.html).toBe('<p>Top ten</p>');
      expect(request.headers['List-Unsubscribe-Post']).toBe('List-Unsubscribe=One-Click');
    } finally {
      if (oldKey === undefined) delete process.env.RESEND_API_KEY;
      else process.env.RESEND_API_KEY = oldKey;
      if (oldFrom === undefined) delete process.env.MAIL_FROM;
      else process.env.MAIL_FROM = oldFrom;
    }
  });
});
