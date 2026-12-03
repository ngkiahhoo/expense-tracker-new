alter table public.assets
  add column if not exists include_in_total boolean not null default true;
