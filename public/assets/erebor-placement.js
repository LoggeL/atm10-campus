import { validatePlacementDraft } from './erebor-placement-model.js?v=20261207-atm10-v1';
import { api } from './campus-client.js?v=20261207-atm10-v1';
import { formatBerlinDateTime } from './format.js?v=20261207-atm10-v1';
import { wireCopyButtons } from './ui.js?v=20261207-atm10-v1';

const STAGES = [
  ['placed', 'Platziert'],
  ['commissioned', 'In Betrieb genommen'],
  ['runningObserved', 'Lauf beobachtet (manuell)'],
];

const EQUIPMENT_FIELDS = [
  ['receiver', 'Wireless Receiver'],
  ['bridge', 'ME Bridge'],
  ['computer', 'Computer'],
  ['chest', 'Truhe'],
];

const BLOCKED_BANNER_TEXT = 'GESPERRTER PLANUNGSENTWURF · NICHT BAUFREIGEGEBEN';

export const coordinateText = (pos) => (pos ? `${pos.x} · ${pos.y} · ${pos.z}` : 'Noch nicht festgelegt');

export function isSlotCheckboxDisabled(station, slot) {
  return !station.cannons?.[slot] || station.readiness === 'conditional-not-build-ready';
}

export function formatPlanStatus(plan) {
  const generated = formatBerlinDateTime(plan.generatedAt);
  const when = generated === '–' ? plan.generatedAt : `${generated} (Berlin)`;
  const base = `${plan.stations.length} Stationen · Revision ${plan.revision} · ${when} · Quelle: ${plan.source}`;
  return plan.planning ? `${BLOCKED_BANNER_TEXT} · ${base}` : base;
}

