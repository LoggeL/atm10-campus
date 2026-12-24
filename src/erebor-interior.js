import {mountainTop} from './project-stone.js';
import {Region} from './region.js';
import {chunkBlockReader} from './terrain.js';
import {parseStructure} from './nbt.js';
import {saplingSoil} from './erebor-saplings.js';
import {isPublishedTerrain,isEreborGround} from './erebor-export.js';
import {templePackage,templeCells} from './erebor-temple.js';

// Snow left on the two published gate-foot excavation tiles (E02_905).
const gateSnowClearance=new Set(['384,93,-10076','385,90,-10102','386,90,-10102','387,90,-10102','398,95,-10089']);

export const interiorGroup=id=>/^(?:E(?:0[5-9]|1[0-46-9]|21[AB]|3[0-9])|S[1-4])$/.test(id);
// The published R5 Ravenhill route floats over the frozen valley. Keep its
// two original mixed gate-foot tiles on hold too; later surveyed repairs
// carry their own revisions and can be evaluated independently.
export function ravenhillSurveyHold(version,name){
 return version===12&&(/^EREBOR_E27_.*_R5$/.test(name)||
  /^EREBOR_E03_(?:REST_|AUSBAU_)?(?:AUSHUB|BAU)_\w+_X384_Y64_Z-(?:10080|10112)_R5$/.test(name));
}
// Each architecture file occupies one aligned 32³ tile. Excavations on other
// levels can proceed independently. Build the structure from its lowest open
// level, after every excavation in that tile has finished.
export function interiorFrontier(open,taken,allArchitecture=false,slot='A'){
 const columns=new Map(),candidates=[];
 for(const entry of open){
  if(!(interiorGroup(entry.group)||allArchitecture&&['build','clear'].includes(entry.stage))||entry.origin?.length!==3||entry.size?.length!==3||
     !entry.size.every(n=>n===32)||!entry.origin.every(n=>Number.isInteger(n)&&n%32===0))continue;
  const key=entry.origin[0]+','+entry.origin[2],y=entry.origin[1];
  if(!columns.has(key))columns.set(key,new Map());
  const levels=columns.get(key);
  if(!levels.has(y))levels.set(y,[]);
  levels.get(y).push(entry);
 }
 for(const levels of columns.values()){
  // A finishing pass is gated on all rough work in its own room/column.
  // Counting that same pass as the lowest pending floor deadlocks the two.
  // Keep unrelated rooms and any already assigned work as real dependencies.
  const rough=new Set();
  for(const entries of levels.values())for(const e of entries){
   if(!e.finishing&&!ravenhillSurveyHold(e.sourceVersion,e.name))rough.add(e.group);
  }
  const countsAsFloor=e=>!ravenhillSurveyHold(e.sourceVersion,e.name)&&
    (!e.finishing||!rough.has(e.group)||taken.has(e.name));
  const lowest=Math.min(...[...levels].filter(([,entries])=>entries.some(countsAsFloor)).map(([y])=>y));
  for(const [y,entries] of levels){
   const split=entries.filter(e=>e.parent&&e.slot&&e.stage==='clear');
   if(split.length){
    if(!entries.some(e=>taken.has(e.name)&&!split.includes(e))){
     const part=split.find(e=>e.slot===slot&&!taken.has(e.name));
     if(part)candidates.unshift(part);
    }
    continue;
   }
   if(entries.some(e=>taken.has(e.name)))continue;
   const released=entries.filter(e=>!ravenhillSurveyHold(e.sourceVersion,e.name));
   const base=released.filter(e=>!e.finishing),phase=base.length?base:released;
   // A checked partial tile runs before its still open parent at this level.
   if(phase.some(e=>e.assists))phase.sort((a,b)=>Number(!!b.assists)-Number(!!a.assists));
   const first=phase.find(e=>e.part==='E27_908'&&e.stage==='clear')??phase.find(e=>e.part===templePackage&&e.stage==='clear')??phase.find(e=>e.stage==='clear')??(y===lowest&&phase.find(e=>e.stage==='build'));
   if(first)candidates.push(first);
  }
 }
 return candidates.sort((a,b)=>Number(!!b.slot)-Number(!!a.slot)||Number(b.part==='E27_908')-Number(a.part==='E27_908')||a.origin[1]-b.origin[1]);
}
export function interiorColumns(origin,size,base){
 const out=[];
 for(let ix=Math.floor((origin[0]-base[0])/64);ix<=Math.floor((origin[0]+size[0]-1-base[0])/64);ix++)
  for(let iz=Math.floor((origin[2]-base[2])/64);iz<=Math.floor((origin[2]+size[2]-1-base[2])/64);iz++)out.push([ix,iz]);
 return out;
}
export function inRange(origin,size,at){
 return Math.hypot(...origin.map((n,i)=>Math.max(Math.abs(n-at[i]),Math.abs(n+size[i]-1-at[i]))))<256;
}
export function insideMassif(plan,origin,size){
 const [x,y,z]=origin,[w,h,d]=size;
 if(x+w>plan.worldOrigin[0]-36||y<plan.mountainFill.bounds[0][1])return false;
 const intersects=([a,b])=>origin.every((v,i)=>v<b[i]&&v+size[i]>a[i]);
 if(plan.mountainFill.protectedBoxes.some(p=>intersects(p.bounds))||plan.zones.some(s=>!interiorGroup(s.id)&&s.worldBounds&&intersects(s.worldBounds)))return false;
 for(let i=x;i<x+w;i++)for(let k=z;k<z+d;k++){const top=mountainTop(plan,i,k);if(top==null||y+h>top)return false;}
 return true;
}
const air=name=>['minecraft:air','minecraft:cave_air','minecraft:void_air'].includes(name);
// The gate foundation can replace naturally occurring mountain rock and snow.
const gateGeology=name=>isPublishedTerrain(name)&&(name.endsWith('_ore')||
 /^minecraft:(?:snow|snow_block|ice|packed_ice|blue_ice|calcite|clay|dripstone_block|pointed_dripstone)$/.test(name));
