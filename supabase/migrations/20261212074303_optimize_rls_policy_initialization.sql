-- Wrap auth claim lookups in scalar subqueries so Postgres can evaluate
-- them once per statement instead of once per row.
do $$
declare
  r record;
  v_using text;
  v_check text;
begin
  for r in
    select schemaname, tablename, policyname, qual, with_check
    from pg_policies
    where schemaname = 'public'
      and (
        coalesce(qual, '') ~* 'auth\.(uid|jwt)\(\)'
        or coalesce(with_check, '') ~* 'auth\.(uid|jwt)\(\)'
      )
  loop
    v_using := case when r.qual is null then null else
      regexp_replace(
        regexp_replace(r.qual, 'auth\.uid\(\)', '(select auth.uid())', 'gi'),
        'auth\.jwt\(\)', '(select auth.jwt())', 'gi'
      ) end;
    v_check := case when r.with_check is null then null else
      regexp_replace(
        regexp_replace(r.with_check, 'auth\.uid\(\)', '(select auth.uid())', 'gi'),
        'auth\.jwt\(\)', '(select auth.jwt())', 'gi'
      ) end;

    execute format(
      'alter policy %I on %I.%I%s%s',
      r.policyname,
      r.schemaname,
      r.tablename,
      case when v_using is null then '' else format(' using (%s)', v_using) end,
      case when v_check is null then '' else format(' with check (%s)', v_check) end
    );
  end loop;
end
$$;

-- These two SELECT policies were logically an OR. Consolidate them to avoid
-- duplicate permissive-policy evaluation while preserving reviewer access.
drop policy if exists "Active reviewers can read submitted attestation queue" on public.professional_attestations;
drop policy if exists "Owners can read submitted attestations" on public.professional_attestations;
create policy "Owners and active reviewers can read attestations"
on public.professional_attestations
for select to authenticated
using (
  owner_id = (select auth.uid())
  or exists (
    select 1 from public.professional_reviewer_accounts r
    where r.user_id = (select auth.uid()) and r.active = true
  )
);
