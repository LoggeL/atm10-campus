import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {parseStructure} from './nbt.js';
import {architecturePackage} from './erebor-export.js';
import {compileErebor,paintTile} from './erebor-tiles.js';
import {Region} from './region.js';
import {chunkBlockReader} from './terrain.js';
import {ravenhillWatch} from './ravenhill-watch.js';

export const rollbackPackage='E27_908',watchPackage='E27_909';
export const isRavenhillRepair=id=>id===rollbackPackage||id===watchPackage;
const fleet=JSON.parse(readFileSync(new URL('./erebor-fleet/stations.json',import.meta.url))).sites;
const air=id=>['minecraft:air','minecraft:cave_air','minecraft:void_air'].includes(id);
export const legacyRavenhillFile=f=>f.kind==='build'&&(
 /^EREBOR_E27_BAU_.*_R5$/.test(f.id)||
 /^EREBOR_E03_BAU_K37_X384_Y64_Z-(10080|10112)_R5$/.test(f.id));
function oldMask(scene,t){
 const own=paintTile(scene,{...t,ops:t.ops.map(o=>o.g==='E27'?o:{...o,s:-1})});
 const shared=paintTile(scene,{...t,ops:t.ops.filter(o=>o.g!=='E27')});
 for(let i=0;i<own.length;i++)if(shared[i]>0)own[i]=-1;
 return own;
}
export function legacyStateReader(scene){
 const cache=new Map();
 return (x,y,z)=>{
  const key=[x>>5,y>>5,z>>5].join('_'),t=scene.tiles.get(key);
  if(!t)return null;
  if(!cache.has(key))cache.set(key,oldMask(scene,t));
  const index=cache.get(key)[((y&31)*32+(z&31))*32+(x&31)];
  return index>0?scene.palette[index]:null;
 };
}
export function matchesLegacy(expected,state){
 return expected&&expected.name===state.Name&&
  ['facing','half','axis','type'].every(k=>expected.props[k]===undefined||expected.props[k]===state.Properties?.[k]);
}
function newTile(pos,plan){
 const origin=pos.map(v=>(v>>5)*32);
 const score=s=>Math.hypot(...origin.map((v,i)=>Math.max(Math.abs(v-s.cannon[i]),Math.abs(v+31-s.cannon[i]))));
 const sites=fleet.filter(s=>plan.cannonLayout.stations.some(p=>p.id===s.site&&String(p.position)===String(s.planned)));
 const site=sites.sort((a,b)=>score(a)-score(b))[0];
 if(!site)throw Error('Kein bestätigter Kanonenstandort.');
 return {origin,id:'X'+origin[0]+'_Y'+origin[1]+'_Z'+origin[2],size:[32,32,32],cannon:site.site,cannonPosition:site.cannon,cells:new Int16Array(32768).fill(-1)};
}
function checkSite(project){
 if(project.version!==12||project.plan.rotationDegrees!==90||String(project.plan.worldOrigin)!=='384,88,-10000')throw Error('Erebor-Standort geändert.');
}
function assertUnprotected(plan,pos){
 if(plan.mountainFill.protectedBoxes.some(b=>pos.every((v,i)=>v>=b.bounds[0][i]&&v<b.bounds[1][i])))throw Error('Rabenberg berührt Schutzgebiet: '+pos);
}
function verifyResults(out){
 const r=out.report;
 if(!r.files.length||r.unknownCells||r.files.some(f=>f.clearOmitted))throw Error('Rabenberg: keine offenen Ziele oder unvollständige Weltaufnahme.');
 for(const f of r.files){
  if(Math.hypot(...f.origin.map((v,i)=>Math.max(Math.abs(v-f.cannonPosition[i]),Math.abs(v+31-f.cannonPosition[i]))))>=256)
   throw Error('Rabenberg außerhalb der Kanonenreichweite: '+f.id);
 }
 return out;
}
export function rollbackExport(project,sources,world){
 checkSite(project);
 const scene=compileErebor(project.plan),legacy=legacyStateReader(scene),tiles=new Map();
 for(const {f,bytes} of sources){
  if(!legacyRavenhillFile(f)||createHash('sha256').update(bytes).digest('hex')!==f.sha256)throw Error('R5-Quelle geändert.');
  const nbt=parseStructure(bytes,true);
  if(String(nbt.size)!=='32,32,32'||nbt.clear.length||nbt.entities||nbt.blockEntities)throw Error('Ungültige Rückbauquelle.');
  const tile=newTile(f.origin,project.plan);
  if(String(tile.origin)!==String(f.origin)||tiles.has(tile.id))throw Error('R5-Raster geändert.');
  for(const pt of nbt.placed){
   const pos=[pt.x,pt.y,pt.z].map((n,i)=>n+f.origin[i]);
   if(!matchesLegacy(legacy(...pos),{Name:pt.name,Properties:pt.properties}))continue;
   assertUnprotected(project.plan,pos);
   tile.cells[(pt.y*32+pt.z)*32+pt.x]=0;
  }
  tiles.set(tile.id,tile);
 }
 const pack={id:rollbackPackage,group:'E27',fileRevision:9,title:'Rabenberg · Rückbau des alten Steigs und seiner Wachtpodeste',
  tiles:[...tiles.values()],matchState:(x,y,z,state)=>matchesLegacy(legacy(x,y,z),state),
  notes:['Nur vorhandene, eindeutig E27 gehörende R5-Baublöcke. Gemeinsames Mauerwerk am Tor ist ausgespart.']};
 return verifyResults(architecturePackage({revision:5,palette:[{name:'minecraft:air'}]},pack,world,project,true));
}
export function watchExport(project,world){
 checkSite(project);
 const {cells,footings}=ravenhillWatch(project.plan),tiles=new Map(),palette=[{name:'minecraft:air'}],ids=new Map();
 const chunks=new Map(),regions=new Map();
 for(const [key,y] of footings){
  const [x,z]=key.split(',').map(Number),chunk=[x>>4,z>>4].join(',');
  if(!chunks.has(chunk)){
   const rk=[x>>9,z>>9].join(',');
   if(!regions.has(rk))regions.set(rk,Region.open(world,x>>9,z>>9));
   const c=regions.get(rk)?.chunk(x>>4,z>>4);
   if(!c||!['full','minecraft:full'].includes(c.Status))throw Error('Felsaufnahme fehlt.');
   chunks.set(chunk,chunkBlockReader(c));
  }
  if(chunks.get(chunk)(x,y,z)!=='minecraft:stone')throw Error('Felsauflager geändert bei '+[x,y,z]);
 }
 for(const [key,state] of cells){
  const pos=key.split(',').map(Number),k=pos.map(n=>n>>5).join(',');
  assertUnprotected(project.plan,pos);
  if(!tiles.has(k))tiles.set(k,newTile(pos,project.plan));
  const id=JSON.stringify(state);
  if(!ids.has(id)){ids.set(id,palette.length);palette.push(state);}
  const [x,y,z]=pos;tiles.get(k).cells[((y&31)*32+(z&31))*32+(x&31)]=ids.get(id);
 }
 const pack={id:watchPackage,group:'E27',fileRevision:10,title:'Rabenberg · Ruinenwacht auf dem Felssporn',tiles:[...tiles.values()],
  matchState:(x,y,z,state)=>{
   if(air(state.Name)||state.Name==='minecraft:snow'||matchesLegacy(cells.get([x,y,z].join(',')),state))return true;
   throw Error('Wacht kollidiert mit '+state.Name+' bei '+[x,y,z]);
  },
  notes:['Vorbild: Ravenhill in The Battle of the Five Armies. Turmruine, offener Wachthof, Steinrahmen und vereister Felsabbruch sind an den vermessenen Sporn angepasst. Westlicher Zugang: X400 / Y145 / Z−10259.']};
 const out=verifyResults(architecturePackage({revision:5,palette},pack,world,project,true));
 if(out.report.protectedCells)throw Error('Wacht überschneidet geschützte Blöcke.');
 return out;
}
