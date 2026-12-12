import {readFileSync} from 'node:fs';
import {zipStore} from './zip.js';

// Exact positions verified against the saved world's structure start and the
// rotated 48×23×48 abandoned_temple template. No vanilla masonry is included.
const rows=JSON.parse(readFileSync(new URL('./erebor-fleet/baufeld-0812.json',import.meta.url)));
export const templePackage='E23_907';
// The deployed helper controller does not accept the surveyed R8 temple cuts.
export function templeMainOnly(version,site,part,name){
 return version===12&&site==='K37'&&part===templePackage&&
  /^EREBOR_E23_REST_AUSHUB_K37_X(?:416|448)_(?:Y64_Z-10080|Y(?:64|96)_Z-10048)_R8$/.test(name);
}
export const templeCells=new Map();
const plants=[];
for(const [id,runs] of Object.entries(rows)){
 for(const [x,y,z,length] of runs)for(let dx=0;dx<length;dx++){
  const pos=[x+dx,y,z];
  if(id.startsWith('cataclysm:'))templeCells.set(pos.join(','),id);
  else plants.push({pos,id});
 }
}
export function templeTiles(project){
 if(project.version!==12||project.plan.rotationDegrees!==90||String(project.plan.worldOrigin)!=='384,88,-10000')throw Error('Standort Erebor geändert.');
 const site=project.plan.cannonLayout.stations.find(s=>s.id==='K37');
 if(!site||String(site.position)!=='490,-32,-10040')throw Error('Standort K37 geändert.');
 const tiles=new Map();
 for(const key of templeCells.keys()){
  const pos=key.split(',').map(Number),origin=pos.map(n=>Math.floor(n/32)*32),k=origin.join(',');
  if(project.plan.mountainFill.protectedBoxes.some(b=>pos.every((v,i)=>v>=b.bounds[0][i]&&v<b.bounds[1][i])))throw Error('Tempelziel in aktuellem Schutzgebiet.');
  if(!tiles.has(k))tiles.set(k,{id:'X'+origin[0]+'_Y'+origin[1]+'_Z'+origin[2],origin,size:[32,32,32],cannon:'K37',cannonPosition:site.position,cells:new Int16Array(32**3).fill(-1)});
  const [x,y,z]=pos.map((n,i)=>n-origin[i]);tiles.get(k).cells[(y*32+z)*32+x]=0;
 }
 return {id:templePackage,group:'E23',fileRevision:8,title:'Vorplatz · Reste des generierten Cataclysm-Tempels',tiles:[...tiles.values()],
  matchExisting:(x,y,z,block)=>templeCells.get([x,y,z].join(','))===block,
  notes:['Aushub nur für eingemessene Tempelblöcke. Quelle: registrierter Abandoned Temple bei 433 / 75 / −10080, mit der gedrehten Originalstruktur abgeglichen.']};
}
export function decorationPack(){
 const lines=plants.map(({pos,id})=>{
  const [x,y,z]=pos,coords=pos.join(' ');
  return 'execute in minecraft:overworld if loaded '+coords+' if block '+coords+' '+id+' unless data block '+[x,y+1,z].join(' ')+' id run setblock '+coords+' minecraft:air replace';
 });
 return zipStore([{name:'pack.mcmeta',data:Buffer.from(JSON.stringify({pack:{pack_format:48,description:'Erebor · fünf Aura Blooms und ein Blutfleck auf Bauzielen'}}))},
  {name:'data/campus/function/erebor_baufeld.mcfunction',data:Buffer.from(lines.join('\n')+'\n')}]);
}
