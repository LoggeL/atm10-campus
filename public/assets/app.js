import { setupAccountTools } from './campus-account.js?v=20261207-atm10-v1';
import { fleetEquipment } from './fleet-equipment.js?v=20261207-atm10-v1';
import { api, createEtagFetcher } from './campus-client.js?v=20261207-atm10-v1';
import { setupEreborQueue } from './erebor-queue.js?v=20261207-atm10-v1';
import { createProjectBlueprints } from './project-blueprints.js?v=20261207-atm10-v1';
import { createCannonSites } from './cannon-sites.js?v=20261207-atm10-v1';
import { esc, fmt, when, ago } from './format.js?v=20261207-atm10-v1';
import { toast as showToast, copyText, updateSyncPill } from './ui.js?v=20261207-atm10-v1';
import { updateCannonPicker } from './cannon-picker.js?v=20261207-atm10-v1';
import { createCannonPickerDialog } from './cannon-picker-dialog.js?v=20261207-atm10-v1';
import { renderCannon, cannonSettingsPayload, cannonStartState, updateCannonLive } from './cannon-ui.js?v=20261207-atm10-v1';
import { renderFleetIssues } from './connection-status.js?v=20261207-atm10-v1';
import { coordinateFields, placementCard, placementValues, coordinateListText } from './placement.js?v=20261207-atm10-v1';
import { blueprintPreview, installPreviewFallbacks } from './blueprint-preview.js?v=20261207-atm10-v1';
import { connectLiveSync, createRefreshQueue } from './live-updates.js?v=20261207-atm10-v1';
import { alignmentCard, createCannonController } from './app-cannons.js?v=20261207-atm10-v1';
import { topicsForWorkspace, canRefreshWorkspace } from './app-sync.js?v=20261207-atm10-v1';

installPreviewFallbacks();
const $ = id => document.getElementById(id);
const toast = (msg, err = false) => showToast(msg, { err: Boolean(err) });
const guard = fn => async (...a) => { try { await fn(...a); } catch (e) { toast(e.message, true); } };

const etagFetcher = createEtagFetcher(api);
const cachedApi = (path, opts) => {
  if (!opts || !opts.method || opts.method === 'GET') {
    return etagFetcher.get(path, opts).then(r => r.data);
  }
  return api(path, opts);
};

const STATUS = { conflict: 'Konflikt', warning: 'Geändert seit Planung', ok: 'Offen', built: 'Gebaut', unknown: 'Kein Bestand' };
const STATUS_TONE = { conflict: 'c-badge--danger', warning: 'c-badge--warn', ok: 'c-badge--fluix', built: 'c-badge--ok', unknown: 'c-badge--neutral' };
const badge = s => `<span class="c-badge ${STATUS_TONE[s] || 'c-badge--neutral'}">${STATUS[s] || s}</span>`;

let me = null;
let status = null;
let activeTab = 'overview';
let liveSync = null;
let campusArchived = false;
let lastMeText = 'ME-Bestand wird geladen …';
let blueprintProject = new URL(location.href).searchParams.get('project') === 'campus' ? 'campus' : 'erebor';

const isAdmin = () => me?.user?.role === 'admin';
const currentTopics = () => topicsForWorkspace({ tab: activeTab, project: blueprintProject, site: ereborQueue.site() });

const ereborQueue = setupEreborQueue({
  api: cachedApi,
  admin: isAdmin,
  active: () => blueprintProject === 'erebor' && ['overview', 'coordinates'].includes(activeTab),
  notify: toast,
  onStatus: () => ereborBlueprints.refreshQueue(),
  onSite: () => {
    ereborBlueprints.changeSite();
    void liveSync?.setTopics(currentTopics());
  },
});

const ereborBlueprints = createProjectBlueprints({
  api: cachedApi,
  isSelected: () => blueprintProject === 'erebor',
  closeDrawer,
  getSite: () => ereborQueue.site(),
  getQueue: ereborQueue.queue,
  getView: ereborQueue.view,
  getStation: ereborQueue.station,
  promote: ereborQueue.promote,
  admin: isAdmin,
  loadPlan: (b, v) => ereborQueue.loadPlan(b, v),
  notify: toast,
  loadedStatus: (f, h) => ereborQueue.loadedStatus(f, h),
});

const cannonSites = createCannonSites({
  api: cachedApi,
  element: $('cannonSites'),
  getProject: () => blueprintProject,
  isActive: () => activeTab === 'cannon-coordinates',
  notify: toast,
});

const WORKSPACE_META = {
  overview: {
    group: 'orders',
    title: 'Bauaufträge',
    docTitle: 'Bauaufträge',
    sub: project =>
      project === 'erebor'
        ? 'Baufolge, Schematics und Sonderpakete der Erebor-Stationen.'
        : 'Baupläne, Fortschritt und Konfliktprüfung gegen den Live-Bestand.',
  },
  coordinates: {
    group: 'orders',
    title: 'Bauaufträge',
    docTitle: 'Koordinaten',
    sub: () => 'Bauplan-Anker in der Welt · Drehung 0°, keine Spiegelung.',
  },
  cannons: {
    group: 'tech',
    title: 'Stationstechnik',
    docTitle: 'Stationstechnik',
    sub: project =>
      project === 'erebor'
        ? 'Flottenbetrieb, Materialversorgung und einzelne Stationscomputer.'
        : 'Verbundene Schematicannons, Materialversorgung und Live-Diagnose.',
  },
  'cannon-coordinates': {
    group: 'tech',
    title: 'Stationstechnik',
    docTitle: 'Aufstellkoordinaten',
    sub: () => 'Geplante Kanonenplätze, Fundamenthöhen und gemeinsamer Aufbaustatus.',
  },
  snapshots: {
    group: 'data',
    title: 'Daten & Protokolle',
    docTitle: 'Weltaufnahmen',
    sub: () => 'Automatisch erfasste Weltstände aus gespeicherten Region-Dateien.',
  },
  activity: {
    group: 'data',
    title: 'Daten & Protokolle',
    docTitle: 'Aktivität',
    sub: () => 'Änderungen an Bauplänen, Aufträgen und Zugängen.',
  },
  agent: {
    group: 'system',
    title: 'System & Verwaltung',
    docTitle: 'Agent-Zugang',
    sub: () => 'Tokens für Agents, Skripte und CC:Tweaked-Stationscomputer.',
  },
  admin: {
    group: 'system',
    title: 'System & Verwaltung',
    docTitle: 'Verwaltung',
    sub: () => 'Campus-Import, Einladungen und Benutzerkonten verwalten.',
  },
};

