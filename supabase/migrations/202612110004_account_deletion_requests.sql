-- REALITY OS account deletion requests.
-- Lets signed-in users initiate deletion from the mobile app.
-- Requests are retained independently of auth.users so the audit survives account removal.

create extension if not exists pgcrypto;

create table if not exists public.account_deletion_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  email text not null,
  status text not null default 'requested'
    check (status in ('requested','in_progress','completed','rejected')),
  requested_at timestamptz not null default now(),
  processed_at timestamptz,
  admin_notes text
);

create index if not exists account_deletion_requests_status_requested_idx
  on public.account_deletion_requests(status, requested_at);

alter table public.account_deletion_requests enable row level security;

drop policy if exists "account_deletion_requests_insert_own" on public.account_deletion_requests;
create policy "account_deletion_requests_insert_own"
  on public.account_deletion_requests for insert to authenticated
  with check (auth.uid() = user_id);

drop policy if exists "account_deletion_requests_select_own" on public.account_deletion_requests;
create policy "account_deletion_requests_select_own"
  on public.account_deletion_requests for select to authenticated
  using (auth.uid() = user_id);

revoke all on public.account_deletion_requests from anon;
grant select, insert on public.account_deletion_requests to authenticated;
