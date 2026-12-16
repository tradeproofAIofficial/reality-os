import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
const secretKeys = Deno.env.get("SUPABASE_SECRET_KEYS");
const adminKey = (secretKeys ? JSON.parse(secretKeys).default : undefined) ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
if (!adminKey) throw new Error("Supabase server key is not configured.");
const admin = createClient(supabaseUrl, adminKey, { auth: { persistSession: false, autoRefreshToken: false } });
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
const clamp = (n:number, lo:number, hi:number) => Math.max(lo, Math.min(hi, n));
const avg = (a:number[]) => a.length ? a.reduce((s,v)=>s+v,0)/a.length : 0;
const median = (a:number[]) => { const x=[...a].sort((a,b)=>a-b); return x.length ? (x.length%2 ? x[(x.length-1)/2] : (x[x.length/2-1]+x[x.length/2])/2) : null; };
const normalCdf = (x:number) => { const t=1/(1+0.2316419*Math.abs(x)); const d=0.3989422804*Math.exp(-x*x/2); const p=1-d*t*(0.319381530+t*(-0.356563782+t*(1.781477978+t*(-1.821255978+t*1.330274429)))); return x>=0?p:1-p; };
const ema = (a:number[], p:number) => { if(!a.length)return 0; const k=2/(p+1); return a.reduce((v,x,i)=>i?x*k+v*(1-k):x,a[0]); };
const horizon = (s:number) => s>600?"10M+":s>300?"5M+":s>120?"2M+":s>30?"30S+":"FINAL";
async function getJson(url:string) {
  const r=await fetch(url,{cache:"no-store",headers:{Accept:"application/json"},signal:AbortSignal.timeout(9000)});
  if(!r.ok) throw new Error("Upstream HTTP "+r.status+" from "+new URL(url).hostname);
  return await r.json();
}
function rsi(values:number[]) {
  if(values.length<15)return 50;
  const changes=values.slice(1).map((v,i)=>v-values[i]).slice(-14);
  const gains=avg(changes.map(x=>Math.max(x,0))), losses=avg(changes.map(x=>Math.max(-x,0)));
  return losses===0?100:100-100/(1+gains/losses);
}
function probability(m:any, spot:number, closes:number[], direction:string) {
  const kind=String(m.strike_type??"").toLowerCase(), lower=Number(m.floor_strike)||null, upper=Number(m.cap_strike)||null;
  if(!kind||(!kind.includes("greater")&&!kind.includes("less")&&!kind.includes("between")))return null;
  if(kind.includes("between")&&(!lower||!upper||upper<=lower))return null;
  const threshold=kind.includes("less")?(upper??lower):lower;
  if(!kind.includes("between")&&(!threshold||threshold<=0))return null;
  if(closes.length<13)return null;
  const rets=closes.slice(1).map((v,i)=>Math.log(v/closes[i]));
  const mu=avg(rets), sigma=Math.sqrt(avg(rets.map(x=>(x-mu)**2)));
  if(!Number.isFinite(sigma)||sigma<0.000001)return null;
  const minutes=Math.max(1/60,Number(m.__secondsLeft)/60);
  const momentum=closes.length>=6?Math.log(closes.at(-1)!/closes.at(-6)!)/5:0;
  const drift=mu*.25+clamp(momentum*.12,-sigma*.35,sigma*.35)+(direction==="UP"?sigma*.025:direction==="DOWN"?-sigma*.025:0);
  const future=sigma*Math.sqrt(minutes);
  const above=(strike:number)=>normalCdf((Math.log(spot/strike)+drift*minutes)/future);
  if(kind.includes("between"))return clamp(above(lower!)-above(upper!),0,1);
  const p=above(threshold!);
  return kind.includes("less")?clamp(1-p,0,1):clamp(p,0,1);
}
function components(candles:any[], book:number, flow:number, cross:number, funding:number) {
  const closes=candles.map(x=>x.close), recent=candles.slice(-15);
  const fast=ema(closes.slice(-30),9), slow=ema(closes.slice(-30),21);
  const momentum=closes.length>=6?(closes.at(-1)!/closes.at(-6)!-1)*100:0;
  const drift=recent.length>1?(recent.at(-1).close/recent[0].close-1)*100:0;
  const trend=clamp((fast/slow-1)*180+momentum*8+drift*3,-1,1);
  const meanReversion=clamp((50-rsi(closes))/35-(closes.at(-1)!/ema(closes.slice(-30),20)-1)*90,-1,1);
  const orderFlow=clamp(book*.58+flow*.42,-1,1);
  const crossVenue=clamp(cross*12,-1,1);
  const derivatives=clamp(-funding*1400,-1,1);
  const score=trend*.38+meanReversion*.12+orderFlow*.28+crossVenue*.14+derivatives*.08;
  return {scores:{trend,meanReversion,orderFlow,crossVenue,funding:derivatives},score,direction:score>.12?"UP":score<-.12?"DOWN":"SIDEWAYS",confidence:Math.round(clamp(48+Math.abs(score)*24+Math.max(-12,(50-50)*.18),45,82))};
}
function dollars(value:any, fallback:any=0) {
  const n=Number(value??fallback);
  return Number.isFinite(n)?n:0;
}
Deno.serve(async (req:Request) => {
  if(req.method!=="POST"&&req.method!=="GET")return json({ok:false,error:"Method not allowed"},405);
  const supplied=req.headers.get("x-kalshi-ingest-secret")??"";
  if(!supplied)return json({ok:false,error:"Unauthorized"},401);
  const {data:config,error:configError}=await admin.from("kalshi_ingest_config").select("secret").eq("id",1).single();
  if(configError||!config?.secret||supplied.length!==config.secret.length||![...supplied].every((c,i)=>c===config.secret[i]))return json({ok:false,error:"Unauthorized"},401);
  const started=Date.now();
  try {
    const [marketPayload,krakenOhlc,krakenBook,krakenTrades,coinbase,bitstamp,fundingPayload]=await Promise.all([
      getJson("https://api.elections.kalshi.com/trade-api/v2/markets?series_ticker=KXBTC15M&status=open&limit=100"),
      getJson("https://api.kraken.com/0/public/OHLC?pair=XBTUSD&interval=1"),
      getJson("https://api.kraken.com/0/public/Depth?pair=XBTUSD&count=10"),
      getJson("https://api.kraken.com/0/public/Trades?pair=XBTUSD"),
      getJson("https://api.exchange.coinbase.com/products/BTC-USD/ticker").catch(()=>null),
      getJson("https://www.bitstamp.net/api/v2/ticker/btcusd/").catch(()=>null),
      getJson("https://www.okx.com/api/v5/public/funding-rate?instId=BTC-USDT-SWAP").catch(()=>({data:[]}))
    ]);
    const ohlcKey=Object.keys(krakenOhlc.result??{}).find(k=>k!=="last");
    const candleRows=ohlcKey?(krakenOhlc.result[ohlcKey]??[]):[];
    const candles=candleRows.map((r:any)=>({time:Number(r[0])*1000,open:Number(r[1]),high:Number(r[2]),low:Number(r[3]),close:Number(r[4])})).filter((x:any)=>x.close>0).slice(-40);
    if(candles.length<25)throw new Error("Kraken one-minute history is not ready.");
    if(Date.now()-candles.at(-1)!.time>120000)throw new Error("Kraken candle feed is stale; capture withheld.");
    const kPrice=candles.at(-1)!.close, cPrice=Number(coinbase?.price), bPrice=Number(bitstamp?.last);
    const prices=[kPrice,cPrice,bPrice].filter(x=>Number.isFinite(x)&&x>0);
    if(prices.length<2)throw new Error("Fewer than two independent spot feeds are available.");
    const spot=median(prices)!;
    const spread=(Math.max(...prices)-Math.min(...prices))/spot*100;
    if(spread>.15)throw new Error("Spot venues diverged by "+spread.toFixed(3)+"%; forecast capture withheld.");
    const bookKey=Object.keys(krakenBook.result??{}).find(k=>k!=="last");
    const book=bookKey?krakenBook.result[bookKey]:null;
    const bids=(book?.bids??[]).map((x:any)=>Number(x[1])), asks=(book?.asks??[]).map((x:any)=>Number(x[1]));
    const bidVol=avg(bids),askVol=avg(asks),bookImbalance=(bidVol+askVol)>0?(bidVol-askVol)/(bidVol+askVol):0;
    const tradeKey=Object.keys(krakenTrades.result??{}).find(k=>k!=="last");
    const trades=tradeKey?(krakenTrades.result[tradeKey]??[]):[];
    const recentTrades=trades.slice(-100);
    const buy=recentTrades.filter((x:any)=>x[3]==="b").reduce((s:number,x:any)=>s+Number(x[1]),0);
    const sell=recentTrades.filter((x:any)=>x[3]==="s").reduce((s:number,x:any)=>s+Number(x[1]),0);
    const flow=(buy+sell)>0?(buy-sell)/(buy+sell):0;
    const externalPrices=[cPrice,bPrice].filter(x=>Number.isFinite(x)&&x>0);
    const cross=externalPrices.length?(avg(externalPrices)-kPrice)/kPrice:0;
    const fundingRate=Number(fundingPayload.data?.[0]?.fundingRate??0);
    const feature=components(candles,bookImbalance,flow,cross,fundingRate);
    const markets=(marketPayload.markets??[]).filter((m:any)=>m.event_ticker&&/^KXBTC15M-/.test(String(m.ticker??""))&&Date.parse(String(m.close_time??m.expected_expiration_time??""))>Date.now());
    const first=markets[0];
    const eventMarkets=first?markets.filter((m:any)=>m.event_ticker===first.event_ticker):[];
    const {data:history,error:historyError}=await admin.from("kalshi_prediction_snapshots")
      .select("ticker,event_ticker,horizon_label,captured_at,close_time,raw_model_yes,model_yes,result")
      .order("captured_at",{ascending:false}).limit(5000);
    if(historyError)throw new Error("Could not load calibration history.");
    const now=Date.now(), snapshots:any[]=[];
    for(const market of eventMarkets){
      const close=market.close_time??market.expected_expiration_time;
      const left=(Date.parse(close)-now)/1000;
      if(left<=0||left>900)continue;
      const label=horizon(left),captureKey=String(market.ticker)+":"+label;
      const duplicate=(history??[]).some((r:any)=>r.ticker===market.ticker&&r.horizon_label===label);
      if(duplicate)continue;
      const p=probability({...market,__secondsLeft:left},spot,candles.map((x:any)=>x.close),feature.direction);
      if(p===null)continue;
      const bin=Math.min(9,Math.floor(p*10)),byEvent=new Map<string,any>();
      for(const row of history??[]){
        if(row.horizon_label!==label||row.event_ticker===market.event_ticker||(row.result!=="yes"&&row.result!=="no")||Math.min(9,Math.floor(Number(row.raw_model_yes??row.model_yes)*10))!==bin)continue;
        const key=row.event_ticker||row.ticker,prior=byEvent.get(key);
        if(!prior||Date.parse(row.captured_at)>Date.parse(prior.captured_at))byEvent.set(key,row);
      }
      const sample=[...byEvent.values()];
      const calibrated=sample.length>=30?clamp((sample.filter(x=>x.result==="yes").length+p*20)/(sample.length+20),.005,.995):p;
      const yesBid=dollars(market.yes_bid_dollars,market.yes_bid/100),yesAsk=dollars(market.yes_ask_dollars,market.yes_ask/100),last=dollars(market.last_price_dollars,market.last_price/100);
      const marketYes=yesBid>0&&yesAsk>0?(yesBid+yesAsk)/2:last>0?last:null;
      snapshots.push({
        capture_key:captureKey,ticker:market.ticker,event_ticker:market.event_ticker,horizon_label:label,
        remaining_seconds:Math.round(left),title:String(market.title??market.subtitle??market.ticker).slice(0,500),
        captured_at:new Date(now).toISOString(),close_time:new Date(close).toISOString(),entry_spot:spot,
        strike:Number(market.floor_strike??0)||Number(market.cap_strike??0)||null,
        cap_strike:Number(market.cap_strike??0)||null,raw_model_yes:p,model_yes:calibrated,market_yes:marketYes,
        confidence:feature.confidence,component_scores:feature.scores
      });
    }
    let saved=0;
    if(snapshots.length){
      const {data,error}=await admin.from("kalshi_prediction_snapshots").upsert(snapshots,{onConflict:"capture_key",ignoreDuplicates:true}).select("capture_key");
      if(error)throw new Error("Snapshot save failed: "+error.message);
      saved=data?.length??0;
    }
    const {data:unresolved,error:unresolvedError}=await admin.from("kalshi_prediction_snapshots")
      .select("ticker").is("result",null).lt("close_time",new Date(now-15000).toISOString()).order("close_time",{ascending:true}).limit(20);
    if(unresolvedError)throw new Error("Could not load unresolved contracts.");
    const tickers=[...new Set((unresolved??[]).map((x:any)=>x.ticker))];
    let settled=0;
    const results=await Promise.all(tickers.map(async ticker=>{
      try{
        const payload=await getJson("https://api.elections.kalshi.com/trade-api/v2/markets/"+encodeURIComponent(ticker));
        const m=payload.market??payload.data?.market??payload.data??payload;
        const result=String(m.result??m.outcome??"").toLowerCase();
        if(result!=="yes"&&result!=="no"&&result!=="void")return null;
        return {ticker,result,settled_at:new Date().toISOString()};
      }catch{return null;}
    }));
    for(const result of results.filter(Boolean) as any[]){
      const {data,error}=await admin.from("kalshi_prediction_snapshots").update({result:result.result,settled_at:result.settled_at}).eq("ticker",result.ticker).is("result",null).select("ticker");
      if(error)throw new Error("Settlement save failed.");
      settled+=data?.length??0;
    }
    return json({ok:true,source:"Kalshi + Kraken + Coinbase + Bitstamp (OKX funding when available)",captured:saved,settled,markets:markets.length,spot,venueSpreadPct:spread,componentScores:feature.scores,elapsedMs:Date.now()-started});
  }catch(error){
    return json({ok:false,error:error instanceof Error?error.message:"Collector failed.",elapsedMs:Date.now()-started},502);
  }
});
