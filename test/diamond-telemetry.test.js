import test from 'node:test';
import assert from 'node:assert/strict';
import { diamondTelemetry, DIAMOND_ITEMS } from '../src/diamond-telemetry.js';
import { atmStarStockRequest, readAtmStarPlan, saveAtmStarStock } from '../src/atm-star.js';
import { buildServer } from '../src/server.js';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const at = '2026-12-07T10:00:00Z';
test('authenticated wanted/report/dashboard round trip accepts explicit-zero extension and old feeders stay unknown',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'diamond-http-'));
 const app=await buildServer({dataDir:dir,worldSources:{},bootstrapInvite:'diamond-test',publicUrl:'http://test',cookieSecure:false,snapshotIntervalMin:0});
 try {
  const login=await app.inject({method:'POST',url:'/api/auth/register',payload:{code:'diamond-test',username:'player',password:'diamond-test-password'}});
  const headers={cookie:login.headers['set-cookie'].split(';')[0],'x-campus-csrf':'1'};
  const issued=await app.inject({method:'POST',url:'/api/tokens',headers,payload:{name:'diamond-readonly-report',scope:'station'}});
  assert.equal(issued.statusCode,200);
  const stationHeaders={authorization:`Bearer ${issued.json().token}`};
  app.campus.db.prepare("INSERT INTO snapshots(source,label,captured_at,world_stamp,dir,summary_json) VALUES ('live','fixture',?,0,?,'{}')").run(new Date().toISOString(),dir);
  const wantedResponse=await app.inject({url:'/api/me/wanted',headers});
  assert.equal(wantedResponse.statusCode,200);
  const wanted=wantedResponse.json();
  for(const id of DIAMOND_ITEMS) assert.ok(wanted.items.includes(id),id);
  const counts=Object.fromEntries(wanted.atmStar.rules.map(r=>[r.key,0]));
  counts['diamond-input-v1/allthecompressed:diamond_block_4x']=8;
  counts['allthecompressed:diamond_block_4x']=8;
  counts['diamond-input-v1/minecraft:diamond_block']=7061;
  const posted=await app.inject({method:'POST',url:'/api/me/stock',headers:stationHeaders,payload:{source:'erebor-K15-W',items:{},atmStar:{revision:wanted.atmStar.revision,counts}}});
  assert.equal(posted.statusCode,200);
  const response=await app.inject({url:'/api/atm-star',headers});
  assert.equal(response.statusCode,200);
  const telemetry=response.json().diamondTelemetry;
  assert.equal(telemetry.additional4xBound,1);
  assert.equal(telemetry.existing4x,8);
  assert.equal(telemetry.exactAdditional4x,null);
  assert.deepEqual(telemetry.missing,[]);
  assert.equal(telemetry.source,'erebor-K15-W');
  for(const key of Object.keys(counts)) if(key.startsWith('diamond-input-v1/')) delete counts[key];
  saveAtmStarStock(app.campus.db,'old-feeder',{revision:wanted.atmStar.revision,counts});
  assert.equal(readAtmStarPlan(app.campus.db).diamondTelemetry.status,'unknown');
  assert.equal(readAtmStarPlan(app.campus.db).diamondTelemetry.additional4xBound,null);
 } finally {await app.close();rmSync(dir,{recursive:true,force:true});}
});
const report = (extra = {}) => ({source:'erebor-K15-W',at,items:Object.fromEntries(DIAMOND_ITEMS.map(id=>[id,[0,0]])),...extra});
test('inventory bound is not executable craftability and preserves reserve and existing 4x',()=>{
 const s=report(); s.items['minecraft:diamond']=[581,1]; s.items['mysticalagriculture:diamond_essence']=[581,1]; s.items['allthecompressed:diamond_block_4x']=[8,1];
 const result=diamondTelemetry(s,{source:s.source,at},Date.parse(at));
 assert.equal(result.additionalOrdinaryBound,10);
 assert.equal(result.additional4xBound,0);
 assert.equal(result.existing4x,8);
 assert.equal(result.exactAdditional4x,null);
 assert.equal(result.reserve,500);
 assert.equal(result.activePatternRoute,null);
});
test('all compressed tiers, explicit zeros and high-tier decomposition obey the 500 floor',()=>{
 const s=report(); s.items['allthecompressed:diamond_block_5x']=[501,1];
 const r=diamondTelemetry(s,s,Date.parse(at));
 assert.equal(r.additional4xBound,9);
 assert.equal(r.additionalOrdinaryBound,0);
 s.items['allthecompressed:diamond_block_5x']=[500,1];
 assert.equal(diamondTelemetry(s,s,Date.parse(at)).additional4xBound,0);
});
test('missing, old, mismatched and non-simultaneous data never produce a numeric bound',()=>{
 const base=report();
 const missing=report(); delete missing.items['mysticalagriculture:diamond_essence'];
 for(const [s,star,time,reason] of [
  [null,base,Date.parse(at),'missing-stock'],
  [missing,base,Date.parse(at),'missing-items'],
  [base,base,Date.parse(at)+120001,'stale-stock'],
  [base,{...base,source:'other-grid'},Date.parse(at),'other-source'],
  [base,{...base,at:'2026-12-07T09:59:00Z'},Date.parse(at),'non-simultaneous-stock'],
 ]) {
  const r=diamondTelemetry(s,star,time);
  assert.equal(r.additional4xBound,null);
  assert.ok(r.reasons.includes(reason),reason);
 }
});
test('history records producer transitions even with identical counts so source movement cannot create a rate',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'diamond-history-source-'));
 const app=await buildServer({dataDir:dir,worldSources:{},snapshotIntervalMin:0});
 try {
  const counts=Object.fromEntries(atmStarStockRequest.rules.map(r=>[r.key,0]));
  const report={revision:atmStarStockRequest.revision,counts};
  const now=Date.now();
  for(const [i,source] of ['A','B','A','C','A'].entries()) {
   const event=source==='C'?{...report,counts:{...counts,'diamond-input-v1/minecraft:diamond':123456}}:report;
   saveAtmStarStock(app.campus.db,source,event,{at:new Date(now-120000+i*30000).toISOString()});
  }
  const sources=app.campus.db.prepare('SELECT source FROM atm_star_stock_history ORDER BY id').all().map(r=>r.source);
  assert.deepEqual(sources,['A','B','A','C','A']);
  const history=readAtmStarPlan(app.campus.db).diamondTelemetry.history;
  assert.equal(history.sampleCount,3);
  assert.equal(history.ratePerHour,0);
  assert.equal(history.stable,false);
 } finally {await app.close();rmSync(dir,{recursive:true,force:true});}
});
