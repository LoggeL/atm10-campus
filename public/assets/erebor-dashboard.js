import {
  states,
  borrowed,
  freshFleet,
  workloadDetails,
  stationCounts,
  slotDetail,
  forecastView,
  landscapePanel,
  taskProgressCell,
} from './erebor-progress-view.js?v=20261207-atm10-v1';
import { esc, fmt, formatBerlinTime } from './format.js?v=20261207-atm10-v1';
import { createEtagFetcher, linkStation } from './campus-client.js?v=20261207-atm10-v1';
import { connectLiveSync } from './live-updates.js?v=20261207-atm10-v1';
import { updateSyncPill } from './ui.js?v=20261207-atm10-v1';

const el = (id) => document.getElementById(id);
const fetcher = createEtagFetcher();

const LEGEND_ITEMS = [
  ['placing', 'Baut / hebt aus'],
  ['waiting', 'Sucht / wartet'],
  ['handover', 'Planwechsel'],
  ['idle', 'Frei'],
  ['unverified', 'Ungeprüft'],
  ['unknown', 'Kein Signal'],
];

function percent(done, total) {
  if (!(total > 0)) return '–';
  const value = (100 * done) / total;
  if (value > 0 && value < 0.1) return '&lt; 0,1 %';
  if (value > 99.9 && value < 100) return '&gt; 99,9 %';
  return fmt(Math.round(value * 10) / 10) + ' %';
}

function progressTrack(done, total, active = 0) {
  if (!(total > 0)) return '';
  const donePct = Math.min(100, Math.max(0, (100 * (done || 0)) / total));
  const activePct = Math.min(100 - donePct, Math.max(0, (100 * (active || 0)) / total));
  return (
    '<div class="c-progress c-progress--lg" aria-hidden="true">' +
    '<span class="c-progress-bar c-progress-bar--ok" style="width:' +
    donePct.toFixed(2) +
    '%"></span>' +
    (activePct > 0
      ? '<span class="c-progress-bar c-progress-bar--gold" style="width:' + activePct.toFixed(2) + '%"></span>'
      : '') +
    '</div>'
  );
}

let data = null;
let selected = new URL(location.href).searchParams.get('kanone') || 'K01';
let showedFresh = false;
let lastError = null;
let lastSyncState = null;
let staleTimer = null;

function scheduleStaleCheck() {
  clearTimeout(staleTimer);
  staleTimer = null;
  if (!data || !Number.isFinite(data.telemetryAt)) return;
  const remaining = 45_000 - (Date.now() - data.telemetryAt);
  if (remaining <= 0) return;
  staleTimer = setTimeout(() => {
    staleTimer = null;
    if (showedFresh && data && Date.now() - data.telemetryAt >= 45_000) renderFleetAndSummary();
  }, remaining + 250);
}

function syncStatusUi(syncState = lastSyncState) {
  lastSyncState = syncState;
  const pill = el('status-pill');
  if (!pill) return;
  if (syncState) {
    updateSyncPill(pill, {
      ...syncState,
      error: lastError || syncState.error || null,
    }, {
      freshLabel: 'SSE LIVE',
      staleLabel: 'PAUSIERT',
      errorLabel: 'OFFLINE',
    });
  }
  const stampEl = el('stamp');
  if (stampEl && !lastError && !syncState?.error && data?.capturedAt) {
    stampEl.textContent = 'Stand ' + formatBerlinTime(data.capturedAt) + ' (Berlin)';
  }
  if (!lastError && data && !showedFresh && pill.dataset.mode !== 'error') {
    pill.dataset.state = 'stale';
  }
}

