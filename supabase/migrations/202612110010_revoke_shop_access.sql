-- Owner-controlled revocation for repair-shop access.
create or replace function public.revoke_asset_service_provider_access(p_access_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  update public.asset_service_provider_access
  set active = false, revoked_at = now()
  where id = p_access_id and owner_id = auth.uid() and active = true;
  if not found then raise exception 'Active provider access was not found for this account.'; end if;
end;
$$;
revoke all on function public.revoke_asset_service_provider_access(uuid) from public;
grant execute on function public.revoke_asset_service_provider_access(uuid) to authenticated;
