import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildServer, startScheduler } from '../src/server.js';
import { createApiToken } from '../src/auth.js';
import { createWorldWatcher } from '../src/world-watcher.js';
import { connectLiveSync } from '../public/assets/live-updates.js';
import { writeWorld } from './helpers.js';

async function serverFixture(t, extra = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'campus-live-sync-'));
  const world = join(dir, 'world');
  writeWorld(world, [{ cx: 0, cz: 0, blocks: [{ x: 1, y: 1, z: 1, name: 'minecraft:stone' }] }]);
  const app = await buildServer({
    port: 0,
    host: '127.0.0.1',
    dataDir: join(dir, 'data'),
    worldSources: { live: world },
    contextOrigin: [0, 0, 0],
    contextSize: [16, 16, 16],
    snapshotIntervalMin: 0,
    snapshotKeepRecent: 5,
    bootstrapInvite: 'sync-bootstrap-123',
    publicUrl: 'http://test',
    cookieSecure: false,
    maxUploadBytes: 16 * 1024 * 1024,
    realtime: { heartbeatMs: 100, batchMs: 10, maxPerUser: 8 },
    ...extra,
  });
  const reg = await app.inject({
    method: 'POST',
    url: '/api/auth/register',
    payload: { code: 'sync-bootstrap-123', username: 'syncadmin', password: 'sync-password-123' },
  });
  assert.equal(reg.statusCode, 200, reg.body);
  const session = reg.cookies.find(c => c.name === 'campus_session').value;
  const headers = { cookie: 'campus_session=' + session, 'x-campus-csrf': '1' };
  const user = reg.json().user;
  const station = createApiToken(app.campus.db, user.id, 'station', 'station').token;
  const origin = await app.listen({ host: '127.0.0.1', port: 0 });
  t.after(async () => {
    await app.close();
    app.campus.db.close();
    rmSync(dir, { recursive: true, force: true });
  });
  return { app, origin, headers, station, dir, world };
}

async function subscribe(origin, path, headers = {}) {
  const abort = new AbortController();
  const response = await fetch(origin + path, { headers, signal: abort.signal });
  assert.equal(response.status, 200);
  const events = [], waiters = new Set(), decoder = new TextDecoder();
  let rest = '', finished = false, failure = null;
  const pump = (async () => {
    try {
      for await (const chunk of response.body) {
        rest += decoder.decode(chunk, { stream: true });
        let end;
        while ((end = rest.indexOf('\n\n')) >= 0) {
          const packet = rest.slice(0, end);
          rest = rest.slice(end + 2);
          const fields = Object.fromEntries(packet.split('\n').map(line => {
            const i = line.indexOf(':');
            return [line.slice(0, i), line.slice(i + 1).trimStart()];
          }));
          if (fields.event) events.push({ type: fields.event, id: fields.id, data: JSON.parse(fields.data) });
        }
        for (const wake of waiters) wake();
      }
    } catch (error) {
      if (!abort.signal.aborted) failure = error;
    } finally {
      finished = true;
      for (const wake of waiters) wake();
    }
  })();
  return {
    response,
    events,
    end: pump,
    abort: () => abort.abort(),
    next(type, predicate = () => true, timeout = 1500) {
      return new Promise((resolve, reject) => {
        let timer;
        const check = () => {
          const idx = events.findIndex(e => e.type === type && predicate(e.data));
          if (idx >= 0) { cleanup(); resolve(events.splice(idx, 1)[0]); }
          else if (finished) { cleanup(); reject(failure || new Error('Stream ended before ' + type)); }
        };
        const cleanup = () => { clearTimeout(timer); waiters.delete(check); };
        timer = setTimeout(() => { cleanup(); reject(new Error('Timed out waiting for ' + type)); }, timeout);
        waiters.add(check);
        check();
      });
    },
  };
}

