-- REALITY OS migration 015: construction partner workspaces and owner-controlled property access.
-- VP Construction can test property workflows without receiving blanket access to customer assets.

create table if not exists public.construction_workspaces (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 2 and 160),
  created_by uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
create table if not exists public.construction_members (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.construction_workspaces(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  email text not null,
  role text not null check (role in ('owner','admin','project_manager','field_supervisor','estimator','crew')),
  active boolean not null default true,
  joined_at timestamptz not null default now(),
  unique(workspace_id,user_id)
);
create index if not exists construction_members_user_idx on public.construction_members(user_id,active);

create table if not exists public.construction_invites (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.construction_workspaces(id) on delete cascade,
  invited_by uuid not null references auth.users(id) on delete cascade,
  email text not null,
  role text not null check (role in ('admin','project_manager','field_supervisor','estimator','crew')),
  token_hash text not null unique check (length(token_hash)=64),
  expires_at timestamptz not null,
  redeemed_by uuid references auth.users(id),
  redeemed_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.asset_construction_invites (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  asset_id uuid not null references public.assets(id) on delete cascade,
  contractor_email text not null,
  token_hash text not null unique check (length(token_hash)=64),
  expires_at timestamptz not null,
  redeemed_by uuid references auth.users(id),
  redeemed_at timestamptz,
  created_at timestamptz not null default now()
);
create table if not exists public.asset_construction_access (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  asset_id uuid not null references public.assets(id) on delete cascade,
  contractor_user_id uuid not null references auth.users(id) on delete cascade,
  contractor_email text not null,
  active boolean not null default true,
  granted_at timestamptz not null default now(),
  revoked_at timestamptz,
  unique(asset_id,contractor_user_id)
);
create index if not exists construction_access_contractor_idx on public.asset_construction_access(contractor_user_id,active);

create table if not exists public.construction_project_updates (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  asset_id uuid not null references public.assets(id) on delete cascade,
  submitted_by uuid not null references auth.users(id) on delete cascade,
  company_name text not null,
  update_type text not null check (update_type in ('site_visit','estimate','work_started','progress','inspection','materials','change_order','work_completed','maintenance','other')),
  update_date date not null default current_date,
  title text not null check (length(trim(title)) between 2 and 180),
  details text not null check (length(trim(details)) between 3 and 5000),
  reference_number text,
  created_at timestamptz not null default now()
);
create index if not exists construction_updates_asset_idx on public.construction_project_updates(owner_id,asset_id,update_date desc);

alter table public.construction_workspaces enable row level security;
alter table public.construction_members enable row level security;
alter table public.construction_invites enable row level security;
alter table public.asset_construction_invites enable row level security;
alter table public.asset_construction_access enable row level security;
alter table public.construction_project_updates enable row level security;

drop policy if exists "Construction members view workspace" on public.construction_workspaces;
create policy "Construction members view workspace" on public.construction_workspaces for select to authenticated
using (exists(select 1 from public.construction_members m where m.workspace_id=id and m.user_id=auth.uid() and m.active));
drop policy if exists "Construction members view team" on public.construction_members;
create policy "Construction members view team" on public.construction_members for select to authenticated
using (exists(select 1 from public.construction_members mine where mine.workspace_id=construction_members.workspace_id and mine.user_id=auth.uid() and mine.active));
drop policy if exists "Construction managers view invites" on public.construction_invites;
create policy "Construction managers view invites" on public.construction_invites for select to authenticated
using (exists(select 1 from public.construction_members m where m.workspace_id=construction_invites.workspace_id and m.user_id=auth.uid() and m.active and m.role in ('owner','admin')));
drop policy if exists "Property owners view contractor invites" on public.asset_construction_invites;
create policy "Property owners view contractor invites" on public.asset_construction_invites for select to authenticated using(owner_id=auth.uid());
drop policy if exists "Property owners create contractor invites" on public.asset_construction_invites;
create policy "Property owners create contractor invites" on public.asset_construction_invites for insert to authenticated
with check(owner_id=auth.uid() and redeemed_by is null and redeemed_at is null and exists(select 1 from public.assets a where a.id=asset_id and a.owner_id=auth.uid() and a.asset_type='property'));
drop policy if exists "Owners and contractors view property access" on public.asset_construction_access;
create policy "Owners and contractors view property access" on public.asset_construction_access for select to authenticated using(owner_id=auth.uid() or contractor_user_id=auth.uid());

create or replace function public.create_construction_workspace(p_name text)
returns uuid language plpgsql security definer set search_path=public as $$
declare v_id uuid; declare v_email text:=lower(trim(coalesce(auth.jwt()->>'email','')));
begin
 if auth.uid() is null or v_email='' then raise exception 'Sign in before creating a construction workspace.'; end if;
 if length(trim(coalesce(p_name,'')))<2 then raise exception 'Enter a company name.'; end if;
 if exists(select 1 from public.construction_members where user_id=auth.uid() and active) then raise exception 'This account already belongs to an active construction workspace.'; end if;
 insert into public.construction_workspaces(name,created_by) values(trim(p_name),auth.uid()) returning id into v_id;
 insert into public.construction_members(workspace_id,user_id,email,role) values(v_id,auth.uid(),v_email,'owner');
 return v_id;
end; $$;
revoke all on function public.create_construction_workspace(text) from public;
grant execute on function public.create_construction_workspace(text) to authenticated;

create or replace function public.invite_construction_employee(p_email text,p_role text,p_token_hash text,p_expires_at timestamptz)
returns void language plpgsql security definer set search_path=public as $$
declare v_workspace uuid;
begin
 if auth.uid() is null then raise exception 'Sign in first.'; end if;
 if p_role not in ('admin','project_manager','field_supervisor','estimator','crew') then raise exception 'Invalid construction team role.'; end if;
 if length(trim(coalesce(p_email,'')))<5 or position('@' in p_email)=0 then raise exception 'Enter a valid email.'; end if;
 if length(coalesce(p_token_hash,''))<>64 then raise exception 'Invalid invitation token.'; end if;
 if p_expires_at<=now() or p_expires_at>now()+interval '8 days' then raise exception 'Invitation expiry must be within seven days.'; end if;
 select workspace_id into v_workspace from public.construction_members where user_id=auth.uid() and active and role in ('owner','admin') order by joined_at limit 1;
 if v_workspace is null then raise exception 'Only a company owner or administrator can invite employees.'; end if;
 insert into public.construction_invites(workspace_id,invited_by,email,role,token_hash,expires_at) values(v_workspace,auth.uid(),lower(trim(p_email)),p_role,p_token_hash,p_expires_at);
end; $$;
revoke all on function public.invite_construction_employee(text,text,text,timestamptz) from public;
grant execute on function public.invite_construction_employee(text,text,text,timestamptz) to authenticated;

create or replace function public.redeem_construction_employee_invite(p_token_hash text)
returns void language plpgsql security definer set search_path=public as $$
declare v_invite public.construction_invites%rowtype; declare v_email text:=lower(trim(coalesce(auth.jwt()->>'email','')));
begin
 if auth.uid() is null or v_email='' then raise exception 'Sign in with the invited email first.'; end if;
 select * into v_invite from public.construction_invites where token_hash=p_token_hash and redeemed_at is null and expires_at>now() for update;
 if not found then raise exception 'Invitation is invalid, expired, or already used.'; end if;
 if lower(trim(v_invite.email))<>v_email then raise exception 'This invitation belongs to a different email.'; end if;
 insert into public.construction_members(workspace_id,user_id,email,role) values(v_invite.workspace_id,auth.uid(),v_email,v_invite.role)
 on conflict(workspace_id,user_id) do update set email=excluded.email,role=excluded.role,active=true,joined_at=now();
 update public.construction_invites set redeemed_by=auth.uid(),redeemed_at=now() where id=v_invite.id;
end; $$;
revoke all on function public.redeem_construction_employee_invite(text) from public;
grant execute on function public.redeem_construction_employee_invite(text) to authenticated;

create or replace function public.get_my_construction_team()
returns table(workspace_id uuid,workspace_name text,member_id uuid,member_user_id uuid,member_email text,member_role text,member_active boolean,invite_email text,invite_role text,invite_expires_at timestamptz,invite_redeemed_at timestamptz)
language sql security definer set search_path=public as $$
 select w.id,w.name,m.id,m.user_id,m.email,m.role,m.active,i.email,i.role,i.expires_at,i.redeemed_at
 from public.construction_members mine join public.construction_workspaces w on w.id=mine.workspace_id
 join public.construction_members m on m.workspace_id=w.id left join public.construction_invites i on i.workspace_id=w.id
 where mine.user_id=auth.uid() and mine.active and (mine.role in ('owner','admin') or m.user_id=auth.uid())
 order by m.joined_at,i.created_at desc;
$$;
revoke all on function public.get_my_construction_team() from public;
grant execute on function public.get_my_construction_team() to authenticated;

create or replace function public.redeem_asset_construction_invite(p_token_hash text)
returns void language plpgsql security definer set search_path=public as $$
declare v_invite public.asset_construction_invites%rowtype; declare v_email text:=lower(trim(coalesce(auth.jwt()->>'email','')));
begin
 if auth.uid() is null or v_email='' then raise exception 'Sign in with the invited company email first.'; end if;
 select * into v_invite from public.asset_construction_invites where token_hash=p_token_hash and redeemed_at is null and expires_at>now() for update;
 if not found then raise exception 'Property invitation is invalid, expired, or already used.'; end if;
 if lower(trim(v_invite.contractor_email))<>v_email then raise exception 'This invitation belongs to a different email address.'; end if;
 if not exists(select 1 from public.assets a where a.id=v_invite.asset_id and a.owner_id=v_invite.owner_id and a.asset_type='property') then raise exception 'The property passport is unavailable.'; end if;
 insert into public.asset_construction_access(owner_id,asset_id,contractor_user_id,contractor_email) values(v_invite.owner_id,v_invite.asset_id,auth.uid(),v_email)
 on conflict(asset_id,contractor_user_id) do update set active=true,revoked_at=null,contractor_email=excluded.contractor_email;
 update public.asset_construction_invites set redeemed_by=auth.uid(),redeemed_at=now() where id=v_invite.id;
end; $$;
revoke all on function public.redeem_asset_construction_invite(text) from public;
grant execute on function public.redeem_asset_construction_invite(text) to authenticated;

create or replace function public.user_has_construction_property_access(p_asset_id uuid,p_owner_id uuid,p_user_id uuid)
returns boolean language sql stable security definer set search_path=public as $$
 select exists(select 1 from public.asset_construction_access a where a.asset_id=p_asset_id and a.owner_id=p_owner_id and a.contractor_user_id=p_user_id and a.active)
 or exists(
  select 1 from public.construction_members employee
  join public.construction_members manager on manager.workspace_id=employee.workspace_id and manager.active and manager.role in ('owner','admin')
  join public.asset_construction_access granted on granted.contractor_user_id=manager.user_id and granted.asset_id=p_asset_id and granted.owner_id=p_owner_id and granted.active
  where employee.user_id=p_user_id and employee.active
 );
$$;
revoke all on function public.user_has_construction_property_access(uuid,uuid,uuid) from public;
grant execute on function public.user_has_construction_property_access(uuid,uuid,uuid) to authenticated;

drop policy if exists "Owners and authorized contractors read construction updates" on public.construction_project_updates;
create policy "Owners and authorized contractors read construction updates" on public.construction_project_updates for select to authenticated
using(owner_id=auth.uid() or public.user_has_construction_property_access(asset_id,owner_id,auth.uid()));
drop policy if exists "Owners and authorized contractors add construction updates" on public.construction_project_updates;
create policy "Owners and authorized contractors add construction updates" on public.construction_project_updates for insert to authenticated
with check(
 submitted_by=auth.uid() and exists(select 1 from public.assets a where a.id=asset_id and a.owner_id=construction_project_updates.owner_id and a.asset_type='property')
 and (owner_id=auth.uid() or public.user_has_construction_property_access(asset_id,owner_id,auth.uid()))
);
grant select,insert on public.construction_project_updates to authenticated;
grant select,insert on public.asset_construction_invites to authenticated;
grant select on public.asset_construction_access to authenticated;

create or replace function public.get_my_construction_properties()
returns table(asset_id uuid,asset_name text,owner_id uuid,access_granted_at timestamptz,company_name text)
language sql security definer set search_path=public as $$
 select distinct a.id,a.name,access.owner_id,access.granted_at,w.name
 from public.asset_construction_access access join public.assets a on a.id=access.asset_id
 join public.construction_members manager on manager.user_id=access.contractor_user_id and manager.active and manager.role in ('owner','admin')
 join public.construction_workspaces w on w.id=manager.workspace_id
 join public.construction_members employee on employee.workspace_id=w.id and employee.user_id=auth.uid() and employee.active
 where access.active and a.asset_type='property'
 union
 select a.id,a.name,direct.owner_id,direct.granted_at,'Direct property authorization'
 from public.asset_construction_access direct join public.assets a on a.id=direct.asset_id
 where direct.contractor_user_id=auth.uid() and direct.active and a.asset_type='property'
 order by 4 desc;
$$;
revoke all on function public.get_my_construction_properties() from public;
grant execute on function public.get_my_construction_properties() to authenticated;

create or replace function public.set_construction_member_active(p_member_id uuid,p_active boolean)
returns void language plpgsql security definer set search_path=public as $$
declare v_workspace uuid; declare v_actor_role text; declare v_target public.construction_members%rowtype;
begin
 if auth.uid() is null or p_active is null then raise exception 'Sign in and choose a membership status.'; end if;
 select workspace_id,role into v_workspace,v_actor_role from public.construction_members where user_id=auth.uid() and active and role in ('owner','admin') order by joined_at limit 1;
 if v_workspace is null then raise exception 'Only a company owner or administrator can manage the team.'; end if;
 select * into v_target from public.construction_members where id=p_member_id and workspace_id=v_workspace for update;
 if not found then raise exception 'Team member not found.'; end if;
 if v_target.role='owner' or v_target.user_id=auth.uid() then raise exception 'The owner cannot be deactivated here and you cannot change your own access.'; end if;
 if v_actor_role='admin' and v_target.role='admin' then raise exception 'Only the company owner can change another administrator.'; end if;
 update public.construction_members set active=p_active where id=p_member_id;
end; $$;
revoke all on function public.set_construction_member_active(uuid,boolean) from public;
grant execute on function public.set_construction_member_active(uuid,boolean) to authenticated;
