import { esc, stamp } from './format.js?v=20261207-atm10-v1';

let toastEl = null;
let toastTimer = null;

export function toast(message, { tone = 'info', err = false, duration = 3400 } = {}) {
  if (typeof document === 'undefined') return;
  if (!toastEl || !toastEl.isConnected) {
    toastEl = document.createElement('div');
    toastEl.className = 'c-toast';
    toastEl.setAttribute('role', 'status');
    toastEl.setAttribute('aria-live', 'polite');
    document.body.appendChild(toastEl);
  }
  const kind = err ? 'err' : tone === 'ok' ? 'ok' : tone === 'err' ? 'err' : '';
  toastEl.className = kind ? `c-toast c-toast--${kind}` : 'c-toast';
  toastEl.textContent = String(message ?? '');
  toastEl.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    if (toastEl) toastEl.hidden = true;
  }, duration);
}

export async function copyText(text, label = 'In Zwischenablage kopiert') {
  const value = String(text ?? '');
  try {
    await navigator.clipboard.writeText(value);
    if (label) toast(label, { tone: 'ok', duration: 2200 });
    return true;
  } catch {
    try {
      const ta = document.createElement('textarea');
      ta.value = value;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      if (ok && label) toast(label, { tone: 'ok', duration: 2200 });
      return ok;
    } catch {
      toast('Kopieren fehlgeschlagen.', { err: true });
      return false;
    }
  }
}

export function wireCopyButtons(root = document) {
  if (!root) return;
  root.addEventListener('click', async (event) => {
    const btn = event.target.closest?.('[data-copy]');
    if (!btn) return;
    const useAll = Boolean(event.shiftKey && btn.dataset.copyAll);
    const text = useAll ? btn.dataset.copyAll : btn.dataset.copy;
    const label = useAll ? `Koordinaten ${text} kopiert` : btn.dataset.copyLabel || 'Kopiert';
    const ok = await copyText(text, label);
    if (ok && btn.dataset.copyFeedback !== 'none') {
      const original = btn.textContent;
      btn.dataset.copied = 'true';
      if (btn.classList.contains('c-pre-copy')) {
        btn.textContent = 'Kopiert';
        setTimeout(() => {
          btn.textContent = original;
          delete btn.dataset.copied;
        }, 1600);
      }
    }
  });
}

export function renderCoords(coords, { copy = true, label = '' } = {}) {
  const list = Array.isArray(coords)
    ? coords
    : coords && typeof coords === 'object'
      ? [coords.x, coords.y, coords.z]
      : null;
  if (!list || list.length < 3 || list.slice(0, 3).some((n) => !Number.isFinite(Number(n)))) {
    return '<span class="c-mono muted">–</span>';
  }
  const [x, y, z] = list.slice(0, 3).map(Number);
  const axes = [
    ['X', x, 'x'],
    ['Y', y, 'y'],
    ['Z', z, 'z'],
  ];
  const full = `${x} ${y} ${z}`;
  return (
    `<span class="c-coords"${label ? ` aria-label="${esc(label)}"` : ''}>` +
    axes
      .map(([axis, val, key]) =>
        copy
          ? `<button type="button" class="c-coord-cell" data-copy="${esc(val)}" data-copy-label="${axis} ${esc(val)} kopiert" title="${axis} kopieren (Shift-Klick: alle X Y Z)" data-copy-all="${esc(full)}"><span class="c-coord-axis c-coord-axis--${key}">${axis}</span><span>${esc(val)}</span></button>`
          : `<span class="c-coord-cell"><span class="c-coord-axis c-coord-axis--${key}">${axis}</span><span>${esc(val)}</span></span>`,
      )
      .join('') +
    '</span>'
  );
}

export function renderProgress(segments, { size = 'md', label = '' } = {}) {
  const list = Array.isArray(segments) ? segments : [{ pct: Number(segments) || 0, tone: 'ok' }];
  const sizeCls = size === 'sm' ? ' c-progress--sm' : size === 'lg' ? ' c-progress--lg' : '';
  let used = 0;
  const bars = list
    .map((seg) => {
      const pct = Math.min(Math.max(0, 100 - used), Math.max(0, Number(seg?.pct) || 0));
      used += pct;
      if (pct <= 0) return '';
      const tone = seg?.tone || 'ok';
      return `<span class="c-progress-bar c-progress-bar--${esc(tone)}" style="width:${pct.toFixed(2)}%"></span>`;
    })
    .join('');
  return `<div class="c-progress${sizeCls}"${label ? ` role="progressbar" aria-label="${esc(label)}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(used)}"` : ' aria-hidden="true"'}>${bars}</div>`;
}

