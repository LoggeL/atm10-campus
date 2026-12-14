import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { buildServer } from '../src/server.js';
import { publishedCatalog, priorStoneVersion } from '../src/project-catalog.js';

async function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'campus-catalog-'));
  const app = await buildServer({
    dataDir: dir,
    port: 0,
    worldSources: {},
    contextOrigin: [0, 0, 0],
    contextSize: [16, 16, 16],
    publicUrl: 'http://test',
    cookieSecure: false,
    maxUploadBytes: 1024 * 1024,
    snapshotIntervalMin: 0,
    snapshotKeepRecent: 1,
  });
  const { db } = app.campus;
  t.after(async () => {
    await app.close();
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const plan = {
    worldOrigin: [2, 1, 3],
    rotationDegrees: 90,
    cannonLayout: { x: 1 },
    mountainFill: { revision: 1 },
    stoneStart: { preparedBaseVersion: 1 },
  };
  const project = { id: 'erebor', version: 2, plan };
  db.prepare('INSERT INTO build_projects VALUES(?,2,?,?,?)').run(project.id, JSON.stringify(plan), 'now', 'now');
  db.prepare('INSERT INTO build_project_versions VALUES(?,1,?,?,NULL)').run(project.id, JSON.stringify(plan), 'first');
  const arch = (id, group, revision = 5) => {
    const report = { id, group, files: [{ kind: 'clear' }, { kind: 'build', notes: 'one '.repeat(400) }] };
    db.prepare('INSERT INTO project_architecture_packages VALUES(?,2,?,?,?,zeroblob(131072),?,?,NULL)').run(
      project.id,
      revision,
      id,
      'sha-' + id,
      JSON.stringify(report),
      'now'
    );
  };
  const stone = (version, part) => {
    const report = {
      cannon: 'K01',
      files: [{ title: 'blocks' }],
      blocks: version * 10 + part,
      skipped: [{ reason: 'empty' }],
    };
    db.prepare('INSERT INTO project_stone_packages VALUES(?,?,?, ?,?,zeroblob(131072),?,?,NULL)').run(
      project.id,
      version,
      'K01',
      part,
      'sha-' + part,
      JSON.stringify(report),
      'now'
    );
  };
  return { campus: app.campus, project, arch, stone };
}

test('published reports are read on the worker, reused on cache hits, isolated by view and refreshed on changes', async t => {
  const { campus, arch } = await fixture(t);
  arch('west', 'E02');
  arch('bridge', 'E26');
  arch('water', 'E25');
  arch('old', 'E25', 4);
  const options = { id: 'erebor', version: 2, revision: 5 };
  const get = (view = 'all') => publishedCatalog(campus, { ...options, view });
  const [a, b] = await Promise.all([get(), get()]);
  assert.equal(a.etag, b.etag);
  assert.ok(Buffer.isBuffer(b.gzip));
  assert.equal(gunzipSync(b.gzip).toString(), b.json);
  assert.equal((await get()).json, (await publishedCatalog({ db: campus.db }, options)).json);
  assert.equal(JSON.parse(b.json).packages.length, 3);
  assert.equal(JSON.parse(b.json).packages[0].sha256, 'sha-bridge');
  assert.equal(await get(), b);
  assert.deepEqual(
    JSON.parse((await get('watercity')).json).packages.map(p => p.group),
    ['E26', 'E25']
  );
  const summary = JSON.parse((await get('summary')).json);
  assert.deepEqual(summary.ids, ['bridge', 'water', 'west']);
  assert.deepEqual([summary.count, summary.built, summary.clear], [3, 3, 3]);
  assert.equal(summary.packages, undefined);
  campus.db.prepare("UPDATE project_architecture_packages SET sha256='new hash' WHERE package_id='water'").run();
  const updated = await get();
  assert.notEqual(updated.etag, b.etag);
  assert.equal(JSON.parse(updated.json).packages[1].sha256, 'new hash');
  campus.db.prepare("DELETE FROM project_architecture_packages WHERE package_id='water'").run();
  assert.equal(JSON.parse((await get('watercity')).json).packages.length, 1);
});

test('stone fallback is matched by geometry and old parts disappear when the new version is published', async t => {
  const { campus, project, stone } = await fixture(t);
  const source = priorStoneVersion(campus.db, project);
  assert.equal(source, 1);
  assert.equal(priorStoneVersion(campus.db, { ...project, plan: { ...project.plan, rotationDegrees: 0 } }), null);
  stone(1, 1);
  stone(1, 2);
  stone(2, 1);
  const get = async () =>
    JSON.parse((await publishedCatalog(campus, { id: project.id, version: 2, source })).json).packages;
  assert.deepEqual(
    (await get()).map(p => [p.part, p.blocks, p.empty, p.fileCount]),
    [
      [1, 21, 1, 1],
      [2, 12, 1, 1],
    ]
  );
  stone(2, 2);
  assert.deepEqual(
    (await get()).map(p => [p.part, p.blocks, p.version]),
    [
      [1, 21, 2],
      [2, 22, 2],
    ]
  );
});