test('topic-scoped SSE filters events, updates subscriptions dynamically, pushes patches, and exposes /api/sync/revisions', async t => {
  const { app, origin, headers, station } = await serverFixture(t);
  const stream = await subscribe(origin, '/api/events?topics=atm-star,projects', headers);
  t.after(() => stream.abort());

  const sync = await stream.next('sync');
  assert.ok(sync.data.streamId);
  assert.ok(sync.data.epoch);
  assert.deepEqual(sync.data.topics, ['atm-star', 'projects']);
  assert.equal(sync.data.revisions['atm-star'], '0');

  // Unrelated cannon traffic must not wake a stream subscribed only to atm-star + projects.
  await app.inject({
    method: 'POST',
    url: '/api/cannons/alpha/status',
    headers: { authorization: 'Bearer ' + station },
    payload: { state: 'waiting', assignment: 1 },
  });
  await assert.rejects(stream.next('change', () => true, 120), /Timed out/);

  // Dynamically switch topics to goldturm.ars via PUT /api/events/subscriptions.
  const sub = await app.inject({
    method: 'PUT',
    url: '/api/events/subscriptions',
    headers,
    payload: { streamId: sync.data.streamId, topics: ['goldturm.ars', 'projects'] },
  });
  assert.equal(sub.statusCode, 200, sub.body);
  assert.deepEqual(sub.json().topics, ['goldturm.ars', 'projects']);

  // Trigger a goldturm.ars mutation -> should emit a push-with-payload `patch` frame.
  const order = await app.inject({ method: 'POST', url: '/api/goldturm/ars/abjuration', headers });
  assert.equal(order.statusCode, 200, order.body);
  const patch = await stream.next('patch', d => d.topic === 'goldturm.ars');
  assert.equal(patch.data.mode, 'snapshot');
  assert.ok(patch.data.data.abjurationOrder);

  // /api/sync/revisions reflects the bumped revision.
  const revRes = await app.inject({ url: '/api/sync/revisions?topics=goldturm.ars,projects', headers });
  assert.equal(revRes.statusCode, 200);
  const revJson = revRes.json();
  assert.equal(revJson.epoch, sync.data.epoch);
  assert.ok(Number(revJson.revisions['goldturm.ars']) >= 1);
});

test('identical repeat status reports suppress SSE spam while genuine status changes broadcast', async t => {
  const { app, origin, headers, station } = await serverFixture(t);
  const stream = await subscribe(origin, '/api/events?topics=cannons', headers);
  t.after(() => stream.abort());
  await stream.next('sync');

  const payload = { state: 'feeding', message: 'Läuft', assignment: 1, computerId: 10, chestSide: 'right' };
  const r1 = await app.inject({ method: 'POST', url: '/api/cannons/gamma/status', headers: { authorization: 'Bearer ' + station }, payload });
  assert.equal(r1.statusCode, 200);
  const c1 = await stream.next('change', d => d.topics.includes('cannons'));
  assert.deepEqual(c1.data.cannons, ['gamma']);

  // Identical repeat status should NOT broadcast SSE spam.
  const r2 = await app.inject({ method: 'POST', url: '/api/cannons/gamma/status', headers: { authorization: 'Bearer ' + station }, payload });
  assert.equal(r2.statusCode, 200);
  await assert.rejects(stream.next('change', d => d.topics.includes('cannons'), 150), /Timed out/);

  // Changed status MUST broadcast immediately.
  const r3 = await app.inject({
    method: 'POST',
    url: '/api/cannons/gamma/status',
    headers: { authorization: 'Bearer ' + station },
    payload: { ...payload, state: 'paused', message: 'Pausiert' },
  });
  assert.equal(r3.statusCode, 200);
  const c3 = await stream.next('change', d => d.topics.includes('cannons'));
  assert.deepEqual(c3.data.cannons, ['gamma']);
});

