-- Optional repair-provider details for vehicle service history.
alter table public.automotive_service_records
  add column if not exists shop_name text,
  add column if not exists technician_name text,
  add column if not exists invoice_reference text,
  add column if not exists total_cost numeric(10,2)
    check (total_cost is null or total_cost >= 0);

-- Keep service-record updates limited to vehicles owned by the signed-in user.
drop policy if exists "automotive_service_records_update_own" on public.automotive_service_records;
create policy "automotive_service_records_update_own"
  on public.automotive_service_records for update to authenticated
  using (
    auth.uid() = owner_id
    and exists (
      select 1 from public.assets
      where assets.id = automotive_service_records.asset_id
        and assets.owner_id = auth.uid()
        and assets.asset_type = 'vehicle'
    )
  )
  with check (
    auth.uid() = owner_id
    and exists (
      select 1 from public.assets
      where assets.id = automotive_service_records.asset_id
        and assets.owner_id = auth.uid()
        and assets.asset_type = 'vehicle'
    )
  );
