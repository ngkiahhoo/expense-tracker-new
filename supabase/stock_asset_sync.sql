alter table public.assets
  add column if not exists stock_position_id uuid,
  add column if not exists stock_api_symbol text,
  add column if not exists stock_exchange text,
  add column if not exists stock_quote_currency text,
  add column if not exists stock_last_price numeric(20, 8),
  add column if not exists stock_price_date date,
  add column if not exists stock_price_updated_at timestamptz;

create unique index if not exists assets_stock_position_id_idx
  on public.assets(stock_position_id)
  where stock_position_id is not null;

create table if not exists public.stock_price_snapshots (
  position_id uuid not null,
  price_date date not null,
  api_symbol text not null,
  exchange text not null,
  quote_currency text not null,
  shares numeric(20, 8) not null,
  unit_price numeric(20, 8) not null,
  asset_currency text not null check (asset_currency in ('MYR', 'SGD')),
  fx_rate numeric(20, 10) not null,
  market_value numeric(20, 2) not null,
  fetched_at timestamptz not null default now(),
  primary key (position_id, price_date)
);

alter table public.stock_price_snapshots enable row level security;
drop policy if exists "stock price snapshots public read" on public.stock_price_snapshots;
drop policy if exists "stock price snapshots public insert" on public.stock_price_snapshots;
drop policy if exists "stock price snapshots public update" on public.stock_price_snapshots;
create policy "stock price snapshots public read" on public.stock_price_snapshots for select using (true);
create policy "stock price snapshots public insert" on public.stock_price_snapshots for insert with check (true);
create policy "stock price snapshots public update" on public.stock_price_snapshots for update using (true) with check (true);

notify pgrst, 'reload schema';
