import { esc, fmt, formatBerlinDateTime } from './format.js?v=20261214-hive-2';
import { coordinateFields, placementCard, coordinateListText } from './placement.js?v=20261214-hive-2';
import { blueprintPreview } from './blueprint-preview.js?v=20261214-hive-2';

export function preparedBlueprints(project, packages) {
  return packages.flatMap(p =>
    p.files.map((f, i) => ({
      ...f,
      id: f.fileName.replace(/\.nbt$/i, ''),
      project: project.id,
      version: p.version,
      part: p.part,
      order: i,
      savedAt: p.savedAt,
      sourceRegions: p.sourceRegions,
      name: `Erebor · ${p.cannon} · Paket ${String(p.part).padStart(2, '0')} · ${f.tile}`,
      download: `/api/projects/${encodeURIComponent(project.id)}/stone/prepared/${encodeURIComponent(p.cannon)}/${p.part}/${encodeURIComponent(f.tile)}.nbt?version=${p.version}`,
      packageDownload: `/api/projects/${encodeURIComponent(project.id)}/stone/prepared/${encodeURIComponent(p.cannon)}/${p.part}.zip?version=${p.version}`,
    })),
  );
}

export function filterPreparedBlueprints(items, query, packet = '') {
  const q = query.trim().toLocaleLowerCase('de');
  return items.filter(
    b =>
      (!packet || (b.packet || b.cannon + ':' + b.part) === packet) &&
      (!q || `${b.name} ${b.fileName} ${b.origin.join(' ')}`.toLocaleLowerCase('de').includes(q)),
  );
}

export function architectureBlueprints(project, packages) {
  return packages.flatMap(p =>
    p.files.map(f => ({
      ...f,
      project: project.id,
      version: p.version,
      revision: p.revision,
      part: p.id,
      packet: 'architecture:' + p.group,
      savedAt: p.savedAt,
      sourceRegions: p.sourceRegions,
      name: `${f.kind === 'clear' ? 'Aushub' : 'Bau'} · ${p.title} · ${f.cannon} · Y${f.origin[1]}`,
      download: `/api/projects/${project.id}/architecture/${p.id}/${f.id}.nbt?version=${p.version}&revision=${p.revision}`,
      packageDownload: `/api/projects/${project.id}/architecture/${p.id}.zip?version=${p.version}&revision=${p.revision}`,
    })),
  );
}

export const projectBlueprintPreview = (b, options = {}) =>
  blueprintPreview(b, { ...options, source: b.download.replace(/\.nbt\?/, '/preview.png?') });

