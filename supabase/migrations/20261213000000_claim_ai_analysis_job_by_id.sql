drop function if exists public.claim_next_ai_analysis_job(uuid);

create function public.claim_next_ai_analysis_job(
  p_owner_id uuid default null,
  p_job_id uuid default null
)
returns setof public.ai_analysis_jobs
language plpgsql
security definer
set search_path = public
as $function$
begin
  return query
  with candidate as (
    select id
    from public.ai_analysis_jobs
    where attempts < max_attempts
      and (p_owner_id is null or owner_id = p_owner_id)
      and (p_job_id is null or id = p_job_id)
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
$function$;

revoke all on function public.claim_next_ai_analysis_job(uuid, uuid) from public, anon, authenticated;
grant execute on function public.claim_next_ai_analysis_job(uuid, uuid) to service_role;
