import {createHash} from 'node:crypto';
import {isDeepStrictEqual as same} from 'node:util';
import {parseStructure} from './nbt.js';
import {tileNBT,TILE} from './erebor-tiles.js';
import {storedZipEntry,zipStore} from './zip.js';
import {interiorWorldCheck} from './erebor-interior.js';

const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const requireValid=ok=>{if(!ok)throw Error('Die veröffentlichte Außenhaut passt nicht zur Aufteilung.');};

// Keep every original target exactly once, including trees and their soil.
// The dispatcher serializes both halves by X/Z and rechecks the world.
export function splitSurface({report,zip},world,selected,check=interiorWorldCheck){
 requireValid(report.treeMode==='saplings'&&selected.length>0&&selected.length<=24);
 const files=[],entries=[],splits=[],wanted=new Set(selected);
 function add(entry,data){
  files.push(entry);
  entries.push({name:entry.fileName,data});
 }
 for(const f of report.files){
  const data=storedZipEntry(zip,f.fileName);
  requireValid(data&&hash(data)===f.sha256);
  if(!wanted.delete(f.fileName)){add(f,data);continue;}
  const [x,y,z]=f.origin;
  requireValid(f.fileName==='EREBOR_HAUT_'+report.id+'_X'+x+'_Y'+y+'_Z'+z+'.nbt');
  const plan=parseStructure(data,true);
  requireValid(same(plan.size,[32,32,32])&&!plan.entities&&!plan.blockEntities&&!plan.clear.length&&
    plan.placed.length===f.blocks&&same(plan.materials,f.materials));
  const blocked=new Set(),opts={kind:'surface',anchor:f.origin,bytes:data,details:true};
  const reason=check(world,opts,blocked);
  if(typeof reason!=='string'||!blocked.size){add(f,data);continue;}
  const halves=[new Uint16Array(TILE**3),new Uint16Array(TILE**3)],palette=[{name:'minecraft:structure_void'}],ids=new Map();
  for(const p of plan.placed){
   const col=p.x+TILE*p.z,i=col+TILE*TILE*p.y;
   const key=JSON.stringify([p.name,p.properties]);
   if(!ids.has(key)){ids.set(key,palette.length);palette.push({name:p.name,props:p.properties});}
   const cells=halves[Number(blocked.has(col))];
   requireValid(!cells[i]);
   cells[i]=ids.get(key);
  }
  if(!halves.every(c=>c.some(Boolean))){add(f,data);continue;}
  const parts=halves.map(c=>tileNBT(palette,c,'surface'));
  requireValid(parts[0].placed+parts[1].placed===f.blocks);
  if(check(world,{...opts,bytes:parts[0].bytes})!==true){add(f,data);continue;}
  for(const [i,t] of parts.entries()){
   const fileName=f.fileName.slice(0,-4)+(i?'_B.nbt':'_A.nbt');
   add({...f,fileName,sha256:hash(t.bytes),materials:t.materials,blocks:t.placed,
        splitFrom:f.fileName,originalSha256:f.sha256},t.bytes);
  }
  splits.push({file:f.fileName,original:f.blocks,ready:parts[0].placed,held:parts[1].placed,reason});
 }
 requireValid(!wanted.size&&new Set(files.map(f=>f.fileName)).size===files.length&&
              files.reduce((n,f)=>n+f.blocks,0)===report.blocks);
 if(!splits.length)return {splits};
 const result={...report,files};
 const manifest={settings:{replace_mode:0,replace_block_entities:false},...result};
 entries.push({name:'Baufolge.json',data:Buffer.from(JSON.stringify(manifest))});
 return {report:result,zip:zipStore(entries),splits};
}