// The published east gate footing crosses water. These are its full masonry blocks.
// Do not open waterlogged stairs, slabs or adjoining water cells to the printer.
const gateMasonry=new Set(['minecraft:stone_bricks','create:polished_cut_tuff','chipped:smooth_stone_bricks',
 'rechiseled:gold_block_polished_connecting','rechiseled:blackstone_tiles_connecting','chipped:inlayed_glowstone']);
// The published Celduin river cut and Dale's terrace foundations can work
// through the natural materials their plans cross, at their published anchors.
export function terrainWork(version,site,e){
 if(version!==12||e.revision!==5||!Array.isArray(e.origin)||!/^K\d{2}$/.test(site)||
    !(e.group==='E23'&&e.stage==='clear'||e.group==='E20'&&e.stage==='build'))return null;
 const [x,y,z]=e.origin,phase=e.stage==='clear'?'AUSHUB':'BAU';
 return e.name===`EREBOR_${e.group}_${phase}_${site}_X${x}_Y${y}_Z${z}_R5`?e.group:null;
}
// A published finish is an intentional second pass through the original floor.
// Only the matching, receipted rough tile can attest to the previous cells.
export function roughFloorFor(entry,files,finished,read){
 if(!entry.finishing||entry.sourceVersion!==12||entry.revision!==5||
    !['E07','E10','E12','E19'].includes(entry.group)||!['build','clear'].includes(entry.stage)||
    !entry.name.startsWith('EREBOR_'+entry.group+'_AUSBAU_')||String(entry.size)!=='32,32,32')return;
 const matches=files.filter(f=>!f.finishing&&!f.assists&&f.stage==='build'&&f.group===entry.group&&
   f.sourceVersion===entry.sourceVersion&&f.revision===entry.revision&&f.name.startsWith('EREBOR_'+entry.group+'_BAU_')&&
   String(f.origin)===String(entry.origin)&&String(f.size)===String(entry.size)&&finished(f.name));
 if(matches.length!==1)return;
 const {job,bytes}=read(matches[0]);
 if(job.phase==='build'&&String(job.desired.anchor)===String(entry.origin)&&String(job.size)===String(entry.size))return bytes;
}
const floorStone=new Set(['minecraft:stone_bricks','create:polished_cut_tuff',
 'create:polished_cut_deepslate','rechiseled:blackstone_tiles_connecting']);
