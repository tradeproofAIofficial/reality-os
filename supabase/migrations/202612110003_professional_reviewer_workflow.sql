-- REALITY OS migration 007: controlled independent reviewer workflow.
-- Reviewer accounts are provisioned by trusted administrators/service-role tooling only.
create table if not exists public.professional_reviewer_accounts (
  user_id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null check (length(trim(display_name)) between 2 and 160),
  organization_name text not null check (length(trim(organization_name)) between 2 and 180),
  credential_summary text,
  active boolean not null default false,
  approved_at timestamptz,
  approved_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  constraint reviewer_approval_consistency check (
    (active = false) or (approved_at is not null and approved_by is not null)
  )
);

create table if not exists public.professional_attestation_reviews (
  id uuid primary key default gen_random_uuid(),
  attestation_id uuid not null references public.professional_attestations(id) on delete cascade,
  reviewer_user_id uuid not null references auth.users(id),
  previous_status text not null,
  new_status text not null check (new_status in ('under_review','verified','rejected','revoked')),
  reviewer_notes text,
  created_at timestamptz not null default now()
);
create index if not exists professional_attestation_reviews_record_idx
  on public.professional_attestation_reviews(attestation_id, created_at desc);
create index if not exists professional_attestation_reviews_reviewer_idx
  on public.professional_attestation_reviews(reviewer_user_id, created_at desc);

alter table public.professional_reviewer_accounts enable row level security;
alter table public.professional_attestation_reviews enable row level security;
drop policy if exists "Reviewers can read their own reviewer profile" on public.professional_reviewer_accounts;
create policy "Reviewers can read their own reviewer profile" on public.professional_reviewer_accounts
for select to authenticated using (user_id = auth.uid());

drop policy if exists "Owners and involved reviewers can read review history" on public.professional_attestation_reviews;
create policy "Owners and involved reviewers can read review history" on public.professional_attestation_reviews
for select to authenticated using (
  reviewer_user_id = auth.uid()
  or exists (
    select 1 from public.professional_attestations a
    where a.id = attestation_id and a.owner_id = auth.uid()
  )
);

drop policy if exists "Active reviewers can read submitted attestation queue" on public.professional_attestations;
create policy "Active reviewers can read submitted attestation queue" on public.professional_attestations
for select to authenticated using (
  exists (
    select 1 from public.professional_reviewer_accounts r
    where r.user_id = auth.uid() and r.active = true
  )
);

create or replace function public.review_professional_attestation(
  p_attestation_id uuid,
  p_new_status text,
  p_reviewer_notes text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_reviewer uuid := auth.uid();
  v_owner uuid;
  v_previous text;
begin
  if v_reviewer is null then
    raise exception 'Authentication required.';
  end if;
  if p_new_status not in ('under_review','verified','rejected','revoked') then
    raise exception 'Unsupported review outcome.';
  end if;
  if not exists (
    select 1 from public.professional_reviewer_accounts
    where user_id = v_reviewer and active = true
  ) then
    raise exception 'This account is not authorized to review professional attestations.';
  end if;

  select owner_id, status into v_owner, v_previous
  from public.professional_attestations
  where id = p_attestation_id
  for update;

  if not found then
    raise exception 'Attestation not found.';
  end if;
  if v_owner = v_reviewer then
    raise exception 'A reviewer cannot review their own submission.';
  end if;
  if v_previous not in ('submitted','under_review','verified') then
    raise exception 'This attestation is not in a reviewable state.';
  end if;
  if p_new_status = 'revoked' and v_previous <> 'verified' then
    raise exception 'Only a previously verified attestation can be revoked.';
  end if;
  if p_new_status in ('under_review','verified','rejected') and v_previous = 'verified' then
    raise exception 'A verified attestation can only be revoked.';
  end if;

  update public.professional_attestations
  set status = p_new_status,
      reviewer_user_id = v_reviewer,
      reviewed_at = now(),
      reviewer_notes = nullif(trim(coalesce(p_reviewer_notes, '')), '')
  where id = p_attestation_id;

  insert into public.professional_attestation_reviews (
    attestation_id, reviewer_user_id, previous_status, new_status, reviewer_notes
  ) values (
    p_attestation_id, v_reviewer, v_previous, p_new_status,
    nullif(trim(coalesce(p_reviewer_notes, '')), '')
  );
end;
$$;

revoke all on function public.review_professional_attestation(uuid, text, text) from public;
grant execute on function public.review_professional_attestation(uuid, text, text) to authenticated;
grant select on public.professional_reviewer_accounts to authenticated;
grant select on public.professional_attestation_reviews to authenticated;

-- Active reviewers may read only documents attached to records in their review queue.
drop policy if exists "Active reviewers can read attestation documents" on storage.objects;
create policy "Active reviewers can read attestation documents" on storage.objects
for select to authenticated using (
  bucket_id = 'professional-attestations'
  and exists (
    select 1 from public.professional_attestations a
    join public.professional_reviewer_accounts r on r.user_id = auth.uid() and r.active = true
    where a.supporting_document_path = name
  )
);
