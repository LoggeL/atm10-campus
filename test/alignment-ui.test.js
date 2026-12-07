import { test } from 'node:test';
import assert from 'node:assert/strict';
import { alignmentCard } from '../public/assets/app-cannons.js';

test('advanced binding fallback retains explicit coordinates and confirmation; automatic discovery is the primary explanation', () => {
  const html = alignmentCard(
    { alignment: { state: 'disabled', message: '<script>', binding: null } },
    { isAdmin: true },
  );
  assert.match(html, /data-bind="dimension"/);
  assert.match(html, /data-bind="x"/);
  assert.match(html, /data-bind="owner"/);
  assert.match(html, /Erweitert: Position und Ausrichtung/);
  assert.match(html, /normalerweise automatisch erkannt/);
  assert.match(html, /Beispiel.*94.*64.*21/);
  assert.doesNotMatch(html, /value="94"/);
  assert.match(html, /native Create-GUI/);
  assert.doesNotMatch(html, /<script>/);

  const memberHtml = alignmentCard({ alignment: { state: 'disabled' } }, { isAdmin: false });
  assert.doesNotMatch(memberHtml, /data-act="alignment-probe"/);
});
