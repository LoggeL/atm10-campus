// Pure HTML renderers for shared ATM Star widgets and top telemetry zones (Hero, Action Deck, Diamond Blocks).
import { esc, fmt, fmtPercent } from './format.js?v=20261214-hive-1';
import { renderBadge, renderProgress } from './ui.js?v=20261214-hive-1';
import { formatDurationHours } from './atm-star-state.js?v=20261214-hive-1';

export function spritePosition(iconIndex, grid = { columns: 11, rows: 10 }) {
  const cols = grid?.columns ?? 11;
  const rows = grid?.rows ?? 10;
  const x = ((iconIndex % cols) * 100) / Math.max(1, cols - 1);
  const y = (Math.floor(iconIndex / cols) * 100) / Math.max(1, rows - 1);
  return `${x}% ${y}%`;
}

export function renderItemSlot(iconIndex, grid, { size = 'md', tone = '', title = '', badge = '' } = {}) {
  if (!Number.isInteger(iconIndex)) return '';
  const slotTone = tone ? ` c-slot--${esc(tone)}` : '';
  const corner = badge === 'ok'
    ? '<span class="star-slot-mark star-slot-mark--ok" aria-hidden="true">✓</span>'
    : badge === 'craft'
      ? '<span class="star-slot-mark star-slot-mark--craft" aria-hidden="true">+</span>'
      : '';
  return `<span class="c-slot c-slot--${esc(size)}${slotTone} star-slot" title="${esc(title)}" aria-hidden="true"><span class="star-sprite" style="background-position:${spritePosition(iconIndex, grid)}"></span>${corner}</span>`;
}

export function renderDualProgress(directPct, craftablePct, { size = 'md', label = '', partialPct = 0 } = {}) {
  return renderProgress(
    [
      { pct: directPct, tone: 'ok' },
      { pct: craftablePct, tone: 'fluix' },
      { pct: partialPct, tone: 'gold' },
    ],
    { size, label },
  );
}

export function renderMissingCell(quantity, hasStock) {
  const tone = hasStock ? (quantity > 0 ? 'warn' : 'ok') : 'muted';
  return `<span class="star-cell star-missing"><span class="c-sr-only">Fehlt</span><span class="star-cell-label" aria-hidden="true">Fehlt</span><span class="star-val star-val--${tone}">${hasStock ? fmt(quantity) : '–'}</span></span>`;
}

export function renderNbtButton(requirements, attrs) {
  if (!requirements?.length) return '';
  const title = requirements.map((r) => `${r.badge}: ${r.detail || r.label}`).join(' · ');
  const label = requirements.length > 1 ? `NBT ×${requirements.length}` : 'NBT';
  return `<button type="button" class="c-badge c-badge--nbt star-nbt-btn" title="${esc(title || requirements[0].label)}" ${attrs}>${esc(label)}</button>`;
}

export function renderDeltaTag(delta, key, flashedKeys) {
  if (delta == null || delta === 0) return '';
  const sign = delta > 0 ? '+' : '';
  const flash = flashedKeys?.has(key) ? ' star-flash' : '';
  const tone = delta > 0 ? 'c-badge--ok' : 'c-badge--neutral';
  return `<span class="c-badge ${tone}${flash}" title="${delta > 0 ? 'Zuwachs' : 'Änderung'} seit letzter Meldung">${sign}${fmt(delta)}</span>`;
}

