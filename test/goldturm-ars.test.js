import test from 'node:test';
import assert from 'node:assert/strict';
import { goldVersion, goldBuildRelease, readGoldJars, readGoldApparatus, goldChunkTickets } from '../src/goldturm-ars.js';
import { hasFeederPatch, supportsAlignment } from '../src/feeder-version.js';
import { stationSource } from '../src/erebor-me-order.js';

test('46C release is limited to the confirmed running job and its original cannon', () => {
  const binding={x:49,y:64,z:89,dimension:'minecraft:overworld'};
  const alignment={enabled:true,state:'aligned',binding};
  const blueprint={id:'46C_AE2_Turm_Sourcevorrat',version:1};
  const plan={state:'feeding',assignment:1796466484,blueprint,alignment};
  assert.equal(goldBuildRelease(plan),true);
  for (const change of [{state:'done'},{assignment:1796466485},{blueprint:{...blueprint,version:2}},
    {blueprint:{...blueprint,id:'another'}},{alignment:{...alignment,state:'mismatch'}},
    {alignment:{...alignment,binding:{...binding,z:90}}},{alignment:{...alignment,binding:null}}])
    assert.equal(goldBuildRelease({...plan,...change}),false);
});

test('count all nine saved jars across the two tower chunks and refuse incomplete or stale readings', () => {
  const time = 1800000000000, buf = Buffer.alloc(8192);
  const entries = [29,31,32,33].flatMap(z => (z===29 ? [72,73,74] : [69,77])
    .map(x => ({x,y:168,z,source:10000,id:'ars_nouveau:source_jar'})));
  const region = {buf, chunk(cx,cz) {return {block_entities:entries.filter(b=>(b.x>>4)===cx && (b.z>>4)===cz)};}};
  for (const cz of [1,2]) buf.writeUInt32BE(time/1000,4096+4*(4+cz*32));
  assert.equal(readGoldJars(region,time).total,90000);
  assert.equal(readGoldJars(region,time).recent,true);
  entries[3].source=9999;
  assert.equal(readGoldJars(region,time).total,89999);
  entries[3].source=undefined;
  assert.equal(readGoldJars(region,time).total,null);
  assert.equal(readGoldJars(region,time+601000).recent,false);
  assert.equal(readGoldJars(null,time).total,null);
});

test('Goldturm extension is included in the validated download, without changing the regular feeder version', () => {
  const script=stationSource();
  assert.equal(/local VERSION = "([^"]+)"/.exec(script)[1], '1.4.19');
  assert.ok(script.includes('local VERSION = "'+goldVersion+'"'));
  assert.ok(hasFeederPatch(goldVersion,17));
  assert.ok(supportsAlignment(goldVersion));
  assert.match(script,/local function goldArsWorker\(\)/);
  assert.doesNotMatch(script,/-- EMBED_GOLDTURM_ARS/);
});

test('Goldturm machine inspection only returns the selected components and item counts', () => {
  const item={id:'kubejs:air_essence_block',count:1,components:{private:'private-data'}};
  const entities=[
    {x:73,y:166,z:31,id:'minecraft:chest',Items:[item]},
    {x:74,y:166,z:31,id:'mekanism:logistical_sorter',single_item:1,filters:[{target_stack:item,enabled:1}]},
    {x:72,y:166,z:37,id:'mekanism:ultimate_logistical_transporter',connection:Int32Array.of(0,0,0,0,0,2)}
  ];
  const report=readGoldApparatus({chunk:(x,z)=>({block_entities:entities.filter(b=>(b.x>>4)===x && (b.z>>4)===z)})});
  assert.deepEqual(report.chest,[{id:item.id,count:1}]);
  assert.deepEqual(report.east.filters,[{item:item.id,mod:null,tag:null,enabled:true}]);
  assert.equal(report.returnEast,2);
  assert.equal(report.south,null);
  assert.equal(report.pads.length,8);
  assert.ok(!JSON.stringify(report).includes('private-data'));
});

test('only ticking persistent tickets count and missing world files are unknown',()=>{
  const data={Forced:{words:[5,3]},ModForced:[{Controller:'ftbchunks:default',ModForced:[
    {Chunk:(2n<<32n)+4n,TickingEntities:[{}]},
    {Chunk:(1n<<32n)+4n,Blocks:[{}]}
  ]}]};
  const r=goldChunkTickets(data,{SpawnX:65,SpawnZ:17,GameRules:{spawnChunkRadius:'1'}});
  assert.deepEqual(r.map(c=>[c.vanilla,c.ticking,c.spawn]),[[true,[],false],[false,[],true],[false,['ftbchunks:default'],false]]);
  assert.deepEqual(goldChunkTickets(null,null)[0],{chunk:[3,5],vanilla:null,ticking:null,spawn:null});
});
