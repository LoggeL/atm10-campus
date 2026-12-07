import { ASSET_VERSION, campusReportPage } from './campus-page.js';
import { readFileSync } from 'node:fs';

const catalog = JSON.parse(readFileSync(new URL('../public/assets/material-icons/catalog.json', import.meta.url), 'utf8'));
const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (n) => (n == null || !Number.isFinite(Number(n)) ? '–' : Number(n).toLocaleString('de-DE'));
const when = (s) =>
  s ? new Date(s).toLocaleString('de-DE', { timeZone: 'Europe/Berlin', dateStyle: 'short', timeStyle: 'short' }) + ' (Berlin)' : 'unbekannt';

const FALLBACK_CUBE_SVG =
  '<svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">' +
  '<path fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" d="M12 2.5L20.5 7.2v9.6L12 21.5 3.5 16.8V7.2L12 2.5zM3.5 7.2L12 12l8.5-4.8M12 12v9.5"/>' +
  '</svg>';

function material(item) {
  const info = catalog[item];
  const icon = info
    ? `<span class="c-slot c-slot--md"><img src="${esc(info.icon)}" width="48" height="48" alt="" loading="lazy"></span>`
    : `<span class="c-slot c-slot--md material-unknown" role="img" aria-label="Kein Blockbild verfügbar">${FALLBACK_CUBE_SVG}</span>`;
  const connecting =
    info?.connecting == null
      ? ''
      : `<span class="c-badge ${info.connecting ? 'c-badge--ok' : 'c-badge--neutral'}">Connecting ${info.connecting ? 'AN' : 'AUS'}</span>`;
  return (
    `<div class="material-label">${icon}<div>` +
    `<div class="material-name"><span>${esc(info?.name || item)}</span>${connecting}</div>` +
    `<div class="material-id">${esc(item)}</div>` +
    `</div></div>`
  );
}

