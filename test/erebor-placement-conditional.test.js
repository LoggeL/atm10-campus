import test from 'node:test';
import assert from 'node:assert/strict';
import { validatePlacementDraft } from '../public/assets/erebor-placement-model.js';
import {
  buildScopeSection,
  buildStationCard,
  formatPlanStatus,
  isSlotCheckboxDisabled,
} from '../public/assets/erebor-placement.js';

function createMockDocument() {
  class MockNode {
    constructor(tag, text = '') {
      this.tagName = tag;
      this.textContent = text;
      this.className = '';
      this.dataset = {};
      this.attributes = {};
      this.children = [];
      this.disabled = false;
      this.checked = false;
      this.type = '';
    }
    setAttribute(name, value) {
      this.attributes[name] = String(value);
    }
    addEventListener() {}
    append(...nodes) {
      this.children.push(...nodes);
    }
    allDescendants() {
      const out = [];
      for (const child of this.children) {
        out.push(child);
        if (typeof child.allDescendants === 'function') out.push(...child.allDescendants());
      }
      return out;
    }
    collectText() {
      return [this.textContent, ...this.children.map((c) => (typeof c.collectText === 'function' ? c.collectText() : c.textContent))]
        .filter(Boolean)
        .join(' ');
    }
  }
  return {
    createElement: (tag) => new MockNode(tag),
    createTextNode: (text) => new MockNode('#text', String(text)),
  };
}

test('conditional artifacts fail closed on missing station blockers', () => {
  const plan = {
    schemaVersion: 1,
    planId: 'test',
    revision: 'r1',
    generatedAt: '2026-11-23T12:00:00Z',
    source: 'fixture',
    planning: { status: 'conditional-not-build-ready', notes: ['Reuse first'] },
    stations: [{ id: 'P1' }],
  };
  assert.throws(() => validatePlacementDraft(plan), /Freigabesperren/);
});

test('conditional checklist disables all checkboxes and renders scope warnings strictly as text', () => {
  const pos = { x: 10, y: 64, z: -5 };
  const xssNote = '<img src=x onerror=alert(1)> Reuse existing stations first';
  const plan = validatePlacementDraft({
    schemaVersion: 1,
    planId: 'cond-plan',
    revision: 'r1',
    generatedAt: '2026-11-23T12:00:00Z',
    source: 'fixture',
    planning: { status: 'conditional-not-build-ready', notes: [xssNote] },
    stations: [
      {
        id: 'P1',
        label: 'Teststandort',
        dimension: 'minecraft:overworld',
        readiness: 'conditional-not-build-ready',
        blockers: ['Offene Standortfreigabe'],
        equipment: { receiver: pos, cable: [pos], bridge: pos, computer: pos, chest: pos },
        cannons: { A: pos, B: pos, C: null },
        observed: null,
      },
    ],
  });

  const doc = createMockDocument();
  const status = formatPlanStatus(plan);
  assert.match(status, /GESPERRTER PLANUNGSENTWURF · NICHT BAUFREIGEGEBEN/);

  const scope = buildScopeSection(plan, doc);
  const scopeParagraphs = scope.children.filter((n) => n.tagName === 'p');
  assert.equal(scopeParagraphs.length, 1);
  assert.equal(scopeParagraphs[0].textContent, xssNote);
  assert.equal(scopeParagraphs[0].children.length, 0);

  const card = buildStationCard(plan.stations[0], { doc });
  assert.match(card.collectText(), /GESPERRTER PLANUNGSENTWURF · NICHT BAUFREIGEGEBEN/);
  assert.match(card.collectText(), /Offene Standortfreigabe/);

  const checkboxes = card.allDescendants().filter((n) => n.tagName === 'input' && n.type === 'checkbox');
  assert.equal(checkboxes.length, 9);
  assert.ok(checkboxes.every((box) => box.disabled === true));

  assert.equal(isSlotCheckboxDisabled(plan.stations[0], 'A'), true);
  assert.equal(isSlotCheckboxDisabled({ ...plan.stations[0], readiness: undefined }, 'A'), false);
  assert.equal(isSlotCheckboxDisabled({ ...plan.stations[0], readiness: undefined }, 'C'), true);
});
