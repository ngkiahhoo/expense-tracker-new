create table if not exists public.stock_settings (
  id integer primary key check (id = 1),
  initial_asset numeric,
  current_asset numeric,
  updated_at timestamptz not null default now()
);

alter table public.stock_settings enable row level security;
drop policy if exists "stock settings public read" on public.stock_settings;
drop policy if exists "stock settings public insert" on public.stock_settings;
drop policy if exists "stock settings public update" on public.stock_settings;
create policy "stock settings public read" on public.stock_settings for select using (true);
create policy "stock settings public insert" on public.stock_settings for insert with check (true);
create policy "stock settings public update" on public.stock_settings for update using (true) with check (true);
