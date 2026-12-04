create table if not exists public.stock_trades (
  id uuid primary key default gen_random_uuid(),
  position_id uuid not null,
  symbol text not null,
  action text not null check (action in ('建仓', '加仓', '减仓', '清仓')),
  start_date date,
  buy_reason text,
  buy_price numeric,
  invest_amount numeric not null default 0,
  buy_fee numeric not null default 0,
  end_date date,
  sell_reason text,
  rule text check (rule in ('', '是', '否')),
  sell_price numeric,
  sell_fee numeric not null default 0,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists stock_trades_position_id_idx on public.stock_trades(position_id);
create index if not exists stock_trades_symbol_idx on public.stock_trades(symbol);

alter table public.stock_trades enable row level security;
drop policy if exists "stock trades public read" on public.stock_trades;
drop policy if exists "stock trades public insert" on public.stock_trades;
drop policy if exists "stock trades public update" on public.stock_trades;
drop policy if exists "stock trades public delete" on public.stock_trades;
create policy "stock trades public read" on public.stock_trades for select using (true);
create policy "stock trades public insert" on public.stock_trades for insert with check (true);
create policy "stock trades public update" on public.stock_trades for update using (true) with check (true);
create policy "stock trades public delete" on public.stock_trades for delete using (true);
