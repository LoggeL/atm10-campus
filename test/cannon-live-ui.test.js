import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCannonController } from '../public/assets/app-cannons.js';

// Exercise the cannon controller's actual read/paint coordination with a protected card, without booting the whole app.
function appFixture() {
  let protectedCard = true;
  let replacements = 0;
  const updates = [];
  const requests = [];
  const reads = [];
  const modal = [];
  const old = {
    dataset: { cannon: 'test' },
    querySelector: () => (protectedCard ? {} : null),
    contains: () => false,
    querySelectorAll: () => [],
    replaceWith: () => { replacements++; },
  };
  const listEl = {
    querySelectorAll: () => [old],
    querySelector: () => ({ querySelectorAll: () => [old], querySelector: () => old, append() {} }),
  };
  const doc = {
    activeElement: {},
    createElement: () => ({ content: { firstElementChild: { querySelectorAll: () => [] } } }),
  };
  const controller = createCannonController({
    api: url => new Promise(resolve => reads.push({ url, resolve })),
    listEl,
    isAdmin: () => true,
    documentImpl: doc,
    cannonPicker: { update: c => modal.push(c) },
    updateCannonPicker: (card, c) => updates.push(['picker', c]),
    updateCannonLive: (card, c) => updates.push(['progress', c]),
    renderCannon: () => '<article></article>',
    renderFleetIssues: () => '',
    alignmentHtmlFor: () => '',
    ago: () => '',
    refreshQueue: { request: key => requests.push(key) },
  });
  const baseline = { name: 'test', assignment: 4, options: { gunpowder: 12 } };
  controller.baseline.set('test', baseline);
  return {
    app: {
      read: (name, opts) => controller.refreshOne(name, opts),
      flush: () => controller.flushPending(),
      baseline: controller.baseline,
      latest: controller.latest,
      pending: controller.pending,
    },
    baseline,
    updates,
    modal,
    requests,
    reads,
    unprotect: () => { protectedCard = false; },
    replacements: () => replacements,
  };
}

test('refresh fetches and paints progress on a dirty card, preserving baseline and deferring full render locally', async () => {
  const f = appFixture();
  const fresh = { name: 'test', assignment: 5, nativeProgress: { state: 'completed', percent: 100 }, blueprintChoices: { items: [] } };
  const reading = f.app.read('test');
  assert.equal(f.reads.length, 1);
  assert.equal(f.reads[0].url, '/api/cannons/test');
  f.reads[0].resolve(fresh);
  assert.equal(await reading, true, 'protected card consumes the event without retrying GET');
  assert.equal(f.updates.length, 2);
  assert.equal(f.updates[0][1], fresh);
  assert.deepEqual(f.modal, [fresh], 'an open picker follows live updates even on a protected card');
  assert.equal(f.app.baseline.get('test'), f.baseline);
  assert.equal(f.app.baseline.get('test').assignment, 4);
  assert.equal(f.app.latest.get('test'), fresh);
  assert.equal(f.app.pending.size, 1);
  assert.equal(f.replacements(), 0);
  assert.deepEqual(f.requests, []);
  f.unprotect();
  f.app.flush();
  assert.equal(f.replacements(), 1);
  assert.equal(f.app.baseline.get('test'), fresh);
  assert.equal(f.app.pending.size, 0);
  assert.equal(f.reads.length, 1, 'ending a draft uses the saved read rather than refetching');
});

test('an older overlapping read cannot resurrect a completed choice in an open picker', async () => {
  const f = appFixture();
  const older = f.app.read('test');
  const newer = f.app.read('test');
  const completed = { name: 'test', assignment: 4, done: true, blueprintChoices: { items: [] } };
  f.reads[1].resolve(completed);
  await newer;
  f.reads[0].resolve({ name: 'test', assignment: 4, done: false, blueprintChoices: { items: [{ id: 'finished' }] } });
  await older;
  assert.equal(f.app.latest.get('test'), completed);
  assert.equal(f.app.pending.get('test').c, completed);
  assert.equal(f.updates.length, 2);
  assert.deepEqual(f.requests, []);
  assert.deepEqual(f.modal, [completed], 'an older read never reaches the open picker');
});

test('explicit live diagnostics check passes ?fresh=1 to bypass cached cannon inspection', async () => {
  const f = appFixture();
  f.unprotect();
  const reading = f.app.read('test', { fresh: true });
  assert.equal(f.reads.length, 1);
  assert.equal(f.reads[0].url, '/api/cannons/test?fresh=1');
  f.reads[0].resolve({ name: 'test', assignment: 6 });
  assert.equal(await reading, true);
});