function renderSummary(fleet) {
  const overall = data.overall;
  const done = overall?.done;
  const total = overall?.total;
  const working = fleet.filter((r) => r.state === 'placing').length;
  const clearing = fleet.filter((r) => r.state === 'clearing').length;
  const known = fleet.filter((r) => r.state !== 'unknown').length;
  const transfers = fleet.filter(borrowed).length;
  const throughput = data.throughput;
  const fleetBadge =
    known > 0 && showedFresh
      ? '<span class="c-badge c-badge--ok"><span class="c-led c-led--ok c-led--pulse" aria-hidden="true"></span>Live · ' +
        fmt(known) +
        ' Signale</span>'
      : '<span class="c-badge c-badge--neutral">Ohne Weltmeldung</span>';
  const balanceText = data.balance?.enabled
    ? data.balance.plannedAt
      ? 'Lastverteilung ' + formatBerlinTime(data.balance.plannedAt) + ' Uhr'
      : 'Lastverteilung aktiv'
    : 'Massiv-Vergabe pausiert';

  el('summary').innerHTML =
    '<article class="c-panel c-panel--gold c-panel--bracket dash-hero-card">' +
    '<div class="dash-card-head"><h3>Erebor gesamt</h3><span class="c-badge c-badge--gold">' +
    fmt(done) +
    ' / ' +
    fmt(total) +
    '</span></div>' +
    '<div class="dash-metric-line"><strong class="dash-big">' +
    percent(done, total) +
    '</strong><span class="dash-unit">veröffentlichte Bauaufgaben</span></div>' +
    progressTrack(done, total, overall?.inProgress) +
    '<div class="dash-facts">' +
    '<span><b>' +
    fmt(done) +
    '</b> erledigt</span>' +
    '<span><b>' +
    fmt(overall?.inProgress) +
    '</b> zugewiesen</span>' +
    '<span><b>' +
    fmt(overall?.open) +
    '</b> offen</span>' +
    '</div>' +
    '<p class="dash-meta">Bergfüllung, Urnen, Aushub, Architektur und Bergaußenhaut.</p>' +
    '</article>' +
    '<article class="c-panel c-panel--fluix dash-hero-card">' +
    '<div class="dash-card-head"><h3>Kanonen im Einsatz</h3>' +
    fleetBadge +
    '</div>' +
    '<div class="dash-metric-line"><strong class="dash-big">' +
    (known ? fmt(working + clearing) : '–') +
    '</strong><span class="dash-unit">von ' +
    fmt(fleet.length) +
    ' Kanonen aktiv</span></div>' +
    '<div class="dash-facts">' +
    (known
      ? '<span><b>' + fmt(working) + '</b> bauen</span><span><b>' + fmt(clearing) + '</b> heben aus</span>'
      : '') +
    '<span><b>' +
    fmt(transfers) +
    '</b> Übernahmen</span>' +
    (showedFresh && throughput?.covered
      ? '<span><b>' +
        fmt(Math.round(throughput.blocksPerSecond)) +
        '</b> Blöcke/s (' +
        fmt(throughput.covered) +
        '/' +
        fmt(throughput.assigned) +
        ')</span>'
      : '') +
    '</div>' +
    '<p class="dash-meta">' +
    (known ? fmt(known) + ' mit Signal' : 'Weltmeldung ausstehend') +
    ' · ' +
    balanceText +
    '</p>' +
    '</article>';
}

function renderTasks() {
  const f = data.filling;
  const rows = [
    ['Festgestein ersetzen', f?.solid],
    ['Hohlräume füllen', f?.cavity],
    ['Urnen automatisch ersetzen', f?.urn],
    ...(f?.manual?.total ? [['Geschützte Sonderziele', f.manual]] : []),
    ['Cleanstone-Katalog', data.stages?.stone],
    ['Aushub', data.overall?.architecture?.clear],
    ['Architektur bauen', data.overall?.architecture?.build],
    [
      '<a href="/app?project=erebor&amp;surface=1#overview">Bergaußenhaut</a><span class="task-sub">Erde, Gras, Wald, Fels &amp; Schnee</span>',
      data.surface?.task,
    ],
  ];
  el('tasks').innerHTML = rows
    .map(([name, row]) => {
      const assignedClass = row?.inProgress > 0 ? 'num c-mono dash-in-progress' : 'num c-mono';
      return (
        '<tr><th scope="row">' +
        name +
        '</th><td class="num">' +
        taskProgressCell(row) +
        '</td><td class="' +
        assignedClass +
        '">' +
        fmt(row?.inProgress) +
        '</td><td class="num c-mono">' +
        fmt(row?.open) +
        '</td></tr>'
      );
    })
    .join('');
}

