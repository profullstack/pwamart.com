import { db } from '@pwamart/db';
import { saveOpenProfileContact } from '@profullstack/profile';
import { SIGN_IN_SCOPES, authorizeUrl, finishSignIn, pkce, randomToken, sameState } from '@profullstack/coinpay-onboard/oauth';
import { COINPAY_UA } from './coinpay-ua.js';
import { getCookie } from 'hono/cookie';
import * as auth from './auth.js';
import { grantPass, passFromClaims } from './billing.js';
import { config } from './config.js';
import { INVITE_COOKIE, REF_COOKIE, welcomeNewAccount } from './credits.js';
import { profiles } from './user-profile.js';

/**
 * Sign in with CoinPay: the house identity provider (OIDC at coinpayportal.com,
 * authorization code + PKCE S256 + nonce), through @profullstack/coinpay-onboard/oauth.
 * The callback checks `state`, then finishSignIn() exchanges the code, checks the
 * id_token (iss, aud, exp, nonce) and that userinfo's sub matches it.
 *
 * Linking is by `sub` only, never by email: CoinPay does not verify emails. So: a
 * returning sub signs in; a signed-in user who connects gets the sub attached; any
 * other sub gets a NEW account of its own, whatever email CoinPay reports. The email
 * is never looked up, so sign-in neither takes over nor reveals an existing account.
 *
 * A new CoinPay account never gets CoinPay's email as its own address: users.email
 * is what magic links, ADMIN_EMAILS and org invites trust, so it holds only an
 * address this site proved. The account gets <sub>@coinpay.pwamart.com instead.
 */

/** The address a CoinPay-created account carries: never a real, unproven one. */
export const COINPAY_EMAIL_DOMAIN = 'coinpay.pwamart.com';
export const placeholderEmail = (sub) => `${String(sub).replace(/[^a-z0-9]/gi, '').slice(-24).toLowerCase()}@${COINPAY_EMAIL_DOMAIN}`;

const COOKIE = 'pm_cp';
// pwamart's own User-Agent on every call to CoinPay (the package would otherwise set its default).
const uaFetch = (input, init = {}) => {
  const headers = new Headers(init.headers);
  headers.set('user-agent', COINPAY_UA);
  return fetch(input, { ...init, headers });
};
let fetchImpl = uaFetch;
/** Tests swap CoinPay for a fake. */
export const setCoinPayFetch = (f) => {
  fetchImpl = f;
};

const enabled = () => Boolean(config.coinpayOAuth.clientId && config.coinpayOAuth.clientSecret);
const redirectUri = () => `${config.siteUrl}/api/v1/coinpay/callback`;
const safeNext = (n) => (typeof n === 'string' && n.startsWith('/') && !n.startsWith('//') ? n : '/console');
const cookieAttrs = () => `Path=/api/v1/coinpay; HttpOnly; SameSite=Lax; Max-Age=600${config.isProd ? '; Secure' : ''}`;

