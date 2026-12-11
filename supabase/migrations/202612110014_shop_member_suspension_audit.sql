-- REALITY OS: employee suspension and shop access audit trail.
create table if not exists public.repair_shop_member_audit (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.repair_shop_workspaces(id) on delete cascade,
  actor_user_id uuid not null references auth.users(id) on delete cascade,
  actor_email text not null,
  target_user_id uuid not null references auth.users(id) on delete cascade,
  target_email text not null,
  action text not null check (action in ('member_activated','member_deactivated')),
  target_role text not null,
  created_at timestamptz not null default now()
);
create index if not exists repair_shop_member_audit_workspace_created_idx
  on public.repair_shop_member_audit(workspace_id,created_at desc);

alter table public.repair_shop_member_audit enable row level security;
drop policy if exists "Shop managers view membership audit" on public.repair_shop_member_audit;
create policy "Shop managers view membership audit"
on public.repair_shop_member_audit for select to authenticated
using (
  exists (
    select 1 from public.repair_shop_members m
    where m.workspace_id=repair_shop_member_audit.workspace_id
      and m.user_id=auth.uid() and m.active=true
      and m.role in ('owner','admin')
  )
);

create or replace function public.set_repair_shop_member_active(
  p_member_id uuid,p_active boolean
) returns void
language plpgsql security definer set search_path=public as $$
declare
  v_workspace uuid;
  v_actor_role text;
  v_target public.repair_shop_members%rowtype;
  v_actor_email text := lower(trim(coalesce(auth.jwt()->>'email','')));
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  if p_active is null then raise exception 'Choose an employee status.'; end if;

  select workspace_id,role into v_workspace,v_actor_role
  from public.repair_shop_members
  where user_id=auth.uid() and active=true and role in ('owner','admin')
  order by joined_at limit 1;
  if v_workspace is null then raise exception 'Only a shop owner or administrator can manage employees.'; end if;

  select * into v_target from public.repair_shop_members
  where id=p_member_id and workspace_id=v_workspace
  for update;
  if not found then raise exception 'Employee was not found in this shop workspace.'; end if;
  if v_target.role='owner' then raise exception 'The shop owner cannot be deactivated here.'; end if;
  if v_target.user_id=auth.uid() then raise exception 'You cannot change your own membership status.'; end if;
  if v_actor_role='admin' and v_target.role='admin' then
    raise exception 'Only the shop owner can change another administrator.';
  end if;
  if v_target.active=p_active then return; end if;

  update public.repair_shop_members set active=p_active where id=p_member_id;
  insert into public.repair_shop_member_audit(
    workspace_id,actor_user_id,actor_email,target_user_id,target_email,action,target_role
  ) values (
    v_workspace,auth.uid(),v_actor_email,v_target.user_id,v_target.email,
    case when p_active then 'member_activated' else 'member_deactivated' end,
    v_target.role
  );
end;
$$;
revoke all on function public.set_repair_shop_member_active(uuid,boolean) from public;
grant execute on function public.set_repair_shop_member_active(uuid,boolean) to authenticated;