function stationMatches(site, rows, filter, query) {
  if (query) {
    const q = query.toLowerCase();
    const hit =
      site.toLowerCase().includes(q) ||
      rows.some(
        (r) =>
          (r.file || '').toLowerCase().includes(q) ||
          (r.tile || '').toLowerCase().includes(q) ||
          (r.home || '').toLowerCase().includes(q) ||
          (site + r.slot).toLowerCase().includes(q),
      );
    if (!hit) return false;
  }
  if (filter === 'borrowed') return rows.some(borrowed);
  if (filter === 'placing') return rows.some((r) => r.state === 'placing' || r.state === 'clearing');
  if (filter === 'waiting') return rows.some((r) => ['waiting', 'searching', 'handover'].includes(r.state));
  if (filter === 'unknown') return rows.some((r) => ['unknown', 'unverified'].includes(r.state));
  return filter === 'all' || rows.some((r) => r.state === filter);
}

function syncLegendActive() {
  const current = el('filter')?.value || 'all';
  for (const btn of el('legend')?.querySelectorAll('[data-filter]') || []) {
    btn.setAttribute('aria-pressed', String(btn.dataset.filter === current));
  }
}

function renderFleet(fleet) {
  const groups = new Map();
  for (const row of fleet) {
    if (!groups.has(row.site)) groups.set(row.site, []);
    groups.get(row.site).push(row);
  }
  const filterValue = el('filter').value;
  const searchQuery = (el('fleet-search')?.value || '').trim();
  const visible = [...groups].filter(([site, rows]) => stationMatches(site, rows, filterValue, searchQuery));
  syncLegendActive();

  const countBadge = el('fleet-count');
  if (countBadge) {
    countBadge.hidden = groups.size === 0;
    countBadge.textContent =
      visible.length === groups.size
        ? fmt(groups.size) + ' Stationen'
        : fmt(visible.length) + ' / ' + fmt(groups.size) + ' Stationen';
  }
  if (!visible.some(([site]) => site === selected)) selected = visible[0]?.[0] ?? '';
  const focused = document.activeElement?.dataset.site;

  el('fleet').innerHTML = visible
    .map(([site, rows]) => {
      const label = site + ', ' + rows.map((r) => r.slot + ' ' + states[r.state]).join(', ');
      const hasActive = rows.some((r) => r.state === 'placing' || r.state === 'clearing');
      const hasBorrow = rows.some(borrowed);
      return (
        '<button type="button" class="station" data-site="' +
        esc(site) +
        '" data-active="' +
        hasActive +
        '" aria-label="' +
        esc(label) +
        '" aria-pressed="' +
        (selected === site) +
        '"><span class="station-head"><b>' +
        esc(site) +
        '</b>' +
        (hasBorrow ? '<span class="station-borrow-mark" title="Übernimmt Nachbarauftrag"></span>' : '') +
        '</span><span class="chips">' +
        rows
          .map((r) => '<span class="chip ' + r.state + '" title="' + states[r.state] + '">' + esc(r.slot) + '</span>')
          .join('') +
        '</span></button>'
      );
    })
    .join('');

  if (focused) [...el('fleet').children].find((b) => b.dataset.site === focused)?.focus({ preventScroll: true });
  linkStation(selected);
  el('empty').hidden = visible.length > 0;
  el('detail').hidden = !selected;

  const expanded = el('detail').dataset.site === selected && el('detail').querySelector('details')?.open;
  el('detail').dataset.site = selected;
  if (selected) {
    const selectedRows = groups.get(selected);
    const slotsHtml = selectedRows.map((row) => slotDetail(row, showedFresh ? data.throughput : null)).join('');
    const extraInstaller =
      selected === 'K09'
        ? '<a class="c-btn c-btn--ghost c-btn--sm" download href="/assets/erebor-k09-ausbau.zip">Installer K09 Nord/Süd</a>'
        : selectedRows.some((r) => r.slot === 'I')
          ? '<a class="c-btn c-btn--ghost c-btn--sm" download href="/assets/erebor-ausbau-18.zip">Sammelinstaller (18)</a>'
          : '';
    el('detail').innerHTML =
      '<div class="detail-head"><h3>Station ' +
      esc(selected) +
      '</h3><span class="c-badge c-badge--neutral c-mono">' +
      selectedRows.map((r) => esc(r.slot)).join(' / ') +
      '</span></div>' +
      '<div class="slot-list">' +
      slotsHtml +
      '</div>' +
      stationCounts(data.stations?.[selected]) +
      '<div class="detail-actions">' +
      '<a class="c-btn c-btn--primary c-btn--chamfer c-btn--sm" href="/app?project=erebor&amp;kanone=' +
      esc(selected) +
      '#overview">Bauaufträge ' +
      esc(selected) +
      '</a>' +
      '<a class="c-btn c-btn--tech c-btn--sm" href="/app?project=erebor&amp;kanone=' +
      esc(selected) +
      '#cannons">Steuerung</a>' +
      extraInstaller +
      '</div>';
  }
  if (expanded && selected) {
    const detailsEl = el('detail').querySelector('details');
    if (detailsEl) detailsEl.open = true;
  }
}

