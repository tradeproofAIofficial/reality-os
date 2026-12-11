-- REALITY OS migration 009: owner-authorized repair-shop access and attributed service submissions.
-- Owners create one-time, email-bound invitations. Providers redeem while signed in with that email.
create table if not exists public.asset_service_provider_invites (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  asset_id uuid not null references public.assets(id) on delete cascade,
  provider_email text not null check (length(trim(provider_email)) between 5 and 320),
  token_hash text not null unique check (length(token_hash) = 64),
  expires_at timestamptz not null,
  redeemed_by uuid references auth.users(id),
  redeemed_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.asset_service_provider_access (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  asset_id uuid not null references public.assets(id) on delete cascade,
  provider_user_id uuid not null references auth.users(id) on delete cascade,
  provider_email text not null,
  active boolean not null default true,
  granted_at timestamptz not null default now(),
  revoked_at timestamptz,
  unique(asset_id, provider_user_id)
);
create index if not exists service_provider_access_provider_idx
  on public.asset_service_provider_access(provider_user_id, active);

alter table public.automotive_service_records
  add column if not exists source_type text not null default 'owner_entered'
    check (source_type in ('owner_entered','shop_submitted')),
  add column if not exists submitted_by uuid references auth.users(id),
  add column if not exists provider_business_name text,
  add column if not exists provider_technician_name text;

update public.automotive_service_records
set source_type = 'owner_entered', submitted_by = null
where source_type is null;

create or replace function public.validate_automotive_service_record_source()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_asset_owner uuid;
begin
  select owner_id into v_asset_owner
  from public.assets
  where id = new.asset_id and asset_type = 'vehicle';

  if v_asset_owner is null or v_asset_owner <> new.owner_id then
    raise exception 'Service record must reference a vehicle owned by the passport owner.';
  end if;

  if new.source_type = 'shop_submitted' then
    if new.submitted_by is distinct from auth.uid() or auth.uid() is null then
      raise exception 'Shop submissions must be attributed to the signed-in provider.';
    end if;
    if not exists (
      select 1 from public.asset_service_provider_access a
      where a.asset_id = new.asset_id and a.owner_id = new.owner_id
        and a.provider_user_id = auth.uid() and a.active = true
    ) then
      raise exception 'This provider does not have active access to the vehicle passport.';
    end if;
    if nullif(trim(coalesce(new.provider_business_name,'')), '') is null then
      raise exception 'A shop business name is required for shop-submitted records.';
    end if;
  elsif new.source_type = 'owner_entered' then
    if auth.uid() is distinct from new.owner_id or new.submitted_by is not null then
      raise exception 'Owner-entered records must be submitted by the passport owner.';
    end if;
  else
    raise exception 'Unsupported service record source.';
  end if;
  return new;
end;
$$;
drop trigger if exists automotive_service_record_source_guard on public.automotive_service_records;
create trigger automotive_service_record_source_guard
before insert or update on public.automotive_service_records
for each row execute function public.validate_automotive_service_record_source();

alter table public.asset_service_provider_invites enable row level security;
alter table public.asset_service_provider_access enable row level security;

drop policy if exists "Owners manage service provider invites" on public.asset_service_provider_invites;
create policy "Owners manage service provider invites" on public.asset_service_provider_invites
for select to authenticated using (owner_id = auth.uid());
drop policy if exists "Owners create service provider invites" on public.asset_service_provider_invites;
create policy "Owners create service provider invites" on public.asset_service_provider_invites
for insert to authenticated with check (
  owner_id = auth.uid()
  and redeemed_by is null and redeemed_at is null
  and exists (select 1 from public.assets a
    where a.id = asset_id and a.owner_id = auth.uid() and a.asset_type = 'vehicle')
);
drop policy if exists "Owners read and providers read their access" on public.asset_service_provider_access;
create policy "Owners read and providers read their access" on public.asset_service_provider_access
for select to authenticated using (owner_id = auth.uid() or provider_user_id = auth.uid());

drop policy if exists "automotive_service_records_select_own" on public.automotive_service_records;
create policy "Owners and authorized providers read service records"
on public.automotive_service_records for select to authenticated
using (
  owner_id = auth.uid()
  or exists (select 1 from public.asset_service_provider_access a
    where a.asset_id = automotive_service_records.asset_id
      and a.owner_id = automotive_service_records.owner_id
      and a.provider_user_id = auth.uid() and a.active = true)
);

drop policy if exists "automotive_service_records_insert_own" on public.automotive_service_records;
create policy "Owners or authorized providers insert service records"
on public.automotive_service_records for insert to authenticated
with check (
  (source_type = 'owner_entered' and owner_id = auth.uid() and submitted_by is null)
  or
  (source_type = 'shop_submitted' and submitted_by = auth.uid()
    and exists (select 1 from public.asset_service_provider_access a
      where a.asset_id = automotive_service_records.asset_id
        and a.owner_id = automotive_service_records.owner_id
        and a.provider_user_id = auth.uid() and a.active = true))
);

drop policy if exists "automotive_service_records_update_own" on public.automotive_service_records;
create policy "Owners update only owner-entered service records"
on public.automotive_service_records for update to authenticated
using (owner_id = auth.uid() and source_type = 'owner_entered')
with check (owner_id = auth.uid() and source_type = 'owner_entered' and submitted_by is null);

drop policy if exists "automotive_service_records_delete_own" on public.automotive_service_records;
create policy "Owners delete only owner-entered service records"
on public.automotive_service_records for delete to authenticated
using (owner_id = auth.uid() and source_type = 'owner_entered');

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

create or replace function public.get_my_service_provider_assets()
returns table(asset_id uuid, asset_name text, owner_id uuid, access_granted_at timestamptz)
language sql security definer set search_path = public as $$
  select a.id, a.name, p.owner_id, p.granted_at
  from public.asset_service_provider_access p
  join public.assets a on a.id = p.asset_id
  where p.provider_user_id = auth.uid() and p.active = true and a.asset_type = 'vehicle'
  order by p.granted_at desc;
$$;
revoke all on function public.get_my_service_provider_assets() from public;
grant execute on function public.get_my_service_provider_assets() to authenticated;

grant select, insert on public.asset_service_provider_invites to authenticated;
grant select on public.asset_service_provider_access to authenticated;
