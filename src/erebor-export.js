import {createHash} from 'node:crypto';
import {Region,regionMtime} from './region.js';
import {chunkBlockReader} from './terrain.js';
import {paintTile,tileNBT,TILE} from './erebor-tiles.js';
import {zipStore} from './zip.js';

// Deliberately restrictive: a saved player build is never treated as generic terrain.
const NATURAL=/^minecraft:(?:air|cave_air|void_air|stone|deepslate|andesite|diorite|granite|tuff|calcite|dirt|coarse_dirt|rooted_dirt|grass_block|podzol|mycelium|sand|red_sand|gravel|clay|mud|water|snow|snow_block|ice|packed_ice|blue_ice|short_grass|tall_grass|fern|large_fern|dead_bush|vine|glow_lichen|seagrass|tall_seagrass|kelp|kelp_plant|lily_pad|sugar_cane|bamboo|bamboo_sapling|pointed_dripstone|dripstone_block|moss_block|moss_carpet|(?:deepslate_)?(?:coal|iron|copper|gold|redstone|emerald|lapis|diamond)_ore|(?:oak|birch|spruce|jungle|acacia|dark_oak|mangrove|cherry)_(?:log|leaves)|(?:red|brown)_mushroom(?:_block)?|mushroom_stem|dandelion|poppy|blue_orchid|allium|azure_bluet|(?:red|orange|white|pink)_tulip|oxeye_daisy|cornflower|lily_of_the_valley|sunflower|lilac|rose_bush|peony)$/;
const hash=b=>createHash('sha256').update(b).digest('hex');
export const isPublishedTerrain = name => NATURAL.test(name);
// Additional natural terrain identified in the saved world at the four finish
// sites. Technical blocks and block-entity buffers retain the same protection.
const finishTerrain=new Set([
 'regions_unexplored:peat_dirt','regions_unexplored:peat_grass_block','regions_unexplored:golden_larch_leaves',
 'regions_unexplored:medium_grass','regions_unexplored:larch_log','regions_unexplored:larch_leaves',
 'regions_unexplored:larch_shrub','regions_unexplored:larch_branch','regions_unexplored:white_snowbelle',
 'create:crimsite','alltheores:deepslate_sulfur_ore','modern_industrialization:deepslate_antimony_ore',
 'modern_industrialization:antimony_ore','astralsorcery:marble_raw',
]);
// Natural materials the architecture exporter can identify in the saved world.
export const isEreborGround = name => isPublishedTerrain(name) || finishTerrain.has(name);
// ZIP timestamps and unrelated region writes can change while every permitted
// block in the exported structures stays identical.
export function sameArchitectureOutput(a,b){
 const signature=r=>JSON.stringify([r.version,r.revision,r.id,r.protectedCells,r.unknownCells,r.skipped,
  r.files.map(f=>[f.id,f.sha256,f.protectedCells,f.unknownCells,f.clearOmitted])]);
 return signature(a)===signature(b);
}
export function architecturePackage(scene,pack,worldDir,project,remainingOnly=false){
 const exclusions={},regions=new Map(),chunks=new Map(),stamps=new Map(),entries=[],files=[],skipped=[],materialTotals={};
 const exclude=(reason)=>{if(pack.finishing)exclusions[reason]=(exclusions[reason]||0)+1;};let protectedCells=0,unknownCells=0;
 const get=(cx,cz)=>{const key=`${cx},${cz}`;if(chunks.has(key))return chunks.get(key);const rk=`${cx>>5},${cz>>5}`;if(!regions.has(rk)){stamps.set(rk,regionMtime(worldDir,cx>>5,cz>>5));regions.set(rk,Region.open(worldDir,cx>>5,cz>>5));}const raw=regions.get(rk)?.chunk(cx&31,cz&31),c=raw?.sections&&['full','minecraft:full'].includes(raw.Status)?{raw,at:chunkBlockReader(raw),state:pack.matchState&&chunkBlockReader(raw,true)}:null;chunks.set(key,c);return c;};
 for(const tile of pack.tiles){const cells=remainingOnly?tile.cells.slice():paintTile(scene,tile),[ox,oy,oz]=tile.origin,buffers=[];let protectedTile=0,unknownTile=0,clearOmitted=0;
  for(let cx=Math.floor((ox-4)/16);cx<=Math.floor((ox+TILE+3)/16);cx++)for(let cz=Math.floor((oz-4)/16);cz<=Math.floor((oz+TILE+3)/16);cz++)for(const b of get(cx,cz)?.raw.block_entities||[])if(b.y>=oy-4&&b.y<oy+TILE+4&&!/^(minecraft:sculk_|evilcraft:blood_stain|naturesaura:aura_bloom|productivetrees:pollinated_leaves)/.test(b.id||''))buffers.push([[b.x-4,b.y-4,b.z-4],[b.x+5,b.y+5,b.z+5]]);
  for(let z=0;z<TILE;z++)for(let x=0;x<TILE;x++){const wx=ox+x,wz=oz+z,c=get(Math.floor(wx/16),Math.floor(wz/16));for(let y=0;y<TILE;y++){const i=(y*TILE+z)*TILE+x,n=cells[i];if(n<0)continue;const wy=oy+y;if(buffers.some(([a,b])=>wx>=a[0]&&wx<b[0]&&wy>=a[1]&&wy<b[1]&&wz>=a[2]&&wz<b[2])){exclude('Nähe zu Block-Entity');cells[i]=-1;protectedTile++;continue;}if(!c){unknownTile++;if(n===0){cells[i]=-1;clearOmitted++;}continue;}const current=c.at(wx,wy,wz);if(pack.matchState&&!pack.matchState(wx,wy,wz,c.state(wx,wy,wz))){cells[i]=-1;continue;}if(pack.matchExisting&&!pack.matchExisting(wx,wy,wz,current)){cells[i]=-1;continue;}if(remainingOnly&&(current===scene.palette[n].name||(n===0&&['minecraft:cave_air','minecraft:void_air'].includes(current)))){cells[i]=-1;continue;}if(!pack.matchState&&!pack.matchExisting&&!NATURAL.test(current)&&!(pack.finishing&&finishTerrain.has(current))&&current!==scene.palette[n].name){exclude(current);cells[i]=-1;protectedTile++;}}}
  protectedCells+=protectedTile;unknownCells+=unknownTile;
  for(const mode of ['build','clear']){if(!cells.some(n=>mode==='build'?n>0:n===0))continue;const out=tileNBT(scene.palette,cells,mode),count=mode==='build'?out.placed:out.air;if(!count)continue;const kind=mode==='build'?'BAU':'AUSHUB',fileName=`EREBOR_${pack.group}${remainingOnly?'_REST':pack.finishing?'_AUSBAU':''}_${kind}_${tile.cannon}_${tile.id}_R${pack.fileRevision??scene.revision}.nbt`,id=fileName.slice(0,-4);entries.push({name:fileName,data:out.bytes});const f={id,fileName,kind:mode,group:pack.group,title:pack.title,origin:tile.origin,size:tile.size,cannon:tile.cannon,cannonPosition:tile.cannonPosition,blocks:count,materials:out.materials,sha256:hash(out.bytes),bytes:out.bytes.length,protectedCells:protectedTile,unknownCells:unknownTile,clearOmitted};files.push(f);if(mode==='build')for(const [n,c]of Object.entries(out.materials))materialTotals[n]=(materialTotals[n]||0)+c;}
  if(cells.every(n=>n<0))skipped.push({tile:tile.id,reason:'empty-or-protected'});
 }
 if(project.plan?.site?.requireKnownArchitecture&&unknownCells)throw Error(`Standort noch nicht vollständig erkundet: ${unknownCells} Zielzellen sind nicht gespeichert. Gebiet laden und Welt speichern lassen; danach das Architekturpaket neu vorbereiten.`);
 const sourceRegions=[...stamps].map(([k,time])=>{const region=k.split(',').map(Number);return{region,savedAt:time?new Date(time).toISOString():null,changedDuringRead:time!==regionMtime(worldDir,...region)};});
 const report={project:project.id,version:project.version,revision:scene.revision,id:pack.id,group:pack.group,title:pack.title,files,skipped,protectedCells,unknownCells,materials:materialTotals,blocks:files.filter(f=>f.kind==='build').reduce((n,f)=>n+f.blocks,0),clearBlocks:files.filter(f=>f.kind==='clear').reduce((n,f)=>n+f.blocks,0),sourceRegions,capturedAt:new Date().toISOString(),worldPlacement:false,...(pack.finishing?{finishing:true,exclusions}:{}),notes:[...(pack.notes||[]),'Zuerst Steinfüllung fertigstellen, dann AUSHUB, danach BAU von unten nach oben.','BAU enthält structure_void an unbeteiligten Positionen. AUSHUB enthält ausschließlich ausdrücklich geplante Luftzellen in bekannten, erlaubten Gelände-Zellen.','BAU: Replace Solid with Any. AUSHUB: Replace Solid with Empty. In beiden Fällen Protect Block Entities EIN.','AUSHUB zerstört alte Blöcke ohne Erstattung. Nur vor dem Neubau und nach Kontrolle der Platzierung verwenden.','Wasser und Lava sind nicht in den Kanonen-Dateien. Erst nach Abdichtung separat einsetzen.','Aushub in nicht gespeicherten Chunks ist ausgelassen. Solche Abschnitte müssen nach Erkundung erneut abgeglichen werden.','Baufortschritt und technische Maschinenfunktionen werden nicht behauptet. A-Standorte sind provisorische Kanonenplattformen: Stützblock bei Y95, Kanone Y96, Raum vorher freihalten.']};
 if(pack.id==='E01_901')report.notes=[...pack.notes,'Nur auf freie Positionen bauen (Replace Mode 0). Block-Entities schützen.'];
 entries.push({name:'KOORDINATEN.csv',data:Buffer.from('Datei;Typ;X;Y;Z;Kanone;KanoneX;KanoneY;KanoneZ;Bloecke\n'+files.map(f=>[f.fileName,f.kind,...f.origin,f.cannon,...f.cannonPosition,f.blocks].join(';')).join('\n'))},{name:'MATERIALIEN.json',data:Buffer.from(JSON.stringify(materialTotals,null,2))},{name:'ANLEITUNG.txt',data:Buffer.from(`${pack.title} · ${pack.id} · Architektur R${scene.revision}\n\n${report.notes.join('\n\n')}\n\nDrehung NONE (0°), Spiegelung NONE. X/Y/Z aus KOORDINATEN.csv sind die Schematic-Anker, keine Kanonenkoordinaten.\n\nGeschützte Zielzellen: ${protectedCells}; nicht gespeicherte Zielzellen: ${unknownCells}.\n`)});
 return{bytes:zipStore(entries),report};
}
