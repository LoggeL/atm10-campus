import {createHash} from 'node:crypto';
import {parseStructure} from './nbt.js';
import {tileNBT} from './erebor-tiles.js';
import {zipStore} from './zip.js';
import {inRange} from './erebor-interior.js';
import parts from './erebor-work-parts.json' with {type:'json'};

// Each approved mask covers 32 x 32 vertical columns in an existing R5 tile.
// A part is additive: it has its own receipt, never retires the original and
// cannot advance the parent's dependencies. The regular queue checks both.
export const workPart=id=>Object.hasOwn(parts,id)?parts[id]:null;
const parents=new Map(Object.entries(parts).map(([id,s])=>[s.source,{id,...s}]));
export const workParent=name=>parents.get(name);
const digest=b=>createHash('sha256').update(b).digest('hex');
export function workPackage(id,f,bytes,position){
 const s=workPart(id);
 if(!s||!f||f.id!==s.source||f.sha256!==s.sha256||f.fileName!==s.source+'.nbt'||
    f.cannon!==s.from||f.group!==id.split('_')[0]||digest(bytes)!==s.sha256||
    !['clear','build'].includes(f.kind)||f.finishing||f.unknownCells!==0||f.clearOmitted!==0||
    String(f.size)!=='32,32,32'||!inRange(f.origin,f.size,position)||
    f.id.replace('_'+s.from+'_','_'+s.to+'_').replace(/_R5$/,'_R11')!==s.child)
   throw Error('Quellplan oder Reichweite geändert.');
 const plan=parseStructure(bytes,true),mask=Buffer.from(s.columns,'base64');
 if(plan.entities||plan.blockEntities||String(plan.size)!=='32,32,32'||mask.length!==128||
    (f.kind==='clear'?plan.placed.length||plan.clear.length!==3*f.blocks:plan.clear.length||plan.placed.length!==f.blocks))
   throw Error('Ungültiger Ausgangsplan.');
 const cells=new Int16Array(32**3).fill(-1),palette=[{name:'minecraft:air'}],states=new Map();
 function include(x,y,z,state){
   const col=x+32*z;
   if(mask[col>>3]&(1<<(col%8)))cells[col+1024*y]=state;
 }
 for(let i=0;i<plan.clear.length;i+=3)include(plan.clear[i],plan.clear[i+1],plan.clear[i+2],0);
 for(const {x,y,z,name,properties:props} of plan.placed){
   const key=JSON.stringify([name,props]);
   if(!states.has(key))states.set(key,palette.push({name,props})-1);
   include(x,y,z,states.get(key));
 }
 const t=tileNBT(palette,cells,f.kind),blocks=t.air+t.placed;
 if(!blocks||blocks!==s.count||blocks>=f.blocks)throw Error('Abweichender Teilumfang.');
 const child={...f,id:s.child,fileName:s.child+'.nbt',cannon:s.to,cannonPosition:position,
   blocks,materials:t.materials,bytes:t.bytes.length,sha256:digest(t.bytes),assists:s.source};
 const report={id,version:12,revision:5,project:'erebor',group:f.group,title:f.title+' · freier Teil '+s.to,
   files:[child],sourceHashes:[s.sha256],blocks:t.placed,clearBlocks:t.air,protectedCells:f.protectedCells,
   unknownCells:0,materials:t.materials,sourceRegions:[],skipped:[],capturedAt:new Date().toISOString(),
   worldPlacement:false,notes:['Teilfläche mit Schutzabstand. Der ursprüngliche Plan bleibt für den Rest offen.']};
 return {bytes:zipStore([{name:child.fileName,data:t.bytes},{name:'BAUPLAENE.json',data:Buffer.from(JSON.stringify(report))}]),report};
}
