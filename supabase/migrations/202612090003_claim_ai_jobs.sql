-- REALITY OS migration 003: atomic AI job claiming.
create or replace function public.claim_next_ai_analysis_job()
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

revoke all on function public.claim_next_ai_analysis_job() from public;
revoke all on function public.claim_next_ai_analysis_job() from anon;
revoke all on function public.claim_next_ai_analysis_job() from authenticated;
grant execute on function public.claim_next_ai_analysis_job() to service_role;