test('cached GET /api/cannons performs 0 browser RCON inspect calls and rate-limits ?fresh=1', async t => {
  let inspectCalls = 0;
  const observed = {
    state: 'STOPPED',
    status: 'idle',
    amountPlaced: 0,
    amountToPlace: 0,
    flyingBlocks: 0,
    inputEmpty: true,
    outputItem: null,
    outputCount: 0,
    item: null,
    components: {},
    options: { replace_mode: 2, skip_missing: false, replace_block_entities: false },
    printer: { DeferredBlocks: [], EntityProgress: -1, PrintStage: 'BLOCKS' },
    at: Math.floor(Date.now() / 1000),
    fileHash: null,
  };
  const { app, headers, station } = await serverFixture(t, {
    cannonViewCacheMs: 60_000,
    cannonFreshRateLimitMs: 10_000,
    cannonBridgeRequest: async (action, obj) => {
      if (action === 'probe') return { binding: obj.binding, observed, nonce: 'n1' };
      if (action === 'bind') return { binding: obj.binding, observed };
      if (action === 'inspect') { inspectCalls++; return { binding: { dimension: 'minecraft:overworld', x: 1, y: 64, z: 1, owner: 'Logge' }, observed }; }
      throw new Error('Unexpected action ' + action);
    },
  });

  // Register cannon "one" with a fresh feeder report and bind it (populates observedCache).
  const binding = { dimension: 'minecraft:overworld', x: 1, y: 64, z: 1, owner: 'Logge' };
  await app.inject({ method: 'PUT', url: '/api/cannons/one', headers, payload: {} });
  const statusRes = await app.inject({
    method: 'POST',
    url: '/api/cannons/one/status',
    headers: { authorization: 'Bearer ' + station },
    payload: { state: 'waiting', script: '1.4.20', assignment: 1, computerId: 10, chestSide: 'right' },
  });
  assert.equal(statusRes.statusCode, 200, statusRes.body);
  const probe = await app.inject({ method: 'POST', url: '/api/cannons/one/alignment/probe', headers, payload: { binding } });
  assert.equal(probe.statusCode, 200, probe.body);
  const bind = await app.inject({ method: 'POST', url: '/api/cannons/one/alignment/bind', headers, payload: { binding, nonce: probe.json().nonce, confirm: true } });
  assert.equal(bind.statusCode, 200, bind.body);
  inspectCalls = 0;

  // Routine GET /api/cannons and GET /api/cannons/one must make 0 live inspect calls.
  const list = await app.inject({ url: '/api/cannons', headers });
  assert.equal(list.statusCode, 200);
  const single = await app.inject({ url: '/api/cannons/one', headers });
  assert.equal(single.statusCode, 200);
  assert.equal(inspectCalls, 0, 'routine browser reads must never trigger RCON inspect');

  // Explicit ?fresh=1 performs 1 live inspect, then rate-limits immediate repeat within 10s.
  const fresh1 = await app.inject({ url: '/api/cannons/one?fresh=1', headers });
  assert.equal(fresh1.statusCode, 200);
  assert.equal(inspectCalls, 1);
  const fresh2 = await app.inject({ url: '/api/cannons/one?fresh=1', headers });
  assert.equal(fresh2.statusCode, 200);
  assert.equal(inspectCalls, 1, 'second ?fresh=1 inside rate limit window must reuse fresh cache');
});

test('Erebor stock-reporter leader election assigns 90s to leader and 3600s to followers with stale failover', async t => {
  const { app, station } = await serverFixture(t, {
    cannonBridgeRequest: async () => ({ version: 12, at: Date.now(), stations: {} }),
  });
  const stationHeaders = { authorization: 'Bearer ' + station, 'x-campus-feeder': '1.4.20' };

  // Report stock from erebor-K02 (the elected leader).
  const stockRes = await app.inject({
    method: 'POST',
    url: '/api/me/stock',
    headers: stationHeaders,
    payload: { source: 'erebor-K02', items: { 'minecraft:stone': [1000, false] } },
  });
  assert.equal(stockRes.statusCode, 200);

  const leaderPlan = await app.inject({ url: '/api/cannons/erebor-K02/plan', headers: stationHeaders });
  assert.equal(leaderPlan.statusCode, 200);
  assert.equal(leaderPlan.json().intervals.stock, 90);
  assert.equal(leaderPlan.json().intervals.status, 30);
  assert.equal(leaderPlan.json().intervals.plan, 20, 'held/idle Erebor station uses relaxed 20s plan cadence');

  const followerPlan = await app.inject({ url: '/api/cannons/erebor-K03/plan', headers: stationHeaders });
  assert.equal(followerPlan.statusCode, 200);
  assert.equal(followerPlan.json().intervals.stock, 3600, 'non-leader Erebor station backs off stock scans to 3600s');
  assert.equal(followerPlan.json().intervals.status, 60);

  // Simulate leader going offline (>180s stale stock) -> follower fails over to 90s.
  const staleAt = new Date(Date.now() - 240_000).toISOString();
  app.campus.db.prepare('UPDATE me_stock SET at = ?').run(staleAt);
  const failoverPlan = await app.inject({ url: '/api/cannons/erebor-K03/plan', headers: stationHeaders });
  assert.equal(failoverPlan.statusCode, 200);
  assert.equal(failoverPlan.json().intervals.stock, 90, 'stale stock triggers automatic failover to 90s');
});

