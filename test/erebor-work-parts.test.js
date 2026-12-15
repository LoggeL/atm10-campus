import {test} from 'node:test';
import assert from 'node:assert/strict';
import parts from '../src/erebor-work-parts.json' with {type:'json'};
import {workParent,workPart,workPackage} from '../src/erebor-work-parts.js';
import {inRange,interiorFrontier} from '../src/erebor-interior.js';
import {parallelLayout} from '../src/erebor-parallel.js';

test('work parts are distinct, bounded subsets with the original phase, coordinates and reachable destination',()=>{
 const names=new Set();
 for(const [id,s] of Object.entries(parts)){
  assert.equal(workParent(s.source).id,id);
  assert.equal(workPart(id),s);
  assert.equal(s.child,s.source.replace('_'+s.from+'_','_'+s.to+'_').replace(/_R5$/,'_R11'));
  assert.equal(s.source.split('_')[1],id.split('_')[0]);
  assert.match(s.sha256,/^[a-f0-9]{64}$/);
  const mask=Buffer.from(s.columns,'base64');
  assert.equal(mask.length,128);
  assert.ok(mask.some(b=>b!==255)&&mask.some(Boolean)&&s.count>0);
  assert.ok(!names.has(s.child));
  names.add(s.child);
  const origin=s.child.match(/_X(-?\d+)_Y(-?\d+)_Z(-?\d+)/).slice(1).map(Number);
  const at=parallelLayout.sites.find(r=>r.site===s.to).main;
  assert.ok(inRange(origin,[32,32,32],at));
  const f={id:s.source,fileName:s.source+'.nbt',sha256:s.sha256};
  assert.throws(()=>workPackage(id,f,Buffer.from('different'),at),/Quellplan/);
 }
 assert.equal(workPart('E06_001'),null);
});
test('an assist cannot release a parent early, preempt an excavation or compete for a taken tile',()=>{
 const a={name:'base',origin:[32,64,32],size:[32,32,32],stage:'build',group:'E17'};
 const b={...a,name:'free',assists:a.name},c={...a,name:'cut',stage:'clear'};
 const front=(open,taken=[])=>interiorFrontier(open,new Set(taken),true).map(f=>f.name);
 assert.deepEqual(front([a,b]),['free']);
 assert.deepEqual(front([a,b,c]),['cut']);
 assert.deepEqual(front([a,b],['base']),[]);
 assert.deepEqual(front([a,b],['free']),[]);
 assert.deepEqual(front([a]),['base']);
});
test('lower E10 finishing does not deadlock upper rough work in the same column',()=>{
 const a={name:'rough',origin:[-640,64,-10016],size:[32,32,32],stage:'build',group:'E10'};
 const f={...a,name:'finish',origin:[-640,-32,-10016],finishing:true};
 const g={...f,name:'finish-cut',stage:'clear'};
 const b={...a,name:'higher',origin:[-640,96,-10016]};
 const next=(open,taken=[])=>interiorFrontier(open,new Set(taken),true).map(e=>e.name);
 assert.deepEqual(next([f,a,b]),['rough']);
 assert.deepEqual(next([f,a,b,g]),['finish-cut','rough']);
 assert.deepEqual(next([f,a,b,g],['finish-cut']),[]);
 assert.deepEqual(next([f,a,b],['finish']),[]);
 assert.deepEqual(next([f,b]),['higher']);
 assert.deepEqual(next([f]),['finish']);
 assert.deepEqual(next([f,{...a,group:'E39'}]),['finish']);
 assert.deepEqual(next([f,a,{...a,name:'excavate',stage:'clear'}]),['excavate']);
});
