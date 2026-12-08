import {createHash} from 'node:crypto';
import {parseStructure} from './nbt.js';
import {inRange} from './erebor-interior.js';
import {architecturePackage} from './erebor-export.js';

export const gateRepairId='E02_905';
export const gateSources=[
  ['E02_001','EREBOR_E02_BAU_K37_X352_Y64_Z-10112_R5','941399240be9cdbb5bc705f5a7d039183fe07b763d9fbe689deff5fb554b1ed8'],
  ['E02_001','EREBOR_E02_AUSHUB_K37_X352_Y64_Z-10112_R5','6a15513e67163631ffd6a2514731cf03c39105debd69ac67934d314a775229e6'],
  ['E03_001','EREBOR_E03_AUSHUB_K37_X384_Y64_Z-10080_R5','80065e0708bad8f4e1d5fd1a0b92d807a56c0f6a276798370a7ba15625bc741e'],
  ['E03_001','EREBOR_E03_AUSHUB_K37_X384_Y64_Z-10112_R5','a5f5dcbb5934646fb57a55d023934203b183ca628c69843ff7baafd2bf56e361'],
  ['E02_001','EREBOR_E02_BAU_K19_X352_Y64_Z-10016_R5','d70a0f248d1e78813667be6f8e5d10c72063275b8c64e3ffc0a48216d03dce22'],
  ['E02_001','EREBOR_E02_BAU_K19_X352_Y64_Z-9984_R5','30338bb68f913946b4892f8b6f9fc16a70c88688c49190739d3ac18f71c36751'],
];

export function gateRepair(project,sources,worldDir){
  if(project.version!==12||String(project.plan.worldOrigin)!=='384,88,-10000'||project.plan.rotationDegrees!==90||sources.length!==gateSources.length)throw Error('Standort oder Quellen des Torabgleichs geändert.');
  const tiles=new Map(),palette=[{name:'minecraft:air',props:{}}],index=new Map();
  for(const [i,{f,bytes}] of sources.entries()){
    const [,id,sha]=gateSources[i],m=id.match(/_(BAU|AUSHUB)_(K\d\d)_X(-?\d+)_Y(-?\d+)_Z(-?\d+)_R5$/);
    if(f.id!==id||f.fileName!==id+'.nbt'||f.sha256!==sha||createHash('sha256').update(bytes).digest('hex')!==sha||
      f.cannon!==m[2]||String(f.origin)!==String(m.slice(3).map(Number))||!inRange(f.origin,f.size,f.cannonPosition))throw Error('Quelle oder Reichweite am Tor geändert: '+id);
    const nbt=parseStructure(bytes,true);
    if(String(nbt.size)!=='32,32,32'||nbt.blockEntities||nbt.entities||
      (m[1]==='BAU'?nbt.clear.length||nbt.placed.length!==f.blocks:nbt.placed.length||nbt.clear.length!==3*f.blocks))throw Error('Unbekannter Inhalt im Torplan.');
    const [ox,oy,oz]=f.origin,key=String(f.origin);
    let tile=tiles.get(key);
    if(!tile){
      tile={id:`X${ox}_Y${oy}_Z${oz}`,origin:f.origin,size:nbt.size,cannon:f.cannon,cannonPosition:f.cannonPosition,cells:new Int16Array(32**3).fill(-1)};
      tiles.set(key,tile);
    }
    function target(x,y,z,state){
      if(ox+x<350||ox+x>415||oy+y<79||oy+y>215||oz+z< -10120||oz+z> -9881)return;
      const offset=(y*32+z)*32+x;
      if(tile.cells[offset]!==-1)throw Error('Doppeltes Bau- oder Aushubziel am Tor.');
      tile.cells[offset]=state;
    }
    for(let k=0;k<nbt.clear.length;k+=3)target(nbt.clear[k],nbt.clear[k+1],nbt.clear[k+2],0);
    for(const {x,y,z,name,properties={}} of nbt.placed){
      const key=JSON.stringify([name,properties]);
      if(!index.has(key)){index.set(key,palette.length);palette.push({name,props:properties});}
      target(x,y,z,index.get(key));
    }
  }
  const pack={id:gateRepairId,group:'E02',title:'Großes Tor · Restarbeiten an Torfuß und Vorplatz',tiles:[...tiles.values()],
    notes:['Differenz zwischen quittierten Originalplänen und gespeicherter Welt. Der Aushub geht dem Mauerwerk vor.']};
  const out=architecturePackage({revision:5,palette},pack,worldDir,project,true);
  if(out.report.unknownCells||out.report.files.some(f=>f.clearOmitted)||!out.report.files.length)throw Error('Der Torabgleich ist unvollständig oder alle Zielblöcke sind bereits fertig.');
  return out;
}
