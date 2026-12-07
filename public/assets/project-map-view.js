import { esc } from './format.js?v=20261207-atm10-v1';
import { PROJECT_AREAS, projectMapData } from './project-areas.js?v=20261207-atm10-v1';

export const areaLinks = (project) =>
  PROJECT_AREAS.filter((a) => a.project === project.id)
    .map((a) => `<a class="c-btn c-btn--tech c-btn--sm" href="${esc(a.href)}">${esc(a.title)} · Projektbereich öffnen</a>`)
    .join('');

// Shared controls, room list and map/detail grid for whole projects and areas.
export function projectMapBody(project, area = null) {
  const p = project.plan;
  const { zones, levels } = projectMapData(project, area);
  const layout = area ? null : p.cannonLayout;
  const placed = Array.isArray(p.worldOrigin);
  const areas = PROJECT_AREAS.filter((a) => a.project === project.id);
  const styles = (p.styles || []).filter((s) => !area || zones.some((z) => z.style === s.id));
  return (
    `<p>Ein Baufeld anklicken oder unten auswählen. ${
      placed
        ? 'Koordinaten sind Weltwerte. Die Geländeunterlage stammt aus gespeicherten API-Stichproben; Rot = Schutzbereiche.'
        : 'Alle Maße sind lokal.'
    } Der Grundriss zeigt reservierte Raumhüllen, keine bereits gesetzten Minecraft-Blöcke.</p>` +
    (!area && areas.length
      ? `<p class="row">${areas
          .map((a) => `<a class="c-btn c-btn--tech c-btn--sm" href="${esc(a.href + '#layout')}">${esc(a.title)} · Karte &amp; 3D öffnen</a>`)
          .join('')}</p>`
      : '') +
    `<div class="map-tools">${
      layout
        ? `<label>Ausschnitt <select id="mapScope" class="c-select"><option value="mountain">Berg und Kanonen</option><option value="all">Gesamtes Projekt</option>${areas
            .map((a) => `<option value="${esc(a.id)}">${esc(a.title)} · ${esc(a.zones.join(' / '))}</option>`)
            .join('')}</select></label><label class="map-check"><input id="showCannons" type="checkbox" checked> Kanonen anzeigen</label>`
        : ''
    }<label>Ebene <select id="floor" class="c-select"><option value="all">Gesamtlage · alle Ebenen</option>${levels
      .map((l) => `<option value="${l.y}">Y ${l.y + (placed ? p.worldOrigin[1] : 0)} · ${esc(l.title)}</option>`)
      .join('')}</select></label><label>Vergrößerung <select id="zoom" class="c-select"><option value="1">100 %</option><option value="1.5">150 %</option><option value="2">200 %</option></select></label></div>` +
    `<p id="mapLabel" class="muted"></p>` +
    (layout
      ? `<p class="cannon-map-help"><strong>${esc(layout.stations[0]?.id)}–${esc(layout.stations.at(-1)?.id)} anklicken: Position und Bauplatz erscheinen daneben.</strong> Der Punkt unter dem Schild ist die genaue X-/Z-Position. Alle Kanonenhöhen sind gleichzeitig sichtbar; Y steht im Detailfeld.</p>` +
        `<div class="legend cannon-legend">` +
        `<span style="--swatch:var(--fluix)">Kanonenstandort</span>` +
        `<span style="--swatch:var(--warn)">Gelände noch unbekannt</span>` +
        `<span style="--swatch:var(--water)">Arbeitsplatz im Wasser</span>` +
        `<span style="--swatch:var(--gold-bright)">Ausgewählt</span>` +
        `</div>`
      : '') +
    `<div class="legend">${styles
      .map((s) => `<span style="--swatch:${/^#[0-9a-f]{6}$/i.test(s.color || '') ? s.color : '#81949c'}">${esc(s.name)}</span>`)
      .join('')}</div>` +
    `<div class="project-map-layout"><div class="map-column"><div class="map-frame${area ? ' map-frame--fit' : ''}" id="mapDrawing"></div>` +
    `<div class="project-room-list">${zones
      .map((z) => `<button type="button" data-zone="${esc(z.id)}" aria-pressed="false" title="${esc(z.title)}">${esc(z.id)} · ${esc(z.title)}</button>`)
      .join('')}</div></div>` +
    `<aside class="map-room-info" id="roomInfo" aria-live="polite"></aside></div>`
  );
}
