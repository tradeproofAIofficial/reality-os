create extension if not exists pg_cron;
create extension if not exists pg_net;

select cron.schedule(
  'kalshi-btc15m-collector',
  '30 seconds',
  $$
    select net.http_post(
      url := 'https://worguefdhrzapgapzftq.supabase.co/functions/v1/kalshi-collector',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'x-kalshi-ingest-secret', (select secret from public.kalshi_ingest_config where id = 1)
      ),
      body := '{}'::jsonb,
      timeout_milliseconds := 10000
    );
  $$
);
