import { esc as rawEsc, fmt, formatBerlinDateTime } from './format.js?v=20261207-atm10-v1';

const esc = (value) => rawEsc(value ?? 'unbekannt');
const num = (value) => (Number.isSafeInteger(value) && value >= 0 ? fmt(value) : 'unbekannt');
const stamp = (at) => (Number.isFinite(at) ? formatBerlinDateTime(at) + ' (Berlin)' : 'Zeitpunkt unbekannt');
const fresh = (o, now, failed) => !failed && o?.fresh === true && Number.isFinite(o.at) && now >= o.at && now - o.at < 45000;

function card(row, now, failed) {
  const a = row.assignment;
  const o = row.observation;
  const expired = a && (!Number.isFinite(a.leaseExpires) || now >= a.leaseExpires);
  const current = !expired && !row.problem && fresh(o, now, failed);
  const count = o?.placed;
  const total = o?.total;
  const denominator = Number.isSafeInteger(total) && total > 0 && Number.isSafeInteger(count) && count <= total;
  const label = current ? 'Frisch gemessen' : 'Zuletzt beobachtet · aktueller Zustand unbekannt';
  const badgeTone = expired || row.problem ? 'c-badge--danger' : current ? 'c-badge--ok' : 'c-badge--neutral';
  return (
    `<article id="slot-${esc(row.key)}" class="project-card wc-card" data-slot="${esc(row.key)}" data-fresh="${current}">` +
    `<div class="row wc-card-head"><h3>${esc(row.key)}</h3><span class="c-badge ${badgeTone}">${a ? 'Belegt' : 'Unbekannt'}</span></div>` +
    `<p class="wc-coord">Kanone ${esc(row.position?.join(' / '))} · Overworld</p>` +
    (row.problem ? `<p class="wc-warning">${esc(row.problem)}</p>` : '') +
    (expired ? '<p class="wc-warning">Freigabe abgelaufen · keine erneuerte Betriebsfreigabe bestätigt.</p>' : '') +
    `<p class="wc-freshness">${label}</p>` +
    `<p class="wc-native"><strong>${esc(o?.state ?? 'Unbekannt')}</strong> / ${esc(o?.status ?? 'unbekannt')}</p>` +
    `<p class="wc-counter">${num(count)} <span>platziert${denominator ? ' / ' + num(total) + ' nativ' : ' · native Gesamtzahl unbekannt'}</span></p>` +
    (denominator
      ? `<progress value="${count}" max="${total}" aria-label="${esc(row.key)} nativer Bauzähler"></progress>`
      : '<div class="wc-unknown-bar" aria-label="Kein verlässlicher nativer Nenner"></div>') +
    `<p class="wc-time">Messung: ${esc(stamp(o?.at))}</p>` +
    (a
      ? `<p class="wc-plan">${esc(a.blueprint)}</p><p>Reservierung #${a.id} · Quelle ${esc(a.sourceSite)} · ${esc(a.status)} (Scheduler-Ausnahme)</p>` +
        `<details data-preserve="${esc(row.key)}"><summary>Auftrag &amp; Betriebsgrenze</summary><dl>` +
        `<dt>Upload</dt><dd>${esc(a.file)}</dd><dt>SHA-256</dt><dd>${esc(a.sha256)}</dd>` +
        `<dt>Zielanker</dt><dd>${esc(a.anchor?.join(' / '))}</dd><dt>Planumfang brutto</dt><dd>${num(a.planBlocks)} Blöcke · nicht der native Fortschrittsnenner</dd>` +
        `<dt>Echt geladen / gestartet</dt><dd>${a.loaded ? 'ja' : 'nicht bestätigt'} / ${a.started ? 'ja' : 'nicht bestätigt'} (beibehaltener Nachweis)</dd>` +
        `<dt>Befristete Betriebsfreigabe bis</dt><dd>${esc(stamp(a.leaseExpires))}</dd>` +
        `</dl></details>`
      : '') +
    `</article>`
  );
}

