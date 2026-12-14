// ATM-Star-Checkliste controller: event-driven SSE + ETag live sync, filters, exports, drawer, keyboard shortcuts.
import { api, createEtagFetcher } from './campus-client.js?v=20261214-hive-2';
import { ago, fmt, fmtDateTime } from './format.js?v=20261214-hive-2';
import { connectLiveSync } from './live-updates.js?v=20261214-hive-2';
import { copyText, toast, updateSyncPill } from './ui.js?v=20261214-hive-2';
import {
  activeMilestone, buildShoppingCsv, buildShoppingMarkdown, createInitialState,
  diffStockCounts, filteredShoppingItems, findPart, selectPartEntries,
} from './atm-star-state.js?v=20261214-hive-2';
import { renderActionDeckView, renderDiamondPanelView, renderHeroView } from './atm-star-panels.js?v=20261214-hive-2';
import { renderPartsHtml, renderRoadmapHtml, renderShoppingHtml } from './atm-star-views.js?v=20261214-hive-2';
import { renderInspectorView } from './atm-star-drawer.js?v=20261214-hive-2';

const FILTER_LABELS = { all: 'Alle', open: 'Offen', craftable: 'Craftbar', done: 'Gedeckt', nbt: 'Sonder-NBT' };
const EL_IDS = [
  'syncPill', 'stock-status', 'refresh', 'stock-error', 'stock-waiting', 'milestoneSwitch',
  'heroDeck', 'heroReadiness', 'heroKpis', 'actionDeck', 'craftableBadge', 'craftableSub',
  'craftableList', 'bottleneckBadge', 'bottleneckSub', 'bottleneckList', 'netherBar',
  'netherSub', 'netherBadges', 'netherTiers', 'netherProgress', 'netherNote', 'explorer',
  'viewTabs', 'missingToggle', 'onlyMissing', 'tabPartsCount', 'tabShoppingCount',
  'toggleExpandAll', 'copyShopping', 'downloadShoppingCsv', 'panelParts', 'panelShopping',
  'panelRoadmap', 'search', 'partsFilterGroup', 'partsSort', 'partsMeta', 'resetPartsFilters',
  'parts', 'partsEmpty', 'shoppingSearch', 'shoppingGroupToggle', 'shoppingFilterGroup',
  'shoppingSort', 'shoppingMeta', 'resetShoppingFilters', 'shoppingContent', 'shoppingEmpty',
  'roadmapContent', 'starAnnounce', 'itemDrawer', 'drawerIcon', 'drawerEyebrow',
  'drawerTitle', 'drawerClose', 'drawerBody', 'drawerFoot',
];

