// Debounced fs.watch for Minecraft Anvil region saves (WORLD_DIR/region/*.mca).
// Gracefully degrades to no-op if the directory does not exist or fs.watch is unavailable.
import { watch, existsSync } from 'node:fs';
import { join } from 'node:path';

const REGION_FILE_RE = /^r\.-?\d+\.-?\d+\.mca$/;

export function createWorldWatcher(worldDir, { debounceMs = 5000, onSave = () => {} } = {}) {
  if (!worldDir) return { active: false, close() {} };
  const regionDir = join(worldDir, 'region');
  if (!existsSync(regionDir)) return { active: false, close() {} };

  let watcher = null;
  let timer = null;
  let closed = false;
  const changed = new Set();

  function flush() {
    timer = null;
    if (closed || !changed.size) return;
    const files = [...changed].sort();
    changed.clear();
    try { onSave({ files, at: Date.now() }); } catch { /* Listener errors must never crash watcher. */ }
  }

  try {
    watcher = watch(regionDir, { persistent: false }, (_eventType, filename) => {
      if (closed) return;
      if (filename && !REGION_FILE_RE.test(String(filename))) return;
      changed.add(filename ? String(filename) : '*');
      if (timer) clearTimeout(timer);
      timer = setTimeout(flush, debounceMs);
      timer.unref();
    });
    watcher.on('error', () => {
      // Container bind-mounts or rotated folders can emit errors; stop watching cleanly.
      close();
    });
  } catch {
    watcher = null;
  }

  function close() {
    closed = true;
    if (timer) { clearTimeout(timer); timer = null; }
    changed.clear();
    if (watcher) {
      try { watcher.close(); } catch { /* ignore */ }
      watcher = null;
    }
  }

  return { active: watcher !== null, close };
}
