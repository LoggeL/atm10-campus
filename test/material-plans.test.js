import { test } from 'node:test';
import assert from 'node:assert/strict';
import { structureNbt } from './helpers.js';
import { emptyModel, serializeModel } from '../src/structure-edit.js';
import { materialPlan, blueprintMaterials } from '../src/materials.js';
import { createMaterialEngine } from '../src/api-materials.js';

function snapshot(names) {
  return { origin: [-32, 70, 2], size: [names.length, 1, 1], names, grid: Uint16Array.from(names, (_, i) => i) };
}

test('compiled plans exclude void padding and keep properties, explicit air, and last writes', () => {
  const model = emptyModel([6, 1, 1]);
  const blocks = [
    ['minecraft:oak_slab', { type: 'double' }],
    ['minecraft:oak_door', { half: 'upper' }],
    ['create:belt', { part: 'start' }],
    ['minecraft:cave_air', {}],
    ['minecraft:light', {}],
    ['minecraft:structure_void', {}],
  ];
  blocks.forEach(([name, props], x) => model.cells.set(`${x},0,0`, { name, props }));
  const plan = materialPlan(serializeModel(model));
  assert.equal(plan.cells.length, 20);
  const live = snapshot([
    'minecraft:oak_slab',
    'minecraft:air',
    'minecraft:air',
    'minecraft:stone',
    'minecraft:air',
    'minecraft:dirt',
  ]);
  const result = blueprintMaterials(plan, live.origin, live, null);
  assert.deepEqual(result.items.get('minecraft:oak_slab'), { planned: 2, built: 2, needed: 0 });
  assert.equal(result.items.has('minecraft:oak_door'), false);
  assert.equal(result.items.get('create:belt_connector').needed, 1);
  assert.equal(result.items.get('create:shaft').needed, 1);
  assert.equal(result.counts.cells, 4);
  assert.equal(result.counts.clearOpen, 1);
  assert.equal(result.removed.get('minecraft:stone').needed, 1);
  assert.equal(result.removed.size, 1);
  const duplicate = materialPlan(
    structureNbt(
      [8192, 8192, 8192],
      [
        { pos: [3, 42, 128], name: 'minecraft:stone' },
        { pos: [8191, 8191, 8191], name: 'minecraft:stone' },
        { pos: [3, 42, 128], name: 'minecraft:structure_void' },
        { pos: [8191, 8191, 8191], name: 'minecraft:glass' },
      ]
    )
  );
  assert.deepEqual([...duplicate.cells], [8191, 8191, 8191, 2]);
});

test('each new snapshot uses fresh grid data and reuses only immutable plans in selection order', () => {
  let reads = 0;
  const live = snapshot(['minecraft:air', 'minecraft:stone']);
  const built = snapshot(['minecraft:stone', 'minecraft:stone']);
  const engine = createMaterialEngine({
    readVersionBytes(id, v) {
      reads++;
      return structureNbt(
        [2, 1, 1],
        [
          { pos: [0, 0, 0], name: id === 'A' && v === 1 ? 'minecraft:stone' : 'minecraft:glass' },
          { pos: [1, 0, 0], name: id === 'A' ? 'minecraft:structure_void' : 'minecraft:stone' },
        ]
      );
    },
    grid(id) {
      return id === 1 ? live : built;
    },
  });
  const a = { id: 'A', current: { id: 1, version: 1, origin: live.origin } };
  const b = { id: 'B', current: { id: 2, version: 1, origin: live.origin } };
  const first = engine.aggregate([a, b], { id: 1 });
  assert.equal(first.items.has('minecraft:glass'), false);
  assert.equal(first.items.get('minecraft:stone').needed, 1);
  assert.equal(first.counts.done, 1);
  assert.equal(engine.aggregate([a, b], { id: 2 }).counts.done, 2);
  assert.equal(engine.aggregate([b, a], { id: 2 }).items.get('minecraft:glass').needed, 1);
  assert.equal(reads, 2);
  const revised = { id: 'A', current: { id: 3, version: 2, origin: live.origin } };
  const later = engine.aggregate([revised, b], { id: 2 });
  assert.deepEqual(later.items.get('minecraft:glass').by, { A: 1 });
  assert.equal(reads, 3);
});
