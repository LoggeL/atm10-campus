import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildServer } from '../src/server.js';

test('recurring catalog checks never traverse package ZIPs, including after a restart', async t => {
  const dataDir = mkdtempSync(join(tmpdir(), 'campus-stamps-'));
  t.after(() => rmSync(dataDir, { recursive: true, force: true }));
  for (let boot = 0; boot < 2; boot++) {
    const app = await buildServer({ dataDir, worldSources: {}, snapshotIntervalMin: 0 });
    const { db } = app.campus;
    try {
      for (const sql of [
        "SELECT count(*), coalesce(max(saved_at),''), coalesce(max(sha256),'') FROM project_architecture_packages WHERE project_id='erebor' AND base_version=12 AND revision=5",
        "SELECT count(*), coalesce(max(saved_at),'') FROM project_stone_packages WHERE project_id='erebor' AND cannon='K19'",
        'SELECT id,version FROM erebor_surface_parts WHERE v=12 AND r=7 ORDER BY id',
      ]) {
        const plan = db.prepare('EXPLAIN QUERY PLAN ' + sql).all().map(row => row.detail).join('; ');
        assert.match(plan, /USING COVERING INDEX idx_(architecture|stone|surface)_stamp/);
      }
    } finally {
      await app.close();
      db.close();
    }
  }
});