export function renderHeroView(plan, ms) {
  const grid = plan.iconGrid;
  const hasStock = plan.stock !== null;
  const readinessText = hasStock ? fmtPercent(ms.overallReadinessPct) : '–';
  const directPct = hasStock ? (ms.overallDirectPct ?? 0) : 0;
  const craftPct = hasStock ? (ms.overallCraftablePct ?? 0) : 0;
  const partialPct = hasStock
    ? Math.max(0, Math.round(((ms.overallReadinessPct ?? 0) - directPct - craftPct) * 10) / 10)
    : 0;

  const readinessHtml = `
    ${renderItemSlot(plan.atmStar?.icon ?? 0, grid, { size: 'xl', tone: 'gold', title: 'ATM Star' })}
    <div class="star-readiness-body">
      <div class="star-readiness-top">
        <span class="c-kpi-label">Material für ${fmt(ms.goalStars)} ${ms.goalStars===1?'Star':'Stars'}</span>
        <strong class="star-readiness-pct">${esc(readinessText)}</strong>
      </div>
      ${renderDualProgress(directPct, craftPct, { size: 'lg', partialPct, label: `Gesamt-Fortschritt für ${ms.label}` })}
      <div class="star-readiness-legend">
        <span class="star-legend-item"><i class="c-led c-led--ok" aria-hidden="true"></i>Direkt im ME: <b>${hasStock ? esc(fmtPercent(directPct)) : '–'}</b></span>
        <span class="star-legend-item"><i class="c-led c-led--fluix" aria-hidden="true"></i>Sofort craftbar: <b>${hasStock ? esc(fmtPercent(craftPct)) : '–'}</b></span>
        ${hasStock && partialPct > 0 ? `<span class="star-legend-item"><i class="c-led c-led--gold" aria-hidden="true"></i>Zutaten im ME: <b>${esc(fmtPercent(partialPct))}</b></span>` : ''}
      </div>
    </div>`;

  const loose = plan.looseStars ?? plan.stars;
  const kpi1Main = !hasStock
    ? `– / ${fmt(ms.goalStars)}`
    : ms.mode === 'next' ? `${fmt(plan.availableStars)} im ME` : `${fmt(ms.completedForGoal)} / ${fmt(ms.goalStars)}`;
  const kpi1Parts = hasStock
    ? [
        ms.mode === 'next' ? 'Plan für <strong>+1</strong> weiteren Star'
          : ms.remainingStars > 0 ? `Noch <strong>${fmt(ms.remainingStars)}</strong> offen`
          : '<span class="star-tone--ok">Ziel erreicht</span>',
        `${fmt(loose)} lose · ${fmt(plan.blocks)} Blöcke`,
        (plan.starsCraftableWithSubParts ?? 0) > 0 ? `<span class="star-tone--fluix">+${fmt(plan.starsCraftableWithSubParts)} craftbar</span>` : '',
      ].filter(Boolean)
    : [`Bedarf für ${fmt(ms.remainingStars)} ${ms.remainingStars === 1 ? 'Star' : 'Stars'}`];
  const surplusBadge = hasStock && (plan.surplusStars ?? 0) > 0 && ms.id === '18'
    ? renderBadge(`+${fmt(plan.surplusStars)} Überschuss`, 'ok') : '';

  const kpi2Main = hasStock ? `${fmt(ms.partsReadyCount)} / ${fmt(ms.partsTotalCount)}` : `– / ${fmt(ms.partsTotalCount)}`;
  const kpi2Sub = !hasStock
    ? '13 Altar-Komponenten je Star'
    : ms.partsCraftableCount > 0
      ? `<span class="star-tone--fluix">+${fmt(ms.partsCraftableCount)} sofort craftbar</span> · ${fmt(ms.partsTotalCount - ms.partsReadyCount - ms.partsCraftableCount)} offen`
      : ms.partsReadyCount === ms.partsTotalCount
        ? '<span class="star-tone--ok">Alle 13 Bauteile gedeckt</span>'
        : `${fmt(ms.partsTotalCount - ms.partsReadyCount)} Bauteile noch offen`;

  const ns = ms.netherStarSummary;
  const rate = ns.ratePerHour ?? plan.history?.netherStarRatePerHour;
  const etaText = formatDurationHours(ns.etaHours);
  const kpi3Main = hasStock ? fmt(ns.totalEquivalent) : '–';
  const kpi3Badge = hasStock && ns.coveragePct != null
    ? renderBadge(fmtPercent(ns.coveragePct), ns.coveragePct >= 100 ? 'ok' : 'neutral') : '';
  const kpi3Bits = [`Bedarf: <strong>${fmt(ns.neededNetherStars)}</strong>`];
  if (hasStock && rate != null && rate > 0) {
    kpi3Bits.push(`<span class="star-tone--ok">+${fmt(Math.round(rate))}/h</span>`);
    if (etaText) kpi3Bits.push(`ETA ${esc(etaText)}`);
  } else if (hasStock && ns.missingNetherStars === 0) {
    kpi3Bits.push('<span class="star-tone--ok">Vollständig gedeckt</span>');
  }

  const kpisHtml = `
    <div class="c-kpi c-kpi--gold">
      <div class="c-kpi-head">
        <span class="c-kpi-label">${ms.mode === 'next' ? 'ATM Stars Bestand' : 'Ziel-Fortschritt'}</span>
        ${renderItemSlot(ms.goalStars >= 9 ? (plan.atmStarBlock?.icon ?? 1) : (plan.atmStar?.icon ?? 0), grid, { size: 'sm', tone: 'gold', title: 'ATM Star' })}
      </div>
      <div class="star-kpi-row"><strong class="c-kpi-value">${esc(kpi1Main)}</strong>${surplusBadge}</div>
      <p class="c-kpi-sub">${kpi1Parts.join(' · ')}</p>
    </div>
    <div class="c-kpi c-kpi--fluix">
      <div class="c-kpi-head">
        <span class="c-kpi-label">Bauteile bereit</span>
        ${renderItemSlot(plan.groups?.[12]?.icon ?? 102, grid, { size: 'sm', tone: 'fluix', title: 'Altar-Bauteile' })}
      </div>
      <div class="star-kpi-row"><strong class="c-kpi-value">${esc(kpi2Main)}</strong></div>
      <p class="c-kpi-sub">${kpi2Sub}</p>
    </div>
    <div class="c-kpi">
      <div class="c-kpi-head">
        <span class="c-kpi-label">Nethersterne gesamt</span>
        ${renderItemSlot(ns.tiers?.[0]?.icon ?? 2, grid, { size: 'sm', title: 'Netherstern' })}
      </div>
      <div class="star-kpi-row"><strong class="c-kpi-value">${esc(kpi3Main)}</strong>${kpi3Badge}</div>
      <p class="c-kpi-sub">${kpi3Bits.join(' · ')}</p>
    </div>`;

  return { readinessHtml, kpisHtml };
}

