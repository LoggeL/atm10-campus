import { Worker } from 'node:worker_threads';
import { HttpError } from './auth.js';

// Only immutable NBT versions, grid IDs and geometry cross the thread boundary.
// The HTTP process remains the only database writer. A single worker shares its
// parsed structures and bounded grid LRU across requests and scheduled captures.
export function snapshotJobs(dataDir) {
  let worker,
    closed = false;
  const pending = new Map();

  function failAll(error) {
    for (const { reject } of pending.values()) reject(error);
    pending.clear();
  }

  function start() {
    const thread = new Worker(new URL('./snapshot-analysis-worker.js', import.meta.url), {
      workerData: { dataDir },
      resourceLimits: { maxOldGenerationSizeMb: 1024 },
    });
    thread.on('message', ({ key, error, result }) => {
      if (worker !== thread) return;
      const job = pending.get(key);
      if (!job) return;
      pending.delete(key);
      if (error) job.reject(new Error(error));
      else job.resolve(result);
    });
    thread.once('error', error => {
      if (worker !== thread) return;
      worker = undefined;
      failAll(error);
    });
    thread.once('exit', code => {
      if (worker !== thread) return;
      worker = undefined;
      failAll(new Error('Auswertung beendet (' + code + ')'));
    });
    return thread;
  }

  return {
    run(kind, stamp, blueprints, options = {}) {
      if (closed) return Promise.reject(new Error('Auswertung wird beendet.'));
      const key = kind + ':' + stamp;
      if (pending.has(key)) return pending.get(key).promise;
      if (pending.size >= 16) return Promise.reject(new HttpError(503, 'Zu viele Auswertungen. Bitte kurz warten.'));
      worker ??= start();
      const bps = blueprints.map(({ id, current: { id: versionId, version, baseSnapshotId, origin } }) => ({
        id,
        current: { id: versionId, version, baseSnapshotId, origin },
      }));
      const job = Promise.withResolvers();
      worker.postMessage({ key, kind, bps, ...options });
      pending.set(key, job);
      return job.promise;
    },
    async close() {
      closed = true;
      const thread = worker;
      worker = undefined;
      failAll(new Error('Auswertung wird beendet.'));
      await thread?.terminate();
    },
  };
}
