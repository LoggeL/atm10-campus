import { DESIGN_REVISION } from './erebor-design.js';

const ledger = () => ({ open: 0, inProgress: 0, done: 0 });
const group = () => ({ ...ledger(), total: 0 });
const stages = () => ({ stone: group(), clear: group(), build: group() });
const workload = () => ({ grossBlocks: 0, assignedBlocks: 0, manualBlocks: 0 });
const massif = () => ({ ...group(), workload: workload() });
const geometry = (name) => name.replace(/_V\d+$/, '');
const measure = () => ({ ...group(), blocks: 0, finishedBlocks: 0 });
function add(row, state, amount = 1) {
  row[state] += amount;
  row.total += amount;
}

export function catalogProgress(production, project, sites, active) {
  const version = project.current_version,
    total = stages(),
    stations = {};
  const busy = new Map(sites.map((site) => [site, new Set()]));
  for (const { site, job } of active) {
    if (!job?.massif && job?.desired?.version === version && job.desired.blueprint)
      busy.get(site)?.add(geometry(job.desired.blueprint));
  }
  for (const site of sites) {
    const own = (stations[site] = stages()),
      seen = new Set();
    const finished = new Set([...production.finished(version, site).keys()].map(geometry));
    for (const file of production.catalog(project, site)) {
      const name = geometry(file.name);
      if (seen.has(name)) continue;
      seen.add(name);
      const stage = file.stage || 'unknown';
      const state = finished.has(name) ? 'done' : busy.get(site).has(name) ? 'inProgress' : 'open';
      add((own[stage] ??= group()), state);
      add((total[stage] ??= group()), state);
    }
  }
  return { stations, total };
}

export function massifProgress(db, version, sites) {
  const stations = Object.fromEntries(sites.map((id) => [id, massif()]));
  const total = massif(),
    unassigned = massif(),
    filling = { solid: measure(), cavity: measure(), urn: measure(), manual: measure() };
  const rows = db
    .prepare(
      `WITH packed AS MATERIALIZED (SELECT json_extract(pt.value,'$.tile') AS tile,j.site FROM erebor_urn_jobs j,json_each(j.points) pt WHERE j.v=:v)
    SELECT coalesce(packed.site,t.site,t.home) AS owner,
    CASE WHEN special AND tile GLOB '*_URN_*_BE' THEN 'urn' WHEN special THEN 'manual' WHEN tile GLOB '*_LUFT' THEN 'cavity' ELSE 'solid' END AS kind,
    CASE WHEN done THEN 'done' WHEN coalesce(packed.site,t.site) IS NOT NULL THEN 'inProgress' ELSE 'open' END AS state,
    count(*) AS parts, sum(blocks) AS blocks FROM erebor_massif_tiles t LEFT JOIN packed USING(tile) WHERE t.v=:v GROUP BY 1,2,3`,
    )
    .all({v:version});
  for (const { owner, kind, state, parts, blocks } of rows) {
    const task = filling[kind];
    add(task, state, parts);
    task.blocks += blocks;
    if (state === 'done') task.finishedBlocks += blocks;
    for (const row of [total, stations[owner] ?? unassigned]) {
      add(row, state, parts);
      if (state === 'done') continue;
      if (kind === 'manual') row.workload.manualBlocks += blocks;
      else {
        row.workload.grossBlocks += blocks;
        if (state === 'inProgress') row.workload.assignedBlocks += blocks;
      }
    }
  }
  return { stations, total, unassigned, filling };
}

function compact(row) {
  return { open: row.open, inProgress: row.inProgress, done: row.done };
}
// One unit per published plan, or per registered urn target even when several
// targets share a printer file. The catalog and the massif cover the same stone.
export function overallProgress(db,version,production,filling,stone,surface,jobs){
 const total=group(),architecture={clear:group(),build:group()};
 const finished=new Set(db.prepare('SELECT name FROM erebor_finished_plans WHERE version=?').all(version).map(r=>r.name));
 const active=new Set([...jobs.values()].filter(Boolean).map(j=>j.desired.blueprint));
 const seen=new Set();
 for(const files of production.architecture(version).values())for(const file of files){
  if(seen.has(file.name)||!architecture[file.stage])continue;
  seen.add(file.name);
  add(architecture[file.stage],finished.has(file.name)?'done':active.has(file.name)?'inProgress':'open');
 }
 for(const row of [...(filling?Object.values(filling):[stone]),...Object.values(architecture),surface]){
  if(!row)continue;
  for(const key of Object.keys(total))total[key]+=row[key];
 }
 return {...total,architecture};
}
function catalogTotals(byStage) {
  const sum = ledger();
  for (const stage of Object.values(byStage)) for (const state of Object.keys(sum)) sum[state] += stage[state];
  return sum;
}

