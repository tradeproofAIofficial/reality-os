-- REALITY OS MVP schema
-- Run this entire file in the Supabase SQL Editor.

create extension if not exists pgcrypto;

create table if not exists public.assets (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 160),
  asset_type text not null default 'other'
    check (asset_type in ('property','vehicle','object','equipment','location','inventory','other')),
  description text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.observations (
  id uuid primary key default gen_random_uuid(),
  asset_id uuid not null references public.assets(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  notes text,
  location_text text,
  capture_method text not null default 'upload'
    check (capture_method in ('camera','video','upload','import')),
  server_received_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create table if not exists public.evidence_files (
  id uuid primary key default gen_random_uuid(),
  observation_id uuid not null references public.observations(id) on delete cascade,
  asset_id uuid not null references public.assets(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  storage_path text not null unique,
  original_filename text not null,
  mime_type text not null,
  byte_size bigint not null check (byte_size > 0),
  sha256_hex text not null check (sha256_hex ~ '^[a-f0-9]{64}$'),
  created_at timestamptz not null default now()
);

create table if not exists public.change_events (
  id uuid primary key default gen_random_uuid(),
  asset_id uuid not null references public.assets(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  earlier_observation_id uuid references public.observations(id) on delete set null,
  later_observation_id uuid references public.observations(id) on delete set null,
  change_summary text not null,
  confidence numeric(5,4) check (confidence >= 0 and confidence <= 1),
  analysis_model text,
  status text not null default 'ai_suggested'
    check (status in ('ai_suggested','user_confirmed','disputed','rejected')),
  created_at timestamptz not null default now()
);

create index if not exists assets_owner_created_idx
  on public.assets(owner_id, created_at desc);
create index if not exists observations_asset_received_idx
  on public.observations(asset_id, server_received_at desc);
create index if not exists evidence_observation_idx
  on public.evidence_files(observation_id);
create index if not exists change_events_asset_idx
  on public.change_events(asset_id, created_at desc);

alter table public.assets enable row level security;
alter table public.observations enable row level security;
alter table public.evidence_files enable row level security;
alter table public.change_events enable row level security;

-- Assets: users can manage only their own assets.
create policy "assets_select_own" on public.assets
  for select using (auth.uid() = owner_id);
create policy "assets_insert_own" on public.assets
  for insert with check (auth.uid() = owner_id);
create policy "assets_update_own" on public.assets
  for update using (auth.uid() = owner_id) with check (auth.uid() = owner_id);
create policy "assets_delete_own" on public.assets
  for delete using (auth.uid() = owner_id);

-- Observations and evidence are append-only for normal users.
create policy "observations_select_own" on public.observations
  for select using (auth.uid() = owner_id);
create policy "observations_insert_own" on public.observations
  for insert with check (
    auth.uid() = owner_id and
    exists (
      select 1 from public.assets a
      where a.id = asset_id and a.owner_id = auth.uid()
    )
  );

create policy "evidence_select_own" on public.evidence_files
  for select using (auth.uid() = owner_id);
create policy "evidence_insert_own" on public.evidence_files
  for insert with check (
    auth.uid() = owner_id and
    exists (
      select 1 from public.assets a
      where a.id = asset_id and a.owner_id = auth.uid()
    ) and
    exists (
      select 1 from public.observations o
      where o.id = observation_id and o.asset_id = asset_id and o.owner_id = auth.uid()
    )
  );

create policy "change_events_select_own" on public.change_events
  for select using (auth.uid() = owner_id);
create policy "change_events_insert_own" on public.change_events
  for insert with check (
    auth.uid() = owner_id and
    exists (
      select 1 from public.assets a
      where a.id = asset_id and a.owner_id = auth.uid()
    )
  );

-- Private evidence bucket. File paths must begin with the authenticated user's UUID.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'reality-evidence',
  'reality-evidence',
  false,
  104857600,
  array['image/jpeg','image/png','image/webp','image/heic','video/mp4','video/quicktime','video/webm']
)
on conflict (id) do nothing;

create policy "reality_evidence_select_own"
on storage.objects for select
using (
  bucket_id = 'reality-evidence'
  and (storage.foldername(name))[1] = auth.uid()::text
);

create policy "reality_evidence_insert_own"
on storage.objects for insert
with check (
  bucket_id = 'reality-evidence'
  and (storage.foldername(name))[1] = auth.uid()::text
);

-- No storage update/delete policy is intentionally provided in this MVP.
