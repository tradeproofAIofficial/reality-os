-- Prevent an asset owner from redeeming their own shop invitation.
create or replace function public.redeem_asset_service_provider_invite(p_token_hash text)
returns void language plpgsql security definer set search_path = public as $$
declare v_invite public.asset_service_provider_invites%rowtype;
declare v_email text := lower(trim(coalesce(auth.jwt() ->> 'email','')));
begin
  if auth.uid() is null or v_email = '' then raise exception 'Sign in with the invited email address first.'; end if;
  select * into v_invite from public.asset_service_provider_invites
  where token_hash = p_token_hash and redeemed_at is null and expires_at > now()
  for update;
  if not found then raise exception 'Invitation is invalid, expired, or already used.'; end if;
  if lower(trim(v_invite.provider_email)) <> v_email then
    raise exception 'This invitation was issued to a different email address.';
  end if;
  if v_invite.owner_id = auth.uid() then
    raise exception 'The vehicle owner cannot redeem their own repair-shop invitation.';
  end if;
  insert into public.asset_service_provider_access(owner_id, asset_id, provider_user_id, provider_email, active)
  values(v_invite.owner_id, v_invite.asset_id, auth.uid(), v_email, true)
  on conflict(asset_id, provider_user_id) do update
    set active = true, revoked_at = null, provider_email = excluded.provider_email;
  update public.asset_service_provider_invites
  set redeemed_by = auth.uid(), redeemed_at = now()
  where id = v_invite.id;
end;
$$;
revoke all on function public.redeem_asset_service_provider_invite(text) from public;
grant execute on function public.redeem_asset_service_provider_invite(text) to authenticated;
