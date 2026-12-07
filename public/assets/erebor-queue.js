import { linkStation } from './campus-client.js?v=20261207-atm10-v1';
import { fmt } from './format.js?v=20261207-atm10-v1';

const base = '/api/projects/erebor/planfolge';
const positions = Array.from({ length: 37 }, (_, i) => 'K' + String(i + 1).padStart(2, '0'));
const labels = {
  noGunpowder: 'Schießpulver fehlt',
  targetNotLoaded: 'Wartet auf Zielchunk',
  missingBlock: 'Baumaterial fehlt',
  missingItem: 'Baumaterial fehlt',
};

const TONE_BADGE = {
  working: 'c-badge--fluix',
  ready: 'c-badge--ok',
  waiting: 'c-badge--warn',
  offline: 'c-badge--neutral',
};

export function fleetState(r) {
  const n = r?.live;
  if (!n || !Number.isFinite(n.at) || Math.abs(Date.now() - n.at) >= 45000) {
    return { title: r?.file ? 'Keine aktuelle Rückmeldung' : 'Kein bestätigter Plan', tone: 'offline' };
  }
  if (n.state === 'RUNNING') return { title: 'Baut', tone: 'working' };
  if (labels[n.status]) return { title: labels[n.status], tone: 'waiting' };
  if (n.state === 'PAUSED' && n.status === 'ready') return { title: 'Startbereit', tone: 'ready' };
  if (n.state === 'PAUSED') return { title: 'Pausiert', tone: 'ready' };
  if (n.state === 'STOPPED') return { title: 'Gestoppt', tone: 'ready' };
  return { title: 'Unbekannt', tone: 'offline' };
}

