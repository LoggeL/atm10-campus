import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { atmStarStockRequest, buildAtmStarPlan } from '../src/atm-star.js';
import * as format from '../public/assets/format.js';

const DIAMOND = 'allthecompressed:diamond_block_4x';

test('the actual compression panel becomes Diamond Blocks with all four requested figures, not hero diagnostics',async()=>{
 const plan=stockPlan();
 plan.diamondTelemetry={status:'conditional-inventory-bound',inventory:{'minecraft:diamond':109,'mysticalagriculture:diamond_essence':970546},additional4xBound:1,source:'K18-E',at:'2026-12-07T09:32:53.418Z'};
 const ui=await mount(plan);
 assert.match(ui.get('netherTiers').innerHTML,/Diamanten im ME/);
 assert.match(ui.get('netherTiers').innerHTML,/109/);
 assert.match(ui.get('netherTiers').innerHTML,/Nettoänderung/);
 assert.match(ui.get('netherTiers').innerHTML,/Verifiziert craftbar/);
 assert.match(ui.get('netherTiers').innerHTML,/ETA/);
 assert.match(ui.get('netherSub').textContent,/8 \/ 17/);
 assert.doesNotMatch(ui.hero(),/Reserve:|Kompression 1x|Eingänge:/);
 assert.match(ui.get('parts').innerHTML,/Netherstern/);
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

test('hero is restored cleanly; selected-goal figures live in the Diamond Blocks panel', async()=>{
 const plan=stockPlan(), before=JSON.stringify(plan), ui=await mount(plan);
 assert.match(ui.hero(),/Nethersterne gesamt/);
 assert.doesNotMatch(ui.hero(),/Diamantblöcke|Reserve:|Patternroute/);
 assert.match(ui.get('netherSub').textContent,/8 \/ 17.*Fehlen: 9/);
 ui.choose('9'); assert.match(ui.get('netherSub').textContent,/8 \/ 8.*Fehlen: 0/);
 ui.choose('1'); assert.match(ui.get('netherSub').textContent,/8 \/ 1.*Fehlen: 0/);
 ui.choose('18'); assert.match(ui.get('netherSub').textContent,/8 \/ 17/);
 assert.equal(JSON.stringify(plan),before);
 const seeded=await mount(stockPlan({'allthetweaks:dimensional_seed':5}));
 assert.match(seeded.get('netherSub').textContent,/8 \/ 12.*Fehlen: 4/);
});
test('unknown and measured zero stay distinct, with fulfilled targets requiring no ETA',async()=>{
 const unknown=await mount(buildAtmStarPlan(null));
 assert.match(unknown.get('netherSub').textContent,/Fehlen: unbekannt/);
 assert.match(unknown.get('netherTiers').innerHTML,/Noch nicht messbar/);
 const zero=await mount(stockPlan({[DIAMOND]:0}));
 assert.match(zero.get('netherSub').textContent,/0 \/ 17.*Fehlen: 17/);
 const done=await mount(stockPlan({'allthetweaks:atm_star':18,[DIAMOND]:0}));
 assert.match(done.get('netherTiers').innerHTML,/Ziel gedeckt/);
});
test('conditional ETA uses only the actual missing target minus usable candidate inputs; unstable rates never yield ETA',async()=>{
 const plan=stockPlan();
 plan.diamondTelemetry={status:'conditional-inventory-bound',additional4xBound:1,additionalDiamondEquivalent:59049,
 source:'<script>bad</script>',history:{stable:true,ratePerHour:59049,netDiamonds:59049,windowMinutes:60,sampleCount:4}};
 const ui=await mount(plan);
 assert.match(ui.get('netherTiers').innerHTML,/8 Std\./);
 assert.match(ui.get('netherTiers').innerHTML,/472.392/);
 assert.doesNotMatch(ui.get('netherTiers').innerHTML,/<script>/);
 assert.match(ui.get('netherNote').textContent,/<script>bad/); // textContent, not HTML
 plan.diamondTelemetry.history.stable=false;
 const unstable=await mount(plan);
 assert.match(unstable.get('netherTiers').innerHTML,/Nicht belastbar/);
});
test('page replaces the exact old panel and preserves shared cache v',()=>{
 const html=readFileSync(new URL('../public/atm-star.html',import.meta.url),'utf8');
 assert.match(html,/<h2 id="netherTitle">Diamond Blocks<\/h2>/);
 assert.doesNotMatch(html,/Nether-Stern-Kompression/);
 assert.match(html,/atm-star\.js\?v=20261125-overhaul-1&amp;revision=diamond-panel-2/);
});
