create table if not exists public.api_records (
  id bigint generated always as identity primary key,
  request jsonb not null,
  response jsonb,
  "time" timestamptz not null default now()
);

alter table public.api_records
add column if not exists id bigint generated always as identity;

alter table public.api_records enable row level security;

drop policy if exists "Allow anon access to api_records" on public.api_records;
create policy "Allow anon access to api_records"
on public.api_records for all using (true) with check (true);

notify pgrst, 'reload schema';
