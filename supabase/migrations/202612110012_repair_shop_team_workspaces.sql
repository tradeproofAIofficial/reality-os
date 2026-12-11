-- REALITY OS: shop team workspaces and employee invitations.
-- This establishes shop identity and staff roles. Vehicle access remains separately owner-authorized.
create table if not exists public.repair_shop_workspaces (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 2 and 160),
  created_by uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists public.repair_shop_members (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.repair_shop_workspaces(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  email text not null,
  role text not null check (role in ('owner','admin','advisor','mechanic')),
  active boolean not null default true,
  joined_at timestamptz not null default now(),
  unique(workspace_id,user_id)
);
create index if not exists repair_shop_members_user_idx
  on public.repair_shop_members(user_id,active);

create table if not exists public.repair_shop_invites (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.repair_shop_workspaces(id) on delete cascade,
  invited_by uuid not null references auth.users(id) on delete cascade,
  email text not null check (length(trim(email)) between 5 and 320),
  role text not null check (role in ('admin','advisor','mechanic')),
  token_hash text not null unique check (length(token_hash)=64),
  expires_at timestamptz not null,
  redeemed_by uuid references auth.users(id),
  redeemed_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists repair_shop_invites_workspace_idx
  on public.repair_shop_invites(workspace_id,created_at desc);

alter table public.repair_shop_workspaces enable row level security;
alter table public.repair_shop_members enable row level security;
alter table public.repair_shop_invites enable row level security;

drop policy if exists "Shop members view their workspace" on public.repair_shop_workspaces;
create policy "Shop members view their workspace" on public.repair_shop_workspaces
for select to authenticated using (
  exists (select 1 from public.repair_shop_members m
    where m.workspace_id=id and m.user_id=auth.uid() and m.active=true)
);
drop policy if exists "Shop members view team roster" on public.repair_shop_members;
create policy "Shop members view team roster" on public.repair_shop_members
for select to authenticated using (
  exists (select 1 from public.repair_shop_members mine
    where mine.workspace_id=repair_shop_members.workspace_id
      and mine.user_id=auth.uid() and mine.active=true)
);
drop policy if exists "Shop managers view invitations" on public.repair_shop_invites;
create policy "Shop managers view invitations" on public.repair_shop_invites
for select to authenticated using (
  exists (select 1 from public.repair_shop_members m
    where m.workspace_id=repair_shop_invites.workspace_id
      and m.user_id=auth.uid() and m.active=true and m.role in ('owner','admin'))
);

create or replace function public.create_repair_shop_workspace(p_name text)
returns uuid language plpgsql security definer set search_path=public as $$
declare v_id uuid;
declare v_email text := lower(trim(coalesce(auth.jwt()->>'email','')));
begin
  if auth.uid() is null or v_email='' then raise exception 'Sign in before creating a shop workspace.'; end if;
  if length(trim(coalesce(p_name,''))) < 2 then raise exception 'Enter a shop name.'; end if;
  if exists(select 1 from public.repair_shop_members where user_id=auth.uid() and active=true) then
    raise exception 'This account already belongs to an active shop workspace.';
  end if;
  insert into public.repair_shop_workspaces(name,created_by) values(trim(p_name),auth.uid()) returning id into v_id;
  insert into public.repair_shop_members(workspace_id,user_id,email,role)
    values(v_id,auth.uid(),v_email,'owner');
  return v_id;
end;
$$;
revoke all on function public.create_repair_shop_workspace(text) from public;
grant execute on function public.create_repair_shop_workspace(text) to authenticated;

create or replace function public.invite_repair_shop_employee(
  p_email text,p_role text,p_token_hash text,p_expires_at timestamptz
) returns void language plpgsql security definer set search_path=public as $$
declare v_workspace uuid;
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  if p_role not in ('admin','advisor','mechanic') then raise exception 'Invalid employee role.'; end if;
  if length(trim(coalesce(p_email,'')))<5 or position('@' in p_email)=0 then raise exception 'Enter a valid employee email.'; end if;
  if length(coalesce(p_token_hash,''))<>64 then raise exception 'Invalid invitation token.'; end if;
  if p_expires_at<=now() or p_expires_at>now()+interval '8 days' then raise exception 'Invitation expiry must be within the next seven days.'; end if;
  select workspace_id into v_workspace from public.repair_shop_members
    where user_id=auth.uid() and active=true and role in ('owner','admin')
    order by joined_at limit 1;
  if v_workspace is null then raise exception 'Only a shop owner or administrator can invite employees.'; end if;
  insert into public.repair_shop_invites(workspace_id,invited_by,email,role,token_hash,expires_at)
    values(v_workspace,auth.uid(),lower(trim(p_email)),p_role,p_token_hash,p_expires_at);
end;
$$;
revoke all on function public.invite_repair_shop_employee(text,text,text,timestamptz) from public;
grant execute on function public.invite_repair_shop_employee(text,text,text,timestamptz) to authenticated;

create or replace function public.redeem_repair_shop_employee_invite(p_token_hash text)
returns void language plpgsql security definer set search_path=public as $$
declare v_invite public.repair_shop_invites%rowtype;
declare v_email text := lower(trim(coalesce(auth.jwt()->>'email','')));
begin
  if auth.uid() is null or v_email='' then raise exception 'Sign in with the invited employee email first.'; end if;
  select * into v_invite from public.repair_shop_invites
    where token_hash=p_token_hash and redeemed_at is null and expires_at>now()
    for update;
  if not found then raise exception 'Invitation is invalid, expired, or already used.'; end if;
  if lower(trim(v_invite.email))<>v_email then raise exception 'This invitation belongs to a different email address.'; end if;
  if exists(select 1 from public.repair_shop_members where workspace_id=v_invite.workspace_id and user_id=auth.uid() and active=true) then
    raise exception 'This account is already an active member of the shop.';
  end if;
  insert into public.repair_shop_members(workspace_id,user_id,email,role)
    values(v_invite.workspace_id,auth.uid(),v_email,v_invite.role)
    on conflict(workspace_id,user_id) do update set email=excluded.email,role=excluded.role,active=true,joined_at=now();
  update public.repair_shop_invites set redeemed_by=auth.uid(),redeemed_at=now() where id=v_invite.id;
end;
$$;
revoke all on function public.redeem_repair_shop_employee_invite(text) from public;
grant execute on function public.redeem_repair_shop_employee_invite(text) to authenticated;

create or replace function public.get_my_repair_shop_team()
returns table(workspace_id uuid,workspace_name text,member_id uuid,member_user_id uuid,member_email text,member_role text,member_active boolean,invite_email text,invite_role text,invite_expires_at timestamptz,invite_redeemed_at timestamptz)
language sql security definer set search_path=public as $$
  select w.id,w.name,m.id,m.user_id,m.email,m.role,m.active,
    i.email,i.role,i.expires_at,i.redeemed_at
  from public.repair_shop_members mine
  join public.repair_shop_workspaces w on w.id=mine.workspace_id
  join public.repair_shop_members m on m.workspace_id=w.id
  left join public.repair_shop_invites i on i.workspace_id=w.id
  where mine.user_id=auth.uid() and mine.active=true
    and (mine.role in ('owner','admin') or m.user_id=auth.uid())
  order by m.joined_at,i.created_at desc;
$$;
revoke all on function public.get_my_repair_shop_team() from public;
grant execute on function public.get_my_repair_shop_team() to authenticated;
