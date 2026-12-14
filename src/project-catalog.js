import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { makeEtag, serializeCachedJson } from './http-cache.js';

export function stoneSummary(row) {
  const r = JSON.parse(row.report_json);
  return {
    cannon: row.cannon,
    part: row.part,
    version: row.version,
    savedAt: row.saved_at,
    sha256: row.sha256,
    fileCount: r.files.length,
    blocks: r.blocks,
    empty: r.skipped.filter(s => s.reason === 'empty').length,
    unknown: r.skipped.filter(s => s.reason === 'unknown').length,
    capturedFrom: r.capturedFrom,
    capturedTo: r.capturedTo,
    sourceRegions: r.sourceRegions,
    files: r.files,
    skipped: r.skipped,
  };
}

export const architectureSummary = row => ({
  ...JSON.parse(row.report_json),
  savedAt: row.saved_at,
  sha256: row.sha256,
});

// Reuse a previous stone edition only if its geometry still matches this one.
export function priorStoneVersion(db, p) {
  const source = p.plan.stoneStart?.preparedBaseVersion;
  if (!Number.isSafeInteger(source) || source >= p.version) return null;
  const prior = db
    .prepare('SELECT plan_json FROM build_project_versions WHERE project_id=? AND version=?')
    .get(p.id, source);
  if (!prior) return null;
  const old = JSON.parse(prior.plan_json);
  return ['mountainFill', 'worldOrigin', 'rotationDegrees', 'cannonLayout'].every(
    k => JSON.stringify(old[k]) === JSON.stringify(p.plan[k])
  )
    ? source
    : null;
}

// Large reports sit beyond the ZIPs on SQLite overflow pages. Check all
// immutable package hashes via covering indexes before doing any full reads.
function stamp(db, { id, version, source, revision }) {
  if (revision != null) {
    return makeEtag(
      db
        .prepare(
          `SELECT package_id,sha256,saved_at FROM project_architecture_packages
      WHERE project_id=? AND base_version=? AND revision=? ORDER BY package_id`
        )
        .all(id, version, revision)
    );
  }
  const packages = db.prepare(`SELECT cannon,part,sha256,saved_at FROM project_stone_packages
    WHERE project_id=? AND version=? ORDER BY cannon,part`);
  return makeEtag([packages.all(id, version), source == null ? [] : packages.all(id, source)]);
}

function readCatalog(db, { id, version, source, revision, view }) {
  if (revision != null) {
    const rows = db
      .prepare(
        `SELECT report_json,saved_at,sha256 FROM project_architecture_packages
      WHERE project_id=? AND base_version=? AND revision=? ORDER BY package_id`
      )
      .all(id, version, revision);
    const packages = rows.map(architectureSummary);
    const meta = { project: id, baseVersion: version, revision };
    if (view === 'summary') {
      let built = 0,
        clear = 0;
      for (const p of packages)
        for (const file of p.files) {
          if (file.kind === 'build') built++;
          if (file.kind === 'clear') clear++;
        }
      return { ...meta, ids: packages.map(p => p.id), count: packages.length, built, clear };
    }
    if (view === 'watercity')
      return { ...meta, packages: packages.filter(p => p.group === 'E25' || p.group === 'E26') };
    return { ...meta, packages };
  }
  const rows = db.prepare(`SELECT version,cannon,part,sha256,report_json,saved_at FROM project_stone_packages
    WHERE project_id=? AND version=? ORDER BY cannon,part`);
  const current = rows.all(id, version);
  if (source != null) {
    const found = new Set(current.map(r => r.cannon + ':' + r.part));
    current.push(...rows.all(id, source).filter(r => !found.has(r.cannon + ':' + r.part)));
  }
  return { project: id, version, packages: current.map(stoneSummary) };
}

function serialize(db, options) {
  const { json, etag, gzip } = serializeCachedJson(readCatalog(db, options));
  return { json, etag, gzip };
}

export function readCatalogFile(dataDir, options) {
  const db = new DatabaseSync(join(dataDir, 'campus.sqlite'), { readOnly: true });
  try {
    db.exec('PRAGMA query_only=ON; PRAGMA busy_timeout=5000; BEGIN');
    return serialize(db, options);
  } finally {
    db.close();
  }
}

export async function publishedCatalog(campus, options) {
  const cache = (campus.publishedCatalogs ??= new Map());
  const key = JSON.stringify(options);
  const hash = stamp(campus.db, options);
  const cached = cache.get(key);
  if (cached?.hash === hash) return cached.entry;
  const entry = campus.jobs
    ? await campus.jobs.run('catalog', key + ':' + hash, [], { options })
    : serialize(campus.db, options);
  if (entry.gzip && !Buffer.isBuffer(entry.gzip))
    entry.gzip = Buffer.from(entry.gzip.buffer, entry.gzip.byteOffset, entry.gzip.byteLength);
  if (stamp(campus.db, options) === hash) {
    cache.set(key, { hash, entry });
    while (cache.size > 5) cache.delete(cache.keys().next().value);
  }
  return entry;
}
