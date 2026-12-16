import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const tickers = [...new Set((searchParams.get("tickers") ?? "").split(",").map(x => x.trim()).filter(x => /^KXBTC15M-[A-Z0-9-]+$/.test(x)))].slice(0, 25);
  if (!tickers.length) return NextResponse.json({ ok: false, error: "Provide valid KXBTC15M tickers.", markets: [] }, { status: 400 });

  try {
    const markets = await Promise.all(tickers.map(async ticker => {
      const response = await fetch(`https://api.elections.kalshi.com/trade-api/v2/markets/${encodeURIComponent(ticker)}`, {
        cache: "no-store",
        headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(8000),
      });
      if (!response.ok) return null;
      const payload = await response.json();
      const market = payload.market ?? payload.data?.market ?? payload.data ?? payload;
      return {
        ticker: market.ticker ?? ticker,
        status: market.status ?? null,
        result: market.result ?? market.outcome ?? null,
        closeTime: market.close_time ?? market.expiration_time ?? null,
        settlementValue: market.settlement_value_dollars ?? market.settlement_value ?? null,
      };
    }));
    return NextResponse.json({ ok: true, source: "Kalshi public Trade API", fetchedAt: new Date().toISOString(), markets: markets.filter(Boolean) }, {
      headers: { "Cache-Control": "no-store, max-age=0" },
    });
  } catch (error) {
    return NextResponse.json({ ok: false, error: error instanceof Error ? error.message : "Kalshi results unavailable", markets: [] }, { status: 502 });
  }
}