function updateWorkspaceChrome(tab) {
  const meta = WORKSPACE_META[tab] || WORKSPACE_META.overview;
  const projectGroup = meta.group === 'orders' || meta.group === 'tech';
  const eyebrow = projectGroup
    ? blueprintProject === 'erebor'
      ? 'Bauprojekt Erebor'
      : campusArchived
        ? 'Campus (Archiv)'
        : 'Bauprojekt Campus'
    : meta.group === 'data'
      ? 'Campus-Betrieb'
      : 'Zugang & Administration';
  if ($('workspaceEyebrow')) $('workspaceEyebrow').textContent = eyebrow;
  if ($('workspaceTitle')) $('workspaceTitle').textContent = meta.title;
  if ($('workspaceSub')) $('workspaceSub').textContent = meta.sub(blueprintProject);
  document.title = `${meta.docTitle} · ATM10 Campus`;
  $('blueprintProjectBar').classList.toggle('hide', !projectGroup);
  if ($('newBp')) $('newBp').classList.toggle('hide', tab !== 'overview' || blueprintProject === 'erebor');
  const admin = isAdmin();
  document.querySelectorAll('#workspaceSubnav a[data-subtab]').forEach(link => {
    const visible = link.dataset.group === meta.group && (!link.hasAttribute('data-admin-only') || admin);
    link.hidden = !visible;
    const active = link.dataset.subtab === tab;
    link.classList.toggle('is-active', active);
    if (active) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  });
}

function configureBlueprintProject() {
  const erebor = blueprintProject === 'erebor';
  $('blueprintProject').value = blueprintProject;
  $('blueprintProjectLink').href = '/projects?id=' + blueprintProject;
  if ($('viewerLink')) $('viewerLink').href = erebor ? '/viewer?project=erebor' : '/viewer';
  for (const id of ['filter', 'blueprintDownloads', 'overlapPanel']) $(id).classList.toggle('hide', erebor);
  for (const id of ['stoneBlueprintCount', 'ereborQueue', 'esgarothCatalog']) $(id).classList.toggle('hide', !erebor);
  updateWorkspaceChrome(activeTab);
}

$('blueprintProject').addEventListener(
  'change',
  guard(async () => {
    if ($('blueprintProject').value === 'wasserstadt') {
      location.assign('/projects?id=erebor&area=wasserstadt');
      return;
    }
    if ($('blueprintProject').value === 'campus' && campusArchived) {
      location.assign('/projects?id=campus');
      return;
    }
    blueprintProject = $('blueprintProject').value === 'campus' ? 'campus' : 'erebor';
    const url = new URL(location.href);
    url.searchParams.set('project', blueprintProject);
    history.replaceState(null, '', url);
    closeDrawer();
    configureBlueprintProject();
    $('bpRows').innerHTML = '<tr><td colspan="5" class="muted">Baupläne werden geladen …</td></tr>';
    if (liveSync) {
      void liveSync.setTopics(currentTopics());
      await liveSync.refreshNow('navigation', currentTopics());
    } else if (activeTab === 'cannon-coordinates') {
      await cannonSites.load();
    } else if (activeTab === 'cannons') {
      await loadCannons(true);
    } else {
      await loadStatus();
    }
  }),
);
$('stonePacket').addEventListener('change', () => ereborBlueprints.rows());
configureBlueprintProject();

// ---------- tabs ----------
function showTab(tab) {
  if (tab === 'admin' && !isAdmin()) tab = 'overview';
  activeTab = tab;
  updateWorkspaceChrome(tab);
  document.querySelectorAll('.campus-nav a').forEach(link => {
    const parent = { coordinates: 'overview', 'cannon-coordinates': 'cannons' };
    if (link.dataset.tab === (parent[tab] || tab)) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  });
  const more = document.querySelector('.campus-more');
  if (more && !document.querySelector('.campus-head.is-open')) more.open = false;
  document.querySelectorAll('[data-pane]').forEach(p => p.classList.toggle('hide', p.dataset.pane !== tab));
  document.querySelectorAll('.menu[open], .c-menu[open]').forEach(d => (d.open = false));
  void liveSync?.setTopics(currentTopics());
  void liveSync?.refreshNow('navigation', currentTopics());
  refreshQueue.resume();
}

document.addEventListener('click', e =>
  document.querySelectorAll('.menu[open], .c-menu[open]').forEach(d => {
    if (!d.contains(e.target)) d.open = false;
  }),
);
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') {
    document.querySelectorAll('.menu[open], .c-menu[open]').forEach(d => {
      d.open = false;
      d.querySelector('summary')?.focus();
    });
  }
});

// ---------- overview ----------
async function loadStatus({ forceCatalog = false } = {}) {
  if (blueprintProject === 'erebor') {
    void ereborQueue.refresh();
    return ereborBlueprints.load({ force: forceCatalog });
  }
  const next = await cachedApi('/api/status');
  if (blueprintProject !== 'campus') return;
  status = next;
  const live = status.live;
  const t = status.edition.totals;
  $('liveLine').innerHTML = live
    ? `Live-Bestand #${live.id}: Welt gespeichert ${esc(ago(live.worldTime))}, erfasst ${esc(ago(live.capturedAt))}`
    : '<span class="err">Noch kein Live-Snapshot vorhanden.</span>';
  const placed = status.blueprints.reduce((a, b) => a + (b.counts ? b.counts.placed + b.counts.clear - b.counts.outsideSnapshot : 0), 0);
  const done = status.blueprints.reduce((a, b) => a + (b.counts ? b.counts.built + b.counts.cleared : 0), 0);
  $('cards').innerHTML = [
    [fmt(t.blueprints), 'Baupläne', ''],
    [fmt(t.built), 'Gebaut', 'c-kpi--ok'],
    [fmt(t.conflict), 'Konflikte', t.conflict ? 'c-kpi--danger' : ''],
    [fmt(t.warning), 'Seit Planung geändert', t.warning ? 'c-kpi--warn' : ''],
    [placed ? (Math.round((done / placed) * 1000) / 10).toLocaleString('de-DE') + ' %' : '–', 'Gesamt gebaut', 'c-kpi--gold'],
  ]
    .map(([value, label, cls]) => `<div class="c-kpi ${cls}"><span class="c-kpi-label">${label}</span><b class="c-kpi-value">${value}</b></div>`)
    .join('');
  $('overlapSummary').textContent = status.overlaps.length
    ? `Überlappungen und Konflikte (${status.overlaps.length} Überlappungen)`
    : 'Überlappungen und Konflikte';
  $('overlapSummary').classList.toggle('warn', !!status.overlaps.length);
  renderRows();
  renderCoordinates();
  $('overlaps').innerHTML = status.overlaps.length
    ? '<table class="c-table--dense"><thead><tr><th>Baupläne</th><th class="num">Zellen</th><th>Beispiel</th></tr></thead><tbody>' +
      status.overlaps
        .map(o => `<tr><td>${o.blueprints.map(esc).join(' ↔ ')}</td><td class="num">${fmt(o.cells)}</td><td class="c-mono">${esc(o.samples[0]?.pos.join(' '))}</td></tr>`)
        .join('') +
      '</tbody></table>'
    : 'Keine Überlappungen. Kein Bauplan setzt einen anderen Block in eine Zelle, die ein anderer schon belegt.';
}

