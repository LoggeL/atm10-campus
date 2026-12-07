import { esc, fmt } from './format.js?v=20261207-atm10-v1';

export const states = {
  placing: 'Baut',
  clearing: 'Hebt aus',
  searching: 'Sucht Ziel',
  waiting: 'Wartet',
  handover: 'Planwechsel',
  idle: 'Frei',
  unknown: 'Kein Signal',
  unverified: 'Plan ungeprüft',
};

const stateTone = {
  placing: 'ok',
  clearing: 'ok',
  searching: 'warn',
  waiting: 'warn',
  handover: 'fluix',
  idle: 'neutral',
  unknown: 'neutral',
  unverified: 'danger',
};

const reasons = {
  missingItem: 'Material fehlt',
  missingBlock: 'Baublock fehlt',
  noGunpowder: 'Schießpulver fehlt',
  targetNotLoaded: 'Zielchunk lädt',
  ready: 'Startbereit',
};

export const borrowed = (row) => row.home && row.home !== row.site;

export function freshFleet(data, now = Date.now()) {
  const age = now - data.telemetryAt;
  const fresh = Number.isFinite(data.telemetryAt) && age >= 0 && age < 45000;
  return {
    fresh,
    rows: fresh ? data.fleet : data.fleet.map((row) => ({ ...row, state: 'unknown', placed: null, total: null })),
  };
}

function formatTaskPercent(done, total) {
  if (!(total > 0)) return '–';
  const value = (100 * done) / total;
  if (value > 0 && value < 0.1) return '&lt; 0,1 %';
  if (value > 99.9 && value < 100) return '&gt; 99,9 %';
  return fmt(Math.round(value * 10) / 10) + ' %';
}

export function taskProgressCell(row) {
  if (!row) return '<span class="dash-muted">Unbekannt</span>';
  const total = Number(row.total) || 0;
  const done = Number(row.done) || 0;
  const active = Number(row.inProgress) || 0;
  const donePct = total > 0 ? Math.min(100, Math.max(0, (100 * done) / total)) : 0;
  const activePct = total > 0 ? Math.min(100 - donePct, Math.max(0, (100 * active) / total)) : 0;
  return (
    '<div class="task-progress-cell">' +
    '<span class="task-progress-meta"><span class="task-counts c-mono">' +
    fmt(row.done) +
    ' / ' +
    fmt(row.total) +
    '</span><span class="pct c-mono">' +
    formatTaskPercent(row.done, row.total) +
    '</span></span>' +
    (total > 0
      ? '<div class="c-progress c-progress--sm" aria-hidden="true">' +
        '<span class="c-progress-bar c-progress-bar--ok" style="width:' +
        donePct.toFixed(2) +
        '%"></span>' +
        (activePct > 0
          ? '<span class="c-progress-bar c-progress-bar--gold" style="width:' + activePct.toFixed(2) + '%"></span>'
          : '') +
        '</div>'
      : '') +
    '</div>'
  );
}

