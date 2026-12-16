# Kalshi BTC 15-minute background collector

The `kalshi-collector` Supabase Edge Function runs independently of the Bitcoin dashboard. A Supabase `pg_cron` job invokes it every 30 seconds using the existing private ingest secret stored in `public.kalshi_ingest_config`. The secret is read inside the database job and is never embedded in the repository or returned to the client.

## Collection

- Public Kalshi KXBTC15M market data from the production market-data host.
- Kraken one-minute OHLC, order book, and recent trades.
- Coinbase and Bitstamp spot prices; at least two independent spot prices are required.
- OKX perpetual funding when available; missing funding contributes a neutral funding component.
- Five normalized components: trend, mean reversion, order flow, cross-venue basis, and funding.
- A probability estimate using recent one-minute log-return volatility and the contract's strike rule.
- A horizon snapshot at most once per contract for each of the existing horizon buckets: 10M+, 5M+, 2M+, 30S+, and FINAL.
- Settlement polling for recently expired, unresolved contracts.

The collector withholds new forecasts when fewer than two spot venues are available, venue spread exceeds 0.15%, or Kraken one-minute candles are stale. It does not place trades.

## Schedule and verification

Migration `202612160002_schedule_kalshi_background_collector.sql` installs the extensions and schedules the collector every 30 seconds. Check `cron.job`, `cron.job_run_details`, and `net._http_response` for scheduler and HTTP execution status. The collector's JSON response reports capture/settlement counts and feed spread.

The dashboard refreshes its cloud journal every 60 seconds so records collected while the page is open appear without a manual reload.

## Important limits

The five-factor inputs are live heuristic signals, not a trained model. The probability calculation is a statistical proxy, not a guarantee or a calibrated probability until enough independent settled events exist. The spot median is not the official CF Benchmarks settlement index. Historical records captured before component tracking will not contain component scores. Do not promote shadow-model weights or claim accuracy without event-separated out-of-sample validation.
