import test from 'node:test';
import assert from 'node:assert/strict';
import {legacyStateReader,matchesLegacy} from '../src/erebor-ravenhill.js';
import {interiorFrontier} from '../src/erebor-interior.js';
import {parallelFleet} from '../src/erebor-parallel.js';
import {templeMainOnly,templePackage} from '../src/erebor-temple.js';
import {DatabaseSync} from 'node:sqlite';

test('rollback preserves the gate and validates the original stair orientation',()=>{
 const stair={name:'minecraft:stone_brick_stairs',props:{facing:'west',half:'bottom'}};
 const op=(g,x,X,s)=>({g,a:[x,0,0],b:[X,1,1],s});
 const tile={origin:[0,0,0],ops:[op('E03',0,1,1),op('E27',0,4,2),op('E03',2,3,1),op('PROTECTED',3,4,3)]};
 const get=legacyStateReader({tiles:new Map([['0_0_0',tile]]),palette:[{name:'minecraft:air'},{name:'minecraft:stone_bricks'},stair,{name:'minecraft:structure_void'}]});
 for(const x of [0,2,3,4])assert.equal(get(x,0,0),null);
 assert.ok(matchesLegacy(get(1,0,0),{Name:stair.name,Properties:{facing:'west',half:'bottom',shape:'outer_left'}}));
 assert.ok(!matchesLegacy(get(1,0,0),{Name:stair.name,Properties:{facing:'east',half:'bottom'}}));
});
test('a held legacy plan cannot block the corrected blueprint on a higher level',()=>{
 const file=(name,y,stage,part)=>({name,origin:[416,y,-10272],size:[32,32,32],sourceVersion:12,group:'E27',stage,part});
 const old=file('EREBOR_E27_BAU_K14_X416_Y64_Z-10272_R5',64,'build','E27_001');
 const build=file('EREBOR_E27_REST_BAU_K14_X416_Y128_Z-10272_R10',128,'build','E27_909');
 const cut=file('EREBOR_E27_REST_AUSHUB_K14_X416_Y64_Z-10272_R9',64,'clear','E27_908');
 assert.deepEqual(interiorFrontier([old,build],new Set(),true),[build]);
 assert.deepEqual(interiorFrontier([old,cut,build],new Set(),true),[cut]);
});
test('a rejected Ravenhill helper reservation returns to the main queue only after the actual slot is empty',async()=>{
 const db=new DatabaseSync(':memory:');
 const job={interior:true,source:{part:'E27_908'},desired:{blueprint:'EREBOR_E27_REST_AUSHUB_K14_X384_Y64_Z-10208_R9'}};
 const observed={state:'STOPPED',amountPlaced:0,amountToPlace:0,flyingBlocks:0,inputEmpty:true,
  printer:{DeferredBlocks:[],EntityProgress:-1,PrintStage:'BLOCKS'}};
 let inspections=0;
 const fleet=parallelFleet(db,{}, {},async(action,{site})=>{
  assert.equal(action,'erebor-inspect');assert.equal(site,'K14B');inspections++;
  return {observed:{...observed,at:Date.now()/1000}};
 });
 try{
  db.prepare('INSERT INTO erebor_helpers VALUES(12,?,?,?,?,7,?)').run('K14','B',job.desired.blueprint,
   JSON.stringify(job),'Zusatzkanonen bauen nur Cleanstone des eigenen Standortes.');
  const refill=()=>fleet.refill({current_version:12},'K14','B',{at:Date.now(),stations:{K14B:{state:'STOPPED',empty:true}}},
   ()=>true,{},()=>true);
  observed.item='create:schematic';
  await refill();assert.ok(fleet.reserved(12,'K14').has(job.desired.blueprint));
  delete observed.item;
  await refill();assert.equal(fleet.reserved(12,'K14').size,0);
  assert.equal(fleet.list(12)[0].completed,7);assert.equal(inspections,2);
 }finally{db.close();}
});
test('K37 releases only rejected, untouched temple cuts and never reports them as built',async()=>{
 const db=new DatabaseSync(':memory:');
 const name='EREBOR_E23_REST_AUSHUB_K37_X416_Y64_Z-10048_R8';
 assert.ok(templeMainOnly(12,'K37',templePackage,name));
 assert.ok(!templeMainOnly(12,'K37',templePackage,name.replace('R8','R5')));
 assert.ok(!templeMainOnly(12,'K19',templePackage,name));
 const job={interior:true,phase:'clear',source:{part:templePackage},desired:{blueprint:name}};
 const observed={state:'STOPPED',amountPlaced:0,amountToPlace:0,flyingBlocks:0,inputEmpty:true,
  printer:{DeferredBlocks:[],EntityProgress:-1,PrintStage:'BLOCKS'}};
 const fleet=parallelFleet(db,{}, {},async(action,{site})=>{
  assert.equal(action,'erebor-inspect');assert.equal(site,'K37C');
  return {observed:{...observed,at:Date.now()/1000}};
 });
 try{
  db.prepare('INSERT INTO erebor_helpers VALUES(12,?,?,?,?,138,?)').run('K37','C',name,
   JSON.stringify(job),'Zusatzkanonen bauen nur Cleanstone des eigenen Standortes.');
  const inspect=()=>fleet.refill({current_version:12},'K37','C',{at:Date.now(),stations:{
    K37C:{state:'STOPPED',status:'finished',empty:true,ready:true,upload:'',finish:{file:'previous.nbt'}}
   }},()=>true,{},()=>true);
  observed.item='create:schematic';
  await inspect();assert.ok(fleet.reserved(12,'K37').has(name));
  delete observed.item;
  await inspect();assert.equal(fleet.reserved(12,'K37').size,0);
  assert.equal(fleet.list(12)[0].completed,138);
 }finally{db.close();}
});