export function landscapePanel(surface) {
  if (!surface) return '<p class="dash-meta">Für die aktuelle Bergversion sind keine Landschaftspläne veröffentlicht.</p>';
  const publishedPct =
    surface.regions > 0 ? Math.min(100, Math.max(0, (100 * (surface.published || 0)) / surface.regions)) : 0;
  return (
    '<div class="dash-facts">' +
    '<span><b>' +
    fmt(surface.published) +
    ' / ' +
    fmt(surface.regions) +
    '</b> Regionen</span>' +
    '<span><b>' +
    fmt(surface.files) +
    '</b> Schematics</span>' +
    '<span><b>' +
    fmt(surface.blocks) +
    '</b> Blöcke</span>' +
    '</div>' +
    (surface.regions > 0
      ? '<div class="c-progress" aria-hidden="true"><span class="c-progress-bar c-progress-bar--ok" style="width:' +
        publishedPct.toFixed(2) +
        '%"></span></div>'
      : '') +
    '<p class="volume">Erde und Wald an den unteren Hängen · <strong>' +
    fmt(surface.trees) +
    '</strong>' +
    (surface.published > 0 && surface.saplingParts === surface.published
      ? ' Baumstandorte mit Setzlingen'
      : ' geplante Bäume') +
    ' · Schneegipfel auf <span class="c-mono">Y ' +
    fmt(surface.summitY) +
    '</span></p>' +
    '<p class="dash-meta">Abgeschlossene und zugewiesene Landschaftspläne zählen direkt in der Aufgabenmatrix.</p>' +
    '<div class="dash-landscape-actions">' +
    '<a class="c-btn c-btn--tech c-btn--sm" href="/app?project=erebor&amp;surface=1#overview">Landschafts-Baupläne</a>' +
    '<a class="c-btn c-btn--ghost c-btn--sm" href="/projects?id=erebor#landschaft">Höhenprofil</a>' +
    '</div>'
  );
}

export function workloadDetails(massif, unassigned) {
  const w = massif?.workload;
  if (!w) return '<p>Der veröffentlichte Blockumfang ist unbekannt.</p>';
  return (
    '<p><b>' +
    fmt(w.grossBlocks) +
    '</b> Planblöcke in unfertigen automatischen Massiv-Teilen, davon ' +
    fmt(w.assignedBlocks) +
    ' in zugewiesenen Teilen. Der laufende Druckfortschritt ist darin enthalten.</p>' +
    '<p>' +
    fmt(w.manualBlocks) +
    ' Zielblöcke außerhalb der automatischen Urnenaufträge. ' +
    fmt(unassigned?.total) +
    ' veröffentlichte Teile ohne Stationszuordnung. Weitere Weltprüfungen können neue Teile ergeben.</p>'
  );
}

export function stationCounts(row) {
  if (!row) return '';
  const mass = row.massif;
  const types = [
    ['Massiv', mass],
    ['Cleanstone-Katalog', row.stages.stone],
    ['Aushub', row.stages.clear],
    ['Architektur', row.stages.build],
  ];
  return (
    '<details class="c-accordion more-counts"><summary>Arbeitsumfang dieser Station</summary><div class="c-accordion-body">' +
    types
      .map(
        ([name, r]) =>
          '<p>' +
          name +
          ' · ' +
          (r
            ? fmt(r.done) + ' / ' + fmt(r.total) + ' erledigt · ' + fmt(r.open + r.inProgress) + ' ausstehend'
            : 'Unbekannt') +
          '</p>',
      )
      .join('') +
    (mass?.workload
      ? '<p>' +
        fmt(mass.workload.grossBlocks) +
        ' automatische Planblöcke ausstehend, davon ' +
        fmt(mass.workload.assignedBlocks) +
        ' zugewiesen. Gesondert zu prüfen sind ' +
        fmt(mass.workload.manualBlocks) +
        ' Planblöcke.</p>'
      : '') +
    '</div></details>'
  );
}

