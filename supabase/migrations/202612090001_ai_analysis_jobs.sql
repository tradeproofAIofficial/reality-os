-- REALITY OS migration 001: durable AI analysis jobs
-- Run in Supabase SQL Editor after the existing schema.sql.
-- This migration creates a private, retryable job queue. A future server-side
-- worker must claim jobs using a server-only service-role credential.

create table if not exists public.ai_analysis_jobs (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  asset_id uuid not null references public.assets(id) on delete cascade,
  earlier_observation_id uuid not null references public.observations(id) on delete restrict,
  later_observation_id uuid not null references public.observations(id) on delete cascade,
  job_type text not null default 'visual_comparison'
    check (job_type in ('visual_comparison','document_extraction','passport_question')),
  status text not null default 'queued'
    check (status in ('queued','processing','completed','failed','cancelled')),
  attempts integer not null default 0 check (attempts >= 0),
  max_attempts integer not null default 3 check (max_attempts between 1 and 10),
  available_at timestamptz not null default now(),
  locked_at timestamptz,
  completed_at timestamptz,
  last_error text,
  result jsonb,
  model_name text,
  idempotency_key text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint ai_jobs_different_observations check (earlier_observation_id <> later_observation_id),
  constraint ai_jobs_idempotency_unique unique (owner_id, idempotency_key),
  constraint ai_jobs_later_job_type_unique unique (later_observation_id, job_type)
);

create index if not exists ai_jobs_claim_idx
  on public.ai_analysis_jobs(status, available_at, created_at)
  where status in ('queued','failed');

create index if not exists ai_jobs_owner_created_idx
  on public.ai_analysis_jobs(owner_id, created_at desc);

alter table public.ai_analysis_jobs enable row level security;

drop policy if exists ai_jobs_select_own on public.ai_analysis_jobs;
create policy ai_jobs_select_own on public.ai_analysis_jobs
  for select using (auth.uid() = owner_id);

drop policy if exists ai_jobs_insert_own on public.ai_analysis_jobs;
create policy ai_jobs_insert_own on public.ai_analysis_jobs
  for insert with check (
    auth.uid() = owner_id
    and exists (
      select 1 from public.assets a
      where a.id = asset_id and a.owner_id = auth.uid()
    )
    and exists (
      select 1 from public.observations o
      where o.id = earlier_observation_id and o.asset_id = asset_id and o.owner_id = auth.uid()
    )
    and exists (
      select 1 from public.observations o
      where o.id = later_observation_id and o.asset_id = asset_id and o.owner_id = auth.uid()
    )
  );

-- Deliberately no authenticated UPDATE or DELETE policy:
-- browser clients can enqueue and view jobs, but cannot forge completion/results.
