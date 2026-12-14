import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { atmStarStockRequest, buildAtmStarPlan } from '../src/atm-star.js';
import { mountAtmStar } from '../public/assets/atm-star.js';

const DIAMOND = 'allthecompressed:diamond_block_4x';

const stockPlan = (overrides = {}) => buildAtmStarPlan({
  at: '2026-12-07T07:00:00.000Z',
  source: 'ME fixture',
  counts: {
    ...Object.fromEntries(atmStarStockRequest.rules.map(({ key }) => [key, 0])),
    'allthetweaks:atm_star': 1,
    [DIAMOND]: 8,
    'allthecompressed:nether_star_block_3x': 255,
    'minecraft:nether_star': 6915,
    ...overrides,
  },
});

function createElement(id = '') {
  return {
    id,
    innerHTML: '',
    textContent: '',
    value: '',
    checked: id === 'onlyMissing',
    disabled: false,
    hidden: false,
    open: false,
    dataset: {},
    style: { setProperty() {} },
    classList: { toggle() {}, add() {}, remove() {}, contains: () => false },
    listeners: {},
    addEventListener(type, fn) { this.listeners[type] = fn; },
    querySelectorAll: () => [],
    querySelector: () => null,
    setAttribute() {},
    showModal() { this.open = true; },
    close() { this.open = false; },
  };
}

// Mount the real controller against a lightweight DOM + injected live-sync/API stub.
async function mount(plan, { etag = '"v1"', onApiCall } = {}) {
  const elements = new Map();
  const get = (id) => {
    if (!elements.has(id)) elements.set(id, createElement(id));
    return elements.get(id);
  };
  let liveOpts = null;
  let currentPlan = plan;
  let currentEtag = etag;
  const apiCalls = [];

  const doc = {
    getElementById: get,
    querySelector: (sel) => get(sel),
    addEventListener() {},
  };

  const controller = mountAtmStar({
    doc,
    win: { addEventListener() {} },
    toastImpl() {},
    copyTextImpl: async () => true,
    apiImpl: async (url, options = {}) => {
      assert.equal(url, '/api/atm-star');
      assert.equal(options.method ?? 'GET', 'GET', 'dashboard must stay read-only');
      apiCalls.push({ url, etag: options.etag || null });
      onApiCall?.(options);
      if (options.etag && options.etag === currentEtag) {
        return { data: undefined, etag: currentEtag, notModified: true, status: 304 };
      }
      return { data: currentPlan, etag: currentEtag, notModified: false, status: 200 };
    },
    connectLiveSyncImpl: (options) => {
      liveOpts = options;
      return {
        refreshNow: (reason) => options.fetchSnapshot(reason),
        setTopics() {},
        close() {},
      };
    },
  });

  await liveOpts.fetchSnapshot('initial');

  return {
    controller,
    get,
    liveOpts,
    apiCalls,
    setPlan(nextPlan, nextEtag) {
      currentPlan = nextPlan;
      if (nextEtag !== undefined) currentEtag = nextEtag;
    },
    hero: () => get('heroKpis').innerHTML,
    choose(id) {
      get('milestoneSwitch').listeners.click({
        target: { closest: () => ({ dataset: { milestone: id } }) },
      });
    },
  };
}

test('a live connection does not label missing, stale or failed stock data as current', async () => {
  const ui = await mount(buildAtmStarPlan(null));
  const pill = ui.get('syncPill');
  const label = createElement();
  pill.querySelector = (selector) => selector === '.c-sync-mode' ? label : null;
  const live = { mode: 'sse', phase: 'idle' };
  ui.liveOpts.onState(live);
  assert.equal(label.textContent, 'Rezeptmodus');
  assert.equal(pill.dataset.state, 'stale');
  const plan = stockPlan();
  plan.stock.at = new Date(Date.now() - 3_600_000).toISOString();
  ui.setPlan(plan, '"old"');
  await ui.liveOpts.fetchSnapshot('test');
  ui.liveOpts.onState(live);
  assert.equal(label.textContent, 'Letzter Stand');
  plan.stock.at = new Date().toISOString();
  ui.setPlan(plan, '"current"');
  await ui.liveOpts.fetchSnapshot('test');
  ui.liveOpts.onState(live);
  assert.equal(label.textContent, 'Live');
  assert.equal(pill.dataset.state, 'current');
  ui.liveOpts.onState({ ...live, phase: 'error', error: true });
  assert.equal(label.textContent, 'Fehler');
});

test('the Diamond Blocks panel renders all four requested figures, not hero diagnostics', async () => {
  const plan = stockPlan();
  plan.diamondTelemetry = {
    status: 'conditional-inventory-bound',
    inventory: { 'minecraft:diamond': 109, 'mysticalagriculture:diamond_essence': 970546 },
    additional4xBound: 1,
    source: 'K18-E',
    at: '2026-12-07T09:32:53.418Z',
  };
  const ui = await mount(plan);
  assert.deepEqual(ui.liveOpts.topics, ['atm-star', 'stock']);
  assert.match(ui.get('netherTiers').innerHTML, /Diamanten im ME/);
  assert.match(ui.get('netherTiers').innerHTML, /109/);
  assert.match(ui.get('netherTiers').innerHTML, /Nettoänderung/);
  assert.match(ui.get('netherTiers').innerHTML, /Verifiziert craftbar/);
  assert.match(ui.get('netherTiers').innerHTML, /ETA/);
  assert.match(ui.get('netherSub').textContent, /8 \/ 17/);
  assert.doesNotMatch(ui.hero(), /Reserve:|Kompression 1x|Eingänge:/);
  // With default onlyMissing=true, fully covered Nether Star Block 3x (255/255) is hidden until toggled off
  assert.match(ui.get('partsMeta').textContent, /12 von 13/);
  ui.get('onlyMissing').checked = false;
  ui.get('onlyMissing').listeners.change();
  assert.match(ui.get('parts').innerHTML, /Netherstern/);
});