export function materialsHtml(report, title, requestUrl, actor) {
  // Only links back to the current API route; preserve selection/snapshot/version/ME filters.
  const url = new URL(requestUrl, 'http://campus.local');
  const link = (changes) => {
    const q = new URLSearchParams(url.search);
    for (const [key, value] of Object.entries(changes)) q.set(key, value);
    return esc(url.pathname + '?' + q.toString());
  };
  const all = url.searchParams.has('all') && !/^(0|false|no|nein)$/i.test(url.searchParams.get('all'));
  const t = report.totals;
  const me = t.me;

  const rows = report.items
    .map((r) => {
      const shortCls = Number(r.short) > 0 ? 'num material-short' : 'num material-covered';
      const craftCell = r.craftable
        ? '<td><span class="c-badge c-badge--fluix">Ja</span></td>'
        : '<td><span class="muted">Nein</span></td>';
      return (
        `<tr data-material>` +
        `<td>${material(r.item)}</td>` +
        `<td class="num"><strong>${fmt(r.needed)}</strong></td>` +
        `<td class="num">${fmt(r.stacks)} × ${fmt(r.stack)}${r.rest ? ` + ${fmt(r.rest)}` : ''}</td>` +
        `<td class="num material-extra">${fmt(r.planned)}</td>` +
        `<td class="num material-extra">${fmt(r.built)}</td>` +
        (me ? `<td class="num">${fmt(r.me)}</td><td class="${shortCls}">${fmt(r.short)}</td>${craftCell}` : '') +
        `</tr>`
      );
    })
    .join('');

  const actionsHtml =
    `<details class="c-menu">` +
    `<summary class="c-btn c-btn--sm">Downloads</summary>` +
    `<div class="c-menu-panel">` +
    `<a href="${link({ format: 'text' })}">Textliste (.txt)</a>` +
    `<a href="${link({ format: 'csv' })}">CSV herunterladen (.csv)</a>` +
    `</div></details>`;

  const bodyHtml = `
    <div class="c-kpi-grid c-kpi-grid--4" aria-label="Fehlendes Material laut Weltaufnahme">
      <div class="c-kpi c-kpi--gold">
        <span class="c-kpi-label">Items fehlen</span>
        <strong class="c-kpi-value">${fmt(t.needed)}</strong>
      </div>
      <div class="c-kpi">
        <span class="c-kpi-label">Sorten</span>
        <strong class="c-kpi-value">${fmt(t.kinds)}</strong>
      </div>
      <div class="c-kpi">
        <span class="c-kpi-label">Stacks (ca.)</span>
        <strong class="c-kpi-value">${fmt(t.stacks)}</strong>
      </div>
      ${
        me
          ? `<div class="c-kpi ${me.short ? 'c-kpi--warn' : 'c-kpi--ok'}">
               <span class="c-kpi-label">Noch zu beschaffen (ME)</span>
               <strong class="c-kpi-value">${fmt(me.short)}</strong>
             </div>`
          : `<div class="c-kpi">
               <span class="c-kpi-label">ME-Abgleich</span>
               <strong class="c-kpi-value">–</strong>
             </div>`
      }
    </div>

    <div class="c-meta-strip">
      <span class="c-meta-item">
        <span class="c-led c-led--fluix" aria-hidden="true"></span>
        <span>Weltstand: ${esc(when(report.snapshot?.worldTime))} · Snapshot #${esc(report.snapshot?.id)}. Kein Echtzeitstand.</span>
      </span>
      ${
        me
          ? `<span class="c-meta-item">
               <span class="c-led c-led--ok" aria-hidden="true"></span>
               <span>ME-Bestand: ${esc(when(me.at))} · ${esc(me.source)} · davon noch ${fmt(me.short)} Items zu beschaffen.</span>
             </span>`
          : `<span class="c-meta-item muted"><span class="c-led c-led--off" aria-hidden="true"></span>Kein ME-Bestand berücksichtigt.</span>`
      }
    </div>

    ${
      t.blocked || t.unknown
        ? `<p class="c-notice c-notice--warn" style="margin-bottom:14px">${fmt(t.blocked)} Zellen mit Maschine im Weg · ${fmt(t.unknown)} Zellen ohne bekannten Bestand</p>`
        : ''
    }

    <div class="c-toolbar c-no-print">
      <input type="search" class="c-input" id="materialSearch" style="flex:1 1 240px;max-width:420px" aria-label="Material suchen" placeholder="Material oder Item-ID suchen … (/)">
      <a class="c-btn c-btn--sm" href="${link({ format: 'html', all: all ? 'false' : 'true' })}">${all ? 'Nur fehlende Materialien' : 'Gebautes zeigen'}</a>
      <label class="c-check"><input type="checkbox" id="materialDetails"> Planmengen zeigen</label>
    </div>

    <div class="c-table-wrap" role="region" aria-label="Materialien" tabindex="0">
      <table class="c-table--dense">
        <thead>
          <tr>
            <th scope="col">Material / exakte Variante</th>
            <th scope="col" class="num">Noch setzen</th>
            <th scope="col" class="num">Stacks + Rest</th>
            <th scope="col" class="num material-extra">Geplant</th>
            <th scope="col" class="num material-extra">Gebaut</th>
            ${me ? '<th scope="col" class="num">Im ME</th><th scope="col" class="num">Fehlt im ME</th><th scope="col">Im ME craftbar</th>' : ''}
          </tr>
        </thead>
        <tbody>
          ${rows || `<tr><td colspan="${me ? 8 : 5}" class="muted">Für diese Auswahl fehlen keine Materialien.</td></tr>`}
          <tr id="materialEmpty" class="hide"><td colspan="${me ? 8 : 5}" class="muted">Kein Material passt zur Suche.</td></tr>
        </tbody>
      </table>
    </div>
    <p class="c-footnote">Blockbilder aus den Minecraft- und Modtexturen. Connecting-Bilder zeigen einen einzelnen Block; die Kennzeichnung nennt die benötigte Variante.</p>
  `;

  return campusReportPage({
    title: 'Materialliste',
    eyebrow: 'Werkzeuge · Materialbedarf',
    subtitle: title,
    backHref: '/app#overview',
    backLabel: '← Bauaufträge',
    actionsHtml,
    bodyHtml,
    stylesheets: [`/assets/campus-ui.css?v=${ASSET_VERSION}`],
    scripts: `<script src="/assets/materials.js?v=${ASSET_VERSION}" defer></script>`,
    bodyClass: 'materials-page',
    actor,
    section: 'materials',
  });
}