export function mountCoinPaySignin(app) {
  app.get('/api/v1/coinpay/login', (c) => {
    if (!enabled()) return c.redirect('/signin?error=coinpay-off', 302);
    const state = randomToken();
    const nonce = randomToken();
    const { verifier, challenge } = pkce();
    const next = safeNext(c.req.query('next'));
    // state, nonce and the PKCE verifier stay in this browser's HttpOnly, 10-minute cookie.
    const payload = Buffer.from(JSON.stringify({ state, nonce, verifier, next })).toString('base64url');
    c.header('set-cookie', `${COOKIE}=${payload}; ${cookieAttrs()}`);
    return c.redirect(
      authorizeUrl({ clientId: config.coinpayOAuth.clientId, redirectUri: redirectUri(), state, nonce, challenge, scopes: SIGN_IN_SCOPES, base: config.coinpayOAuth.issuer }),
      302,
    );
  });

  app.get('/api/v1/coinpay/callback', async (c) => {
    const fail = (why) => c.redirect(`/signin?error=${encodeURIComponent(why)}`, 302);
    let saved;
    try {
      saved = JSON.parse(Buffer.from(getCookie(c, COOKIE) ?? '', 'base64url').toString());
    } catch {
      return fail('coinpay-expired');
    }
    c.header('set-cookie', `${COOKIE}=; ${cookieAttrs().replace('Max-Age=600', 'Max-Age=0')}`);
    if (c.req.query('error')) return fail('coinpay-denied');
    if (!sameState(saved?.state, c.req.query('state'))) return fail('coinpay-state');
    if (!c.req.query('code') || typeof saved.verifier !== 'string' || typeof saved.nonce !== 'string') return fail('coinpay-expired');

    let claims;
    try {
      const result = await finishSignIn({
        code: c.req.query('code'),
        verifier: saved.verifier,
        nonce: saved.nonce,
        clientId: config.coinpayOAuth.clientId,
        clientSecret: config.coinpayOAuth.clientSecret,
        redirectUri: redirectUri(),
        base: config.coinpayOAuth.issuer,
        fetch: fetchImpl,
      });
      // userinfo carries pass + openprofile_url; its sub is checked against the id_token.
      claims = { ...result.userinfo, sub: result.sub };
    } catch (err) {
      console.error(`[coinpay-signin] ${err.message}`);
      return fail('coinpay-failed');
    }
    if (!claims?.sub) return fail('coinpay-failed');
    const sql = db();
    const current = await auth.userFromSession(getCookie(c, config.session.cookie));
    // Profullstack Pass: seen only here, so an active one becomes Unlimited until it
    // expires, bound to the CoinPay sub (never the email), once per pass.
    const pass = passFromClaims(claims);
    const applyPass = async (userId) => {
      if (!pass.active) return;
      try {
        await sql.begin((tx) => grantPass(tx, { userId, sub: claims.sub, pass }));
      } catch (err) {
        console.error(`[coinpay-signin] pass grant failed: ${err.message}`);
      }
    };

    let user;
    if (current) {
      // Connecting CoinPay to the signed-in account.
      const [owner] = await sql`select id from users where coinpay_sub = ${claims.sub}`;
      if (owner && owner.id !== current.id) return c.redirect('/console/keys?coinpay=taken', 302);
      await sql`update users set coinpay_sub = ${claims.sub} where id = ${current.id}`;
      await applyPass(current.id);
      if (typeof claims.openprofile_url === 'string') {
        try {
          await saveOpenProfileContact(profiles, String(current.id), claims.openprofile_url);
        } catch (err) {
          console.warn('[coinpay] OpenProfile import skipped:', err instanceof Error ? err.message : err);
        }
      }
      return c.redirect(saved.next === '/console' ? '/console/keys?coinpay=connected' : saved.next, 302);
    }
    [user] = await sql`select * from users where coinpay_sub = ${claims.sub}`;
    if (!user) {
      // A sub we have not seen: its own new account. CoinPay's email is never looked up.
      [user] = await sql`
        insert into users (email, name, coinpay_sub)
        values (${placeholderEmail(claims.sub)}, ${claims.name ?? null}, ${claims.sub})
        returning *`;
      await auth.linkPeople(user);
      // A new account: CoinPay vouched for it, so it takes the invite and ?ref= this browser carried.
      await welcomeNewAccount(user, { invite: getCookie(c, INVITE_COOKIE), ref: getCookie(c, REF_COOKIE) });
      c.header('set-cookie', `${INVITE_COOKIE}=; Path=/; Max-Age=0; SameSite=Lax`, { append: true });
    }
    await applyPass(user.id);
    if (typeof claims.openprofile_url === 'string') {
      try {
        await saveOpenProfileContact(profiles, String(user.id), claims.openprofile_url);
      } catch (err) {
        console.warn('[coinpay] OpenProfile import skipped:', err instanceof Error ? err.message : err);
      }
    }
    const sessionId = await auth.startSessionFor(user.id, c.req.header('user-agent'));
    c.header('set-cookie', auth.sessionCookie(sessionId), { append: true });
    return c.redirect(safeNext(saved.next), 302);
  });
}
