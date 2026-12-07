// Small, coalescing work queue. A change received during a request remains pending;
// blocked editors are retried without replacing their draft or starting another read.
export function createRefreshQueue({run, canRun = () => true, onError = () => {}, delay = 120, retryDelay = 1000, failureDelay = 60_000, setTimer = setTimeout, clearTimer = clearTimeout}) {
  const pending = new Set();
  let timer = null, running = false, closed = false;
  function schedule(wait = delay) {
    if (closed || running || timer !== null || !pending.size) return;
    timer = setTimer(drain, wait);
  }
  async function drain() {
    timer = null;
    if (closed || running) return;
    const key = [...pending].find(canRun);
    if (key === undefined) { schedule(retryDelay); return; }
    pending.delete(key); running = true;
    let retry = false, failed = false;
    try { retry = await run(key) === false; }
    catch (error) { retry = true; failed = true; onError(error, key); }
    finally {
      running = false;
      if (retry && !closed) pending.add(key);
      schedule(failed ? failureDelay : retry ? retryDelay : delay);
    }
  }
  return {
    request(key) { if (!closed) { pending.add(key); schedule(); } },
    resume() { if (timer !== null) { clearTimer(timer); timer = null; } schedule(0); },
    close() { closed = true; pending.clear(); if (timer !== null) clearTimer(timer); timer = null; },
  };
}

// One visible-page refresh at a time. Manual refresh resets the same 30-second clock;
// hidden pages keep no backlog. Navigation coalesces into one refresh of the latest tab.
export function connectPolling({refresh,onState=()=>{},intervalMs=30_000,immediate=true,
  documentImpl=globalThis.document,windowImpl=globalThis.window,now=Date.now,setTicker=setInterval,clearTicker=clearInterval}) {
  let stopped=false,suspended=false,inFlight=null,navigateAgain=false,nextAt=now()+intervalMs,lastUpdatedAt=null,error=null,deferred=false;
  const visible=()=>!documentImpl?.hidden&&!suspended;
  function state() {
    if(stopped)return;
    const remainingMs=Math.max(0,nextAt-now());
    onState({phase:!visible()?'paused':inFlight?'refreshing':error?'error':deferred?'deferred':'idle',
      remainingSeconds:Math.ceil(remainingMs/1000),progress:Math.min(1,Math.max(0,1-remainingMs/intervalMs)),lastUpdatedAt,error});
  }
  function refreshNow(reason='manual') {
    if(stopped||!visible())return Promise.resolve(false);
    if(inFlight){if(reason==='navigation')navigateAgain=true;return inFlight;}
    error=null;deferred=false;
    inFlight=Promise.resolve().then(()=>refresh(reason)).then(result=>{
      deferred=result===false;
      if(!deferred)lastUpdatedAt=now();
      return !deferred;
    },failure=>{error=failure?.message||'Aktualisierung fehlgeschlagen';return false;}).finally(()=>{
      inFlight=null;nextAt=now()+intervalMs;
      const again=navigateAgain;navigateAgain=false;
      if(again&&!stopped&&visible())refreshNow('navigation');else state();
    });
    state();return inFlight;
  }
  function visibility() {if(visible())refreshNow('visible');else state();}
  function pause() {suspended=true;state();}
  function resume(event) {if(!suspended&&!event?.persisted)return;suspended=false;visibility();}
  const ticker=setTicker(()=>{if(stopped||!visible())return;if(!inFlight&&now()>=nextAt)refreshNow('timer');else state();},1000);
  documentImpl?.addEventListener('visibilitychange',visibility);
  windowImpl?.addEventListener('pagehide',pause);windowImpl?.addEventListener('pageshow',resume);
  function close() {
    stopped=true;clearTicker(ticker);navigateAgain=false;
    documentImpl?.removeEventListener('visibilitychange',visibility);
    windowImpl?.removeEventListener('pagehide',pause);windowImpl?.removeEventListener('pageshow',resume);
  }
  if(immediate)refreshNow('initial');else state();
  return {refreshNow,close};
}

function normalizeTopics(list) {
  const out = [];
  const seen = new Set();
  for (const item of Array.isArray(list) ? list : []) {
    const t = String(item || '').trim();
    if (!t || seen.has(t)) continue;
    seen.add(t);
    out.push(t);
  }
  return out;
}

function sameTopicSet(a, b) {
  if (a.length !== b.length) return false;
  const set = new Set(a);
  return b.every(t => set.has(t));
}