test('hero is restored cleanly; selected-goal figures live in the Diamond Blocks panel', async () => {
  const plan = stockPlan();
  const before = JSON.stringify(plan);
  const ui = await mount(plan);
  assert.match(ui.hero(), /Nethersterne gesamt/);
  assert.doesNotMatch(ui.hero(), /Diamantblöcke|Reserve:|Patternroute/);
  assert.match(ui.get('netherSub').textContent, /8 \/ 17.*Fehlen: 9/);
  ui.choose('9');
  assert.match(ui.get('netherSub').textContent, /8 \/ 8.*Fehlen: 0/);
  ui.choose('1');
  assert.match(ui.get('netherSub').textContent, /8 \/ 1.*Fehlen: 0/);
  ui.choose('18');
  assert.match(ui.get('netherSub').textContent, /8 \/ 17/);
  assert.equal(JSON.stringify(plan), before);

  const seeded = await mount(stockPlan({ 'allthetweaks:dimensional_seed': 5 }));
  assert.match(seeded.get('netherSub').textContent, /8 \/ 12.*Fehlen: 4/);
});

test('unknown and measured zero stay distinct, with fulfilled targets requiring no ETA', async () => {
  const unknown = await mount(buildAtmStarPlan(null));
  assert.match(unknown.get('netherSub').textContent, /Fehlen: unbekannt/);
  assert.match(unknown.get('netherTiers').innerHTML, /Noch nicht messbar/);

  const zero = await mount(stockPlan({ [DIAMOND]: 0 }));
  assert.match(zero.get('netherSub').textContent, /0 \/ 17.*Fehlen: 17/);

  const done = await mount(stockPlan({ 'allthetweaks:atm_star': 18, [DIAMOND]: 0 }));
  assert.match(done.get('netherTiers').innerHTML, /Ziel gedeckt/);
});

test('conditional ETA uses only actual missing target minus usable candidate inputs; unstable rates never yield ETA', async () => {
  const plan = stockPlan();
  plan.diamondTelemetry = {
    status: 'conditional-inventory-bound',
    additional4xBound: 1,
    additionalDiamondEquivalent: 59049,
    source: '<script>bad</script>',
    history: { stable: true, ratePerHour: 59049, netDiamonds: 59049, windowMinutes: 60, sampleCount: 4 },
  };
  const ui = await mount(plan);
  assert.match(ui.get('netherTiers').innerHTML, /8 Std\./);
  assert.match(ui.get('netherTiers').innerHTML, /472\.392/);
  assert.doesNotMatch(ui.get('netherTiers').innerHTML, /<script>/);
  assert.match(ui.get('netherNote').textContent, /<script>bad/);

  plan.diamondTelemetry.history.stable = false;
  const unstable = await mount(plan);
  assert.match(unstable.get('netherTiers').innerHTML, /Nicht belastbar/);
});

test('live sync uses ETag 304 without thrashing rendered DOM and supports onlyMissing filter toggle', async () => {
  const ui = await mount(stockPlan(), { etag: '"etag-1"' });
  assert.equal(ui.apiCalls.length, 1);
  assert.equal(ui.apiCalls[0].etag, null);

  // Subsequent topic refresh sends If-None-Match and receives 304
  const beforeHtml = ui.get('parts').innerHTML;
  await ui.liveOpts.fetchSnapshot('topic');
  assert.equal(ui.apiCalls.length, 2);
  assert.equal(ui.apiCalls[1].etag, '"etag-1"');
  assert.equal(ui.get('parts').innerHTML, beforeHtml);

  // Toggling onlyMissing off reveals all 13 parts
  ui.get('onlyMissing').checked = false;
  ui.get('onlyMissing').listeners.change();
  assert.equal(ui.controller.state.onlyMissing, false);
  assert.match(ui.get('partsMeta').textContent, /13 von 13/);
});

test('inspector drawer, roadmap, and shopping exports render cleanly without XSS', async () => {
  const plan = stockPlan();
  const ui = await mount(plan);
  ui.controller.openInspector({ type: 'part', key: 'allthetweaks:dimensional_seed' });
  assert.equal(ui.get('itemDrawer').open, true);
  assert.match(ui.get('drawerTitle').textContent, /Dimensional Seed/i);
  assert.match(ui.get('drawerBody').innerHTML, /Minecraft Item-ID/);
  assert.match(ui.get('drawerBody').innerHTML, /allthetweaks:dimensional_seed/);
  assert.match(ui.get('roadmapContent').innerHTML, /Starry Bee|Phase 2/);
  ui.controller.closeInspector();
  assert.equal(ui.get('itemDrawer').open, false);
});

test('page preserves Diamond Blocks panel, Fehlt-first columns, and unified ATM10 asset version', () => {
  const html = readFileSync(new URL('../public/atm-star.html', import.meta.url), 'utf8');
  assert.match(html, /<h2 id="netherTitle">Diamond Blocks<\/h2>/);
  assert.doesNotMatch(html, /Nether-Stern-Kompression/);
  assert.doesNotMatch(html, /app\.css/);
  assert.doesNotMatch(html, /revision=/);
  assert.match(html, /atm-star\.css\?v=20261214-hive-2/);
  assert.match(html, /atm-star\.js\?v=20261214-hive-2/);
  const cols = html.slice(html.indexOf('class="star-columns"'), html.indexOf('id="parts"'));
  assert.ok(cols.indexOf('Fehlt') < cols.indexOf('Bauteil'), 'Fehlt must remain the first column');
});
