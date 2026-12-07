import { esc } from './format.js?v=20261207-atm10-v1';

// Always use the origin of the version being displayed, including pinned cannon jobs.
export function placementValues(bp) {
  const origin = bp?.origin ?? bp?.current?.origin;
  return Array.isArray(origin) && origin.length === 3 && origin.every(Number.isSafeInteger) ? origin : null;
}
export function coordinateFields(bp) {
  const origin = placementValues(bp);
  if (!origin) return '<span class="muted">Keine Einsetzkoordinaten hinterlegt.</span>';
  const axes = [['X', 'x'], ['Y', 'y'], ['Z', 'z']];
  return `<div class="c-coords coordinate-values">${origin.map((v, i) => `<button type="button" class="c-coord-cell coordinate-value" data-copy-coordinate="${v}" aria-label="${axes[i][0]} ${v} kopieren" title="${axes[i][0]} einzeln kopieren"><span class="c-coord-axis c-coord-axis--${axes[i][1]}">${axes[i][0]}</span><strong>${v}</strong></button>`).join('')}</div>`;
}
export function placementCard(bp, label = 'Schematic platzieren') {
  const origin = placementValues(bp), version = bp.version ?? bp.currentVersion;
  return `<div class="c-panel c-panel--elevated placement-card"><div class="c-row" style="justify-content:space-between;margin-bottom:8px"><strong>${esc(label)}</strong><span class="c-badge c-badge--ok">v${esc(version)}</span></div>
    ${coordinateFields(bp)}
    <p style="margin:8px 0 4px">Drehung <b>0°</b> · Spiegelung <b>keine</b></p>
    <p class="c-footnote" style="margin:0 0 10px">X, Y und Z im Positionsmenü der Schematic eintragen. Das ist der Bauplan-Anker, nicht deine Standhöhe oder die Position der Kanone.</p>
    ${origin ? `<button type="button" class="c-btn c-btn--sm" data-copy-coordinate="${origin.join(' ')}">X Y Z kopieren</button>` : ''}</div>`;
}
export function coordinateListText(blueprints) {
  return ['ATM10 Campus – Einsetzkoordinaten der aktuellen Baupläne',
    'Reihenfolge: X Y Z | Drehung 0 Grad | Spiegelung keine',
    'Y ist der Bauplan-Anker, nicht die Laufhöhe. Bei Kanonen gilt die zugewiesene Version.', '',
    ...blueprints.map(b => `${b.name} | v${b.version ?? b.currentVersion}\n${b.fileName ?? b.id + '.nbt'}\n${placementValues(b)?.map((v,i) => `${'XYZ'[i]} ${v}`).join('   ') ?? 'Keine Koordinaten'}\n`)].join('\n');
}