export function interiorWorldCheck(world,{bytes,anchor,kind,completed=false,minimumSave=0,outdoor=false,details=false,resumeSurface=false,watercity=false,gateTerrain=false,terrainWorkGroup=null,publishedMountainWork=false,templeCleanup=false,ravenhillCheck=null,roughFloor},blockedColumns){
 const rejected=reason=>details?reason:false;
 const plan=parseStructure(bytes,completed);
 if(plan.entities||plan.blockEntities||!['build','clear','surface'].includes(kind))return false;
 const points=kind==='clear'?[]:plan.placed;
 if(kind==='clear'){
  if(plan.placed.length)return false;
  for(let i=0;i<plan.clear.length;i+=3)points.push({x:plan.clear[i],y:plan.clear[i+1],z:plan.clear[i+2],name:'minecraft:air'});
 }else if(plan.clear.length)return false;
 if(!points.length)return false;
 const regions=new Map(),readers=new Map(),stamps=new Map(),tech=[];
 const [ox,oy,oz]=anchor,[sx,sy,sz]=plan.size;
 const gateSnow=kind==='clear'&&ox===384&&oy===64&&(oz===-10080||oz===-10112)&&points.length<=4&&
   points.every(p=>gateSnowClearance.has([ox+p.x,oy+p.y,oz+p.z].join(',')));
 const gateFooting=gateTerrain&&outdoor&&kind==='build'&&ox===480&&oy===96&&oz===-10016;
 for(let cx=(ox-4)>>4;cx<=(ox+sx+3)>>4;cx++)for(let cz=(oz-4)>>4;cz<=(oz+sz+3)>>4;cz++){
  const rk=(cx>>5)+','+(cz>>5);
  if(!regions.has(rk))regions.set(rk,Region.open(world,cx>>5,cz>>5));
  const region=regions.get(rk),chunk=region?.chunk(cx,cz);
  if(!chunk?.sections?.length||chunk.xPos!==cx||chunk.zPos!==cz||!['full','minecraft:full'].includes(chunk.Status))return rejected('Weltstand fehlt für Chunk '+cx+' / '+cz);
  const key=cx+','+cz;
  readers.set(key,chunkBlockReader(chunk,true));
  if(minimumSave)stamps.set(key,region.buf.readUInt32BE(4096+4*((cx&31)+(cz&31)*32))*1000);
  for(const b of chunk.block_entities||[])if(b.y>=oy-4&&b.y<oy+sy+4)tech.push(b);
 }
 const index=pt=>pt.x+sx*(pt.z+sz*pt.y);
 let previous;
 if(roughFloor&&publishedMountainWork&&!completed&&!watercity&&!templeCleanup&&!ravenhillCheck&&kind!=='surface'){
  const rough=parseStructure(roughFloor,true);
  if(rough.entities||rough.blockEntities||rough.clear.length||String(rough.size)!==String(plan.size))return rejected('Rohbau passt nicht zum Ausbau');
  previous=new Map(rough.placed.filter(pt=>floorStone.has(pt.name)).map(pt=>[index(pt),pt]));
 }
 const planned=kind==='surface'?new Map(points.map(pt=>[index(pt),pt.name])):null;
 function checkPoint(pt){
  const x=pt.x+anchor[0],y=pt.y+anchor[1],z=pt.z+anchor[2],cx=x>>4,cz=z>>4,key=cx+','+cz;
  if(minimumSave&&stamps.get(key)<minimumSave)return false;
  const at=readers.get(key),state=at(x,y,z),name=state.Name;
  if(ravenhillCheck&&!ravenhillCheck(x,y,z,state,pt,at))return rejected('Rabenberg-Ziel oder Felsauflager geändert bei '+[x,y,z].join(' / '));
  if(templeCleanup){
   const expected=templeCells.get([x,y,z].join(','));
   if(kind!=='clear'||!expected||!air(name)&&name!==expected)return rejected('Tempelzelle geändert: '+[x,y,z].join(' / '));
  }
  const protectedEntity=tech.find(b=>{
   // Export omits the decoration itself. Only a published mountain cut or
   // foundation may remove its natural support, never the block entity.
   if(b.id==='naturesaura:aura_bloom'||b.id==='evilcraft:blood_stain'||b.id==='productivetrees:pollinated_leaves'){
    if(b.x!==x||b.z!==z||b.y!==y&&b.y!==y+1)return false;
    if(b.y===y+1&&publishedMountainWork&&!completed&&!watercity&&!templeCleanup&&!ravenhillCheck&&
       (kind==='clear'||kind==='build')&&(name==='minecraft:stone'||name==='minecraft:grass_block')&&
       (b.id==='naturesaura:aura_bloom'||b.id==='evilcraft:blood_stain')&&at(x,b.y,z).Name===b.id)return false;
    return true;
   }
   return Math.abs(b.x-x)<=4&&Math.abs(b.y-y)<=4&&Math.abs(b.z-z)<=4;
  });
  if(protectedEntity)return rejected('Geschützte Block-Entity bei Ziel '+[x,y,z].join(' / ')+(protectedEntity.id?' · '+protectedEntity.id:''));
  const sapling=kind==='surface'&&/^minecraft:(?:oak|spruce|birch)_sapling$/.test(pt.name);
  const grown=sapling&&name===pt.name.replace('_sapling','_log');
  const matches=kind==='clear'?air(name):name===pt.name||grown;
  if(completed){
   if(!matches||(!sapling&&Object.entries(pt.properties??{}).some(([key,val])=>state.Properties?.[key]!==val)))return false;
  }else if(kind==='surface'){
   // Grass spreads onto exposed dirt and reverts under a solid cover. The
   // fill-only printer may keep either soil when resuming an interrupted job.
   const dirtAndGrass=resumeSurface&&((pt.name==='minecraft:dirt'&&name==='minecraft:grass_block')||
    (pt.name==='minecraft:grass_block'&&name==='minecraft:dirt'));
   const thinSnow=name==='minecraft:snow'&&state.Properties?.layers==='1'&&
    ['minecraft:dirt','minecraft:grass_block','minecraft:snow_block'].includes(pt.name);
   if(!matches&&!dirtAndGrass&&!thinSnow&&!air(name))return rejected([x,y,z].join(' / ')+': '+name+' vorhanden, '+pt.name+' geplant');
   if(sapling&&!grown&&!saplingSoil(planned.get(index(pt)-sx*sz)??at(x,y-1,z).Name))return rejected('Pflanzboden fehlt bei '+[x,y,z].join(' / '));
   if(!pt.name.endsWith('_leaves')&&!planned.has(index(pt)-sx*sz)&&air(at(x,y-1,z).Name))return rejected('Untergrund fehlt bei '+[x,y,z].join(' / '));
  }else if(previous?.has(index(pt))&&previous.get(index(pt)).name===name&&
    Object.entries(previous.get(index(pt)).properties??{}).every(([k,v])=>state.Properties?.[k]===v)){
   return;
  }else if(!matches&&!air(name)&&name!=='minecraft:stone'&&!(watercity&&isPublishedTerrain(name))&&
    !ravenhillCheck&&!templeCleanup&&!(publishedMountainWork&&isEreborGround(name))&&
    !(gateSnow&&name==='minecraft:snow')&&
    !(terrainWorkGroup==='E23'&&kind==='clear'&&name.endsWith('_ore')&&isPublishedTerrain(name))&&
    !(terrainWorkGroup==='E20'&&kind==='build'&&outdoor&&isPublishedTerrain(name)&&
      (pt.name==='minecraft:stone_bricks'||pt.name==='chipped:smooth_stone_bricks'))&&
    !(gateFooting&&name==='minecraft:water'&&gateMasonry.has(pt.name))&&
    !(gateTerrain&&kind==='build'&&outdoor&&gateGeology(name))&&
    !(outdoor&&/^minecraft:(?:dirt|grass_block|gravel|sand|andesite|diorite|granite|tuff|deepslate)$/.test(name)))return rejected([x,y,z].join(' / ')+' · '+name);
 }
 // For a surface survey collect entire vertical columns. A conflict still
 // rejects the input exactly as it does in the dispatcher.
 let firstError;
 for(const pt of points){
  const error=checkPoint(pt);
  if(error===undefined)continue;
  if(kind!=='surface'||!blockedColumns)return error;
  firstError??=error;
  blockedColumns.add(pt.x+sx*pt.z);
 }
 return firstError??true;
}
export function interiorRelease(db){
 db.exec('CREATE TABLE IF NOT EXISTS erebor_interior_columns(v INTEGER,ix INTEGER,iz INTEGER,PRIMARY KEY(v,ix,iz))');
 const verified=db.prepare("SELECT 1 FROM erebor_massif_columns c JOIN erebor_massif_audits a USING(v,ix,iz) JOIN erebor_urn_surveys u USING(v,ix,iz) WHERE c.v=? AND c.ix=? AND c.iz=? AND c.state='done' AND a.verified IS NOT NULL AND u.due=0");
 const pending=db.prepare("SELECT 1 FROM erebor_massif_tiles WHERE v=? AND tile GLOB ? AND done=0 AND (special=0 OR tile GLOB '*_URN_*') LIMIT 1");
 const active=db.prepare("SELECT json_extract(state,'$.job.desired.anchor') a,json_extract(state,'$.job.size') s FROM erebor_queue_sites WHERE json_type(state,'$.job.desired.anchor')='array' AND json_extract(state,'$.job.desired.blueprint') LIKE 'EREBOR_STEIN_%' UNION ALL SELECT json_extract(job,'$.desired.anchor'),json_extract(job,'$.size') FROM erebor_helpers WHERE version=? AND name LIKE 'EREBOR_STEIN_%' UNION ALL SELECT json_extract(job,'$.desired.anchor'),json_extract(job,'$.size') FROM erebor_selections WHERE version=? AND status='waiting' AND name LIKE 'EREBOR_STEIN_%'");
 const released=db.prepare('SELECT 1 FROM erebor_interior_columns WHERE v=? AND ix=? AND iz=?');
 const mark=db.prepare('INSERT OR IGNORE INTO erebor_interior_columns VALUES(?,?,?)');
 const key=(x,z)=>'X'+String(x).padStart(2,'0')+'_Z'+String(z).padStart(2,'0')+'_*';
 const isReleased=(v,x,z)=>!!released.get(v,x,z);
 return {isReleased,allows(v,cols){
  return cols.every(([x,z])=>isReleased(v,x,z)||verified.get(v,x,z)&&!pending.get(v,key(x,z)));
 },busy(v,base){return new Set(active.all(v,v).flatMap(r=>interiorColumns(JSON.parse(r.a),JSON.parse(r.s),base).map(p=>p.join(','))));},
 mark(v,cols){for(const [x,z] of cols)mark.run(v,x,z);}};
}
