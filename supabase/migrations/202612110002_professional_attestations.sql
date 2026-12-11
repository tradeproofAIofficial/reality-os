-- REALITY OS migration 006: owner-submitted professional verification requests.
-- A submitted claim is NOT independently verified. Status changes require a trusted
-- verifier workflow that is intentionally not exposed to ordinary account owners.
create table if not exists public.professional_attestations (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  asset_id uuid not null references public.assets(id) on delete cascade,
  verifier_name text not null check (length(trim(verifier_name)) between 2 and 160),
  organization_name text not null check (length(trim(organization_name)) between 2 and 180),
  credential_type text not null check (length(trim(credential_type)) between 2 and 120),
  credential_id text,
  jurisdiction text,
  inspection_date date not null,
  scope text not null check (length(trim(scope)) between 5 and 2000),
  findings text,
  supporting_document_path text,
  status text not null default 'submitted'
    check (status in ('submitted','under_review','verified','rejected','revoked')),
  submitted_at timestamptz not null default now(),
  reviewed_at timestamptz,
  reviewer_user_id uuid references auth.users(id),
  reviewer_notes text,
  constraint professional_attestations_owner_asset unique (id, owner_id)
);
create index if not exists professional_attestations_asset_idx
  on public.professional_attestations(owner_id, asset_id, submitted_at desc);

create or replace function public.validate_professional_attestation_asset()
returns trigger language plpgsql security definer set search_path = public as $$
declare asset_owner uuid;
begin
  select owner_id into asset_owner from public.assets where id = new.asset_id;
  if asset_owner is null or asset_owner <> new.owner_id then
    raise exception 'The selected passport must belong to your account.';
  end if;
  return new;
end;
$$;
drop trigger if exists professional_attestations_validate_asset on public.professional_attestations;
create trigger professional_attestations_validate_asset
before insert or update of owner_id, asset_id on public.professional_attestations
for each row execute function public.validate_professional_attestation_asset();

alter table public.professional_attestations enable row level security;
drop policy if exists "Owners can read submitted attestations" on public.professional_attestations;
create policy "Owners can read submitted attestations" on public.professional_attestations
for select to authenticated using (owner_id = auth.uid());
drop policy if exists "Owners can submit attestations" on public.professional_attestations;
create policy "Owners can submit attestations" on public.professional_attestations
for insert to authenticated with check (owner_id = auth.uid() and status = 'submitted'
  and reviewer_user_id is null and reviewed_at is null and reviewer_notes is null);
revoke update, delete on public.professional_attestations from authenticated;
grant select, insert on public.professional_attestations to authenticated;
