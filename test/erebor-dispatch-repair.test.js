import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {tileNBT} from '../src/erebor-tiles.js';
import {parseStructure} from '../src/nbt.js';
import {storedZipEntry} from '../src/zip.js';
import {dispatchRepair,gateTerrainEligible,replacementParents,replacementFor,neighborPack} from '../src/erebor-dispatch-repair.js';
import {interiorWorldCheck} from '../src/erebor-interior.js';
import {Region} from '../src/region.js';
function source(id,cells){
  const [,group,type,cannon,x,y,z]=id.match(/^EREBOR_(E\d+)_(BAU|AUSHUB)_(K\d+)_X(-?\d+)_Y(-?\d+)_Z(-?\d+)_R5$/);
  const kind=type==='BAU'?'build':'clear';
  const {bytes,air,placed,materials}=tileNBT([{name:'minecraft:air'},{name:'minecraft:stone_bricks'}],cells,kind);
  return {bytes,f:{id,group,cannon,kind,origin:[x,y,z].map(Number),sha256:createHash('sha256').update(bytes).digest('hex'),
    fileName:id+'.nbt',size:[32,32,32],blocks:kind==='clear'?air:placed,materials,clearOmitted:0,unknownCells:0}};
}
test('K10 replacement removes only the reviewed cells and keeps its original anchor',()=>{
  const cells=new Int16Array(32768).fill(-1);
  // Exactly 18 original cells in the four-block bloom clearance; use distant layers for the rest.
  let n=0;
  for(let y=18;y<=26&&n<18;y++)for(let z=0;z<=1&&n<18;z++)for(let x=0;x<=1&&n<18;x++){cells[y*1024+z*32+x]=0;n++;}
  for(let i=0;n<7656;i++,n++)cells[i]=0;
  const s=source(replacementParents('E38_903')[0],cells);
  const {report,bytes}=dispatchRepair('E38_903',[s],[-924,79,-10402]);
  const target=report.files[0],clear=parseStructure(storedZipEntry(bytes,target.fileName)).clear;
  assert.deepEqual(target.origin,s.f.origin);assert.equal(clear.length,7638*3);
  for(let i=0;i<clear.length;i+=3)assert.equal(cells[clear[i]+32*clear[i+2]+1024*clear[i+1]],0);
  assert.throws(()=>dispatchRepair('E38_903',[{...s,f:{...s.f,blocks:1}}],[-924,79,-10402]));
});
test('K22 receives all six related E36 files with exactly the published payloads',()=>{
  const sources=replacementParents('E36_903').map(id=>{const c=new Int16Array(32768).fill(-1);c[990]=id.includes('_BAU_')?1:0;return source(id,c);});
  const {report,bytes}=dispatchRepair('E36_903',sources,[-732,96,-9858]);
  for(const [i,f] of report.files.entries()){assert.equal(f.cannon,'K22');assert.deepEqual(storedZipEntry(bytes,f.fileName),sources[i].bytes);}
  assert.throws(()=>dispatchRepair('E36_903',sources,[0,0,0]));
});
test('neighbor transfers pair the base clear and build, retain finishing stages and reject changed source bytes',()=>{
 const names=replacementParents('E10_904');
 assert.equal(names.length,4);assert.equal(new Set(names).size,4);
 assert.ok(names.every(name=>replacementFor(name)==='E10_904'));
 assert.deepEqual(neighborPack('E10_904').files.filter(f=>f.finishing).map(f=>f.name).sort(),names.filter(n=>n.includes('_AUSBAU_')).sort());
 const cells=new Int16Array(32768).fill(-1);cells[0]=0;
 const src=replacementParents('E31_904').map(n=>source(n,cells));
 assert.throws(()=>dispatchRepair('E31_904',src.slice(0,1),[293,31,-10594]),/Quellspalte/);
 assert.throws(()=>dispatchRepair('E31_904',src,[293,31,-10594]),/Quellplan/);
});
test('snow exception is limited to the six published gate files, permits placement only',t=>{
  const entry={group:'E03',stage:'build',name:'EREBOR_E03_BAU_K37_X448_Y64_Z-10048_R5'};
  assert.ok(gateTerrainEligible(12,entry));assert.equal(gateTerrainEligible(13,entry),false);
  assert.equal(gateTerrainEligible(12,{...entry,name:entry.name.replace('448','449')}),false);
  const cells=new Int16Array(32768).fill(-1);cells[0]=1;
  const {bytes}=tileNBT([{name:'minecraft:air'},{name:'minecraft:stone_bricks'}],cells,'build');
  let block='minecraft:snow',entities=[];
  t.mock.method(Region,'open',()=>({chunk:(x,z)=>({xPos:x,zPos:z,Status:'minecraft:full',sections:[{Y:0,block_states:{palette:[{Name:block}]}}],block_entities:entities})}));
  const args={bytes,anchor:[0,0,0],kind:'build',outdoor:true};
  assert.equal(interiorWorldCheck('.',args),false);
  assert.ok(interiorWorldCheck('.',{...args,gateTerrain:true}));
  block='minecraft:snow_block';assert.ok(interiorWorldCheck('.',{...args,gateTerrain:true}));
  assert.equal(interiorWorldCheck('.',{...args,gateTerrain:true,completed:true}),false);
  block='minecraft:coal_ore';assert.ok(interiorWorldCheck('.',{...args,gateTerrain:true}));
  assert.equal(interiorWorldCheck('.',args),false);
  for(block of ['minecraft:copper_ore','minecraft:deepslate_iron_ore','minecraft:packed_ice'])
    assert.equal(interiorWorldCheck('.',{...args,gateTerrain:true}),true);
  for(block of ['minecraft:chest','minecraft:oak_log','minecraft:water','minecraft:stone_brick_stairs','some_mod:copper_ore'])
    assert.equal(interiorWorldCheck('.',{...args,gateTerrain:true}),false);
  block='minecraft:coal_ore';entities=[{x:1,y:1,z:1}];assert.equal(interiorWorldCheck('.',{...args,gateTerrain:true}),false);
});
test('water at the surveyed gate footing only admits its published solid masonry',t=>{
  let entities=[];
  t.mock.method(Region,'open',()=>({chunk:(x,z)=>({xPos:x,zPos:z,Status:'minecraft:full',sections:[{Y:6,block_states:{palette:[{Name:'minecraft:water'}]}}],block_entities:entities})}));
  const cells=new Int16Array(32768).fill(-1);cells[0]=1;
  const bytesFor=name=>tileNBT([{name:'minecraft:air'},{name}],cells,'build').bytes;
  const args={bytes:bytesFor('create:polished_cut_tuff'),anchor:[480,96,-10016],kind:'build',outdoor:true,gateTerrain:true};
  assert.equal(interiorWorldCheck('.',args),true);
  assert.equal(interiorWorldCheck('.',{...args,anchor:[448,96,-10016]}),false);
  assert.equal(interiorWorldCheck('.',{...args,bytes:bytesFor('minecraft:stone_brick_stairs')}),false);
  assert.equal(interiorWorldCheck('.',{...args,completed:true}),false);
  entities=[{x:480,y:96,z:-10016}];assert.equal(interiorWorldCheck('.',args),false);
});

test('only the surveyed snow cells can be excavated on the gate-foot rest plans',t=>{
  let block='minecraft:snow',entities=[];
  t.mock.method(Region,'open',()=>({chunk:(x,z)=>({xPos:x,zPos:z,Status:'minecraft:full',sections:[{Y:5,block_states:{palette:[{Name:block}]}}],block_entities:entities})}));
  const cells=new Int16Array(32768).fill(-1);cells[29*1024+4*32]=0;
  const bytes=tileNBT([{name:'minecraft:air'}],cells,'clear').bytes;
  const args={bytes,kind:'clear',anchor:[384,64,-10080]};
  assert.equal(interiorWorldCheck('.',args),true);
  assert.equal(interiorWorldCheck('.',{...args,completed:true}),false);
  assert.equal(interiorWorldCheck('.',{...args,anchor:[385,64,-10080]}),false);
  block='minecraft:stone_bricks';assert.equal(interiorWorldCheck('.',args),false);
  block='minecraft:snow';entities=[{x:384,y:93,z:-10076,id:'minecraft:chest'}];
  assert.equal(interiorWorldCheck('.',args),false);
});
