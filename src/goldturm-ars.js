import { Region } from './region.js';
import { requireActor } from './auth.js';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { parseNBT } from './nbt.js';
import { sendCachedJson } from './http-cache.js';

export const goldStation = 'Blutfarm-Suedwest';
export const goldComputer = 95;
export const goldVersion = '1.4.37';

// One material release for the running 46C job. Reassigning the plan creates a new assignment.
export function goldBuildRelease(plan) {
  const b = plan.alignment?.binding;
  return plan.assignment === 1796466484 && plan.blueprint?.id === '46C_AE2_Turm_Sourcevorrat'
    && plan.blueprint.version === 1 && plan.state === 'feeding' && plan.alignment?.enabled === true
    && plan.alignment.state === 'aligned' && b?.dimension === 'minecraft:overworld'
    && b.x === 49 && b.y === 64 && b.z === 89;
}
export const essenceNames = ['air', 'earth', 'fire', 'water'];
const fixtures = [[49,65,87,'imbuement_chamber'],[49,64,86,'arcane_pedestal'],
  [50,64,87,'arcane_pedestal'],[48,65,87,'arcane_pedestal']];
// Read the inventory of the dedicated chamber, pedestals and input barrel only.
// Item components and unrelated block entities never leave the server.
export function readGoldWorkbench(chunk) {
  return [...fixtures,[49,63,87,'barrel']].map(([x,y,z,type])=>{
    const id=(type==='barrel'?'minecraft:':'ars_nouveau:')+type;
    const block=chunk?.block_entities?.find(b=>b.x===x && b.y===y && b.z===z && b.id===id);
    const stacks=type==='barrel'?block?.Items:[block?.itemStack];
    const items=(Array.isArray(stacks)?stacks:[]).filter(s=>typeof s?.id==='string' && /^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(s.id) && s.id!=='minecraft:air')
      .map(s=>({id:s.id,count:Number.isInteger(s.count)?s.count:1}));
    return {pos:[x,y,z],type,present:!!block,items};
  });
}
const positions = [
  [72,168,29], [73,168,29], [74,168,29],
  [69,168,31], [69,168,32], [69,168,33],
  [77,168,31], [77,168,32], [77,168,33],
];
const stationChunks=[[3,5],[4,1],[4,2]];

function worldData(root,name) {
  try {
    const b=readFileSync(join(root,name));
    const raw=b[0]===31 && b[1]===139 ? gunzipSync(b,{maxOutputLength:32*1024*1024}) : b;
    return parseNBT(raw,{preserveLongs:true}).value;
  } catch {return null;}
}

// Report persistent tickets for the three machine chunks only. Ticket owners,
// unrelated locations and other contents of the level files stay private.
export function goldChunkTickets(data,level) {
  const vanilla=data?.Forced?.words;
  const spawnRadius=Number(level?.GameRules?.spawnChunkRadius);
  return stationChunks.map(([x,z])=>{
    const key=(BigInt(z)<<32n)|BigInt(x);
    let forced=false;
    for(let i=0;i<(vanilla?.length||0);i+=2) {
      if(vanilla[i]===z && vanilla[i+1]===x) forced=true;
    }
    const ticking=new Set();
    for(const group of data?.ModForced||[]) {
      for(const entry of group.ModForced||[]) {
        if(entry.Chunk===key && (entry.TickingBlocks?.length || entry.TickingEntities?.length)) {
          const controller=group.Controller || group.Mod;
          if(typeof controller==='string' && /^[a-z0-9_:.-]{1,100}$/.test(controller)) ticking.add(controller);
        }
      }
    }
    const spawn=Number.isInteger(level?.SpawnX) && Number.isInteger(level?.SpawnZ) && Number.isInteger(spawnRadius)
      ? spawnRadius>0 && Math.max(Math.abs(x-(level.SpawnX>>4)),Math.abs(z-(level.SpawnZ>>4)))<spawnRadius : null;
    return {chunk:[x,z],vanilla:data ? forced : null,ticking:data ? [...ticking] : null,spawn};
  });
}

