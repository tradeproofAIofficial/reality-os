-- REALITY OS migration 024: restrict private evidence bucket policies to signed-in owners.
drop policy if exists reality_evidence_insert_own on storage.objects;
create policy reality_evidence_insert_own on storage.objects
for insert to authenticated
with check (
  bucket_id = 'reality-evidence'
  and (storage.foldername(name))[1] = (select auth.uid())::text
);

drop policy if exists reality_evidence_select_own on storage.objects;
create policy reality_evidence_select_own on storage.objects
for select to authenticated
using (
  bucket_id = 'reality-evidence'
  and (storage.foldername(name))[1] = (select auth.uid())::text
);