function renderRows() {
  if (blueprintProject === 'erebor') return ereborBlueprints.rows();
  if (!status) return;
  const q = $('search').value.trim().toLowerCase();
  const f = $('filter').value;
  const order = { conflict: 0, warning: 1, ok: 2, unknown: 3, built: 4 };
  const rows = status.blueprints
    .filter(b => (!f || b.status === f) && (!q || (b.name + ' ' + b.id).toLowerCase().includes(q)))
    .sort((a, b) => order[a.status] - order[b.status] || a.fileName.localeCompare(b.fileName));
  $('bpRows').innerHTML =
    rows
      .map(b => {
        const c = b.conflicts || {};
        const conflictText =
          [
            c.protectedBlockEntities ? `${fmt(c.protectedBlockEntities)} Maschinen` : '',
            c.overlapCells ? `${fmt(c.overlapCells)} Überlappung` : '',
            c.changedSinceBase ? `${fmt(c.changedSinceBase)} geändert` : '',
          ]
            .filter(Boolean)
            .join(' · ') || '–';
        return `<tr class="click" data-id="${esc(b.id)}"><td><div class="blueprint-entry">${blueprintPreview(b)}<span><button class="text-button blueprint-name">${esc(b.name)}</button><span class="muted c-mono blueprint-file">${esc(b.fileName)}</span></span></div></td><td>${badge(b.status)}${conflictText !== '–' ? `<div class="cell-note">${esc(conflictText)}</div>` : ''}</td><td class="c-mono">v${b.version}</td>
          <td><div class="progress-cell"><div class="c-progress c-progress--sm"><span class="c-progress-bar c-progress-bar--ok" style="width:${b.progress ?? 0}%"></span></div><span class="c-mono">${b.progress == null ? '–' : b.progress.toLocaleString('de-DE') + ' %'}</span></div></td>
          <td><button class="c-btn c-btn--sm c-btn--ghost" aria-label="Details zu ${esc(b.name)}">Details</button></td></tr>`;
      })
      .join('') || '<tr><td colspan="5" class="muted">Keine passenden Baupläne. Suche oder Filter ändern, oder einen neuen Bauplan hochladen.</td></tr>';
}

$('search').addEventListener('input', renderRows);
$('filter').addEventListener('change', renderRows);
$('bpRows').addEventListener('click', e => {
  const tr = e.target.closest('tr[data-id]');
  if (tr) openBlueprint(tr.dataset.id);
});

// ---------- placement coordinates ----------
function renderCoordinates() {
  if (blueprintProject === 'erebor') return ereborBlueprints.coordinates();
  if (!status) return;
  const q = $('coordinateSearch').value.trim().toLowerCase();
  const rows = status.blueprints
    .filter(b => !q || `${b.name} ${b.id} ${b.fileName}`.toLowerCase().includes(q))
    .sort((a, b) => a.fileName.localeCompare(b.fileName, 'de', { numeric: true }));
  $('coordinateCount').textContent = `${rows.length} von ${status.blueprints.length} Bauplänen · Stand ${when(status.generatedAt)}`;
  $('coordinateRows').innerHTML =
    rows
      .map(
        b =>
          `<tr><td><button class="text-button blueprint-entry" data-open-blueprint="${esc(b.id)}">${blueprintPreview(b, { size: 'small' })}<span><span class="blueprint-name">${esc(b.name)}</span><span class="muted c-mono blueprint-file">${esc(b.fileName)}</span></span></button></td><td class="c-mono">v${b.version}</td><td>${coordinateFields(b)}</td><td><div class="c-row">${placementValues(b) ? `<button class="c-btn c-btn--sm" data-copy-coordinate="${b.origin.join(' ')}">X Y Z kopieren</button>` : ''}<a class="c-btn c-btn--sm" href="/api/blueprints/${encodeURIComponent(b.id)}/download?version=${b.version}">NBT v${b.version}</a></div></td></tr>`,
      )
      .join('') || '<tr><td colspan="4" class="muted">Keine passenden Baupläne.</td></tr>';
}

$('coordinateSearch').addEventListener('input', renderCoordinates);
$('coordinateRows').addEventListener('click', e => {
  const b = e.target.closest('[data-open-blueprint]');
  if (b) openBlueprint(b.dataset.openBlueprint);
});
$('coordinateDownload').onclick = () => {
  if (blueprintProject === 'campus' && !status) return;
  const rows = [...(status?.blueprints || [])].sort((a, b) => a.fileName.localeCompare(b.fileName, 'de', { numeric: true }));
  const text = blueprintProject === 'erebor' ? ereborBlueprints.coordinateText() : coordinateListText(rows);
  const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = blueprintProject.toUpperCase() + '_KOORDINATEN_AKTUELL.txt';
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};
document.addEventListener(
  'click',
  guard(async e => {
    const button = e.target.closest('[data-copy-coordinate]');
    if (!button) return;
    const value = button.dataset.copyCoordinate;
    await copyText(value, `Kopiert: ${value}`);
  }),
);

// ---------- drawer ----------
function closeDrawer() {
  $('drawer').close();
  $('drawer').classList.remove('open');
}
$('drawer').addEventListener('close', () => $('drawer').classList.remove('open'));
$('drawer').addEventListener('click', e => {
  if (e.target === $('drawer') && e.clientX < $('drawer').getBoundingClientRect().left) closeDrawer();
});

