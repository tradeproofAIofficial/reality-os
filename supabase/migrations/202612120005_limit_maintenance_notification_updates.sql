-- REALITY OS migration 023: allow owners to mark notifications read without editing their content.
revoke update on table public.property_maintenance_notifications from authenticated;
grant update (read_at) on table public.property_maintenance_notifications to authenticated;