export function renderActionDeckView(plan, ms) {
  const grid = plan.iconGrid;
  const hasStock = plan.stock !== null;
  const craftable = ms.craftableParts || [];
  let craftableSub = '';
  let craftableHtml = '';

  if (!hasStock) {
    craftableSub = 'Wird nach der ersten ME-Meldung berechnet.';
    craftableHtml = '<p class="c-notice c-notice--info">Warte auf ME-Bestände — craftbare Bauteile erscheinen automatisch.</p>';
  } else if (ms.remainingStars === 0) {
    craftableSub = `Alle ${fmt(ms.goalStars)} ATM Stars liegen im ME.`;
    craftableHtml = `<p class="c-notice c-notice--ok">Ziel „${esc(ms.label)}“ vollständig gedeckt.</p>`;
  } else if (craftable.length > 0) {
    craftableSub = 'Klicken zum Sprung in den Rezeptbaum.';
    craftableHtml = craftable.slice(0, 6).map((item) => `
      <button type="button" class="star-action-row" data-jump-part="${esc(item.key)}">
        ${renderItemSlot(item.icon, grid, { size: 'md', tone: 'fluix', title: item.label, badge: 'craft' })}
        <span class="star-action-copy">
          <span class="star-action-title">${esc(item.label)}</span>
          <span class="star-action-meta">${esc(item.station)} · ${item.fullyCraftable ? 'Restbedarf deckbar' : `${fmt(item.effectiveMissing)} danach offen`}</span>
        </span>
        ${renderBadge(`+${fmt(item.craftableNow)}`, 'fluix')}
      </button>`).join('');
  } else if (ms.closestPart) {
    const c = ms.closestPart;
    craftableSub = 'Kein Bauteil komplett craftbar — am nächsten dran:';
    craftableHtml = `
      <button type="button" class="star-closest" data-jump-part="${esc(c.key)}">
        <div class="star-closest-head">
          ${renderItemSlot(c.icon, grid, { size: 'md', title: c.label })}
          <span class="star-action-copy">
            <span class="star-action-title">${esc(c.label)}</span>
            <span class="star-action-meta">${esc(c.station)} · ${fmt(c.ingredientsReadyCount)}/${fmt(c.ingredientsTotalCount)} Zutaten gedeckt</span>
          </span>
          ${renderBadge(fmtPercent(c.readinessPct), 'warn')}
        </div>
        ${renderDualProgress(0, 0, { size: 'sm', partialPct: c.readinessPct, label: `${c.label} Fortschritt` })}
      </button>`;
  } else {
    craftableSub = 'Alle Bauteile gedeckt.';
    craftableHtml = '<p class="c-notice c-notice--ok">Alle 13 Bauteile im ME — bereit für den Runic Star Altar.</p>';
  }

  const bottlenecks = (ms.bottlenecks || []).slice(0, 5);
  let bottleneckSub = 'Keine offenen Engpässe für dieses Ziel.';
  let bottleneckHtml = `<p class="c-notice c-notice--ok">Keine fehlenden Zutaten für „${esc(ms.label)}“.</p>`;

  if (bottlenecks.length) {
    bottleneckSub = hasStock
      ? 'Klicken für Item-ID, NBT-Regeln und betroffene Bauteile.'
      : 'Kritische Engpässe nach geteilten Pools, Sonder-NBT und Gesamtmenge.';
    bottleneckHtml = bottlenecks.map((b) => {
      const tags = [
        b.shared ? renderBadge(`Geteilt · ${fmt(b.usedBy.length)}`, 'gold') : '',
        b.hasSpecialRequirements ? renderBadge('NBT', 'nbt') : '',
      ].filter(Boolean).join('');
      return `
        <button type="button" class="star-action-row" data-inspect-shopping="${esc(b.key)}">
          <span class="star-action-qty">
            <strong class="star-val star-val--warn">${hasStock ? `−${fmt(b.missing)}` : fmt(b.totalNeeded)}</strong>
            <span class="star-action-pct">${hasStock ? esc(fmtPercent(b.coveragePct)) : esc(b.mod.label)}</span>
          </span>
          ${renderItemSlot(b.icon, grid, { size: 'md', tone: b.hasSpecialRequirements ? 'nbt' : '', title: b.label })}
          <span class="star-action-copy">
            <span class="star-action-title">${esc(b.label)} ${tags}</span>
            <span class="star-action-meta">${esc(b.usedBy.map((u) => u.partLabel).join(', '))}</span>
          </span>
        </button>`;
    }).join('');
  }

  return {
    craftableBadgeText: hasStock ? `${fmt(craftable.length)} bereit` : '–',
    craftableBadgeTone: craftable.length > 0 ? 'fluix' : 'neutral',
    craftableSub,
    craftableHtml,
    bottleneckBadgeText: bottlenecks.length ? `Top ${bottlenecks.length}` : 'Keine',
    bottleneckBadgeTone: bottlenecks.length ? 'warn' : 'ok',
    bottleneckSub,
    bottleneckHtml,
  };
}