function supply(group, now, failed) {
  const s = group.supply;
  if (!s) return '<p class="wc-note">Kein passender aktueller CC-Materialbericht. Versorgung unbekannt.</p>';
  const current = fresh(s, now, failed);
  return (
    `<details class="wc-supply" data-preserve="supply-${esc(group.id)}"><summary>Materialbeobachtung · ${
      current ? 'frischer CC-Bericht' : 'letzter CC-Bericht, jetzt unbekannt'
    }</summary>` +
    `<p>Gemessen ${esc(stamp(s.at))}. Geschützte ME-Reserve: ${num(s.reserve)} je Material. Keine neue Freigabe durch diese Ansicht.</p>` +
    `<ul>${s.shortages.map((r) => `<li><code>${esc(r.item)}</code>: ${num(r.inME)} im gemeinsamen ME; ${num(r.missing)} noch im Lieferbudget.</li>`).join('')}</ul>` +
    `<p>Lieferbudget ist nicht die exakt unverbaute Weltmenge. Gemeinsame ME-Beobachtungen nicht addieren.</p></details>`
  );
}

export function renderWatercity(data, { now = Date.now(), failed = false } = {}) {
  if (data.betrieb?.length) {
    return ['P01', 'P02', 'P03']
      .map((site) => {
        const cards = ['A', 'B', 'C']
          .map((letter) => {
            const slot = site + letter;
            const history = data.betrieb.filter((r) => r.slot === slot);
            const row = history.find((r) => !r.closed) ?? history[0];
            if (!row) return `<article class="project-card"><h3>${slot}</h3><p>Wartet auf erste Meldung</p></article>`;
            const isFresh = !failed && Number.isFinite(row.at) && now >= row.at && now - row.at < 90000;
            return `<article class="project-card wc-card" data-slot="${slot}" data-fresh="${isFresh}"><h3>${slot}</h3><p class="wc-time">${
              isFresh ? 'Stationsmeldung' : 'Letzte Meldung'
            } · ${esc(stamp(row.at))}</p><strong>${esc(row.state ?? 'reserviert')} · ${num(row.placed)} gesetzt</strong><p class="wc-plan">${esc(
              row.name,
            )}</p><p>${esc(row.detail)}</p><p class="wc-time">${history.filter((r) => r.closed).length} Abschnitte abgeschlossen</p></article>`;
          })
          .join('');
        return `<section class="project-section"><h2>${site}</h2><div class="project-cards wc-slots">${cards}</div></section>`;
      })
      .join('');
  }
  return (
    data.groups
      .map((g) => {
        if (g.id === 'P02' && data.p02?.length) {
          return `<section class="project-section"><h2>P02 · Wasserstadt West</h2><p>Letzte Rückmeldung des Homebox-Installers</p><ul>${data.p02
            .map(
              (p) =>
                `<li><strong>${esc(p.slot)} · ${p.phase === 'build' ? 'Bau' : 'Aushub'}</strong> · ${esc(
                  ({
                    working: 'Baufortschritt gemessen',
                    loaded: 'Plan eingelegt',
                    finished: 'Abschnitt abgeschlossen',
                    'world-complete': 'im Weltstand bereits fertig',
                  })[p.stage] ?? 'reserviert',
                )} · ${num(p.placed)} Blöcke · ${esc(stamp(p.at))}</li>`,
            )
            .join('')}</ul></section>`;
        }
        if (!g.commissioned) {
          return `<section class="project-note wc-inactive"><h2>${esc(g.id)} · Nicht in Betrieb</h2><p>Kein in Betrieb genommener Computer, keine Wasserstadt-Bauzuweisung. Aktueller Hardware-/Kopplungszustand hier nicht live gemessen; siehe Aufstellung.</p></section>`;
        }
        const rows = data.slots.filter((s) => s.site === g.id);
        return (
          `<section class="project-section wc-group"><div class="wc-group-head"><h2>${esc(g.id)} <span>Computer #${g.computerId}</span></h2>` +
          `<p class="wc-coord">Truhe ${esc(g.chest.join(' / '))} · lokal ${esc(g.chestSide)} / Bridge ${esc(g.bridgeSide)}</p></div>` +
          `<div class="project-cards wc-slots">${rows.map((row) => card(row, now, failed)).join('')}</div>${supply(g, now, failed)}</section>`
        );
      })
      .join('') +
    (Array.isArray(data.betrieb)
      ? '<p class="wc-note">Der Dauerbetrieb wartet auf die erste Meldung von der Homebox. <a href="/assets/wasserstadt-dauerbetrieb.pyz">Installer für P01–P03 herunterladen</a></p>'
      : '<p class="wc-note">Keine automatische Folgeauftrag-Zuteilung.</p>')
  );
}
