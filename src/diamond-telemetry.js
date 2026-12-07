// Read-only stock arithmetic, never an AE2 calculation or submission.
import { CANNON_ME_RESERVE } from './me-stock.js';
export const DIAMOND_ITEMS = ['minecraft:diamond', 'minecraft:diamond_block',
  'mysticalagriculture:diamond_essence', ...Array.from({length:9},(_,i)=>`allthecompressed:diamond_block_${i+1}x`)];
const safe = n => n <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(n) : null;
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
    activePatternRoute:null,exactAdditional4x:null,additionalOrdinaryBound:null,additional4xBound:null,
    existing4x:report?.items?.['allthecompressed:diamond_block_4x']?.[0]??null};
  if (reasons.some(r=>['missing-stock','stale-stock','other-source','non-simultaneous-stock','missing-items','possibly-saturated-count'].includes(r))) return result;
  const usable=id=>BigInt(Math.max(0,report.items[id][0]-CANNON_ME_RESERVE));
  const ordinary=(usable('minecraft:diamond')+usable('mysticalagriculture:diamond_essence')/9n)/9n;
  let blocks=usable('minecraft:diamond_block')+ordinary;
  for(let tier=1;tier<=9;tier++) if(tier!==4) blocks+=usable(`allthecompressed:diamond_block_${tier}x`)*9n**BigInt(tier);
  return {...result,status:'conditional-inventory-bound',additionalOrdinaryBound:safe(ordinary),additional4xBound:safe(blocks/6561n)};
}