const openBlueprint = guard(async id => {
  const bp = await api('/api/blueprints/' + encodeURIComponent(id));
  const cur = bp.versions.find(v => v.version === bp.currentVersion);
  const a = bp.analysis;
  const st = status?.blueprints.find(b => b.id === id);
  const sample = (title, list, cols) =>
    list?.length
      ? `<details class="c-accordion"><summary>${title} (${fmt(list.length)}${list.length >= 200 ? '+' : ''} Beispiele)</summary><div class="c-accordion-body"><div class="c-table-wrap"><table class="c-table--dense"><thead><tr>${cols.map(c => `<th>${c[0]}</th>`).join('')}</tr></thead><tbody>${list.slice(0, 60).map(s => `<tr>${cols.map(c => `<td class="c-mono">${esc(c[1](s))}</td>`).join('')}</tr>`).join('')}</tbody></table></div></div></details>`
      : '';
  $('drawer').innerHTML = `
    <div class="c-drawer-head"><div><h2 id="blueprintTitle">${esc(bp.name)}</h2><div class="muted c-mono">${esc(bp.fileName)}</div></div><button type="button" class="c-btn c-btn--sm" id="dClose">Schließen</button></div>
    <div class="c-drawer-body c-stack">
      <div class="c-row">${st ? badge(st.status) : ''}<a class="c-btn c-btn--tech c-btn--sm" href="/viewer#bp=${encodeURIComponent(id)}">Im 3D-Viewer</a><a class="c-btn c-btn--sm" href="/api/blueprints/${encodeURIComponent(id)}/materials?format=html">Materialliste</a></div>
      <figure class="blueprint-figure">${blueprintPreview(bp, { size: 'large', eager: true })}<figcaption>Bauplan v${bp.currentVersion} · Blockvorschau ohne Weltbestand</figcaption></figure>
      ${placementCard({ origin: cur?.origin, version: bp.currentVersion })}
      <dl class="c-kv">
        <dt>Bauplan verschieben</dt><dd><button type="button" class="c-btn c-btn--sm" id="dMove">Position im Campus ändern</button></dd>
        <dt>Größe</dt><dd class="c-mono">${esc(cur?.size.join(' × '))}</dd>
        <dt>Blöcke</dt><dd>${fmt(cur?.stats.placed)} setzen · ${fmt(cur?.stats.clear)} abreißen</dd>
        <dt>Kategorie</dt><dd>${esc(bp.category || '–')}</dd>
        <dt>Beschreibung</dt><dd>${esc(bp.description || '–')}</dd>
      </dl>
      ${a ? `<div class="c-panel c-panel--elevated"><h3>Vergleich mit Live-Bestand #${a.snapshotId}${a.baseSnapshotId ? ` (Planungsstand #${a.baseSnapshotId})` : ''}</h3>
        <dl class="c-kv">
          <dt>Fortschritt</dt><dd>${(Math.round(a.progress * 1000) / 10).toLocaleString('de-DE')} %, ${fmt(a.built)} gesetzt, ${fmt(a.cleared)} schon frei</dd>
          <dt>Noch zu tun</dt><dd>${fmt(a.toPlace)} in Luft setzen · ${fmt(a.toReplace)} ersetzen · ${fmt(a.toClear)} abreißen</dd>
          <dt>Maschinen im Weg</dt><dd class="${a.conflicts.protectedBlockEntities ? 'err' : ''}">${fmt(a.conflicts.protectedBlockEntities)}</dd>
          <dt>Seit Planung geändert</dt><dd>${a.baseCompared ? fmt(a.conflicts.changedSinceBase) : 'kein Planungsstand hinterlegt'}</dd>
          <dt>Außerhalb Bestand</dt><dd>${fmt(a.outsideSnapshot)}</dd>
          <dt>Überlappungen</dt><dd>${fmt(st?.conflicts?.overlapCells)}</dd>
        </dl>
        ${sample('Maschinen / Block-Entities im Weg', a.samples.protectedBlockEntities, [['Position', s => s.pos.join(' ')], ['Live', s => s.blockEntity], ['Geplant', s => s.planned]])}
        ${sample('Seit Planung geändert', a.samples.changedSinceBase, [['Position', s => s.pos.join(' ')], ['Damals', s => s.base], ['Jetzt', s => s.live], ['Geplant', s => s.planned]])}
        ${sample('Zu ersetzende Blöcke', a.samples.toReplace, [['Position', s => s.pos.join(' ')], ['Live', s => s.live], ['Geplant', s => s.planned]])}
      </div>` : '<p class="muted">Noch keine Analyse (kein Live-Snapshot).</p>'}
      <details class="c-accordion"><summary>Dateien und Versionen</summary><div class="c-accordion-body c-stack c-stack--sm"><div class="c-row"><a class="c-btn c-btn--sm" href="/api/blueprints/${encodeURIComponent(id)}/download">NBT v${bp.currentVersion}</a><a class="c-btn c-btn--sm" href="/api/blueprints/${encodeURIComponent(id)}/remaining.nbt" download>Rest-NBT</a><button type="button" class="c-btn c-btn--sm" id="dUpload">Neue Version hochladen</button></div><div class="c-table-wrap"><table class="c-table--dense"><thead><tr><th>Ver.</th><th>Wann</th><th>Wer</th><th>Notiz</th><th></th></tr></thead><tbody>
        ${bp.versions.map(v => `<tr><td class="c-mono">v${v.version}${v.version === bp.currentVersion ? ' <span class="c-badge c-badge--ok">aktuell</span>' : ''}</td><td>${esc(when(v.createdAt))}</td><td>${esc(v.uploadedBy || '–')} <span class="muted">(${esc(v.uploadedVia)})</span></td><td>${esc(v.note || '')}${v.origin.join() !== cur?.origin.join() ? ` <span class="muted c-mono">@${esc(v.origin.join(','))}</span>` : ''}</td>
          <td class="c-row"><a class="c-btn c-btn--sm" href="/api/blueprints/${encodeURIComponent(id)}/download?version=${v.version}">↓</a>${v.version !== bp.currentVersion ? `<button type="button" class="c-btn c-btn--sm" data-revert="${v.version}">wiederherstellen</button>` : ''}</td></tr>`).join('')}
      </tbody></table></div></div></details>
      <details class="c-accordion"><summary>Bauplan verwalten</summary><div class="c-accordion-body"><button type="button" class="c-btn c-btn--sm c-btn--danger" id="dArchive">Bauplan archivieren</button></div></details>
    </div>`;
  $('drawer').classList.add('open');
  if (!$('drawer').open) $('drawer').showModal();
  $('dClose').focus();
  $('dClose').onclick = closeDrawer;
  $('dUpload').onclick = () =>
    pickFile(file =>
      editForm('Neue Version hochladen', `<p class="muted">${esc(file.name)}</p><label class="c-field"><span class="c-field-label">Änderungsnotiz</span><input class="c-input" name="note" placeholder="Optional"></label>`, async data => {
        const r = await api(`/api/blueprints/${encodeURIComponent(id)}/nbt?baseVersion=${bp.currentVersion}&note=${encodeURIComponent(data.get('note'))}`, {
          method: 'PUT',
          body: file,
          headers: { 'content-type': 'application/octet-stream' },
        });
        toast(r.unchanged ? 'Identisch mit aktueller Version, nichts geändert.' : `Version ${r.version.version} gespeichert.`);
        etagFetcher.invalidate('/api/status');
        await loadStatus();
        await openBlueprint(id);
      }),
    );
  $('dMove').onclick = () =>
    editForm('Zielkoordinaten ändern', `<p class="muted">Erstellt eine neue Version des Bauplans. Y ist der Bauplan-Anker.</p>${originInputs(cur.origin)}`, async data => {
      await api('/api/blueprints/' + encodeURIComponent(id), {
        method: 'PATCH',
        body: { origin: ['x', 'y', 'z'].map(k => Number(data.get(k))), baseVersion: bp.currentVersion },
      });
      toast('Neue Version mit geänderter Position gespeichert.');
      etagFetcher.invalidate('/api/status');
      await loadStatus();
      await openBlueprint(id);
    });
  $('drawer').querySelectorAll('[data-revert]').forEach(
    b =>
      (b.onclick = guard(async () => {
        if (!confirm(`Version ${b.dataset.revert} als neue Version wiederherstellen?`)) return;
        await api(`/api/blueprints/${encodeURIComponent(id)}/revert`, { method: 'POST', body: { version: Number(b.dataset.revert) } });
        toast('Wiederhergestellt.');
        etagFetcher.invalidate('/api/status');
        await loadStatus();
        openBlueprint(id);
      })),
  );
  $('dArchive').onclick = guard(async () => {
    if (!confirm('Bauplan archivieren? Er verschwindet aus Edition und Viewer, die Versionen bleiben gespeichert.')) return;
    await api('/api/blueprints/' + encodeURIComponent(id), { method: 'DELETE' });
    closeDrawer();
    toast('Archiviert.');
    etagFetcher.invalidate('/api/status');
    loadStatus();
  });
});