// Both tower chunks are in r.0.0. The Anvil header timestamps belong to the
// individual chunks, independently of other players building in the region.
export function readGoldJars(region, time = Date.now()) {
  const chunks = new Map();
  const jars = positions.map(pos => {
    const [x,y,z] = pos, cx = x >> 4, cz = z >> 4, index = cx + 32 * cz;
    if (!chunks.has(index)) chunks.set(index, region?.chunk(cx, cz) || {});
    const chunk = chunks.get(index);
    const jar = chunk.block_entities?.find(b => b.x === x && b.y === y && b.z === z && b.id === 'ars_nouveau:source_jar');
    const source = jar?.source;
    const stamp = region?.buf?.readUInt32BE(4096 + 4 * index) * 1000;
    return {pos, source: Number.isInteger(source) && source >= 0 && source <= 10000 ? source : null,
      savedAt: stamp > 0 ? new Date(stamp).toISOString() : null};
  });
  const total = jars.every(j => j.source !== null) ? jars.reduce((n,j) => n+j.source, 0) : null;
  const recent = jars.every(j => {const age=time-Date.parse(j.savedAt); return age>=0 && age<=600000;});
  return {jars, total, recent, readAt:new Date(time).toISOString()};
}

export function goldReport(value) {
  if (!value || typeof value !== 'object') return undefined;
  const num = n => Number.isSafeInteger(n) && n >= 0 ? n : null;
  return {stage:String(value.stage || '').slice(0,40), detail:String(value.detail || '').slice(0,300),
    stock:num(value.stock), before:num(value.before), sourceAtOrder:num(value.sourceAtOrder),
    accepted:value.accepted === true,
    abjuration:{stock:num(value.abjuration?.stock),delivered:value.abjuration?.delivered===true,
      pattern:value.abjuration?.pattern===true, batch:num(value.abjuration?.batch),completed:num(value.abjuration?.completed),
      glyphs:num(value.abjuration?.glyphs),skulls:num(value.abjuration?.skulls),glyphPattern:value.abjuration?.glyphPattern===true,
      eyeCraftable:typeof value.abjuration?.eyeCraftable==='boolean'?value.abjuration.eyeCraftable:null,
      spiderEyes:num(value.abjuration?.spiderEyes),mushrooms:num(value.abjuration?.mushrooms)},
    materials:Object.fromEntries(Object.entries(value.materials || {})
      .filter(([name])=>name==='ae2:blank_pattern'||/^(minecraft|ars_nouveau|allthemodium):[a-z_]{1,40}$/.test(name)).slice(0,24)
      .map(([name,count])=>[name,num(count)])),
    essences:Object.fromEntries(essenceNames.map(k => [k,
      {pattern:value.essences?.[k]?.pattern === true, stock:num(value.essences?.[k]?.stock),
       raw:num(value.essences?.[k]?.raw), rawPattern:value.essences?.[k]?.rawPattern === true}]))};
}

// Only read the machines belonging to blueprint 46. Send item IDs and counts
// without player data, item components or unrestricted block-entity NBT.
export function readGoldApparatus(region) {
  const machines=[1,2].flatMap(z=>region?.chunk(4,z)?.block_entities || []);
  const at=(x,y,z,id)=>machines.find(b=>b.x===x && b.y===y && b.z===z && b.id===id);
  const item=s=>typeof s?.id==='string' && /^[a-z0-9_]+:[a-z0-9_]+$/.test(s.id)
    ? {id:s.id,count:Number.isInteger(s.count) ? s.count : 1} : null;
  const sorter=(x,z)=>{
    const b=at(x,166,z,'mekanism:logistical_sorter');
    if (!b) return null;
    return {eject:!!b.eject,roundRobin:!!b.round_robin,single:!!b.single_item,
      filters:Array.isArray(b.filters) ? b.filters.slice(0,16).map(f=>({
        item:item(f.target_stack)?.id || null,
        mod:typeof f.modid==='string' && /^[a-z0-9_*.-]{1,80}$/.test(f.modid) ? f.modid : null,
        tag:typeof f.tag==='string' && /^[a-z0-9_*:/.-]{1,120}$/.test(f.tag) ? f.tag : null,
        enabled:f.enabled!==0
      })) : []};
  };
  const app=at(73,166,37,'ars_nouveau:enchanting_apparatus');
  const chest=at(73,166,31,'minecraft:chest');
  const pipe=at(72,166,37,'mekanism:ultimate_logistical_transporter');
  const sides=pipe?.connection;
  const pads=[35,36,38,39].flatMap(z=>[70,76].map(x=>{
    const pad=at(x,168,z,'ars_nouveau:arcane_pedestal');
    return {pos:[x,168,z],present:!!pad,item:item(pad?.itemStack)};
  }));
  return {east:sorter(74,31),south:sorter(73,32),pads,
    chest:chest ? (chest.Items || []).map(item).filter(Boolean) : null,
    apparatus:app ? {crafting:!!app.is_crafting,counter:app.counter || 0,item:item(app.itemStack)} : null,
    returnEast:sides?.length===6 && Number.isInteger(sides[5]) ? sides[5] : null};
}

