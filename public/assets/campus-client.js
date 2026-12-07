export async function api(path, opts = {}) {
  const { etag, returnMeta = false, fetchImpl = globalThis.fetch, ...rest } = opts;
  const headers = { 'x-campus-csrf': '1', ...(rest.headers || {}) };
  if (etag) headers['if-none-match'] = etag;
  let body = rest.body;
  if (body && !(body instanceof Blob) && !(body instanceof ArrayBuffer) && typeof body !== 'string') {
    body = JSON.stringify(body);
    headers['content-type'] = 'application/json';
  }
  const read = !rest.method || rest.method === 'GET';
  const response = await fetchImpl(path, {
    ...rest,
    cache: rest.cache ?? 'no-store',
    headers,
    body,
    signal: rest.signal ?? (read && typeof AbortSignal?.timeout === 'function' ? AbortSignal.timeout(20000) : undefined),
  });
  if (response.status === 401) {
    if (typeof location !== 'undefined') location.assign('/login');
    throw Error('Anmeldung abgelaufen.');
  }
  if (response.status === 304) {
    const nextEtag = response.headers?.get?.('etag') || etag || null;
    return returnMeta ? { data: undefined, etag: nextEtag, notModified: true, status: 304 } : null;
  }
  const result = response.headers?.get?.('content-type')?.includes('json') ? await response.json() : null;
  if (!response.ok) {
    const error = Error(result?.error || response.statusText || 'HTTP ' + response.status);
    error.data = result;
    error.status = response.status;
    throw error;
  }
  if (returnMeta) {
    return { data: result, etag: response.headers?.get?.('etag') || null, notModified: false, status: response.status };
  }
  return result;
}

export function createEtagFetcher(fetchApi = api) {
  const cache = new Map();
  return {
    async get(path, opts = {}) {
      const prev = cache.get(path);
      const res = await fetchApi(path, {
        ...opts,
        method: 'GET',
        etag: opts.force ? undefined : prev?.etag,
        returnMeta: true,
      });
      if (res.notModified && prev) {
        return { data: prev.data, etag: res.etag || prev.etag, notModified: true };
      }
      if (res.etag) cache.set(path, { etag: res.etag, data: res.data });
      else cache.delete(path);
      return { data: res.data, etag: res.etag, notModified: false };
    },
    peek(path) {
      return cache.get(path)?.data;
    },
    invalidate(path) {
      if (path) cache.delete(path);
      else cache.clear();
    },
  };
}

export function linkStation(site) {
  if (!/^K(0[1-9]|[12][0-9]|3[0-7])$/.test(site)) return;
  const nav = document.querySelector('.campus-nav');
  if (!nav) return;
  const dash = nav.querySelector('[data-section="dashboard"]');
  if (dash) dash.href = '/erebor/dashboard?kanone=' + site;
  if (location.pathname !== '/app') {
    for (const key of ['overview', 'cannons']) {
      const link = nav.querySelector('[data-tab="' + key + '"]');
      if (link) link.href = '/app?project=erebor&kanone=' + site + '#' + key;
    }
  }
}

export async function copyText(text) {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text);
    return true;
  }
  return false;
}
