import { esc, fmt } from './format.js?v=20261207-atm10-v1';
import { renderConnectionIssues } from './connection-status.js?v=20261207-atm10-v1';

export function cannonSiteRows(project, prepared) {
  if (prepared.version !== project.version) throw Error('Der Projektstand wurde geändert. Bitte erneut aktualisieren.');
  return (project.plan.cannonLayout?.stations || [])
    .filter(s => Array.isArray(s.position) && s.position.length === 3 && s.position.every(Number.isSafeInteger))
    .map(s => {
      const packages = prepared.packages.filter(p => p.cannon === s.id);
      const [x, y, z] = s.position;
      return {
        ...s,
        x,
        y,
        z,
        foundationY: y - 1,
        start: s.id === project.plan.cannonLayout.nearEntrance,
        packages: packages.length,
        files: packages.reduce((n, p) => n + p.fileCount, 0),
        unknown: packages.reduce((n, p) => n + p.unknown, 0),
      };
    });
}

export function renderCannonSites(project, prepared, progress = {}, diagnostics = [], physical = []) {
  const rows = cannonSiteRows(project, prepared);
  const start = rows.find(s => s.start);
  const id = encodeURIComponent(project.id);
  const position = s => `X ${s.x} / Y ${s.y} / Z ${s.z}`;
  const map = s => `/viewer?project=${id}#area=cannon:${encodeURIComponent(s.id)}&pv=cannons`;
  const state = s => progress[s.id] || { placed: false, ready: false, version: 0 };
  const checkboxes = s => {
    const { placed, ready, version } = state(s);
    return `<div class="cannon-checks" data-site="${esc(s.id)}" data-revision="${version}" data-project-version="${project.version}"><label class="c-check"><input type="checkbox" data-placed ${placed ? 'checked' : ''} aria-label="${esc(s.id)} aufgestellt">Aufgestellt</label><label class="c-check"><input type="checkbox" data-ready ${ready ? 'checked' : ''} ${placed ? '' : 'disabled'} aria-label="${esc(s.id)} betriebsbereit">Betriebsbereit</label></div>`;
  };
  return `<div class="c-stack">
    <p class="intro">${esc(project.name || 'Erebor')} · Projektversion ${esc(project.version)} · ${fmt(rows.length)} geplante Kanonenplätze für die Steinfüllung.</p>
    ${start ? `<div class="c-panel c-panel--gold cannon-site-start"><div><p class="c-eyebrow">Startplatz · ${esc(start.id)}</p><strong class="c-mono">${position(start)}</strong><p class="c-footnote">Fundamentblock: Y${start.foundationY} · ${fmt(start.packages)} Pakete / ${fmt(start.files)} Schematics bereit</p></div><div class="c-row"><button type="button" class="c-btn c-btn--sm" data-copy-cannon="${start.x} ${start.y} ${start.z}">Kopieren: X / Y / Z</button><a class="c-btn c-btn--tech c-btn--sm" href="${map(start)}">${esc(start.id)} auf der Karte</a></div></div>` : ''}
    <div class="c-meta-strip">
      <span><strong>X / Y / Z</strong> bezeichnet den Kanonenblock (Fundament 1 Block darunter).</span>
      <span class="c-badge c-badge--ok">${rows.filter(s => state(s).placed).length} / ${rows.length} aufgestellt</span>
      <span class="c-badge c-badge--fluix">${rows.filter(s => state(s).ready).length} betriebsbereit</span>
    </div>
    <div class="c-row"><a class="c-btn c-btn--sm" href="/app?project=erebor#cannons">Geräte &amp; Versorgung</a><a class="c-btn c-btn--sm" href="/app?project=${id}#overview">Baupläne öffnen</a><a class="c-btn c-btn--sm" href="/projects?id=${id}#cannon-sites">Projektkarte</a><a class="c-btn c-btn--sm" href="/api/projects/erebor/cannon-sites/wireless?format=html">Funkverbindungen</a><a class="c-btn c-btn--sm" href="/api/projects/erebor/cannon-sites/installer.zip">Serverinstallation K01–K37 (.zip)</a></div>
    ${physical.length ? `<details class="c-accordion" data-physical><summary>Vermessene Positionen von A, B, C und Kiste</summary><div class="c-accordion-body"><div class="c-table-wrap"><table class="c-table--dense"><thead><tr><th>Station</th><th>A</th><th>B</th><th>C</th><th>Kiste</th></tr></thead><tbody>${physical.map(row => '<tr><th class="c-mono">' + esc(row.site) + '</th>' + ['main', 'B', 'C', 'chest'].map(k => '<td class="c-mono">' + esc(row[k].join(' / ')) + '</td>').join('') + '</tr>').join('')}</tbody></table></div></div></details>` : ''}
    <div class="c-table-wrap cannon-site-table" role="region" aria-label="Geplante Kanonenkoordinaten" tabindex="0"><table class="c-table--dense"><thead><tr><th>Platz</th><th>X</th><th>Y</th><th>Z</th><th>Fundament Y</th><th>Status</th><th>Steinpakete</th><th>Aktion</th></tr></thead><tbody>${rows.map(s => `<tr${s.start ? ' class="cannon-site-highlight"' : ''}><th scope="row" class="c-mono">${esc(s.id)}${s.start ? ' · Start' : ''}</th><td class="c-mono">${s.x}</td><td class="c-mono">${s.y}</td><td class="c-mono">${s.z}</td><td class="c-mono">${s.foundationY}</td><td>${checkboxes(s)}${diagnostics.find(d => d.name === s.id) ? renderConnectionIssues(diagnostics.find(d => d.name === s.id)) : ''}</td><td>${s.packages ? `${fmt(s.packages)} Pakete · ${fmt(s.files)} Schematics${s.unknown ? `<div class="warn">${fmt(s.unknown)} Abschnitte noch unbekannt</div>` : ''}` : 'Noch keine veröffentlicht'}</td><td><div class="c-row"><button type="button" class="c-btn c-btn--sm" data-copy-cannon="${s.x} ${s.y} ${s.z}" aria-label="Koordinaten von ${esc(s.id)} kopieren">Kopieren</button><a class="c-btn c-btn--sm c-btn--tech" href="${map(s)}">Karte</a></div></td></tr>`).join('')}</tbody></table></div>
  </div>`;
}

