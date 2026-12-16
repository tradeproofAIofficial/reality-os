import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
const secretKeys = Deno.env.get("SUPABASE_SECRET_KEYS");
const adminKey = (secretKeys ? JSON.parse(secretKeys).default : undefined) ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
if (!adminKey) throw new Error("Supabase server key is not configured.");
const admin = createClient(supabaseUrl, adminKey, { auth: { persistSession: false, autoRefreshToken: false } });

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
});
function safeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
function validComponents(value: any) {
  if (value == null) return true;
  const keys = ["trend", "meanReversion", "orderFlow", "crossVenue", "funding"];
  return typeof value === "object" && !Array.isArray(value) && Object.keys(value).length === keys.length &&
    keys.every((key) => Object.prototype.hasOwnProperty.call(value, key) &&
      Number.isFinite(Number(value[key])) && Number(value[key]) >= -1 && Number(value[key]) <= 1);
}
function validSnapshot(s: any) {
  return s && typeof s.captureKey === "string" && s.captureKey.length >= 12 && s.captureKey.length <= 240 &&
    typeof s.ticker === "string" && /^KXBTC15M-[A-Z0-9-]+$/.test(s.ticker) &&
    typeof s.eventTicker === "string" && s.eventTicker.length > 0 && s.eventTicker.length <= 120 &&
    ["10M+", "5M+", "2M+", "30S+", "FINAL"].includes(s.horizonLabel) &&
    Number.isInteger(s.remainingSeconds) && s.remainingSeconds >= 0 && s.remainingSeconds <= 900 &&
    typeof s.title === "string" && s.title.length <= 500 &&
    Number.isFinite(Date.parse(s.closeTime)) && Number.isFinite(Number(s.capturedAt)) &&
    Number.isFinite(Number(s.entrySpot)) && Number(s.entrySpot) > 0 &&
    (s.strike == null || (Number.isFinite(Number(s.strike)) && Number(s.strike) > 0)) &&
    (s.capStrike == null || (Number.isFinite(Number(s.capStrike)) && Number(s.capStrike) > 0)) &&
    (s.rawModelYes == null || (Number.isFinite(Number(s.rawModelYes)) && Number(s.rawModelYes) >= 0 && Number(s.rawModelYes) <= 1)) &&
    Number.isFinite(Number(s.modelYes)) && Number(s.modelYes) >= 0 && Number(s.modelYes) <= 1 &&
    (s.marketYes == null || (Number.isFinite(Number(s.marketYes)) && Number(s.marketYes) >= 0 && Number(s.marketYes) <= 1)) &&
    Number.isFinite(Number(s.confidence)) && Number(s.confidence) >= 0 && Number(s.confidence) <= 100 &&
    validComponents(s.componentScores);
}
function validResult(item: any) {
  return item && typeof item.ticker === "string" &&
    /^KXBTC15M-[A-Z0-9-]+$/.test(item.ticker) &&
    ["yes", "no", "void"].includes(item.result);
}

Deno.serve(async (req: Request) => {
  if (req.method !== "GET" && req.method !== "POST") return json({ ok: false, error: "Method not allowed" }, 405);
  const supplied = req.headers.get("x-kalshi-ingest-secret") ?? "";
  if (!supplied) return json({ ok: false, error: "Unauthorized" }, 401);
  const { data: config, error: configError } = await admin.from("kalshi_ingest_config").select("secret").eq("id", 1).single();
  if (configError || !config?.secret || !safeEqual(supplied, config.secret)) return json({ ok: false, error: "Unauthorized" }, 401);

  if (req.method === "GET") {
    const rows: any[] = [];
    for (let offset = 0; offset < 5000; offset += 1000) {
      const { data, error } = await admin.from("kalshi_prediction_snapshots")
        .select("*").order("captured_at", { ascending: false }).range(offset, offset + 999);
      if (error) return json({ ok: false, error: "Unable to load prediction history" }, 500);
      rows.push(...(data ?? []));
      if (!data || data.length < 1000) break;
    }
    return json({ ok: true, rows });
  }

  let body: any;
  try { body = await req.json(); } catch { return json({ ok: false, error: "Invalid JSON" }, 400); }
  const snapshots = Array.isArray(body?.snapshots) ? body.snapshots.slice(0, 100) : [];
  const results = Array.isArray(body?.results) ? body.results.slice(0, 100) : [];
  if (snapshots.some((s: any) => !validSnapshot(s))) return json({ ok: false, error: "One or more forecast snapshots failed validation" }, 400);
  if (results.some((item: any) => !validResult(item))) return json({ ok: false, error: "One or more settlement results failed validation" }, 400);

  let saved = 0;
  if (snapshots.length) {
    const rows = snapshots.map((s: any) => ({
      capture_key: s.captureKey,
      ticker: s.ticker,
      event_ticker: s.eventTicker,
      horizon_label: s.horizonLabel,
      remaining_seconds: s.remainingSeconds,
      title: s.title,
      captured_at: new Date(Number(s.capturedAt)).toISOString(),
      close_time: new Date(s.closeTime).toISOString(),
      entry_spot: Number(s.entrySpot),
      strike: s.strike == null ? null : Number(s.strike),
      cap_strike: s.capStrike == null ? null : Number(s.capStrike),
      raw_model_yes: s.rawModelYes == null ? Number(s.modelYes) : Number(s.rawModelYes),
      model_yes: Number(s.modelYes),
      market_yes: s.marketYes == null ? null : Number(s.marketYes),
      confidence: Number(s.confidence),
      component_scores: s.componentScores ?? null,
    }));
    const { data, error } = await admin.from("kalshi_prediction_snapshots")
      .upsert(rows, { onConflict: "capture_key", ignoreDuplicates: true }).select("capture_key");
    if (error) return json({ ok: false, error: "Unable to save forecast snapshots" }, 500);
    saved = data?.length ?? 0;
  }

  let settled = 0;
  for (const item of results) {
    const { data, error } = await admin.from("kalshi_prediction_snapshots")
      .update({ result: item.result, settled_at: new Date().toISOString() })
      .eq("ticker", item.ticker).is("result", null).select("capture_key");
    if (error) return json({ ok: false, error: "Unable to save one or more settlement results" }, 500);
    settled += data?.length ?? 0;
  }
  return json({ ok: true, saved, settled, receivedSnapshots: snapshots.length, receivedResults: results.length });
});
