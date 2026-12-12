-- REALITY OS migration 022: bind observations and evidence to the selected asset.
-- Prevents an owner from attaching an observation belonging to another passport.

drop policy if exists ai_jobs_insert_own on public.ai_analysis_jobs;
create policy ai_jobs_insert_own on public.ai_analysis_jobs
for insert to authenticated
with check (
  auth.uid() = owner_id
  and exists (
    select 1 from public.assets a
    where a.id = ai_analysis_jobs.asset_id and a.owner_id = auth.uid()
  )
  and exists (
    select 1 from public.observations o
    where o.id = ai_analysis_jobs.earlier_observation_id
      and o.asset_id = ai_analysis_jobs.asset_id
      and o.owner_id = auth.uid()
  )
  and exists (
    select 1 from public.observations o
    where o.id = ai_analysis_jobs.later_observation_id
      and o.asset_id = ai_analysis_jobs.asset_id
      and o.owner_id = auth.uid()
  )
);

drop policy if exists evidence_insert_own on public.evidence_files;
create policy evidence_insert_own on public.evidence_files
for insert to authenticated
with check (
  auth.uid() = owner_id
  and exists (
    select 1 from public.assets a
    where a.id = evidence_files.asset_id and a.owner_id = auth.uid()
  )
  and exists (
    select 1 from public.observations o
    where o.id = evidence_files.observation_id
      and o.asset_id = evidence_files.asset_id
      and o.owner_id = auth.uid()
  )
);
