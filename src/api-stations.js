import {groupOf} from './erebor-groups.js';
import {supportsAlignment,hasFeederPatch} from './feeder-version.js';
// ME stock and Schematicannon feeders: CC:Tweaked computers with an Advanced Peripherals ME Bridge
// report AE2 stock and fetch per cannon what still has to go into the chest next to it.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { requireActor, HttpError } from './auth.js';
import { now, logActivity, tx } from './db.js';
import { CANNON_ME_RESERVE, normalizeStockItems, saveStock, latestStock } from './me-stock.js';
import { DIAMOND_ITEMS } from './diamond-telemetry.js';
import { atmStarStockRequest, saveAtmStarStock } from './atm-star.js';
import { cannonRange, cannonTarget, reachableCannons } from './cannon-range.js';
import { createCannonBlueprints } from './cannon-blueprints.js';
import { isEreborStation } from './erebor-feeder.js';
import { DESIGN_REVISION } from './erebor-design.js';
import { landscapeFiles } from './erebor-landscape-work.js';
import { registerEreborMeOrder, stationSource } from './erebor-me-order.js';
import { registerGoldArs, goldStation, goldComputer, goldVersion, goldReport, goldBuildRelease } from './goldturm-ars.js';
import { cannonReset, foreignInput } from './alignment.js';
import { sendCachedJson } from './http-cache.js';

const ccDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'cc');
const NAME = /^[A-Za-z0-9_-]{1,40}$/;
const ONLINE_MS = 3 * 60e3;
export const INTERVALS = { plan: 60, status: 30, stock: 300 };

export const DEFAULT_OPTIONS = { paused: false, bufferStacks: 2, gunpowder: 16, autoCraft: false, craftBatch: 256, returnLeftovers: true, skipBlocked: true, meReserve: CANNON_ME_RESERVE };
const LIMITS = { bufferStacks: [1, 64], gunpowder: [0, 64], craftBatch: [1, 4096] };

export function normalizeOptions(input, base = DEFAULT_OPTIONS) {
  const o = { ...DEFAULT_OPTIONS, ...base };
  if (!input || typeof input !== 'object') return o;
  for (const k of ['paused', 'autoCraft', 'returnLeftovers', 'skipBlocked']) if (input[k] !== undefined) o[k] = !!input[k];
  if (typeof input.stoneAutoCraft === 'boolean') o.stoneAutoCraft = input.stoneAutoCraft;
  for (const [k, [lo, hi]] of Object.entries(LIMITS)) {
    if (input[k] === undefined) continue;
    const n = Math.floor(Number(input[k]));
    if (!Number.isFinite(n) || n < lo || n > hi) throw new HttpError(400, `${k}: ${lo}–${hi} erwartet.`);
    o[k] = n;
  }
  return o;
}

// The Schematicannon skips fluids and places cauldrons empty, so buckets never leave the chest.
const cannonItems = items => items.filter(i => !/_bucket$/.test(i.item));

// Job numbers never repeat for a name, also after delete + recreate: the computer resets on any change.
const nextAssignment = prev => Math.max((prev || 0) + 1, Math.floor(Date.now() / 1000));

const currentVersion = /local VERSION = "([^"]+)"/.exec(stationSource())?.[1] ?? '0';
const clip = (v, n) => (v == null ? null : String(v).slice(0, n));
const int = v => Math.max(0, Math.floor(Number(v) || 0));
const asList = v => (Array.isArray(v) ? v : v && typeof v === 'object' ? Object.values(v) : []);
const reserveStatus=b=>({stage:clip(b.stage,32),stock:int(b.stock),quantity:int(b.quantity),
  lastStart:int(b.lastStart),lastQuantity:int(b.lastQuantity),message:clip(b.message,300)});

// What a computer reports about its cannon; only known fields are kept.
export function normalizeStatus(b = {}) {
  const delivered = Object.create(null);
  for (const [k, v] of Object.entries(b.delivered && typeof b.delivered === 'object' ? b.delivered : {}).slice(0, 300)) delivered[clip(k, 120)] = int(v);
  return {
    at: now(), state: clip(b.state, 20) || 'unknown', message: clip(b.message, 300), assignment: int(b.assignment), script: clip(b.script, 20),
    computerId: Number.isSafeInteger(b.computerId) && b.computerId >= 0 && b.computerId <= 2147483647 ? b.computerId : null,
    chestSide: typeof b.chestSide === 'string' && b.chestSide.trim() ? b.chestSide.trim().slice(0,60) : null,
    chest: b.chest && typeof b.chest === 'object' ? { slots: int(b.chest.slots), used: int(b.chest.used), name: clip(b.chest.name, 60) } : null,
    delivered,
    ...(b.computerId === goldComputer && b.goldturmArs ? {goldturmArs:goldReport(b.goldturmArs)} : {}),
    ...(Number.isSafeInteger(b.meReserve) && b.meReserve > 0 ? {meReserve:b.meReserve} : {}),
    ...(b.powderReserve && typeof b.powderReserve==='object' ? {powderReserve:reserveStatus(b.powderReserve)} : {}),
    ...(b.brickReserve && typeof b.brickReserve==='object' ? {brickReserve:reserveStatus(b.brickReserve)} : {}),
    ...(b.grassReserve && typeof b.grassReserve==='object' ? {grassReserve:reserveStatus(b.grassReserve)} : {}),
    ...(b.mossReserve && typeof b.mossReserve==='object' ? {mossReserve:reserveStatus(b.mossReserve)} : {}),
    ...(b.podzolReserve && typeof b.podzolReserve==='object' ? {podzolReserve:reserveStatus(b.podzolReserve)} : {}),
    ...(b.spruceReserve && typeof b.spruceReserve==='object' ? {spruceReserve:reserveStatus(b.spruceReserve)} : {}),
    shortages: asList(b.shortages).slice(0, 100).filter(s => s && typeof s === 'object').map(s => ({
      item: clip(s.item, 120), missing: int(s.missing), inME: int(s.inME), craftable: !!s.craftable, crafting: !!s.crafting, error: clip(s.error, 200),
      ...(s.reserve > 0 ? {reserve:int(s.reserve)} : {}),
    })),
  };
}