function renderFleetAndSummary() {
  if (!data) return;
  const { fresh, rows: fleet } = freshFleet(data);
  showedFresh = fresh;
  renderSummary(fleet);
  renderFleet(fleet);
  scheduleStaleCheck();
  syncStatusUi();
}

function applyPayload(payload) {
  if (!payload) return false;
  data = payload;
  lastError = null;
  el('error').hidden = true;
  el('forecast').innerHTML = forecastView(data.forecast);
  renderTasks();
  el('landscape').innerHTML =
    landscapePanel(data.surface) +
    (data.landscapeAutomationEnabled === false
      ? '<p class="dash-meta">Für den automatischen Landschaftsbau fehlt die Homebox-Erweiterung. <a download href="/assets/erebor-baufolge.py">Installer für Logge</a></p>'
      : '');
  const manual = data.filling?.manual;
  el('quantities').innerHTML =
    workloadDetails(data.massif, data.unassignedMassif) +
    (manual?.open
      ? '<p>' +
        fmt(manual.open) +
        ' offene Sonderpläne für sonstige Block-Entities. <a href="/api/projects/erebor/stone/massif/plans?special=1">Ziele ansehen</a></p>'
      : '');
  renderFleetAndSummary();
  return true;
}

async function fetchSnapshot(reason) {
  try {
    const res = await fetcher.get('/api/projects/erebor/dashboard', { force: reason === 'manual' });
    if (res.notModified && data) {
      lastError = null;
      el('error').hidden = true;
      renderFleetAndSummary();
      return true;
    }
    return applyPayload(res.data);
  } catch (error) {
    lastError = error.message;
    el('forecast').innerHTML = forecastView({ state: 'offline' });
    if (data) {
      data.telemetryAt = null;
      renderFleetAndSummary();
    }
    el('error').textContent = 'Projektstand konnte nicht aktualisiert werden (' + error.message + ').';
    el('error').hidden = false;
    syncStatusUi();
    throw error;
  }
}

el('legend').innerHTML = LEGEND_ITEMS.map(
  ([kind, label]) =>
    '<button type="button" class="legend-item" data-filter="' +
    kind +
    '" aria-pressed="false"><i class="dot ' +
    kind +
    '" aria-hidden="true"></i>' +
    label +
    '</button>',
).join('');

el('legend').addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-filter]');
  if (!btn) return;
  const next = el('filter').value === btn.dataset.filter ? 'all' : btn.dataset.filter;
  el('filter').value = next;
  renderFleetAndSummary();
});

el('fleet').addEventListener('click', (e) => {
  const button = e.target.closest('button[data-site]');
  if (!button) return;
  selected = button.dataset.site;
  const url = new URL(location.href);
  url.searchParams.set('kanone', selected);
  history.replaceState(null, '', url);
  renderFleetAndSummary();
  if (matchMedia('(max-width: 900px)').matches) el('detail').scrollIntoView({ block: 'nearest' });
});

el('filter').addEventListener('change', renderFleetAndSummary);
el('fleet-search')?.addEventListener('input', renderFleetAndSummary);

const sync = connectLiveSync({
  topics: ['erebor.dashboard'],
  fetchSnapshot,
  fallbackIntervalMs: 30_000,
  immediate: true,
  onPatch(msg) {
    if (msg?.topic === 'erebor.dashboard' && msg.data) {
      return applyPayload(msg.data);
    }
    return true;
  },
  onState(state) {
    syncStatusUi(state);
  },
  onAuthError() {
    location.assign('/login');
  },
});

el('refresh').addEventListener('click', () => sync.refreshNow('manual'));
