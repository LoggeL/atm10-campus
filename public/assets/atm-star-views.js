// Pure HTML renderers for /atm-star Explorer tabs (Parts Ledger, Shopping List, Starry-Bee Roadmap).
import { esc, fmt, fmtPercent } from './format.js?v=20261214-hive-2';
import { renderBadge, renderEmpty } from './ui.js?v=20261214-hive-2';
import { STATUS_LABELS } from './atm-star-state.js?v=20261214-hive-2';
import {
  renderDeltaTag,
  renderDualProgress,
  renderItemSlot,
  renderMissingCell,
  renderNbtButton,
} from './atm-star-panels.js?v=20261214-hive-2';

function renderIngredientRow(part, ing, plan, state, hasStock) {
  const grid = plan.iconGrid;
  const icons = ing.alternatives
    .filter((opt) => Number.isInteger(opt.icon))
    .map((opt) => renderItemSlot(opt.icon, grid, {
      size: 'sm',
      tone: ing.hasSpecialRequirements ? 'nbt' : '',
      title: opt.label,
      badge: hasStock && ing.effectiveMissing === 0 && ing.alternatives.length === 1 ? 'ok' : '',
    }))
    .join('');

  const tags = [
    ing.shared && ing.sharedPool
      ? `<span class="c-badge c-badge--gold" title="Geteilt von ${ing.sharedPool.consumersCount} Bauteilen (${fmt(ing.sharedPool.perStar)}/Star)">Geteilt · ${fmt(ing.sharedPool.consumersCount)}</span>`
      : '',
    renderNbtButton(ing.requirements, `data-inspect-ing="${esc(ing.key)}" data-inspect-part="${esc(part.key)}"`),
    hasStock && ing.compressibleFromLower > 0 ? renderBadge(`+${fmt(ing.compressibleFromLower)} kompr.`, 'fluix') : '',
    hasStock && ing.delta ? renderDeltaTag(ing.delta, ing.key, state.flashedKeys) : '',
  ].filter(Boolean).join('');

  const altStrip = ing.isAlternativeGroup
    ? `<div class="star-alt-strip">${ing.alternatives.map((opt) => `
        <span class="star-alt-item">
          ${renderItemSlot(opt.icon, grid, { size: 'sm', title: opt.label })}
          <span>${esc(opt.label)}:</span>
          <b>${hasStock ? fmt(opt.inMe) : '–'}</b>
        </span>`).join('')}</div>`
    : '';

  const facts = [
    esc(ing.mod?.label || ''),
    `${fmt(ing.perRecipe)} je Bauteil`,
    `${fmt(ing.totalForGoal)} für Ziel`,
    hasStock && ing.missing > 0 && ing.allocated < (ing.inMe ?? 0) ? `${fmt(ing.allocated)} eingeplant` : '',
  ].filter(Boolean);

  const craftDisplay = hasStock && ing.compressibleFromLower > 0
    ? `<span class="star-val star-val--fluix">+${fmt(ing.compressibleFromLower)}</span>`
    : '<span class="star-val star-val--muted">–</span>';
  const meClass = hasStock ? (state.flashedKeys.has(ing.key) ? 'star-val star-flash' : 'star-val') : 'star-val star-val--muted';

  return `
    <li class="star-ing-row" data-ing-key="${esc(ing.key)}">
      ${renderMissingCell(ing.effectiveMissing, hasStock)}
      <div class="star-ing-main">
        <div class="star-ing-icons">${icons}</div>
        <div class="star-ing-copy">
          <div class="star-row-title-line">
            <button type="button" class="star-title-btn" data-inspect-ing="${esc(ing.key)}" data-inspect-part="${esc(part.key)}">${esc(ing.label)}</button>
            ${tags}
          </div>
          ${altStrip}
          <div class="star-inline-meta">${facts.join(' · ')}</div>
          ${hasStock ? `<div class="star-row-progress">${renderDualProgress(ing.coveragePct, 0, { size: 'sm' })}</div>` : ''}
        </div>
      </div>
      <div class="star-cell"><span class="star-cell-label">Bedarf</span><span class="star-val">${fmt(ing.needed)}</span></div>
      <div class="star-cell"><span class="star-cell-label">Im ME</span><span class="${meClass}">${hasStock ? fmt(ing.inMe) : '–'}</span></div>
      <div class="star-cell"><span class="star-cell-label">Craftbar</span>${craftDisplay}</div>
      <div class="star-row-end">
        <button type="button" class="c-btn c-btn--ghost c-btn--sm" data-inspect-ing="${esc(ing.key)}" data-inspect-part="${esc(part.key)}">Details</button>
      </div>
    </li>`;
}