export function setupEreborQueue({ api, admin, active, notify, onStatus, onSite }) {
  const root = document.getElementById('ereborQueue');
  const find = selector => root.querySelector(selector);
  const picker = find('[data-station-picker]');
  const start = find('[data-start]');
  const auto = find('[data-auto]');
  for (const id of positions) picker.add(new Option(id, id));
  const initial = new URL(location.href).searchParams.get('kanone');
  let site = positions.includes(initial) ? initial : 'K01';
  let last = null;
  let busy = false;
  let view = 'open';
  let generation = 0;
  let loading = null;

  const current = () => last?.stations?.find(r => r.site === site);
  const setText = (selector, value) => {
    const element = find(selector);
    if (element && element.textContent !== value) element.textContent = value;
  };
  const queue = () => (last?.queue?.site === site ? last.queue : null);

  function draw() {
    picker.value = site;
    picker.disabled = busy;
    linkStation(site);
    const progressLink = find('[data-progress-link]');
    if (progressLink) progressLink.href = '/erebor/dashboard?kanone=' + site;
    const r = current();
    const s = fleetState(r);
    const live = s.tone !== 'offline' ? r?.live : null;
    const plans = queue();
    const editable = admin() && !!last && !last.stale && !busy;
    setText('[data-catalog-heading]', 'Abschnitte für ' + site);
    setText('[data-native]', s.title);
    const nativeEl = find('[data-native]');
    if (nativeEl) nativeEl.className = `c-badge ${TONE_BADGE[s.tone] || 'c-badge--neutral'} fleet-pill ${s.tone}`;
    setText('[data-job]', r?.file || 'Kein Bauplan eingelegt');
    setText('[data-fuel]', live ? fmt(live.fuel) + ' Schüsse' : 'Unbekannt');
    setText(
      '[data-target]',
      live ? (live.target ? live.target.join(' / ') : live.chunks ? 'Blöcke im Flug' : 'Bei Baustart') : 'Unbekannt',
    );
    const next = plans?.pending?.[0];
    const waitingEl = find('[data-waiting]');
    if (waitingEl) {
      waitingEl.hidden = !next;
      if (next) waitingEl.textContent = 'Als Nächstes · ' + next;
    }
    for (const tab of root.querySelectorAll('[data-list]')) {
      tab.setAttribute('aria-pressed', String(tab.dataset.list === view));
    }
    auto.disabled = !editable || (!r?.automatic && !plans);
    auto.setAttribute('aria-pressed', String(!!r?.automatic));
    auto.textContent = r?.automatic ? 'Automatik ausschalten' : 'Automatik starten';
    start.disabled =
      !editable ||
      !live ||
      s.tone !== 'ready' ||
      !!r?.automatic ||
      !r?.upload ||
      !!last.waiting?.some(w => w.site === site);
    start.textContent = s.tone === 'working' ? 'Kanone baut' : 'Einmal starten';
    const hint = r?.automatic
      ? 'Automatik aktiv. Jeder offene Abschnitt wird der Reihe nach geladen und gestartet.'
      : 'Die Automatik arbeitet alle offenen Abschnitte dieser Kanone ab.';
    const problem = r?.status && !r.inserted && !r.status.startsWith('Fertig') ? r.status : '';
    setText(
      '[data-hint]',
      !admin() ? 'Zum Starten als Admin anmelden.' : problem && r?.automatic ? hint + ' ' + problem : hint,
    );
  }

  function applyPatch(data) {
    if (!data || !active()) return false;
    if (data.queue?.site && data.queue.site !== site) return false;
    last = data;
    draw();
    onStatus?.();
    return true;
  }

  async function refresh() {
    if (!active() || document.hidden) return;
    if (loading) return loading;
    const marker = generation;
    const requested = site;
    const pending = api(base + '?view=orders&site=' + encodeURIComponent(requested))
      .then(data => {
        if (marker !== generation || !active()) return;
        last = data;
        draw();
        onStatus?.();
      })
      .catch(e => {
        if (marker === generation) {
          last = null;
          draw();
          setText('[data-hint]', e.message);
          onStatus?.();
        }
      });
    loading = pending;
    try {
      await pending;
    } finally {
      if (loading === pending) loading = null;
    }
  }

  async function afterChange() {
    generation++;
    loading = null;
    await refresh();
  }

  async function action(fn) {
    if (busy) return;
    busy = true;
    draw();
    try {
      await fn();
    } catch (e) {
      notify(e.message, true);
    } finally {
      busy = false;
      await afterChange();
      draw();
    }
  }

  picker.onchange = () => {
    if (busy || !positions.includes(picker.value) || picker.value === site) return;
    site = picker.value;
    view = 'open';
    const url = new URL(location.href);
    url.searchParams.set('kanone', site);
    history.replaceState(null, '', url);
    draw();
    onSite?.(site);
    void afterChange();
  };

  for (const tab of root.querySelectorAll('[data-list]')) {
    tab.onclick = () => {
      view = tab.dataset.list;
      draw();
      onSite?.(site);
    };
  }

  auto.onclick = () => {
    if (!auto.disabled) {
      void action(() => api(base + '/automatik', { method: 'POST', body: { site, version: last.version, enabled: !current()?.automatic } }));
    }
  };

  start.onclick = () => {
    const r = current();
    if (!r || start.disabled) return;
    void action(async () => {
      const result = await api(base + '/start', {
        method: 'POST',
        body: { site, version: last.version, upload: r.upload, file: r.file, sha256: r.sha256 },
      });
      notify(result.waiting ? site + ' wartet auf Create.' : site + ' gestartet.');
    });
  };

  async function loadPlan(b, version) {
    const receipt = await api(base + '/laden', {
      method: 'POST',
      body: { version, sourceVersion: b.version, part: b.part, revision: b.revision, site: b.cannon, file: b.fileName, sha256: b.sha256 },
    });
    await afterChange();
    return receipt;
  }

  async function promote(b, version) {
    await api(base + '/vorziehen', { method: 'POST', body: { site: b.cannon, version, file: b.id, sha256: b.sha256 } });
    await afterChange();
  }

  function loadedStatus(file, hash) {
    const name = file.replace(/\.nbt$/, '');
    const station = last?.stations?.find(r => r.file === name);
    if (station?.live) return station.sha256 === hash ? fleetState(station).title : 'Restplan eingelegt';
    if (queue()?.done.some(row => row.name === name)) return 'Erledigt';
    if (queue()?.preferred.includes(name)) return 'Vorgezogen';
    return null;
  }

  draw();
  return { refresh, applyPatch, loadPlan, promote, site: () => site, queue, view: () => view, station: current, loadedStatus };
}
