// Pure state, filtering, sorting, lookup, and export helpers for /atm-star.
// Free of DOM access so Node unit tests can import directly.
import { fmt } from './format.js?v=20261207-atm10-v1';

export const STATUS_LABELS = {
  done: { text: 'Gedeckt', tone: 'ok' },
  craftable: { text: 'Craftbar', tone: 'fluix' },
  partial: { text: 'Teilweise', tone: 'warn' },
  missing: { text: 'Fehlt', tone: 'danger' },
  unknown: { text: 'Offen', tone: 'neutral' },
};

export function createInitialState() {
  return {
    plan: null,
    milestoneId: '18',
    view: 'parts',
    onlyMissing: true,
    partsFilter: 'all',
    partsSort: 'recipe',
    partsSearch: '',
    shoppingSearch: '',
    shoppingGroup: 'flat',
    shoppingFilter: 'all',
    shoppingSort: 'missing-desc',
    openParts: null,
    expandedBeforeSearch: null,
    drawerTarget: null,
    lastCounts: new Map(),
    flashedKeys: new Set(),
  };
}

export function activeMilestone(state) {
  if (!state?.plan) return null;
  return state.plan.milestones?.[state.milestoneId] ?? state.plan.milestones?.['18'] ?? null;
}

export function formatDurationHours(hours) {
  if (hours == null || !Number.isFinite(hours)) return null;
  if (hours === 0) return 'Bereit';
  if (hours < 1) return `ca. ${Math.max(1, Math.round(hours * 60))} min`;
  if (hours < 48) return `ca. ${hours.toLocaleString('de-DE', { maximumFractionDigits: 1 })} Std.`;
  const days = Math.floor(hours / 24);
  const rem = Math.round(hours % 24);
  return rem > 0 ? `ca. ${days} T ${rem} Std.` : `ca. ${days} Tage`;
}

export function collectCurrentCounts(plan) {
  const map = new Map();
  if (!plan?.stock) return map;
  if (plan.atmStar?.inMe != null) map.set(plan.atmStar.key, plan.atmStar.inMe);
  if (plan.atmStarBlock?.inMe != null) map.set(plan.atmStarBlock.key, plan.atmStarBlock.inMe);
  for (const tier of plan.netherStars || []) {
    if (tier.inMe != null) map.set(tier.key, tier.inMe);
  }
  for (const part of plan.groups || []) {
    for (const opt of part.alternatives || []) {
      if (opt.inMe != null) map.set(opt.key, opt.inMe);
    }
    for (const ing of part.ingredients || []) {
      for (const opt of ing.alternatives || []) {
        if (opt.inMe != null) map.set(opt.key, opt.inMe);
      }
    }
  }
  return map;
}

export function diffStockCounts(prevCounts, plan) {
  const nextCounts = collectCurrentCounts(plan);
  const flashedKeys = new Set();
  if (prevCounts && prevCounts.size > 0) {
    for (const [key, val] of nextCounts) {
      const prev = prevCounts.get(key);
      if (prev !== undefined && val > prev) flashedKeys.add(key);
    }
  }
  return { nextCounts, flashedKeys };
}

export function partSearchBlob(part) {
  const own = [
    part.label,
    part.id,
    part.mod?.label,
    part.mod?.id,
    part.station,
    part.stationDetail,
    ...(part.requirements || []).map((r) => `${r.badge} ${r.label} ${r.detail}`),
  ];
  return own.filter(Boolean).join(' ').toLocaleLowerCase('de');
}

export function ingredientSearchBlob(ing) {
  const bits = [
    ing.label,
    ing.id,
    ing.mod?.label,
    ing.mod?.id,
    ...(ing.alternatives || []).flatMap((a) => [a.label, a.id, a.mod?.label, a.mod?.id]),
    ...(ing.requirements || []).map((r) => `${r.badge} ${r.label} ${r.detail}`),
    ing.shared ? 'geteilt shared pool' : '',
  ];
  return bits.filter(Boolean).join(' ').toLocaleLowerCase('de');
}

export function ingredientsForView(part, hasStock, onlyMissing) {
  return onlyMissing && hasStock
    ? part.ingredients.filter((ing) => ing.effectiveMissing > 0)
    : part.ingredients;
}

export function matchesPartFilter({ part, ingredients }, filter) {
  if (filter === 'all') return true;
  if (filter === 'open') return part.status !== 'done';
  if (filter === 'craftable') return (part.craftableNow ?? 0) > 0;
  if (filter === 'done') return part.status === 'done';
  if (filter === 'nbt') return part.hasSpecialRequirements || ingredients.some((ing) => ing.hasSpecialRequirements);
  return true;
}

export function sortParts(parts, sortKey) {
  const list = [...parts];
  if (sortKey === 'readiness-asc') {
    return list.sort((a, b) => (a.readinessPct ?? -1) - (b.readinessPct ?? -1) || b.missing - a.missing);
  }
  if (sortKey === 'readiness-desc') {
    return list.sort((a, b) => (b.readinessPct ?? -1) - (a.readinessPct ?? -1) || a.missing - b.missing);
  }
  if (sortKey === 'missing-desc') {
    return list.sort((a, b) => b.missing - a.missing);
  }
  if (sortKey === 'craftable-first') {
    return list.sort((a, b) => (b.craftableNow ?? 0) - (a.craftableNow ?? 0) || (b.readinessPct ?? 0) - (a.readinessPct ?? 0));
  }
  return list;
}

