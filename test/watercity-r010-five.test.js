import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture,input,root} from './watercity-r010-fixture.js';
import {R010,assertR010Allowed,r010Excluded} from '../src/watercity-r010-exclusion.js';
import {productionStore} from '../src/erebor-production.js';
import {reviewR010} from '../src/watercity-r010-ledger.js';
import {publishedPlan,selectionStore} from '../src/erebor-selection.js';
const fifth='EREBOR_E25_BAU_AP1040_M9040_X1088_Y64_Z-9120_R5';
const fifthSHA='4c1ad4332cc8a0595e55baeee59c0389629d23461cda28d2f23fe1d038ef09d1';
const local=(n,f)=>test(n,{skip:!input},f);
test('five-file policy retires the independently proved E25_009 access-headroom original by identity and bytes',()=>{
 assert.equal(R010.exclusions.length,5);
 assert.ok(r010Excluded({blueprint:fifth}));
 assert.throws(()=>assertR010Allowed({name:'renamed',sha256:fifthSHA}),/R0-10.*excluded/);
 assert.equal(r010Excluded({blueprint:'EREBOR_E25_BAU_AP1200_M9040_X1120_Y64_Z-9120_R5',sha256:'7f270be19dd3e32fbb0ab788457fb7d51d7bd1c6ed47b309b38e4c5493a140c7'}),false,'completed analogous original is not silently retired');
});
local('review pins exactly five originals and audits both door paths without erasing the completed D2 obstruction',()=>{
 const f=fixture();try{
  const p=reviewR010(f.db,root);
  assert.equal(p.exclusions.length,5);assert.equal(p.houseCollisions.length,4);
  assert.equal(p.remainingOverlap,830);assert.equal(p.accessFloors,228);assert.equal(p.accessHeadroom,456);
  assert.deepEqual(p.doorPaths.map(p=>[p.home,p.floorPath.length]),[['R0-10-D1',26],['R0-10-D2',39]]);
  const [d1,d2]=p.doorPaths;
  assert.equal(d1.futureBlockers.length,0);assert.equal(d2.futureBlockers.length,0);
  assert.equal(d1.residualPublishedPath.length,26);assert.equal(d2.residualPublishedPath,null);
  assert.equal(d2.completedThreats.length,1);assert.equal(d2.completedThreats[0].headroomCells.length,12);
  assert.equal(d2.completedThreats[0].reviewedOldClearCells,12);
  assert.equal(p.accessThreats.find(t=>t.id===fifth).overlap,22);
  assert.equal(p.accessThreats.filter(t=>!t.excluded&&!t.finished).length,0);
  assert.equal(p.permission,false);assert.equal(p.nativeReady,false);assert.equal(p.job,null);
 }finally{f.close();}
});
local('fifth original is denied by cached catalog, published resolution and selection admission',()=>{
 const f=fixture();try{
  const production=productionStore(f.db),store=selectionStore(f.db);
  for(let i=0;i<2;i++)assert.ok(!production.catalog(f.s.project,'AP1040_M9040').some(p=>p.name===fifth));
  assert.throws(()=>publishedPlan(f.db,f.s.project,{version:12,sourceVersion:12,revision:5,part:'E25_009',site:'AP1040_M9040',file:fifth+'.nbt',sha256:fifthSHA}),/R0-10.*excluded/);
  assert.throws(()=>store.add(12,'AP1040_M9040',{desired:{blueprint:fifth,sha256:fifthSHA}},null,null),/R0-10.*excluded/);
 }finally{f.close();}
});
