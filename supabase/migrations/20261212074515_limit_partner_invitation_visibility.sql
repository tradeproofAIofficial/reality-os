-- Restrict invite metadata to active workspace owners and administrators.
-- Regular employees may see their own membership row, but not other invitees.
create or replace function public.get_my_construction_team()
returns table(
 workspace_id uuid, workspace_name text, member_id uuid, member_user_id uuid,
 member_email text, member_role text, member_active boolean,
 invite_email text, invite_role text, invite_expires_at timestamptz, invite_redeemed_at timestamptz
)
language sql
security definer
set search_path = public
as $function$
 select w.id,w.name,m.id,m.user_id,m.email,m.role,m.active,
        i.email,i.role,i.expires_at,i.redeemed_at
 from public.construction_members mine
 join public.construction_workspaces w on w.id=mine.workspace_id
 join public.construction_members m on m.workspace_id=w.id
 left join public.construction_invites i
   on i.workspace_id=w.id
  and mine.role in ('owner','admin')
 where mine.user_id=(select auth.uid())
   and mine.active
   and (mine.role in ('owner','admin') or m.user_id=(select auth.uid()))
 order by m.joined_at,i.created_at desc;
$function$;

create or replace function public.get_my_repair_shop_team()
returns table(
 workspace_id uuid, workspace_name text, member_id uuid, member_user_id uuid,
 member_email text, member_role text, member_active boolean,
 invite_email text, invite_role text, invite_expires_at timestamptz, invite_redeemed_at timestamptz
)
language sql
security definer
set search_path = public
as $function$
 select w.id,w.name,m.id,m.user_id,m.email,m.role,m.active,
        i.email,i.role,i.expires_at,i.redeemed_at
 from public.repair_shop_members mine
 join public.repair_shop_workspaces w on w.id=mine.workspace_id
 join public.repair_shop_members m on m.workspace_id=w.id
 left join public.repair_shop_invites i
   on i.workspace_id=w.id
  and mine.role in ('owner','admin')
 where mine.user_id=(select auth.uid())
   and mine.active=true
   and (mine.role in ('owner','admin') or m.user_id=(select auth.uid()))
 order by m.joined_at,i.created_at desc;
$function$;