export function mountAtmStar({
  doc = globalThis.document,
  win = globalThis.window,
  apiImpl = api,
  connectLiveSyncImpl = connectLiveSync,
  createEtagFetcherImpl = createEtagFetcher,
  toastImpl = toast,
  copyTextImpl = copyText,
  now = Date.now,
} = {}) {
  if (!doc) return null;
  const el = Object.fromEntries(EL_IDS.map((id) => [id, doc.getElementById(id)]));
  el.page = doc.querySelector('.star-page');

  const setText = (id, v) => { if (el[id]) el[id].textContent = v; };
  const setHtml = (id, v) => { if (el[id]) el[id].innerHTML = v; };
  const setHidden = (id, v) => { if (el[id]) el[id].hidden = Boolean(v); };

  const state = createInitialState();
  state.onlyMissing = Boolean(el.onlyMissing?.checked);
  let lastSyncState = null;
  const fetcher = createEtagFetcherImpl(apiImpl);

  const announce = (msg) => {
    if (!el.starAnnounce) return;
    el.starAnnounce.textContent = '';
    (globalThis.requestAnimationFrame || ((fn) => fn()))(() => setText('starAnnounce', msg));
  };

  function renderStatus(syncState = lastSyncState) {
    lastSyncState = syncState;
    if (el.syncPill && syncState) updateSyncPill(el.syncPill, syncState, { freshLabel: 'Live' });
    const busy = syncState?.phase === 'refreshing';
    if (el.refresh) { el.refresh.disabled = busy; el.refresh.classList?.toggle('is-spinning', busy); }
    const plan = state.plan;
    if (!plan) {
      if (syncState?.phase === 'error') setText('stock-status', 'ME-Stand nicht erreichbar');
      return;
    }
    const hasStock = plan.stock !== null;
    const stale = Boolean(hasStock && plan.stock.at && now() - Date.parse(plan.stock.at) > 20 * 60_000);
    if (el.syncPill && !syncState?.error && syncState?.phase !== 'error') {
      el.syncPill.dataset.state = !hasStock || stale ? 'stale' : 'current';
      if (!hasStock || stale) {
        el.syncPill.dataset.mode = 'paused';
        const label = el.syncPill.querySelector('.c-sync-mode');
        if (label) label.textContent = hasStock ? 'Letzter Stand' : 'Rezeptmodus';
      }
    }
    setText('stock-status', !hasStock
      ? 'Keine ME-Meldung'
      : `ME ${ago(plan.stock.at, now())} (${fmtDateTime(plan.stock.at)})${plan.stock.source ? ` · ${plan.stock.source}` : ''}${stale ? ' · veraltet' : ''}`);
    setHidden('stock-waiting', hasStock);
    if (!hasStock) {
      setText('stock-waiting', 'Sobald der Stationscomputer den ME-Bestand meldet, siehst du, was noch fehlt.');
    }
  }

  function updateExpandAllButton() {
    if (!el.toggleExpandAll || !el.parts) return;
    const details = [...el.parts.querySelectorAll('details.star-part')];
    el.toggleExpandAll.textContent = details.length > 0 && details.every((d) => d.open) ? 'Alle zuklappen' : 'Alle aufklappen';
    el.toggleExpandAll.disabled = details.length === 0;
  }

  function renderPartsView() {
    const plan = state.plan;
    const ms = activeMilestone(state);
    if (!plan || !ms) return;
    const hasStock = plan.stock !== null;
    const trimmed = state.partsSearch.trim();
    if (trimmed && !state.expandedBeforeSearch) state.expandedBeforeSearch = new Set(state.openParts);
    else if (!trimmed && state.expandedBeforeSearch) {
      state.openParts = new Set(state.expandedBeforeSearch);
      state.expandedBeforeSearch = null;
    }

    const { entries, visibleEntries, filterCounts, term } = selectPartEntries(ms, state, hasStock);
    setText('tabPartsCount', fmt(entries.length));
    for (const btn of el.partsFilterGroup?.querySelectorAll('button[data-filter]') || []) {
      const f = btn.dataset.filter;
      btn.hidden = state.onlyMissing && (f === 'done' || f === 'open');
      btn.setAttribute('aria-pressed', String(f === state.partsFilter));
      btn.textContent = `${FILTER_LABELS[f] || f} (${filterCounts[f] ?? 0})`;
    }
    setHidden('resetPartsFilters', !(term || state.partsFilter !== 'all' || state.partsSort !== 'recipe'));
    setText('partsMeta', `Zeige ${fmt(visibleEntries.length)} von ${fmt(ms.parts.length)} Altar-Bauteilen für „${ms.label}“`);

    if (!visibleEntries.length) {
      setHtml('parts', '');
      setHidden('partsEmpty', false);
      setText('partsEmpty', term
        ? `Kein Bauteil und keine Zutat für „${trimmed}“ gefunden.`
        : entries.length === 0 ? `Alle Bauteile für „${ms.label}“ sind gedeckt.` : 'Keine Bauteile passen zum gewählten Filter.');
      return updateExpandAllButton();
    }
    setHidden('partsEmpty', true);
    setHtml('parts', renderPartsHtml(plan, state, visibleEntries));
    updateExpandAllButton();
  }

  function renderShoppingView() {
    const plan = state.plan;
    const ms = activeMilestone(state);
    if (!plan || !ms) return;
    const hasStock = plan.stock !== null;
    const { allItems, items } = filteredShoppingItems(ms, state);
    setText('tabShoppingCount', fmt(allItems.length));
    for (const btn of el.shoppingGroupToggle?.querySelectorAll('button[data-group]') || []) {
      btn.setAttribute('aria-pressed', String(btn.dataset.group === state.shoppingGroup));
    }
    for (const btn of el.shoppingFilterGroup?.querySelectorAll('button[data-sfilter]') || []) {
      btn.setAttribute('aria-pressed', String(btn.dataset.sfilter === state.shoppingFilter));
    }
    setHidden('resetShoppingFilters', !(state.shoppingSearch.trim() || state.shoppingFilter !== 'all'));
    if (el.copyShopping) el.copyShopping.disabled = items.length === 0;
    if (el.downloadShoppingCsv) el.downloadShoppingCsv.disabled = items.length === 0;

    const totalMissing = items.reduce((sum, i) => sum + i.missing, 0);
    setText('shoppingMeta', allItems.length === 0
      ? `Alle Zutaten für „${ms.label}“ sind gedeckt!`
      : `${fmt(items.length)} von ${fmt(allItems.length)} Positionen · ${hasStock ? `${fmt(totalMissing)} Stück fehlen` : 'ME-Bestand ausstehend'}`);
    if (!items.length) {
      setHtml('shoppingContent', '');
      setHidden('shoppingEmpty', false);
      setText('shoppingEmpty', allItems.length === 0
        ? `Für „${ms.label}“ fehlen aktuell keine Zutaten mehr.`
        : 'Keine Einträge passen zum gewählten Suchbegriff oder Filter.');
      return;
    }
    setHidden('shoppingEmpty', true);
    setHtml('shoppingContent', renderShoppingHtml(plan, state, items));
  }

  function renderInspector() {
    const view = renderInspectorView(state.plan, state);
    if (!view) return;
    setHtml('drawerIcon', view.iconHtml);
    setText('drawerEyebrow', view.eyebrow);
    setText('drawerTitle', view.title);
    setHtml('drawerBody', view.bodyHtml);
    setHtml('drawerFoot', view.footHtml);
  }

  const openInspector = (target) => {
    state.drawerTarget = target;
    renderInspector();
    if (el.itemDrawer && !el.itemDrawer.open && typeof el.itemDrawer.showModal === 'function') el.itemDrawer.showModal();
  };
  const closeInspector = () => {
    state.drawerTarget = null;
    if (el.itemDrawer?.open && typeof el.itemDrawer.close === 'function') el.itemDrawer.close();
  };

  function setView(next) {
    state.view = next;
    for (const tab of el.viewTabs?.querySelectorAll('[role="tab"]') || []) {
      tab.setAttribute('aria-selected', String(tab.dataset.view === next));
    }
    setHidden('panelParts', next !== 'parts');
    setHidden('panelShopping', next !== 'shopping');
    setHidden('panelRoadmap', next !== 'roadmap');
    setHidden('missingToggle', next === 'roadmap');
    setHidden('toggleExpandAll', next !== 'parts');
    setHidden('copyShopping', next !== 'shopping');
    setHidden('downloadShoppingCsv', next !== 'shopping');
  }

  function jumpToPart(partKey) {
    closeInspector();
    if (state.view !== 'parts') setView('parts');
    if (state.onlyMissing && findPart(activeMilestone(state), partKey)?.status === 'done') {
      state.onlyMissing = false;
      if (el.onlyMissing) el.onlyMissing.checked = false;
      renderShoppingView();
    }
    if (state.partsFilter !== 'all' || state.partsSearch.trim()) {
      state.partsFilter = 'all'; state.partsSearch = '';
      if (el.search) el.search.value = '';
    }
    state.openParts?.add(partKey);
    renderPartsView();
    const escKey = typeof CSS !== 'undefined' && typeof CSS.escape === 'function' ? CSS.escape(partKey) : partKey;
    const node = el.parts?.querySelector(`details.star-part[data-part-key="${escKey}"]`);
    if (node) {
      node.open = true;
      node.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
      node.classList?.remove('is-highlighted');
      void node.offsetWidth;
      node.classList?.add('is-highlighted');
      node.querySelector('summary')?.focus({ preventScroll: true });
    }
  }

  function renderAll() {
    const plan = state.plan;
    const ms = activeMilestone(state);
    if (!plan || !ms) return;
    const grid = plan.iconGrid ?? { columns: 11, rows: 10 };
    const atlas = `${grid.columns * 100}% ${grid.rows * 100}%`;
    el.page?.style?.setProperty('--star-atlas-size', atlas);
    el.itemDrawer?.style?.setProperty('--star-atlas-size', atlas);

    if (state.openParts === null) {
      const firstOpen = ms.parts.find((p) => p.status !== 'done') ?? ms.parts[0];
      state.openParts = new Set(firstOpen ? [firstOpen.key] : []);
    }
    for (const btn of el.milestoneSwitch?.querySelectorAll('button[data-milestone]') || []) {
      btn.setAttribute('aria-pressed', String(btn.dataset.milestone === state.milestoneId));
    }

    const hero = renderHeroView(plan, ms);
    setHtml('heroReadiness', hero.readinessHtml);
    setHtml('heroKpis', hero.kpisHtml);
    setHidden('heroDeck', false);

    const deck = renderActionDeckView(plan, ms);
    if (el.craftableBadge) { el.craftableBadge.textContent = deck.craftableBadgeText; el.craftableBadge.className = `c-badge c-badge--${deck.craftableBadgeTone}`; }
    setText('craftableSub', deck.craftableSub);
    setHtml('craftableList', deck.craftableHtml);
    if (el.bottleneckBadge) { el.bottleneckBadge.textContent = deck.bottleneckBadgeText; el.bottleneckBadge.className = `c-badge c-badge--${deck.bottleneckBadgeTone}`; }
    setText('bottleneckSub', deck.bottleneckSub);
    setHtml('bottleneckList', deck.bottleneckHtml);
    setHidden('actionDeck', false);

    const diamond = renderDiamondPanelView(plan, ms);
    setText('netherSub', diamond.subText);
    setHtml('netherBadges', diamond.badgeHtml);
    setHtml('netherTiers', diamond.tiersHtml);
    if (el.netherProgress) {
      el.netherProgress.setAttribute('aria-valuenow', String(diamond.pct));
      el.netherProgress.innerHTML = `<span class="c-progress-bar c-progress-bar--fluix" style="width:${diamond.pct}%"></span>`;
    }
    setText('netherNote', diamond.noteText);
    setHidden('netherBar', false);

    renderPartsView();
    renderShoppingView();
    setHtml('roadmapContent', renderRoadmapHtml(plan));
    setView(state.view);
    setHidden('explorer', false);
    if (el.itemDrawer?.open && state.drawerTarget) renderInspector();
    renderStatus();
  }

  // Event bindings
  el.milestoneSwitch?.addEventListener('click', (e) => {
    const btn = e.target?.closest?.('button[data-milestone]');
    if (!btn || btn.dataset.milestone === state.milestoneId) return;
    state.milestoneId = btn.dataset.milestone;
    renderAll();
    const ms = activeMilestone(state);
    if (ms) announce(`Ziel gewechselt auf ${ms.label}`);
  });
  el.viewTabs?.addEventListener('click', (e) => { const t = e.target?.closest?.('button[data-view]'); if (t) setView(t.dataset.view); });
  el.onlyMissing?.addEventListener('change', () => {
    state.onlyMissing = Boolean(el.onlyMissing.checked);
    if (state.onlyMissing && ['done', 'open'].includes(state.partsFilter)) state.partsFilter = 'all';
    renderPartsView(); renderShoppingView();
  });
  el.partsFilterGroup?.addEventListener('click', (e) => { const b = e.target?.closest?.('button[data-filter]'); if (b) { state.partsFilter = b.dataset.filter; renderPartsView(); } });
  el.partsSort?.addEventListener('change', () => { state.partsSort = el.partsSort.value; renderPartsView(); });
  el.search?.addEventListener('input', () => { state.partsSearch = el.search.value; renderPartsView(); });
  el.resetPartsFilters?.addEventListener('click', () => {
    state.partsFilter = 'all'; state.partsSort = 'recipe'; state.partsSearch = '';
    if (el.search) el.search.value = '';
    if (el.partsSort) el.partsSort.value = 'recipe';
    renderPartsView();
  });
  el.toggleExpandAll?.addEventListener('click', () => {
    const details = [...(el.parts?.querySelectorAll('details.star-part') || [])];
    const open = !details.every((d) => d.open);
    for (const d of details) { d.open = open; if (open) state.openParts?.add(d.dataset.partKey); else state.openParts?.delete(d.dataset.partKey); }
    updateExpandAllButton();
  });
  el.parts?.addEventListener('toggle', (e) => {
    const d = e.target;
    if (d?.tagName !== 'DETAILS' || !d.classList?.contains('star-part')) return;
    if (!state.partsSearch.trim()) { if (d.open) state.openParts?.add(d.dataset.partKey); else state.openParts?.delete(d.dataset.partKey); }
    updateExpandAllButton();
  }, true);

  el.shoppingSearch?.addEventListener('input', () => { state.shoppingSearch = el.shoppingSearch.value; renderShoppingView(); });
  el.shoppingGroupToggle?.addEventListener('click', (e) => { const b = e.target?.closest?.('button[data-group]'); if (b) { state.shoppingGroup = b.dataset.group; renderShoppingView(); } });
  el.shoppingFilterGroup?.addEventListener('click', (e) => { const b = e.target?.closest?.('button[data-sfilter]'); if (b) { state.shoppingFilter = b.dataset.sfilter; renderShoppingView(); } });
  el.shoppingSort?.addEventListener('change', () => { state.shoppingSort = el.shoppingSort.value; renderShoppingView(); });
  el.resetShoppingFilters?.addEventListener('click', () => {
    state.shoppingSearch = ''; state.shoppingFilter = 'all';
    if (el.shoppingSearch) el.shoppingSearch.value = '';
    renderShoppingView();
  });

  el.copyShopping?.addEventListener('click', async () => {
    const ms = activeMilestone(state);
    const { items } = filteredShoppingItems(ms, state);
    if (!ms || !items.length) return;
    if (await copyTextImpl(buildShoppingMarkdown(ms, items, state.plan?.stock !== null), `Einkaufsliste (${items.length}) als Markdown kopiert`)) {
      announce('Einkaufsliste in die Zwischenablage kopiert');
    }
  });
  el.downloadShoppingCsv?.addEventListener('click', () => {
    const ms = activeMilestone(state);
    const { items } = filteredShoppingItems(ms, state);
    if (!ms || !items.length) return;
    const url = URL.createObjectURL(new Blob([buildShoppingCsv(items, state.plan?.stock !== null)], { type: 'text/csv;charset=utf-8' }));
    const link = doc.createElement('a');
    link.href = url; link.download = `atm-star-einkaufsliste-${ms.id}-stars.csv`;
    doc.body.append(link); link.click(); link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toastImpl('CSV-Einkaufsliste heruntergeladen', { tone: 'ok' });
  });

  doc.addEventListener?.('click', async (e) => {
    const copyBtn = e.target?.closest?.('[data-copy-id]');
    if (copyBtn) {
      e.preventDefault(); e.stopPropagation();
      const id = copyBtn.dataset.copyId;
      if (await copyTextImpl(id, `Kopiert: ${id}`)) {
        const prev = copyBtn.textContent; copyBtn.textContent = 'Kopiert';
        setTimeout(() => { if (copyBtn.isConnected) copyBtn.textContent = prev; }, 1500);
      }
      return;
    }
    if (e.target?.closest?.('[data-drawer-close]')) return closeInspector();
    const jump = e.target?.closest?.('[data-drawer-jump], [data-jump-part]');
    if (jump) { e.preventDefault(); return jumpToPart(jump.dataset.drawerJump || jump.dataset.jumpPart); }
    const ing = e.target?.closest?.('[data-inspect-ing]');
    if (ing) { e.preventDefault(); e.stopPropagation(); return openInspector({ type: 'ingredient', key: ing.dataset.inspectIng, partKey: ing.dataset.inspectPart || null }); }
    const part = e.target?.closest?.('[data-inspect-part]');
    if (part) { e.preventDefault(); e.stopPropagation(); return openInspector({ type: 'part', key: part.dataset.inspectPart }); }
    const shop = e.target?.closest?.('[data-inspect-shopping]');
    if (shop) { e.preventDefault(); e.stopPropagation(); return openInspector({ type: 'shopping', key: shop.dataset.inspectShopping }); }
    const nether = e.target?.closest?.('[data-inspect-nether]');
    if (nether) { e.preventDefault(); openInspector({ type: 'nether', key: nether.dataset.inspectNether }); }
  });

  el.drawerClose?.addEventListener('click', closeInspector);
  el.itemDrawer?.addEventListener('click', (e) => { if (e.target === el.itemDrawer) closeInspector(); });
  el.itemDrawer?.addEventListener('close', () => { state.drawerTarget = null; });

  doc.addEventListener?.('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const tag = doc.activeElement?.tagName;
    const inField = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || doc.activeElement?.isContentEditable;
    if (e.key === 'Escape') {
      if (el.itemDrawer?.open) return;
      if (state.view === 'parts' && state.partsSearch) { state.partsSearch = ''; if (el.search) el.search.value = ''; renderPartsView(); announce('Suche geleert'); }
      else if (state.view === 'shopping' && state.shoppingSearch) { state.shoppingSearch = ''; if (el.shoppingSearch) el.shoppingSearch.value = ''; renderShoppingView(); announce('Suche geleert'); }
      return;
    }
    if (inField || el.itemDrawer?.open) return;
    if (e.key === '/') {
      e.preventDefault();
      if (state.view === 'roadmap') setView('parts');
      const input = state.view === 'shopping' ? el.shoppingSearch : el.search;
      input?.focus?.(); input?.select?.();
      return;
    }
    const msId = { 1: '1', 2: '9', 3: '18' }[e.key];
    if (msId && state.plan?.milestones?.[msId] && state.milestoneId !== msId) {
      state.milestoneId = msId; renderAll(); announce(`Ziel gewechselt auf ${state.plan.milestones[msId].label}`);
    }
  });

  async function fetchSnapshot(reason = 'manual') {
    try {
      const res = await fetcher.get('/api/atm-star', { force: reason === 'manual' });
      if (res.notModified && state.plan) { setHidden('stock-error', true); renderStatus(); return true; }
      const next = res.data;
      const { nextCounts, flashedKeys } = diffStockCounts(state.lastCounts, next);
      state.lastCounts = nextCounts; state.flashedKeys = flashedKeys;
      if (flashedKeys.size > 0) toastImpl(`ME-Update: ${flashedKeys.size} ${flashedKeys.size === 1 ? 'Item' : 'Items'} im Bestand gestiegen`, { tone: 'ok' });
      state.plan = next;
      setHidden('stock-error', true);
      renderAll();
      return true;
    } catch (failure) {
      setText('stock-error', `ME-Stand konnte nicht geladen werden: ${failure.message}`);
      setHidden('stock-error', false);
      throw failure;
    }
  }

  const liveSync = connectLiveSyncImpl({
    topics: ['atm-star', 'stock'], fetchSnapshot, onState: renderStatus,
    fallbackIntervalMs: 60_000, immediate: true, documentImpl: doc, windowImpl: win,
  });
  el.refresh?.addEventListener('click', () => liveSync?.refreshNow?.('manual'));

  return { state, el, fetchSnapshot, renderAll, setView, openInspector, closeInspector, liveSync };
}

if (typeof document !== 'undefined' && document.getElementById('syncPill')) mountAtmStar();