test('world-watcher debounces burst .mca saves into a single callback', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'campus-watcher-'));
  const regionDir = join(dir, 'region');
  mkdirSync(regionDir, { recursive: true });
  t.after(() => rmSync(dir, { recursive: true, force: true }));

  const saves = [];
  const watcher = createWorldWatcher(dir, { debounceMs: 40, onSave: files => saves.push(files) });
  t.after(() => watcher.close());
  assert.equal(watcher.active, true);

  // Give the native directory subscription a turn to start (FSEvents on macOS).
  await new Promise(resolve => setTimeout(resolve, 50));
  writeFileSync(join(regionDir, 'r.0.0.mca'), 'a');
  writeFileSync(join(regionDir, 'r.0.1.mca'), 'b');
  writeFileSync(join(regionDir, 'ignore.txt'), 'c');

  const deadline = Date.now() + 2000;
  while (!saves.length && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 20));
  await new Promise(resolve => setTimeout(resolve, 120));
  assert.equal(saves.length, 1, 'rapid saves must debounce to one callback');
  assert.ok(saves[0].files.includes('r.0.0.mca'));
  assert.ok(saves[0].files.includes('r.0.1.mca'));
  assert.ok(!saves[0].files.includes('ignore.txt'));
});

// ---------- Client-side connectLiveSync unit tests ----------

function makeEmitter() {
  const map = new Map();
  return {
    addEventListener(name, fn) {
      if (!map.has(name)) map.set(name, new Set());
      map.get(name).add(fn);
    },
    removeEventListener(name, fn) {
      map.get(name)?.delete(fn);
    },
    emit(name, event = {}) {
      for (const fn of map.get(name) || []) fn(event);
    },
  };
}

