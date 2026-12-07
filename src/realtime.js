// Unified topic-scoped SSE hub with push-with-payload patches, revision sync,
// dynamic subscription updates, and 100% backward compatibility for legacy /api/events clients.
import { randomUUID } from 'node:crypto';
import { PassThrough } from 'node:stream';
import { HttpError, requireActor, resolveActor } from './auth.js';

export const LEGACY_TOPICS = ['blueprints', 'snapshots', 'cannons', 'stock', 'activity'];
export const KNOWN_TOPICS = new Set([
  ...LEGACY_TOPICS,
  'projects',
  'atm-star',
  'erebor.dashboard',
  'erebor.fleet',
  'erebor.watercity',
  'erebor.catalog',
  'erebor.me-order',
  'goldturm.ars',
]);
const PARAM_TOPIC_RE = /^(?:erebor\.queue:K(?:0[1-9]|[12]\d|3[0-7])|cannons:[A-Za-z0-9_-]{1,40})$/;
const ONLINE_MS = 3 * 60_000;

export function parseTopics(raw) {
  if (raw === undefined || raw === null || raw === '') return null;
  const list = Array.isArray(raw) ? raw : String(raw).split(',');
  const out = [];
  const seen = new Set();
  for (const item of list) {
    const t = String(item || '').trim();
    if (!t || seen.has(t)) continue;
    if (KNOWN_TOPICS.has(t) || PARAM_TOPIC_RE.test(t)) {
      seen.add(t);
      out.push(t);
    }
  }
  return out;
}