export function renderDiamondPanelView(plan, ms) {
  const d = ms.parts.find((p) => p.key === 'allthetweaks:dimensional_seed')
    ?.ingredients.find((i) => i.key === 'allthecompressed:diamond_block_4x');
  const t = plan.diamondTelemetry;
  const h = t?.history;
  const inventory = t?.inventory ?? {};
  const n = (id) => (inventory[id] == null
    ? 'unbekannt'
    : inventory[id] === Number.MAX_SAFE_INTEGER ? `≥ ${fmt(inventory[id])} (gedeckelt)` : fmt(inventory[id]));

  const known = plan.stock !== null && d?.inMe != null;
  const missing = known ? d.missing : null;
  const subText = `${known ? fmt(d.inMe) : '–'} / ${fmt(d?.needed)} Diamantblöcke 4x im ME / Restbedarf · Fehlen: ${missing == null ? 'unbekannt' : fmt(missing)} · ${ms.label}`;
  const badgeHtml = renderBadge(missing === 0 ? 'Ziel gedeckt' : 'Live-Bestand · nur lesend', missing === 0 ? 'ok' : 'fluix');

  const net = h?.netDiamonds;
  const flow = net == null ? 'Noch nicht messbar' : `${net > 0 ? '+' : ''}${fmt(net)} Diamant-Äquivalente`;
  const winText = net == null
    ? 'Warte auf vollständige, frische Meldungen derselben Quelle.'
    : `${fmt(h.windowMinutes)} min · ${fmt(h.ratePerHour)} / h · ${h.sampleCount} Messpunkte`;

  const candidate = t?.status === 'conditional-inventory-bound' && t.additional4xBound != null;
  const remaining = missing == null || !candidate || t.additionalDiamondEquivalent == null
    ? null
    : Math.max(0, missing * 59049 - t.additionalDiamondEquivalent);

  let eta = 'Nicht belastbar';
  let etaNote = 'Keine stabile positive Netto-Rate; keine Zeit-Zusage.';
  let etaTone = '';
  if (missing === 0) {
    eta = 'Ziel gedeckt';
    etaNote = 'Kein weiterer Diamond-Bedarf.';
    etaTone = ' c-kpi--ok';
  } else if (remaining === 0) {
    eta = 'Material rechnerisch gedeckt';
    etaNote = 'Standardroute vorausgesetzt; Craft-Dauer unbekannt.';
    etaTone = ' c-kpi--ok';
  } else if (remaining != null && h?.stable && h.ratePerHour > 0) {
    eta = formatDurationHours(remaining / h.ratePerHour) || '< 1 min';
    etaNote = `Bedingte Material-ETA für ${fmt(remaining)} fehlende Diamant-Äquivalente, bei gleichbleibendem Netto; keine Craft-Dauer.`;
    etaTone = ' c-kpi--fluix';
  }

  const tile = (title, value, note, extra = ' c-kpi--fluix') => `
    <article class="c-kpi${extra} star-diamond-tile">
      <span class="c-kpi-label">${esc(title)}</span>
      <strong class="star-diamond-val">${esc(value)}</strong>
      <span class="c-kpi-sub">${esc(note)}</span>
    </article>`;

  const tiersHtml = [
    tile('Diamanten im ME', n('minecraft:diamond'), `Diamond Essence: ${n('mysticalagriculture:diamond_essence')} · gewöhnliche Blöcke: ${n('minecraft:diamond_block')}`),
    tile('Nettoänderung · kein Bruttozufluss', flow, winText, net > 0 ? ' c-kpi--ok' : ''),
    tile('Verifiziert craftbar', 'Unbekannt', candidate ? `Kandidat: bis zu ${fmt(t.additional4xBound)} zusätzliche 4x aus Bestand (keine Craft-Zusage)` : 'Kandidat: unbekannt · aktive ME-Patternroute nicht geprüft', ''),
    tile('ETA · verbleibender Diamond-Bedarf', eta, etaNote, etaTone),
  ].join('');

  const pct = known ? Math.min(100, Math.max(0, d.coveragePct ?? 0)) : 0;
  const notes = [
    `Kompression 1x–9x: ${Array.from({ length: 9 }, (_, i) => n(`allthecompressed:diamond_block_${i + 1}x`)).join(' / ')}`,
    'Netto normalisiert Essenz, Diamanten und alle Blockstufen; interne Standard-Konversion ist kein Zufluss. Standardroute: 9 Essenz → Diamant, 9 Diamanten → Block, 9 je Stufe.',
    'Kandidat/ETA: Reserve 500 je Eingang; vorhandene 4x nicht doppelt gezählt. Aktive Pattern, Reservierungen, Varianten und CPU-Verfügbarkeit unbekannt. Quelle ist keine verifizierte Grid-ID.',
    t?.status === 'unknown' ? `Bestandsgrenze nicht verfügbar (${(t.reasons ?? []).join(', ')}).` : '',
    h ? `Messstatus: ${h.status}${h.from ? ` · ${h.from} bis ${h.to}` : ''}` : 'Messhistorie noch nicht verfügbar.',
    t?.source ? `Quelle: ${t.source} · Stand: ${t.at}` : 'Quelle/Bestandsmeldung unbekannt.',
  ];

  return { subText, badgeHtml, tiersHtml, pct, noteText: notes.filter(Boolean).join(' ') };
}
