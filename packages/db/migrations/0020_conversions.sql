-- CrawlProof Conversions: a buyer who came through a referral link, and the order
-- facts we send back. Nothing here decides whether a sale happens. Additive.
-- Undo: drop table conversion_events, conversion_orders, conversion_visits;

-- A referral waiting for its visitor to sign in. The cookie holds the random id; the
-- referral id itself never reaches the browser.
create table if not exists conversion_visits (
  id text primary key,
  referral_id uuid not null,
  user_id uuid references users(id) on delete cascade,
  bound_status text,
  bound_reason text,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);
create index if not exists conversion_visits_user on conversion_visits (user_id);

-- What we knew when checkout opened, written before the buyer leaves for CoinPay.
create table if not exists conversion_orders (
  payment_ref text primary key,
  user_id uuid references users(id) on delete set null,
  product text not null,
  amount_cents integer not null,
  referral_id uuid,
  decision_id uuid,
  prior_orders integer not null,
  internal boolean not null default false,
  created_at timestamptz not null default now()
);

-- Sent by the daemon, oldest first, until CrawlProof has each one.
create table if not exists conversion_events (
  id bigserial primary key,
  event_id text not null unique,
  payload jsonb not null,
  attempts integer not null default 0,
  next_at timestamptz not null default now(),
  sent_at timestamptz,
  error text,
  created_at timestamptz not null default now()
);
create index if not exists conversion_events_due on conversion_events (next_at) where sent_at is null;
