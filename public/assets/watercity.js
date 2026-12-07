import { renderWatercity } from './watercity-view.js?v=20261207-atm10-v1';
import { createEtagFetcher } from './campus-client.js?v=20261207-atm10-v1';
import { connectLiveSync } from './live-updates.js?v=20261207-atm10-v1';
import { updateSyncPill } from './ui.js?v=20261207-atm10-v1';

// Shared home mounts the existing read-only fleet via event-driven SSE push + conditional ETag fallback.
export function mountWatercity({ fleet, status, button, syncEl = null, initial = null }) {
  const fetcher = createEtagFetcher();
  let data = initial;
  let failed = false;
  let lastHTML = '';
  let stopped = false;
  let expiryTimer = null;

  function scheduleExpiryCheck() {
    clearTimeout(expiryTimer);
    expiryTimer = null;
    if (!data || stopped) return;
    const now = Date.now();
    let nextBoundary = Infinity;
    for (const slot of data.slots || []) {
      const obsAt = slot.observation?.at;
      if (slot.observation?.fresh === true && Number.isFinite(obsAt)) {
        const staleAt = obsAt + 45_000;
        if (staleAt > now && staleAt < nextBoundary) nextBoundary = staleAt;
      }
      const lease = slot.assignment?.leaseExpires;
      if (Number.isFinite(lease) && lease > now && lease < nextBoundary) nextBoundary = lease;
    }
    for (const row of data.betrieb || []) {
      if (Number.isFinite(row.at)) {
        const staleAt = row.at + 90_000;
        if (staleAt > now && staleAt < nextBoundary) nextBoundary = staleAt;
      }
    }
    for (const g of data.groups || []) {
      const supAt = g.supply?.at;
      if (g.supply?.fresh === true && Number.isFinite(supAt)) {
        const staleAt = supAt + 45_000;
        if (staleAt > now && staleAt < nextBoundary) nextBoundary = staleAt;
      }
    }
    if (Number.isFinite(nextBoundary)) {
      const wait = Math.min(600_000, Math.max(250, nextBoundary - now + 250));
      expiryTimer = setTimeout(() => {
        expiryTimer = null;
        render();
      }, wait);
    }
  }

  function render() {
    if (!data || stopped || !fleet) return;
    const open = new Set([...fleet.querySelectorAll('details[open]')].map((e) => e.dataset.preserve));
    const html = renderWatercity(data, { failed });
    if (html !== lastHTML) {
      fleet.innerHTML = html;
      lastHTML = html;
      for (const detail of fleet.querySelectorAll('details')) {
        detail.open = open.has(detail.dataset.preserve);
      }
    }
    scheduleExpiryCheck();
  }

  function applyPayload(result) {
    if (!result || !Array.isArray(result.slots) || !Array.isArray(result.groups)) {
      throw Error('Ungültiger Statusbericht.');
    }
    if (stopped) return false;
    data = result;
    failed = false;
    if (status) {
      status.textContent =
        'Live-Updates per Server-Event · native Messzeit steht an jeder Kanone. Keine Ablaufverlängerung.';
    }
    render();
    return true;
  }

  async function fetchSnapshot(reason) {
    try {
      const res = await fetcher.get('/api/projects/erebor/wasserstadt', { force: reason === 'manual' });
      if (res.notModified && data) {
        failed = false;
        render();
        return true;
      }
      return applyPayload(res.data);
    } catch (error) {
      if (stopped) return false;
      failed = true;
      if (status) {
        status.textContent =
          (error?.message || 'Statusabruf fehlgeschlagen.') +
          ' Aktueller Zustand unbekannt; vorhandene Zähler sind nur letzte Beobachtungen.';
      }
      render();
      throw error;
    }
  }

  const sync = connectLiveSync({
    topics: ['erebor.watercity'],
    fetchSnapshot,
    fallbackIntervalMs: 30_000,
    immediate: !initial,
    onPatch(msg) {
      if (msg?.topic === 'erebor.watercity' && msg.data) {
        return applyPayload(msg.data);
      }
      return true;
    },
    onState(state) {
      if (syncEl) {
        updateSyncPill(syncEl, state, {
          freshLabel: 'SSE LIVE',
          staleLabel: 'PAUSIERT',
          errorLabel: 'OFFLINE',
        });
      }
    },
    onAuthError() {
      location.assign('/login');
    },
  });

  const onRefresh = () => sync.refreshNow('manual');
  button?.addEventListener('click', onRefresh);

  if (initial) {
    applyPayload(initial);
  }

  return () => {
    stopped = true;
    clearTimeout(expiryTimer);
    sync.close();
    button?.removeEventListener('click', onRefresh);
  };
}
