import test from 'node:test';
import assert from 'node:assert/strict';
import * as telemetry from '../src/diamond-telemetry.js';
const base=Date.parse('2026-12-07T09:00:00Z');
const sample=(minute,extra={},source='K18-E')=>({at:new Date(base+minute*60000).toISOString(),source,counts:Object.fromEntries(telemetry.DIAMOND_ITEMS.map(id=>[`diamond-input-v1/${id}`,extra[id]??0]))});
test('diamond history conserves essence, loose diamonds and compression instead of reporting conversion as inflow',()=>{
 assert.equal(typeof telemetry.diamondHistory,'function');
 const a=sample(0,{'mysticalagriculture:diamond_essence':81});
 const b=sample(5,{'minecraft:diamond':9});
 const c=sample(10,{'minecraft:diamond_block':1});
 const h=telemetry.diamondHistory(c,[a,b,c],base+10*60000);
 assert.equal(h.netDiamonds,0);
 assert.equal(h.ratePerHour,0);
 assert.equal(h.status,'non-positive');
 assert.equal(h.windowMinutes,10);
 assert.equal(h.sampleCount,3);
});
test('history requires complete same-source fresh snapshots; first sample, missing and capped counts stay unknown',()=>{
 const s=sample(10);
 assert.equal(telemetry.diamondHistory(s,[s],base+600000).ratePerHour,null);
 assert.equal(telemetry.diamondHistory(s,[s],base+720001).status,'stale');
 const bad=sample(5);delete bad.counts['diamond-input-v1/minecraft:diamond'];
 assert.equal(telemetry.diamondHistory(s,[sample(0),bad,s],base+600000).ratePerHour,null);
 const cap=sample(10,{'allthecompressed:diamond_block_9x':Number.MAX_SAFE_INTEGER});
 assert.equal(telemetry.diamondHistory(cap,[],base+600000).status,'incomplete-or-capped');
 assert.equal(telemetry.diamondHistory(s,[sample(0,{},'other'),sample(5,{},'other'),s],base+600000).ratePerHour,null);
});
test('only a stable positive window supports an ETA, while negative, zero and spikes do not',()=>{
 const rows=[0,5,10].map(m=>sample(m,{'minecraft:diamond':m*10}));
 const mixed=[...rows,sample(3,{'minecraft:diamond':10000},'other'),sample(8,{},'other')];
 const h=telemetry.diamondHistory(rows.at(-1),mixed,base+600000);
 assert.equal(h.stable,true);assert.equal(h.ratePerHour,600);assert.equal(h.windowMinutes,10);
 const spike=[...rows.slice(0,2),sample(10,{'minecraft:diamond':10000})];
 assert.equal(telemetry.diamondHistory(spike.at(-1),spike,base+600000).stable,false);
 const drain=rows.map((r,i)=>sample(i*5,{'minecraft:diamond':100-i*10}));
 assert.equal(telemetry.diamondHistory(drain.at(-1),drain,base+600000).status,'non-positive');
});
