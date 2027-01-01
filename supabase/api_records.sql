create table if not exists public.api_records (
  request jsonb not null,
  response jsonb,
  "time" timestamptz not null default now()
);

alter table public.api_records enable row level security;

drop policy if exists "Allow anon access to api_records" on public.api_records;
create policy "Allow anon access to api_records"
on public.api_records for all using (true) with check (true);

notify pgrst, 'reload schema';
