import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture,input,ids,root} from './watercity-r010-fixture.js';
import {productionStore} from '../src/erebor-production.js';
import {publishedPlan,selectionStore} from '../src/erebor-selection.js';
import {bridgeClient} from '../src/alignment.js';
import {R010,assertR010Allowed} from '../src/watercity-r010-exclusion.js';
import {DatabaseSync} from 'node:sqlite';
import * as ledger from '../src/watercity-r010-ledger.js';
import {ereborUploadName} from '../src/erebor-file.js';
const local=(n,f)=>test(n,{skip:!input},f);
local('real R5 cached production catalogs exclude exactly the five R0-10 legacy files',()=>{
 const f=fixture();try{
  const production=productionStore(f.db),sites=['AP1040_M9200','AP1200_M9200','AP1040_M9040'];
  for(let i=0;i<2;i++){
   const names=sites.flatMap(s=>production.catalog(f.s.project,s).map(f=>f.name));
   for(const id of ids)assert.ok(!names.includes(id),'unsafe future legacy admission: '+id);
   assert.ok(names.includes('EREBOR_E25_BAU_AP1040_M9200_X1088_Y64_Z-9248_R5'),'unrelated Watercity preserved');
  }
 }finally{f.close();}
});
local('real originals cannot enter published resolution or durable selection, but downloads remain intact',()=>{
const f=fixture();try{
 const store=selectionStore(f.db),p=f.s.packs.find(p=>p.package_id==='E25_008');
 for(const e of R010.exclusions){
  const file=JSON.parse(f.s.packs.find(p=>p.package_id===e.part).report_json).files.find(f=>f.id===e.id);
  assert.throws(()=>publishedPlan(f.db,f.s.project,{version:12,sourceVersion:12,revision:5,part:e.part,site:file.cannon,file:e.fileName,sha256:e.sha256}),/R0-10.*excluded/);
  assert.throws(()=>store.add(12,file.cannon,{desired:{blueprint:e.id,sha256:e.sha256}},null,null),/R0-10.*excluded/);
 }
 assert.equal(f.db.prepare("SELECT sha256 FROM project_architecture_packages WHERE package_id='E25_008'").get().sha256,p.sha256);
 assert.equal(f.db.prepare('SELECT count(*) n FROM erebor_selections').get().n,38);
}finally{f.close();}
});
test('cached signed bridge mutations reject all exact legacy identities before transport',async()=>{
const request=bridgeClient({cannonBridgeUrl:'http://127.0.0.1:1',cannonBridgeSecret:'x'.repeat(40)});
for(const e of R010.exclusions)for(const action of ['apply','prepare','start','erebor-prepare','erebor-start'])
 await assert.rejects(request(action,{desired:{blueprint:e.id,sha256:e.sha256}}),/R0-10.*excluded/);
for(const e of R010.exclusions){assert.throws(()=>assertR010Allowed({name:'renamed',sha256:e.sha256}),/excluded/);}
});
local('independent original NBT collision review covers the whole current catalog and exact remaining 830 targets',async()=>{
 const m=await import('../src/watercity-r010-ledger.js').catch(()=>({}));
 assert.equal(typeof m.reviewR010,'function','missing real fixed-input collision proof');
 const f=fixture();try{
  const proof=m.reviewR010(f.db,root);
  assert.equal(proof.catalogFiles,11580);assert.equal(proof.catalogPackages,311);
  assert.equal(proof.houseTargets,1150);assert.equal(proof.starterHouseTargets,320);assert.equal(proof.remainingHouseTargets,830);
  assert.equal(proof.exclusions.length,5);assert.equal(proof.remainingOverlap,830);
  assert.equal(proof.paddingOnly,0,'legacy air writes to clearance are actual writes, not void padding');
  assert.equal(proof.clearanceOnly.length,2);
  assert.deepEqual(new Set(proof.exclusions.map(e=>e.id)),new Set(ids));
  assert.equal(proof.permission,false);assert.equal(proof.nativeReady,false);assert.equal(proof.job,null);
  assert.equal(proof.accessThreats.filter(t=>!t.excluded&&!t.finished).length,0);
  assert.ok(proof.accessThreats.some(t=>!t.excluded&&t.finished),'completed original is audited, never silently retired');
 }finally{f.close();}
});
local('insert-only retirement is durable, preserves all original rows, and blocks direct SQL reservations',()=>{
 assert.equal(typeof ledger.stageR010,'function','missing durable exclusion transaction');
 const f=fixture();try{
  const proof=ledger.reviewR010(f.db,root),before=ledger.sha(f.db.prepare('SELECT * FROM erebor_selections ORDER BY id').all());
  const originals=()=>ledger.sha(Object.keys(f.s.tables).map(t=>[t,f.db.prepare('SELECT * FROM '+t).all()]));
  const allBefore=originals();
  const result=ledger.stageR010(f.db,root,{expectedRevision:0,expectedProofSHA256:ledger.sha(proof)});
  assert.equal(originals(),allBefore,'all selections/dispatches/receipts/main/helper/settings preserved');
  assert.equal(result.permission,false);assert.equal(result.nativeReady,false);
  assert.equal(ledger.sha(f.db.prepare('SELECT * FROM erebor_selections ORDER BY id').all()),before);
  for(const e of R010.exclusions){
   assert.throws(()=>f.db.prepare("INSERT INTO erebor_selections(version,site,name,sha,job,status) VALUES(12,'test',?,?,?,'waiting')").run(e.id,e.sha256,JSON.stringify({desired:{blueprint:e.id,sha256:e.sha256}})),/R0-10.*excluded/);
   assert.throws(()=>f.db.prepare("INSERT INTO erebor_helpers(version,site,slot,name,job) VALUES(12,'test','A',?,?)").run(e.id,JSON.stringify({desired:{blueprint:e.id,sha256:e.sha256}})),/R0-10.*excluded/);
   assert.throws(()=>f.db.prepare("INSERT INTO erebor_queue_sites(site,state) VALUES('test',?)").run(JSON.stringify({job:{desired:{blueprint:e.id,sha256:e.sha256,version:12}}})),/R0-10.*excluded/);
   assert.throws(()=>f.db.prepare("INSERT INTO erebor_finished_plans VALUES(12,'test',?,NULL)").run(e.id),/R0-10.*excluded/);

   assert.throws(()=>f.db.prepare("INSERT INTO erebor_selections(version,site,name,sha,job,status) VALUES(12,'test','renamed','changed',?,'waiting')").run(JSON.stringify({desired:{blueprint:'renamed',sha256:'changed',file:ereborUploadName(e.fileName,e.sha256)}})),/R0-10.*excluded/);
  }
  assert.throws(()=>ledger.stageR010(f.db,root,{expectedRevision:0,expectedProofSHA256:ledger.sha(proof)}),/CAS|already/);
  const reopened=new DatabaseSync(f.path);try{assert.equal(ledger.readR010(reopened).proofSHA256,ledger.sha(proof));}finally{reopened.close();}
  f.db.exec('DROP TRIGGER watercity_r010_v2_erebor_selections_insert');
  assert.throws(()=>ledger.readR010(f.db),/missing.*trigger/);
  assert.throws(()=>productionStore(f.db).catalog(f.s.project,'AP1040_M9200'),/missing.*trigger/);
 }finally{f.close();}
});