function pickFile(cb) {
  const f = $('hiddenFile');
  f.value = '';
  f.onchange = () => f.files[0] && cb(f.files[0]);
  f.click();
}

function originInputs(origin) {
  return `<div class="coords">${['x', 'y', 'z'].map((k, i) => `<label class="c-field"><span class="c-field-label">${k.toUpperCase()}</span><input class="c-input" name="${k}" type="number" step="1" value="${origin[i]}" required></label>`).join('')}</div>`;
}

document.addEventListener(
  'invalid',
  e => {
    let parent = e.target.parentElement;
    while (parent) {
      if (parent.tagName === 'DETAILS') parent.open = true;
      parent = parent.parentElement;
    }
  },
  true,
);

function editForm(title, fields, save) {
  const dialog = $('editDialog');
  dialog.innerHTML = `<div class="c-modal-head"><h2 id="editTitle">${esc(title)}</h2><button type="button" class="c-btn c-btn--sm c-btn--ghost" data-cancel>Schließen</button></div><form><div class="c-modal-body form-stack">${fields}<p class="form-error" role="alert"></p></div><div class="c-modal-foot"><button class="c-btn c-btn--ghost" type="button" data-cancel>Abbrechen</button><button class="c-btn c-btn--primary" type="submit">Speichern</button></div></form>`;
  dialog.querySelectorAll('[data-cancel]').forEach(btn => (btn.onclick = () => dialog.close()));
  dialog.querySelector('form').onsubmit = async e => {
    e.preventDefault();
    const form = e.target;
    const button = form.querySelector('[type=submit]');
    if (button.disabled) return;
    button.disabled = true;
    try {
      await save(new FormData(form));
      dialog.close();
    } catch (error) {
      form.querySelector('.form-error').textContent = error.message;
    } finally {
      button.disabled = false;
    }
  };
  dialog.showModal();
}

$('newBp').onclick = () =>
  pickFile(file =>
    editForm(
      'Neuer Bauplan',
      `<p class="muted">${esc(file.name)}</p><label class="c-field"><span class="c-field-label">Name</span><input class="c-input" name="name" value="${esc(file.name.replace(/\.nbt$/i, ''))}" required></label>${originInputs([0, 63, 0])}`,
      async data => {
        const origin = ['x', 'y', 'z'].map(k => Number(data.get(k))).join(',');
        const r = await api(
          `/api/blueprints/${encodeURIComponent(file.name.replace(/\.nbt$/i, ''))}/nbt?fileName=${encodeURIComponent(file.name)}&origin=${encodeURIComponent(origin)}&name=${encodeURIComponent(data.get('name'))}`,
          { method: 'PUT', body: file, headers: { 'content-type': 'application/octet-stream' } },
        );
        toast(`${r.blueprint.name}: Version ${r.version.version} gespeichert.`);
        etagFetcher.invalidate('/api/status');
        await loadStatus();
      },
    ),
  );

// ---------- snapshots ----------
async function loadSnapshots() {
  const { sources, snapshots } = await cachedApi('/api/snapshots');
  const selectedSource = $('snapSource').value;
  $('snapSource').innerHTML = sources.map(s => `<option value="${esc(s)}">${s === 'live' ? 'Live-Welt' : esc(s)}</option>`).join('');
  if (sources.includes(selectedSource)) $('snapSource').value = selectedSource;
  $('snapSource').classList.toggle('hide', sources.length < 2);
  $('snapRows').innerHTML =
    snapshots
      .map(
        s =>
          `<tr><td class="c-mono">#${s.id}${s.pinned ? ' <span class="c-badge c-badge--gold">gesichert</span>' : ''}</td><td>${esc(s.source === 'live' ? 'Live' : s.label)}</td><td>${esc(when(s.capturedAt))}</td><td>${esc(when(s.worldTime))}</td>
            <td class="num">${fmt(s.recordCount)}</td><td class="num">${fmt(s.blockEntityCount)}</td><td><a class="c-btn c-btn--tech c-btn--sm" href="/viewer?snapshot=${s.id}">im Viewer</a></td></tr>`,
      )
      .join('') || '<tr><td colspan="7" class="muted">Noch keine Snapshots.</td></tr>';
}