export function renderBadge(text, tone = 'neutral') {
  return `<span class="c-badge c-badge--${esc(tone)}">${esc(text)}</span>`;
}

export function renderSlot(contentHtml, { size = 'md', tone = '' } = {}) {
  const toneCls = tone ? ` c-slot--${esc(tone)}` : '';
  return `<span class="c-slot c-slot--${esc(size)}${toneCls}">${contentHtml}</span>`;
}

const EMPTY_CUBE_SVG =
  '<svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" d="M12 2.5L20.5 7.2v9.6L12 21.5 3.5 16.8V7.2L12 2.5zM3.5 7.2L12 12l8.5-4.8M12 12v9.5"/></svg>';

export function renderEmpty({ title = 'Keine Einträge', copy = '', actionHtml = '' } = {}) {
  return (
    `<div class="c-empty" role="status">` +
    `<span class="c-empty-icon">${EMPTY_CUBE_SVG}</span>` +
    `<p class="c-empty-title">${esc(title)}</p>` +
    (copy ? `<p class="c-empty-copy">${esc(copy)}</p>` : '') +
    (actionHtml ? `<div class="c-row">${actionHtml}</div>` : '') +
    `</div>`
  );
}

export function renderSkeleton(variant = 'card', count = 1) {
  const n = Math.max(1, Math.min(20, Number(count) || 1));
  return Array.from({ length: n }, () => `<span class="c-skeleton c-skeleton--${esc(variant)}" aria-hidden="true"></span>`).join('');
}

const MODE_LABELS = {
  sse: 'SSE LIVE',
  polling: 'POLL',
  connecting: 'SYNC …',
  paused: 'PAUSIERT',
  error: 'FEHLER',
};

/**
 * Updates a canonical `.c-sync-pill` (or legacy `.c-status-pill`) from `@perf-architect`'s `SyncState`.
 * Expected optional children: `.c-sync-mode`, `.c-sync-time`, `progress`, `button[data-refresh]`.
 */
export function updateSyncPill(el, state, { onRefresh, freshLabel, staleLabel, errorLabel } = {}) {
  if (!el || !state) return;
  const mode = state.error ? 'error' : state.mode || (state.connected ? 'sse' : 'polling');
  const phase = state.phase || 'idle';
  el.dataset.mode = mode;
  el.dataset.phase = phase;
  el.dataset.state =
    mode === 'error'
      ? 'error'
      : phase === 'refreshing' || mode === 'connecting'
        ? 'loading'
        : mode === 'paused'
          ? 'stale'
          : 'current';
  el.setAttribute('aria-busy', String(phase === 'refreshing'));

  const modeEl = el.querySelector('.c-sync-mode');
  if (modeEl) {
    modeEl.textContent =
      mode === 'error'
        ? errorLabel || MODE_LABELS.error
        : mode === 'paused'
          ? staleLabel || MODE_LABELS.paused
          : mode === 'sse' && freshLabel
            ? freshLabel
            : MODE_LABELS[mode] || 'LIVE';
  }

  const timeEl = el.querySelector('.c-sync-time');
  if (timeEl) {
    if (state.error) {
      timeEl.textContent = 'Neuversuch aktiv';
      timeEl.title = String(state.error);
    } else if (state.lastUpdatedAt) {
      timeEl.textContent = `Stand ${stamp(state.lastUpdatedAt)}`;
      timeEl.title = '';
    } else if (mode === 'polling' && Number.isFinite(state.remainingSeconds)) {
      timeEl.textContent = `${Math.max(0, Math.ceil(state.remainingSeconds))} s`;
    } else {
      timeEl.textContent = phase === 'refreshing' ? 'Lade …' : 'Bereit';
    }
  }

  const bar = el.querySelector('progress');
  if (bar && state.progress != null) {
    const max = Number(bar.max) || 1;
    bar.value = Math.max(0, Math.min(max, Number(state.progress) * max));
  }

  const btn = el.querySelector('[data-refresh], button');
  if (btn) {
    btn.disabled = phase === 'refreshing';
    if (onRefresh && !btn.dataset.syncWired) {
      btn.dataset.syncWired = '1';
      btn.addEventListener('click', () => onRefresh());
    }
  }
}
