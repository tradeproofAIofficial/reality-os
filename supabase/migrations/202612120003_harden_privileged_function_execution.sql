-- REALITY OS migration 021: harden privileged function execution.
-- SECURITY DEFINER functions are not callable by anon/PUBLIC by default.
-- Authenticated application RPCs remain available only to signed-in users.
-- Trigger-only functions and the server worker claim function are not client-callable.

create or replace function public.user_has_construction_property_access(p_asset_id uuid, p_owner_id uuid, p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $function$
 select auth.uid() is not null
    and p_user_id = auth.uid()
    and (
      exists(
        select 1 from public.asset_construction_access a
        where a.asset_id=p_asset_id and a.owner_id=p_owner_id
          and a.contractor_user_id=auth.uid() and a.active
      )
      or exists(
        select 1
        from public.construction_members employee
        join public.construction_members manager
          on manager.workspace_id=employee.workspace_id
         and manager.active and manager.role in ('owner','admin')
        join public.asset_construction_access granted
          on granted.contractor_user_id=manager.user_id
         and granted.asset_id=p_asset_id
         and granted.owner_id=p_owner_id
         and granted.active
        where employee.user_id=auth.uid() and employee.active
      )
    );
$function$;

create or replace function public.user_has_shop_vehicle_access(p_asset_id uuid, p_owner_id uuid, p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $function$
  select auth.uid() is not null
    and p_user_id = auth.uid()
    and (
      exists (
        select 1
        from public.asset_service_provider_access direct_access
        where direct_access.asset_id=p_asset_id
          and direct_access.owner_id=p_owner_id
          and direct_access.provider_user_id=auth.uid()
          and direct_access.active=true
      ) or exists (
        select 1
        from public.repair_shop_members employee
        join public.repair_shop_members manager
          on manager.workspace_id=employee.workspace_id
         and manager.active=true and manager.role in ('owner','admin')
        join public.asset_service_provider_access granted
          on granted.provider_user_id=manager.user_id
         and granted.asset_id=p_asset_id
         and granted.owner_id=p_owner_id
         and granted.active=true
        where employee.user_id=auth.uid() and employee.active=true
      )
    );
$function$;

do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as signature, p.proname, p.prorettype='trigger'::regtype::oid as is_trigger
    from pg_proc p
    join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and p.prosecdef
  loop
    execute format('revoke execute on function %s from public, anon', f.signature);
    if f.is_trigger or f.proname='claim_next_ai_analysis_job' then
      execute format('revoke execute on function %s from authenticated', f.signature);
    else
      execute format('grant execute on function %s to authenticated', f.signature);
    end if;
  end loop;
end $$;
