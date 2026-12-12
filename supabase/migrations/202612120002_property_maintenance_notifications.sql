-- REALITY OS migration 020: owner-facing in-app maintenance reminders.
create table if not exists public.property_maintenance_notifications (
 id uuid primary key default gen_random_uuid(),
 owner_id uuid not null references auth.users(id) on delete cascade,
 asset_id uuid not null references public.assets(id) on delete cascade,
 task_id uuid not null references public.property_maintenance_tasks(id) on delete cascade,
 due_date date not null,
 title text not null,
 body text not null,
 read_at timestamptz,
 created_at timestamptz not null default now(),
 constraint property_maintenance_notification_once unique(task_id,due_date,owner_id)
);
create index if not exists property_maintenance_notifications_owner_idx
 on public.property_maintenance_notifications(owner_id,read_at,created_at desc);
alter table public.property_maintenance_notifications enable row level security;
drop policy if exists "Owners read their maintenance notifications" on public.property_maintenance_notifications;
create policy "Owners read their maintenance notifications" on public.property_maintenance_notifications
 for select to authenticated using(owner_id=auth.uid());
drop policy if exists "Owners mark their maintenance notifications read" on public.property_maintenance_notifications;
create policy "Owners mark their maintenance notifications read" on public.property_maintenance_notifications
 for update to authenticated using(owner_id=auth.uid()) with check(owner_id=auth.uid());
grant select,update on public.property_maintenance_notifications to authenticated;
