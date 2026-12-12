-- REALITY OS migration 019: recurring property maintenance schedules and completion history.
create table if not exists public.property_maintenance_tasks (
 id uuid primary key default gen_random_uuid(), owner_id uuid not null references auth.users(id) on delete cascade,
 asset_id uuid not null references public.assets(id) on delete cascade, created_by uuid not null references auth.users(id) on delete cascade,
 company_name text not null default 'Property Owner', title text not null check(length(trim(title)) between 2 and 180),
 description text check(description is null or length(description)<=3000),
 frequency_interval integer check(frequency_interval is null or frequency_interval between 1 and 120),
 frequency_unit text check(frequency_unit is null or frequency_unit in ('days','weeks','months','years')),
 next_due_date date not null, last_completed_at timestamptz, active boolean not null default true,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 constraint maintenance_frequency_pair check ((frequency_interval is null and frequency_unit is null) or (frequency_interval is not null and frequency_unit is not null))
);
create index if not exists property_maintenance_due_idx on public.property_maintenance_tasks(owner_id,asset_id,active,next_due_date);
create table if not exists public.property_maintenance_logs (
 id uuid primary key default gen_random_uuid(), task_id uuid not null references public.property_maintenance_tasks(id) on delete cascade,
 owner_id uuid not null references auth.users(id) on delete cascade, asset_id uuid not null references public.assets(id) on delete cascade,
 completed_by uuid not null references auth.users(id) on delete cascade, company_name text not null, task_title text not null,
 completed_at timestamptz not null default now(), notes text check(notes is null or length(notes)<=3000)
);
create index if not exists property_maintenance_logs_asset_idx on public.property_maintenance_logs(owner_id,asset_id,completed_at desc);
alter table public.property_maintenance_tasks enable row level security;
alter table public.property_maintenance_logs enable row level security;
drop policy if exists "Owners and authorized contractors read maintenance tasks" on public.property_maintenance_tasks;
create policy "Owners and authorized contractors read maintenance tasks" on public.property_maintenance_tasks for select to authenticated
using(owner_id=auth.uid() or public.user_has_construction_property_access(asset_id,owner_id,auth.uid()));
drop policy if exists "Authorized users create maintenance tasks" on public.property_maintenance_tasks;
create policy "Authorized users create maintenance tasks" on public.property_maintenance_tasks for insert to authenticated with check(
 created_by=auth.uid()
 and exists(select 1 from public.assets a where a.id=asset_id and a.owner_id=property_maintenance_tasks.owner_id and a.asset_type='property')
 and (owner_id=auth.uid() or public.user_has_construction_property_access(asset_id,owner_id,auth.uid()))
);
drop policy if exists "Owners or task creators update maintenance tasks" on public.property_maintenance_tasks;
create policy "Owners or task creators update maintenance tasks" on public.property_maintenance_tasks for update to authenticated
using(owner_id=auth.uid() or (created_by=auth.uid() and public.user_has_construction_property_access(asset_id,owner_id,auth.uid())))
with check(owner_id=auth.uid() or (created_by=auth.uid() and public.user_has_construction_property_access(asset_id,owner_id,auth.uid())));
drop policy if exists "Owners and authorized contractors read maintenance logs" on public.property_maintenance_logs;
create policy "Owners and authorized contractors read maintenance logs" on public.property_maintenance_logs for select to authenticated
using(owner_id=auth.uid() or public.user_has_construction_property_access(asset_id,owner_id,auth.uid()));
grant select,insert,update on public.property_maintenance_tasks to authenticated;
grant select on public.property_maintenance_logs to authenticated;
create or replace function public.complete_property_maintenance_task(p_task_id uuid,p_notes text default null)
returns jsonb language plpgsql security definer set search_path=public as $$
declare v_task public.property_maintenance_tasks%rowtype; v_next date;
begin
 select * into v_task from public.property_maintenance_tasks where id=p_task_id for update;
 if not found then raise exception 'Maintenance task not found.'; end if;
 if not (v_task.owner_id=auth.uid() or public.user_has_construction_property_access(v_task.asset_id,v_task.owner_id,auth.uid())) then
  raise exception 'You are not authorized to update this property maintenance task.';
 end if;
 insert into public.property_maintenance_logs(task_id,owner_id,asset_id,completed_by,company_name,task_title,notes)
 values(v_task.id,v_task.owner_id,v_task.asset_id,auth.uid(),v_task.company_name,v_task.title,nullif(left(trim(coalesce(p_notes,'')),3000),''));
 if v_task.frequency_interval is null then
  update public.property_maintenance_tasks set active=false,last_completed_at=now(),updated_at=now() where id=v_task.id;
  v_next:=null;
 else
  v_next:=greatest(v_task.next_due_date,current_date)+case v_task.frequency_unit
   when 'days' then make_interval(days=>v_task.frequency_interval)
   when 'weeks' then make_interval(days=>v_task.frequency_interval*7)
   when 'months' then make_interval(months=>v_task.frequency_interval)
   when 'years' then make_interval(years=>v_task.frequency_interval) end;
  update public.property_maintenance_tasks set next_due_date=v_next,last_completed_at=now(),updated_at=now() where id=v_task.id;
 end if;
 return jsonb_build_object('success',true,'next_due_date',v_next);
end; $$;
revoke all on function public.complete_property_maintenance_task(uuid,text) from public;
grant execute on function public.complete_property_maintenance_task(uuid,text) to authenticated;
create or replace function public.touch_property_maintenance_updated_at()
returns trigger language plpgsql set search_path=public as $$ begin new.updated_at=now(); return new; end; $$;
drop trigger if exists property_maintenance_updated_at on public.property_maintenance_tasks;
create trigger property_maintenance_updated_at before update on public.property_maintenance_tasks for each row execute function public.touch_property_maintenance_updated_at();
