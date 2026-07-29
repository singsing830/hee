-- WorkBuddy H: run this once in Supabase Dashboard → SQL Editor.
-- This table stores one independently mergeable item per row. It is safe to use
-- with the browser anon key because Row Level Security limits every query to
-- the authenticated email-account owner.

create table if not exists public.workbuddy_items (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  type text not null,
  data jsonb not null,
  deleted boolean not null default false,
  device_id text,
  updated_at timestamptz not null default timezone('utc', now())
);

alter table public.workbuddy_items enable row level security;

drop policy if exists "WorkBuddy users read their own items" on public.workbuddy_items;
create policy "WorkBuddy users read their own items"
  on public.workbuddy_items for select to authenticated
  using (auth.uid() = user_id);

drop policy if exists "WorkBuddy users create their own items" on public.workbuddy_items;
create policy "WorkBuddy users create their own items"
  on public.workbuddy_items for insert to authenticated
  with check (auth.uid() = user_id);

drop policy if exists "WorkBuddy users update their own items" on public.workbuddy_items;
create policy "WorkBuddy users update their own items"
  on public.workbuddy_items for update to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "WorkBuddy users delete their own items" on public.workbuddy_items;
create policy "WorkBuddy users delete their own items"
  on public.workbuddy_items for delete to authenticated
  using (auth.uid() = user_id);

create index if not exists workbuddy_items_user_updated_idx
  on public.workbuddy_items (user_id, updated_at desc);
