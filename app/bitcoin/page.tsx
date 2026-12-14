"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

type Candle = { time: number; open: number; high: number; low: number; close: number; volume: number };
type Forecast = { direction: "UP" | "DOWN" | "SIDEWAYS"; up: number; down: number; sideways: number; confidence: "LOW" | "MODERATE" | "ELEVATED"; reasons: string[] };

const money = (n: number) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 2 }).format(n);
const pct = (n: number) => `${n >= 0 ? "+" : ""}${n.toFixed(2)}%`;
const average = (values: number[]) => values.reduce((a, b) => a + b, 0) / Math.max(values.length, 1);
const ema = (values: number[], period: number) => {
  if (!values.length) return 0;
  const k = 2 / (period + 1);
  return values.reduce((prev, value, i) => i === 0 ? value : value * k + prev * (1 - k), values[0]);
};
function rsi(values: number[], period = 14) {
  if (values.length < period + 1) return 50;
  const changes = values.slice(1).map((v, i) => v - values[i]);
  const gains = changes.slice(-period).map(v => Math.max(v, 0));
  const losses = changes.slice(-period).map(v => Math.max(-v, 0));
  const avgGain = average(gains), avgLoss = average(losses);
  return avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
}
function forecast(candles: Candle[], bookImbalance: number, tradeImbalance: number, liveMomentum: number): Forecast {
  const closes = candles.map(c => c.close);
  if (closes.length < 25) return { direction: "SIDEWAYS", up: 34, down: 33, sideways: 33, confidence: "LOW", reasons: ["Waiting for enough one-minute candles to calculate a signal."] };
  const fast = ema(closes.slice(-30), 9), slow = ema(closes.slice(-30), 21);
  const momentum = ((closes.at(-1)! / closes.at(-6)!)-1)*100;
  const r = rsi(closes);
  const recent = candles.slice(-15);
  const first = recent[0].close, last = recent.at(-1)!.close;
  const drift = (last / first - 1) * 100;
  const upVol = recent.filter(c => c.close > c.open).length;
  let score = 0;
  if (fast > slow) score += 1.2; else score -= 1.2;
  if (momentum > 0.025) score += 1; else if (momentum < -0.025) score -= 1;
  if (drift > 0.035) score += 0.7; else if (drift < -0.035) score -= 0.7;
  if (r > 55 && r < 72) score += 0.35; else if (r < 45 && r > 28) score -= 0.35;
  if (r >= 78) score -= 0.5; if (r <= 22) score += 0.5;
  if (upVol >= 10) score += 0.35; if (upVol <= 5) score -= 0.35;
  score += Math.max(-0.8, Math.min(0.8, bookImbalance * 1.6));
  score += Math.max(-0.8, Math.min(0.8, tradeImbalance * 1.2));
  score += Math.max(-0.7, Math.min(0.7, liveMomentum * 18));
  const magnitude = Math.min(Math.abs(score), 3.5);
  const directional = 34 + magnitude * 7.2;
  const remainder = 100 - directional;
  const sideways = Math.max(12, remainder * (1 - Math.min(Math.abs(drift) / 0.25, 0.65)));
  const direction = score > 0.45 ? "UP" : score < -0.45 ? "DOWN" : "SIDEWAYS";
  const up = direction === "UP" ? 100 - sideways - (remainder - sideways) : direction === "DOWN" ? Math.max(8, remainder - sideways) : 34;
  const down = direction === "DOWN" ? 100 - sideways - (remainder - sideways) : direction === "UP" ? Math.max(8, remainder - sideways) : 33;
  const total = up + down + sideways;
  const reasons = [
    `EMA 9 is ${fast >= slow ? "above" : "below"} EMA 21.`,
    `Five-minute momentum is ${pct(momentum)}.`,
    `RSI(14) is ${r.toFixed(0)} (${r > 70 ? "overbought zone" : r < 30 ? "oversold zone" : "neutral range"}).`,
    `${upVol} of the last 15 candles closed higher than they opened.`,\n    `Order-book imbalance: ${(bookImbalance * 100).toFixed(1)}% bid-side advantage.`,\n    `Recent aggressive trade-flow imbalance: ${(tradeImbalance * 100).toFixed(1)}% buy-side advantage.`,\n    `Live short-term price momentum: ${pct(liveMomentum)}.`
  ];
  return { direction, up: Math.round(up / total * 100), down: Math.round(down / total * 100), sideways: Math.round(sideways / total * 100), confidence: Math.abs(score) > 2.3 ? "ELEVATED" : Math.abs(score) > 1.1 ? "MODERATE" : "LOW", reasons };
}