export function createProjectBlueprints({
  api,
  isSelected,
  closeDrawer,
  loadedStatus = () => null,
  admin = () => false,
  loadPlan,
  notify,
  getSite = () => null,
  getQueue = () => null,
  getView = () => 'open',
  getStation = () => null,
  promote,
}) {
  const $ = id => document.getElementById(id);
  let items = [];
  let packages = [];
  let version = null;
  let limit = 150;
  let catalog = {};
  let catalogLoaded = false;
  let renderKey = '';

  const materialList = b =>
    Object.entries(b.materials || { 'minecraft:stone': b.blocks })
      .sort((a, b) => b[1] - a[1])
      .map(([name, n]) => {
        const c = catalog[name] || { icon: '/assets/erebor-palette/' + name.replace(':', '__') + '.png' };
        return `<div class="material-label">${c?.icon ? `<span class="c-slot c-slot--md"><img width="32" height="32" src="${esc(c.icon)}" alt="" loading="lazy"></span>` : ''}<span><strong>${fmt(n)} ${esc(c?.name || name.split(':')[1].replaceAll('_', ' '))}</strong>${name.endsWith('_connecting') ? ' · <span class="c-badge c-badge--gold">Connecting</span>' : ''}<br><span class="muted c-mono">${esc(name)}</span></span></div>`;
      })
      .join('');

  const byId = new Map();
  const submitting = new Set();

  function esgarothPackages(published) {
    const available = published.filter(p => (p.group === 'E25' || p.group === 'E26') && p.files.length);
    $('esgarothPackages').hidden = !available.length;
    if (!available.length) return;
    const select = $('esgarothPackage');
    const previous = select.value;
    select.innerHTML = available.map(p => `<option value="${esc(p.id)}">${esc(p.id)} · ${esc(p.title)}</option>`).join('');
    select.value = available.some(p => p.id === previous) ? previous : available[0].id;
    function showPackage() {
      const p = available.find(p => p.id === select.value);
      const files = p.files.map(f => byId.get(f.id));
      $('esgarothZip').href = files[0].packageDownload;
      $('esgarothCount').textContent = `${p.id} · ${files.length} Schematics`;
      $('esgarothFiles').innerHTML = files
        .map(
          f =>
            `<tr><td><button class="text-button blueprint-entry" data-stone-id="${esc(f.id)}">${projectBlueprintPreview(f, { size: 'small' })}<span>${f.kind === 'clear' ? 'Aushub' : 'Bau'} · Y${esc(f.origin[1])}</span></button></td><td>${esc(f.cannon)}</td><td class="c-mono">${esc(f.origin.join(' / '))}</td><td><a class="c-btn c-btn--sm" href="${esc(f.download)}" download>NBT</a></td></tr>`,
        )
        .join('');
    }
    select.onchange = showPackage;
    showPackage();
  }

  function loadButton(b) {
    const supported = /^K[0-9]{2}$/.test(b.cannon);
    const hint = !supported
      ? 'Für diese Plattform wurde noch keine Kanone bestätigt.'
      : !admin()
        ? 'Zum Einlegen als Admin anmelden.'
        : 'In ' + b.cannon + ' einlegen';
    return `<button type="button" class="c-btn c-btn--sm" data-load-plan="${esc(b.id)}" title="${esc(hint)}" ${admin() && supported ? '' : 'disabled'}>Bauplan laden</button> <span class="cell-note" data-load-state="${esc(b.id)}" aria-live="polite"></span>`;
  }

  function updateLoadStates() {
    for (const el of document.querySelectorAll('[data-load-state]')) {
      const b = byId.get(el.dataset.loadState);
      if (!b) continue;
      const value = submitting.has(b.id) ? 'Wird angefordert …' : loadedStatus(b.fileName, b.sha256) || '';
      if (el.textContent !== value) el.textContent = value;
    }
  }

  async function selectPlan(b) {
    if (!b || !admin() || submitting.has(b.id)) return;
    submitting.add(b.id);
    updateLoadStates();
    try {
      const receipt = await loadPlan(b, version);
      notify(receipt.status === 'loaded' ? b.cannon + ' hat diesen Bauplan schon eingelegt.' : b.cannon + ' hat die Ladeanforderung erhalten.');
    } catch (e) {
      notify(e.message, true);
    } finally {
      submitting.delete(b.id);
      updateLoadStates();
    }
  }

  function rows() {
    const queue = getQueue();
    const station = getStation();
    const doneView = getView() === 'done';
    if (!queue) {
      $('bpRows').innerHTML = '<tr><td colspan="5" class="muted">Baufolge wird geladen …</td></tr>';
      $('stoneBlueprintCount').textContent = '';
      return;
    }
    const order = doneView
      ? queue.done.slice().sort((a, b) => (b.at || '').localeCompare(a.at || '')).map(r => r.name)
      : [...new Set([station?.file, ...queue.pending].filter(Boolean))];
    const dates = new Map(queue.done.map(r => [r.name, r.at]));
    const positions = new Map(queue.pending.map((name,i)=>[name,i+1]));
    const preferred = new Set(queue.preferred);
    const search = $('search').value.trim().toLowerCase();
    const list = order
      .map((id, index) => ({ id, index, b: byId.get(id) }))
      .filter(({ id, b }) => !search || (id + ' ' + (b?.name || '') + ' ' + (b?.origin || []).join(' ')).toLowerCase().includes(search));
    const fallback = [];
    const visible = list
      .filter(({ id, b }, index) => index < limit || b?.kind || station?.file === id)
      .map(({ id, b }) => {
        const current = station?.file === id && !doneView;
        const number = positions.get(id) || 0;
        const state = doneView
          ? 'Erledigt'
          : current
            ? loadedStatus(id + '.nbt', b?.sha256) || 'Eingelegt'
            : preferred.has(id)
              ? 'Vorgezogen'
              : number === 1
                ? 'Als Nächstes'
                : 'Offen';
        const progress = doneView
          ? dates.get(id)
            ? formatBerlinDateTime(dates.get(id))
            : 'Abgeschlossen'
          : current && station.live
            ? fmt(station.live.placed) + ' / ' + fmt(station.blocks)
            : 'Offen';
        const count = b?.blocks == null ? '' : fmt(b.blocks) + ' ' + (b.kind === 'clear' ? 'Luftzellen' : 'Blöcke');
        const priority = b && !doneView && !current && number > 1 && admin() ? `<button class="c-btn c-btn--sm" data-promote="${esc(id)}">Vorziehen</button>` : '';
        const load = b && !doneView && !current && !station?.automatic ? loadButton(b) : '';
        const links = b ? `<button class="text-button" data-stone-id="${esc(id)}">Details</button> <a class="c-btn c-btn--sm" href="${esc(b.download)}" download>NBT</a>` : '';
        const badgeCls = doneView ? 'c-badge--ok' : current ? 'c-badge--gold' : preferred.has(id) ? 'c-badge--fluix' : 'c-badge--neutral';
        const row = `<tr class="click" data-stone-id="${esc(id)}"><td><div class="blueprint-entry">${b ? projectBlueprintPreview(b) : ''}<span><button class="text-button blueprint-name">${esc(b?.name || id)}</button><span class="muted c-mono blueprint-file">${esc(id)}.nbt</span><span class="cell-note">${esc(count)}</span></span></div></td><td><span class="c-badge ${badgeCls}">${esc(state)}</span>${number && !doneView ? `<div class="cell-note">Platz ${number}</div>` : ''}</td><td class="c-mono">${b ? (b.revision ? 'R' + b.revision : 'v' + b.version) : ''}</td><td class="c-mono">${esc(progress)}</td><td><div class="c-row">${priority}${load}${links}</div></td></tr>`;
        if (b && !b.kind && !current) {
          fallback.push(row);
          return '';
        }
        return row;
      })
      .join('');
    $('bpRows').innerHTML =
      visible +
        (fallback.length
          ? '<tr><td colspan="5"><details data-regular-fallback><summary>Reguläre Cleanstone-Fallbackpläne · ' +
            fmt(fallback.length) +
            ' angezeigt</summary><div class="c-accordion-body"><p class="muted">Beibehaltene Katalogpläne, keine zusätzliche Massiv-Restmenge. Automatische Auswahl unverändert; exakte voxelweise Abdeckung nicht nachgewiesen.</p><table class="blueprint-table stack-table"><thead><tr><th>Bauplan</th><th>Status</th><th>Version</th><th>Fortschritt</th><th>Aktion</th></tr></thead><tbody>' +
            fallback.join('') +
            '</tbody></table></div></details></td></tr>'
          : '') ||
      '<tr><td colspan="5" class="muted">' +
        (search
          ? 'Keine passenden Abschnitte.'
          : doneView
            ? 'Noch kein bestätigter Abschluss.'
            : 'Alle veröffentlichten Abschnitte sind abgearbeitet.') +
        '</td></tr>';
    $('stoneBlueprintCount').innerHTML =
      `${fmt(list.length)} ${doneView ? 'erledigte Abschnitte' : 'Abschnitte in der Baufolge'} · ${esc(getSite())} ${list.length > limit ? '<button class="c-btn c-btn--sm" id="moreErebor">Weitere 150 anzeigen</button>' : ''}`;
    if ($('moreErebor')) {
      $('moreErebor').onclick = () => {
        limit += 150;
        rows();
      };
    }
  }

  function refreshQueue() {
    const q = getQueue();
    const s = getStation();
    const key = JSON.stringify([getView(), q, s?.file, s?.automatic, s?.live?.state, s?.live?.status]);
    if (key !== renderKey) {
      renderKey = key;
      rows();
    } else if (s?.file && s.live && getView() === 'open') {
      const row = $('bpRows').querySelector('tr[data-stone-id="' + CSS.escape(s.file) + '"]');
      if (row) row.cells[3].textContent = fmt(s.live.placed) + ' / ' + fmt(s.blocks);
    }
    updateLoadStates();
  }

  function coordinates() {
    const list = filterPreparedBlueprints(items, $('coordinateSearch').value).filter(b => b.kind !== 'clear');
    $('coordinateCount').textContent =
      `${Math.min(300, list.length)} von ${list.length} Bauplänen · bei vielen Treffern nach Bauteil oder Dateiname suchen. Aushub nutzt denselben Anker wie BAU.`;
    $('coordinateRows').innerHTML = list
      .slice(0, 300)
      .map(
        b =>
          `<tr><td><button class="text-button blueprint-entry" data-stone-id="${esc(b.id)}">${projectBlueprintPreview(b)}<span><span class="blueprint-name">${esc(b.name)}</span><span class="muted c-mono blueprint-file">${esc(b.fileName)}</span></span></button></td><td class="c-mono">${b.revision ? 'R' + b.revision : 'v' + b.version}</td><td>${coordinateFields(b)}</td><td><div class="c-row">${loadButton(b)}<button class="c-btn c-btn--sm" data-copy-coordinate="${b.origin.join(' ')}">X Y Z kopieren</button><a class="c-btn c-btn--sm" href="${esc(b.download)}" download>NBT</a></div></td></tr>`,
      )
      .join('');
    updateLoadStates();
  }

  function details(id) {
    const b = items.find(b => b.id === id);
    if (!b) return;
    const architecture = !!b.kind;
    const settings =
      b.kind === 'clear'
        ? 'AUSHUB zuerst: Replace Solid with Empty · Protect Block Entities EIN. Entfernt Blöcke ohne Erstattung. Nur vor dem Neubau verwenden.'
        : b.kind === 'build'
          ? 'BAU: Replace Solid with Any · Protect Block Entities EIN. Nicht beteiligte Zellen sind structure_void.'
          : "Don't Replace Solid Blocks · Block-Entities ersetzen AUS.";
    const drawer = $('drawer');
    drawer.innerHTML = `<div class="c-drawer-head"><div><h2 id="blueprintTitle">${esc(b.name)}</h2><div class="muted c-mono">${esc(b.fileName)}</div></div><button type="button" class="c-btn c-btn--sm" id="dClose">Schließen</button></div>
      <div class="c-drawer-body c-stack">
        <div class="blueprint-figure">${projectBlueprintPreview(b, { size: 'large', eager: true })}</div>
        <div class="c-row">${loadButton(b)}<a class="c-btn c-btn--primary c-btn--sm" href="${esc(b.download)}" download>NBT herunterladen</a><a class="c-btn c-btn--sm" href="${esc(b.packageDownload)}" download>Paket als ZIP</a>${architecture ? `<a class="c-btn c-btn--tech c-btn--sm" href="/viewer?project=erebor&room=${esc(b.group)}">Blockvorschau</a>` : ''}</div>
        ${placementCard(b)}
        <dl class="c-kv">
          <dt>Kanonenplatz</dt><dd><strong>${esc(b.cannon)} · ${b.cannonPosition.join(' / ')}</strong> (X / Y / Z)<br>${b.cannon.startsWith('A') ? 'Provisorische Plattform: Kanone Y96, Stützblock Y95. Platz vor Ort freihalten.' : `<a href="/viewer?project=erebor#area=cannon:${esc(b.cannon)}&pv=cannons">Kanonenplatz im 3D-Viewer</a>`}</dd>
          <dt>Größe X / Y / Z</dt><dd class="c-mono">${b.size.join(' × ')} Blöcke</dd>
          <dt>Material</dt><dd>${b.kind === 'clear' ? `${fmt(b.blocks)} ausdrücklich geplante Luftzellen; kein Baumaterial.` : materialList(b)}</dd>
          <dt>Gespeichert</dt><dd>${esc(formatBerlinDateTime(b.savedAt))} (Berlin)</dd>
          <dt>Fortschritt</dt><dd>${esc(loadedStatus(b.fileName, b.sha256) || 'Offen')}</dd>
          ${architecture ? `<dt>Bestandsabgleich</dt><dd>${fmt(b.protectedCells)} Zielzellen ausgespart. ${fmt(b.unknownCells)} Zielzellen in unbekannten Chunks; davon ${fmt(b.clearOmitted)} Aushubzellen nicht freigegeben.</dd>` : ''}
        </dl>
        <div class="c-notice c-notice--info"><strong>${settings}</strong></div>
        ${architecture ? '<p class="c-footnote">Reihenfolge: Steinfüllung → Aushub → BAU von unten nach oben. Wasser/Lava zuletzt von Hand in abgedichtete Becken. Keine automatische Maschinenanlage enthalten.</p>' : ''}
        <details class="c-accordion"><summary>Verwendeter Weltstand</summary><div class="c-accordion-body"><ul>${(b.sourceRegions || []).map(r => `<li class="c-mono">Region ${r.region.join(' / ')} · gespeichert ${r.savedAt ? esc(formatBerlinDateTime(r.savedAt)) : 'unbekannt'}</li>`).join('')}</ul></div></details>
      </div>`;
    updateLoadStates();
    drawer.classList.add('open');
    if (!drawer.open) drawer.showModal();
    $('dClose').onclick = closeDrawer;
    $('dClose').focus();
  }

  document.addEventListener('click', async e => {
    if (!isSelected()) return;
    const button = e.target.closest('[data-promote]');
    if (button) {
      const plan = byId.get(button.dataset.promote);
      if (!plan || !admin()) return;
      button.disabled = true;
      try {
        await promote(plan, version);
      } catch (err) {
        notify(err.message, true);
      } finally {
        button.disabled = false;
      }
      return;
    }
    const load = e.target.closest('[data-load-plan]');
    if (load) {
      void selectPlan(byId.get(load.dataset.loadPlan));
      return;
    }
    if (e.target.closest('a,[data-copy-coordinate],[data-copy]')) return;
    const row = e.target.closest('[data-stone-id]');
    if (row) details(row.dataset.stoneId);
  });

  async function load({ force = false } = {}) {
    const project = await api('/api/projects/erebor');
    if (!force && catalogLoaded && isSelected() && version === project.version) return;
    const [prepared, architecture, icons] = await Promise.all([
      api('/api/projects/erebor/stone/prepared?version=' + project.version),
      api('/api/projects/erebor/architecture'),
      Object.keys(catalog).length ? Promise.resolve(catalog) : fetch('/assets/material-icons/catalog.json').then(r => r.json()),
    ]);
    if (!isSelected()) return;
    catalog = icons;
    packages = prepared.packages;
    version = project.version;
    items = [...architectureBlueprints(project, architecture.packages), ...preparedBlueprints(project, packages)];
    byId.clear();
    for (const b of items) byId.set(b.id, b);
    $('liveLine').textContent = `Erebor · ${fmt(architecture.packages.length)} Architekturpakete · ${fmt(packages.length)} Steinpakete`;
    const queryParams = new URLSearchParams(globalThis.location?.search || '');
    const extras=$('esgarothCatalog');
    let extrasLoaded=false;
    const loadExtras=async()=>{
      if (!isSelected() || version!==project.version || !extras?.open || extrasLoaded) return;
      extrasLoaded=true;
      const [surface, spawn] = await Promise.all([
        api('/api/projects/erebor/landschaft/bauplaene').catch(() => null),
        api('/api/projects/erebor/mobschutz').catch(() => null),
      ]);
      if (!isSelected() || version!==project.version || extras?.ontoggle!==loadExtras) return;
      if ($('ereborSpawnPlans')) {
        $('ereborSpawnPlans').hidden = !spawn?.published;
        if (spawn?.published) {
          $('spawnPlanCounts').textContent =
            fmt(spawn.torches) +
            ' Mega Torches · ' +
            fmt(spawn.runs) +
            ' Kanoneneinsätze. ' +
            fmt(spawn.ready) +
            ' Positionen sind laut Weltprüfung zum Einbau bereit.' +
            (spawn.openCells ? ' Für ' + fmt(spawn.openCells) + ' Prüfabschnitte ist die Abdeckung noch offen.' : '');
          if (queryParams.get('mobschutz') === '1') {
            if ($('esgarothCatalog')) $('esgarothCatalog').open = true;
            $('ereborSpawnPlans').open = true;
          }
        }
      }
      if ($('surfaceCatalog')) {
        const parts = Array.isArray(surface?.parts) ? surface.parts.filter(p => p.files > 0) : [];
        $('surfaceCatalog').hidden = !parts.length;
        if (parts.length && queryParams.get('surface') === '1' && !$('surfaceCatalog').dataset.opened) {
          if ($('esgarothCatalog')) $('esgarothCatalog').open = true;
          $('surfaceCatalog').open = true;
          $('surfaceCatalog').dataset.opened = '1';
          $('surfaceCatalog').scrollIntoView?.({ block: 'start' });
        }
        $('surfaceDownloads').innerHTML = parts
          .map(
            p =>
              '<p><a download href="/api/projects/erebor/landschaft/bauplaene/' +
              encodeURIComponent(p.id) +
              '/' +
              encodeURIComponent(p.id) +
              '.zip">' +
              esc(p.id) +
              ' · ' +
              fmt(p.files) +
              ' Schematics (ZIP)</a> · ' +
              fmt(p.blocks) +
              ' Blöcke</p>',
          )
          .join('');
      }
    };
    if (extras) {
      extras.ontoggle=loadExtras;
      if(queryParams.get('surface')==='1' || queryParams.get('mobschutz')==='1') extras.open=true;
      void loadExtras();
    }
    const finishes = architecture.packages.filter(p => p.finishing && p.group !== 'E01' && p.files.length);
    const groves = architecture.packages.filter(p => p.finishing && p.group === 'E01' && p.files.length);
    if ($('ereborGroves')) {
      $('ereborGroves').hidden = !groves.length;
      $('groveDownloads').innerHTML = groves
        .map(p => `<a class="c-btn c-btn--sm" href="${esc(byId.get(p.files[0].id).packageDownload)}" download>${esc(p.title)} · ${esc(p.id)} (ZIP)</a>`)
        .join(' ');
    }
    if ($('hallFinishes')) {
      $('hallFinishes').hidden = !finishes.length;
      $('hallFinishLinks').innerHTML = finishes
        .map(p => {
          const file = byId.get(p.files[0].id);
          return `<li><a href="${esc(file.packageDownload)}" download>${esc(p.title)} · ${esc(p.id)} (ZIP)</a> · ${p.files.length} Schematics</li>`;
        })
        .join('');
    }
    esgarothPackages(architecture.packages);
    catalogLoaded = true;
    $('cards').innerHTML = '';
    if($('catalogShortcuts'))$('catalogShortcuts').innerHTML =
      '<a class="quick-link-card" href="/projects?id=erebor&area=wasserstadt"><span class="quick-link-eyebrow">Teilbereich Erebor</span><strong>Wasserstadt · Esgaroth &amp; Brücke</strong></a>' +
      '<a class="quick-link-card" href="/api/projects/erebor/stone/massif/plans"><span class="quick-link-eyebrow">Erebor Massiv</span><strong>Massiv-Baupläne und Sonderziele</strong></a>' +
      '<a class="quick-link-card" href="/api/projects/erebor/stone/massif/urnenpakete"><span class="quick-link-eyebrow">Sammelpakete</span><strong>Urnen-Sammelpläne</strong></a>' +
      '<a class="quick-link-card" href="/viewer?project=erebor&room=E05"><span class="quick-link-eyebrow">3D-Ansicht</span><strong>Blockvorschau öffnen</strong></a>';
    rows();
    coordinates();
  }

  return {
    load,
    invalidate() { catalogLoaded = false; },
    rows,
    coordinates,
    changeSite() { limit = 150; renderKey = ''; rows(); },
    refreshQueue,
    updateLoadStates,
    coordinateText: () =>
      coordinateListText(items).replace(
        'ATM10 Campus – Einsetzkoordinaten der aktuellen Baupläne',
        'Erebor – Einsetzkoordinaten der gespeicherten Schematics',
      ),
  };
}
