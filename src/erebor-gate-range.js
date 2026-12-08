import {createHash} from 'node:crypto';
import {parseNBT,decodeMaybeCompressed} from './nbt.js';
import {inRange} from './erebor-interior.js';

const cache=new Map();
function targets(f,readBytes,kind){
  const data=Buffer.from(readBytes());
  if(createHash('sha256').update(data).digest('hex')!==f.sha256)throw Error('Prüfsumme der Torvorlage abweichend.');
  const root=parseNBT(decodeMaybeCompressed(data)).value;
  if(String(root.size)!=='32,32,32'||!Array.isArray(root.entities)||root.entities.length||root.blocks?.length!==32768)return null;
  const lo=[32,32,32],hi=[-1,-1,-1];
  let count=0;
  for(let i=0;i<root.blocks.length;i++){
    const {pos,state,nbt}=root.blocks[i],name=root.palette?.[state]?.Name;
    if(nbt||!name||pos?.length!==3||pos[0]!==i%32||pos[1]!==(i>>10)||pos[2]!==((i>>5)%32))return null;
    if(name==='minecraft:structure_void')continue;
    if((kind==='clear')!==(name==='minecraft:air')||name==='minecraft:cave_air'||name==='minecraft:void_air')return null;
    count++;
    for(let k=0;k<3;k++){lo[k]=Math.min(lo[k],pos[k]);hi[k]=Math.max(hi[k],pos[k]);}
  }
  return count?{lo,size:hi.map((n,k)=>n-lo[k]+1),count}:null;
}

// Create must reach the deployed anchor and every affected cell. Only ignore
// padding after checking all 32³ explicit block records in the published file.
export function gateInRange(f,at,readBytes){
  if(!at)return false;
  if(inRange(f.origin,f.size,at))return true;
  const match=/^EREBOR_E02_(BAU|AUSHUB)_K(?:14|19)_X(352|384)_Y(160|192)_Z(-\d+)_R[56]$/.exec(f.name??f.id);
  const kind=f.stage??f.kind;
  if(!match||f.group!=='E02'||String(f.origin)!==String(match.slice(2).map(Number))||
    f.origin[2]< -10144||f.origin[2]> -9888||String(f.size)!=='32,32,32'||
    kind!==(match[1]==='BAU'?'build':'clear')||!inRange(f.origin,[1,1,1],at))return false;
  const key=f.sha256+kind;
  if(!cache.has(key)){
    if(cache.size>=128)cache.clear();
    cache.set(key,targets(f,readBytes,kind));
  }
  const b=cache.get(key);
  return !!b&&b.count===f.blocks&&inRange(f.origin.map((v,i)=>v+b.lo[i]),b.size,at);
}