function matchChangedTopics(activeTopics, changedTopics, changedCannons) {
  const active = new Set(activeTopics);
  const matched = [];
  for (const t of Array.isArray(changedTopics) ? changedTopics : []) {
    if (active.has(t)) {
      matched.push(t);
      continue;
    }
    if (t === 'cannons') {
      for (const sub of activeTopics) {
        if (!sub.startsWith('cannons:')) continue;
        const name = sub.slice('cannons:'.length);
        if (!Array.isArray(changedCannons) || changedCannons.includes(name)) matched.push(sub);
      }
    }
  }
  return [...new Set(matched)];
}

// Unified event-based live sync client:
// - Single topic-scoped EventSource (/api/events?topics=...)
// - Push-with-payload (`patch`) updates with 0 follow-up HTTP GETs
// - Revision-checked reconnect: skips refetch if server revisions did not advance
// - Dynamic topic switching via PUT /api/events/subscriptions
// - Page Visibility / pagehide pause after hiddenGraceMs (15s) -> 0 background server load
// - Jittered exponential backoff + tiered fallback polling if SSE is unavailable
export function connectLiveSync({
  topics = [],
  fetchSnapshot,
  onPatch = null,
  onState = () => {},
  onAuthError = () => {},
  fallbackIntervalMs = 30_000,
  hiddenGraceMs = 15_000,
  minBackoffMs = 2_000,
  maxBackoffMs = 30_000,
  immediate = true,
  eventsPath = '/api/events',
  subscriptionsPath = '/api/events/subscriptions',
  eventSourceImpl = globalThis.EventSource,
  fetchImpl = globalThis.fetch,
  documentImpl = globalThis.document,
  windowImpl = globalThis.window,
  now = Date.now,
  random = Math.random,
  setTimer = setTimeout,
  clearTimer = clearTimeout,
  setTicker = setInterval,
  clearTicker = clearInterval,
} = {}) {
  let activeTopics = normalizeTopics(topics);
  let stopped = false;
  let suspended = false;
  let authFailed = false;
  let es = null;
  let streamId = null;
  let lastEpoch = null;
  let hadSync = false;
  let connected = false;
  let mode = 'connecting'; // 'sse' | 'polling' | 'connecting' | 'paused' | 'error'
  let failures = 0;
  let lastUpdatedAt = null;
  let error = null;
  let deferred = false;
  let inFlight = null;
  let queuedRefresh = null;
  let hiddenTimer = null;
  let reconnectTimer = null;
  let fallbackTicker = null;
  let nextFallbackAt = now() + fallbackIntervalMs;
  const seenRevisions = Object.create(null);

  const visible = () => !documentImpl?.hidden && !suspended;

  function buildState() {
    const paused = !visible() && !connected && !es;
    const effectiveMode = authFailed ? 'error' : paused ? 'paused' : mode;
    const phase = authFailed
      ? 'error'
      : paused
        ? 'paused'
        : inFlight
          ? 'refreshing'
          : error
            ? 'error'
            : deferred
              ? 'deferred'
              : 'idle';
    let remainingSeconds = null;
    let progress = paused ? 0 : 1;
    if (effectiveMode === 'polling') {
      const remainingMs = Math.max(0, nextFallbackAt - now());
      remainingSeconds = Math.ceil(remainingMs / 1000);
      progress = Math.min(1, Math.max(0, 1 - remainingMs / fallbackIntervalMs));
    } else if (effectiveMode === 'connecting') {
      progress = 0;
    }
    return {
      mode: effectiveMode,
      phase,
      connected,
      remainingSeconds,
      progress,
      lastUpdatedAt,
      error,
      topics: [...activeTopics],
    };
  }

  function emitState() {
    if (!stopped) onState(buildState());
  }

  function clearReconnect() {
    if (reconnectTimer !== null) {
      clearTimer(reconnectTimer);
      reconnectTimer = null;
    }
  }

  function clearHiddenGrace() {
    if (hiddenTimer !== null) {
      clearTimer(hiddenTimer);
      hiddenTimer = null;
    }
  }

  function stopFallback() {
    if (fallbackTicker !== null) {
      clearTicker(fallbackTicker);
      fallbackTicker = null;
    }
  }

  function startFallback() {
    if (stopped || authFailed || !visible() || fallbackTicker !== null) return;
    mode = 'polling';
    nextFallbackAt = now() + fallbackIntervalMs;
    fallbackTicker = setTicker(() => {
      if (stopped || authFailed || !visible()) return;
      if (!inFlight && now() >= nextFallbackAt) {
        void refreshNow('fallback', activeTopics);
      } else {
        emitState();
      }
    }, 1000);
    emitState();
  }

  function closeStream() {
    if (es) {
      try { es.close(); } catch { /* ignore */ }
      es = null;
    }
    connected = false;
    streamId = null;
  }

  function refreshNow(reason = 'manual', targetTopics = activeTopics) {
    if (stopped || authFailed || typeof fetchSnapshot !== 'function') return Promise.resolve(false);
    if (!visible() && reason !== 'manual') return Promise.resolve(false);
    const list = normalizeTopics(targetTopics);
    if (inFlight) {
      const merged = queuedRefresh ? normalizeTopics([...queuedRefresh.topics, ...list]) : list;
      queuedRefresh = { reason: reason === 'manual' ? 'manual' : queuedRefresh?.reason || reason, topics: merged };
      return inFlight;
    }
    error = null;
    deferred = false;
    inFlight = Promise.resolve()
      .then(() => fetchSnapshot(reason, list))
      .then(result => {
        deferred = result === false;
        if (!deferred) lastUpdatedAt = now();
        return !deferred;
      }, failure => {
        error = failure?.message || 'Aktualisierung fehlgeschlagen';
        return false;
      })
      .finally(() => {
        inFlight = null;
        nextFallbackAt = now() + fallbackIntervalMs;
        const next = queuedRefresh;
        queuedRefresh = null;
        if (next && !stopped && !authFailed && (visible() || next.reason === 'manual')) {
          void refreshNow(next.reason, next.topics);
        } else {
          emitState();
        }
      });
    emitState();
    return inFlight;
  }

  function parseEventData(event) {
    if (!event?.data) return null;
    try { return JSON.parse(event.data); } catch { return null; }
  }

  function scheduleReconnect() {
    if (stopped || authFailed || !visible() || !activeTopics.length || !eventSourceImpl) return;
    clearReconnect();
    const base = Math.min(maxBackoffMs, minBackoffMs * 2 ** Math.min(Math.max(0, failures - 1), 5));
    const jitter = 0.75 + 0.5 * random();
    const wait = Math.max(250, Math.round(base * jitter));
    const delay = failures >= 2 ? Math.max(wait, maxBackoffMs) : wait;
    reconnectTimer = setTimer(() => {
      reconnectTimer = null;
      if (!stopped && !authFailed && visible()) openStream();
    }, delay);
  }

  function openStream() {
    if (stopped || authFailed || !visible() || !activeTopics.length) return;
    clearReconnect();
    if (!eventSourceImpl) {
      startFallback();
      return;
    }
    closeStream();
    if (mode !== 'polling') mode = 'connecting';
    emitState();
    const url = `${eventsPath}?topics=${encodeURIComponent(activeTopics.join(','))}`;
    let source;
    try {
      source = new eventSourceImpl(url);
    } catch (err) {
      failures++;
      error = err?.message || 'Live-Verbindung nicht verfügbar';
      if (failures >= 2) startFallback();
      scheduleReconnect();
      emitState();
      return;
    }
    es = source;

    source.addEventListener('sync', event => {
      if (source !== es || stopped) return;
      const msg = parseEventData(event);
      if (!msg) return;
      streamId = msg.streamId || null;
      failures = 0;
      error = null;
      connected = true;
      mode = 'sse';
      stopFallback();
      clearReconnect();
      const serverRevs = msg.revisions || {};
      const epochChanged = Boolean(lastEpoch && msg.epoch && msg.epoch !== lastEpoch);
      const changed = [];
      if (hadSync) {
        for (const t of activeTopics) {
          if (epochChanged || (serverRevs[t] !== undefined && seenRevisions[t] !== undefined && serverRevs[t] !== seenRevisions[t])) {
            changed.push(t);
          }
        }
      }
      for (const [k, v] of Object.entries(serverRevs)) seenRevisions[k] = String(v);
      if (msg.epoch) lastEpoch = msg.epoch;
      hadSync = true;
      emitState();
      if (changed.length) void refreshNow('reconnect', changed);
    });

    source.addEventListener('patch', event => {
      if (source !== es || stopped) return;
      const msg = parseEventData(event);
      if (!msg || !msg.topic) return;
      if (msg.revision !== undefined && msg.revision !== null) {
        seenRevisions[msg.topic] = String(msg.revision);
      }
      if (typeof onPatch === 'function') {
        try {
          const applied = onPatch(msg);
          deferred = applied === false;
          if (!deferred) {
            error = null;
            lastUpdatedAt = now();
          }
        } catch (err) {
          error = err?.message || 'Live-Update fehlgeschlagen';
        }
        emitState();
      } else {
        void refreshNow('topic', [msg.topic]);
      }
    });

    source.addEventListener('change', event => {
      if (source !== es || stopped) return;
      const msg = parseEventData(event);
      if (!msg) return;
      if (msg.revisions && typeof msg.revisions === 'object') {
        for (const [k, v] of Object.entries(msg.revisions)) seenRevisions[k] = String(v);
      }
      const matched = matchChangedTopics(activeTopics, msg.topics, msg.cannons);
      if (matched.length) void refreshNow('topic', matched);
    });

    source.addEventListener('heartbeat', () => {
      // Connection alive.
    });

    source.addEventListener('auth', event => {
      if (source !== es || stopped) return;
      const msg = parseEventData(event);
      authFailed = true;
      error = msg?.reason || 'Anmeldung abgelaufen oder Zugriff widerrufen.';
      closeStream();
      stopFallback();
      clearReconnect();
      clearHiddenGrace();
      mode = 'error';
      emitState();
      onAuthError(error);
    });

    source.addEventListener('error', () => {
      if (source !== es || stopped || authFailed) return;
      closeStream();
      failures++;
      if (failures >= 2) {
        startFallback();
      } else {
        mode = 'connecting';
        emitState();
      }
      scheduleReconnect();
    });
  }

  async function setTopics(nextTopics) {
    const next = normalizeTopics(nextTopics);
    if (sameTopicSet(activeTopics, next)) return false;
    activeTopics = next;
    if (stopped || authFailed) return false;
    if (!activeTopics.length) {
      closeStream();
      stopFallback();
      clearReconnect();
      emitState();
      return true;
    }
    if (!visible()) return true;
    if (es && connected && streamId && typeof fetchImpl === 'function') {
      try {
        const res = await fetchImpl(subscriptionsPath, {
          method: 'PUT',
          cache: 'no-store',
          headers: { 'content-type': 'application/json', 'x-campus-csrf': '1' },
          body: JSON.stringify({ streamId, topics: activeTopics }),
        });
        if (res.ok) {
          const data = res.headers?.get?.('content-type')?.includes('json') ? await res.json() : null;
          if (data?.revisions && typeof data.revisions === 'object') {
            for (const [k, v] of Object.entries(data.revisions)) seenRevisions[k] = String(v);
          }
          emitState();
          return true;
        }
      } catch {
        // Fall through to clean EventSource reconnect with the new topic list.
      }
      openStream();
      return true;
    }
    openStream();
    return true;
  }

  function handleHidden() {
    if (stopped || authFailed) return;
    if (hiddenTimer !== null) return;
    hiddenTimer = setTimer(() => {
      hiddenTimer = null;
      if (stopped || visible()) return;
      closeStream();
      stopFallback();
      clearReconnect();
      mode = 'paused';
      emitState();
    }, hiddenGraceMs);
  }

  function handleVisible() {
    if (stopped || authFailed) return;
    clearHiddenGrace();
    if (!activeTopics.length) return;
    if (!es && !connected) {
      failures = 0;
      if (eventSourceImpl) {
        openStream();
      } else {
        startFallback();
        void refreshNow('visible', activeTopics);
      }
    } else {
      emitState();
    }
  }

  function onVisibility() {
    if (visible()) handleVisible();
    else handleHidden();
  }

  function onPageHide() {
    suspended = true;
    handleHidden();
  }

  function onPageShow(event) {
    if (!suspended && !event?.persisted) return;
    suspended = false;
    onVisibility();
  }

  function onOnline() {
    if (stopped || authFailed || !visible()) return;
    if (!connected) {
      failures = 0;
      openStream();
    }
  }

  documentImpl?.addEventListener('visibilitychange', onVisibility);
  windowImpl?.addEventListener('pagehide', onPageHide);
  windowImpl?.addEventListener('pageshow', onPageShow);
  windowImpl?.addEventListener('online', onOnline);

  function close() {
    stopped = true;
    queuedRefresh = null;
    closeStream();
    stopFallback();
    clearReconnect();
    clearHiddenGrace();
    documentImpl?.removeEventListener('visibilitychange', onVisibility);
    windowImpl?.removeEventListener('pagehide', onPageHide);
    windowImpl?.removeEventListener('pageshow', onPageShow);
    windowImpl?.removeEventListener('online', onOnline);
  }

  if (visible()) {
    if (activeTopics.length) openStream();
    if (immediate) void refreshNow('initial', activeTopics);
    else emitState();
  } else {
    mode = 'paused';
    emitState();
  }

  return {
    refreshNow,
    setTopics,
    getState: buildState,
    close,
  };
}
