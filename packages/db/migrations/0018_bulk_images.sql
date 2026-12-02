-- Bulk submit (/submit/bulk, apps/web/src/bulk.js): the home page screenshot each
-- domain gets is kept here and served at /shots/<id>.<ext>. The container has no
-- volume, so the database is the one place a picture survives a deploy. The
-- engine's own queue (bulk_submit_batches, bulk_submit_items) is created by
-- @profullstack/bulk-submit's pgStore on first use.
create table bulk_images (
  id          text primary key check (id ~ '^[a-f0-9]{24}$'),
  origin      text not null,
  kind        text not null,
  mime        text not null,
  width       int,
  height      int,
  bytes       bytea not null,
  created_at  timestamptz not null default now()
);
create index bulk_images_created_idx on bulk_images (created_at);
