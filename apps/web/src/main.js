import { configured, db } from '@pwamart/db';
import { migrate } from '@pwamart/db/migrate';
import { configurePayments } from '@pwamart/payments';
import { COINPAY_UA } from './coinpay-ua.js';
import { app } from './app.js';
import { config } from './config.js';

// Production never runs without its database; the deploy's health check then
// fails loudly instead of serving a store that cannot list anything.
if (process.env.NODE_ENV === 'production' && !configured())
  throw new Error('DATABASE_URL is not set (it comes from the vault via deploy-app.sh)');

// Migrations run on every boot, before the server listens, so no deploy skips one.
if (configured()) {
  await migrate();
  // The coinpay object goes in whole: its getters read the environment on each access.
  configurePayments({ sql: db(), coinpay: config.coinpay, siteUrl: config.siteUrl, userAgent: COINPAY_UA });
  // Renewal reminders, claim checks, the saasrow import: see daemon.js.
  if (process.env.PWAMART_DAEMON !== 'off') (await import('./daemon.js')).startDaemon();
  // Bulk submit's worker: domains queued before a deploy carry on without waiting for a request.
  if (process.env.PWAMART_BULK !== 'off') (await import('./bulk.js')).bulk().start();
}

// The /advertise figures load in the background so the first visitor is not the one to wait.
if (config.crawlproof.apiToken) (await import('./crawlproof.js')).refreshNetwork();

const port = Number(process.env.PORT || 3000);
// 120 s: "Fill from website" waits on c0mpute for up to BIO_TIMEOUT_MS (profile.js).
const server = Bun.serve({ port, fetch: app.fetch, idleTimeout: 120 });
console.log(
  `[web] pwamart listening on :${server.port} · site ${config.siteUrl} · mail ${config.mail.enabled ? 'on' : 'off'} · payments ${config.coinpay.enabled ? 'on' : 'off'}`,
);
