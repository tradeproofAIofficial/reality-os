-- REALITY OS migration 008: require documented rationale for final reviewer decisions.
-- This is enforced in the database, not only in the reviewer interface.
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
  v_notes text := nullif(trim(coalesce(p_reviewer_notes, '')), '');
begin
  if v_reviewer is null then
    raise exception 'Authentication required.';
  end if;
  if p_new_status not in ('under_review','verified','rejected','revoked') then
    raise exception 'Unsupported review outcome.';
  end if;
  if p_new_status in ('verified','rejected','revoked')
     and (v_notes is null or length(v_notes) < 20) then
    raise exception 'A final decision requires at least 20 characters documenting the evidence reviewed, limitations, and rationale.';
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
      reviewer_notes = v_notes
  where id = p_attestation_id;

  insert into public.professional_attestation_reviews (
    attestation_id, reviewer_user_id, previous_status, new_status, reviewer_notes
  ) values (
    p_attestation_id, v_reviewer, v_previous, p_new_status, v_notes
  );
end;
$$;

revoke all on function public.review_professional_attestation(uuid, text, text) from public;
grant execute on function public.review_professional_attestation(uuid, text, text) to authenticated;
