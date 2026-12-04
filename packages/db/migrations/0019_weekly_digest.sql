-- One weekly "top 10 this week" digest for every account and listing owner.
-- Existing newsletter and outreach opt-outs seed the initial preference state.

create table if not exists weekly_digest_subscribers (
  id         uuid primary key default gen_random_uuid(),
  email      text not null,
  token      text not null unique,
  status     text not null default 'subscribed'
               check (status in ('subscribed', 'unsubscribed', 'suppressed')),
  source     text not null default 'account',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists weekly_digest_subscribers_email
  on weekly_digest_subscribers (lower(email));
create index if not exists weekly_digest_subscribers_status
  on weekly_digest_subscribers (status, created_at);

create table if not exists weekly_digest_issues (
  issue_key   text primary key,
  since_at    timestamptz not null,
  until_at    timestamptz not null,
  status      text not null default 'open' check (status in ('open', 'sending', 'sent')),
  listings    jsonb,
  created_at  timestamptz not null default now(),
  sent_at     timestamptz
);

create table if not exists weekly_digest_deliveries (
  issue_key           text not null references weekly_digest_issues(issue_key) on delete cascade,
  subscriber_id       uuid not null references weekly_digest_subscribers(id) on delete cascade,
  status              text not null default 'sending' check (status in ('sending', 'sent', 'failed')),
  provider_id         text,
  provider_checked_at timestamptz,
  error               text,
  created_at          timestamptz not null default now(),
  sent_at             timestamptz,
  primary key (issue_key, subscriber_id)
);
create index if not exists weekly_digest_deliveries_bounce_sweep
  on weekly_digest_deliveries (sent_at)
  where status = 'sent' and provider_id is not null and provider_checked_at is null;

-- Backfill accounts and owner contacts at the same deploy that installs the
-- outreach exclusion, so no one receives the old weekly outreach and new digest
-- in the same window. An existing opt-out wins.
with candidates as (
  select lower(u.email) as email from users u
  where u.email is not null and not u.is_admin
  union
  select lower(p.contact_email) as email from publishers p
  where p.contact_email is not null
),
eligible as (
  select email from candidates
  where email like '%@%'
    and email !~ '@coinpay\.'
    and split_part(email, '@', 2) not in ('profullstack.com', 'pwamart.com')
    and split_part(email, '@', 2) not like '%.profullstack.com'
    and split_part(email, '@', 2) not like '%.pwamart.com'
)
insert into weekly_digest_subscribers (email, token, status, source)
select e.email, gen_random_uuid()::text,
       case when exists (
         select 1 from outreach_recipients r
         where lower(r.email) = e.email and r.opted_out_at is not null
       ) or exists (
         select 1 from newsletter_subscribers n
         where lower(n.email) = e.email and n.unsubscribed_at is not null
       ) then 'unsubscribed' else 'subscribed' end,
       'existing_account_or_owner'
from eligible e
on conflict ((lower(email))) do nothing;