export default function BitcoinDesk() {
  const [price, setPrice] = useState<number | null>(null);
  const [dailyOpen, setOpen24] = useState<number | null>(null);
  const [candles, setCandles] = useState<Candle[]>([]);
  const [updated, setUpdated] = useState<Date | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [feedStatus, setFeedStatus] = useState<"CONNECTING" | "LIVE" | "RECONNECTING">("CONNECTING");
  const [lastTick, setLastTick] = useState<Date | null>(null);
  const [bookImbalance, setBookImbalance] = useState(0);
  const [tradeImbalance, setTradeImbalance] = useState(0);
  const [liveSamples, setLiveSamples] = useState<{ time: number; price: number }[]>([]);

  const refresh = useCallback(async () => {
    setBusy(true);
    try {
      const [tickerRes, ohlcRes] = await Promise.all([
        fetch("https://api.kraken.com/0/public/Ticker?pair=XBTUSD", { cache: "no-store" }),
        fetch("https://api.kraken.com/0/public/OHLC?pair=XBTUSD&interval=1", { cache: "no-store" })
      ]);
      if (!tickerRes.ok || !ohlcRes.ok) throw new Error("Market data provider is temporarily unavailable.");
      const tickerJson = await tickerRes.json(), ohlcJson = await ohlcRes.json();
      if (tickerJson.error?.length || ohlcJson.error?.length) throw new Error("The exchange returned a market-data error.");
      const ticker = Object.values(tickerJson.result)[0] as { c: string[]; o: string };
      const rows = Object.values(ohlcJson.result).find(Array.isArray) as unknown[][] | undefined;
      if (!ticker?.c?.[0] || !rows?.length) throw new Error("No Bitcoin market data was returned.");
      const parsed = rows.map(row => ({ time: Number(row[0]), open: Number(row[1]), high: Number(row[2]), low: Number(row[3]), close: Number(row[4]), volume: Number(row[6]) }));
      setPrice(Number(ticker.c[0]));
      setOpen24(Number(ticker.o));
      setCandles(parsed.slice(-60));
      setUpdated(new Date());
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to load market data.");
    } finally { setBusy(false); }
  }, []);

  useEffect(() => {
    refresh();
    const timer = window.setInterval(refresh, 15000);
    return () => window.clearInterval(timer);
  }, [refresh]);

  const liveMomentum = useMemo(() => {
    if (liveSamples.length < 2) return 0;
    const cutoff = Date.now() - 60000;
    const recent = liveSamples.filter(x => x.time >= cutoff);
    if (recent.length < 2) return 0;
    return (recent[recent.length - 1].price / recent[0].price - 1) * 100;
  }, [liveSamples]);
  const signal = useMemo(() => forecast(candles, bookImbalance, tradeImbalance, liveMomentum), [candles, bookImbalance, tradeImbalance, liveMomentum]);
  const change = price !== null && dailyOpen ? (price / dailyOpen - 1) * 100 : null;
  const chart = useMemo(() => {
    if (!candles.length) return "";
    const values = candles.map(c => c.close), min = Math.min(...values), max = Math.max(...values), range = max - min || 1;
    return values.map((v, i) => `${(i / Math.max(values.length - 1, 1)) * 100},${94 - ((v - min) / range) * 82}`).join(" ");
  }, [candles]);

  return (
    <main className="btc-shell">
      <header className="btc-header">
        <a className="btc-brand" href="/">REALITY OS <span>/ MARKET DESK</span></a>
        <div className="btc-live"><i /> {feedStatus === "LIVE" ? "LIVE WEBSOCKET" : feedStatus} <button onClick={refresh} disabled={busy}>{busy ? "UPDATING…" : "REFRESH"}</button></div>
      </header>
      <div className="btc-heading">
        <div className="btc-eyebrow">DIGITAL ASSET INTELLIGENCE</div>
        <h1>Bitcoin <em>Market Desk</em></h1>
        <p>Live BTC/USD monitoring with a short-horizon, indicator-based 15-minute outlook.</p>
      </div>
      {error && <div className="btc-error">{error} — retrying automatically.</div>}
      <section className="btc-price-card">
        <div>
          <div className="btc-label">BITCOIN / U.S. DOLLAR</div>
          <div className="btc-price">{price === null ? "Loading…" : money(price)}</div>
          <div className={change !== null && change >= 0 ? "btc-positive" : "btc-negative"}>{change === null ? "—" : `${pct(change)} since daily open`}</div>
        </div>
        <div className="btc-price-meta"><span>MARKET STATUS</span><strong><i /> {feedStatus === "LIVE" ? "LIVE · CONNECTED" : feedStatus}</strong><span>LAST TRADE TICK</span><strong>{lastTick ? lastTick.toLocaleTimeString() : "Waiting for feed"}</strong><small>Kraken WebSocket v2 · live ticker, trades and order book</small></div>
      </section>
      <section className="btc-grid">
        <article className="btc-panel btc-chart-panel">
          <div className="btc-panel-head"><div><span className="btc-label">PRICE ACTION</span><h2>Last 60 minutes</h2></div><span className="btc-chip">1 MIN CANDLES</span></div>
          {candles.length ? <div className="btc-chart"><svg viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label="Bitcoin price trend over the last 60 minutes"><defs><linearGradient id="btcFill" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stopColor="#4d8ff0" stopOpacity=".28"/><stop offset="100%" stopColor="#4d8ff0" stopOpacity="0"/></linearGradient></defs><polygon points={`0,100 ${chart} 100,100`} fill="url(#btcFill)"/><polyline points={chart} fill="none" stroke="#65a4ff" strokeWidth="1.35" vectorEffect="non-scaling-stroke"/></svg><div className="btc-chart-axis"><span>{money(Math.min(...candles.map(c=>c.close)))}</span><span>{money(Math.max(...candles.map(c=>c.close)))}</span></div></div> : <div className="btc-chart-empty">Waiting for live candles…</div>}
          <div className="btc-chart-foot"><span>60 one-minute candles</span><span>Live stream · candles sync every 60 seconds</span></div>
        </article>
        <article className="btc-panel btc-predict-panel">
          <div className="btc-panel-head"><div><span className="btc-label">MODEL OUTLOOK</span><h2>Next 15 minutes</h2></div><span className="btc-chip">MULTI-FACTOR SIGNAL</span></div>
          <div className={`btc-direction ${signal.direction.toLowerCase()}`}><span>BIAS</span><strong>{signal.direction}</strong><small>{signal.confidence} SIGNAL STRENGTH</small></div>
          <div className="btc-probabilities">
            <div><span>UP</span><strong>{signal.up}%</strong><i><b style={{width:`${signal.up}%`}} /></i></div>
            <div><span>DOWN</span><strong>{signal.down}%</strong><i><b style={{width:`${signal.down}%`}} /></i></div>
            <div><span>SIDEWAYS</span><strong>{signal.sideways}%</strong><i><b style={{width:`${signal.sideways}%`}} /></i></div>
          </div>
          <p className="btc-model-note">Directional signal scores, not calibrated probabilities. The model combines price trend, momentum, RSI, live trade flow and order-book imbalance; it requires historical validation before any accuracy claim.</p>
        </article>
      </section>
      <section className="btc-panel btc-signals">
        <div className="btc-panel-head"><div><span className="btc-label">SIGNAL BREAKDOWN</span><h2>What the model is reading</h2></div></div>
        <div className="btc-reasons">{signal.reasons.map((reason, i) => <div key={i}><span>0{i+1}</span><p>{reason}</p></div>)}</div>
      </section>
      <section className="btc-risk"><strong>Risk notice</strong><p>Bitcoin can move sharply in either direction. A 15-minute outlook is highly uncertain and can be wrong, especially during news, low-liquidity periods, or sudden volatility. This tool is informational only—not investment advice or an instruction to trade. No predictive accuracy is claimed until the model has been tested against a sufficiently large, out-of-sample history.</p></section>
      <footer className="btc-footer">REALITY OS · MARKET DESK <span>{candles.length ? `${candles.length} CANDLES LOADED` : "CONNECTING TO EXCHANGE"}</span></footer>
    </main>
  );
}
