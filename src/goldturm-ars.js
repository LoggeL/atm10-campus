import { Region } from './region.js';
import { requireActor } from './auth.js';

export const goldStation = 'Blutfarm-Suedwest';
export const goldComputer = 95;
export const goldVersion = '1.4.20';
export const essenceNames = ['air', 'earth', 'fire', 'water'];
const positions = [
  [72,168,29], [73,168,29], [74,168,29],
  [69,168,31], [69,168,32], [69,168,33],
  [77,168,31], [77,168,32], [77,168,33],
];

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
    essences:Object.fromEntries(essenceNames.map(k => [k,
      {pattern:value.essences?.[k]?.pattern === true, stock:num(value.essences?.[k]?.stock),
       raw:num(value.essences?.[k]?.raw), rawPattern:value.essences?.[k]?.rawPattern === true}]))};
}

export function registerGoldArs(app, campus) {
  let cached, sampled = 0;
  app.get('/api/goldturm/ars', async (req, reply) => {
    requireActor(req,'read');
    const time = Date.now();
    if (!cached || time-sampled > 20000) {
      cached = readGoldJars(Region.open(campus.config.worldSources.live,0,0),time);
      sampled = time;
    }
    const row=campus.db.prepare('SELECT status_json FROM cannons WHERE name=?').get(goldStation);
    const status=JSON.parse(row?.status_json || '{}');
    return reply.header('Cache-Control','private, no-store').send({...cached, station:goldStation,
      computer:status.computerId, reportedAt:status.at ?? null, test:status.goldturmArs ?? null});
  });
}
