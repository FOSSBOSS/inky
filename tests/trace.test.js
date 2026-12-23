import test from 'node:test';
import assert from 'node:assert/strict';
import * as G from '../js/geom.js';
import { flood, outlines, changedOnly } from '../js/trace.js';

const near = (a, b, tol) => assert.ok(Math.abs(a - b) <= tol, `${a} ≉ ${b} (±${tol})`);
/** Anti-aliased picture: `wall(x, y)` says what is black, the rest is white. */
function picture(w, h, wall) {
  const px = new Uint8ClampedArray(w * h * 4), N = 8;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let c = 0; for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) if (wall(x + (i + .5) / N, y + (j + .5) / N)) c++;
    px.fill(255 * (1 - c / N / N), 4 * (y * w + x), 4 * (y * w + x) + 3); px[4 * (y * w + x) + 3] = 255;
  }
  return px;
}
const fill = (w, h, wall, x, y, o) => { const px = picture(w, h, wall), f = flood(px, w, h, x, y, o); return { open: f.open, subs: f.open ? [] : outlines(f, px, w, h, o) }; };
const outside = (cx, cy, r) => (x, y) => Math.hypot(x - cx, y - cy) > r;
const corner = (s, x, y) => Math.min(...s.nodes.map(n => G.dist(n, { x, y })));

test('a box keeps four exact, sharp corners, also between pixels', () => {
  for (const [x0, y0, x1, y1] of [[20, 30, 90, 80], [20.3, 30.6, 90.45, 80.2]]) {
    const { subs } = fill(120, 120, (x, y) => x < x0 || x > x1 || y < y0 || y > y1, 50, 50);
    assert.equal(subs.length, 1); assert.equal(subs[0].nodes.length, 4); assert.ok(subs[0].nodes.every(n => !n.hi && !n.ho));
    for (const [x, y] of [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]) assert.ok(corner(subs[0], x, y) < .1, `${corner(subs[0], x, y)}`);
  }
});
test('tilted boxes and sharp triangles', () => {
  for (const deg of [7, 23, 45, 61]) {
    const m = G.inv(G.rotation(deg, { x: 80, y: 80 })), { subs } = fill(160, 160, (x, y) => { const p = G.apply(m, { x, y }); return Math.abs(p.x - 80) > 45 || Math.abs(p.y - 80) > 30; }, 80, 80);
    assert.equal(subs[0].nodes.length, 4, `${deg}°`); near(Math.abs(G.signedArea(subs)), 5400, 25);
    for (const c of G.corners({ x: 35, y: 50, w: 90, h: 60 })) { const q = G.apply(G.rotation(deg, { x: 80, y: 80 }), c); assert.ok(corner(subs[0], q.x, q.y) < .5); }
  }
  const tri = [[20, 130], [140, 130], [60, 20]], side = (a, b, x, y) => (b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]), { subs } = fill(160, 160, (x, y) => !(side(tri[0], tri[1], x, y) < 0 && side(tri[1], tri[2], x, y) < 0 && side(tri[2], tri[0], x, y) < 0), 70, 90);
  assert.equal(subs[0].nodes.length, 3); for (const [x, y] of tri) assert.ok(corner(subs[0], x, y) < .8);
});
test('circles stay round with few nodes', () => {
  for (const r of [12, 40, 150]) {
    const { subs } = fill(320, 320, outside(160.2, 159.7, r), 160, 160); assert.ok(subs[0].nodes.length <= 10, `${subs[0].nodes.length} nodes`);
    for (const q of G.flatten(subs)[0]) near(G.dist(q, { x: 160.2, y: 159.7 }), r, .3);
  }
});
test('half circle: two corners, one straight and one curved side', () => {
  const { subs } = fill(200, 200, (x, y) => y > 120 || Math.hypot(x - 100, y - 120) > 70, 100, 90), s = subs[0];
  assert.ok(corner(s, 30, 120) < 1 && corner(s, 170, 120) < 1); near(Math.abs(G.signedArea(subs)), Math.PI * 4900 / 2, 40); assert.ok(s.nodes.length <= 8, `${s.nodes.length} nodes`);
});
test('holes, grow, and thin lines inside the area', () => {
  const ring = (x, y) => Math.hypot(x - 100, y - 100) > 80 || Math.hypot(x - 100, y - 100) < 30, { subs } = fill(200, 200, ring, 100, 45);
  assert.equal(subs.length, 2); near(Math.abs(G.signedArea(subs)), Math.PI * (6400 - 900), 60);
  near(Math.abs(G.signedArea(fill(200, 200, ring, 100, 45, { grow: 2 }).subs)), Math.PI * (82 ** 2 - 28 ** 2), 80);
  const box = fill(100, 100, (x, y) => x < 20 || x > 80 || y < 20 || y > 80, 50, 50, { grow: 3 }).subs[0]; assert.equal(box.nodes.length, 4); assert.ok(corner(box, 17, 17) < .1);
  const line = (x, y) => x < 20 || x > 180 || y < 20 || y > 180 || (Math.abs(y - 100) < 1.5 && x > 60 && x < 140); // vanishes when the fill grows under it
  assert.equal(fill(200, 200, line, 100, 50, { grow: 2 }).subs.length, 1);
});
test('open areas are reported and gaps can be closed', () => {
  const wall = (x, y) => { const d = Math.max(Math.abs(x - 100), Math.abs(y - 100)); return d > 60 && d < 64 && !(x > 100 && Math.abs(y - 100) < 4); };
  assert.equal(fill(200, 200, wall, 100, 100).open, true); assert.equal(fill(200, 200, wall, 100, 100, { gap: 2 }).open, true);
  const r = fill(200, 200, wall, 100, 100, { gap: 5 }); assert.equal(r.open, false); near(Math.abs(G.signedArea(r.subs)), 14400, 60); assert.ok(corner(r.subs[0], 40, 40) < .5);
});
test('each side can grow by its own amount', () => {
  const s = fill(100, 100, (x, y) => x < 20 || x > 80 || y < 20 || y > 80, 50, 50, { grow: q => Math.abs(q[0].x - q[q.length - 1].x) < 1 && q[0].x < 50 ? 0 : 2 }).subs[0];
  for (const [x, y] of [[20, 18], [82, 18], [82, 82], [20, 82]]) assert.ok(corner(s, x, y) < .1); // only the left side stays
});
test('telling whether only the area changed', () => {
  const n = 60, base = picture(n, n, (x, y) => x < 10 || x > 30 || y < 10 || y > 50), f = flood(base, n, n, 20, 20), paint = (...rs) => { const b = base.slice(); for (const [x0, y0, x1, y1] of rs) for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) b.set([255, 0, 0], 4 * (y * n + x)); return b; };
  assert.equal(changedOnly(f, base, paint([10, 10, 30, 50]), n, n), true); assert.equal(changedOnly(f, base, paint([9, 9, 31, 51]), n, n), true); // soft edge
  assert.equal(changedOnly(f, base, paint([10, 10, 30, 50], [40, 10, 50, 20]), n, n), false); assert.equal(changedOnly(f, base, paint([10, 10, 30, 30]), n, n), false); assert.equal(changedOnly(f, base, base, n, n), false);
});
