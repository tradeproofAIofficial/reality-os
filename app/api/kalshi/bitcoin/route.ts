import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function GET() {
  const url = new URL("https://external-api.kalshi.com/trade-api/v2/markets");
  url.searchParams.set("series_ticker", "KXBTC15M");
  url.searchParams.set("status", "open");
  url.searchParams.set("limit", "100");

  try {
    const response = await fetch(url, {
      cache: "no-store",
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) {
      return NextResponse.json({ ok: false, error: `Kalshi returned HTTP ${response.status}`, markets: [] }, { status: 502 });
    }
    const payload = await response.json();
    const now = Date.now();
    const markets = (payload.markets ?? [])
      .filter((m: Record<string, unknown>) => {
        const close = Date.parse(String(m.close_time ?? m.expected_expiration_time ?? ""));
        return Number.isFinite(close) && close > now;
      })
      .map((m: Record<string, unknown>) => ({
        ticker: m.ticker,
        eventTicker: m.event_ticker,
        title: m.title,
        subtitle: m.subtitle,
        status: m.status,
        openTime: m.open_time,
        closeTime: m.close_time ?? m.expected_expiration_time,
        floorStrike: Number(m.floor_strike ?? 0) || null,\n        capStrike: Number(m.cap_strike ?? 0) || null,
        strikeType: m.strike_type,
        yesBid: Number(m.yes_bid_dollars ?? 0),
        yesAsk: Number(m.yes_ask_dollars ?? 0),
        noBid: Number(m.no_bid_dollars ?? 0),
        noAsk: Number(m.no_ask_dollars ?? 0),
        lastPrice: Number(m.last_price_dollars ?? 0),
        volume: Number(m.volume_fp ?? 0),
        volume24h: Number(m.volume_24h_fp ?? 0),
        openInterest: Number(m.open_interest_fp ?? 0),
        rules: m.rules_primary,
      }))
      .sort((a: { closeTime: string }, b: { closeTime: string }) => Date.parse(a.closeTime) - Date.parse(b.closeTime));

    return NextResponse.json({ ok: true, source: "Kalshi public Trade API", fetchedAt: new Date().toISOString(), markets }, {
      headers: { "Cache-Control": "no-store, max-age=0" },
    });
  } catch (error) {
    return NextResponse.json({ ok: false, error: error instanceof Error ? error.message : "Kalshi feed unavailable", markets: [] }, { status: 502 });
  }
}