// Queue clients keep their existing compact ledgers. Both representations come from the same count.
export function projectProgress(db, production, project, sites, active) {
  const version = project.current_version;
  const published = !!db.prepare('SELECT 1 FROM erebor_massif_runs WHERE v=?').get(version);
  const catalog = catalogProgress(production, project, sites, active),
    rock = massifProgress(db, version, sites);
  const stations = {},
    compactStations = {};
  for (const site of sites) {
    stations[site] = { stages: catalog.stations[site], massif: published ? rock.stations[site] : null };
    compactStations[site] = {
      catalog: catalogTotals(catalog.stations[site]),
      massif: compact(rock.stations[site]),
    };
  }
  return {
    counts: {
      version,
      revision: DESIGN_REVISION,
      stations: compactStations,
      total: { catalog: catalogTotals(catalog.total), massif: compact(rock.total) },
      unassigned: { catalog: ledger(), massif: compact(rock.unassigned) },
    },
    counter: {
      version,
      capturedAt: new Date().toISOString(),
      basis: 'published/cataloged',
      targetTotal: null,
      stages: catalog.total,
      stations,
      massif: published ? rock.total : null,
      unassignedMassif: published ? rock.unassigned : null,
    },
    filling: published ? rock.filling : null,
  };
}

const indexedDbs = new WeakSet();
function ensureFinishedIndex(db) {
  if (indexedDbs.has(db)) return;
  db.exec('CREATE INDEX IF NOT EXISTS idx_erebor_finished_v_at ON erebor_finished_plans(version, finished_at)');
  indexedDbs.add(db);
}

// Completed plan volume and unfinished plan volume use the same unit. The rolling
// wall-clock window includes pauses and plan changes and survives a server restart.
export function massifForecast(db, version, filling, enabled, now = Date.now()) {
  if (!filling) return { state: 'unknown' };
  const automatic=[filling.solid,filling.cavity,...(filling.urn?[filling.urn]:[])];
  if (!automatic.some(row=>row.total)) return { state: 'unknown' };
  const remainingBlocks=automatic.reduce((sum,row)=>sum+row.blocks-row.finishedBlocks,0);
  if (automatic.every(row=>row.done===row.total))
    return { state: 'complete', remainingBlocks: 0 };
  if (!(remainingBlocks > 0)) return { state: 'unknown' };
  if (!enabled) return { state: 'paused', remainingBlocks };

  ensureFinishedIndex(db);
  const published = db.prepare('SELECT created FROM erebor_massif_runs WHERE v=?').get(version);
  const started = Date.parse(published?.created);
  const since = Math.max(now - 2 * 3600000, Number.isFinite(started) ? started : 0);
  const windowSeconds = (now - since) / 1000;
  // Filter finished plans by indexed 2h time window FIRST, then lookup tiles by PK (v, tile).
  const urnsOnly = filling.solid.done === filling.solid.total && filling.cavity.done === filling.cavity.total;
  const recent = db.prepare(
    'SELECT site, name, finished_at FROM erebor_finished_plans WHERE version=? AND finished_at BETWEEN ? AND ?',
  ).all(version, new Date(since).toISOString(), new Date(now).toISOString());
  const tileLookup = db.prepare('SELECT blocks, special, site FROM erebor_massif_tiles WHERE v=? AND tile=? AND done=1');
  let parts = 0, blocks = 0, latest = null;
  for (const r of recent) {
    const prefix = 'EREBOR_STEIN_' + r.site + '_MASSIV_';
    const suffix = '_V' + version;
    if (!r.name.startsWith(prefix) || !r.name.endsWith(suffix)) continue;
    const tile = r.name.slice(prefix.length, -suffix.length);
    const isUrn = tile.includes('_URN_') && tile.endsWith('_BE');
    if (urnsOnly && !isUrn) continue;
    const t = tileLookup.get(version, tile);
    if (!t || t.site !== r.site || (t.special && !isUrn)) continue;
    parts++;
    blocks += t.blocks;
    if (!latest || r.finished_at > latest) latest = r.finished_at;
  }
  const receipts = { parts, blocks, latest };
  const sample = { remainingBlocks, windowSeconds, completedParts: receipts.parts };
  if (windowSeconds < 900 || receipts.parts < 2 || !receipts.blocks) return { state: 'sampling', ...sample };
  if (now - Date.parse(receipts.latest) > 30 * 60000) return { state: 'inactive', ...sample };

  const blocksPerHour = (receipts.blocks * 3600) / windowSeconds;
  const seconds = Math.ceil((remainingBlocks * windowSeconds) / receipts.blocks);
  return { state: 'estimated', ...sample, blocksPerHour, seconds, finishAt: now + seconds * 1000 };
}