$('snapNow').onclick = guard(async () => {
  $('snapNow').disabled = true;
  try {
    const r = await api('/api/snapshots', {
      method: 'POST',
      body: { source: $('snapSource').value || 'live', label: $('snapLabel').value || undefined, force: true },
    });
    toast(`Snapshot #${r.snapshot.id} erfasst.`);
    etagFetcher.invalidate('/api/snapshots');
    loadSnapshots();
  } finally {
    $('snapNow').disabled = false;
  }
});

// ---------- cannons ----------
let stockReadSequence = 0;

const cannonPicker = createCannonPickerDialog({
  dialog: $('cannonPickerDialog'),
  ago,
  read: name => api('/api/cannons/' + encodeURIComponent(name) + '?fresh=1'),
  build: async (name, body) => {
    cannons.busy.add(name);
    try {
      return await api('/api/cannons/' + encodeURIComponent(name) + '/build', { method: 'POST', body });
    } finally {
      cannons.busy.delete(name);
    }
  },
  onSettled: (name, result, error) => {
    if (result) {
      document.activeElement?.blur();
      toast(`${name}: ${result.message}`);
    } else if (!$('cannonPickerDialog').open) {
      toast(`${name}: ${error.message}`, true);
    }
    cannons.bumpRevision();
    refreshQueue.request('cannon:' + name);
    refreshQueue.resume();
  },
});

const refreshQueue = createRefreshQueue({
  canRun(key) {
    if (document.hidden || !me || $('editDialog').open) return false;
    if (key === 'status') return ['overview', 'coordinates'].includes(activeTab) && !$('drawer').open && !document.activeElement?.closest('#bpRows,#coordinateRows');
    if (key === 'snapshots') return activeTab === 'snapshots' && !document.activeElement?.closest('[data-pane="snapshots"] input,[data-pane="snapshots"] select');
    if (key === 'activity') return activeTab === 'activity';
    if (activeTab !== 'cannons') return false;
    return true;
  },
  async run(key) {
    if (key === 'status') return loadStatus();
    if (key === 'snapshots') return loadSnapshots();
    if (key === 'activity') return loadActivity();
    if (key === 'stock') return loadStock();
    if (key === 'cannons') {
      if (cannons.getLoad()) await cannons.getLoad();
      return cannons.refreshAll();
    }
    if (key.startsWith('cannon:')) return cannons.refreshOne(key.slice(7));
  },
});

const cannons = createCannonController({
  api: cachedApi,
  listEl: $('cannonList'),
  isAdmin,
  isErebor: () => blueprintProject === 'erebor',
  cannonPicker,
  updateCannonPicker,
  updateCannonLive,
  renderCannon,
  renderFleetIssues,
  alignmentHtmlFor: c => alignmentCard(c, { isAdmin: isAdmin() }),
  ago,
  refreshQueue,
  onEmpty: () => { if ($('ccSetup')) $('ccSetup').open = true; },
  onInstallHint: () => { if ($('ccInstall')) $('ccInstall').textContent = `wget run ${location.origin}/cc/install.lua`; },
});

const equipment = fleetEquipment($('fleetEquipment'), {
  api: cachedApi,
  admin: isAdmin,
  notify: toast,
  getMeStatus: () => lastMeText,
  onFreshInspect: async () => {
    $('individualEquipment').open = true;
    await cannons.refreshAll({ fresh: true });
    toast('Live-Kanonenprüfung aktualisiert.');
  },
});

async function loadStock() {
  const sequence = ++stockReadSequence;
  const { stock: s } = await cachedApi('/api/me/stock');
  if (sequence !== stockReadSequence) return;
  lastMeText = s ? `ME-Bestand ${ago(s.at)} · ${fmt(s.kinds)} Sorten` : 'Noch kein ME-Bestand';
  $('meLine').textContent = lastMeText;
  equipment.setMeChip(lastMeText);
}

$('individualEquipment').addEventListener('toggle', () => {
  if ($('individualEquipment').open && activeTab === 'cannons') void guard(loadCannons)();
});

async function loadCannons(force = false) {
  const existing = cannons.getLoad();
  if (existing) {
    if (!force) return existing;
    await existing.catch(() => {});
  }
  const loading = (async () => {
    const erebor = blueprintProject === 'erebor';
    $('fleetEquipment').hidden = !erebor;
    $('meLine').classList.toggle('hide', erebor);
    await Promise.all([
      loadStock(),
      erebor ? equipment.refresh() : null,
      !erebor || $('individualEquipment').open ? cannons.refreshAll() : null,
    ]);
  })();
  cannons.setLoad(loading);
  try {
    return await loading;
  } finally {
    if (cannons.getLoad() === loading) cannons.setLoad(null);
  }
}

window.addEventListener('beforeunload', e => {
  if (cannons.dirty()) {
    e.preventDefault();
    e.returnValue = '';
  }
});

$('cannonList').addEventListener('input', e => {
  if (e.target.matches('[data-bind]')) e.target.closest('[data-cannon]').dataset.bindingDirty = '1';
  const form = e.target.closest('form');
  if (form) {
    form.dataset.dirty = '1';
    form.querySelector('.draft-note').textContent = 'Ungespeichert';
  }
});

$('cannonList').addEventListener('reset', e => {
  const form = e.target;
  delete form.dataset.dirty;
  form.querySelector('.draft-note').textContent = '';
  form.querySelector('.form-error').textContent = '';
  setTimeout(() => {
    document.activeElement?.blur();
    refreshQueue.request('cannon:' + form.closest('[data-cannon]').dataset.cannon);
    refreshQueue.resume();
  }, 0);
});

