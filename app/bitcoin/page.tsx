"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

type Candle = { time: number; open: number; high: number; low: number; close: number; volume: number };
type Forecast = { direction: "UP" | "DOWN" | "SIDEWAYS"; up: number; down: number; sideways: number; strength: "LOW" | "MODERATE" | "ELEVATED"; reasons: string[]; confidence: number; expectedMove: number; regime: string; agreement: number; components: {trend:number;meanReversion:number;orderFlow:number;crossVenue:number;funding:number} };
type TestResult = { tested: number; correct: number; accuracy: number; accuracyLow:number; accuracyHigh:number; baselineCorrect:number; baselineAccuracy:number; brier:number; baselineBrier:number; scoredWindows:number; up: number; down: number; neutral: number; flatActual: number; coverage: number; horizon: number; first: number; last: number };
type KalshiMarket = { ticker:string; eventTicker:string; title:string; subtitle:string; status:string; openTime:string; closeTime:string; floorStrike:number|null; capStrike:number|null; strikeType:string; yesBid:number; yesAsk:number; noBid:number; noAsk:number; lastPrice:number; volume:number; volume24h:number; openInterest:number; rules:string; result?:string };
type KalshiRecord = { ticker:string; eventTicker:string; captureKey:string; horizonLabel:string; remainingSeconds:number; title:string; capturedAt:number; closeTime:string; entrySpot:number; strike:number|null; capStrike:number|null; rawModelYes:number; modelYes:number; marketYes:number|null; confidence:number; componentScores?:{trend:number;meanReversion:number;orderFlow:number;crossVenue:number;funding:number}; result?:"yes"|"no"|"void"; settledAt?:number };

const money = (n: number) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 2 }).format(n);
const pct = (n: number) => `${n >= 0 ? "+" : ""}${n.toFixed(2)}%`;
const clamp = (n:number,lo:number,hi:number) => Math.max(lo,Math.min(hi,n));
function normalCdf(x:number){const t=1/(1+0.2316419*Math.abs(x));const d=0.3989422804*Math.exp(-x*x/2);const p=1-d*t*(0.319381530+t*(-0.356563782+t*(1.781477978+t*(-1.821255978+t*1.330274429))));return x>=0?p:1-p;}
const avg = (a: number[]) => a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0;
const median = (a:number[]) => {const v=[...a].sort((x,y)=>x-y);return v.length?(v.length%2?v[(v.length-1)/2]:(v[v.length/2-1]+v[v.length/2])/2):null;};
function ema(a: number[], period: number) {
  if (!a.length) return 0;
  const k = 2 / (period + 1);
  return a.reduce((v, x, i) => i ? x * k + v * (1 - k) : x, a[0]);
}
function calcRsi(a: number[], period = 14) {
  if (a.length <= period) return 50;
  const d = a.slice(1).map((v, i) => v - a[i]).slice(-period);
  const g = avg(d.map(x => Math.max(x, 0))), l = avg(d.map(x => Math.max(-x, 0)));
  return l === 0 ? 100 : 100 - 100 / (1 + g / l);
}
function makeForecast(candles: Candle[], book = 0, flow = 0, live = 0, crossVenue = 0, funding = 0): Forecast {
  const closes = candles.map(c => c.close);
  if (closes.length < 25) return { direction: "SIDEWAYS", up: 34, down: 33, sideways: 33, strength: "LOW", reasons: ["Collecting enough one-minute candles."], confidence: 0, expectedMove: 0, regime: "WARMING UP", agreement: 0, components:{trend:0,meanReversion:0,orderFlow:0,crossVenue:0,funding:0} };

  const fast = ema(closes.slice(-30), 9), slow = ema(closes.slice(-30), 21);
  const momentum = (closes.at(-1)! / closes.at(-6)! - 1) * 100;
  const rsi = calcRsi(closes), recent = candles.slice(-15);
  const drift = (recent.at(-1)!.close / recent[0].close - 1) * 100;
  const green = recent.filter(c => c.close > c.open).length;
  const volatility = avg(recent.map(c => (c.high - c.low) / c.close * 100));

  // Independent feature families are normalized before weighted combination.
  const trend = clamp((fast / slow - 1) * 180 + momentum * 8 + drift * 3 + live * 5, -1, 1);
  const meanReversion = clamp((50 - rsi) / 35 - (closes.at(-1)! / ema(closes.slice(-30), 20) - 1) * 90, -1, 1);
  const orderFlow = clamp(book * 0.58 + flow * 0.42, -1, 1);
  const venue = clamp(crossVenue * 12, -1, 1);
  const derivatives = clamp(-funding * 1400, -1, 1);
  const components = [
    { name: "Trend / momentum", value: trend, weight: 0.38 },
    { name: "Mean reversion", value: meanReversion, weight: 0.12 },
    { name: "Order flow", value: orderFlow, weight: 0.28 },
    { name: "Cross-venue basis", value: venue, weight: 0.14 },
    { name: "Futures funding", value: derivatives, weight: 0.08 }
  ];
  const score = components.reduce((sum, item) => sum + item.value * item.weight, 0);
  const direction = score > 0.12 ? "UP" : score < -0.12 ? "DOWN" : "SIDEWAYS";
  const aligned = components.filter(item => Math.abs(item.value) > 0.08 && Math.sign(item.value) === Math.sign(score));
  const active = components.filter(item => Math.abs(item.value) > 0.08);
  const agreement = active.length ? aligned.length / active.length * 100 : 50;
  const sideways = clamp(38 - Math.abs(score) * 18 + (volatility > 0.2 ? 5 : 0), 20, 48);
  const directionalMass = 100 - sideways;
  const upShare = clamp(0.5 + Math.tanh(score * 1.35) * 0.39, 0.08, 0.92);
  // Largest-remainder allocation guarantees the three displayed scores total exactly 100.
  const rawPercentages = [directionalMass * upShare, directionalMass * (1 - upShare), sideways];
  const percentages = rawPercentages.map(Math.floor);
  let remainingPoints = 100 - percentages.reduce((sum, value) => sum + value, 0);
  const remainderOrder = rawPercentages.map((value, index) => ({ index, remainder: value - Math.floor(value) }))
    .sort((a, b) => b.remainder - a.remainder);
  for (let i = 0; i < remainingPoints; i++) percentages[remainderOrder[i % remainderOrder.length].index]++;
  const [upScore, downScore, sidewaysScore] = percentages;
  const regime = volatility > 0.2 ? "HIGH VOLATILITY" : Math.abs(drift) > 0.12 ? "TRENDING" : "RANGE / LOW VOLATILITY";
  const confidence = Math.round(clamp(48 + Math.abs(score) * 24 + Math.max(-12, (agreement - 50) * 0.18), 45, 82));
  const expectedMove = Math.max(0.025, volatility * Math.sqrt(15) * 0.55);

  return {
    direction,
    up: upScore,
    down: downScore,
    sideways: sidewaysScore,
    strength: Math.abs(score) > 0.62 ? "ELEVATED" : Math.abs(score) > 0.32 ? "MODERATE" : "LOW",
    confidence,
    expectedMove,
    regime,
    agreement: Math.round(agreement),
    components: { trend, meanReversion, orderFlow, crossVenue: venue, funding: derivatives },
    reasons: [
      `Ensemble trend / momentum score: ${(trend * 100).toFixed(0)} / 100.`,
      `Mean-reversion score: ${(meanReversion * 100).toFixed(0)} / 100 (RSI ${rsi.toFixed(0)}).`,
      `Order-flow score: ${(orderFlow * 100).toFixed(0)} / 100 from book and aggressive trades.`,
      `Cross-venue basis score: ${(venue * 100).toFixed(0)} / 100.`,
      `Derivatives funding score: ${(derivatives * 100).toFixed(0)} / 100.`,
      `${green} of the last 15 candles closed higher than they opened.`,
      `15-minute range volatility: ${volatility.toFixed(3)}%.`,
      `Independent model-family agreement: ${Math.round(agreement)}%.`
    ]
  };
}
function estimateKalshiYesProbability(market:KalshiMarket,spot:number,candles:Candle[],signal:Forecast,secondsLeft:number):number|null {
  if(!Number.isFinite(spot)||spot<=0||secondsLeft<=0)return null;
  const kind=(market.strikeType||"").toLowerCase();
  const lower=market.floorStrike, upper=market.capStrike;
  if(kind.includes("between")&&(!lower||!upper||upper<=lower))return null;
  if(kind.includes("greater")&&(!lower||lower<=0))return null;
  const lessThreshold=upper??lower;
  if(kind.includes("less")&&(!lessThreshold||lessThreshold<=0))return null;
  if(!kind||(!kind.includes("greater")&&!kind.includes("less")&&!kind.includes("between")))return null;
  const closes=candles.slice(-31).map(c=>c.close).filter(v=>Number.isFinite(v)&&v>0);
  if(closes.length<13)return null;
  const returns=closes.slice(1).map((v,i)=>Math.log(v/closes[i]));
  const mean=avg(returns);
  const variance=avg(returns.map(x=>(x-mean)**2));
  const sigma=Math.sqrt(variance);
  if(!Number.isFinite(sigma)||sigma<0.000001)return null;
  const minutes=Math.max(1/60,secondsLeft/60);
  const shortMomentum=closes.length>=6?Math.log(closes.at(-1)!/closes.at(-6)!)/5:0;
  const trendDrift=clamp(shortMomentum*0.12,-sigma*0.35,sigma*0.35);
  const drift=mean*0.25+trendDrift+(signal.direction==="UP"?sigma*0.025:signal.direction==="DOWN"?-sigma*0.025:0);
  const futureSigma=sigma*Math.sqrt(minutes);
  const cdfAt=(strike:number)=>normalCdf((Math.log(spot/strike)+drift*minutes)/futureSigma);
  if(kind.includes("between"))return clamp(cdfAt(lower!)-cdfAt(upper!),0,1);
  const threshold=kind.includes("less")?(upper??lower!):lower!;
  const above=cdfAt(threshold);
  return kind.includes("less")?clamp(1-above,0,1):clamp(above,0,1);
}

