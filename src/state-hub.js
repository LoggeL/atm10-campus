// Central coalesced state store, monotonic topic revisions, single-flight JSON+gzip cache,
// and push-patch producer hub. N browser viewers share 1 backend computation and 0 extra RCON calls.
import { EventEmitter } from 'node:events';
import { createHash } from 'node:crypto';
import { serializeCachedJson } from './http-cache.js';

const DEFAULT_TOPICS = [
  'blueprints', 'snapshots', 'cannons', 'stock', 'activity', 'projects',
  'atm-star', 'erebor.dashboard', 'erebor.fleet', 'erebor.watercity',
  'erebor.catalog', 'erebor.me-order', 'goldturm.ars',
];

export function createStateHub({ maxCacheEntries = 160 } = {}) {
  const events = new EventEmitter();
  events.setMaxListeners(64);
  const revs = new Map(DEFAULT_TOPICS.map(t => [t, 0]));
  const cache = new Map();        // key -> { stamp, expiresAt, entry }
  const inFlight = new Map();     // key -> Promise
  const producers = new Map();    // exact topic or prefix ending in ':' -> async (topic) => value
  const lastPushHash = new Map(); // topic -> sha1
  const pendingPushes = new Set();
  let pushTimer = null;
  let closed = false;
  let subscriberCheck = () => false;
  let subscribedTopicsFn = () => [];

  // Optional adaptive live poller for Erebor telemetry.
  let livePoller = null;
  let liveTimer = null;

  const revStr = topic => String(revs.get(topic) ?? 0);

  function bump(topic, detail = null) {
    if (closed || !topic) return revStr(topic);
    const next = (revs.get(topic) ?? 0) + 1;
    revs.set(topic, next);
    // Drop cached entries tagged with this topic.
    for (const [key, item] of cache) {
      if (item.topics.includes(topic) || (topic.includes(':') && item.topics.includes(topic.split(':')[0]))) {
        cache.delete(key);
      }
    }
    events.emit('bump', { topic, revision: String(next), detail });
    schedulePush(topic);
    return String(next);
  }

  function bumpMany(topics, detail = null) {
    for (const t of topics) bump(t, detail);
  }

  function revisions(topics) {
    const list = topics && topics.length ? topics : [...revs.keys()];
    const out = Object.create(null);
    for (const t of list) out[t] = revStr(t);
    return out;
  }

  function topicStamp(topics) {
    return topics.map(t => `${t}=${revStr(t)}`).join('|');
  }

  function pruneCache() {
    while (cache.size > maxCacheEntries) {
      cache.delete(cache.keys().next().value);
    }
  }

  // Synchronous memoized JSON+gzip entry keyed by topic revisions + optional extra stamp/ttl.
  function cachedSync(key, topics, computeFn, { extraStamp = '', ttlMs = 0, etagPrefix = key } = {}) {
    const stamp = `${topicStamp(topics)}#${extraStamp}`;
    const existing = cache.get(key);
    const now = Date.now();
    if (existing && existing.stamp === stamp && (!existing.expiresAt || now < existing.expiresAt)) {
      // Touch LRU order.
      cache.delete(key); cache.set(key, existing);
      return existing.entry;
    }
    const value = computeFn();
    const entry = serializeCachedJson(value, null, { etagPrefix });
    const record = { stamp, topics: [...topics], expiresAt: ttlMs > 0 ? now + ttlMs : 0, entry };
    cache.delete(key); cache.set(key, record);
    pruneCache();
    return entry;
  }

  // Async single-flight memoized JSON+gzip entry. Concurrent callers share one promise.
  async function cached(key, topics, computeFn, { extraStamp = '', ttlMs = 0, etagPrefix = key } = {}) {
    const stamp = `${topicStamp(topics)}#${extraStamp}`;
    const existing = cache.get(key);
    const now = Date.now();
    if (existing && existing.stamp === stamp && (!existing.expiresAt || now < existing.expiresAt)) {
      cache.delete(key); cache.set(key, existing);
      return existing.entry;
    }
    const flightKey = `${key}@@${stamp}`;
    if (inFlight.has(flightKey)) return inFlight.get(flightKey);
    const promise = (async () => {
      const value = await computeFn();
      const entry = serializeCachedJson(value, null, { etagPrefix });
      const record = { stamp, topics: [...topics], expiresAt: ttlMs > 0 ? Date.now() + ttlMs : 0, entry };
      cache.delete(key); cache.set(key, record);
      pruneCache();
      return entry;
    })();
    inFlight.set(flightKey, promise);
    try { return await promise; } finally { inFlight.delete(flightKey); }
  }

  function clearCache(prefix = null) {
    if (!prefix) { cache.clear(); return; }
    for (const key of cache.keys()) if (key.startsWith(prefix)) cache.delete(key);
  }

  function registerProducer(topicOrPrefix, fn) {
    producers.set(topicOrPrefix, fn);
  }

  function findProducer(topic) {
    if (producers.has(topic)) return producers.get(topic);
    const colon = topic.indexOf(':');
    if (colon > 0) {
      const prefix = topic.slice(0, colon + 1);
      if (producers.has(prefix)) return producers.get(prefix);
    }
    return null;
  }

  function schedulePush(topic) {
    if (closed) return;
    // Exact topic producer or subscribed prefixed topics (e.g. bump('erebor.queue') wakes active 'erebor.queue:K01').
    if (findProducer(topic) && subscriberCheck(topic)) {
      pendingPushes.add(topic);
    } else if (!topic.includes(':')) {
      const prefix = topic + ':';
      if (producers.has(prefix)) {
        for (const sub of subscribedTopicsFn()) {
          if (sub.startsWith(prefix) && subscriberCheck(sub)) pendingPushes.add(sub);
        }
      }
    }
    if (pendingPushes.size && !pushTimer) {
      pushTimer = setTimeout(() => void flushPushes(), 250);
      pushTimer.unref();
    }
  }

  async function flushPushes() {
    pushTimer = null;
    if (closed || !pendingPushes.size) return;
    const topics = [...pendingPushes];
    pendingPushes.clear();
    for (const topic of topics) {
      if (closed || !subscriberCheck(topic)) continue;
      const producer = findProducer(topic);
      if (!producer) continue;
      try {
        const data = await producer(topic);
        if (closed || data === undefined) continue;
        const hash = createHash('sha1').update(JSON.stringify(data)).digest('base64url');
        if (lastPushHash.get(topic) === hash) continue;
        lastPushHash.set(topic, hash);
        events.emit('patch', { topic, revision: revStr(topic), mode: 'snapshot', data });
      } catch {
        // Never crash fan-out on transient producer error; clients stay intact and retry on next bump.
      }
    }
  }

  function setSubscriberInspector(hasFn, listFn) {
    subscriberCheck = hasFn;
    subscribedTopicsFn = listFn;
  }

  // Adaptive background poller for external live telemetry (e.g. KubeJS erebor-target-live.json).
  // Polls every activeMs ONLY when automation is running OR an SSE viewer is subscribed.
  function configureLivePoller({ poll, isActive, activeMs = 4500, topicPrefix = 'erebor.' }) {
    livePoller = { poll, isActive, activeMs, topicPrefix, running: false, lastAt: 0 };
    const step = async () => {
      liveTimer = null;
      if (closed || !livePoller) return;
      const hasViewers = subscribedTopicsFn().some(t => t.startsWith(livePoller.topicPrefix));
      const active = hasViewers || Boolean(livePoller.isActive?.());
      if (!active) return; // Sleep with 0 requests until subscribed or woken.
      if (!livePoller.running) {
        livePoller.running = true;
        try {
          const changed = await livePoller.poll();
          livePoller.lastAt = Date.now();
          if (changed) {
            for (const sub of subscribedTopicsFn()) {
              if (sub.startsWith(livePoller.topicPrefix)) schedulePush(sub);
            }
          }
        } catch { /* Transient bridge errors are already handled by caller. */ }
        finally { livePoller.running = false; }
      }
      if (!closed) {
        const stillNeeded = subscribedTopicsFn().some(t => t.startsWith(livePoller.topicPrefix)) || Boolean(livePoller.isActive?.());
        if (stillNeeded) {
          liveTimer = setTimeout(() => void step(), livePoller.activeMs);
          liveTimer.unref();
        }
      }
    };
    livePoller.step = step;
  }

  function wakeLivePoller(topic = '') {
    if (closed || !livePoller) return;
    if (topic && !topic.startsWith(livePoller.topicPrefix)) return;
    if (liveTimer || livePoller.running) return;
    const wait = Math.max(0, livePoller.activeMs - (Date.now() - livePoller.lastAt));
    liveTimer = setTimeout(() => void livePoller.step(), wait);
    liveTimer.unref();
  }

  function close() {
    closed = true;
    clearTimeout(pushTimer); pushTimer = null;
    clearTimeout(liveTimer); liveTimer = null;
    pendingPushes.clear();
    cache.clear();
    inFlight.clear();
    lastPushHash.clear();
  }

  return {
    events,
    bump,
    bumpMany,
    revision: revStr,
    revisions,
    cached,
    cachedSync,
    clearCache,
    registerProducer,
    setSubscriberInspector,
    configureLivePoller,
    wakeLivePoller,
    close,
  };
}
