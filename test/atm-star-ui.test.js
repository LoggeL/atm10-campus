import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { atmStarStockRequest, buildAtmStarPlan } from '../src/atm-star.js';
import * as format from '../public/assets/format.js';

const DIAMOND = 'allthecompressed:diamond_block_4x';

test('diamond telemetry renders conditional inventory only, escaping producer labels', async () => {
  const plan=stockPlan();
  plan.diamondTelemetry={status:'conditional-inventory-bound',additional4xBound:3,additionalOrdinaryBound:19683,
    source:'<script>bad</script>',at:'2026-12-07T10:00:00Z',missing:[],reasons:[]};
  const ui=await mount(plan);
  assert.match(ui.hero(), /Bedingte Bestandsgrenze: 3 zusätzliche 4x/);
  assert.match(ui.hero(), /Aktive ME-Patternroute: unbekannt/);
  assert.match(ui.hero(), /keine Craft-Zusage/);
  assert.match(ui.hero(), /Reserve: 500/);
  assert.doesNotMatch(ui.hero(), /<script>bad/);
});
const stockPlan = (overrides = {}) => buildAtmStarPlan({
  at: '2026-12-07T07:00:00.000Z', source: 'ME fixture',
  counts: {
    ...Object.fromEntries(atmStarStockRequest.rules.map(({ key }) => [key, 0])),
    'allthetweaks:atm_star': 1,
    [DIAMOND]: 8,
    'allthecompressed:nether_star_block_3x': 255,
    'minecraft:nether_star': 6915,
    ...overrides,
  },
});

// Exercise the entire shipped asset through polling and milestone-click handlers.
// Only the DOM, read-only API and polling clock are injected; rendering is real.
async function mount(plan) {
  const elements = new Map();
  const get = (id) => {
    if (!elements.has(id)) elements.set(id, {
      innerHTML: '', textContent: '', value: '', dataset: {}, hidden: false,
      style: { setProperty() {} }, classList: { toggle() {}, add() {}, remove() {} },
      listeners: {}, addEventListener(type, fn) { this.listeners[type] = fn; },
      querySelectorAll: () => [], querySelector: () => null, setAttribute() {},
    });
    return elements.get(id);
  };
  let polling;
  const context = vm.createContext({
    ...format, console,
    document: { getElementById: get, querySelector: get, addEventListener() {} },
    requestAnimationFrame: (fn) => fn(), setTimeout: () => 0, clearTimeout() {},
    api: async (url, options = {}) => {
      assert.equal(url, '/api/atm-star');
      assert.equal(options.method ?? 'GET', 'GET', 'dashboard must stay read-only');
      return plan;
    },
    connectPolling: (options) => { polling = options; return { refreshNow() {} }; },
  });
  const asset = readFileSync(new URL('../public/assets/atm-star.js', import.meta.url), 'utf8');
  vm.runInContext(asset.replace(/^import .*;\n/gm, ''), context, { filename: 'atm-star.js' });
  await polling.refresh();
  return {
    get,
    hero: () => get('heroKpis').innerHTML,
    choose(id) {
      get('milestoneSwitch').listeners.click({ target: {
        closest: () => ({ dataset: { milestone: id } }),
      } });
    },
  };
}

test('hero replaces completed Nether-star KPI with 8 / 17 diamond 4x demand', async () => {
  const plan = stockPlan();
  const before = JSON.stringify(plan);
  const ui = await mount(plan);
  assert.match(ui.hero(), /class="star-kpi-label">Diamantblöcke 4x</);
  assert.match(ui.hero(), /class="star-kpi-value">8 \/ 17</);
  assert.match(ui.hero(), /Im ME \/ Restbedarf/);
  assert.match(ui.hero(), /Fehlen: <strong>9<\/strong>/);
  assert.match(ui.hero(), /47,1 %/);
  assert.match(ui.hero(), /Zusätzlich craftbar: Menge unbekannt/);
  assert.doesNotMatch(ui.hero(), /Nethersterne gesamt/);
  assert.equal(JSON.stringify(plan), before, 'UI must not change recipe, stock or dependency data');
  assert.match(ui.get('netherTiers').innerHTML, /255/);
  assert.match(ui.get('parts').innerHTML, /Netherstern/);
});

test('milestone buttons use the selected projected threshold, including finished Seed allocation', async () => {
  const ui = await mount(stockPlan());
  ui.choose('9');
  assert.match(ui.hero(), /class="star-kpi-value">8 \/ 8</);
  assert.match(ui.hero(), /Fehlen: <strong>0<\/strong>/);
  assert.match(ui.hero(), /100 %/);
  ui.choose('1');
  assert.match(ui.hero(), /class="star-kpi-value">8 \/ 1</);
  assert.match(ui.hero(), /Fehlen: <strong>0<\/strong>/);
  ui.choose('18');
  assert.match(ui.hero(), /class="star-kpi-value">8 \/ 17</);

  const seeded = await mount(stockPlan({ 'allthetweaks:dimensional_seed': 5 }));
  assert.match(seeded.hero(), /class="star-kpi-value">8 \/ 12</);
  assert.match(seeded.hero(), /Fehlen: <strong>4<\/strong>/);
});

test('measured zero stock is not missing telemetry or measured zero craftability', async () => {
  const ui = await mount(stockPlan({ [DIAMOND]: 0 }));
  assert.match(ui.hero(), /class="star-kpi-value">0 \/ 17</);
  assert.match(ui.hero(), /Fehlen: <strong>17<\/strong>/);
  assert.match(ui.hero(), /Zusätzlich craftbar: Menge unbekannt/);
  assert.doesNotMatch(ui.hero(), /0 (?:sofort )?craftbar/);
});

test('absent stock or unavailable diamond row stays unknown, not zero', async () => {
  const ui = await mount(buildAtmStarPlan(null));
  assert.match(ui.hero(), /class="star-kpi-value">– \/ 18</);
  assert.match(ui.hero(), /Fehlen: unbekannt/);
  assert.doesNotMatch(ui.hero(), /Fehlen: <strong>/);
  assert.match(ui.hero(), /Zusätzlich craftbar: Menge unbekannt/);

  const plan = stockPlan();
  const seed = plan.milestones['18'].parts.find((part) => part.key === 'allthetweaks:dimensional_seed');
  seed.ingredients = seed.ingredients.filter((ingredient) => ingredient.key !== DIAMOND);
  const absent = await mount(plan);
  assert.match(absent.hero(), /class="star-kpi-value">– \/ –</);
  assert.match(absent.hero(), /Fehlen: unbekannt/);
});

test('an achieved goal needs no more diamond blocks even with measured zero stock', async () => {
  const ui = await mount(stockPlan({ 'allthetweaks:atm_star': 18, [DIAMOND]: 0 }));
  assert.match(ui.hero(), /class="star-kpi-value">0 \/ 0</);
  assert.match(ui.hero(), /Fehlen: <strong>0<\/strong>/);
  assert.match(ui.hero(), /100 %/);
  ui.choose('1');
  assert.match(ui.hero(), /class="star-kpi-value">0 \/ 1</);
  assert.match(ui.hero(), /Fehlen: <strong>1<\/strong>/);
});

test('ATM-Star page cache revision identifies the new diamond KPI without changing shared asset v', () => {
  const html = readFileSync(new URL('../public/atm-star.html', import.meta.url), 'utf8');
  assert.match(html, /atm-star\.js\?v=20261125-overhaul-1&amp;revision=diamond-telemetry-1/);
});