export function registerRealtime(
  app,
  campus,
  { heartbeatMs = 25_000, batchMs = 200, maxClients = 128, maxPerUser = 12 } = {},
) {
  const hub = campus.hub;
  const clients = new Set();
  const byStreamId = new Map();
  const pending = new Set();
  const names = new Set();
  const presence = new Map();
  const epoch = randomUUID();
  let sequence = 0;
  let batchTimer = null;
  let heartbeatTimer = null;
  let allCannons = false;
  let closing = false;

  const frame = (event, data, id) =>
    `${id ? `id: ${id}\n` : ''}event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;

  function clientMatchesTopic(client, topic, changedCannons = null) {
    if (client.topics.has(topic)) return true;
    if (topic === 'cannons') {
      if (!changedCannons) {
        for (const sub of client.topics) if (sub.startsWith('cannons:')) return true;
        return false;
      }
      for (const name of changedCannons) {
        if (client.topics.has(`cannons:${name}`)) return true;
      }
    }
    return false;
  }

  function hasSubscribers(topic) {
    for (const client of clients) if (clientMatchesTopic(client, topic)) return true;
    return false;
  }

  function allSubscribedTopics() {
    const out = new Set();
    for (const client of clients) for (const t of client.topics) out.add(t);
    return [...out];
  }

  hub?.setSubscriberInspector(hasSubscribers, allSubscribedTopics);

  function remove(client, abrupt = false) {
    if (!clients.delete(client)) return;
    byStreamId.delete(client.streamId);
    if (abrupt) { client.stream.destroy(); client.reply.raw.destroy(); }
    else client.stream.end();
  }

  function write(client, event, data, id) {
    if (!clients.has(client)) return;
    const { stream, reply } = client;
    // Slow/disconnected tabs must not accumulate an unbounded server queue.
    if (stream.destroyed || reply.raw.destroyed || stream.readableLength + stream.writableLength + reply.raw.writableLength > 64 * 1024) {
      remove(client, true); return;
    }
    if (!stream.write(frame(event, data, id))) remove(client, true);
  }

  function authorized(client) {
    const actor = resolveActor(campus.db, client.req, { touch: false });
    if (actor && !actor.invalid && actor.user.id === client.userId) return true;
    write(client, 'auth', { reason: 'Anmeldung abgelaufen oder Zugriff widerrufen.' });
    remove(client);
    return false;
  }

  function revalidate() {
    for (const client of clients) authorized(client);
  }

  function flush() {
    batchTimer = null;
    if (closing || !pending.size) return;
    const topics = [...pending].sort();
    const changedCannons = pending.has('cannons') && !allCannons ? [...names].sort() : null;
    pending.clear(); names.clear(); allCannons = false;
    if (!clients.size) return;
    const id = `${epoch}:${++sequence}`;
    for (const client of clients) {
      const matched = topics.filter(t => clientMatchesTopic(client, t, changedCannons));
      if (!matched.length) continue;
      if (!authorized(client)) continue;
      const data = {
        topics: matched,
        ...(matched.includes('cannons') && changedCannons ? { cannons: changedCannons } : {}),
        ...(hub ? { revisions: hub.revisions(matched) } : {}),
      };
      write(client, 'change', data, id);
    }
  }

  function publish(topic, cannonName) {
    if (closing) return;
    if (!KNOWN_TOPICS.has(topic) && !PARAM_TOPIC_RE.test(topic)) return;
    hub?.bump(topic, cannonName);
    pending.add(topic);
    if (topic === 'cannons') {
      if (typeof cannonName === 'string' && /^[A-Za-z0-9_-]{1,40}$/.test(cannonName) && names.size < 128) names.add(cannonName);
      else allCannons = true;
    }
    if (!batchTimer) { batchTimer = setTimeout(flush, batchMs); batchTimer.unref(); }
  }

  function onHubPatch(patch) {
    if (closing || !clients.size) return;
    const id = `${epoch}:${++sequence}`;
    for (const client of clients) {
      if (!client.topics.has(patch.topic)) continue;
      if (!authorized(client)) continue;
      write(client, 'patch', patch, id);
    }
  }

  function onHubBump({ topic }) {
    if (closing || !clients.size) return;
    // Push-producer topics send 'patch' directly; also send lightweight 'change' for invalidation topics.
    if (['projects', 'atm-star', 'erebor.catalog', 'erebor.me-order', 'goldturm.ars', 'erebor.watercity'].includes(topic)) {
      pending.add(topic);
      if (!batchTimer) { batchTimer = setTimeout(flush, batchMs); batchTimer.unref(); }
    }
  }

  function campusChanged(topic) {
    publish(topic); publish('cannons'); publish('activity');
  }

  function checkPresence(seedOnly = false) {
    const seen = new Set();
    for (const row of campus.db.prepare('SELECT name, last_seen_at FROM cannons').all()) {
      const online = !!row.last_seen_at && Date.now() - Date.parse(row.last_seen_at) < ONLINE_MS;
      seen.add(row.name);
      if (!seedOnly && presence.has(row.name) && presence.get(row.name) !== online) publish('cannons', row.name);
      presence.set(row.name, online);
    }
    for (const name of presence.keys()) if (!seen.has(name)) presence.delete(name);
  }

  app.decorate('updates', { publish, revalidate });
  campus.events.on('change', campusChanged);
  hub?.events.on('patch', onHubPatch);
  hub?.events.on('bump', onHubBump);

  app.get('/api/events', { exposeHeadRoute: false }, async (req, reply) => {
    const actor = requireActor(req, 'read');
    if (closing) throw new HttpError(503, 'Server wird neu gestartet.');
    if (clients.size >= maxClients || [...clients].filter(c => c.userId === actor.user.id).length >= maxPerUser) {
      reply.header('Retry-After', '15');
      throw new HttpError(429, 'Zu viele offene Live-Verbindungen.');
    }
    const requested = parseTopics(req.query?.topics);
    if (requested !== null && requested.length === 0) {
      throw new HttpError(400, 'Keine gültigen Live-Themen angegeben.');
    }
    const topics = requested ?? LEGACY_TOPICS;
    if (clients.size === 0) checkPresence(true);

    const streamId = randomUUID();
    const stream = new PassThrough({ highWaterMark: 16 * 1024 });
    const client = { req, reply, stream, userId: actor.user.id, streamId, topics: new Set(topics) };
    clients.add(client);
    byStreamId.set(streamId, client);
    reply.raw.once('close', () => remove(client));
    stream.once('error', () => remove(client, true));
    reply.type('text/event-stream; charset=utf-8')
      .header('Cache-Control', 'private, no-cache, no-store, no-transform')
      .header('X-Accel-Buffering', 'no')
      .header('Vary', 'Cookie, Authorization');
    stream.write('retry: 3000\n\n');
    write(client, 'sync', {
      streamId,
      epoch,
      topics,
      revisions: hub ? hub.revisions(topics) : {},
      serverTime: Date.now(),
    }, `${epoch}:${sequence}`);

    for (const t of topics) hub?.wakeLivePoller(t);
    return reply.send(stream);
  });

  // Update subscribed topics on an active SSE stream without closing/reconnecting.
  app.put('/api/events/subscriptions', async (req, reply) => {
    const actor = requireActor(req, 'read');
    const b = req.body || {};
    const client = typeof b.streamId === 'string' ? byStreamId.get(b.streamId) : null;
    if (!client || client.userId !== actor.user.id) {
      throw new HttpError(404, 'Live-Verbindung nicht mehr aktiv.');
    }
    const topics = parseTopics(b.topics);
    if (!topics || !topics.length) throw new HttpError(400, 'Mindestens ein gültiges Thema angeben.');
    client.topics = new Set(topics);
    for (const t of topics) hub?.wakeLivePoller(t);
    reply.header('Cache-Control', 'private, no-store');
    return { ok: true, streamId: client.streamId, topics, revisions: hub ? hub.revisions(topics) : {} };
  });

  // Ultra-lightweight revision check (~200 bytes) for fallback polling when SSE is blocked.
  app.get('/api/sync/revisions', async (req, reply) => {
    requireActor(req, 'read');
    const topics = parseTopics(req.query?.topics);
    reply.header('Cache-Control', 'private, no-store');
    return { epoch, serverTime: Date.now(), revisions: hub ? hub.revisions(topics ?? undefined) : {} };
  });

  // Computer reports and browser actions notify only after their response has
  // committed. Reading an updated card does not publish another invalidation.
  app.addHook('onResponse', async (req, reply) => {
    if (closing || ['GET', 'HEAD', 'OPTIONS'].includes(req.method) || reply.statusCode < 200 || reply.statusCode >= 300) return;
    const route = req.routeOptions.url || '';
    if (route.startsWith('/api/cannons/')) {
      if (route.endsWith('/alignment/probe')) return;
      if (route.endsWith('/status') && req.statusUnchanged) return;
      const choicesChanged = route.endsWith('/transfer') || (route === '/api/cannons/:name' && (req.method === 'DELETE' || (req.method === 'PUT' && req.body?.blueprint !== undefined)));
      // Assigning/releasing a plan changes the available choices on every cannon.
      publish('cannons', choicesChanged ? undefined : req.params.name);
      if (route.endsWith('/transfer')) publish('cannons', req.body?.target);
      if (!route.endsWith('/status')) publish('activity');
    } else if (route === '/api/me/stock') {
      publish('stock');
    } else if (route.startsWith('/api/auth/') || route.startsWith('/api/tokens') || route.startsWith('/api/users') || route.startsWith('/api/invites')) {
      revalidate(); publish('activity');
    }
  });

  app.addHook('onReady', async () => {
    heartbeatTimer = setInterval(() => {
      if (closing || !clients.size) return;
      checkPresence();
      for (const client of clients) if (authorized(client)) write(client, 'heartbeat', { at: Date.now() });
    }, heartbeatMs);
    heartbeatTimer.unref();
  });

  // onClose runs after active requests finish, so streams must end in preClose.
  app.addHook('preClose', async () => {
    closing = true;
    clearInterval(heartbeatTimer); clearTimeout(batchTimer);
    campus.events.off('change', campusChanged);
    hub?.events.off('patch', onHubPatch);
    hub?.events.off('bump', onHubBump);
    pending.clear(); names.clear(); presence.clear();
    for (const client of clients) remove(client);
  });
}
