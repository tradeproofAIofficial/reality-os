-- REALITY OS migration 018: owner-visible construction milestones.
-- Milestones are scoped to a property and inherit the same owner-controlled access boundary.

create table if not exists public.construction_milestones (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  asset_id uuid not null references public.assets(id) on delete cascade,
  created_by uuid not null references auth.users(id) on delete cascade,
  company_name text not null,
  title text not null check (length(trim(title)) between 2 and 180),
  description text check (description is null or length(description) <= 3000),
  status text not null default 'planned' check (status in ('planned','in_progress','delayed','completed','cancelled')),
  due_date date,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint construction_milestone_completion_consistency check (
    (status = 'completed' and completed_at is not null)
    or (status <> 'completed' and completed_at is null)
  )
);

create index if not exists construction_milestones_asset_due_idx
  on public.construction_milestones(owner_id, asset_id, due_date, created_at desc);

alter table public.construction_milestones enable row level security;

drop policy if exists "Owners and authorized contractors read construction milestones" on public.construction_milestones;
create policy "Owners and authorized contractors read construction milestones"
on public.construction_milestones for select to authenticated
using (owner_id = auth.uid() or public.user_has_construction_property_access(asset_id, owner_id, auth.uid()));

drop policy if exists "Authorized users create construction milestones" on public.construction_milestones;
create policy "Authorized users create construction milestones"
on public.construction_milestones for insert to authenticated
with check (
  created_by = auth.uid()
  and exists (
    select 1 from public.assets a
    where a.id = asset_id and a.owner_id = construction_milestones.owner_id and a.asset_type = 'property'
  )
  and (owner_id = auth.uid() or public.user_has_construction_property_access(asset_id, owner_id, auth.uid()))
);

drop policy if exists "Authorized users update construction milestones" on public.construction_milestones;
create policy "Authorized users update construction milestones"
on public.construction_milestones for update to authenticated
using (
  owner_id = auth.uid()
  or (created_by = auth.uid() and public.user_has_construction_property_access(asset_id, owner_id, auth.uid()))
)
with check (
  owner_id = auth.uid()
  or (created_by = auth.uid() and public.user_has_construction_property_access(asset_id, owner_id, auth.uid()))
);

grant select, insert, update on public.construction_milestones to authenticated;

create or replace function public.touch_construction_milestone_updated_at()
returns trigger language plpgsql set search_path=public as $$
begin
  new.updated_at = now();
  if new.status = 'completed' and old.status <> 'completed' then
    new.completed_at = coalesce(new.completed_at, now());
  elsif new.status <> 'completed' then
    new.completed_at = null;
  end if;
  return new;
end;
$$;

drop trigger if exists construction_milestone_updated_at on public.construction_milestones;
create trigger construction_milestone_updated_at
before update on public.construction_milestones
for each row execute function public.touch_construction_milestone_updated_at();