function getKalshiHorizonLabel(secondsLeft:number) {
  return secondsLeft>600?"10M+":secondsLeft>300?"5M+":secondsLeft>120?"2M+":secondsLeft>30?"30S+":"FINAL";
}
function calibrateKalshiProbability(raw:number,horizon:string,eventTicker:string,ticker:string,journal:KalshiRecord[]) {
  const bin=Math.min(9,Math.floor(raw*10));
  const byEvent=new Map<string,KalshiRecord>();
  for(const row of journal){
    if(row.horizonLabel!==horizon||row.eventTicker===eventTicker||row.ticker===ticker||
      (row.result!=="yes"&&row.result!=="no")||Math.min(9,Math.floor((row.rawModelYes??row.modelYes)*10))!==bin)continue;
    const key=row.eventTicker||row.ticker;
    const prior=byEvent.get(key);
    if(!prior||row.capturedAt>prior.capturedAt)byEvent.set(key,row);
  }
  const sample=[...byEvent.values()];
  if(sample.length<30)return {probability:raw,samples:sample.length,calibrated:false};
  const yes=sample.filter(x=>x.result==="yes").length;
  const probability=(yes+raw*20)/(sample.length+20);
  return {probability:clamp(probability,.005,.995),samples:sample.length,calibrated:true};
}

type ShadowValidation = { status:"COLLECTING"|"VALIDATED"|"NO IMPROVEMENT"|"INCONCLUSIVE"; trainEvents:number; testEvents:number; trainContracts:number; testContracts:number; baselineBrier:number|null; candidateBrier:number|null; improvement:number|null; improvementLower95:number|null; improvementUpper95:number|null; weights:number[] };
function runShadowWalkForward(rows:KalshiRecord[]):ShadowValidation {
  const latest=new Map<string,KalshiRecord>();
  for(const row of rows){
    if((row.result!=="yes"&&row.result!=="no")||!row.componentScores)continue;
    const values=[row.componentScores.trend,row.componentScores.meanReversion,row.componentScores.orderFlow,row.componentScores.crossVenue,row.componentScores.funding];
    if(!values.every(Number.isFinite)||!Number.isFinite(row.rawModelYes??row.modelYes))continue;
    const prior=latest.get(row.ticker);
    if(!prior||row.capturedAt>prior.capturedAt)latest.set(row.ticker,row);
  }
  const events=new Map<string,KalshiRecord[]>();
  for(const row of latest.values()){const key=row.eventTicker||row.ticker;const group=events.get(key)??[];group.push(row);events.set(key,group);}
  const ordered=[...events.entries()].sort((a,b)=>Date.parse(a[1][0].closeTime)-Date.parse(b[1][0].closeTime));
  const split=Math.floor(ordered.length*.7),training=ordered.slice(0,split),testing=ordered.slice(split);
  const empty=(status:ShadowValidation["status"]):ShadowValidation=>({status,trainEvents:training.length,testEvents:testing.length,trainContracts:training.reduce((n,x)=>n+x[1].length,0),testContracts:testing.reduce((n,x)=>n+x[1].length,0),baselineBrier:null,candidateBrier:null,improvement:null,improvementLower95:null,improvementUpper95:null,weights:[]});
  if(training.length<50||testing.length<30)return empty("COLLECTING");
  const logit=(p:number)=>Math.log(clamp(p,.005,.995)/(1-clamp(p,.005,.995)));
  const rawFeatures=(r:KalshiRecord)=>[logit(r.rawModelYes??r.modelYes),r.componentScores!.trend,r.componentScores!.meanReversion,r.componentScores!.orderFlow,r.componentScores!.crossVenue,r.componentScores!.funding];
  const trainRows=training.flatMap(([,group])=>group.map(row=>({row,x:rawFeatures(row)})));
  const means=rawFeatures(training[0][1][0]).map((_,j)=>avg(trainRows.map(r=>r.x[j])));
  const scales=means.map((_,j)=>Math.sqrt(avg(trainRows.map(r=>(r.x[j]-means[j])**2)))||1);
  const transform=(r:KalshiRecord)=>rawFeatures(r).map((v,j)=>(v-means[j])/scales[j]);
  const beta=Array(7).fill(0),sigmoid=(z:number)=>1/(1+Math.exp(-clamp(z,-18,18)));
  for(let epoch=0;epoch<900;epoch++){
    const gradient=Array(7).fill(0);
    for(const [,group] of training){
      const eventGradient=Array(7).fill(0);
      for(const row of group){const x=transform(row),y=row.result==="yes"?1:0,p=sigmoid(beta[0]+x.reduce((sum,v,j)=>sum+v*beta[j+1],0));eventGradient[0]+=p-y;for(let j=0;j<x.length;j++)eventGradient[j+1]+=(p-y)*x[j];}
      for(let j=0;j<gradient.length;j++)gradient[j]+=eventGradient[j]/group.length/training.length;
    }
    for(let j=1;j<beta.length;j++)gradient[j]+=.025*beta[j];
    const rate=.08/(1+epoch*.002);for(let j=0;j<beta.length;j++)beta[j]-=rate*gradient[j];
  }
  const eventBaseline:number[]=[],eventCandidate:number[]=[];
  for(const [,group] of testing){
    let b=0,c=0;
    for(const row of group){const y=row.result==="yes"?1:0,base=clamp(row.rawModelYes??row.modelYes,.005,.995),x=transform(row),fit=sigmoid(beta[0]+x.reduce((sum,v,j)=>sum+v*beta[j+1],0)),candidate=clamp(base*.5+fit*.5,.005,.995);b+=(base-y)**2;c+=(candidate-y)**2;}
    eventBaseline.push(b/group.length);eventCandidate.push(c/group.length);
  }
  const baselineBrier=avg(eventBaseline),candidateBrier=avg(eventCandidate),improvement=(baselineBrier-candidateBrier)/Math.max(baselineBrier,.000001)*100;
  const deltas=eventBaseline.map((v,i)=>v-eventCandidate[i]),boot:number[]=[];let seed=20261215;
  for(let iteration=0;iteration<1000;iteration++){let total=0;for(let j=0;j<deltas.length;j++){seed=(seed*1664525+1013904223)>>>0;total+=deltas[seed%deltas.length];}boot.push(total/deltas.length/Math.max(baselineBrier,.000001)*100);}
  boot.sort((x,y)=>x-y);
  const improvementLower95=boot[Math.floor(boot.length*.025)],improvementUpper95=boot[Math.floor(boot.length*.975)];
  const status=improvementLower95>0?"VALIDATED":improvementUpper95<0?"NO IMPROVEMENT":"INCONCLUSIVE";
  return {status,trainEvents:training.length,testEvents:testing.length,trainContracts:trainRows.length,testContracts:testing.reduce((n,x)=>n+x[1].length,0),baselineBrier,candidateBrier,improvement,improvementLower95,improvementUpper95,weights:beta};
}

function runBacktest(data: Candle[]): TestResult {
  const horizon = 15, warmup = 60;
  let tested = 0, correct = 0, baselineCorrect=0, brierTotal=0, scoredWindows=0, up = 0, down = 0, neutral = 0, flatActual = 0, opportunities = 0;
  // Non-overlapping 15-minute test windows prevent the same future move from being counted repeatedly.
  for (let i = warmup; i + horizon - 1 < data.length; i += horizon) {
    const window = data.slice(Math.max(0, i - 60), i);
    const signal = makeForecast(window);
    const entry = data[i - 1].close;
    const future = data[i + horizon - 1].close;
    const actual = (future / entry - 1) * 100;
    const recentRanges = window.slice(-20).map(c => (c.high - c.low) / c.close * 100);
    const noiseFloor = Math.max(0.025, avg(recentRanges) * 0.12);
    const actualClass=actual>noiseFloor?0:actual< -noiseFloor?1:2;
    const probabilities=[signal.up/100,signal.down/100,signal.sideways/100];
    brierTotal+=probabilities.reduce((sum,p,index)=>sum+(p-(index===actualClass?1:0))**2,0);
    scoredWindows++;
    if (signal.direction === "SIDEWAYS") neutral++;
    else opportunities++;
    if (Math.abs(actual) <= noiseFloor) { flatActual++; continue; }
    if (signal.direction === "SIDEWAYS") continue;
    tested++;
    if (signal.direction === "UP") { up++; if (actual > noiseFloor) correct++; }
    else { down++; if (actual < -noiseFloor) correct++; }
    // Benchmark prior-15-minute momentum on the exact same scored cases.
    const priorClose=data[i-16]?.close??entry;
    const baselineUp=entry>=priorClose;
    if((baselineUp&&actual>noiseFloor)||(!baselineUp&&actual< -noiseFloor))baselineCorrect++;
  }
  const accuracy=tested?correct/tested:0;
  const z=1.96, denom=1+z*z/Math.max(1,tested), center=(accuracy+z*z/(2*Math.max(1,tested)))/denom;
  const margin=z*Math.sqrt((accuracy*(1-accuracy)+z*z/(4*Math.max(1,tested)))/Math.max(1,tested))/denom;
  return { tested, correct, accuracy: accuracy*100, accuracyLow:Math.max(0,center-margin)*100, accuracyHigh:Math.min(1,center+margin)*100, baselineCorrect, baselineAccuracy: tested ? baselineCorrect/tested*100 : 0, brier:scoredWindows?brierTotal/scoredWindows:0, baselineBrier:2/3, scoredWindows, up, down, neutral, flatActual, coverage: opportunities ? tested / opportunities * 100 : 0, horizon, first: data[0]?.time ?? 0, last: data.at(-1)?.time ?? 0 };
}

