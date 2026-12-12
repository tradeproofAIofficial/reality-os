-- Correct partner workspace SELECT policies so active members can read
-- the workspace row identified by their membership's workspace_id.

drop policy if exists "Construction members view workspace" on public.construction_workspaces;
create policy "Construction members view workspace"
on public.construction_workspaces
for select to authenticated
using (
  exists (
    select 1
    from public.construction_members m
    where m.workspace_id = construction_workspaces.id
      and m.user_id = (select auth.uid())
      and m.active = true
  )
);

drop policy if exists "Shop members view their workspace" on public.repair_shop_workspaces;
create policy "Shop members view their workspace"
on public.repair_shop_workspaces
for select to authenticated
using (
  exists (
    select 1
    from public.repair_shop_members m
    where m.workspace_id = repair_shop_workspaces.id
      and m.user_id = (select auth.uid())
      and m.active = true
  )
);