$('cannonList').addEventListener('submit', async e => {
  const form = e.target;
  if (!form.matches('.cannon-settings')) return;
  e.preventDefault();
  const card = form.closest('[data-cannon]');
  const name = card.dataset.cannon;
  if (cannons.busy.has(name)) return;
  const current = cannons.baseline.get(name);
  const data = new FormData(form);
  const error = form.querySelector('.form-error');
  error.textContent = '';
  let controls = [];
  try {
    const body = cannonSettingsPayload(data, current, isAdmin());
    if (!Object.keys(body).length) {
      form.reset();
      toast('Keine Änderungen.');
      return;
    }
    cannons.busy.add(name);
    controls = [...card.querySelectorAll('input, select, button')].map(el => [el, el.disabled]);
    controls.forEach(([el]) => (el.disabled = true));
    await api('/api/cannons/' + encodeURIComponent(name), { method: 'PUT', body });
    cannons.bumpRevision();
    delete form.dataset.dirty;
    form.querySelector('.draft-note').textContent = '';
    document.activeElement?.blur();
    toast('Gespeichert.');
  } catch (err) {
    error.textContent = err.message;
  } finally {
    cannons.busy.delete(name);
    controls.forEach(([el, disabled]) => (el.disabled = disabled));
  }
  if (!form.dataset.dirty && !error.textContent) {
    etagFetcher.invalidate('/api/cannons');
    await loadCannons(true).catch(err => toast(err.message, true));
  }
});

$('cannonList').addEventListener(
  'click',
  guard(async e => {
    const b = e.target.closest('button[data-act]');
    const card = e.target.closest('[data-cannon]');
    if (!b || !card) return;
    const name = card.dataset.cannon;
    if (b.disabled || cannons.busy.has(name)) return;
    if (b.dataset.act === 'open-settings') {
      const details = card.querySelector('[data-section="settings"]');
      for (let p = details; p && p !== card; p = p.parentElement) if (p.tagName === 'DETAILS') p.open = true;
      details.scrollIntoView({ block: 'nearest' });
      details.querySelector('input:not(:disabled),select:not(:disabled)')?.focus();
      return;
    }
    if (b.dataset.act === 'refresh-live') {
      b.disabled = true;
      try {
        await cannons.refreshOne(name, { fresh: true });
        toast(`${name}: Live-Prüfung aktualisiert.`);
      } finally {
        b.disabled = false;
      }
      return;
    }
    if (b.dataset.act === 'binding-reset') {
      delete card.dataset.bindingDirty;
      b.blur();
      refreshQueue.request('cannon:' + name);
      refreshQueue.resume();
      return;
    }
    if (b.dataset.act !== 'position' && card.querySelector('form[data-dirty]')) {
      toast('Änderungen zuerst speichern oder verwerfen.', true);
      return;
    }
    if (b.dataset.act === 'start') {
      const current = cannons.baseline.get(name);
      const start = cannonStartState(current, isAdmin());
      if (!start.enabled) throw new Error(start.reason);
      if (card.dataset.bindingDirty) throw new Error('Die Blockbindung zuerst bestätigen oder verwerfen.');
      cannons.busy.add(name);
      b.disabled = true;
      b.textContent = 'Wird geprüft …';
      try {
        const result = await api('/api/cannons/' + encodeURIComponent(name) + '/start', {
          method: 'POST',
          body: { assignment: current.assignment, version: current.blueprint.version },
        });
        toast(`${name}: ${result.message || 'Start bestätigt.'}`);
      } finally {
        cannons.busy.delete(name);
        b.disabled = false;
        b.textContent = start.label;
        cannons.bumpRevision();
        b.blur();
        refreshQueue.request('cannon:' + name);
        refreshQueue.resume();
      }
      return;
    }
    const alignmentUrl = '/api/cannons/' + encodeURIComponent(name) + '/alignment';
    if (b.dataset.act === 'transfer') {
      if (
        !confirm(
          `Auftrag von ${name} an ${b.dataset.target} verschieben? Beide Kanonen müssen vollständig gestoppt und zurückgesetzt sein. Einstellungen und Bauplan-Ziel werden übernommen. Danach kannst du die Zielkanone starten.`,
        )
      )
        return;
      b.disabled = true;
      cannons.busy.add(name);
      try {
        const result = await api('/api/cannons/' + encodeURIComponent(name) + '/transfer', {
          method: 'POST',
          body: {
            target: b.dataset.target,
            sourceAssignment: Number(b.dataset.sourceAssignment),
            targetAssignment: Number(b.dataset.targetAssignment),
            baseVersion: Number(b.dataset.version),
          },
        });
        const job = result.target.schematic?.job;
        toast(
          job?.state === 'ready'
            ? `Auftrag an ${result.target.name} verschoben und Schematic eingesetzt.`
            : `Auftrag an ${result.target.name} verschoben. ${job?.message || 'Vorbereitung wartet.'}`,
        );
      } finally {
        b.disabled = false;
        cannons.busy.delete(name);
      }
      cannons.bumpRevision();
      b.blur();
      await loadCannons(true);
      return;
    }
    if (b.dataset.act === 'position') {
      openBlueprint(b.dataset.bp);
      return;
    }
    if (b.dataset.act === 'choose-blueprint') {
      if (card.dataset.bindingDirty) throw new Error('Die Blockbindung zuerst bestätigen oder verwerfen.');
      cannonPicker.open(name, cannons.latest.get(name));
      return;
    }
    cannons.busy.add(name);
    b.disabled = true;
    try {
      if (b.dataset.act === 'discover') {
        if (card.dataset.bindingDirty) throw new Error('Die manuellen Positionseingaben zuerst bestätigen oder verwerfen.');
        const result = await api('/api/cannons/' + encodeURIComponent(name) + '/discover', { method: 'POST', body: {} });
        toast(result.discovery?.message || result.alignment?.discovery?.message || result.message || 'Positionssuche wurde angefordert.');
      }
      if (b.dataset.act === 'alignment-probe') {
        const binding = {};
        for (const k of ['dimension', 'x', 'y', 'z', 'owner']) {
          const value = card.querySelector(`[data-bind="${k}"]`).value;
          if (!value) throw new Error('Dimension, x/y/z und Owner vollständig eingeben.');
          binding[k] = ['x', 'y', 'z'].includes(k) ? Number(value) : value;
        }
        const probe = await api(alignmentUrl + '/probe', { method: 'POST', body: { binding } });
        const o = probe.observed;
        if (
          confirm(
            `READ-ONLY PROBE: create:schematicannon in ${binding.dimension} ${binding.x} ${binding.y} ${binding.z}\nNative State: ${o.state}, AmountPlaced ${o.amountPlaced}\nOwner-Bindung: ${binding.owner}\nEingelegte Datei: ${o.components?.['create:schematic_file'] || 'keine'}\n\nIst dies wirklich die Kanone dieser Station? Bindung und Materialschutz AKTIVIEREN? Bis zum sicheren Apply wird die Materiallieferung gesperrt. Kein Welt-NBT-Write durch Binden. Native GUI bleibt bedienbar.`,
          )
        ) {
          await api(alignmentUrl + '/bind', { method: 'POST', body: { binding, nonce: probe.nonce, confirm: true } });
          delete card.dataset.bindingDirty;
          toast('Blockbindung bestätigt. Jetzt die automatische Schematic-Vorbereitung aktivieren und speichern.');
        }
      }
      if (b.dataset.act === 'alignment-apply') {
        if (
          !confirm(
            'Nur gestoppte, ungestartete Kanone ohne Printer-Cache. Niemand darf während Apply die native GUI bedienen. Sichere Ausrichtung jetzt versuchen (kein Reset)?',
          )
        )
          return;
        const result = await api(alignmentUrl + '/apply', { method: 'POST', body: {} });
        toast(result.state === 'aligned' ? 'Ausrichtung live bestätigt.' : result.message);
      }
      if (b.dataset.act === 'delete') {
        if (!confirm(`${name} entfernen? Läuft der Computer noch, meldet er sich gleich wieder an.`)) return;
        await api('/api/cannons/' + encodeURIComponent(name), { method: 'DELETE' });
      }
      if (b.dataset.act === 'unassign') {
        if (!confirm(`Auftrag von ${name} aufheben? Reste gehen zurück ins ME, und eine laufende Kanone bekommt kein Material mehr.`)) return;
        await api('/api/cannons/' + encodeURIComponent(name), { method: 'PUT', body: { blueprint: null } });
      }
      if (b.dataset.act === 'upgrade') {
        if (!confirm('Die aktuelle Bauplan-Version zuweisen? Der bisherige Auftrag wird ersetzt.')) return;
        await api('/api/cannons/' + encodeURIComponent(name), { method: 'PUT', body: { blueprint: b.dataset.bp, version: null } });
      }
      if (b.dataset.act === 'prepare') {
        await api('/api/cannons/' + encodeURIComponent(name) + '/schematic/prepare', { method: 'POST', body: {} });
        toast('Aktueller Rest-Plan wird bei gestoppter Kanone eingesetzt.');
      }
      cannons.bumpRevision();
    } finally {
      cannons.busy.delete(name);
      b.disabled = false;
      b.blur();
      refreshQueue.request('cannon:' + name);
      refreshQueue.resume();
    }
  }),
);