export function registerGoldArs(app, campus) {
  let cached, sampled = 0, tickets, ticketsAt=0;
  const db=campus.db;
  db.exec('CREATE TABLE IF NOT EXISTS gold_ars_abjuration (id INTEGER PRIMARY KEY CHECK (id=1), actor INTEGER NOT NULL, ordered TEXT NOT NULL)');
  const order=()=>db.prepare('SELECT ordered FROM gold_ars_abjuration WHERE id=1').get();
  db.exec('CREATE TABLE IF NOT EXISTS gold_star_essences (id INTEGER PRIMARY KEY CHECK(id=1), actor INTEGER NOT NULL, ordered TEXT NOT NULL)');
  const batch=()=>db.prepare('SELECT ordered FROM gold_star_essences WHERE id=1').get();
  app.post('/api/goldturm/ars/stars17',async req=>{
    const actor=requireActor(req,'admin');
    db.prepare('INSERT OR IGNORE INTO gold_star_essences VALUES(1,?,?)').run(actor.user.id,new Date().toISOString());
    campus.hub?.bump('goldturm.ars');
    return batch();
  });
  app.post('/api/goldturm/ars/abjuration',async req=>{
    const actor=requireActor(req,'admin');
    db.prepare('INSERT OR IGNORE INTO gold_ars_abjuration VALUES(1,?,?)').run(actor.user.id,new Date().toISOString());
    campus.hub?.bump('goldturm.ars');
    return order();
  });
  function buildGoldPayload(canOrder) {
    const time = Date.now();
    if (!cached || time-sampled > 20000) {
      const region = Region.open(campus.config.worldSources.live,0,0);
      const local = region?.chunk(3,5);
      const built = fixtures.map(([x,y,z,name])=>local?.block_entities?.some(
        b=>b.x===x && b.y===y && b.z===z && b.id==='ars_nouveau:'+name) || false);
      const root=campus.config.worldSources.live;
      if(!tickets || time-ticketsAt>300000) {
        tickets=goldChunkTickets(worldData(root,'data/chunks.dat')?.data,worldData(root,'level.dat')?.Data);
        ticketsAt=time;
      }
      const installed=(x,id)=>local?.block_entities?.some(b=>b.x===x && b.y===63 && b.z===87 && b.id===id) || false;
      const orders={provider:installed(48,'ae2:pattern_provider'),barrel:installed(49,'minecraft:barrel')};
      cached = {...readGoldJars(region,time), fixtures:built,orders,workbench:readGoldWorkbench(local),apparatus:readGoldApparatus(region),tickets};
      sampled = time;
    }
    const row=campus.db.prepare('SELECT status_json FROM cannons WHERE name=?').get(goldStation);
    const status=JSON.parse(row?.status_json || '{}');
    return {...cached, station:goldStation,
      abjurationOrder:order()?.ordered??null,starOrder:batch()?.ordered??null,canOrder,
      computer:status.computerId, reportedAt:status.at ?? null, test:status.goldturmArs ?? null};
  }
  campus.hub?.registerProducer('goldturm.ars',()=>buildGoldPayload(false),{debounceMs:300});
  app.get('/api/goldturm/ars', async (req, reply) => {
    const actor=requireActor(req,'read');
    const payload = buildGoldPayload(actor.via==='session'&&actor.user.role==='admin');
    return sendCachedJson(req, reply, payload);
  });
  return ()=>({goldAbjuration:Boolean(order()),goldStarBatch:Boolean(batch())});
}