export function selectPartEntries(ms, state, hasStock) {
  const term = state.partsSearch.trim().toLocaleLowerCase('de');
  const entries = sortParts(ms.parts, state.partsSort)
    .filter((part) => !state.onlyMissing || !hasStock || part.missing > 0)
    .map((part) => ({
      part,
      ingredients: ingredientsForView(part, hasStock, state.onlyMissing),
    }));

  const filterCounts = {};
  for (const key of ['all', 'open', 'craftable', 'done', 'nbt']) {
    filterCounts[key] = entries.filter((entry) => matchesPartFilter(entry, key)).length;
  }

  const visibleEntries = [];
  for (const entry of entries) {
    if (!matchesPartFilter(entry, state.partsFilter)) continue;
    const { part, ingredients } = entry;
    const parentMatches = !term || partSearchBlob(part).includes(term);
    let visibleIngredients = state.partsFilter === 'nbt' && !part.hasSpecialRequirements
      ? ingredients.filter((ing) => ing.hasSpecialRequirements)
      : ingredients;
    if (term && !parentMatches) {
      visibleIngredients = visibleIngredients.filter((ing) => ingredientSearchBlob(ing).includes(term));
      if (!visibleIngredients.length) continue;
    }
    visibleEntries.push({ part, visibleIngredients, autoOpen: Boolean(term && !parentMatches) });
  }

  return { entries, visibleEntries, filterCounts, term };
}

export function shoppingItemsForMilestone(ms, onlyMissing) {
  if (!ms) return [];
  return onlyMissing ? ms.shoppingList : ms.shoppingList.concat(ms.coveredShoppingItems || []);
}

export function filteredShoppingItems(ms, state) {
  const source = shoppingItemsForMilestone(ms, state.onlyMissing);
  const term = state.shoppingSearch.trim().toLocaleLowerCase('de');
  let items = [...source];

  if (state.shoppingFilter === 'shared') items = items.filter((i) => i.shared);
  else if (state.shoppingFilter === 'nbt') items = items.filter((i) => i.hasSpecialRequirements);

  if (term) {
    items = items.filter((i) => {
      const hay = [
        i.label,
        i.id,
        i.mod?.label,
        i.mod?.id,
        ...(i.usedBy || []).map((u) => u.partLabel),
        ...(i.requirements || []).map((r) => `${r.badge} ${r.label} ${r.detail}`),
        ...(i.alternatives || []).flatMap((a) => [a.label, a.id]),
      ].filter(Boolean).join(' ').toLocaleLowerCase('de');
      return hay.includes(term);
    });
  }

  if (state.shoppingSort === 'missing-desc') {
    items.sort((a, b) => b.missing - a.missing || a.label.localeCompare(b.label, 'de'));
  } else if (state.shoppingSort === 'coverage-asc') {
    items.sort((a, b) => (a.coveragePct ?? 0) - (b.coveragePct ?? 0) || b.missing - a.missing);
  } else if (state.shoppingSort === 'nbt-first') {
    items.sort((a, b) => Number(b.hasSpecialRequirements) - Number(a.hasSpecialRequirements) || Number(b.shared) - Number(a.shared) || b.missing - a.missing);
  } else if (state.shoppingSort === 'name-asc') {
    items.sort((a, b) => a.label.localeCompare(b.label, 'de'));
  }

  return { allItems: source, items };
}

export function findPart(milestone, partKey) {
  return milestone?.parts?.find((p) => p.key === partKey) ?? null;
}

export function findIngredientAcrossMilestone(milestone, ingKey, preferredPartKey = null) {
  if (!milestone) return null;
  if (preferredPartKey) {
    const p = findPart(milestone, preferredPartKey);
    const match = p?.ingredients?.find((i) => i.key === ingKey);
    if (match) return { part: p, ing: match };
  }
  for (const p of milestone.parts || []) {
    const match = p.ingredients?.find((i) => i.key === ingKey);
    if (match) return { part: p, ing: match };
  }
  return null;
}

export function buildShoppingMarkdown(ms, items, hasStock) {
  const header = `# ATM-Star Einkaufsliste · ${ms.label} (${items.length} Positionen)`;
  const lines = items.map((item) => {
    const tags = [
      item.mod?.label,
      item.shared ? 'Geteilt' : '',
      ...(item.requirements || []).map((r) => r.badge),
    ].filter(Boolean);
    const qty = hasStock ? fmt(item.missing) : fmt(item.totalNeeded);
    const stockNote = hasStock ? ` (${fmt(item.inStock)} im ME)` : '';
    const mark = hasStock && item.missing === 0 ? 'x' : ' ';
    return `- [${mark}] ${qty}× ${item.label} (\`${item.id}\`)${stockNote}${tags.length ? ` — ${tags.join(', ')}` : ''}`;
  });
  return `${header}\n\n${lines.join('\n')}`;
}

function csvEscape(value) {
  const str = String(value ?? '');
  return /[",\r\n]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
}

export function buildShoppingCsv(items, hasStock) {
  const header = ['Item', 'Item-ID', 'Mod', 'Bedarf', 'Im ME', 'Fehlt', 'Deckung %', 'Geteilt', 'Sonder-NBT', 'Verwendet in'];
  const rows = items.map((i) => [
    i.label,
    i.id,
    i.mod?.label || '',
    i.totalNeeded,
    hasStock ? i.inStock : '',
    hasStock ? i.missing : i.totalNeeded,
    hasStock && i.coveragePct != null ? i.coveragePct : '',
    i.shared ? 'Ja' : 'Nein',
    (i.requirements || []).map((r) => r.badge).join(' | '),
    (i.usedBy || []).map((u) => u.partLabel).join(' | '),
  ]);
  return '\uFEFF' + [header, ...rows].map((row) => row.map(csvEscape).join(',')).join('\r\n');
}
