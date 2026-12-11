-- REALITY OS migration 017: secure evidence attachments for construction project updates.
-- Private bucket; access follows the same owner-controlled property permissions as project updates.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('construction-evidence','construction-evidence',false,15728640,
  array['image/jpeg','image/png','image/webp','application/pdf'])
on conflict (id) do update set public=false,file_size_limit=15728640,allowed_mime_types=excluded.allowed_mime_types;

create table if not exists public.construction_project_evidence (
  id uuid primary key default gen_random_uuid(),
  update_id uuid not null references public.construction_project_updates(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  asset_id uuid not null references public.assets(id) on delete cascade,
  uploaded_by uuid not null references auth.users(id) on delete cascade,
  object_path text not null unique,
  file_name text not null check (length(trim(file_name)) between 1 and 255),
  mime_type text not null check (mime_type in ('image/jpeg','image/png','image/webp','application/pdf')),
  file_size bigint not null check (file_size > 0 and file_size <= 15728620),
  evidence_type text not null check (evidence_type in ('before','after','document','general')),
  caption text check (caption is null or length(caption) <= 500),
  created_at timestamptz not null default now()
);
create index if not exists construction_evidence_update_idx on public.construction_project_evidence(update_id,created_at);
alter table public.construction_project_evidence enable row level security;

drop policy if exists "Owners and authorized contractors read construction evidence" on public.construction_project_evidence;
create policy "Owners and authorized contractors read construction evidence"
on public.construction_project_evidence for select to authenticated
using (owner_id=auth.uid() or public.user_has_construction_property_access(asset_id,owner_id,auth.uid()));

drop policy if exists "Authorized contractors attach construction evidence" on public.construction_project_evidence;
create policy "Authorized contractors attach construction evidence"
on public.construction_project_evidence for insert to authenticated
with check (
 uploaded_by=auth.uid()
 and exists (
   select 1 from public.construction_project_updates u
   where u.id=construction_project_evidence.update_id
     and u.asset_id=construction_project_evidence.asset_id
     and u.owner_id=construction_project_evidence.owner_id
     and u.submitted_by=auth.uid()
 )
 and (owner_id=auth.uid() or public.user_has_construction_property_access(asset_id,owner_id,auth.uid()))
);
grant select,insert on public.construction_project_evidence to authenticated;

drop policy if exists "Authorized users upload construction evidence files" on storage.objects;
create policy "Authorized users upload construction evidence files"
on storage.objects for insert to authenticated
with check (
 bucket_id='construction-evidence'
 and exists (
   select 1 from public.construction_project_updates u
   where u.id::text=(storage.foldername(name))[2]
     and u.asset_id::text=(storage.foldername(name))[1]
     and u.submitted_by=auth.uid()
     and (u.owner_id=auth.uid() or public.user_has_construction_property_access(u.asset_id,u.owner_id,auth.uid()))
 )
);

drop policy if exists "Owners and authorized users read construction evidence files" on storage.objects;
create policy "Owners and authorized users read construction evidence files"
on storage.objects for select to authenticated
using (
 bucket_id='construction-evidence'
 and exists (
   select 1 from public.construction_project_evidence e
   where e.object_path=name
     and (e.owner_id=auth.uid() or public.user_has_construction_property_access(e.asset_id,e.owner_id,auth.uid()))
 )
);