export default function BitcoinDesk() {
  const [price, setPrice] = useState<number | null>(null);
  const [open24, setOpen24] = useState<number | null>(null);
  const [candles, setCandles] = useState<Candle[]>([]);
  const [history, setHistory] = useState<Candle[]>([]);
  const [updated, setUpdated] = useState<Date | null>(null);
  const [lastTick, setLastTick] = useState<Date | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [feedStatus, setFeedStatus] = useState<"CONNECTING" | "LIVE" | "RECONNECTING">("CONNECTING");
  const [bookImbalance, setBookImbalance] = useState(0);
  const [tradeImbalance, setTradeImbalance] = useState(0);
  const bookUpdatedAtRef = useRef(0);
  const tradeUpdatedAtRef = useRef(0);
  const [coinbasePrice, setCoinbasePrice] = useState<number | null>(null);
  const [binancePrice, setBinancePrice] = useState<number | null>(null);
  const coinbaseTickRef = useRef(0);
  const binanceTickRef = useRef(0);
  const [fundingRate, setFundingRate] = useState(0);
  const [fundingUpdatedAt, setFundingUpdatedAt] = useState<number | null>(null);
  const [derivativesStatus, setDerivativesStatus] = useState("CONNECTING");
  const [kalshiMarket, setKalshiMarket] = useState<KalshiMarket|null>(null);
  const [kalshiMarketsCount,setKalshiMarketsCount]=useState(0);
  const [kalshiStatus, setKalshiStatus] = useState("CONNECTING");
  const [kalshiUpdated, setKalshiUpdated] = useState<Date|null>(null);
  const [kalshiJournal,setKalshiJournal]=useState<KalshiRecord[]>([]);
  const kalshiJournalRef=useRef<KalshiRecord[]>([]);
  const [journalSyncStatus,setJournalSyncStatus]=useState("CONNECTING");
  const [cloudSnapshotCount,setCloudSnapshotCount]=useState(0);
  const [cloudSettledCount,setCloudSettledCount]=useState(0);
  const [cloudComponentCount,setCloudComponentCount]=useState(0);
  const [cloudLastSync,setCloudLastSync]=useState<Date|null>(null);
  const [cloudSyncError,setCloudSyncError]=useState("");
  const syncedSnapshotKeys=useRef<Set<string>>(new Set());
  const syncedResultTickers=useRef<Set<string>>(new Set());
  const kalshiSeen=useRef<Set<string>>(new Set());
  const [forecastLog, setForecastLog] = useState<{start:number;entry:number;direction:string;confidence:number;exit?:number;correct?:boolean}[]>([]);
  const priceRef = useRef<number | null>(null);
  const kalshiSpotRef = useRef<number|null>(null);
  const [liveSamples, setLiveSamples] = useState<{ time: number; price: number }[]>([]);
  const [testUpdated, setTestUpdated] = useState<Date | null>(null);
  const [quarterSignal, setQuarterSignal] = useState<Forecast | null>(null);
  const [quarterStart, setQuarterStart] = useState(() => Math.floor(Date.now() / 900000) * 900000);
  const [secondsToNext, setSecondsToNext] = useState(() => Math.ceil((900000 - (Date.now() % 900000)) / 1000));
  const forecastInputs = useRef({ candles, bookImbalance, tradeImbalance, liveMomentum: 0, crossVenue: 0, fundingRate: 0 });
  const feedClock = Date.now();
  const krakenFresh = !!lastTick && feedClock - lastTick.getTime() <= 10000;
  const bookFresh = bookUpdatedAtRef.current > 0 && feedClock - bookUpdatedAtRef.current <= 10000;
  const tradeFresh = tradeUpdatedAtRef.current > 0 && feedClock - tradeUpdatedAtRef.current <= 10000;
  const coinbaseFresh = !!coinbasePrice && feedClock - coinbaseTickRef.current <= 15000;
  const binanceFresh = !!binancePrice && feedClock - binanceTickRef.current <= 15000;
  const freshSpotCount = Number(krakenFresh) + Number(coinbaseFresh) + Number(binanceFresh);
  const signalReady = krakenFresh && candles.length >= 25;
  const fundingFresh = fundingUpdatedAt !== null && feedClock - fundingUpdatedAt <= 180000;
  const crossVenue = price && (coinbaseFresh || binanceFresh) ? ((((coinbaseFresh ? coinbasePrice! : price) + (binanceFresh ? binancePrice! : price)) / 2) / price - 1) * 100 : 0;
  const kalshiSpotPrices=[krakenFresh?price:null,coinbaseFresh?coinbasePrice:null,binanceFresh?binancePrice:null].filter((v):v is number=>v!==null&&v>0);
  const spotMedian=median(kalshiSpotPrices);
  const kalshiSpotDispersion=spotMedian&&kalshiSpotPrices.length>=2?((Math.max(...kalshiSpotPrices)-Math.min(...kalshiSpotPrices))/spotMedian)*100:null;
  const kalshiFeedAgreement=kalshiSpotDispersion!==null&&kalshiSpotDispersion<=0.15;
  const kalshiFeedsReady = krakenFresh && freshSpotCount >= 2 && kalshiFeedAgreement;
  const kalshiReferencePrice=kalshiFeedsReady?spotMedian:null;

  const refresh = useCallback(async () => {
    setBusy(true);
    try {
      const [tickerRes, ohlcRes] = await Promise.all([
        fetch("https://api.kraken.com/0/public/Ticker?pair=XBTUSD", { cache: "no-store" }),
        fetch("https://api.kraken.com/0/public/OHLC?pair=XBTUSD&interval=1", { cache: "no-store" })
      ]);
      if (!tickerRes.ok || !ohlcRes.ok) throw new Error("Kraken market data is temporarily unavailable.");
      const tickerJson = await tickerRes.json(), ohlcJson = await ohlcRes.json();
      if (tickerJson.error?.length || ohlcJson.error?.length) throw new Error("Kraken returned a market-data error.");
      const ticker = Object.values(tickerJson.result)[0] as { c: string[]; o: string };
      const rows = Object.values(ohlcJson.result).find(Array.isArray) as unknown[][] | undefined;
      if (!ticker?.c?.[0] || !rows?.length) throw new Error("No BTC/USD data was returned.");
      const parsed = rows.map(row => ({ time: Number(row[0]), open: Number(row[1]), high: Number(row[2]), low: Number(row[3]), close: Number(row[4]), volume: Number(row[6]) }));
      setPrice(Number(ticker.c[0])); setOpen24(Number(ticker.o)); setCandles(parsed.slice(-60)); setHistory(parsed.slice(0, -1));
      setUpdated(new Date()); setError(""); setTestUpdated(new Date());
    } catch (e) { setError(e instanceof Error ? e.message : "Unable to load market data."); }
    finally { setBusy(false); }
  }, []);

  useEffect(() => { priceRef.current = price; }, [price]);
  useEffect(() => {
    try { const saved=localStorage.getItem("reality-btc-forecast-journal-v1"); if(saved){const parsed=JSON.parse(saved);if(Array.isArray(parsed))setForecastLog(parsed.slice(-500));} } catch {}
  }, []);
  useEffect(() => { try { localStorage.setItem("reality-btc-forecast-journal-v1",JSON.stringify(forecastLog.slice(-500))); } catch {} }, [forecastLog]);

  useEffect(() => {
    refresh();
    const timer = window.setInterval(refresh, 60000);
    return () => window.clearInterval(timer);
  }, [refresh]);

  useEffect(() => {
    let socket: WebSocket | null = null, retry: number | undefined, stopped = false;
    const connect = () => {
      if (stopped) return;
      setFeedStatus("CONNECTING");
      socket = new WebSocket("wss://ws.kraken.com/v2");
      socket.onopen = () => {
        setFeedStatus("LIVE");
        socket?.send(JSON.stringify({ method: "subscribe", params: { channel: "ticker", symbol: ["BTC/USD"] } }));
        socket?.send(JSON.stringify({ method: "subscribe", params: { channel: "trade", symbol: ["BTC/USD"] } }));
        socket?.send(JSON.stringify({ method: "subscribe", params: { channel: "book", symbol: ["BTC/USD"], depth: 10 } }));
      };
      socket.onmessage = event => {
        try {
          const msg = JSON.parse(event.data);
          if (!Array.isArray(msg.data) || !msg.data.length) return;
          if (msg.channel === "ticker") {
            const p = Number(msg.data[0].last);
            if (p > 0) {
              setPrice(p); setLastTick(new Date());
              setLiveSamples(old => [...old.filter(x => x.time > Date.now() - 90000), { time: Date.now(), price: p }].slice(-300));
            }
          } else if (msg.channel === "trade") {
            let buy = 0, sell = 0;
            for (const t of msg.data) { const q = Number(t.qty); if (t.side === "buy") buy += q; else if (t.side === "sell") sell += q; }
            const total = buy + sell;
            if (total) { tradeUpdatedAtRef.current = Date.now(); setTradeImbalance(old => old * .65 + ((buy - sell) / total) * .35); }
          } else if (msg.channel === "book") {
            const b = msg.data[0].bids ?? [], a = msg.data[0].asks ?? [];
            const bid = b.reduce((s: number, x: { qty: string }) => s + Number(x.qty), 0);
            const ask = a.reduce((s: number, x: { qty: string }) => s + Number(x.qty), 0);
            if (bid + ask) { bookUpdatedAtRef.current = Date.now(); setBookImbalance((bid - ask) / (bid + ask)); }
          }
        } catch { /* Ignore malformed market-data messages. */ }
      };
      socket.onerror = () => setFeedStatus("RECONNECTING");
      socket.onclose = () => { if (!stopped) { setFeedStatus("RECONNECTING"); retry = window.setTimeout(connect, 2000); } };
    };
    connect();
    return () => { stopped = true; if (retry) window.clearTimeout(retry); socket?.close(); };
  }, []);

  useEffect(() => {
    let stopped=false; let cb:WebSocket|null=null; let bn:WebSocket|null=null;
    const connect=()=>{ if(stopped)return; try{cb=new WebSocket("wss://ws-feed.exchange.coinbase.com");cb.onopen=()=>cb?.send(JSON.stringify({type:"subscribe",product_ids:["BTC-USD"],channels:["ticker"]}));cb.onmessage=e=>{try{const m=JSON.parse(e.data);if(m.type==="ticker"&&Number(m.price)>0){coinbaseTickRef.current=Date.now();setCoinbasePrice(Number(m.price));}}catch{}};cb.onclose=()=>{if(!stopped)window.setTimeout(connect,3000);};}catch{} try{bn=new WebSocket("wss://stream.binance.com:9443/ws/btcusdt@ticker");bn.onmessage=e=>{try{const m=JSON.parse(e.data);if(Number(m.c)>0){binanceTickRef.current=Date.now();setBinancePrice(Number(m.c));}}catch{}};bn.onclose=()=>{if(!stopped)window.setTimeout(connect,3000);};}catch{} };connect();return()=>{stopped=true;cb?.close();bn?.close();};
  }, []);
  useEffect(()=>{let stopped=false;const load=async()=>{try{const r=await fetch("https://fapi.binance.com/fapi/v1/fundingRate?symbol=BTCUSDT&limit=1",{cache:"no-store"});if(!r.ok)throw new Error();const d=await r.json();if(!stopped&&d?.length){setFundingRate(Number(d[0].fundingRate)||0);setFundingUpdatedAt(Date.now());setDerivativesStatus("LIVE");}}catch{if(!stopped)setDerivativesStatus("LIMITED");}};load();const t=window.setInterval(load,60000);return()=>{stopped=true;window.clearInterval(t);};},[]);

  const liveMomentum = useMemo(() => {
    const recent = liveSamples.filter(x => x.time >= Date.now() - 60000);
    return recent.length > 1 ? (recent.at(-1)!.price / recent[0].price - 1) * 100 : 0;
  }, [liveSamples]);
  const signal = useMemo(() => makeForecast(candles, bookFresh ? bookImbalance : 0, tradeFresh ? tradeImbalance : 0, liveMomentum, crossVenue, fundingFresh ? fundingRate : 0), [candles, bookImbalance, tradeImbalance, bookFresh, tradeFresh, liveMomentum, crossVenue, fundingRate, fundingFresh]);
  useEffect(() => { forecastInputs.current = { candles, bookImbalance: bookFresh ? bookImbalance : 0, tradeImbalance: tradeFresh ? tradeImbalance : 0, liveMomentum, crossVenue, fundingRate: fundingFresh ? fundingRate : 0 }; }, [candles, bookImbalance, tradeImbalance, bookFresh, tradeFresh, liveMomentum, crossVenue, fundingRate, fundingFresh]);
  useEffect(() => {
    let activeWindow = Math.floor(Date.now() / 900000) * 900000;
    const tick = () => {
      const now = Date.now();
      const nextWindow = Math.floor(now / 900000) * 900000;
      setSecondsToNext(Math.ceil((nextWindow + 900000 - now) / 1000));
      if (nextWindow !== activeWindow) {
        activeWindow = nextWindow;
        setQuarterStart(nextWindow);
        const latest = forecastInputs.current;
        const boundaryForecast=makeForecast(latest.candles, latest.bookImbalance, latest.tradeImbalance, latest.liveMomentum, latest.crossVenue, latest.fundingRate);
        setQuarterSignal(boundaryForecast);
        setForecastLog(old=>{const prior=old.length?old[old.length-1]:null;const exit=priceRef.current;const settled=prior&&!prior.exit&&exit!==null?{...prior,exit,correct:prior.direction==="UP"?exit>prior.entry:prior.direction==="DOWN"?exit<prior.entry:Math.abs(exit/prior.entry-1)<.00025}:prior;const next={start:nextWindow,entry:exit??0,direction:boundaryForecast.direction,confidence:boundaryForecast.confidence};return [...(settled?[...old.slice(0,-1),settled]:old),next].slice(-500);});
        refresh();
      }
    };
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [refresh]);
  useEffect(() => {
    if (!quarterSignal && candles.length) setQuarterSignal(makeForecast(candles, bookFresh ? bookImbalance : 0, tradeFresh ? tradeImbalance : 0, liveMomentum, crossVenue, fundingFresh ? fundingRate : 0));
  }, [quarterSignal, candles, bookImbalance, tradeImbalance, bookFresh, tradeFresh, liveMomentum, crossVenue, fundingRate, fundingFresh]);
  const displayedSignal = quarterSignal ?? signal;
  const kalshiSignalRef=useRef(displayedSignal);
  const candleRef=useRef(candles);
  useEffect(()=>{kalshiSignalRef.current=displayedSignal;candleRef.current=candles;kalshiSpotRef.current=kalshiReferencePrice;},[displayedSignal,candles,kalshiReferencePrice]);
  useEffect(()=>{try{const saved=localStorage.getItem("reality-kalshi-journal-v1");if(saved){const rows=JSON.parse(saved);if(Array.isArray(rows)){setKalshiJournal(rows.slice(-5000));kalshiSeen.current=new Set(rows.map((x:KalshiRecord)=>x.captureKey||x.ticker));}}}catch{}},[]);
  useEffect(()=>{kalshiJournalRef.current=kalshiJournal;try{localStorage.setItem("reality-kalshi-journal-v1",JSON.stringify(kalshiJournal.slice(-5000)));}catch{}},[kalshiJournal]);
  useEffect(()=>{let stopped=false;const load=async()=>{try{const r=await fetch("/api/kalshi/bitcoin/journal",{cache:"no-store"});const d=await r.json();if(!r.ok||!d.ok)throw new Error();const cloudRows=(d.rows??[]).map((x:any):KalshiRecord=>({ticker:x.ticker,eventTicker:x.event_ticker,captureKey:x.capture_key,horizonLabel:x.horizon_label,remainingSeconds:Number(x.remaining_seconds),title:x.title,capturedAt:Date.parse(x.captured_at),closeTime:x.close_time,entrySpot:Number(x.entry_spot),strike:x.strike===null?null:Number(x.strike),capStrike:x.cap_strike===null?null:Number(x.cap_strike),rawModelYes:Number(x.raw_model_yes??x.model_yes),modelYes:Number(x.model_yes),marketYes:x.market_yes===null?null:Number(x.market_yes),confidence:Number(x.confidence),componentScores:x.component_scores??undefined,result:(x.result??undefined) as KalshiRecord["result"],settledAt:x.settled_at?Date.parse(x.settled_at):undefined}));for(const row of cloudRows){syncedSnapshotKeys.current.add(row.captureKey);if(row.result)syncedResultTickers.current.add(row.ticker);}if(!stopped){setCloudSnapshotCount(cloudRows.length);setCloudSettledCount(cloudRows.filter((x:KalshiRecord)=>x.result).length);setCloudComponentCount(cloudRows.filter((x:KalshiRecord)=>x.componentScores&&Object.keys(x.componentScores).length===5).length);setCloudLastSync(new Date());setCloudSyncError("");setKalshiJournal(old=>{const merged=new Map<string,KalshiRecord>();for(const row of old)merged.set(row.captureKey||row.ticker,row);for(const row of cloudRows)merged.set(row.captureKey||row.ticker,row);const next=[...merged.values()].sort((a,b)=>a.capturedAt-b.capturedAt).slice(-5000);kalshiSeen.current=new Set(next.map(x=>x.captureKey||x.ticker));return next;});setJournalSyncStatus("CLOUD SYNC");}}catch{if(!stopped){setJournalSyncStatus("LOCAL BACKUP");setCloudSyncError("Cloud history could not be loaded; local backup remains active.");}}};load();const timer=window.setInterval(load,60000);return()=>{stopped=true;window.clearInterval(timer);};},[]);
  useEffect(()=>{let stopped=false;const sync=async()=>{const snapshots=kalshiJournal.filter(x=>x.captureKey&&x.eventTicker&&x.horizonLabel&&x.componentScores&&[x.componentScores.trend,x.componentScores.meanReversion,x.componentScores.orderFlow,x.componentScores.crossVenue,x.componentScores.funding].every(v=>Number.isFinite(v)&&v>=-1&&v<=1)&&!syncedSnapshotKeys.current.has(x.captureKey)).slice(0,100);const results:{ticker:string;result:"yes"|"no"|"void"}[]=[];const resultTickers=new Set<string>();for(const row of kalshiJournal){if(row.result&&row.captureKey&&syncedSnapshotKeys.current.has(row.captureKey)&&!syncedResultTickers.current.has(row.ticker)&&!resultTickers.has(row.ticker)){results.push({ticker:row.ticker,result:row.result});resultTickers.add(row.ticker);if(results.length>=100)break;}}if(!snapshots.length&&!results.length)return;try{const r=await fetch("/api/kalshi/bitcoin/journal",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({snapshots,results})});const d=await r.json();if(!r.ok||!d.ok)throw new Error();const verify=await fetch("/api/kalshi/bitcoin/journal",{cache:"no-store"});const verified=await verify.json();if(!verify.ok||!verified.ok)throw new Error("Cloud write could not be verified.");const rows=verified.rows??[];const cloudByKey=new Map<string,any>(rows.map((x:any)=>[x.capture_key,x]));const missingSnapshots=snapshots.filter(x=>{const saved=cloudByKey.get(x.captureKey);return !saved||!saved.component_scores||["trend","meanReversion","orderFlow","crossVenue","funding"].some(key=>!Number.isFinite(Number(saved.component_scores[key])));});const missingSettlements=results.filter(x=>!rows.some((saved:any)=>saved.ticker===x.ticker&&saved.result===x.result));if(missingSnapshots.length||missingSettlements.length)throw new Error(`Cloud read-back incomplete: ${missingSnapshots.length} snapshots and ${missingSettlements.length} settlements not verified.`);for(const x of snapshots)syncedSnapshotKeys.current.add(x.captureKey);for(const x of results)syncedResultTickers.current.add(x.ticker);if(!stopped){setJournalSyncStatus("CLOUD SYNC");setCloudSyncError("");setCloudLastSync(new Date());setCloudSnapshotCount(rows.length);setCloudSettledCount(rows.filter((x:any)=>x.result).length);setCloudComponentCount(rows.filter((x:any)=>x.component_scores&&Object.keys(x.component_scores).length===5).length);}}catch{if(!stopped){setJournalSyncStatus("LOCAL BACKUP");setCloudSyncError("Cloud write or verification failed; snapshots will retry.");}}};sync();const timer=window.setInterval(sync,30000);return()=>{stopped=true;window.clearInterval(timer);};},[kalshiJournal]);
  useEffect(()=>{let stopped=false;const load=async()=>{try{const r=await fetch("/api/kalshi/bitcoin",{cache:"no-store"});const d=await r.json();if(!r.ok||!d.ok)throw new Error(d.error||"Kalshi feed unavailable");const markets=(d.markets??[]) as KalshiMarket[];const first=markets[0];const eventMarkets=first?markets.filter(x=>x.eventTicker===first.eventTicker):[];const currentPrice=kalshiSpotRef.current;const currentSignal=kalshiSignalRef.current;const m=eventMarkets.length&&currentPrice?eventMarkets.slice().sort((a,b)=>Math.abs((a.floorStrike??currentPrice)-currentPrice)-Math.abs((b.floorStrike??currentPrice)-currentPrice))[0]:first;if(!stopped){setKalshiMarket(m??null);setKalshiMarketsCount(markets.length);setKalshiStatus(m?"LIVE":"NO OPEN MARKET");setKalshiUpdated(new Date());if(currentPrice){const capturedAt=Date.now();const newRows:KalshiRecord[]=[];for(const contract of eventMarkets){const left=Math.max(0,(Date.parse(contract.closeTime)-capturedAt)/1000);const horizonLabel=getKalshiHorizonLabel(left);const captureKey=contract.ticker+":"+horizonLabel;if(kalshiSeen.current.has(captureKey))continue;const rawProbability=estimateKalshiYesProbability(contract,currentPrice,candleRef.current,currentSignal,left);if(rawProbability===null)continue;const probability=calibrateKalshiProbability(rawProbability,horizonLabel,contract.eventTicker,contract.ticker,kalshiJournalRef.current).probability;const mid=contract.yesBid>0&&contract.yesAsk>0?(contract.yesBid+contract.yesAsk)/2:contract.lastPrice||null;kalshiSeen.current.add(captureKey);newRows.push({ticker:contract.ticker,eventTicker:contract.eventTicker,captureKey,horizonLabel,remainingSeconds:Math.round(left),title:contract.title||contract.subtitle||contract.ticker,capturedAt,closeTime:contract.closeTime,entrySpot:currentPrice,strike:contract.floorStrike??contract.capStrike,capStrike:contract.capStrike,rawModelYes:rawProbability,modelYes:probability,marketYes:mid,confidence:currentSignal.confidence,componentScores:currentSignal.components});}if(newRows.length)setKalshiJournal(old=>[...old,...newRows].slice(-5000));}}}catch{if(!stopped)setKalshiStatus("FEED UNAVAILABLE");}};load();const timer=window.setInterval(load,5000);return()=>{stopped=true;window.clearInterval(timer);};},[]);
  useEffect(()=>{const unresolved=kalshiJournal.filter(x=>!x.result&&Date.parse(x.closeTime)<Date.now()-15000).slice(-25);if(!unresolved.length)return;let stopped=false;const resolve=async()=>{try{const tickers=[...new Set(unresolved.map(x=>x.ticker))].slice(0,25).join(",");const r=await fetch(`/api/kalshi/bitcoin/results?tickers=${encodeURIComponent(tickers)}`,{cache:"no-store"});const d=await r.json();if(!r.ok||!d.ok||stopped)return;const outcomes=new Map<string,string>((d.markets??[]).map((m:KalshiMarket)=>[m.ticker,String(m.result||"").toLowerCase()] as [string,string]));setKalshiJournal(old=>{let changed=false;const next=old.map(x=>{const result=outcomes.get(x.ticker) as "yes"|"no"|"void"|undefined;if(!x.result&&(result==="yes"||result==="no"||result==="void")){changed=true;return {...x,result,settledAt:Date.now()};}return x;});return changed?next:old;});}catch{}};resolve();const timer=window.setInterval(resolve,30000);return()=>window.clearInterval(timer);},[kalshiJournal]);
  const quarterEnd = quarterStart + 900000;
  const test = useMemo(() => runBacktest(history), [history]);
  const settledForecasts=forecastLog.filter(x=>x.exit!==undefined);
  const journalAccuracy=settledForecasts.length?settledForecasts.filter(x=>x.correct).length/settledForecasts.length*100:null;
  const priceEnvelope = price !== null ? {low:price*(1-displayedSignal.expectedMove/100),high:price*(1+displayedSignal.expectedMove/100)} : null;
  const kalshiSecondsLeft=kalshiMarket?Math.max(0,(Date.parse(kalshiMarket.closeTime)-Date.now())/1000):0;
  const kalshiCalibrationInfo=useMemo(()=>{if(!kalshiMarket||!kalshiReferencePrice)return null;const raw=estimateKalshiYesProbability(kalshiMarket,kalshiReferencePrice,candles,displayedSignal,kalshiSecondsLeft);return raw===null?null:calibrateKalshiProbability(raw,getKalshiHorizonLabel(kalshiSecondsLeft),kalshiMarket.eventTicker,kalshiMarket.ticker,kalshiJournal);},[kalshiMarket,kalshiReferencePrice,candles,displayedSignal,kalshiSecondsLeft,kalshiJournal]);
  const componentDiagnostics=useMemo(()=>{const names:[keyof NonNullable<KalshiRecord["componentScores"]>,string][]=[["trend","Trend / momentum"],["meanReversion","Mean reversion"],["orderFlow","Order flow"],["crossVenue","Cross-venue basis"],["funding","Futures funding"]];const byContract=new Map<string,KalshiRecord>();for(const row of kalshiJournal){if(!row.componentScores||(row.result!=="yes"&&row.result!=="no"))continue;const old=byContract.get(row.ticker);if(!old||row.capturedAt>old.capturedAt)byContract.set(row.ticker,row);}const rows=[...byContract.values()];const events=new Set(rows.map(x=>x.eventTicker||x.ticker)).size;return names.map(([key,label])=>{const yes=rows.filter(x=>x.result==="yes"),no=rows.filter(x=>x.result==="no");const mean=(a:KalshiRecord[])=>a.length?a.reduce((sum,x)=>sum+(x.componentScores?.[key]??0),0)/a.length:null;const yesMean=mean(yes),noMean=mean(no);return {key,label,contracts:rows.length,events,yes:yesMean,no:noMean,gap:yesMean===null||noMean===null?null:yesMean-noMean};});},[kalshiJournal]);
  const kalshiYesModel=kalshiCalibrationInfo?.probability??null;
  const kalshiMarketYes=kalshiMarket?(kalshiMarket.yesBid>0&&kalshiMarket.yesAsk>0?(kalshiMarket.yesBid+kalshiMarket.yesAsk)/2:kalshiMarket.lastPrice||null):null;
  const kalshiEdge=kalshiYesModel!==null&&kalshiMarketYes!==null?kalshiYesModel-kalshiMarketYes:null;
  const settledKalshiSnapshots=kalshiJournal.filter(x=>x.result==="yes"||x.result==="no");
  const settledByContract=new Map<string,KalshiRecord>();
  for(const row of settledKalshiSnapshots){const prior=settledByContract.get(row.ticker);if(!prior||row.capturedAt>prior.capturedAt)settledByContract.set(row.ticker,row);}
  const settledKalshi=[...settledByContract.values()];
  const marketBaselineRows=settledKalshi.filter(x=>x.marketYes!==null);
  const shadowValidation=useMemo(()=>runShadowWalkForward(kalshiJournal),[kalshiJournal]);
  const kalshiCalibration=Array.from({length:5},(_,i)=>{const rows=settledKalshi.filter(x=>x.modelYes>=i*.2&&(i===4?x.modelYes<=1:x.modelYes<(i+1)*.2));return {label:`${i*20}–${(i+1)*20}%`,count:rows.length,events:new Set(rows.map(x=>x.eventTicker||x.ticker)).size,predicted:rows.length?avg(rows.map(x=>x.modelYes))*100:null,observed:rows.length?rows.filter(x=>x.result==="yes").length/rows.length*100:null};});
  const kalshiHorizonStats=["10M+","5M+","2M+","30S+","FINAL"].map(label=>{const rows=settledKalshiSnapshots.filter(x=>x.horizonLabel===label);const paired=rows.filter(x=>x.marketYes!==null);const events=new Set(rows.map(x=>x.eventTicker||x.ticker)).size;const brier=(sample:KalshiRecord[])=>sample.length?sample.reduce((v,x)=>v+Math.pow(x.modelYes-(x.result==="yes"?1:0),2),0)/sample.length:null;const marketBrier=paired.length?paired.reduce((v,x)=>v+Math.pow((x.marketYes as number)-(x.result==="yes"?1:0),2),0)/paired.length:null;return {label,count:rows.length,events,hit:rows.length?rows.filter(x=>(x.modelYes>=.5)===(x.result==="yes")).length/rows.length*100:null,brier:brier(rows),pairedModelBrier:brier(paired),marketBrier,pairedCount:paired.length};});
  const change = price !== null && open24 ? (price / open24 - 1) * 100 : null;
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
      <div className="btc-heading"><div className="btc-eyebrow">DIGITAL ASSET INTELLIGENCE</div><h1>Bitcoin <em>Market Desk</em></h1><p>Live BTC/USD monitoring with clock-aligned 15-minute prediction windows.</p></div>
      {error && <div className="btc-error">{error} — retrying automatically.</div>}
      <section className="btc-price-card">
        <div><div className="btc-label">BITCOIN / U.S. DOLLAR</div><div className="btc-price">{price === null ? "Loading…" : money(price)}</div><div className={change !== null && change >= 0 ? "btc-positive" : "btc-negative"}>{change === null ? "—" : `${pct(change)} since rolling 24-hour open`}</div></div>
        <div className="btc-price-meta"><span>MARKET STATUS</span><strong><i /> {feedStatus === "LIVE" ? "LIVE · CONNECTED" : feedStatus}</strong><span>LAST PRICE UPDATE</span><strong>{lastTick ? lastTick.toLocaleTimeString() : "Waiting for feed"}</strong><small>Kraken WebSocket v2 · ticker, trades and order book</small></div>
      </section>
      <section className="btc-panel btc-data-panel"><div className="btc-panel-head"><div><span className="btc-label">CROSS-MARKET INTELLIGENCE</span><h2>Multi-venue & derivatives pulse</h2></div><span className="btc-chip">{freshSpotCount}/3 SPOT FEEDS FRESH</span></div><div className="btc-data-grid"><div><span>KRAKEN BTC/USD</span><strong>{krakenFresh&&price?money(price):"—"}</strong><small>{krakenFresh?"FRESH":"STALE / OFFLINE"}</small></div><div><span>COINBASE BTC/USD</span><strong>{coinbaseFresh&&coinbasePrice?money(coinbasePrice):"—"}</strong><small>{coinbaseFresh?"FRESH":"STALE / OFFLINE"}</small></div><div><span>BINANCE BTC/USDT</span><strong>{binanceFresh&&binancePrice?money(binancePrice):"—"}</strong><small>{binanceFresh?"FRESH":"STALE / OFFLINE"}</small></div><div><span>FUTURES FUNDING</span><strong>{fundingFresh?(fundingRate*100).toFixed(4)+"%":"—"}</strong><small>{fundingFresh?"FRESH":fundingUpdatedAt?"STALE":"NO DATA"}</small></div><div><span>ORDER BOOK DEPTH</span><strong>{bookFresh?"LIVE":"—"}</strong><small>{bookFresh?"FRESH":"STALE / NO DATA"}</small></div><div><span>AGGRESSIVE TRADE FLOW</span><strong>{tradeFresh?"LIVE":"—"}</strong><small>{tradeFresh?"FRESH":"STALE / NO DATA"}</small></div><div><span>CROSS-VENUE BASIS</span><strong>{pct(crossVenue)}</strong><small>Average vs Kraken</small></div></div><p className="btc-model-note">Independent spot feeds and public Binance futures funding. Funding is excluded from the model after three minutes without a successful refresh. Order-book and aggressive-trade inputs are independently excluded after ten seconds without a fresh Kraken update. Kalshi estimates are also withheld when the fresh spot feeds differ by more than 0.15% from lowest to highest; this avoids presenting a confident-looking read during exchange dislocation. Current feed spread: {kalshiSpotDispersion===null?"—":kalshiSpotDispersion.toFixed(3)+"%"} · {kalshiFeedAgreement?"AGREE":"CHECK / DISAGREE"}. Sources can disconnect or update at different speeds; missing feeds are not treated as confirmed signals.</p></section>
      <section className="btc-panel btc-kalshi-panel">
        <div className="btc-panel-head"><div><span className="btc-label">KALSHI CONTRACT INTELLIGENCE</span><h2>Bitcoin 15-minute outcome predictor</h2></div><span className="btc-chip">{kalshiStatus} · {kalshiMarketsCount} OPEN</span></div>
        {kalshiMarket ? <>
          <div className="btc-kalshi-title"><strong>{kalshiMarket.title || kalshiMarket.subtitle || kalshiMarket.ticker}</strong><small>{kalshiMarket.ticker} · settles in {Math.floor(kalshiSecondsLeft/60)}m {Math.floor(kalshiSecondsLeft%60)}s</small></div>
          <div className="btc-kalshi-grid">
            <div><span>CONTRACT STRIKE / TARGET</span><strong>{(kalshiMarket.floorStrike??kalshiMarket.capStrike) ? money((kalshiMarket.floorStrike??kalshiMarket.capStrike) as number) : "Not supplied"}</strong><small>{kalshiMarket.strikeType||"Unknown settlement type"}{kalshiMarket.capStrike?` · cap ${money(kalshiMarket.capStrike)}`:""}</small></div>
            <div><span>MULTI-VENUE BTC PROXY</span><strong>{kalshiReferencePrice ? money(kalshiReferencePrice) : "—"}</strong><small>{kalshiSpotPrices.length} connected spot feeds · median</small></div>
            <div><span>KALSHI YES BID / ASK</span><strong>{(kalshiMarket.yesBid*100).toFixed(1)}¢ / {(kalshiMarket.yesAsk*100).toFixed(1)}¢</strong></div>
            <div><span>MARKET IMPLIED YES</span><strong>{kalshiMarketYes !== null ? (kalshiMarketYes*100).toFixed(1)+"%" : "—"}</strong></div>
            <div><span>VOLUME / OPEN INTEREST</span><strong>{kalshiMarket.volume.toLocaleString()} / {kalshiMarket.openInterest.toLocaleString()}</strong></div>
            <div><span>MODEL VS MARKET EDGE</span><strong>{kalshiEdge === null ? "—" : (kalshiEdge>=0?"+":"")+(kalshiEdge*100).toFixed(1)+" pts"}</strong></div>
          </div>
          <div className="btc-kalshi-verdict">
            <div><span>MODEL-ESTIMATED YES</span><strong>{!krakenFresh || freshSpotCount<2 ? "WAITING FOR 2 FRESH SPOT FEEDS" : !kalshiFeedAgreement ? "WITHHELD · FEEDS DIVERGE" : kalshiYesModel === null ? "WAITING FOR VALID STRIKE" : (kalshiYesModel*100).toFixed(1)+"%"}</strong></div>
            <div><span>MODEL-ESTIMATED NO</span><strong>{kalshiYesModel === null ? "—" : ((1-kalshiYesModel)*100).toFixed(1)+"%"}</strong></div>
            <div><span>CONTRACT LEAN</span><strong>{kalshiYesModel === null ? "NO READ" : kalshiYesModel>=.5 ? "YES" : "NO"}</strong></div>
          </div>
          <p className="btc-model-note">The model estimates the probability of the contract condition at expiry from recent one-minute log-return volatility, remaining time, strike type and a conservatively shrunk short-term drift. Kalshi estimates are withheld unless Kraken is fresh for its one-minute volatility history and at least one additional independent spot feed is fresh (two feeds total). It does not blend in Kalshi prices; those remain a separate benchmark. Unsupported strike structures are shown as no read.</p>
          <p className="btc-model-note">{kalshiCalibrationInfo?.calibrated?`Historical calibration active: ${kalshiCalibrationInfo.samples} prior independent events in this probability band and time window.`:`Raw probability model: ${kalshiCalibrationInfo?.samples??0}/30 prior independent events available for calibration.`}</p>
          <p className="btc-model-note">Market feed refreshed {kalshiUpdated ? kalshiUpdated.toLocaleTimeString() : "—"}. Confirm the contract rules: most Kalshi crypto markets settle using CF Benchmarks index averages, which can differ from exchange spot prices.</p>{kalshiMarket.rules && <p className="btc-model-note"><strong>Contract settlement terms:</strong> {kalshiMarket.rules}</p>}
        </> : <p className="btc-model-note">No currently open KXBTC15M contract was returned. The predictor will reconnect and load the next available market automatically.</p>}
      </section>
      <section className="btc-grid">
        <article className="btc-panel btc-chart-panel">
          <div className="btc-panel-head"><div><span className="btc-label">PRICE ACTION</span><h2>Last 60 minutes</h2></div><span className="btc-chip">1 MIN CANDLES</span></div>
          {candles.length ? <div className="btc-chart"><svg viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label="Bitcoin price trend over the last 60 minutes"><defs><linearGradient id="btcFill" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stopColor="#4d8ff0" stopOpacity=".28"/><stop offset="100%" stopColor="#4d8ff0" stopOpacity="0"/></linearGradient></defs><polygon points={`0,100 ${chart} 100,100`} fill="url(#btcFill)"/><polyline points={chart} fill="none" stroke="#65a4ff" strokeWidth="1.35" vectorEffect="non-scaling-stroke"/></svg><div className="btc-chart-axis"><span>{money(Math.min(...candles.map(c=>c.close)))}</span><span>{money(Math.max(...candles.map(c=>c.close)))}</span></div></div> : <div className="btc-chart-empty">Waiting for live candles…</div>}
          <div className="btc-chart-foot"><span>60 one-minute candles</span><span>OHLC refreshes every 60 seconds</span></div>
        </article>
        <article className="btc-panel btc-predict-panel">
          <div className="btc-panel-head"><div><span className="btc-label">MODEL OUTLOOK</span><h2>Quarter-hour forecast</h2></div><span className="btc-chip">FIXED 15-MIN WINDOW</span></div>
          <div className="btc-model-note">WINDOW: {new Date(quarterStart).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} – {new Date(quarterEnd).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} · NEXT RESET IN {Math.floor(secondsToNext / 60).toString().padStart(2, "0")}:{(secondsToNext % 60).toString().padStart(2, "0")}</div>{signalReady ? <><div className={`btc-direction ${displayedSignal.direction.toLowerCase()}`}><span>BIAS</span><strong>{displayedSignal.direction}</strong><small>{displayedSignal.strength} SIGNAL STRENGTH</small></div>
          <div className="btc-probabilities"><div><span>UP SCORE</span><strong>{displayedSignal.up}%</strong><i><b style={{width:`${displayedSignal.up}%`}} /></i></div><div><span>DOWN SCORE</span><strong>{displayedSignal.down}%</strong><i><b style={{width:`${displayedSignal.down}%`}} /></i></div><div><span>SIDEWAYS SCORE</span><strong>{displayedSignal.sideways}%</strong><i><b style={{width:`${displayedSignal.sideways}%`}} /></i></div></div>
          <p className="btc-model-note">These are directional model scores, not calibrated probabilities. The directional score is locked for this quarter-hour window and refreshed at :00, :15, :30, and :45; it is not a calibrated probability. Signal intensity is a heuristic strength index based on ensemble score and factor agreement—not a probability, confidence interval, or measured accuracy.</p>
          <div className="btc-confidence-grid"><div><span>SIGNAL INTENSITY INDEX</span><strong>{displayedSignal.confidence}/100</strong></div><div><span>EXPECTED 15-MIN MOVE</span><strong>±{displayedSignal.expectedMove.toFixed(3)}%</strong></div><div><span>MARKET REGIME</span><strong>{displayedSignal.regime}</strong></div><div><span>MODEL AGREEMENT</span><strong>{displayedSignal.agreement}%</strong></div></div>{priceEnvelope&&<p className="btc-model-note">Indicative volatility envelope: {money(priceEnvelope.low)} – {money(priceEnvelope.high)}. This is not a calibrated probability or guaranteed trading range.</p>}<p className="btc-model-note">Window starts on the quarter-hour. Next scheduled refresh: {new Date(quarterEnd).toLocaleTimeString()}.</p></> : <div className="btc-direction sideways"><span>MODEL STATUS</span><strong>NO SIGNAL</strong><small>Waiting for fresh Kraken price feed and at least 25 candles.</small></div>}
        </article>
      </section>
      <section className="btc-panel btc-signals"><div className="btc-panel-head"><div><span className="btc-label">SIGNAL BREAKDOWN</span><h2>What the model is reading</h2></div></div><div className="btc-reasons">{displayedSignal.reasons.map((reason, i) => <div key={i}><span>0{i+1}</span><p>{reason}</p></div>)}</div></section>
      <section className="btc-panel btc-backtest">
        <div className="btc-panel-head"><div><span className="btc-label">HISTORICAL VALIDATION</span><h2>15-minute backtest</h2></div><span className="btc-chip">KRAKEN 1-MIN DATA</span></div>
        <p className="btc-model-note">Walk-forward simulation: each signal uses only completed candles available at that point, then checks the price 15 minutes later. Test windows do not overlap. Neutral signals are excluded from directional accuracy; a simple prior-15-minute momentum baseline is scored on the same directional cases. Three-class Brier score evaluates UP/DOWN/SIDEWAYS scores on every test window, including neutral and flat outcomes, against a 1/3 no-skill baseline.</p>
        <div className="btc-backtest-stats">
          <div><span>DIRECTIONAL ACCURACY</span><strong>{test.tested ? `${test.accuracy.toFixed(1)}%` : "—"}</strong><small>{test.tested? `95% interval ${test.accuracyLow.toFixed(1)}–${test.accuracyHigh.toFixed(1)}%`:"Insufficient sample"}</small></div>
          <div><span>TESTED SIGNALS</span><strong>{test.tested.toLocaleString()}</strong></div>
          <div><span>CORRECT</span><strong>{test.correct.toLocaleString()}</strong></div>
          <div><span>NEUTRAL SIGNALS</span><strong>{test.neutral.toLocaleString()}</strong></div><div><span>FLAT PRICE OUTCOMES</span><strong>{test.flatActual.toLocaleString()}</strong></div><div><span>SIGNAL COVERAGE</span><strong>{test.coverage.toFixed(1)}%</strong></div><div><span>15-MIN MOMENTUM BASELINE</span><strong>{test.tested?test.baselineAccuracy.toFixed(1)+'%':'—'}</strong></div><div><span>MODEL LIFT VS BASELINE</span><strong>{test.tested?((test.accuracy-test.baselineAccuracy)>=0?'+':'')+(test.accuracy-test.baselineAccuracy).toFixed(1)+' pts':'—'}</strong></div><div><span>3-CLASS BRIER SCORE</span><strong>{test.scoredWindows?test.brier.toFixed(3):"—"}</strong><small>Lower is better · 0 perfect</small></div><div><span>NO-SKILL BRIER BASELINE</span><strong>{test.scoredWindows?test.baselineBrier.toFixed(3):"—"}</strong></div>
        </div>
        <div className="btc-chart-foot"><span>{test.tested ? `${test.up} UP · ${test.down} DOWN signals` : "Waiting for enough historical candles"}</span><span>{testUpdated ? `Calculated ${testUpdated.toLocaleTimeString()}` : "Not yet calculated"}</span></div>
        <p className="btc-model-note">This is a short-history walk-forward diagnostic using recent Kraken candles, not an independent out-of-sample study. The directional baseline is prior-15-minute momentum on the same scored cases. The 95% Wilson interval shows sampling uncertainty. Three-class Brier score includes every non-overlapping test window and is compared with a 1/3 no-skill forecast. Small future moves inside a volatility-based noise band are excluded from directional accuracy. It excludes fees, slippage and latency. Treat small samples as unreliable; historical accuracy is not a promise of future results.</p>
      </section>
      <section className="btc-panel btc-backtest"><div className="btc-panel-head"><div><span className="btc-label">CONTINUOUS EVALUATION</span><h2>Prediction journal</h2></div><span className="btc-chip">SAVED ON THIS DEVICE</span></div><div className="btc-backtest-stats"><div><span>SETTLED WINDOWS</span><strong>{settledForecasts.length}</strong></div><div><span>JOURNAL HIT RATE</span><strong>{journalAccuracy===null?"—":journalAccuracy.toFixed(1)+"%"}</strong></div><div><span>ACTIVE WINDOW</span><strong>{forecastLog.some(x=>x.exit===undefined)?"TRACKING":"—"}</strong></div></div><div className="btc-journal">{forecastLog.slice(-5).reverse().map(item=><div key={item.start}><span>{new Date(item.start).toLocaleString()}</span><strong>{item.direction}</strong><small>{item.exit===undefined?"PENDING":item.correct?"CORRECT":"INCORRECT"} · model index {item.confidence}% · entry {money(item.entry)}{item.exit?" · exit "+money(item.exit):""}</small></div>)}</div><p className="btc-model-note">Each quarter-hour forecast is stored in this browser and scored at the next boundary. The journal is device-local, needs the page open to record each boundary, and does not automatically retrain the model. Model confidence is an uncalibrated index, not a true probability.</p></section>
      <section className="btc-panel btc-backtest"><div className="btc-panel-head"><div><span className="btc-label">KALSHI MODEL VALIDATION</span><h2>Contract outcome scorecard</h2></div><span className="btc-chip">{journalSyncStatus}</span></div><div className="btc-backtest-stats"><div><span>CLOUD SNAPSHOTS</span><strong>{cloudSnapshotCount}</strong></div><div><span>CLOUD SETTLED</span><strong>{cloudSettledCount}</strong></div><div><span>CLOUD COMPONENT DATA</span><strong>{cloudComponentCount}</strong></div><div><span>LAST VERIFIED SYNC</span><strong>{cloudLastSync?cloudLastSync.toLocaleTimeString(): "—"}</strong></div></div>{cloudSyncError?<p className="btc-model-note">{cloudSyncError}</p>:<p className="btc-model-note">Cloud counts are read back from Supabase after sync; component coverage counts records with all five factor scores. Local browser storage remains the fallback.</p>}<div className="btc-model-note"><strong>SHADOW WALK-FORWARD OPTIMIZER · {shadowValidation.status}</strong><br />Chronological 70/30 event split; training and holdout events are kept separate. The candidate combines raw model probability with the five captured component scores, is fit only on earlier events, and is blended 50/50 with the raw estimate. It remains shadow-only and never changes live weights. Training: {shadowValidation.trainEvents} events / {shadowValidation.trainContracts} contracts · Holdout: {shadowValidation.testEvents} events / {shadowValidation.testContracts} contracts. Baseline holdout Brier: {shadowValidation.baselineBrier===null?"—":shadowValidation.baselineBrier.toFixed(4)} · Candidate: {shadowValidation.candidateBrier===null?"—":shadowValidation.candidateBrier.toFixed(4)} · Relative change: {shadowValidation.improvement===null?"—":(shadowValidation.improvement>0?"+":"")+shadowValidation.improvement.toFixed(1)+"%"} · 95% event-bootstrap CI: {shadowValidation.improvementLower95===null?"—":shadowValidation.improvementLower95.toFixed(1)+"% to "+(shadowValidation.improvementUpper95??0).toFixed(1)+"%"} {shadowValidation.status==="COLLECTING"?"Requires at least 50 training events and 30 unseen holdout events.":shadowValidation.status==="VALIDATED"?"The candidate improved holdout Brier with a positive 95% event-bootstrap interval; rolling validation is still required before any live weight change.":shadowValidation.status==="NO IMPROVEMENT"?"The candidate is worse than baseline with a negative 95% event-bootstrap interval; production weights remain unchanged.":"The holdout evidence is inconclusive; production weights remain unchanged."}</div><div className="btc-backtest-stats"><div><span>FORECAST SNAPSHOTS</span><strong>{kalshiJournal.length}</strong></div><div><span>UNIQUE CONTRACTS</span><strong>{new Set(kalshiJournal.map(x=>x.ticker)).size}</strong></div><div><span>15-MIN EVENTS</span><strong>{new Set(kalshiJournal.map(x=>x.eventTicker)).size}</strong></div><div><span>SETTLED CONTRACTS</span><strong>{settledKalshi.length}</strong></div><div><span>YES/NO HIT RATE</span><strong>{(()=>{const a=settledKalshi;return a.length?(a.filter(x=>(x.modelYes>=.5)===(x.result==="yes")).length/a.length*100).toFixed(1)+"%":"—";})()}</strong></div><div><span>BRIER SCORE</span><strong>{(()=>{const a=settledKalshi;return a.length?(a.reduce((v,x)=>v+Math.pow(x.modelYes-(x.result==="yes"?1:0),2),0)/a.length).toFixed(3):"—";})()}</strong></div><div><span>MARKET BRIER BASELINE</span><strong>{(()=>{const a=marketBaselineRows;return a.length?(a.reduce((v,x)=>v+Math.pow((x.marketYes as number)-(x.result==="yes"?1:0),2),0)/a.length).toFixed(3):"—";})()}</strong></div></div><div className="btc-calibration"><div><span>YES PROBABILITY BAND</span><span>MODEL AVG / ACTUAL YES · SAMPLE</span></div>{kalshiCalibration.map(b=><div key={b.label}><span>{b.label}</span><strong>{b.predicted===null?"—":b.predicted.toFixed(1)+"%"} / {b.observed===null?"—":b.observed.toFixed(1)+"%"}</strong><small>{b.count} contracts · {b.events} events</small></div>)}</div><div className="btc-calibration"><div><span>MODEL COMPONENT</span><span>AVG SCORE · YES / NO</span><span>YES−NO GAP · CONTRACTS / EVENTS</span></div>{componentDiagnostics.map(b=><div key={b.key}><span>{b.label}</span><strong>{b.yes===null?"—":b.yes.toFixed(2)} / {b.no===null?"—":b.no.toFixed(2)}</strong><small>{b.gap===null?"—":(b.gap>0?"+":"")+b.gap.toFixed(2)} · {b.contracts} contracts / {b.events} events</small></div>)}</div><div className="btc-calibration"><div><span>TIME TO SETTLEMENT</span><span>HIT RATE · MODEL / MARKET BRIER</span><span>INDEPENDENT EVENTS</span></div>{kalshiHorizonStats.map(b=><div key={b.label}><span>{b.label}</span><strong>{b.hit===null?"—":b.hit.toFixed(1)+"%"} · "+(b.pairedModelBrier===null?"—":b.pairedModelBrier.toFixed(3))+" / "+(b.marketBrier===null?"—":b.marketBrier.toFixed(3))}</strong><small>{b.count} forecasts · {b.events} events · paired {b.pairedCount}</small></div>)}</div><div className="btc-journal">{kalshiJournal.slice(-8).reverse().map(x=><div key={x.captureKey||x.ticker}><span>{x.ticker}</span><strong>{(x.modelYes*100).toFixed(1)}% YES</strong><small>{x.result?("SETTLED "+x.result.toUpperCase()):"PENDING SETTLEMENT"} · {x.horizonLabel||"first seen"} · captured {new Date(x.capturedAt).toLocaleTimeString()} · spot {money(x.entrySpot)} · strike {x.strike?money(x.strike):"—"}</small></div>)}</div><p className="btc-model-note">The app records snapshots at multiple time-to-expiry bands for each contract, once per band per browser. Component diagnostics use only the latest saved pre-expiry score per settled contract to avoid counting repeated horizon snapshots as independent samples. YES-versus-NO component gaps are descriptive associations, not standalone accuracy rates or proof that a component caused the outcome; contracts in the same event remain correlated. No component weights change automatically. Settlement results are checked against the public Kalshi market record. Brier score measures probability quality (lower is better; 0 is perfect). The market Brier baseline helps reveal whether the model adds value beyond Kalshi prices. Calibration rows compare predicted YES bands with the observed YES rate; contracts in one 15-minute event are correlated, so unique event count matters more than raw contract count. Cloud history syncs across devices when connected; the browser also keeps a local backup. Keep the page open to capture live forecast snapshots. Early captures may occur after a contract has opened. The model uses the median of connected Kraken, Coinbase and Binance spot feeds as a proxy, not the official CF Benchmarks settlement index.</p></section>
      <section className="btc-risk"><strong>Risk notice</strong><p>Bitcoin can move sharply in either direction. A 15-minute outlook is uncertain and can be wrong, especially during news, low-liquidity periods, or sudden volatility. Informational only—not investment advice or an instruction to trade.</p></section>
      <footer className="btc-footer">REALITY OS · MARKET DESK <span>{candles.length ? `${candles.length} LIVE CANDLES · ${history.length} HISTORY CANDLES` : "CONNECTING TO EXCHANGE"}</span></footer>
    </main>
  );
}