export function renderPartsHtml(plan, state, visibleEntries) {
  const grid = plan.iconGrid;
  const hasStock = plan.stock !== null;

  return visibleEntries.map(({ part, visibleIngredients, autoOpen }) => {
    const isOpen = autoOpen || Boolean(state.openParts?.has(part.key));
    const st = STATUS_LABELS[part.status] || STATUS_LABELS.unknown;
    const iconBadge = part.status === 'done' ? 'ok' : part.status === 'craftable' ? 'craft' : '';
    const slotTone = part.status === 'craftable' ? 'fluix' : part.hasSpecialRequirements ? 'nbt' : '';
    const nbtBtn = renderNbtButton(part.requirements, `data-inspect-part="${esc(part.key)}"`);
    const deltaTag = hasStock && part.delta ? renderDeltaTag(part.delta, part.key, state.flashedKeys) : '';

    const craftCell = !hasStock
      ? '<span class="star-val star-val--muted">–</span>'
      : part.craftableNow > 0
        ? `<span class="star-val star-val--fluix">+${fmt(part.craftableNow)}</span>`
        : '<span class="star-val star-val--muted">0</span>';
    const meClass = hasStock ? (state.flashedKeys.has(part.key) ? 'star-val star-flash' : 'star-val') : 'star-val star-val--muted';
    const partPartialPct = hasStock
      ? Math.max(0, Math.round(((part.readinessPct ?? 0) - (part.directPct ?? 0) - (part.craftablePct ?? 0)) * 10) / 10)
      : 0;

    const metaBits = [
      esc(part.mod?.label || ''),
      esc(part.station),
      `${fmt(part.perRecipe)}/Star · ${fmt(part.totalForGoal)} Ziel`,
      hasStock ? `${fmt(part.ingredientsReadyCount)}/${fmt(part.ingredientsTotalCount)} Zutaten` : '',
    ].filter(Boolean);

    return `
      <details class="star-part" data-part-key="${esc(part.key)}" data-status="${esc(part.status)}"${isOpen ? ' open' : ''}>
        <summary class="star-part-summary">
          ${renderMissingCell(part.missing, hasStock)}
          <div class="star-part-main">
            ${renderItemSlot(part.icon, grid, { size: 'md', tone: slotTone, title: part.label, badge: iconBadge })}
            <div class="star-part-copy">
              <div class="star-row-title-line">
                <span class="star-part-title">${esc(part.label)}</span>
                ${renderBadge(st.text, st.tone)}
                ${nbtBtn}
                ${deltaTag}
              </div>
              <div class="star-inline-meta">${metaBits.join(' · ')}</div>
              ${hasStock ? `<div class="star-part-progress">${renderDualProgress(part.directPct, part.craftablePct, { size: 'sm', partialPct: partPartialPct, label: `${part.label} Deckung` })}<span class="star-part-pct">${esc(fmtPercent(part.readinessPct))}</span></div>` : ''}
            </div>
          </div>
          <div class="star-cell"><span class="star-cell-label">Bedarf</span><span class="star-val">${fmt(part.needed)}</span></div>
          <div class="star-cell"><span class="star-cell-label">Im ME</span><span class="${meClass}">${hasStock ? fmt(part.inMe) : '–'}</span></div>
          <div class="star-cell"><span class="star-cell-label">Craftbar</span>${craftCell}</div>
          <div class="star-row-end">
            <button type="button" class="c-btn c-btn--ghost c-btn--sm" data-inspect-part="${esc(part.key)}">Details</button>
            <span class="star-chevron" aria-hidden="true"></span>
          </div>
        </summary>
        ${visibleIngredients.length
          ? `<ul class="star-ingredients">${visibleIngredients.map((ing) => renderIngredientRow(part, ing, plan, state, hasStock)).join('')}</ul>`
          : '<p class="star-sub-empty">Alle Zutaten für dieses Bauteil sind gedeckt.</p>'}
      </details>`;
  }).join('');
}

function renderShoppingRow(item, grid, hasStock) {
  const tags = [
    item.shared ? renderBadge(`Geteilt · ${fmt(item.usedBy.length)}`, 'gold') : '',
    renderNbtButton(item.requirements, `data-inspect-shopping="${esc(item.key)}"`),
    hasStock && item.compressibleFromLower > 0 ? renderBadge(`+${fmt(item.compressibleFromLower)} kompr.`, 'fluix') : '',
  ].filter(Boolean).join('');

  const usedByHtml = (item.usedBy || []).map((u) => `
    <button type="button" class="star-used-chip" data-jump-part="${esc(u.partKey)}" title="Zu ${esc(u.partLabel)} springen">${esc(u.partLabel)}</button>
  `).join('');

  return `
    <div class="star-shop-row">
      ${renderMissingCell(item.missing, hasStock)}
      <div class="star-shop-item">
        ${renderItemSlot(item.icon, grid, { size: 'sm', tone: item.hasSpecialRequirements ? 'nbt' : '', title: item.label })}
        <div class="star-shop-copy">
          <div class="star-row-title-line">
            <button type="button" class="star-title-btn" data-inspect-shopping="${esc(item.key)}">${esc(item.label)}</button>
            ${tags}
          </div>
          <div class="star-inline-meta">${esc(item.mod?.label || '')}</div>
          ${hasStock ? `<div class="star-row-progress">${renderDualProgress(item.coveragePct, 0, { size: 'sm' })}</div>` : ''}
        </div>
      </div>
      <div class="star-used-by">${usedByHtml}</div>
      <div class="star-cell"><span class="star-cell-label">Bedarf</span><span class="star-val">${fmt(item.totalNeeded)}</span></div>
      <div class="star-cell"><span class="star-cell-label">Im ME</span><span class="${hasStock ? 'star-val' : 'star-val star-val--muted'}">${hasStock ? fmt(item.inStock) : '–'}</span></div>
      <div class="star-row-end">
        <button type="button" class="c-btn c-btn--ghost c-btn--sm" data-inspect-shopping="${esc(item.key)}">Details</button>
      </div>
    </div>`;
}

