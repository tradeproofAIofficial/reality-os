-- Structured service and repair history for vehicle Reality Passports.
create table if not exists public.automotive_service_records (
  id uuid primary key default gen_random_uuid(),
  asset_id uuid not null references public.assets(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  service_date date not null default current_date,
  odometer_miles integer check (odometer_miles is null or odometer_miles >= 0),
  service_type text not null check (length(trim(service_type)) > 0),
  parts text,
  labor_notes text,
  created_at timestamptz not null default now()
);

create index if not exists automotive_service_records_asset_date_idx
  on public.automotive_service_records(asset_id, service_date desc);

alter table public.automotive_service_records enable row level security;

drop policy if exists "automotive_service_records_select_own" on public.automotive_service_records;
create policy "automotive_service_records_select_own"
  on public.automotive_service_records for select to authenticated
  using (auth.uid() = owner_id);

drop policy if exists "automotive_service_records_insert_own" on public.automotive_service_records;
create policy "automotive_service_records_insert_own"
  on public.automotive_service_records for insert to authenticated
  with check (
    auth.uid() = owner_id
    and exists (
      select 1 from public.assets
      where assets.id = automotive_service_records.asset_id
        and assets.owner_id = auth.uid()
        and assets.asset_type = 'vehicle'
    )
  );

drop policy if exists "automotive_service_records_update_own" on public.automotive_service_records;
create policy "automotive_service_records_update_own"
  on public.automotive_service_records for update to authenticated
  using (auth.uid() = owner_id)
  with check (auth.uid() = owner_id);

drop policy if exists "automotive_service_records_delete_own" on public.automotive_service_records;
create policy "automotive_service_records_delete_own"
  on public.automotive_service_records for delete to authenticated
  using (auth.uid() = owner_id);

revoke all on public.automotive_service_records from anon;
grant select, insert, update, delete on public.automotive_service_records to authenticated;
