// Read-only stock arithmetic, never an AE2 calculation or submission.
import { CANNON_ME_RESERVE } from './me-stock.js';
export const DIAMOND_ITEMS = ['minecraft:diamond', 'minecraft:diamond_block',
  'mysticalagriculture:diamond_essence', ...Array.from({length:9},(_,i)=>`allthecompressed:diamond_block_${i+1}x`)];
const safe = n => n <= BigInt(Number.MAX_SAFE_INTEGER) && n >= -BigInt(Number.MAX_SAFE_INTEGER) ? Number(n) : null;

// Standard-route diamond equivalents, in ninths: no rounding during conversions.
export function diamondHistory(stock, rows = [], time = Date.now()) {
  const result = {status:'insufficient-history', source:stock?.source??null, sampleCount:0,
    from:null, to:stock?.at??null, windowMinutes:null, netDiamonds:null, ratePerHour:null,
    stable:false, equivalentDiamonds:null};
  const total = row => {
    const n = DIAMOND_ITEMS.map(id=>row?.counts?.[`diamond-input-v1/${id}`]);
    if (n.some(v=>!Number.isSafeInteger(v)||v<0||v===Number.MAX_SAFE_INTEGER)) return null;
    let units=BigInt(n[2])+BigInt(n[0])*9n+BigInt(n[1])*81n;
    for(let i=3;i<n.length;i++) units+=BigInt(n[i])*81n*9n**BigInt(i-2);
    return safe(units)===null ? null : units;
  };
  const current=total(stock);
  if(current===null) return {...result,status:'incomplete-or-capped'};
  result.equivalentDiamonds=Number(current)/9;
  if(!Number.isFinite(Date.parse(stock?.at))||time-Date.parse(stock.at)>120000||time<Date.parse(stock.at)) return {...result,status:'stale'};
  // Never sum networks or compare distinct source labels; retain only a contiguous
  // complete same-source run, so a producer switch/incomplete report breaks history.
  const ordered=[...rows,stock].filter(r=>Date.parse(r.at)<=Date.parse(stock.at))
    .sort((a,b)=>Date.parse(a.at)-Date.parse(b.at));
  const points=[];
  for(const row of ordered) {
    const value=total(row), t=Date.parse(row.at);
    if(row.source!==stock.source||value===null||!Number.isFinite(t)) {points.length=0;continue;}
    if(Date.parse(stock.at)-t>3600000) continue;
    const last=points.at(-1);
    if(last?.t===t) {points[points.length-1]={t,value};continue;}
    if(last && t-last.t>660000) points.length=0;
    points.push({t,value});
  }
  result.sampleCount=points.length;
  if(points.length<2) return result;
  const first=points[0],last=points.at(-1),duration=last.t-first.t;
  if(duration<=0) return result;
  result.from=new Date(first.t).toISOString(); result.windowMinutes=duration/60000;
  result.netDiamonds=Number(last.value-first.value)/9;
  result.ratePerHour=result.netDiamonds/(duration/3600000);
  result.status=result.ratePerHour<=0?'non-positive':'measuring';
  const rates=points.slice(1).map((p,i)=>Number(p.value-points[i].value)/9/((p.t-points[i].t)/3600000));
  result.stable=points.length>=4 && duration>=300000 && rates.every(r=>r>0 && r>=result.ratePerHour*0.5 && r<=result.ratePerHour*1.5);
  if(result.stable) result.status='stable-positive';
  return result;
}
export function diamondTelemetry(report, stock, time = Date.now()) {
  const reasons = ['active-pattern-closure-unavailable', 'reservations-unavailable', 'variants-aggregated', 'provider-cpu-availability-unavailable', 'source-label-not-grid-identity'];
  const ageMs = report ? time-Date.parse(report.at) : null;
  const missing = DIAMOND_ITEMS.filter(id => !Number.isSafeInteger(report?.items?.[id]?.[0]) || report.items[id][0]<0);
  if (!report) reasons.push('missing-stock');
  if (report && (!Number.isFinite(ageMs) || ageMs<0 || ageMs>120000)) reasons.push('stale-stock');
  if (report && report.source!==stock?.source) reasons.push('other-source');
  if (report && (!Number.isFinite(Date.parse(stock?.at)) || Math.abs(Date.parse(report.at)-Date.parse(stock?.at))>5000)) reasons.push('non-simultaneous-stock');
  if (missing.length) reasons.push('missing-items');
  if (DIAMOND_ITEMS.some(id=>report?.items?.[id]?.[0]===Number.MAX_SAFE_INTEGER)) reasons.push('possibly-saturated-count');
  const result={status:'unknown',source:report?.source??null,at:report?.at??null,ageMs,missing,reasons,
    reserve:CANNON_ME_RESERVE,reservePolicy:'500 per input; existing 4x excluded; other commitments unknown',
    inventory:Object.fromEntries(DIAMOND_ITEMS.map(id=>[id,report?.items?.[id]?.[0]??null])),
    assumedRoute:{essencePerDiamond:9,diamondsPerBlock:9,compressionFactor:9,verifiedActive:false},
    activePatternRoute:null,exactAdditional4x:null,additionalOrdinaryBound:null,additional4xBound:null,additionalDiamondEquivalent:null,
    existing4x:report?.items?.['allthecompressed:diamond_block_4x']?.[0]??null};
  if (reasons.some(r=>['missing-stock','stale-stock','other-source','non-simultaneous-stock','missing-items','possibly-saturated-count'].includes(r))) return result;
  const usable=id=>BigInt(Math.max(0,report.items[id][0]-CANNON_ME_RESERVE));
  const ordinary=(usable('minecraft:diamond')+usable('mysticalagriculture:diamond_essence')/9n)/9n;
  let blocks=usable('minecraft:diamond_block')+ordinary;
  for(let tier=1;tier<=9;tier++) if(tier!==4) blocks+=usable(`allthecompressed:diamond_block_${tier}x`)*9n**BigInt(tier);
  return {...result,status:'conditional-inventory-bound',additionalOrdinaryBound:safe(ordinary),additional4xBound:safe(blocks/6561n),additionalDiamondEquivalent:safe(blocks*9n+(usable('minecraft:diamond')+usable('mysticalagriculture:diamond_essence')/9n)%9n)};
}
