-- REALITY OS migration 004: user-scoped claiming and idempotent reports.
drop function if exists public.claim_next_ai_analysis_job();
create or replace function public.claim_next_ai_analysis_job(p_owner_id uuid default null)
returns setof public.ai_analysis_jobs
language plpgsql
security definer
set search_path = public
as $$
begin
  return query
  with candidate as (
    select id
    from public.ai_analysis_jobs
    where attempts < max_attempts
      and (p_owner_id is null or owner_id = p_owner_id)
      and (
        (status in ('queued','failed') and available_at <= now())
        or (status = 'processing' and locked_at < now() - interval '10 minutes')
      )
    order by available_at asc, created_at asc
    for update skip locked
    limit 1
  )
  update public.ai_analysis_jobs j
  set status = 'processing',
      attempts = j.attempts + 1,
      locked_at = now(),
      updated_at = now(),
      last_error = null
  from candidate
  where j.id = candidate.id
  returning j.*;
end;
$$;
revoke all on function public.claim_next_ai_analysis_job(uuid) from public;
revoke all on function public.claim_next_ai_analysis_job(uuid) from anon;
revoke all on function public.claim_next_ai_analysis_job(uuid) from authenticated;
grant execute on function public.claim_next_ai_analysis_job(uuid) to service_role;

alter table public.change_events
  add column if not exists ai_job_id uuid references public.ai_analysis_jobs(id) on delete set null;
create unique index if not exists change_events_ai_job_id_unique
  on public.change_events(ai_job_id) where ai_job_id is not null;