const { configure: configureAccount, loadTokens, loadActivity, loadAdmin } = setupAccountTools({
  currentUser: () => me.user,
  when,
  ago,
  guard,
  toast,
  loadStatus,
});

// ---------- event-driven live sync ----------
async function refreshVisible(reason = 'topic', changedTopics = []) {
  if (
    !canRefreshWorkspace({
      tab: activeTab,
      hidden: document.hidden,
      authenticated: Boolean(me),
      editDialogOpen: $('editDialog').open,
      drawerOpen: $('drawer').open,
      activeElement: document.activeElement,
    })
  ) {
    return false;
  }
  const forceCatalog = reason === 'manual' || changedTopics.includes('erebor.catalog');
  if (reason === 'manual') etagFetcher.invalidate();
  if (forceCatalog) {
    ereborBlueprints.invalidate();
    cannonSites.invalidateCatalog();
  }
  const loaders = {
    overview: () => loadStatus({ forceCatalog }),
    coordinates: () => loadStatus({ forceCatalog }),
    snapshots: loadSnapshots,
    cannons: () => loadCannons(reason === 'manual' || reason === 'navigation'),
    'cannon-coordinates': () => cannonSites.load({ forceCatalog }),
    agent: loadTokens,
    activity: loadActivity,
    admin: loadAdmin,
  };
  const loader = loaders[activeTab];
  return loader ? loader() : false;
}

function handlePatch(msg) {
  if (!msg?.topic) return false;
  if (msg.topic.startsWith('erebor.queue:')) {
    return ereborQueue.applyPatch(msg.data);
  }
  if (msg.topic === 'erebor.fleet') {
    if (activeTab === 'cannons' && blueprintProject === 'erebor') {
      return equipment.applyPatch(msg.data);
    }
    if (activeTab === 'cannon-coordinates' && blueprintProject === 'erebor') {
      void cannonSites.load();
    }
    return true;
  }
  return true;
}

function renderSyncState(state) {
  updateSyncPill($('refreshStatus'), state, {
    onRefresh: () => void liveSync?.refreshNow('manual', currentTopics()),
  });
  const banner = $('syncErrorBanner');
  if (banner) {
    banner.hidden = !state.error;
    if (state.error) banner.textContent = 'Live-Verbindung gestört: ' + state.error;
  }
}

document.addEventListener('focusout', () =>
  setTimeout(() => {
    cannons.flushPending();
    refreshQueue.resume();
  }, 0),
);
document.addEventListener('visibilitychange', () => refreshQueue.resume());
$('drawer').addEventListener('close', () => refreshQueue.resume());
$('editDialog').addEventListener('close', () => refreshQueue.resume());

function routeFromHash() {
  const tab = location.hash.slice(1);
  const bpLink = /^bp=(.+)$/.exec(tab);
  closeDrawer();
  showTab(['overview', 'coordinates', 'snapshots', 'cannons', 'cannon-coordinates', 'agent', 'activity', 'admin'].includes(tab) ? tab : 'overview');
  if (bpLink) openBlueprint(decodeURIComponent(bpLink[1]));
}
window.addEventListener('hashchange', () => {
  if (me) routeFromHash();
});

(async () => {
  try {
    me = await api('/api/me');
    const collections = await cachedApi('/api/projects?includeArchived=1');
    campusArchived = !!collections.find(p => p.id === 'campus')?.archivedAt;
    $('blueprintProject').querySelector('[value="campus"]').textContent = campusArchived ? 'Campus (Archiv)' : 'Campus';
    if (blueprintProject === 'campus' && campusArchived && ['', '#overview'].includes(location.hash)) {
      location.replace('/projects?id=campus');
      return;
    }
    configureAccount();
    liveSync = connectLiveSync({
      topics: currentTopics(),
      fetchSnapshot: refreshVisible,
      onPatch: handlePatch,
      onState: renderSyncState,
      onAuthError: () => location.assign('/login'),
      fallbackIntervalMs: 30_000,
      immediate: false,
    });
    routeFromHash();
    if (!['#overview', '#coordinates'].includes(location.hash)) {
      $('liveLine').textContent = 'Gespeicherter Weltbestand unter Weltaufnahmen.';
    }
  } catch (e) {
    toast(e.message, true);
  }
})();
