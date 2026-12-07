import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gunzipSync } from 'node:zlib';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildServer } from '../src/server.js';
import { createApiToken } from '../src/auth.js';
import { atmStarStockRequest } from '../src/atm-star.js';
import { makeEtag, etagMatches, acceptsGzip, serializeCachedJson } from '../src/http-cache.js';
import { api, createEtagFetcher } from '../public/assets/campus-client.js';
import { writeWorld, structureNbt } from './helpers.js';

async function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'campus-http-cache-'));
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
    bootstrapInvite: 'cache-bootstrap-123',
    publicUrl: 'http://test',
    cookieSecure: false,
    maxUploadBytes: 16 * 1024 * 1024,
  });
  const reg = await app.inject({
    method: 'POST',
    url: '/api/auth/register',
    payload: { code: 'cache-bootstrap-123', username: 'cacheuser', password: 'cache-password-123' },
  });
  assert.equal(reg.statusCode, 200, reg.body);
  const session = reg.cookies.find(c => c.name === 'campus_session').value;
  const headers = { cookie: 'campus_session=' + session, 'x-campus-csrf': '1' };
  const user = reg.json().user;
  const station = createApiToken(app.campus.db, user.id, 'station-1', 'station').token;
  t.after(async () => {
    await app.close();
    app.campus.db.close();
    rmSync(dir, { recursive: true, force: true });
  });
  return { app, headers, station };
}

