// HTTP caching, ETag/304 conditional responses, and zero-dependency gzip compression.
import { createHash } from 'node:crypto';
import { createGzip, gzipSync } from 'node:zlib';

const COMPRESSIBLE_RE = /(?:application\/json|application\/javascript|text\/|image\/svg\+xml|application\/xml)/i;

export function makeEtag(tagOrContent) {
  if (typeof tagOrContent === 'string' && tagOrContent.length <= 80 && /^[\w.:/@+-]+$/.test(tagOrContent)) {
    return `"${tagOrContent}"`;
  }
  const digest = createHash('sha1').update(typeof tagOrContent === 'string' || Buffer.isBuffer(tagOrContent) ? tagOrContent : JSON.stringify(tagOrContent)).digest('base64url');
  return `"${digest}"`;
}

export function etagMatches(ifNoneMatch, etag) {
  if (!ifNoneMatch || !etag) return false;
  const clean = s => s.trim().replace(/^W\//, '');
  const target = clean(etag);
  return String(ifNoneMatch).split(',').some(part => {
    const candidate = clean(part);
    return candidate === '*' || candidate === target;
  });
}

export function acceptsGzip(req) {
  return /\bgzip\b/i.test(req.headers?.['accept-encoding'] || '');
}

export function serializeCachedJson(value, etagKey, { compressThreshold = 1024, etagPrefix = '' } = {}) {
  const json = JSON.stringify(value);
  const etag = etagKey
    ? makeEtag(etagKey)
    : makeEtag((etagPrefix ? `${etagPrefix}:` : '') + createHash('sha1').update(json).digest('base64url').slice(0, 16));
  const gzip = Buffer.byteLength(json) >= compressThreshold ? gzipSync(json, { level: 6 }) : null;
  return { etag, json, gzip, value };
}

export function appendVary(reply, headerName) {
  const existing = reply.getHeader('vary');
  if (!existing) { reply.header('Vary', headerName); return; }
  const parts = String(existing).split(',').map(s => s.trim()).filter(Boolean);
  for (const name of headerName.split(',').map(s => s.trim()).filter(Boolean)) {
    if (!parts.some(p => p.toLowerCase() === name.toLowerCase())) parts.push(name);
  }
  reply.header('Vary', parts.join(', '));
}

export function sendCachedJson(req, reply, entry, { cacheControl = 'private, no-cache', compressThreshold = 1024 } = {}) {
  const resolved = entry && typeof entry.json === 'string'
    ? entry
    : serializeCachedJson(entry?.value ?? entry, entry?.etagKey, { compressThreshold });
  const etag = entry?.etag || resolved.etag;
  reply.header('ETag', etag);
  reply.header('Cache-Control', cacheControl);
  appendVary(reply, 'Accept-Encoding, Cookie, Authorization');
  if (etagMatches(req.headers['if-none-match'], etag)) {
    return reply.code(304).send();
  }
  reply.type('application/json; charset=utf-8');
  if (acceptsGzip(req) && resolved.gzip) {
    reply.header('Content-Encoding', 'gzip');
    return reply.send(resolved.gzip);
  }
  return reply.send(resolved.json);
}

// Fastify onSend hook: gzip compressible responses > threshold and set immutable caching for ?v= assets.
export function registerHttpOptimization(app, { threshold = 1024 } = {}) {
  app.addHook('onSend', async (req, reply, payload) => {
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('Referrer-Policy', 'same-origin');

    // Immutable long-lived cache for versioned static assets (?v=<token>).
    if (req.method === 'GET' && reply.statusCode === 200 && req.url.startsWith('/assets/') && /[?&]v=[0-9a-z-]+/i.test(req.url)) {
      const ct = String(reply.getHeader('content-type') || '');
      if (!ct.includes('text/html')) {
        reply.header('Cache-Control', 'public, max-age=31536000, immutable');
      }
    }

    if (reply.statusCode === 204 || reply.statusCode === 206 || reply.statusCode === 304 || req.method === 'HEAD') return payload;
    if (reply.getHeader('content-encoding')) return payload;
    if (!acceptsGzip(req)) return payload;

    const ct = String(reply.getHeader('content-type') || '');
    if (!ct || ct.includes('text/event-stream') || !COMPRESSIBLE_RE.test(ct)) return payload;

    if (payload && typeof payload.pipe === 'function') {
      const cl = Number(reply.getHeader('content-length'));
      if (Number.isFinite(cl) && cl > 0 && cl < threshold) return payload;
      const gz = createGzip({ level: 6 });
      payload.on('error', err => gz.destroy(err));
      reply.header('Content-Encoding', 'gzip');
      reply.removeHeader('content-length');
      appendVary(reply, 'Accept-Encoding');
      return payload.pipe(gz);
    }

    if (typeof payload !== 'string' && !Buffer.isBuffer(payload)) return payload;
    const byteLen = typeof payload === 'string' ? Buffer.byteLength(payload) : payload.length;
    if (byteLen < threshold) return payload;

    const compressed = gzipSync(payload, { level: 6 });
    if (compressed.length >= byteLen) return payload;
    reply.header('Content-Encoding', 'gzip');
    reply.removeHeader('content-length');
    appendVary(reply, 'Accept-Encoding');
    return compressed;
  });
}
