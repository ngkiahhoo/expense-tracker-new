create table if not exists public.telegram_processed_updates (
  update_id bigint primary key,
  chat_id text not null,
  status text not null default 'processing' check (status in ('processing','completed','failed')),
  result jsonb,
  created_at timestamptz not null default now(),
  completed_at timestamptz
);

create table if not exists public.telegram_conversations (
  chat_id text primary key,
  status text not null default 'idle' check (status in ('idle','waiting_for_clarification','waiting_for_edit','waiting_for_delete')),
  pending_action jsonb,
  messages jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.telegram_processed_updates enable row level security;
alter table public.telegram_conversations enable row level security;

drop policy if exists "Allow anon access to telegram processed updates" on public.telegram_processed_updates;
create policy "Allow anon access to telegram processed updates" on public.telegram_processed_updates for all using (true) with check (true);
drop policy if exists "Allow anon access to telegram conversations" on public.telegram_conversations;
create policy "Allow anon access to telegram conversations" on public.telegram_conversations for all using (true) with check (true);

notify pgrst, 'reload schema';