export function slotDetail(r, throughput) {
  const why = r.state === 'waiting' && reasons[r.reason] ? ' · ' + reasons[r.reason] : '';
  const assigned = r.tile || r.file;
  const source = borrowed(r) ? '<p class="meta borrow">Übernimmt einen Teil von ' + esc(r.home) + '</p>' : '';
  const speed = throughput?.cannons.find(
    (c) => c.station === (r.slot === 'A' ? r.site : r.site + r.slot) && c.file === r.file,
  );
  const measured =
    speed?.blocksPerSecond != null
      ? '<p class="meta">' +
        fmt(Math.round(speed.blocksPerSecond * 10) / 10) +
        ' Blöcke/s · ' +
        fmt(speed.blocksPerHour) +
        ' Blöcke/h' +
        (speed.etaSeconds != null
          ? ' · ca. ' + fmt(Math.max(1, Math.ceil(speed.etaSeconds / 60))) + ' min für diesen Auftrag'
          : '') +
        '</p>'
      : '';
  const progress =
    r.placed != null
      ? '<p class="meta">' +
        fmt(r.placed) +
        (r.total > 0 ? ' / ' + fmt(r.total) : '') +
        ' Blöcke laut Kanone</p>' +
        (r.total > 0
          ? '<progress max="' +
            Number(r.total) +
            '" value="' +
            Number(r.placed) +
            '" aria-label="Baufortschritt Kanone ' +
            esc(r.slot) +
            '"></progress>'
          : '')
      : '';
  const tone = stateTone[r.state] || 'neutral';
  return (
    '<div class="slot slot--' +
    esc(r.state) +
    '"><div class="slot-head"><span class="slot-name">Kanone ' +
    esc(r.slot) +
    '</span><span class="c-badge c-badge--' +
    tone +
    '">' +
    states[r.state] +
    why +
    '</span></div>' +
    (assigned ? '<p class="file">' + esc(assigned) + '</p>' : '') +
    source +
    progress +
    measured +
    '</div>'
  );
}

export function forecastView(estimate) {
  const messages = {
    unknown: 'Noch keine automatischen Massiv-Teile veröffentlicht.',
    sampling: 'Für eine Schätzung fehlen noch genügend bestätigte Abschlüsse.',
    inactive: 'Seit 30 Minuten wurde kein weiterer Teil abgeschlossen.',
    paused: 'Die Vergabe neuer Massiv-Aufträge ist pausiert.',
    complete: 'Alle veröffentlichten automatischen Massiv-Teile sind fertig.',
    offline: 'Die Prognose konnte nicht aktualisiert werden.',
  };
  const badges = {
    estimated: ['ok', 'Prognose aktiv'],
    complete: ['ok', 'Abgeschlossen'],
    sampling: ['fluix', 'Messung läuft'],
    paused: ['warn', 'Pausiert'],
    inactive: ['warn', 'Inaktiv'],
    offline: ['danger', 'Offline'],
    unknown: ['neutral', 'Ausstehend'],
  };
  const state = estimate?.state ?? 'unknown';
  const [tone, badgeText] = badges[state] ?? badges.unknown;
  const header =
    '<div class="dash-forecast-head"><h3>ETA Massiv-Füllung</h3><span class="c-badge c-badge--' +
    tone +
    '">' +
    badgeText +
    '</span></div>';
  if (state !== 'estimated') {
    return header + '<p class="dash-forecast-msg">' + (messages[state] ?? messages.unknown) + '</p>';
  }
  const hours = Math.ceil(estimate.seconds / 3600);
  let duration;
  if (estimate.seconds < 3600) duration = Math.max(1, Math.ceil(estimate.seconds / 60)) + ' min';
  else if (hours < 48) duration = hours + ' Std.';
  else duration = Math.floor(hours / 24) + ' Tage' + (hours % 24 ? ' ' + (hours % 24) + ' Std.' : '');
  const roundedTime = Math.ceil(estimate.finishAt / 900000) * 900000;
  const finish = new Intl.DateTimeFormat('de-DE', {
    timeZone: 'Europe/Berlin',
    weekday: 'short',
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(roundedTime);
  return (
    header +
    '<p class="eta-line"><strong>Noch ca. ' +
    duration +
    '</strong><span class="eta-finish">Voraussichtlich ' +
    esc(finish) +
    ' Uhr (Berlin)</span></p>' +
    '<p class="dash-meta">' +
    fmt(Math.round(estimate.blocksPerHour)) +
    ' Planblöcke/h · ' +
    fmt(estimate.completedParts) +
    ' Teile in ' +
    fmt(Math.round(estimate.windowSeconds / 60)) +
    ' min (Festgestein &amp; Hohlräume).</p>'
  );
}