export function createCannonSites({ api, element, getProject, isActive, notify }) {
  let sequence = 0;
  let saving = false;
  let lastMarkup = '';
  let cachedPrepared = null; // { version, data }

  element.addEventListener('change', async event => {
    const input = event.target;
    const cell = input.closest('[data-site]');
    if (!cell || saving || !isActive()) return;
    saving = true;
    ++sequence;
    const project = getProject();
    const placed = cell.querySelector('[data-placed]').checked;
    const ready = placed && cell.querySelector('[data-ready]').checked;
    element.querySelectorAll('[data-site] input').forEach(box => (box.disabled = true));
    try {
      await api('/api/projects/' + encodeURIComponent(project) + '/cannon-sites/' + encodeURIComponent(cell.dataset.site) + '/status', {
        method: 'PUT',
        body: { projectVersion: Number(cell.dataset.projectVersion), baseVersion: Number(cell.dataset.revision), placed, ready },
      });
      notify(cell.dataset.site + ' gespeichert.');
    } catch (error) {
      notify(error.message, true);
    } finally {
      saving = false;
      lastMarkup = '';
      if (isActive()) await load().catch(error => notify(error.message, true));
    }
  });

  element.addEventListener('click', async e => {
    const button = e.target.closest('[data-copy-cannon]');
    if (!button) return;
    try {
      await navigator.clipboard.writeText(button.dataset.copyCannon);
      notify('Kanonenkoordinaten kopiert: ' + button.dataset.copyCannon);
    } catch {
      notify('Kopieren nicht möglich. Die Koordinaten stehen in der Tabelle.', true);
    }
  });

  async function load({ forceCatalog = false } = {}) {
    if (saving) return;
    const seq = ++sequence;
    const selected = getProject();
    if (selected !== 'erebor') {
      lastMarkup = '';
      element.innerHTML =
        '<div class="c-panel"><p>Für den Campus ist kein festes Netz geplanter Kanonenplätze hinterlegt. Die erkannten Positionen eurer verbundenen Kanonen stehen unter <a href="#cannons">Steuerung</a>.</p><p class="muted">Wähle oben das Bauprojekt <strong>Erebor</strong>, um dessen Aufstellkoordinaten zu sehen.</p></div>';
      return;
    }
    try {
      const project = await api('/api/projects/erebor');
      const preparedPromise =
        !forceCatalog && cachedPrepared?.version === project.version
          ? Promise.resolve(cachedPrepared.data)
          : api('/api/projects/erebor/stone/prepared?version=' + project.version).then(data => {
              cachedPrepared = { version: project.version, data };
              return data;
            });
      const [prepared, progress, fleet] = await Promise.all([
        preparedPromise,
        api('/api/projects/erebor/cannon-sites/status'),
        api('/api/projects/erebor/cannon-sites/dreierbetrieb?format=json'),
      ]);
      if (seq !== sequence || getProject() !== selected || !isActive()) return;
      if (progress.projectVersion !== project.version) throw Error('Der Projektstand wurde geändert. Bitte erneut aktualisieren.');
      const html = renderCannonSites(project, prepared, progress.sites, fleet.diagnostics || [], fleet.stations || []);
      if (html !== lastMarkup) {
        const open = element.querySelector('[data-physical]')?.open;
        element.innerHTML = html;
        lastMarkup = html;
        if (open) element.querySelector('[data-physical]').open = true;
      }
    } catch (error) {
      if (seq === sequence && getProject() === selected && isActive()) {
        lastMarkup = '';
        element.innerHTML = `<div class="c-notice c-notice--danger" role="alert">Aufstellkoordinaten konnten nicht geladen werden: ${esc(error.message)}</div>`;
      }
      throw error;
    }
  }

  return {
    load,
    invalidateCatalog() { cachedPrepared = null; },
  };
}