function makeSyncHarness(opts = {}) {
  let clock = 10_000;
  let nextTimerId = 1;
  const timers = new Map();
  let tickerFn = null;
  const sources = [];
  const fetches = [];
  const snapshots = [];
  const patches = [];
  const states = [];
  const authErrors = [];
  const doc = { ...makeEmitter(), hidden: false };
  const win = makeEmitter();

  class FakeEventSource {
    constructor(url) {
      this.url = url;
      this.closed = false;
      this.emitter = makeEmitter();
      sources.push(this);
    }
    addEventListener(name, fn) { this.emitter.addEventListener(name, fn); }
    removeEventListener(name, fn) { this.emitter.removeEventListener(name, fn); }
    emit(name, data) { this.emitter.emit(name, { data: data === undefined ? undefined : JSON.stringify(data) }); }
    close() { this.closed = true; }
  }

  const fetchImpl = async (url, init) => {
    fetches.push({ url, init });
    if (opts.fetchHandler) return opts.fetchHandler(url, init);
    return {
      ok: true,
      status: 200,
      headers: new Headers({ 'content-type': 'application/json' }),
      async json() { return { ok: true, revisions: {} }; },
    };
  };

  const client = connectLiveSync({
    topics: opts.topics ?? ['erebor.dashboard'],
    fetchSnapshot: async (reason, topics) => {
      snapshots.push({ reason, topics, at: clock });
      return opts.fetchSnapshot ? opts.fetchSnapshot(reason, topics) : true;
    },
    onPatch: opts.onPatch === false ? null : msg => {
      patches.push(msg);
      return opts.onPatch ? opts.onPatch(msg) : true;
    },
    onState: s => states.push(s),
    onAuthError: r => authErrors.push(r),
    immediate: opts.immediate ?? true,
    fallbackIntervalMs: opts.fallbackIntervalMs ?? 30_000,
    hiddenGraceMs: opts.hiddenGraceMs ?? 15_000,
    minBackoffMs: 2_000,
    maxBackoffMs: 30_000,
    eventSourceImpl: FakeEventSource,
    fetchImpl,
    documentImpl: doc,
    windowImpl: win,
    now: () => clock,
    random: () => 0.5, // deterministic jitter = 1.0x
    setTimer: (fn, ms) => {
      const id = nextTimerId++;
      timers.set(id, { fn, due: clock + ms });
      return id;
    },
    clearTimer: id => timers.delete(id),
    setTicker: fn => { tickerFn = fn; return 1; },
    clearTicker: () => { tickerFn = null; },
  });

  const settle = async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); };
  async function advance(ms) {
    const target = clock + ms;
    while (clock < target) {
      const step = Math.min(1000, target - clock);
      clock += step;
      for (const [id, entry] of [...timers]) {
        if (entry.due <= clock) {
          timers.delete(id);
          entry.fn();
        }
      }
      tickerFn?.();
      await settle();
    }
  }

  return {
    client, sources, fetches, snapshots, patches, states, authErrors, doc, win,
    get latest() { return states.at(-1); },
    get es() { return sources.at(-1); },
    advance, settle,
  };
}

test('connectLiveSync applies push patches with 0 GETs, handles change events, and dynamically updates topics', async () => {
  const h = makeSyncHarness({ topics: ['erebor.dashboard'] });
  await h.settle();
  assert.equal(h.sources.length, 1);
  assert.match(h.es.url, /\/api\/events\?topics=erebor\.dashboard$/);
  assert.equal(h.snapshots.length, 1);
  assert.equal(h.snapshots[0].reason, 'initial');

  h.es.emit('sync', { streamId: 's-1', epoch: 'e-1', revisions: { 'erebor.dashboard': '3' } });
  assert.equal(h.latest.mode, 'sse');
  assert.equal(h.latest.connected, true);

  // Push patch updates directly with ZERO follow-up HTTP GETs.
  h.es.emit('patch', { topic: 'erebor.dashboard', revision: '4', mode: 'snapshot', data: { blocks: 999 } });
  await h.settle();
  assert.equal(h.patches.length, 1);
  assert.equal(h.patches[0].data.blocks, 999);
  assert.equal(h.snapshots.length, 1, 'patch must not trigger extra HTTP GET');

  // Dynamic topic switch uses PUT /api/events/subscriptions without reconnecting ES.
  await h.client.setTopics(['erebor.dashboard', 'erebor.fleet']);
  assert.equal(h.sources.length, 1, 'PUT subscription update reuses existing EventSource');
  assert.equal(h.fetches.length, 1);
  assert.equal(h.fetches[0].url, '/api/events/subscriptions');
  assert.equal(h.fetches[0].init.method, 'PUT');

  // Change event triggers targeted snapshot fetch.
  h.es.emit('change', { topics: ['erebor.fleet'], revisions: { 'erebor.fleet': '2' } });
  await h.settle();
  assert.equal(h.snapshots.length, 2);
  assert.equal(h.snapshots[1].reason, 'topic');
  assert.deepEqual(h.snapshots[1].topics, ['erebor.fleet']);

  h.client.close();
});

