import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {Region} from '../src/region.js';
import {parseStructure} from '../src/nbt.js';
import {tileNBT} from '../src/erebor-tiles.js';
import {splitSurface} from '../src/erebor-surface-split.js';
import {interiorWorldCheck} from '../src/erebor-interior.js';
import {surfaceTransport,rejectedSplit,expectedSurfaceUpload} from '../src/erebor-landscape-work.js';
import {ereborUploadName} from '../src/erebor-file.js';
import {storedZipEntry,zipStore} from '../src/zip.js';

const name='EREBOR_HAUT_R0_0_X0_Y64_Z0.nbt';
test('Homebox sees the original coordinate key and distinct hashes without merging receipts',()=>{
 const prefix='EREBOR_HAUT_R-2_-21_X-992_Y64_Z-10752';
 const hashes=['a'.repeat(64),'b'.repeat(64)];
 const files=hashes.map((sha256,i)=>{
  const blueprint=prefix+(i?'_B':'_A'),fileName=blueprint+'.nbt';
  const desired={blueprint,anchor:[-992,64,-10752],sha256,version:12,owner:'Erebor',
    options:{replace_mode:0,replace_block_entities:false,skip_missing:false},file:ereborUploadName(fileName,sha256)};
  const job={surface:true,desired,source:{r:2,sha256,fileName}};
  assert.ok(rejectedSplit(job));
  for(const prop of ['loaded','started','placed','tainted','startPending'])assert.ok(!rejectedSplit({...job,[prop]:true}));
  const args={kind:'surface',version:12,desired};
  assert.throws(()=>surfaceTransport(args));
  desired.file=ereborUploadName(prefix+'.nbt',sha256);
  assert.ok(!rejectedSplit(job));
  const sent=surfaceTransport(args);
  assert.equal(sent.desired.blueprint,prefix);
  assert.equal(expectedSurfaceUpload(job),sent.desired.file);
  assert.equal(expectedSurfaceUpload({...job,desired:{...desired,anchor:[0,0,0]}}),null);
  assert.equal(expectedSurfaceUpload({...job,source:{...job.source,sha256:'f'.repeat(64)}}),null);
  assert.equal(job.desired.blueprint,blueprint);
  assert.equal(sent.desired.sha256,sha256);
  return sent.desired.file;
 });
 assert.notEqual(files[0],files[1]);
});
function sample(){
 const cells=new Uint16Array(32**3);
 for(const x of [1,5,6,24]){cells[x]=1;cells[x+1024]=2;}
 const t=tileNBT([{}, {name:'minecraft:dirt'}, {name:'minecraft:spruce_sapling'}],cells,'surface');
 const f={fileName:name,origin:[0,64,0],blocks:8,materials:t.materials,sha256:createHash('sha256').update(t.bytes).digest('hex')};
 const report={id:'R0_0',treeMode:'saplings',blocks:8,trees:4,files:[f]};
 return {report,zip:zipStore([{name,data:t.bytes}])};
}
test('split rechecks the free side, keeps every target and the four-block safety radius',t=>{
 const section=(Y,Name)=>({Y,block_states:{palette:[{Name}]}});
 t.mock.method(Region,'open',()=>({chunk:(cx,cz)=>({xPos:cx,zPos:cz,Status:'full',
  sections:[section(3,'minecraft:stone'),section(4,'minecraft:air')],
  block_entities:cx||cz?[]:[{x:1,y:64,z:0,id:'minecraft:chest'}]})}));
 const pkg=sample(),s=splitSurface(pkg,'.',[name]);
 assert.equal(s.splits.length,1);
 const [a,b]=s.report.files;
 const opts=f=>({kind:'surface',anchor:f.origin,bytes:storedZipEntry(s.zip,f.fileName)});
 assert.equal(interiorWorldCheck('.',opts(a)),true);
 assert.equal(interiorWorldCheck('.',opts(b)),false);
 const points=f=>parseStructure(opts(f).bytes,true).placed;
 assert.deepEqual(points(a).map(p=>p.x),[6,24,6,24]);
 assert.deepEqual(points(b).map(p=>p.x),[1,5,1,5]);
 const ordered=arr=>arr.sort((a,b)=>a.y-b.y||a.x-b.x);
 assert.deepEqual(ordered([...points(a),...points(b)]),ordered(parseStructure(storedZipEntry(pkg.zip,name),true).placed));
 assert.deepEqual(JSON.parse(storedZipEntry(s.zip,'Baufolge.json')).settings,{replace_mode:0,replace_block_entities:false});
});
test('missing terrain, newly blocked output or bad input never yields a split',t=>{
 t.mock.method(Region,'open',()=>null);
 const pkg=sample();
 assert.deepEqual(splitSurface(pkg,'.',[name]),{splits:[]});
 assert.deepEqual(splitSurface(pkg,'.',[name],(_w,_o,b)=>{b?.add(1);return 'conflict';}),{splits:[]});
 pkg.report.files[0].sha256='x';
 assert.throws(()=>splitSurface(pkg,'.',[name]));
});
