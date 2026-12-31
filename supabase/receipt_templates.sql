create table if not exists public.receipt_templates (
  id bigint generated always as identity primary key,
  title text not null default '',
  description text not null,
  image_data_url text not null,
  created_at timestamptz not null default now()
);

alter table public.receipt_templates enable row level security;

create policy "Allow all access to receipt_templates"
  on public.receipt_templates
  for all
  using (true)
  with check (true);
