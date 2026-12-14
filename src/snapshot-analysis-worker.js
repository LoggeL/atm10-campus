import { parentPort, workerData } from 'node:worker_threads';
import { readCatalogFile } from './project-catalog.js';
import { Campus } from './campus.js';
import { createMaterialEngine } from './api-materials.js';
import { buildBlueprintBinary } from './viewer-data.js';

const campus = new Campus(null, workerData);
const materials = createMaterialEngine(campus);
let overlapCache;

function compute({ kind, bps, snapshotId, ids, missing, options }) {
  // Drop older versions after a large edit session.
  if (campus.structures.size > 200) campus.structures.clear();
  switch (kind) {
    case 'catalog':
      return readCatalogFile(workerData.dataDir, options);
    case 'materials':
      return materials.aggregate(bps, { id: snapshotId });
    case 'binary':
      return buildBlueprintBinary(campus, bps, ids, snapshotId);
    case 'status': {
      const key = bps.map(b => b.current.id).join(',');
      if (overlapCache?.key !== key) overlapCache = { key, overlaps: campus.overlaps(bps) };
      const analyses = materials
        .byBase(bps)
        .filter(b => missing.has(b.current.id))
        .map(b => [b.current.id, JSON.stringify(campus.computeAnalysis(b.id, b.current, snapshotId))]);
      return { analyses, overlaps: overlapCache.overlaps };
    }
    default:
      throw new Error('Unbekannte Auswertung.');
  }
}

parentPort.on('message', job => {
  try {
    const result = compute(job);
    parentPort.postMessage({ key: job.key, result });
  } catch (error) {
    parentPort.postMessage({ key: job.key, error: error.message });
  }
});
