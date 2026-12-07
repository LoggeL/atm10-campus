import { api as rawApi } from './campus-client.js?v=20261207-atm10-v1';
import { esc } from './format.js?v=20261207-atm10-v1';
import { renderFleetIssues } from './connection-status.js?v=20261207-atm10-v1';

const fleet = '/api/projects/erebor/cannon-sites';
const queue = '/api/projects/erebor/planfolge';
const button = (id, label, cls = 'c-btn c-btn--sm') =>
  '<button type="button" class="' + cls + '" data-command="' + id + '">' + label + '</button>';

export function fleetEquipment(root, { api = rawApi, admin, notify, getMeStatus = () => '', onFreshInspect = null }) {
  let snapshot = null;
  let epoch = 0;
  let busy = false;
  let lastMarkup = '';

  function render(data) {
    snapshot = data;
    const editors = admin();
    const recent = Math.max(0, ...(data.resume || []).map(r => r.expires));
    const results = new Map();
    for (const row of (data.resume || []).filter(r => r.expires === recent)) {
      const text = row.result || (Date.now() < row.expires ? 'Wartet auf Freigabe' : 'Zeitfenster abgelaufen');
      results.set(text, (results.get(text) || 0) + 1);
    }
    const configuredSupply = (data.supplySettings || []).filter(s => s.configured).length;
    const totalSupply = (data.supplySettings || []).length;
    const meChip = getMeStatus();
    const issuesHtml = renderFleetIssues(data.diagnostics || []);

    const html =
      '<section class="c-panel c-panel--fluix fleet-overview">' +
      '<div class="c-panel-head fleet-overview-head">' +
      '<div><p class="c-eyebrow">Erebor · Flottenbetrieb</p><h2>Steuerung &amp; Versorgung</h2></div>' +
      '<div class="fleet-status-strip">' +
      '<span class="c-badge ' + (data.enabled ? 'c-badge--ok' : 'c-badge--warn') + '">Zusatzkanonen: ' + (data.enabled ? 'freigegeben' : 'pausiert') + '</span>' +
      '<span class="c-badge ' + (data.stoneOrders ? 'c-badge--fluix' : 'c-badge--neutral') + '">Steinbestellung K02: ' + (data.stoneOrders ? 'aktiv' : 'aus') + '</span>' +
      '<span class="c-badge ' + (data.autoLoad ? 'c-badge--ok' : 'c-badge--warn') + '">Auto-Nachlegen: ' + (data.autoLoad ? 'aktiv' : 'pausiert') + '</span>' +
      '<span class="c-badge ' + (configuredSupply === totalSupply && totalSupply > 0 ? 'c-badge--ok' : 'c-badge--neutral') + '">Puffer: ' + configuredSupply + ' / ' + totalSupply + '</span>' +
      '</div></div>' +
      '<div class="fleet-clusters">' +
      // Cluster 1: Flottensteuerung
      '<div class="fleet-cluster">' +
      '<p class="fleet-cluster-label">Flottensteuerung</p>' +
      (editors
        ? '<div class="c-row">' +
          button('start', 'Dreierbetrieb starten', 'c-btn c-btn--primary c-btn--chamfer c-btn--sm') +
          (data.staleQueue
            ? ''
            : button('reload', data.autoLoad ? 'Nachlegen pausieren' : 'Nachlegen aktivieren')) +
          button('helpers', data.enabled ? 'Helfer pausieren' : 'Helfer freigeben') +
          button('resume', 'Steinaufträge fortsetzen') +
          '</div>'
        : '<p class="muted">Nur Admins können die Flottenautomatik umschalten.</p>') +
      (results.size
        ? '<p class="c-footnote c-mono">' + [...results].map(([s, n]) => n + ' × ' + esc(s)).join(' · ') + '</p>'
        : '') +
      '</div>' +
      // Cluster 2: Materialversorgung
      '<div class="fleet-cluster">' +
      '<div class="fleet-cluster-head"><p class="fleet-cluster-label">Materialversorgung</p>' +
      (meChip ? '<span class="c-badge c-badge--fluix fleet-me-chip" data-me-chip>' + esc(meChip) + '</span>' : '<span class="c-badge c-badge--neutral fleet-me-chip" data-me-chip>ME-Bestand …</span>') +
      '</div>' +
      '<div class="c-row">' +
      (editors
        ? button('supply', 'Puffer 16 Stacks / 64 Pulver setzen') +
          button('stone', data.stoneOrders ? 'Steinbestellung K02 aus' : 'Steinbestellung K02 an', 'c-btn c-btn--tech c-btn--sm')
        : '') +
      '<a class="c-btn c-btn--sm" href="/assets/erebor-me-auftrag.html">Connecting-Blöcke ↗</a>' +
      '</div></div>' +
      // Cluster 3: Diagnose & Wartung
      '<div class="fleet-cluster">' +
      '<p class="fleet-cluster-label">Diagnose &amp; Wartung</p>' +
      '<div class="c-row">' +
      (onFreshInspect ? '<button type="button" class="c-btn c-btn--sm c-btn--tech" data-command="fresh-inspect">Live prüfen</button>' : '') +
      '<a class="c-btn c-btn--sm c-btn--ghost" href="/assets/erebor-shared-v5.zip">Kistensteuerung V5</a>' +
      '<a class="c-btn c-btn--sm c-btn--ghost" href="/assets/erebor-solid-v6.zip">Massiv-Update V6</a>' +
      (editors ? '<a class="c-btn c-btn--sm c-btn--ghost" href="' + queue + '/drucker-reparatur.zip">Druckerreparatur (.zip)</a>' : '') +
      '</div>' +
      '<p class="c-footnote c-mono">Controller ' + esc(data.chestController ?? 'unbekannt') + ' · Kistentracker ' + esc(data.chestTracker ?? 'unbekannt') + ' · A/B/C teilen je eine Materialkiste (K09: C unter Kiste).</p>' +
      '</div>' +
      '</div>' +
      issuesHtml +
      '</section>';

    if (html !== lastMarkup) {
      const opened = [...root.querySelectorAll('details[open]')].map(d => d.querySelector('summary')?.textContent);
      const focus = root.contains(document.activeElement) ? document.activeElement.dataset.command : null;
      root.innerHTML = html;
      for (const details of root.querySelectorAll('details')) {
        details.open = opened.includes(details.querySelector('summary')?.textContent);
      }
      if (focus) root.querySelector('[data-command="' + focus + '"]')?.focus({ preventScroll: true });
      lastMarkup = html;
    }
  }

  function applyPatch(data) {
    if (busy || !data) return false;
    render(data);
    return true;
  }

  function setMeChip(text) {
    const chip = root.querySelector('[data-me-chip]');
    if (chip && chip.textContent !== text) chip.textContent = text;
  }

  async function refresh() {
    if (busy) return;
    const seq = ++epoch;
    try {
      const data = await api(fleet + '/dreierbetrieb?format=json');
      if (seq !== epoch) return;
      render(data);
    } catch (error) {
      if (seq === epoch) {
        snapshot = null;
        lastMarkup = '';
        root.innerHTML = '<div class="c-notice c-notice--danger" role="alert">Flottenbetrieb nicht verfügbar: ' + esc(error.message) + '</div>';
      }
    }
  }

  root.addEventListener('click', async event => {
    const id = event.target.closest('[data-command]')?.dataset.command;
    if (!id || busy) return;
    if (id === 'fresh-inspect' && onFreshInspect) {
      const btn = event.target.closest('[data-command]');
      btn.disabled = true;
      try {
        await onFreshInspect();
      } catch (err) {
        notify(err.message, true);
      } finally {
        btn.disabled = false;
      }
      return;
    }
    if (!snapshot || !admin()) return;
    const { version, enabled, stoneOrders, autoLoad } = snapshot;
    const commands = {
      reload: [queue, { action: autoLoad ? 'pause' : 'prepare', version }],
      helpers: [queue + '/dreierbetrieb', { version, enabled: !enabled }],
      start: [queue + '/dreierbetrieb', { version, enabled: true, allMains: true }],
      resume: [queue + '/fortsetzen', { version }],
      supply: [fleet + '/materialpuffer', undefined],
      stone: ['/api/cannons/erebor-K02', { options: { stoneAutoCraft: !stoneOrders } }, 'PUT'],
    };
    const spec = commands[id];
    if (!spec) return;
    const [url, body, method = 'POST'] = spec;
    ++epoch;
    busy = true;
    root.querySelectorAll('button').forEach(b => (b.disabled = true));
    try {
      const result = await rawApi(url, { method, body });
      notify(id === 'resume' ? result.queued.length + ' Kanonen zum Fortsetzen vorgemerkt.' : 'Gespeichert.');
    } catch (error) {
      notify(error.message, true);
    } finally {
      busy = false;
      lastMarkup = '';
      await refresh();
    }
  });

  return { refresh, applyPatch, setMeChip };
}