export function renderShoppingHtml(plan, state, items) {
  const grid = plan.iconGrid;
  const hasStock = plan.stock !== null;
  const head = `
    <div class="star-shop-head" aria-hidden="true">
      <span class="num">Fehlt</span><span>Item &amp; Bedingungen</span><span>Verwendet in</span>
      <span class="num">Bedarf</span><span class="num">Im ME</span><span></span>
    </div>`;

  if (state.shoppingGroup === 'mod') {
    const groups = new Map();
    for (const item of items) {
      const modName = item.mod?.label || 'Sonstige';
      if (!groups.has(modName)) groups.set(modName, []);
      groups.get(modName).push(item);
    }
    const sortedMods = [...groups.entries()].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0], 'de'));
    return sortedMods.map(([modName, modItems]) => `
      <details class="c-accordion star-mod-group" open>
        <summary>
          <span class="star-mod-name">${esc(modName)}</span>
          ${renderBadge(`${fmt(modItems.length)} ${modItems.length === 1 ? 'Item' : 'Items'}`, 'warn')}
        </summary>
        <div class="star-shop-table">${head}${modItems.map((i) => renderShoppingRow(i, grid, hasStock)).join('')}</div>
      </details>`).join('');
  }

  return `<div class="star-shop-table">${head}${items.map((i) => renderShoppingRow(i, grid, hasStock)).join('')}</div>`;
}

export function renderRoadmapHtml(plan) {
  const map = plan?.starryBeeRoadmap;
  if (!map) return renderEmpty({ title: 'Keine Roadmap verfügbar' });
  const hasStock = plan.stock !== null;
  const firstPendingIndex = map.steps.findIndex((s) => !s.done);

  return `
    <div class="c-panel c-panel--gold star-roadmap-hero">
      <div>
        <p class="c-eyebrow">Phase 2 · Endlose Produktion</p>
        <h2>${esc(map.title)}</h2>
        <p class="c-page-sub">${esc(map.subtitle)}</p>
      </div>
      <div class="c-row">
        ${(map.links || []).map((link) => `<a class="c-btn c-btn--sm" href="${esc(link.href)}"${link.href.startsWith('/') ? '' : ' target="_blank" rel="noopener noreferrer"'}>${esc(link.label)} ${link.href.startsWith('/') ? '→' : '↗'}</a>`).join('')}
      </div>
    </div>
    <div class="star-roadmap-grid">
      ${map.steps.map((step, idx) => {
        const isDone = hasStock && step.done;
        const isCurrent = hasStock && !isDone && idx === firstPendingIndex;
        const panelTone = isDone ? ' star-step--done' : isCurrent ? ' star-step--active' : '';
        const statusBadge = isDone ? renderBadge('Erreicht', 'ok')
          : isCurrent ? renderBadge('Aktueller Schritt', 'fluix') : renderBadge('Ausstehend', 'neutral');
        const tags = [
          step.targetStars ? renderBadge(`Ziel: ${fmt(step.targetStars)} Stars`, 'gold') : '',
          step.targetBlocks ? renderBadge(`${fmt(step.targetBlocks)} ${step.targetBlocks === 1 ? 'Block' : 'Blöcke'}`, 'neutral') : '',
          step.shardsPerStar ? renderBadge(`${fmt(step.shardsPerStar)} Shards/Star`, 'fluix') : '',
        ].filter(Boolean).join('');
        return `
          <article class="c-panel star-step${panelTone}">
            <div class="star-step-top"><span class="star-step-num">${String(step.step).padStart(2, '0')}</span>${statusBadge}</div>
            <h3>${esc(step.title)}</h3>
            <p class="star-step-detail">${esc(step.detail)}</p>
            ${tags ? `<div class="c-row star-step-foot">${tags}</div>` : ''}
          </article>`;
      }).join('')}
    </div>`;
}
