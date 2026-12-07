// Pure slide-over Inspector Drawer renderer for /atm-star.
import { esc, fmt } from './format.js?v=20261207-atm10-v1';
import { renderBadge } from './ui.js?v=20261207-atm10-v1';
import {
  activeMilestone,
  findIngredientAcrossMilestone,
  findPart,
  ingredientsForView,
  shoppingItemsForMilestone,
} from './atm-star-state.js?v=20261207-atm10-v1';
import { renderItemSlot, renderMissingCell } from './atm-star-panels.js?v=20261207-atm10-v1';

export function renderInspectorView(plan, state) {
  const target = state.drawerTarget;
  if (!target || !plan) return null;
  const grid = plan.iconGrid;
  const hasStock = plan.stock !== null;
  const milestones = ['1', '9', '18'].map((id) => plan.milestones?.[id]).filter(Boolean);
  const curMs = activeMilestone(state);

  let title = '';
  let eyebrow = '';
  let icon = null;
  let idBars = [];
  let milestoneCardsHtml = '';
  let requirements = [];
  let rawRule = null;
  let alternatives = [];
  let relationsHtml = '';
  let jumpPartKey = null;

  if (target.type === 'part') {
    const part = findPart(curMs, target.key);
    if (!part) return null;
    title = part.label;
    eyebrow = `Altar-Bauteil · ${part.mod?.label || ''} · ${part.station}`;
    icon = part.icon;
    idBars = part.alternatives.map((a) => ({ label: a.label, id: a.id }));
    requirements = part.requirements || [];
    rawRule = part.rawRule;
    alternatives = part.alternatives || [];
    jumpPartKey = part.key;

    milestoneCardsHtml = milestones.map((m) => {
      const mp = findPart(m, target.key);
      const active = m.id === state.milestoneId ? ' star-m-card--active' : '';
      return `
        <div class="star-m-card${active}">
          <div class="star-m-card-label">${esc(m.shortLabel)}</div>
          <dl>
            <dt>Fehlt</dt><dd>${hasStock ? fmt(mp?.missing) : '–'}</dd>
            <dt>Bedarf</dt><dd>${fmt(mp?.needed)}</dd>
            <dt>Im ME</dt><dd>${hasStock ? fmt(mp?.inMe) : '–'}</dd>
            <dt>Craftbar</dt><dd>${hasStock ? `+${fmt(mp?.craftableNow)}` : '–'}</dd>
          </dl>
        </div>`;
    }).join('');

    const ingredients = ingredientsForView(part, hasStock, state.onlyMissing);
    relationsHtml = `
      <section class="star-drawer-section">
        <h3>Direkte Zutaten (${fmt(ingredients.length)})</h3>
        <div class="star-drawer-list">
          ${ingredients.length === 0 ? '<p class="muted">Alle Zutaten für dieses Bauteil sind gedeckt.</p>' : ''}
          ${ingredients.map((ing) => `
            <button type="button" class="star-drawer-row" data-inspect-ing="${esc(ing.key)}" data-inspect-part="${esc(part.key)}">
              ${renderMissingCell(ing.effectiveMissing, hasStock)}
              <span class="star-drawer-row-main">
                ${renderItemSlot(ing.icon, grid, { size: 'sm', title: ing.label })}
                <span>${esc(ing.label)}</span>
              </span>
            </button>`).join('')}
        </div>
      </section>`;
  } else if (target.type === 'ingredient' || target.type === 'shopping') {
    const found = findIngredientAcrossMilestone(curMs, target.key, target.partKey);
    const shopItem = shoppingItemsForMilestone(curMs, state.onlyMissing).find((s) => s.key === target.key);
    const ing = found?.ing;
    if (!ing && !shopItem) return null;

    title = ing?.label || shopItem.label;
    eyebrow = `Zutat · ${ing?.mod?.label || shopItem?.mod?.label || ''}`;
    icon = ing?.icon ?? shopItem?.icon;
    const opts = ing?.alternatives || shopItem?.alternatives || [];
    idBars = opts.map((a) => ({ label: a.label, id: a.id }));
    requirements = ing?.requirements || shopItem?.requirements || [];
    rawRule = ing?.rawRule || shopItem?.rawRule || null;
    alternatives = opts;
    const sharedPool = ing?.sharedPool || curMs?.sharedPools?.find((sp) => sp.key === target.key) || null;
    jumpPartKey = found?.part?.key || shopItem?.usedBy?.[0]?.partKey || null;

    milestoneCardsHtml = milestones.map((m) => {
      const mFound = findIngredientAcrossMilestone(m, target.key, target.partKey);
      const mPool = m.sharedPools?.find((sp) => sp.key === target.key);
      const mIng = mFound?.ing;
      const needed = mPool ? mPool.totalNeeded : (mIng?.needed ?? 0);
      const inStock = mPool ? mPool.inStock : (mIng?.inMe ?? null);
      const missing = mPool ? mPool.missing : (mIng?.effectiveMissing ?? mIng?.missing ?? 0);
      const active = m.id === state.milestoneId ? ' star-m-card--active' : '';
      return `
        <div class="star-m-card${active}">
          <div class="star-m-card-label">${esc(m.shortLabel)}</div>
          <dl>
            <dt>Fehlt</dt><dd>${hasStock ? fmt(missing) : '–'}</dd>
            <dt>${mPool ? 'Gesamtbedarf' : 'Bedarf'}</dt><dd>${fmt(needed)}</dd>
            <dt>Im ME</dt><dd>${hasStock ? fmt(inStock) : '–'}</dd>
          </dl>
        </div>`;
    }).join('');

    const consumers = sharedPool?.consumers || shopItem?.usedBy || (found?.part ? [{
      partKey: found.part.key,
      partLabel: found.part.label,
      partIcon: found.part.icon,
      needed: ing.needed,
      allocated: ing.allocated,
      missing: ing.effectiveMissing,
    }] : []);

    if (consumers.length) {
      relationsHtml = `
        <section class="star-drawer-section">
          <h3>${consumers.length > 1 ? `Geteilter Pool (${consumers.length} Bauteile)` : 'Verwendet in Bauteil'}</h3>
          <div class="star-drawer-list">
            ${consumers.map((c) => `
              <button type="button" class="star-drawer-row" data-inspect-part="${esc(c.partKey)}">
                <span class="star-drawer-row-main">
                  ${renderItemSlot(c.partIcon, grid, { size: 'sm', title: c.partLabel })}
                  <span>${esc(c.partLabel)}</span>
                </span>
                <span class="star-drawer-row-meta">Bedarf ${fmt(c.needed)}${hasStock ? ` · zugeteilt ${fmt(c.allocated)} · fehlt ${fmt(c.missing)}` : ''}</span>
              </button>`).join('')}
          </div>
        </section>`;
    }
  } else if (target.type === 'nether') {
    const tier = curMs?.netherStarSummary?.tiers?.find((t) => t.key === target.key);
    if (!tier) return null;
    title = tier.label;
    eyebrow = `Nether-Stern-Kompression · ×${fmt(tier.units)} Sterne`;
    icon = tier.icon;
    idBars = [{ label: tier.label, id: tier.id }];
    jumpPartKey = 'allthecompressed:nether_star_block_3x';
    milestoneCardsHtml = milestones.map((m) => {
      const mNs = m.netherStarSummary;
      const active = m.id === state.milestoneId ? ' star-m-card--active' : '';
      return `
        <div class="star-m-card${active}">
          <div class="star-m-card-label">${esc(m.shortLabel)}</div>
          <dl>
            <dt>3x-Bedarf</dt><dd>${fmt(mNs.needed3x)}</dd>
            <dt>Effektiv 3x</dt><dd>${hasStock ? fmt(mNs.effective3xAvailable) : '–'}</dd>
            <dt>Sterne fehlen</dt><dd>${hasStock ? fmt(mNs.missingNetherStars) : fmt(mNs.neededNetherStars)}</dd>
          </dl>
        </div>`;
    }).join('');
    relationsHtml = `
      <section class="star-drawer-section">
        <h3>Bestand dieser Stufe</h3>
        <p class="c-notice c-notice--info">Im ME: <strong>${hasStock ? fmt(tier.inMe) : '–'}</strong> Stück · entspricht <strong>${hasStock ? fmt(tier.equivalentNetherStars) : '–'}</strong> einzelnen Nethersternen (Faktor ×${fmt(tier.units)}).</p>
      </section>`;
  } else {
    return null;
  }

  const idSectionHtml = `
    <section class="star-drawer-section">
      <h3>Minecraft Item-ID (AE2 / JEI)</h3>
      ${idBars.map((bar) => `
        <div class="star-id-bar">
          <code class="star-id-code">${esc(bar.id)}</code>
          <button type="button" class="c-btn c-btn--sm" data-copy-id="${esc(bar.id)}">Kopieren</button>
        </div>`).join('')}
    </section>`;

  const altSectionHtml = alternatives.length > 1
    ? `<section class="star-drawer-section">
        <h3>Rezept-Alternativen (${alternatives.length} Optionen)</h3>
        <div class="star-drawer-list">
          ${alternatives.map((opt) => `
            <div class="star-drawer-row star-drawer-row--static">
              <span class="star-drawer-row-main">
                ${renderItemSlot(opt.icon, grid, { size: 'sm', title: opt.label })}
                <span>${esc(opt.label)} <small class="muted">(${esc(opt.mod?.label || '')})</small></span>
              </span>
              <span class="star-drawer-row-meta">Im ME: ${hasStock ? fmt(opt.inMe) : '–'}</span>
            </div>`).join('')}
        </div>
      </section>`
    : '';

  const reqSectionHtml = requirements.length > 0
    ? `<section class="star-drawer-section">
        <h3>Sonderbedingungen &amp; NBT</h3>
        <div class="star-req-list">
          ${requirements.map((req) => `
            <div class="star-req-item">
              <div class="star-req-head">${renderBadge(req.badge, 'nbt')}<strong>${esc(req.label)}</strong></div>
              <p>${esc(req.detail)}</p>
            </div>`).join('')}
        </div>
        ${rawRule ? `<details class="c-accordion star-raw-rule"><summary>Exakte CC:Tweaked-Regel (JSON)</summary><div class="c-accordion-body"><pre>${esc(JSON.stringify(rawRule, null, 2))}</pre></div></details>` : ''}
      </section>`
    : '';

  return {
    iconHtml: renderItemSlot(icon, grid, { size: 'xl', tone: requirements.length ? 'nbt' : 'gold', title }),
    eyebrow,
    title,
    bodyHtml: `
      ${idSectionHtml}
      <section class="star-drawer-section">
        <h3>Vergleich über alle Ziele</h3>
        <div class="star-milestone-grid">${milestoneCardsHtml}</div>
      </section>
      ${reqSectionHtml}
      ${altSectionHtml}
      ${relationsHtml}`,
    footHtml: `
      ${jumpPartKey ? `<button type="button" class="c-btn c-btn--sm" data-drawer-jump="${esc(jumpPartKey)}">Im Rezeptbaum öffnen</button>` : ''}
      <button type="button" class="c-btn c-btn--primary c-btn--sm" data-drawer-close>Schließen</button>`,
  };
}
