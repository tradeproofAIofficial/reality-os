-- Allow active members of a repair-shop workspace to use vehicles
-- explicitly authorized by a workspace owner/admin account.
-- Shop membership never grants access to a vehicle by itself.
create or replace function public.user_has_shop_vehicle_access(
  p_asset_id uuid,p_owner_id uuid,p_user_id uuid
) returns boolean
language sql stable security definer set search_path=public as $$
  select exists (
    select 1
    from public.asset_service_provider_access direct_access
    where direct_access.asset_id=p_asset_id
      and direct_access.owner_id=p_owner_id
      and direct_access.provider_user_id=p_user_id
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
    where employee.user_id=p_user_id
      and employee.active=true
  );
$$;
revoke all on function public.user_has_shop_vehicle_access(uuid,uuid,uuid) from public;
grant execute on function public.user_has_shop_vehicle_access(uuid,uuid,uuid) to authenticated;

create or replace function public.validate_automotive_service_record_source()
returns trigger language plpgsql security definer set search_path=public as $$
declare v_asset_owner uuid;
begin
  select owner_id into v_asset_owner
  from public.assets
  where id=new.asset_id and asset_type='vehicle';

  if v_asset_owner is null or v_asset_owner<>new.owner_id then
    raise exception 'Service record must reference a vehicle owned by the passport owner.';
  end if;

  if new.source_type='shop_submitted' then
    if new.submitted_by is distinct from auth.uid() or auth.uid() is null then
      raise exception 'Shop submissions must be attributed to the signed-in employee.';
    end if;
    if not public.user_has_shop_vehicle_access(new.asset_id,new.owner_id,auth.uid()) then
      raise exception 'This employee does not have active shop access to the vehicle passport.';
    end if;
    if nullif(trim(coalesce(new.provider_business_name,'')),'') is null then
      raise exception 'A shop business name is required for shop-submitted records.';
    end if;
  elsif new.source_type='owner_entered' then
    if auth.uid() is distinct from new.owner_id or new.submitted_by is not null then
      raise exception 'Owner-entered records must be submitted by the passport owner.';
    end if;
  else
    raise exception 'Unsupported service record source.';
  end if;
  return new;
end;
$$;

drop policy if exists "Owners and authorized providers read service records" on public.automotive_service_records;
create policy "Owners and authorized providers read service records"
on public.automotive_service_records for select to authenticated
using (
  owner_id=auth.uid()
  or public.user_has_shop_vehicle_access(asset_id,owner_id,auth.uid())
);

drop policy if exists "Owners or authorized providers insert service records" on public.automotive_service_records;
create policy "Owners or authorized providers insert service records"
on public.automotive_service_records for insert to authenticated
with check (
  (source_type='owner_entered' and owner_id=auth.uid() and submitted_by is null)
  or
  (source_type='shop_submitted' and submitted_by=auth.uid()
    and public.user_has_shop_vehicle_access(asset_id,owner_id,auth.uid()))
);

create or replace function public.get_my_service_provider_assets()
returns table(asset_id uuid,asset_name text,owner_id uuid,access_granted_at timestamptz)
language sql security definer set search_path=public as $$
  select distinct a.id,a.name,access.owner_id,access.granted_at
  from public.asset_service_provider_access access
  join public.assets a on a.id=access.asset_id
  join public.repair_shop_members manager
    on manager.user_id=access.provider_user_id
   and manager.active=true and manager.role in ('owner','admin')
  join public.repair_shop_members employee
    on employee.workspace_id=manager.workspace_id
   and employee.user_id=auth.uid() and employee.active=true
  where access.active=true and a.asset_type='vehicle'
  union
  select a.id,a.name,direct.owner_id,direct.granted_at
  from public.asset_service_provider_access direct
  join public.assets a on a.id=direct.asset_id
  where direct.provider_user_id=auth.uid() and direct.active=true and a.asset_type='vehicle'
  order by 4 desc;
$$;
revoke all on function public.get_my_service_provider_assets() from public;
grant execute on function public.get_my_service_provider_assets() to authenticated;