// Archiving a blueprint ends the jobs of the cannons building it (new job number → computer returns leftovers).
export function endCannonJobs(db, bpId, actor) {
  const rows = db.prepare('SELECT name, assignment FROM cannons WHERE blueprint_id = ?').all(bpId);
  for (const r of rows) {
    db.prepare('UPDATE cannons SET blueprint_id = NULL, version = NULL, start_json = NULL, assignment = ?, updated_at = ? WHERE name = ?').run(nextAssignment(r.assignment), now(), r.name);
    logActivity(db, actor, 'cannon.assign', r.name, { blueprint: null, reason: 'archived', was: bpId });
  }
  return rows.length;
}

const SEEN_THROTTLE_MS = 30_000;
const STOCK_LEADER = 'erebor-K02';
const STOCK_STALE_MS = 180_000;

function statusSignature(status) {
  if (!status || typeof status !== 'object') return null;
  const { at: _at, ...rest } = status;
  return JSON.stringify(rest);
}

export function registerStationRoutes(app, campus, mat, alignment, schematics) {
  const db = campus.db;
  const meOrder = registerEreborMeOrder(app,campus);
  const abjurationRequested=registerGoldArs(app,campus);
  const blueprintChoices = createCannonBlueprints(campus, alignment, schematics, app);
  const getRow = name => db.prepare('SELECT * FROM cannons WHERE name = ?').get(name);
  const checkName = name => {
    if (!NAME.test(name || '')) throw new HttpError(400, 'Kanonen-Name: 1–40 Zeichen, nur Buchstaben, Zahlen, _ und -.');
    return name;
  };
  // Computers register themselves on first contact; the assignment happens in the web app.
  const ensureRow = name => {
    let r = getRow(checkName(name));
    if (!r) {
      db.prepare('INSERT INTO cannons (name, assignment, created_at, updated_at) VALUES (?, ?, ?, ?)').run(name, nextAssignment(0), now(), now());
      const group=groupOf(name);
      if(group){
        const parent=getRow('erebor-'+group.name.split('-')[0]);
        const opts=normalizeOptions(JSON.parse(parent?.options_json||'{}'));
        db.prepare('UPDATE cannons SET options_json=? WHERE name=?').run(JSON.stringify({...opts,autoCraft:false,stoneAutoCraft:false}),name);
      }
      r = getRow(name);
    }
    return r;
  };
  const lastSeenMem = new Map();
  const lastSeenDb = new Map();
  const seenStmt = db.prepare('UPDATE cannons SET last_seen_at = ? WHERE name = ?');
  const seen = (name, force = false) => {
    const t = Date.now();
    lastSeenMem.set(name, t);
    const prev = lastSeenDb.get(name) ?? 0;
    if (force || t - prev >= SEEN_THROTTLE_MS) {
      seenStmt.run(new Date(t).toISOString(), name);
      lastSeenDb.set(name, t);
    }
  };
  const effectiveLastSeen = row => {
    const mem = lastSeenMem.get(row.name) ?? 0;
    const dbMs = row.last_seen_at ? Date.parse(row.last_seen_at) : 0;
    const best = Math.max(mem, Number.isFinite(dbMs) ? dbMs : 0);
    return best ? new Date(best).toISOString() : row.last_seen_at;
  };
  app.addHook('onClose', async () => {
    for (const [name, t] of lastSeenMem) {
      if ((lastSeenDb.get(name) ?? 0) < t) {
        try { seenStmt.run(new Date(t).toISOString(), name); } catch { /* closing */ }
      }
    }
  });
  // Single elected Erebor stock reporter (auto-failover if stale > 180s) avoids 87x duplicate AE2 scans
  // while keeping diamond telemetry single-source and below its 120s freshness threshold.
  const latestStockMetaStmt = db.prepare('SELECT at, source FROM me_stock ORDER BY id DESC LIMIT 1');
  function ereborStockInterval(name) {
    const s = latestStockMetaStmt.get();
    const age = s?.at ? Date.now() - Date.parse(s.at) : Infinity;
    const fresh = Number.isFinite(age) && age >= 0 && age < STOCK_STALE_MS;
    if (!fresh) return 90;
    const leader = s.source === STOCK_LEADER || !isEreborStation(s.source) ? STOCK_LEADER : s.source;
    return name === leader ? 90 : 3600;
  }
  const rangeFor = row => {
    const target = cannonTarget(campus, row, schematics.settingsFor(row.name));
    const range = cannonRange(alignment.binding(row.name), target?.origin);
    return { ...range, blueprint: target?.id ?? null, version: target?.version ?? null,
      candidates: target ? reachableCannons(db.prepare('SELECT * FROM cannons ORDER BY name').all(), row.name, target.origin, alignment.binding, alignment.busy) : [] };
  };

  // Progress baseline: what was missing when the job started (with the skipBlocked option in force).
  const startFor = (bpId, version, options, snap) => {
    const r = mat.remainingOf(campus.getBlueprint(bpId), campus.version(bpId, version), snap, { skipBlocked: options.skipBlocked });
    return JSON.stringify({ at: now(), snapshot: snap.id, skipBlocked: options.skipBlocked, needed: cannonItems(r.items).reduce((s, e) => s + e.needed, 0) });
  };

  const planFor = (row, snap) => {
    const schematic = schematics.sync(row, snap, alignment.binding(row.name));
    const range = rangeFor(row);
    const options = normalizeOptions(JSON.parse(row.options_json || '{}'));
    const base = {
      cannon: row.name, assignment: row.assignment, options, schematic, range, script: currentVersion, intervals: INTERVALS,
      snapshot: snap ? { id: snap.id, capturedAt: snap.capturedAt, worldTime: snap.worldTime } : null,
    };
    const idle = (state, message) => ({ ...base, state, message, blueprint: null, items: [], totals: { needed: 0, kinds: 0, start: 0 }, done: false });
    if (!row.blueprint_id) return idle('unassigned', 'Kein Bauplan zugewiesen. In der Web-App unter „Kanonen“ einen wählen.');
    let bp;
    try { bp = campus.getBlueprint(row.blueprint_id); } catch { return idle('missing', 'Zugewiesener Bauplan existiert nicht mehr.'); }
    if (bp.archived) return idle('missing', 'Zugewiesener Bauplan ist archiviert.');
    if (!snap) return idle('nosnapshot', 'Noch kein Live-Snapshot.');
    const v = campus.version(bp.id, schematic.settings.enabled && schematic.job?.state === 'ready' ? schematic.job.version : row.version);
    const r = mat.remainingOf(bp, v, snap, { skipBlocked: options.skipBlocked });
    const items = cannonItems(r.items);
    const needed = items.reduce((a, e) => a + e.needed, 0);
    let start = JSON.parse(row.start_json || 'null');
    if (!start) {   // assigned before the first live snapshot
      const json = startFor(bp.id, v.version, options, snap);
      db.prepare('UPDATE cannons SET start_json = ? WHERE name = ? AND assignment = ? AND start_json IS NULL').run(json, row.name, row.assignment);
      start = JSON.parse(json);
    }
    return {
      ...base, state: ['outofrange','dimension'].includes(range.state) ? 'outofrange' : options.paused ? 'paused' : schematic.settings.enabled && schematic.job?.state !== 'ready' && needed ? 'preparing' : needed ? 'feeding' : 'done', message: ['outofrange','dimension'].includes(range.state) ? range.message : null,
      blueprint: { id: bp.id, name: bp.name, version: v.version, currentVersion: bp.currentVersion, origin: v.origin, size: v.size },
      items,
      totals: { needed, kinds: items.length, start: Math.max(start.needed, needed) },
      skipped: { blocked: r.stats.skippedBlocked, changed: r.stats.skippedChanged, unknown: r.stats.unknown },
      done: needed === 0 && !['outofrange','dimension'].includes(range.state),
      restNbt: `/api/blueprints/${encodeURIComponent(bp.id)}/remaining.nbt?version=${v.version}&skipBlocked=${options.skipBlocked ? 1 : 0}`,
    };
  };

  const cannonView = async (row, snap, { cached = false, fresh = false } = {}) => {
    const lastSeenAt = effectiveLastSeen(row);
    const online = !!lastSeenAt && Date.now() - Date.parse(lastSeenAt) < ONLINE_MS;
    if(isEreborStation(row.name)){
      const live=campus.ereborFeeder.view(row.name),status=JSON.parse(row.status_json||'null');
      const message=live?.message||(live?null:'Wartet auf die nächste Live-Prüfung der Erebor-Station.');
      const network = campus.ereborLiveCached?.() && campus.ereborNetworkViewSync
        ? campus.ereborNetworkViewSync(row.name)
        : (await campus.ereborNetworkView?.(row.name) || null);
      return {name:row.name,network,assignment:live?.assignment??row.assignment,online,createdAt:row.created_at,updatedAt:row.updated_at,lastSeenAt,
        options:normalizeOptions(JSON.parse(row.options_json||'{}')),state:online?(live?.state||'alignment'):'offline',message,blueprint:live?.blueprint||null,
        totals:live?.totals||null,done:false,items:live?.items||[],status:status&&{...status,stale:status.assignment!==live?.assignment},
        alignment:{...(live?.alignment||{enabled:true,state:'blocked'}),binding:campus.ereborStationBinding(row.name),message},
        range:null,restNbt:null,schematic:{settings:{enabled:false},job:null},blueprintChoices:{items:[],message:'Den Bauplan im Projekt Erebor auswählen.'}};
    }
    const planOf = () => { try { return planFor(row, snap); } catch (e) { return { state: 'error', message: e.message }; } };
    let plan = planOf();
    const status = JSON.parse(row.status_json || 'null');
    const alignmentView = await alignment.view(row.name, { cached, fresh, rateLimit: fresh });
    // The live read may have just found the schematic consumed.
    if (alignmentView.consumed) plan = planOf();
    const blocked = alignmentView.enabled && alignmentView.state !== 'aligned';
    if(alignmentView.completed&&!blocked)plan={...plan,state:'done',message:alignmentView.message,done:true,items:[],totals:{...plan.totals,needed:0,kinds:0}};
    // Nothing left to deliver according to the world snapshot: the material
    // gate is irrelevant, so a consumed or empty schematic is not a lock.
    else if(plan.done)plan={...plan,state:'done',message:'Laut Weltabgleich ist für diesen Auftrag nichts mehr zu bauen.'};
    // A rest plan still waiting for a stopped/empty cannon is no alignment fault.
    else if(blocked&&plan.state==='preparing')plan={...plan,message:plan.schematic?.job?.message??alignmentView.message};
    const state = plan.state === 'outofrange' ? 'outofrange' : plan.done || plan.state === 'preparing' ? plan.state : blocked ? 'alignment' : plan.state;
    return {
      name: row.name, assignment: row.assignment, alignment: alignmentView, createdAt: row.created_at, updatedAt: row.updated_at, lastSeenAt,
      nativeProgress:alignmentView.nativeProgress??null,
      online,
      options: normalizeOptions(JSON.parse(row.options_json || '{}')),
      blueprint: plan.blueprint ?? null, state, message: state === 'alignment' ? alignmentView.message : plan.message ?? null, totals: plan.totals ?? null, done: !!plan.done,
      restNbt: plan.restNbt ?? null, items: plan.items ?? [],
      schematic: plan.schematic ?? schematics.view(row.name),
      range: plan.range ?? rangeFor(row),
      blueprintChoices: await blueprintChoices(row, snap),
      status: status && status.assignment === row.assignment ? status : status && { ...status, stale: true },
    };
  };
  const liveSnap = () => campus.latestSnapshot('live');
  // Resolves to the final synchronous check, so a caller can run it and commit in
  // one tick: nothing can claim the plan or change the job between the two.
  const selectionGuard = async (row, blueprint, version, { locked = false } = {}) => {
    const name = row.name, snap = liveSnap(), originalBinding = JSON.stringify(alignment.binding(name)), originalSettings = JSON.stringify(schematics.settingsFor(name));
    const catalog = await blueprintChoices(row, snap);
    return () => {
      const current = getRow(name), bp = campus.getBlueprint(blueprint);
      if ((!locked && alignment.busy(name)) || !current || current.assignment !== row.assignment || current.options_json !== row.options_json || JSON.stringify(alignment.binding(name)) !== originalBinding || JSON.stringify(schematics.settingsFor(name)) !== originalSettings || !alignment.locationReady(name) || liveSnap()?.id !== snap?.id || bp.archived || bp.currentVersion !== version)
        throw new HttpError(409, 'Auftrag, Position oder Baustand wurde geändert. Auswahl verwerfen und neu wählen.');
      if (!catalog.items.some(item => item.id === blueprint && item.version === version))
        throw new HttpError(409, 'Dieser Bauplan ist inzwischen fertig, vergeben, geändert oder nicht baubar. Auswahl verwerfen und neu wählen.');
      if (alignment.progress.forVersion(blueprint, version)?.state === 'completed')
        throw new HttpError(409, 'Dieser Kanonen-Auftrag ist inzwischen abgeschlossen. Einen anderen Bauplan wählen.');
      if (db.prepare('SELECT 1 FROM cannons WHERE name<>? COLLATE NOCASE AND blueprint_id=?').get(name, blueprint))
        throw new HttpError(409, 'Dieser Bauplan wurde gerade einer anderen Kanone zugewiesen. Auswahl verwerfen und neu wählen.');
      return snap;
    };
  };

  // ---------- cannons ----------
  app.get('/api/cannons', async (req, reply) => {
    requireActor(req, 'read');
    const fresh = req.query.fresh === '1';
    const cached = req.query.cached === '1' || (!fresh && alignment.defaultCachedViews);
    const snap = liveSnap();
    const rows = await Promise.all(db.prepare('SELECT * FROM cannons ORDER BY name').all().map(r => cannonView(r, snap, { cached, fresh })));
    return sendCachedJson(req, reply, rows);
  });

  app.get('/api/cannons/:name', async (req, reply) => {
    requireActor(req, 'read');
    const r = getRow(req.params.name);
    if (!r) throw new HttpError(404, 'Kanone nicht gefunden: ' + req.params.name);
    const fresh = req.query.fresh === '1';
    const cached = req.query.cached === '1' || (!fresh && alignment.defaultCachedViews);
    return sendCachedJson(req, reply, await cannonView(r, liveSnap(), { cached, fresh }));
  });

  app.post('/api/cannons/:name/transfer', async req => {
    const actor = alignment.admin(req), b = req.body || {};
    const source = getRow(checkName(req.params.name)), target = getRow(checkName(b.target));
    if (!source || !target) throw new HttpError(404, 'Kanone nicht gefunden.');
    if (source.name === target.name) throw new HttpError(400, 'Eine andere Kanone wählen.');
    if (![b.sourceAssignment, b.targetAssignment, b.baseVersion].every(Number.isSafeInteger)) throw new HttpError(400, 'Auftragsnummern und Bauplanversion fehlen. Bitte neu laden.');
    const fingerprint = r => JSON.stringify([r.blueprint_id, r.version, r.assignment, r.options_json, alignment.binding(r.name)]);
    const sourceBefore = fingerprint(source), targetBefore = fingerprint(target);
    const selection = () => {
      const s = getRow(source.name), t = getRow(target.name);
      if (fingerprint(s) !== sourceBefore || fingerprint(t) !== targetBefore || s.assignment !== b.sourceAssignment || t.assignment !== b.targetAssignment) throw new HttpError(409, 'Auftrag oder Blockbindung wurde geändert. Bitte neu laden.');
      const bp = cannonTarget(campus, s, schematics.settingsFor(s.name));
      if (!bp || bp.version !== b.baseVersion) throw new HttpError(409, 'Bauplanversion wurde geändert. Bitte neu laden.');
      if (t.blueprint_id) throw new HttpError(409, 'Die Zielkanone hat bereits einen Auftrag.');
      const status = JSON.parse(t.status_json || 'null');
      if (!Number.isFinite(Date.parse(t.last_seen_at)) || Date.now() - Date.parse(t.last_seen_at) >= ONLINE_MS || !supportsAlignment(status?.script) || !Number.isFinite(Date.parse(status?.at)) || Date.now() - Date.parse(status.at) >= ONLINE_MS) throw new HttpError(409, 'Ziel-Computer ist offline oder sein Status ist veraltet.');
      if (!alignment.binding(s.name) || cannonRange(alignment.binding(t.name), bp.origin).state !== 'inrange') throw new HttpError(409, 'Bestätigte Kanonen in der Oberwelt und ein Ziel in Reichweite sind erforderlich.');
      return { s, t, bp };
    };
    const idle = (observed, name) => {
      if (!cannonReset(observed)) throw new HttpError(409, `${name} vollständig stoppen und den Bau zurücksetzen. Eine pausierte oder noch aktive Kanone kann keinen Auftrag übergeben oder übernehmen.`);
    };
    await alignment.withStationsLocked([source.name, target.name], async () => {
      selection();
      const snap = liveSnap();
      if (!snap) throw new HttpError(503, 'Noch kein Live-Snapshot.');
      const [from, to] = await Promise.all([alignment.inspect(source.name), alignment.inspect(target.name)]);
      idle(from, source.name); idle(to, target.name);
      if (foreignInput(to, alignment.binding(target.name))) throw new HttpError(409, 'Das manuelle Schematic zuerst aus der Zielkanone nehmen.');
      const { s, t, bp } = selection();
      tx(db, () => {
        const settings = schematics.settingsFor(s.name);
        schematics.configure(t.name, { ...settings, enabled: true, autoUpdate: settings.enabled && settings.autoUpdate });
        db.prepare('UPDATE cannons SET blueprint_id=NULL,version=NULL,assignment=?,start_json=NULL,updated_at=? WHERE name=?').run(nextAssignment(s.assignment), now(), s.name);
        db.prepare('UPDATE cannons SET blueprint_id=?,version=?,assignment=?,options_json=?,start_json=NULL,updated_at=? WHERE name=?').run(bp.id, bp.version, nextAssignment(t.assignment), s.options_json, now(), t.name);
        schematics.clear(s.name);
        alignment.revoke(s.name); alignment.revoke(t.name);
        schematics.sync(getRow(t.name), snap, alignment.binding(t.name));
        logActivity(db, actor, 'cannon.transfer', s.name, { target: t.name, blueprint: bp.id, version: bp.version, origin: bp.origin });
      });
    });
    try { await alignment.prepare(target.name, actor); } catch { /* Assignment is queued; a stopped target is retried by the scheduler. */ }
    return { source: await cannonView(getRow(source.name), liveSnap()), target: await cannonView(getRow(target.name), liveSnap()) };
  });

  // One deliberate selection: pin the plan, prepare it and start this cannon. No intent
  // is stored, so a refused step ends here and only the user can try again.
  app.post('/api/cannons/:name/build', async req => {
    const actor = alignment.admin(req), input = req.body || {};
    const station = getRow(checkName(req.params.name));
    if (!station) throw new HttpError(404, 'Kanone nicht gefunden: ' + req.params.name);
    const { blueprint, version, assignment } = input, name = station.name;
    if (typeof blueprint !== 'string' || !blueprint || !Number.isSafeInteger(version) || version < 1 || !Number.isSafeInteger(assignment) || Object.keys(input).some(k => !['blueprint', 'version', 'assignment'].includes(k)))
      throw new HttpError(400, 'Bauplan, Version und aktuelle Auftragsnummer erforderlich.');
    let stage = 'check';
    try {
      const started = await alignment.withStationsLocked([name], async () => {
        const row = getRow(name);
        if (row.assignment !== assignment) throw new HttpError(409, 'Der Auftrag wurde geändert. Auswahl neu laden.');
        if (!alignment.locationReady(name)) throw new HttpError(409, 'Die Kanonen-Position muss zuerst eindeutig erkannt sein.');
        if (!schematics.settingsFor(name).enabled) throw new HttpError(409, 'Automatische Vorbereitung ist für diese Kanone ausgeschaltet. Zuerst in den Einstellungen aktivieren.');
        if (!liveSnap()) throw new HttpError(503, 'Noch kein Live-Snapshot.');
        alignment.assertStartable(row);
        const verify = await selectionGuard(row, blueprint, version, { locked: true });
        const unchanged = row.blueprint_id === blueprint && row.version === version, before = schematics.view(name).job;
        const prepared = unchanged && before?.state === 'ready' && before.blueprint === blueprint && before.version === version;
        if (!prepared) {
          // Last read before the commit: a busy cannon keeps its job and its supply.
          const observed = await alignment.inspect(name);
          if (!cannonReset(observed)) throw new HttpError(409, 'Die Kanone baut noch oder ist nicht zurückgesetzt. Bau im Spiel beenden und zurücksetzen. Der aktuelle Auftrag bleibt unverändert.');
          if (foreignInput(observed, alignment.binding(name))) throw new HttpError(409, 'In der Kanone liegt ein manuell eingesetztes Schematic. Zuerst aus dem Eingang nehmen. Der aktuelle Auftrag bleibt unverändert.');
        }
        const snap = verify();
        if (!prepared) {
          if (!unchanged) {
            const start = startFor(blueprint, version, normalizeOptions(JSON.parse(row.options_json || '{}')), snap);
            tx(db, () => {
              db.prepare('UPDATE cannons SET blueprint_id = ?, version = ?, assignment = ?, start_json = ?, updated_at = ? WHERE name = ?').run(blueprint, version, nextAssignment(row.assignment), start, now(), name);
              alignment.revoke(name);
            });
            logActivity(db, actor, 'cannon.assign', name, { blueprint, version });
          }
          stage = 'prepare';
          // A consumed job waits for a newer world, so re-selecting never replans placed blocks.
          await alignment.prepareLocked(name, actor, { force: !unchanged && before?.state !== 'consumed' });
          const job = schematics.view(name).job;
          if (job?.state !== 'ready' || job.blueprint !== blueprint || job.version !== version) throw new HttpError(409, job?.message || 'Der Bauplan konnte nicht vorbereitet werden.');
        }
        stage = 'start';
        const current = getRow(name);
        return alignment.startLocked(name, { assignment: current.assignment, version: current.version }, actor);
      });
      return { started: true, alreadyRunning: started.alreadyRunning, blueprint, version, assignment: getRow(name).assignment, state: started.observed.state, message: started.message };
    } catch (error) {
      error.extra = { ...error.extra, stage };
      if (stage !== 'start') logActivity(db, actor, 'cannon.build.blocked', name, { blueprint, version, stage, message: error.message });
      app.updates?.publish('cannons', name);
      throw error;
    }
  });

  // Assign a blueprint (pinned to a version) and/or change options. A new blueprint or version starts a new assignment,
  // which tells the computer to return leftovers and reset its counters.
  app.put('/api/cannons/:name', async req => {
    const a = requireActor(req, 'write');
    const name = checkName(req.params.name), b = req.body || {};
    if (b.options?.stoneAutoCraft !== undefined) {
      alignment.admin(req);
      if (name.toLowerCase() !== 'erebor-k02' || typeof b.options.stoneAutoCraft !== 'boolean') throw new HttpError(400, 'Die zentrale Steinbestellung gehört zu K02.');
    }
    const row = getRow(name) || ensureRow(name);
    if (alignment.enabled(name) || alignment.managed(name)) alignment.admin(req);
    if (b.schematic !== undefined) {
      alignment.admin(req);
      if (b.schematic.enabled && !alignment.enabled(name)) throw new HttpError(400, 'Zuerst unter Ausrichtung den Kanonen-Block bestätigen.');
    }
    if (alignment.busy(name)) throw new HttpError(409, 'Apply läuft. Auftrag bleibt unverändert; danach erneut wählen.');
    if (b.selection !== undefined) {
      const selected = b.selection;
      if (!selected || !Number.isSafeInteger(selected.assignment) || !Number.isSafeInteger(selected.version) || typeof b.blueprint !== 'string' || !b.blueprint || b.version !== selected.version)
        throw new HttpError(400, 'Bauplanversion und aktueller Auftrag für die Auswahl fehlen.');
      if (selected.assignment !== row.assignment) throw new HttpError(409, 'Der Auftrag wurde geändert. Auswahl verwerfen und neu wählen.');
      if (b.options !== undefined || b.schematic !== undefined) throw new HttpError(400, 'Einstellungen vor der Bauplanauswahl separat speichern.');
      (await selectionGuard(row, b.blueprint, selected.version))();
    }
    const options = normalizeOptions(b.options, JSON.parse(row.options_json || '{}'));
    let { blueprint_id: bpId, version, assignment, start_json: start } = row;
    const prevSkip = normalizeOptions(JSON.parse(row.options_json || '{}')).skipBlocked;
    if (b.blueprint !== undefined) {
      const nextId = b.blueprint || null;
      let nextVersion = null;
      if (nextId) {
        const bp = campus.getBlueprint(nextId);
        if (bp.archived) throw new HttpError(400, 'Bauplan ist archiviert.');
        nextVersion = b.version ? campus.version(bp.id, Number(b.version)).version : bp.currentVersion;
      }
      if (nextId !== bpId || nextVersion !== version) {
        bpId = nextId; version = nextVersion; assignment = nextAssignment(assignment); start = null;
        logActivity(db, a, 'cannon.assign', name, { blueprint: bpId, version });
      }
    }
    if (options.skipBlocked !== prevSkip) start = null;
    const snap = liveSnap();
    if (bpId && !start && snap) start = startFor(bpId, version, options, snap);
    tx(db, () => {
      if (b.schematic !== undefined) schematics.configure(row.name, b.schematic);
      db.prepare('UPDATE cannons SET blueprint_id = ?, version = ?, assignment = ?, options_json = ?, start_json = ?, updated_at = ? WHERE name = ?')
        .run(bpId, version, assignment, JSON.stringify(options), start, now(), name);
      schematics.sync(getRow(name), snap, alignment.binding(name));
    });
    if (alignment.enabled(name) && (assignment !== row.assignment || b.schematic !== undefined) && bpId) {
      try { await alignment.apply(name, a); } catch { /* Queued: UI shows exact live refusal; never reset a printer. */ }
    }
    return cannonView(getRow(name), snap);
  });

  app.delete('/api/cannons/:name', async req => {
    const a = requireActor(req, 'write');
    if (alignment.managed(req.params.name)) alignment.admin(req);
    if (alignment.busy(req.params.name)) throw new HttpError(409, 'Kanone wird gerade geprüft oder vorbereitet.');
    if (alignment.enabled(req.params.name)) throw new HttpError(409, 'Gebundene Station kann nicht gelöscht werden; Materialschutz bleibt aktiv.');
    const r = db.prepare('DELETE FROM cannons WHERE name = ?').run(req.params.name);
    if (!r.changes) throw new HttpError(404, 'Kanone nicht gefunden.');
    logActivity(db, a, 'cannon.delete', req.params.name);
    return { ok: true };
  });

  // Polled by the computer.
  app.get('/api/cannons/:name/plan', async req => {
    const actor = requireActor(req, 'station');
    const row = ensureRow(req.params.name);
    seen(row.name);
    // Old computers fetch this endpoint before updating. Keep their current
    // assignment ledger and prevent transfers even when auto-update is disabled.
    if (actor.via === 'token' && !hasFeederPatch(req.headers['x-campus-feeder'], 17)) {
      const reported = JSON.parse(row.status_json || '{}');
      return {cannon:row.name, assignment:reported.assignment ?? row.assignment, script:currentVersion,
        state:'paused', message:'Versorger-Update für die ME-Reserve erforderlich.', blueprint:null,
        options:{...DEFAULT_OPTIONS, paused:true, returnLeftovers:false, gunpowder:0}, items:[],
        totals:{start:0,needed:0,kinds:0}, done:false, intervals:{...INTERVALS, plan:5}};
    }
    if (isEreborStation(row.name)) {
      const options=normalizeOptions(JSON.parse(row.options_json || '{}'));
      const intervals = {
        ...INTERVALS,
        status: row.name === STOCK_LEADER ? 30 : 60,
        stock: ereborStockInterval(row.name),
      };
      const plan = await campus.ereborFeeder(row,{options,script:currentVersion,intervals});
      const reported=JSON.parse(row.status_json || '{}');
      // Erebor's shared AE2 reserve belongs to K02's installed main computer.
      // A transient printer lease gates chest transfers, not crafting into ME storage.
      const powderReserve=row.name==='erebor-K02' && reported.computerId===13 && !options.paused && options.gunpowder>0
        ? {computerId:13,low:8192,target:16384} : null;
      const central=row.name==='erebor-K02'&&reported.computerId===13&&!options.paused;
      const brickTarget=central?campus.ereborFeeder.reserveTarget('minecraft:stone_bricks',65536):0;
      const brickReserve=brickTarget>0?{computerId:13,low:Math.min(16384,brickTarget),target:brickTarget}:null;
      const surfaceReserve=(item,cap,supported)=>{
        const target=central&&supported?campus.ereborFeeder.reserveTarget(item,cap):0;
        return target>0?{computerId:13,low:Math.min(cap/2,target),target}:null;
      };
      const grassReserve=surfaceReserve('minecraft:grass_block',8192,hasFeederPatch(reported.script,14));
      const mossReserve=surfaceReserve('minecraft:moss_block',4096,hasFeederPatch(reported.script,15));
      const podzolReserve=surfaceReserve('minecraft:podzol',4096,hasFeederPatch(reported.script,15));
      const spruceReserve=surfaceReserve('minecraft:spruce_sapling',64,hasFeederPatch(reported.script,16));
      return {...plan,powderReserve,brickReserve,grassReserve,mossReserve,podzolReserve,spruceReserve,connectingOrder:reported.script === currentVersion ? meOrder.attemptFor(row.name,actor) : null};
    }
    const gated = await alignment.gate(row.name, planFor(row, liveSnap()));
    const plan = gated.intervals && ['paused', 'done', 'unassigned', 'missing', 'outofrange'].includes(gated.state)
      ? { ...gated, intervals: { ...gated.intervals, plan: Math.max(gated.intervals.plan ?? 5, 20) } }
      : gated;
    if (row.name === goldStation && JSON.parse(row.status_json || '{}').computerId === goldComputer) {
      return {...plan,script:goldVersion,goldturmArs:true,...abjurationRequested(),goldBuildRelease:goldBuildRelease(plan)};
    }
    return plan;
  });

  app.post('/api/cannons/:name/status', async req => {
    requireActor(req, 'station');
    const row = ensureRow(req.params.name);
    const status = normalizeStatus(req.body || {});
    const prev = row.status_json ? JSON.parse(row.status_json) : null;
    const unchanged = !!prev && statusSignature(status) === statusSignature(prev);
    const refreshWindow = row.name === STOCK_LEADER ? 25_000 : 60_000;
    const prevAt = prev?.at ? Date.parse(prev.at) : 0;
    const needsTimestampRefresh = !Number.isFinite(prevAt) || Date.now() - prevAt >= refreshWindow;
    if (unchanged) {
      req.statusUnchanged = true;
      if (needsTimestampRefresh) {
        db.prepare('UPDATE cannons SET status_json = ?, last_seen_at = ? WHERE name = ?').run(JSON.stringify(status), status.at, row.name);
        const t = Date.now();
        lastSeenMem.set(row.name, t);
        lastSeenDb.set(row.name, t);
      } else {
        seen(row.name);
      }
    } else {
      db.prepare('UPDATE cannons SET status_json = ?, last_seen_at = ? WHERE name = ?').run(JSON.stringify(status), status.at, row.name);
      const t = Date.now();
      lastSeenMem.set(row.name, t);
      lastSeenDb.set(row.name, t);
      if (row.name === goldStation) campus.hub?.bump('goldturm.ars');
    }
    return { ok: true, assignment: row.assignment };
  });

  // ---------- ME stock ----------
  // Item ids the campus still needs (plus gunpowder for the cannons): computers only report these.
  let wantedCache = null, projectItems = null;
  const ereborReports = `FROM project_architecture_packages a JOIN build_projects p
    ON p.id=a.project_id AND p.current_version=a.base_version
    WHERE p.id='erebor' AND a.revision=?`;
  app.get('/api/me/wanted', async (req, reply) => {
    requireActor(req, 'read');
    const snap = mat.snapshotOf(req.query);
    const bps = mat.selection({});
    const revision=db.prepare('SELECT count(*) AS n,max(a.saved_at) AS latest,max(a.base_version) AS version '+ereborReports).get(DESIGN_REVISION);
    const surface=db.prepare(`SELECT s.v,s.r,count(*) AS parts,sum(s.version) AS versions FROM erebor_surface_parts s
      JOIN build_projects p ON p.id='erebor' AND p.current_version=s.v
      JOIN erebor_landscape l ON l.project_version=s.v AND l.revision=s.r GROUP BY s.v,s.r`).get();
    const projectKey = [revision.n,revision.latest,revision.version,surface?.v,surface?.r,surface?.parts,surface?.versions].join(':');
    const key = [snap.id,bps.map(b => b.current?.id).join(','),projectKey].join(':');
    if (wantedCache?.key !== key) {
      if (projectItems?.key !== projectKey) {
        const architecture=db.prepare(`SELECT DISTINCT material.key AS item
        FROM project_architecture_packages a JOIN build_projects p ON p.id=a.project_id AND p.current_version=a.base_version,
        json_each(a.report_json,'$.materials') material
        WHERE p.id='erebor' AND a.revision=? AND material.value>0`).all(DESIGN_REVISION);
        const items = new Set(architecture.map(row => row.item));
        if (surface) {
          for (const file of landscapeFiles(db, surface.v, surface.r)) {
            for (const item of Object.keys(file.materials)) items.add(item);
          }
        }
        projectItems = { key: projectKey, items };
      }
      const planned = projectItems.items;
      const merged = await mat.aggregate(bps, snap);
      const needs = [...merged.items].filter(([, e]) => e.needed > 0).map(([item]) => item);
      const items = [...new Set([...needs, ...planned])];
      if (!items.includes('minecraft:gunpowder')) items.push('minecraft:gunpowder');
      if (items.includes('minecraft:coarse_dirt')) {
        for (const input of ['minecraft:dirt','minecraft:gravel']) {
          if (!items.includes(input)) items.push(input);
        }
      }
      if (items.includes('minecraft:gold_block')) {
        for (const input of ['minecraft:gold_ingot','mysticalagriculture:gold_essence']) {
          if (!items.includes(input)) items.push(input);
        }
      }
      for (const id of DIAMOND_ITEMS) if (!items.includes(id)) items.push(id);
      wantedCache = { key, items: items.sort() };
    }
    return sendCachedJson(req, reply, { snapshot: snap.id, items: wantedCache.items, atmStar: atmStarStockRequest });
  });

  app.post('/api/me/stock', async req => {
    const a = requireActor(req, 'station');
    const b = req.body || {};
    const source = clip(b.source || a.tokenName || a.user.username, 60);
    const items = normalizeStockItems(b.items);
    const s = saveStock(db, a, source, items);
    const atmChanged = saveAtmStarStock(db, source, b.atmStar);
    if (atmChanged) campus.hub?.bump('atm-star');
    return { ok: true, at: s.at, kinds: s.kinds, total: s.total };
  });

  app.get('/api/me/stock', async (req, reply) => {
    requireActor(req, 'read');
    const s = latestStock(db);
    if (!s) return sendCachedJson(req, reply, { stock: null });
    const { items, id, ...info } = s;
    return sendCachedJson(req, reply, { stock: { ...info, ageMin: Math.round((Date.now() - new Date(s.at)) / 6e4), ...(mat.flag(req.query.items, false) ? { items } : {}) } });
  });

  // ---------- scripts for the computers (no secrets inside, the token is entered on the computer) ----------
  const lua = (reply, body) => reply.type('text/plain; charset=utf-8').header('Cache-Control', 'no-cache').send(body);
  app.get('/cc/campus.lua', async (req, reply) => lua(reply, stationSource()));
  app.get('/cc/install.lua', async (req, reply) => lua(reply, readFileSync(join(ccDir, 'install.lua'), 'utf8').replaceAll('{{URL}}', campus.config.publicUrl)));
}