test('http-cache primitives compute weak ETags, match lists, and gzip large payloads', () => {
  const small = serializeCachedJson({ ok: true }, null, { etagPrefix: 'small' });
  assert.equal(small.gzip, null, 'payloads below 1 KB skip gzip overhead');
  assert.match(small.etag, /^"small:[A-Za-z0-9_-]+"$/);

  const big = serializeCachedJson({ items: Array.from({ length: 200 }, (_, i) => ({ id: 'item_' + i, count: i })) });
  assert.ok(Buffer.isBuffer(big.gzip));
  assert.ok(big.gzip.length < big.json.length / 3);
  assert.deepEqual(JSON.parse(gunzipSync(big.gzip).toString('utf8')), big.value);

  const tag = makeEtag('hello world');
  assert.equal(etagMatches(tag, tag), true);
  assert.equal(etagMatches(`W/"other", ${tag}`, tag), true);
  assert.equal(etagMatches(tag.replace(/^W\//, ''), tag), true);
  assert.equal(etagMatches('*', tag), true);
  assert.equal(etagMatches('W/"different"', tag), false);
  assert.equal(acceptsGzip({ headers: { 'accept-encoding': 'br, gzip, deflate' } }), true);
  assert.equal(acceptsGzip({ headers: { 'accept-encoding': 'identity' } }), false);
});

test('/api/atm-star returns ETag, preserves no-store, compresses via gzip, and returns 304 until stock changes', async t => {
  const { app, headers, station } = await fixture(t);

  const first = await app.inject({ url: '/api/atm-star', headers: { ...headers, 'accept-encoding': 'gzip' } });
  assert.equal(first.statusCode, 200);
  assert.match(first.headers['cache-control'], /private.*no-store/);
  assert.equal(first.headers['content-encoding'], 'gzip');
  assert.ok(first.headers.etag, 'ETag header must be present');
  const decoded = JSON.parse(gunzipSync(first.rawPayload).toString('utf8'));
  assert.equal(decoded.remainingStars, 18);
  assert.ok(first.rawPayload.length < JSON.stringify(decoded).length / 4, 'gzip should cut ATM Star JSON dramatically');

  const notMod = await app.inject({
    url: '/api/atm-star',
    headers: { ...headers, 'if-none-match': first.headers.etag },
  });
  assert.equal(notMod.statusCode, 304);
  assert.equal(notMod.rawPayload.length, 0);

  const counts = Object.fromEntries(atmStarStockRequest.rules.map(({ key }) => [key, 0]));
  counts['allthetweaks:atm_star'] = 2;
  counts['minecraft:nether_star'] = 42;
  const post = await app.inject({
    method: 'POST',
    url: '/api/me/stock',
    headers: { authorization: 'Bearer ' + station },
    payload: {
      source: 'erebor-K02',
      items: {},
      atmStar: {
        revision: atmStarStockRequest.revision,
        counts,
      },
    },
  });
  assert.equal(post.statusCode, 200, post.body);

  const updated = await app.inject({
    url: '/api/atm-star',
    headers: { ...headers, 'if-none-match': first.headers.etag },
  });
  assert.equal(updated.statusCode, 200, 'new ATM Star stock must invalidate ETag');
  assert.notEqual(updated.headers.etag, first.headers.etag);
  assert.equal(updated.json().remainingStars, 16);
});

test('/api/projects, /api/status, /api/blueprints support ETag + 304 and versioned assets are immutable + gzipped', async t => {
  const { app, headers } = await fixture(t);

  // Create a blueprint and project so responses are non-empty.
  app.campus.saveVersion({
    fileName: 'tower.nbt',
    origin: [0, 0, 0],
    bytes: structureNbt([2, 2, 2], [{ pos: [0, 0, 0], name: 'minecraft:stone' }]),
    via: 'api',
  });
  const projPut = await app.inject({
    method: 'PUT',
    url: '/api/projects/demo',
    headers,
    payload: {
      baseVersion: 0,
      plan: {
        title: 'Demo Projekt',
        summary: 'Testprojekt für json_extract',
        status: 'existing',
        kind: 'blueprint_collection',
        worldOrigin: null,
        blueprintIds: ['tower'],
        largeBlob: 'x'.repeat(2048),
      },
    },
  });
  assert.equal(projPut.statusCode, 200, projPut.body);

  const projList = await app.inject({ url: '/api/projects', headers });
  assert.equal(projList.statusCode, 200);
  const rows = projList.json();
  assert.equal(rows.length, 1);
  assert.equal(rows[0].title, 'Demo Projekt');
  assert.equal(rows[0].blueprintCount, 1);
  assert.equal(rows[0].largeBlob, undefined, 'GET /api/projects must not return full plan_json blob');
  assert.ok(projList.headers.etag);
  const proj304 = await app.inject({ url: '/api/projects', headers: { ...headers, 'if-none-match': projList.headers.etag } });
  assert.equal(proj304.statusCode, 304);

  const status1 = await app.inject({ url: '/api/status', headers });
  assert.equal(status1.statusCode, 200);
  assert.ok(status1.headers.etag);
  assert.equal((await app.inject({ url: '/api/status', headers: { ...headers, 'if-none-match': status1.headers.etag } })).statusCode, 304);

  const bp1 = await app.inject({ url: '/api/blueprints', headers });
  assert.equal(bp1.statusCode, 200);
  assert.ok(bp1.headers.etag);
  assert.equal((await app.inject({ url: '/api/blueprints', headers: { ...headers, 'if-none-match': bp1.headers.etag } })).statusCode, 304);

  // Versioned JS asset receives immutable cache header + gzip.
  const asset = await app.inject({
    url: '/assets/live-updates.js?v=20261207-atm10-v1',
    headers: { 'accept-encoding': 'gzip' },
  });
  assert.equal(asset.statusCode, 200);
  assert.equal(asset.headers['cache-control'], 'public, max-age=31536000, immutable');
  assert.equal(asset.headers['content-encoding'], 'gzip');
  assert.match(gunzipSync(asset.rawPayload).toString('utf8'), /export function connectLiveSync/);

  // HTML page keeps no-store.
  const login = await app.inject({ url: '/login' });
  assert.equal(login.statusCode, 200);
  assert.match(login.headers['cache-control'], /no-store/);
});

test('campus-client api() and createEtagFetcher() send If-None-Match and reuse cached payloads on 304', async () => {
  const seenHeaders = [];
  let version = 1;
  const fetchImpl = async (path, opts) => {
    seenHeaders.push(opts.headers);
    const etag = `W/"v${version}"`;
    if (opts.headers['if-none-match'] === etag) {
      return { status: 304, ok: false, headers: new Headers({ etag }) };
    }
    return {
      status: 200,
      ok: true,
      headers: new Headers({ 'content-type': 'application/json', etag }),
      async json() { return { path, version }; },
    };
  };

  const direct = await api('/api/demo', { fetchImpl, returnMeta: true });
  assert.deepEqual(direct, { data: { path: '/api/demo', version: 1 }, etag: 'W/"v1"', notModified: false, status: 200 });
  const direct304 = await api('/api/demo', { fetchImpl, etag: direct.etag, returnMeta: true });
  assert.deepEqual(direct304, { data: undefined, etag: 'W/"v1"', notModified: true, status: 304 });

  const fetcher = createEtagFetcher((p, o) => api(p, { ...o, fetchImpl }));
  const r1 = await fetcher.get('/api/status');
  assert.equal(r1.notModified, false);
  assert.equal(r1.data.version, 1);
  const r2 = await fetcher.get('/api/status');
  assert.equal(r2.notModified, true);
  assert.equal(r2.data.version, 1);
  assert.equal(seenHeaders.at(-1)['if-none-match'], 'W/"v1"');

  version = 2;
  const r3 = await fetcher.get('/api/status');
  assert.equal(r3.notModified, false);
  assert.equal(r3.data.version, 2);
});
