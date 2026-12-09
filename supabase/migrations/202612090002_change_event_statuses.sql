-- REALITY OS migration 002: align change-event statuses with the app.
-- The original MVP constraint omitted two statuses already written by the UI.
alter table public.change_events
  drop constraint if exists change_events_status_check;

alter table public.change_events
  add constraint change_events_status_check
  check (status in (
    'ai_suggested',
    'user_confirmed',
    'disputed',
    'rejected',
    'ai_visual_analysis',
    'local_pixel_check'
  ));
