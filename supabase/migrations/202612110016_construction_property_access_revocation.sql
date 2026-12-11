-- REALITY OS migration 016: owner-visible construction property access and revocation.
-- Only the property's owner can list or revoke its contractor access.

create or replace function public.get_my_construction_property_access(p_asset_id uuid)
returns table(
  access_id uuid,
  asset_id uuid,
  contractor_email text,
  active boolean,
  granted_at timestamptz,
  revoked_at timestamptz
)
language plpgsql
security definer
set search_path=public
as $$
begin
  if auth.uid() is null then
    raise exception 'Sign in as the property owner first.';
  end if;
  if not exists (
    select 1 from public.assets a
    where a.id = p_asset_id
      and a.owner_id = auth.uid()
      and a.asset_type = 'property'
  ) then
    raise exception 'You can only manage access to a property you own.';
  end if;

  return query
    select access.id, access.asset_id, access.contractor_email,
           access.active, access.granted_at, access.revoked_at
    from public.asset_construction_access access
    where access.asset_id = p_asset_id
      and access.owner_id = auth.uid()
    order by access.granted_at desc;
end;
$$;

revoke all on function public.get_my_construction_property_access(uuid) from public;
grant execute on function public.get_my_construction_property_access(uuid) to authenticated;

create or replace function public.revoke_construction_property_access(p_access_id uuid)
returns void
language plpgsql
security definer
set search_path=public
as $$
begin
  if auth.uid() is null then
    raise exception 'Sign in as the property owner first.';
  end if;

  update public.asset_construction_access access
     set active = false,
         revoked_at = now()
   where access.id = p_access_id
     and access.owner_id = auth.uid()
     and access.active;

  if not found then
    raise exception 'Active property access was not found for a property you own.';
  end if;
end;
$$;

revoke all on function public.revoke_construction_property_access(uuid) from public;
grant execute on function public.revoke_construction_property_access(uuid) to authenticated;