test('connectLiveSync pauses SSE after 15s hidden grace and skips refetch on resume if revisions are unchanged', async () => {
  const h = makeSyncHarness({ topics: ['atm-star'], hiddenGraceMs: 15_000 });
  await h.settle();
  h.es.emit('sync', { streamId: 's-1', epoch: 'e-1', revisions: { 'atm-star': '5' } });
  assert.equal(h.snapshots.length, 1);

  // Brief 5s hide keeps SSE open.
  h.doc.hidden = true;
  h.doc.emit('visibilitychange');
  await h.advance(5_000);
  assert.equal(h.es.closed, false, 'brief tab switch inside 15s grace keeps SSE alive');
  h.doc.hidden = false;
  h.doc.emit('visibilitychange');
  await h.settle();
  assert.equal(h.sources.length, 1);
  assert.equal(h.snapshots.length, 1);

  // Long hide (>15s) closes SSE cleanly.
  h.doc.hidden = true;
  h.doc.emit('visibilitychange');
  await h.advance(16_000);
  assert.equal(h.sources[0].closed, true);
  assert.equal(h.latest.mode, 'paused');
  assert.equal(h.latest.phase, 'paused');

  // Return to tab -> reconnects SSE; server reports SAME revision -> 0 HTTP GETs!
  h.doc.hidden = false;
  h.doc.emit('visibilitychange');
  await h.settle();
  assert.equal(h.sources.length, 2);
  h.es.emit('sync', { streamId: 's-2', epoch: 'e-1', revisions: { 'atm-star': '5' } });
  await h.settle();
  assert.equal(h.snapshots.length, 1, 'unchanged revisions on reconnect must skip HTTP GET');

  // Hide again, return with ADVANCED revision -> triggers single reconnect fetch.
  h.doc.hidden = true;
  h.doc.emit('visibilitychange');
  await h.advance(16_000);
  h.doc.hidden = false;
  h.doc.emit('visibilitychange');
  await h.settle();
  h.es.emit('sync', { streamId: 's-3', epoch: 'e-1', revisions: { 'atm-star': '6' } });
  await h.settle();
  assert.equal(h.snapshots.length, 2);
  assert.equal(h.snapshots[1].reason, 'reconnect');
  assert.deepEqual(h.snapshots[1].topics, ['atm-star']);

  h.client.close();
});

test('connectLiveSync backs off on SSE errors, activates tiered fallback polling, recovers SSE, and stops on auth', async () => {
  const h = makeSyncHarness({ topics: ['projects'], fallbackIntervalMs: 10_000 });
  await h.settle();
  assert.equal(h.snapshots.length, 1);

  // 1st SSE error -> backoff reconnect after 2s, no polling yet.
  h.es.emit('error');
  assert.equal(h.sources[0].closed, true);
  assert.equal(h.latest.mode, 'connecting');
  await h.advance(2_000);
  assert.equal(h.sources.length, 2);

  // 2nd SSE error -> activates fallback polling every 10s.
  h.es.emit('error');
  assert.equal(h.latest.mode, 'polling');
  assert.equal(h.latest.remainingSeconds, 10);
  await h.advance(10_000);
  assert.equal(h.snapshots.length, 2);
  assert.equal(h.snapshots[1].reason, 'fallback');

  // After maxBackoffMs (30s total since 2nd error), SSE reconnect probe runs and recovers cleanly.
  await h.advance(20_000);
  assert.equal(h.sources.length, 3);
  h.es.emit('sync', { streamId: 's-ok', epoch: 'e-1', revisions: { projects: '1' } });
  assert.equal(h.latest.mode, 'sse');
  assert.equal(h.latest.connected, true);

  // Auth event terminates cleanly without reconnecting.
  h.es.emit('auth', { reason: 'Sitzung abgelaufen' });
  assert.equal(h.latest.mode, 'error');
  assert.equal(h.authErrors.length, 1);
  await h.advance(60_000);
  assert.equal(h.sources.length, 3, 'auth failure must never reconnect in a loop');

  h.client.close();
});

test('startScheduler succeeds after app.listen and cleans up on app.close', async t => {
  const { app, world } = await serverFixture(t);
  const interval = startScheduler(app, {
    snapshotIntervalMin: 15,
    worldSources: { live: world },
  });
  assert.ok(interval, 'startScheduler returns interval timer when snapshotIntervalMin > 0');
});
