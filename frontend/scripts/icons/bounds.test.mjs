import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pathPoints, nodePoints, outsideGrid } from './bounds.mjs';

const box = (points) => {
  const xs = points.map(([x]) => x);
  const ys = points.map(([, y]) => y);
  const r = (v) => Math.round(v * 1000) / 1000;
  return [r(Math.min(...xs)), r(Math.min(...ys)), r(Math.max(...xs)), r(Math.max(...ys))];
};

test('absolute lines, H, V and Z', () => {
  assert.deepEqual(box(pathPoints('M2 3h4v5H2z')), [2, 3, 6, 8]);
});

test('relative commands, implicit lines after M, and cubic control points', () => {
  // m2 2 then implicit l3 4 -> (5,6); c from (5,6): controls (6,6) (7,7), end (8,9).
  assert.deepEqual(box(pathPoints('m2 2 3 4c1 0 2 1 3 3')), [2, 2, 8, 9]);
});

test('smooth commands reflect the previous control point', () => {
  // T after Q(2,4): reflected control (6,-4).
  assert.deepEqual(box(pathPoints('M0 0Q2 4 4 0T8 0')), [0, -4, 8, 4]);
  // S after C(.., 3 -2, 4 0): reflected first control (5,2).
  assert.deepEqual(box(pathPoints('M0 0C1 0 3-2 4 0S7 0 8 0')), [0, -2, 8, 2]);
});

test('an arc counts its true extent, not only its end points', () => {
  // Upper half of a circle of radius 8 around (12,12).
  assert.deepEqual(box(pathPoints('M4 12a8 8 0 0 1 16 0')), [4, 4, 20, 12]);
  // Three quarters, counter-clockwise from the top to the right.
  assert.deepEqual(box(pathPoints('M12 4a8 8 0 1 0 8 8')), [4, 4, 20, 20]);
});

test('circles, rects and lines give their extent', () => {
  assert.deepEqual(box(nodePoints('circle', { cx: 12, cy: 12, r: 8.5 })), [3.5, 3.5, 20.5, 20.5]);
  assert.deepEqual(box(nodePoints('rect', { x: 3, y: 4, width: 6, height: 2 })), [3, 4, 9, 6]);
  assert.deepEqual(box(nodePoints('line', { x1: 2, y1: 5, x2: 7, y2: 1 })), [2, 1, 7, 5]);
});

test('a drawing that reaches into the padding is caught', () => {
  assert.deepEqual(outsideGrid([['path', { d: 'M4 12a8 8 0 0 1 16 0' }]]), []);
  // Both end points are well inside, but the arc bulges to y 0.5.
  assert.deepEqual(box(outsideGrid([['path', { d: 'M2 14a10 13.5 0 0 1 20 0' }]])), [12, 0.5, 12, 0.5]);
  // A control point in the padding counts too (a safe over-approximation).
  assert.equal(outsideGrid([['path', { d: 'M4 4Q12 .5 20 4' }]]).length > 0, true);
});
