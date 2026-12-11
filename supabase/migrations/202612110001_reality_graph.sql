-- REALITY OS migration 005: private, owner-scoped Reality Graph links.
create table if not exists public.reality_links (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  from_asset_id uuid not null references public.assets(id) on delete cascade,
  to_asset_id uuid not null references public.assets(id) on delete cascade,
  relationship_type text not null check (relationship_type in (
    'contains','part_of','located_at','installed_in','connected_to','maintained_by','related_to'
  )),
  notes text,
  created_at timestamptz not null default now(),
  constraint reality_links_not_self check (from_asset_id <> to_asset_id),
  constraint reality_links_unique unique (owner_id, from_asset_id, to_asset_id, relationship_type)
);

create index if not exists reality_links_from_asset_idx on public.reality_links(owner_id, from_asset_id);
create index if not exists reality_links_to_asset_idx on public.reality_links(owner_id, to_asset_id);

create or replace function public.validate_reality_link_assets()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  from_owner uuid;
  to_owner uuid;
begin
  select owner_id into from_owner from public.assets where id = new.from_asset_id;
  select owner_id into to_owner from public.assets where id = new.to_asset_id;
  if from_owner is null or to_owner is null
     or from_owner <> new.owner_id or to_owner <> new.owner_id then
    raise exception 'Both linked passports must belong to your account.';
  end if;
  return new;
end;
$$;

drop trigger if exists reality_links_validate_assets on public.reality_links;
create trigger reality_links_validate_assets
before insert or update of owner_id, from_asset_id, to_asset_id
on public.reality_links
for each row execute function public.validate_reality_link_assets();

alter table public.reality_links enable row level security;
drop policy if exists "Owners can read their reality links" on public.reality_links;
create policy "Owners can read their reality links" on public.reality_links
for select to authenticated using (owner_id = auth.uid());
drop policy if exists "Owners can create their reality links" on public.reality_links;
create policy "Owners can create their reality links" on public.reality_links
for insert to authenticated with check (owner_id = auth.uid());
drop policy if exists "Owners can update their reality links" on public.reality_links;
create policy "Owners can update their reality links" on public.reality_links
for update to authenticated using (owner_id = auth.uid()) with check (owner_id = auth.uid());
drop policy if exists "Owners can delete their reality links" on public.reality_links;
create policy "Owners can delete their reality links" on public.reality_links
for delete to authenticated using (owner_id = auth.uid());

grant select, insert, update, delete on public.reality_links to authenticated;