function el(doc, tag, text, className) {
  const node = doc.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function buildCoordStrip(doc, pos) {
  if (!pos) return el(doc, 'p', 'Noch nicht festgelegt', 'coordinate');
  const wrap = el(doc, 'span', undefined, 'c-coords');
  const full = `${pos.x} ${pos.y} ${pos.z}`;
  for (const [axis, key, value] of [
    ['X', 'x', pos.x],
    ['Y', 'y', pos.y],
    ['Z', 'z', pos.z],
  ]) {
    const btn = el(doc, 'button', undefined, 'c-coord-cell');
    btn.type = 'button';
    btn.dataset.copy = String(value);
    btn.dataset.copyAll = full;
    btn.dataset.copyLabel = `${axis} ${value} kopiert`;
    btn.title = `${axis} kopieren (Shift-Klick: X Y Z)`;
    btn.append(el(doc, 'span', axis, `c-coord-axis c-coord-axis--${key}`), el(doc, 'span', String(value)));
    wrap.append(btn);
  }
  return wrap;
}

export function buildScopeSection(plan, doc = document) {
  if (!plan?.planning) return null;
  const scope = el(doc, 'section', undefined, 'c-panel placement-scope');
  scope.append(el(doc, 'h2', 'Geltungsbereich · Wiederverwendung zuerst'));
  for (const note of plan.planning.notes) {
    scope.append(el(doc, 'p', note));
  }
  return scope;
}

export function buildStationCard(station, { notes = {}, onToggle = () => {}, doc = document } = {}) {
  const blocked = station.readiness === 'conditional-not-build-ready';
  const card = el(doc, 'details', undefined, `station c-panel${blocked ? ' station--blocked' : ''}`);
  card.dataset.search = `${station.id} ${station.label}`.toLocaleLowerCase('de');

  const summary = el(doc, 'summary');
  const summaryMain = el(doc, 'span', undefined, 'station-summary-main');
  summaryMain.append(el(doc, 'span', station.id, 'station-id c-mono'), el(doc, 'span', station.label, 'station-label'));

  const summaryRight = el(doc, 'span', undefined, 'station-summary-right');
  const configuredSlots = ['A', 'B', 'C'].filter((slot) => Boolean(station.cannons[slot]));
  summaryRight.append(
    blocked
      ? el(doc, 'span', 'Gesperrt', 'c-badge c-badge--danger')
      : el(doc, 'span', configuredSlots.join(' · '), 'c-badge c-badge--neutral c-mono'),
  );
  summary.append(summaryMain, summaryRight);
  card.append(summary);

  const body = el(doc, 'div', undefined, 'station-body');
  if (blocked) {
    const banner = el(doc, 'div', undefined, 'c-notice c-notice--danger placement-blocked');
    banner.append(el(doc, 'p', BLOCKED_BANNER_TEXT, 'observation placement-blocked-title'));
    const blockers = el(doc, 'ul');
    for (const reason of station.blockers) blockers.append(el(doc, 'li', reason));
    banner.append(blockers);
    body.append(banner);
  }

  body.append(el(doc, 'p', `Dimension: ${station.dimension}`, 'placement-dimension'));

  const equipment = el(doc, 'div', undefined, 'placement-equipment');
  for (const [key, label] of EQUIPMENT_FIELDS) {
    const chip = el(doc, 'div', undefined, 'equip-chip');
    chip.append(el(doc, 'span', label, 'equip-label'), buildCoordStrip(doc, station.equipment[key]));
    equipment.append(chip);
  }
  const cableChip = el(doc, 'div', undefined, 'equip-chip equip-chip--cable');
  cableChip.append(el(doc, 'span', 'Kabel (jede Blockposition)', 'equip-label'));
  if (station.equipment.cable.length) {
    const cableList = el(doc, 'div', undefined, 'equip-cable-list');
    for (const pos of station.equipment.cable) cableList.append(buildCoordStrip(doc, pos));
    cableChip.append(cableList);
  } else {
    cableChip.append(el(doc, 'p', 'Keine Positionen hinterlegt', 'coordinate'));
  }
  equipment.append(cableChip);
  body.append(equipment);

  const slots = el(doc, 'div', undefined, 'placement-slots');
  for (const slot of ['A', 'B', 'C']) {
    const hasPos = Boolean(station.cannons[slot]);
    const section = el(
      doc,
      'section',
      undefined,
      `placement-slot${slot === 'A' ? ' placement-slot--primary' : ' placement-slot--reserve'}${hasPos ? '' : ' placement-slot--empty'}`,
    );
    const slotHead = el(doc, 'div', undefined, 'placement-slot-head');
    slotHead.append(
      el(doc, 'h3', `Kanone ${slot}`),
      slot === 'A'
        ? el(doc, 'span', 'Zunächst vorgesehen', 'c-badge c-badge--ok')
        : el(doc, 'span', hasPos ? 'Reserve' : 'Reserve · offen', 'c-badge c-badge--neutral'),
    );
    section.append(slotHead, buildCoordStrip(doc, station.cannons[slot]));

    const checks = el(doc, 'div', undefined, 'placement-checks');
    for (const [flag, label] of STAGES) {
      const key = JSON.stringify([station.id, slot, flag]);
      const wrapper = el(doc, 'label');
      const input = el(doc, 'input');
      input.type = 'checkbox';
      input.setAttribute('aria-label', `${slot} · ${label}`);
      input.checked = notes[key] === true;
      input.disabled = isSlotCheckboxDisabled(station, slot);
      input.addEventListener('change', () => onToggle(key, input.checked));
      wrapper.append(input, doc.createTextNode(label));
      checks.append(wrapper);
    }
    section.append(checks);
    slots.append(section);
  }
  body.append(
    slots,
    el(doc, 'p', 'Live-Betrieb: unbekannt. Diese Ansicht besitzt keine laufende Telemetrie.', 'observation c-notice c-notice--info'),
  );

  const metadata = el(doc, 'details', undefined, 'c-accordion metadata');
  metadata.append(el(doc, 'summary', 'Bekannte Metadaten · nur lesbar'));
  const metaBody = el(doc, 'div', undefined, 'c-accordion-body metadata-body');
  if (station.observed) {
    const o = station.observed;
    const obsWhen = formatBerlinDateTime(o.at);
    metaBody.append(
      el(doc, 'p', `Momentaufnahme: ${obsWhen === '–' ? o.at : obsWhen + ' (Berlin)'} · Quelle: ${o.source}`),
      el(doc, 'p', `Computer-ID: ${o.computerId ?? 'unbekannt'}`),
    );
    const list = el(doc, 'ul');
    for (const block of o.blocks) {
      list.append(el(doc, 'li', `${coordinateText(block.position)} → ${block.blockId}`));
    }
    metaBody.append(list, el(doc, 'p', 'Gespeicherte Blockidentitäten bestätigen weder Inbetriebnahme noch aktuellen Lauf.'));
  } else {
    metaBody.append(el(doc, 'p', 'Keine unabhängige Beobachtung hinterlegt.'));
  }
  metadata.append(metaBody);
  body.append(metadata);
  card.append(body);
  return card;
}

async function load() {
  const byId = (id) => document.getElementById(id);
  let notes = {};
  let storageKey = '';
  const save = () => {
    try {
      localStorage.setItem(storageKey, JSON.stringify(notes));
    } catch {
      byId('storage-status').textContent = 'Speichern nicht möglich – Häkchen gelten nur bis zum Neuladen.';
    }
  };

  wireCopyButtons(document);

  try {
    const [rawPlan, me] = await Promise.all([api('/api/projects/erebor/placement-draft'), api('/api/me')]);
    const plan = validatePlacementDraft(rawPlan);
    storageKey = JSON.stringify(['campus-placement-manual-v1', me.user.id, plan.planId, plan.revision]);
    try {
      const stored = JSON.parse(localStorage.getItem(storageKey) || '{}');
      notes = stored && typeof stored === 'object' && !Array.isArray(stored) ? stored : {};
    } catch {
      byId('storage-status').textContent = 'Lokale Notizen konnten nicht gelesen werden; neue Häkchen sind noch ungespeichert.';
    }

    const statusEl = byId('plan-status');
    statusEl.textContent = formatPlanStatus(plan);
    const scope = buildScopeSection(plan);
    if (scope) {
      statusEl.classList.add('placement-status--blocked');
      byId('placement-stations').before(scope);
    }

    byId('placement-stations').replaceChildren(
      ...plan.stations.map((station) =>
        buildStationCard(station, {
          notes,
          onToggle(key, checked) {
            notes[key] = checked;
            save();
          },
        }),
      ),
    );

    byId('search').addEventListener('input', () => {
      const query = byId('search').value.trim().toLocaleLowerCase('de');
      let visibleCount = 0;
      for (const card of byId('placement-stations').children) {
        const match = card.dataset.search.includes(query);
        card.hidden = !match;
        if (match) visibleCount++;
      }
      byId('search-empty').hidden = visibleCount > 0;
    });
  } catch (error) {
    byId('plan-status').textContent = 'Kein nutzbarer Plan geladen.';
    byId('plan-error').hidden = false;
    byId('plan-error').textContent = error.message;
    byId('search').disabled = true;
  }
}

if (typeof document !== 'undefined' && document.getElementById('placement-stations')) {
  load();
}
