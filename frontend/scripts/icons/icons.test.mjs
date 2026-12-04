import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as defs from '../../src/components/icons/defs.js';
import { outsideGrid } from './bounds.mjs';

// The Cahier drawing rule (design 5.7): one pen line on a 24 grid, stroke
// and colour inherited from the svg, no fills except a small dot, soft
// corners, and at most one stroke in the red pen.
test('every icon follows the drawing rule', () => {
  for (const [name, nodes] of Object.entries(defs)) {
    assert.ok(nodes.length >= 1 && nodes.length <= 6, `${name}: 1 to 6 nodes`);
    assert.ok(nodes.filter(([, a]) => a.pen).length <= 1, `${name}: at most one pen stroke`);
    for (const [tag, a] of nodes) {
      assert.ok(['path', 'circle', 'rect', 'line'].includes(tag), `${name}: tag ${tag}`);
      assert.equal(a.stroke, undefined, `${name}: no own stroke colour`);
      assert.equal(a.strokeWidth, undefined, `${name}: no own stroke width`);
      if (a.dot) assert.ok(tag === 'circle' && a.r <= 1.5, `${name}: a dot is a circle of r <= 1.5`);
      else assert.equal(a.fill, undefined, `${name}: no fill`);
      if (tag === 'rect') {
        const rx = a.rx ?? 0;
        const capsule = rx === Math.min(a.width, a.height) / 2;
        assert.ok(rx <= 1.5 || capsule, `${name}: corner radius at most 1.5, or a capsule`);
        assert.ok(a.ry === undefined || a.ry === a.rx, `${name}: ry only as rx`);
      }
    }
  }
});

test('every icon keeps 1 unit of padding', () => {
  for (const [name, nodes] of Object.entries(defs)) {
    assert.deepEqual(outsideGrid(nodes), [], `${name}: points outside 1..23`);
  }
});

test('the set is complete', () => {
  assert.equal(Object.keys(defs).length, 40);
});

test('numbers are written without trailing zeros', () => {
  for (const [name, nodes] of Object.entries(defs)) {
    for (const [, a] of nodes) {
      for (const value of Object.values(a)) {
        if (typeof value === 'string') {
          assert.doesNotMatch(value, /\.\d*0(?!\d)/, `${name}: ${value}`);
        }
      }
    }
  }
});
