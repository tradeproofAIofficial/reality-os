-- Persist normalized ensemble component scores at forecast time.
-- Scores are immutable evidence used for post-settlement diagnostics and are not
-- used to alter model weights automatically.
alter table public.kalshi_prediction_snapshots
  add column if not exists component_scores jsonb;

comment on column public.kalshi_prediction_snapshots.component_scores is
  'Normalized component feature scores captured at forecast time for outcome diagnostics.';
