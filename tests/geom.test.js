import test from 'node:test';
import assert from 'node:assert/strict';
import * as G from '../js/geom.js';
import { booleanOp, strokeOutline, offsetPath, splitShapes } from '../js/boolean.js';

const near = (a, b, tol = 1e-3) => assert.ok(Math.abs(a - b) <= tol * Math.max(1, Math.abs(b)), `${a} ≉ ${b}`);
const area = p => Math.abs(G.signedArea(p));
const sq = (x, y, w, h = w) => G.rectPath(x, y, w, h);
const circ = (x, y, r) => G.ellipsePath(x, y, r, r);

test('path parsing: relative, shorthand, compact arcs', () => {
  assert.equal(G.pathString(G.parsePath('m10 10h5v5h-5z')), 'M 10,10 L 15,10 L 15,15 L 10,15 Z');
  assert.equal(G.parsePath('M0 0C1 1 2 2 3 3S5 5 6 6')[0].nodes[1].ho.x, 4);
  near(area(G.parsePath('M0 5a5 5 0 1010 0a5 5 0 10-10 0z')), Math.PI * 25);
  assert.equal(G.parsePath('M.5.5-1-1')[0].nodes[1].x, -1);
  assert.equal(G.parsePath('M0 0 L 5 5 L oops')[0].nodes.length, 2);
  assert.deepEqual(G.parsePath(''), []);
  const d = G.pathString(circ(3, 4, 5));
  assert.equal(G.pathString(G.parsePath(d)), d);
});
test('quantities', () => {
  near(G.parseQuantity('1in', 'mm'), 25.4); assert.equal(G.parseQuantity('2*(3+4)'), 14); assert.equal(G.parseQuantity('-5'), -5);
  assert.ok(Number.isNaN(G.parseQuantity('abc'))); assert.ok(Number.isNaN(G.parseQuantity('1+')));
});
test('matrices', () => {
  const m = G.chain(G.rotation(30, { x: 5, y: 6 }), G.scaling(2, 3), G.skewing(10, 0)), p = G.apply(G.inv(m), G.apply(m, { x: 7, y: 8 }));
  near(p.x, 7); near(p.y, 8);
});
test('boolean: squares and circles', () => {
  const a = sq(0, 0, 10), b = sq(5, 5, 10);
  near(area(booleanOp(a, b, 'union')), 175); near(area(booleanOp(a, b, 'intersection')), 25);
  near(area(booleanOp(a, b, 'difference')), 75); near(area(booleanOp(a, b, 'exclusion')), 150);
  const lens = 2 * 25 * Math.acos(.5) - .5 * 5 * Math.sqrt(75);
  const c = booleanOp(circ(0, 0, 5), circ(5, 0, 5), 'intersection');
  near(area(c), lens, 2e-3); assert.ok(c[0].nodes.length <= 4);
});
test('boolean: shared edges, identical, nested, disjoint', () => {
  const u = booleanOp(sq(0, 0, 10), sq(10, 0, 10), 'union');
  assert.equal(u.length, 1); near(area(u), 200);
  near(area(booleanOp(circ(0, 0, 5), circ(0, 0, 5), 'union')), Math.PI * 25);
  assert.equal(booleanOp(circ(0, 0, 5), circ(0, 0, 5), 'difference').length, 0);
  const ring = booleanOp(circ(0, 0, 10), circ(0, 0, 5), 'difference');
  assert.equal(ring.length, 2); near(area(ring), Math.PI * 75);
  assert.equal(booleanOp(sq(0, 0, 1), sq(5, 5, 1), 'union').length, 2);
  assert.equal(booleanOp(sq(0, 0, 1), sq(5, 5, 1), 'intersection').length, 0);
  near(area(booleanOp(sq(0, 0, 10), sq(0, 2, 5, 3), 'difference')), 85);
});
test('boolean: areas always add up (random curved shapes)', () => {
  let seed = 7; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  for (let i = 0; i < 80; i++) {
    const shape = () => G.starPath({ sides: 3 + (rnd() * 5 | 0), cx: rnd() * 60, cy: rnd() * 60, r1: 20 + rnd() * 40, r2: 10 + rnd() * 20, arg1: rnd() * 6, arg2: rnd() * 6, flat: rnd() < .3, rounded: rnd() < .5 ? rnd() * .3 : 0 });
    // resolve self-intersections first so signed areas are meaningful
    const a = booleanOp(shape(), [], 'union'), b = booleanOp(shape(), [], 'union');
    const [U, N, D, E, X] = [[a, b, 'union'], [a, b, 'intersection'], [a, b, 'difference'], [b, a, 'difference'], [a, b, 'exclusion']].map(v => area(booleanOp(...v)));
    near(U + N, area(a) + area(b), 1e-3); near(D + N, area(a), 1e-3); near(D + E, X, 1e-3);
  }
});
test('stroke to path and offsets', () => {
  const l = G.polyPath([{ x: 0, y: 0 }, { x: 10, y: 0 }], false);
  near(area(strokeOutline(l, 2)), 20); near(area(strokeOutline(l, 2, { cap: 'square' })), 24); near(area(strokeOutline(l, 2, { cap: 'round' })), 20 + Math.PI);
  near(area(strokeOutline(sq(0, 0, 10), 2)), 144 - 64); near(area(strokeOutline(sq(0, 0, 10), 2, { join: 'round' })), 140 + Math.PI - 64);
  near(area(strokeOutline(circ(0, 0, 10), 2)), Math.PI * (121 - 81), 5e-3);
  near(area(offsetPath(sq(0, 0, 10), -2)), 36); near(area(offsetPath(sq(0, 0, 10), 1)), 140 + Math.PI);
  near(area(offsetPath(circ(0, 0, 10), 3)), Math.PI * 169, 5e-3); near(area(offsetPath(circ(0, 0, 10), -3)), Math.PI * 49, 5e-3);
  assert.equal(offsetPath(sq(0, 0, 10), -6).length, 0);
});
test('fitting, simplify, shape grouping', () => {
  const pts = Array.from({ length: 200 }, (_, i) => ({ x: i, y: 20 * Math.sin(i / 20) }));
  const f = G.fitCurve(pts, .5); assert.ok(f.length < 14);
  for (const p of pts) assert.ok(G.nearestOnPath([{ closed: false, nodes: f }], p).d < .7);
  const s = G.simplifyPath(sq(0, 0, 10), .1); assert.equal(s[0].nodes.length, 4); near(area(s), 100);
  near(area(G.simplifyPath(circ(0, 0, 10), .1)), Math.PI * 100, .02);
  assert.equal(splitShapes([...sq(0, 0, 10), ...sq(2, 2, 3), ...sq(20, 0, 5)]).length, 2);
  const c = circ(0, 0, 10); G.insertNode(c[0], 0, .3); near(area(c), Math.PI * 100);
});
