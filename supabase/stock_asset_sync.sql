alter table public.assets
  add column if not exists stock_position_id uuid,
  add column if not exists stock_api_symbol text,
  add column if not exists stock_exchange text,
  add column if not exists stock_quote_currency text,
  add column if not exists stock_last_price numeric(20, 8),
  add column if not exists stock_price_date date,
  add column if not exists stock_price_updated_at timestamptz;

create table if not exists public.stock_instruments (
  name text primary key,
  api_symbol text not null,
  exchange text not null,
  quote_currency text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.stock_instruments enable row level security;
drop policy if exists "stock instruments public read" on public.stock_instruments;
drop policy if exists "stock instruments public insert" on public.stock_instruments;
drop policy if exists "stock instruments public update" on public.stock_instruments;
drop policy if exists "stock instruments public delete" on public.stock_instruments;
create policy "stock instruments public read" on public.stock_instruments for select using (true);
create policy "stock instruments public insert" on public.stock_instruments for insert with check (true);
create policy "stock instruments public update" on public.stock_instruments for update using (true) with check (true);
create policy "stock instruments public delete" on public.stock_instruments for delete using (true);

insert into public.stock_instruments (name, api_symbol, exchange, quote_currency)
select distinct on (trades.symbol)
  trades.symbol,
  assets.stock_api_symbol,
  assets.stock_exchange,
  assets.stock_quote_currency
from public.assets as assets
join public.stock_trades as trades
  on trades.position_id = assets.stock_position_id
where assets.stock_position_id is not null
  and assets.stock_api_symbol is not null
  and assets.stock_exchange is not null
  and assets.stock_quote_currency is not null
  and nullif(btrim(trades.symbol), '') is not null
order by trades.symbol, assets.stock_price_updated_at desc nulls last, assets.id
on conflict (name) do nothing;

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
