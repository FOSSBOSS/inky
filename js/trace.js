// Flood fill on an image, and tracing the filled area back into a clean path. Pure, no DOM.
import { fitCurve, node, pt, dist, signedArea } from './geom.js';

/** Largest channel difference between pixel i and a colour. Linear in anti-aliasing coverage. */
const diff = (px, i, c) => Math.max(Math.abs(px[4 * i] - c[0]), Math.abs(px[4 * i + 1] - c[1]), Math.abs(px[4 * i + 2] - c[2]));

/**
 * Area of similar colour around a pixel. `px` is RGBA data, `tolerance` 0–255, `gap` the radius in
 * pixels by which walls are thickened while filling, which closes gaps up to twice as wide.
 * Returns {mask, open, seed}; `open` means the area runs off the image.
 */
export function flood(px, w, h, x, y, { tolerance = 25, gap = 0 } = {}) {
  const n = w * h, start = y * w + x, seed = [px[4 * start], px[4 * start + 1], px[4 * start + 2]], free = new Uint8Array(n), queue = new Int32Array(n);
  for (let i = 0; i < n; i++) free[i] = diff(px, i, seed) <= tolerance ? 1 : 0;
  /** Spread from the first `tail` queued pixels, calling go(neighbour, from), which says whether to continue there. */
  const spread = (tail, go) => {
    for (let head = 0; head < tail; head++) {
      const i = queue[head], c = i % w;
      if (c > 0 && go(i - 1, i)) queue[tail++] = i - 1;
      if (c < w - 1 && go(i + 1, i)) queue[tail++] = i + 1;
      if (i >= w && go(i - w, i)) queue[tail++] = i - w;
      if (i < n - w && go(i + w, i)) queue[tail++] = i + w;
    }
  };
  const fill = (from, ok) => { const m = new Uint8Array(n); m[from] = 1; queue[0] = from; spread(1, i => ok(i) && !m[i] ? (m[i] = 1) : 0); return m; };
  let mask = null;
  if (gap > 0) {
    const far = distances(free, w, h), min = Math.round(gap * 3), roomy = i => far[i] > min;
    let from = roomy(start) ? start : -1;
    if (from < 0) { const m = new Uint8Array(n); m[start] = 1; queue[0] = start; spread(1, i => { if (from >= 0 || !free[i] || m[i]) return 0; m[i] = 1; if (roomy(i)) from = i; return 1; }); }
    if (from >= 0) {
      const m = fill(from, roomy);
      // Give the narrow strip along the walls back. Other areas grow too, so the two sides meet inside a gap.
      let tail = 0;
      for (let i = 0; i < n; i++) if (roomy(i)) { if (!m[i]) m[i] = 2; queue[tail++] = i; }
      spread(tail, (i, by) => free[i] && !m[i] ? (m[i] = m[by]) : 0);
      if (m[start] === 1) { for (let i = 0; i < n; i++) if (m[i] === 2) m[i] = 0; mask = m; }
    }
  }
  mask ||= fill(start, i => free[i]);
  let open = false;
  for (let i = 0; i < w && !open; i++) open = !!(mask[i] || mask[n - 1 - i]);
  for (let i = 0; i < n && !open; i += w) open = !!(mask[i] || mask[i + w - 1]);
  return { mask, open, seed };
}
/** Three times the distance to the nearest blocked pixel (3-4 chamfer). */
function distances(free, w, h) {
  const d = new Uint16Array(w * h), BIG = 60000;
  for (let i = 0; i < d.length; i++) d[i] = free[i] ? BIG : 0;
  const relax = (i, j, c) => { if (d[j] + c < d[i]) d[i] = d[j] + c; };
  for (let y = 0; y < h; y++) for (let x = 0, i = y * w; x < w; x++, i++) if (d[i]) { if (x) relax(i, i - 1, 3); if (y) { relax(i, i - w, 3); if (x) relax(i, i - w - 1, 4); if (x < w - 1) relax(i, i - w + 1, 4); } }
  for (let y = h - 1; y >= 0; y--) for (let x = w - 1, i = y * w + x; x >= 0; x--, i--) if (d[i]) { if (x < w - 1) relax(i, i + 1, 3); if (y < h - 1) { relax(i, i + w, 3); if (x < w - 1) relax(i, i + w + 1, 4); if (x) relax(i, i + w - 1, 4); } }
  return d;
}

/**
 * Outlines of a mask as closed point lists, walked with the inside on the right. Each point is placed
 * at the true edge, worked out from how far the colour of the anti-aliased pixels has changed.
 */
export function contours(mask, w, h, px, seed) {
  const at = (x, y) => x >= 0 && y >= 0 && x < w && y < h && mask[y * w + x] === 1, seen = new Uint8Array(w * h), out = [];
  const D = [ // direction, inside pixel, outward normal, then the pixels ahead on the right and on the left
    { dx: 1, dy: 0, ix: 0, iy: 0, nx: 0, ny: -1, r: [0, 0], l: [0, -1] }, { dx: 0, dy: 1, ix: -1, iy: 0, nx: 1, ny: 0, r: [-1, 0], l: [0, 0] },
    { dx: -1, dy: 0, ix: -1, iy: -1, nx: 0, ny: 1, r: [-1, -1], l: [-1, 0] }, { dx: 0, dy: -1, ix: 0, iy: -1, nx: -1, ny: 0, r: [0, -1], l: [-1, -1] },
  ];
  const shift = (x, y, nx, ny) => { // how much of the pixels beyond the edge still belongs to the area
    const d = [0, 1, 2, 3].map(j => { const X = Math.min(w - 1, Math.max(0, x + nx * j)), Y = Math.min(h - 1, Math.max(0, y + ny * j)); return diff(px, Y * w + X, seed); });
    const top = Math.max(d[1], d[2], d[3]) || 1;
    return (1 - d[1] / top) + (d[2] >= d[1] && d[1] < top ? 1 - d[2] / top : 0) - Math.min(1, d[0] / top);
  };
  for (let sy = 0; sy < h; sy++) for (let sx = 0; sx < w; sx++) {
    if (!mask[sy * w + sx] || seen[sy * w + sx] || at(sx, sy - 1)) continue;
    const pts = [];
    let x = sx, y = sy, d = 0;
    do {
      const e = D[d], ix = x + e.ix, iy = y + e.iy, s = shift(ix, iy, e.nx, e.ny);
      if (!d) seen[iy * w + ix] = 1;
      pts.push(pt(x + e.dx / 2 + e.nx * s, y + e.dy / 2 + e.ny * s));
      x += e.dx; y += e.dy;
      if (!at(x + e.r[0], y + e.r[1])) d = (d + 1) % 4; else if (at(x + e.l[0], y + e.l[1])) d = (d + 3) % 4;
    } while (x !== sx || y !== sy || d);
    out.push(pts);
  }
  return out;
}

const unit = (x, y) => { const l = Math.hypot(x, y) || 1; return pt(x / l, y / l); };
/** Best straight line through points: a point on it, its direction along the walk and the largest error. */
function lineThrough(p) {
  const n = p.length, c = pt(p.reduce((t, q) => t + q.x, 0) / n, p.reduce((t, q) => t + q.y, 0) / n);
  let a = 0, b = 0, d = 0;
  for (const q of p) { const x = q.x - c.x, y = q.y - c.y; a += x * x; b += x * y; d += y * y; }
  const th = Math.atan2(2 * b, a - d) / 2;
  let v = pt(Math.cos(th), Math.sin(th));
  if ((p[n - 1].x - p[0].x) * v.x + (p[n - 1].y - p[0].y) * v.y < 0) v = pt(-v.x, -v.y);
  return { c, v, err: Math.max(...p.map(q => Math.abs((q.x - c.x) * v.y - (q.y - c.y) * v.x))) };
}
const moveOut = (l, g) => ({ ...l, c: pt(l.c.x + l.v.y * g, l.c.y - l.v.x * g) }); // the outside is on the left
function cross(l, m) {
  const D = l.v.x * m.v.y - l.v.y * m.v.x;
  if (Math.abs(D) < .1) return null;
  const t = ((m.c.x - l.c.x) * m.v.y - (m.c.y - l.c.y) * m.v.x) / D;
  return pt(l.c.x + l.v.x * t, l.c.y + l.v.y * t);
}
function smooth(p, loop) {
  for (let k = 0; k < 3; k++) { const n = p.length, q = p; p = q.map((c, i) => { if (!loop && (!i || i === n - 1)) return c; const a = q[(i - 1 + n) % n], b = q[(i + 1) % n]; return pt((a.x + 2 * c.x + b.x) / 4, (a.y + 2 * c.y + b.y) / 4); }); }
  return p;
}
const thin = (p, step = 3) => p.length < 4 * step ? p : p.filter((q, i) => i % step === 0 || i === p.length - 1);

/**
 * One closed outline as a subpath: sharp corners, straight lines and smooth curves. `grow` moves it outwards;
 * it may be a function that gets the points of one side (between two corners) and returns the distance for it.
 */
export function fitOutline(p, { grow = 0, tol = .25 } = {}) {
  const n = p.length, k = Math.max(2, Math.min(6, n >> 3)), at = i => p[((i % n) + n) % n];
  const turn = p.map((q, i) => { const a = at(i - k), b = at(i + k), ux = q.x - a.x, uy = q.y - a.y, vx = b.x - q.x, vy = b.y - q.y; return Math.abs(Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy)); });
  const corners = [];
  for (const i of turn.map((_, i) => i).filter(i => turn[i] > .56).sort((a, b) => turn[b] - turn[a])) if (!corners.some(c => { const d = Math.abs(c - i); return Math.min(d, n - d) <= k; })) corners.push(i);
  corners.sort((a, b) => a - b);

  const growth = q => typeof grow === 'function' ? grow(q) : grow;
  const pushed = (q, grow, loop) => grow ? q.map((c, i) => { const m = q.length, a = loop ? q[(i - 2 + m) % m] : q[Math.max(0, i - 2)], b = loop ? q[(i + 2) % m] : q[Math.min(m - 1, i + 2)], v = unit(b.x - a.x, b.y - a.y); return pt(c.x + v.y * grow, c.y - v.x * grow); }) : q;
  if (!corners.length) {
    const q = thin(pushed(smooth(p, true), growth(p), true)), m = q.length, v = unit(q[1].x - q[m - 1].x, q[1].y - q[m - 1].y), nodes = fitCurve([...q, q[0]], tol, v, pt(-v.x, -v.y));
    if (nodes.length < 3) return null;
    nodes[0].hi = nodes.pop().hi; nodes[0].t = 's';
    return { closed: true, nodes };
  }
  const runs = corners.map((c, j) => {
    const end = j + 1 < corners.length ? corners[j + 1] : corners[0] + n, len = end - c, cut = len > 10 ? 3 : len > 5 ? 1 : 0, q = [];
    for (let i = c + cut; i <= end - cut; i++) q.push(at(i));
    const l = lineThrough(q), g = growth(q);
    if (l.err < .45 || q.length < 5) { const m = moveOut(l, g); return { first: m, last: m, g }; }
    const s = smooth(q), m = Math.min(8, s.length >> 1);
    return { first: moveOut(lineThrough(s.slice(0, m)), g), last: moveOut(lineThrough(s.slice(-m)), g), pts: thin(pushed(s, g)), g };
  });
  const spots = corners.map((c, j) => { // where neighbouring runs really meet
    const A = runs[(j - 1 + runs.length) % runs.length], B = runs[j], a = A.last, b = B.first, raw = at(c), x = cross(a, b), g = (A.g + B.g) / 2;
    if (x && dist(x, raw) < 3 + Math.max(Math.abs(A.g), Math.abs(B.g)) * 4) return x;
    const v = unit(a.v.x + b.v.x, a.v.y + b.v.y);
    return pt(raw.x + v.y * g, raw.y - v.x * g);
  });
  const nodes = spots.map(s => node(s.x, s.y)), all = [];
  runs.forEach((r, j) => {
    const a = nodes[j], b = nodes[(j + 1) % nodes.length];
    all.push(a);
    if (!r.pts) return;
    const f = fitCurve([pt(a.x, a.y), ...r.pts, pt(b.x, b.y)], tol, r.first.v, pt(-r.last.v.x, -r.last.v.y));
    a.ho = f[0].ho; b.hi = f[f.length - 1].hi; all.push(...f.slice(1, -1));
  });
  return all.length < 2 || (all.length === 2 && all.every(q => !q.hi && !q.ho)) ? null : { closed: true, nodes: all };
}

/** Outlines of a flooded area as subpaths in pixel coordinates. Specks smaller than `speck` square pixels are left out. */
export function outlines({ mask, seed }, px, w, h, { grow = 0, speck = 9 } = {}) {
  const subs = [];
  for (const c of contours(mask, w, h, px, seed)) {
    let a = 0;
    for (let i = 0; i < c.length; i++) { const p = c[i], q = c[(i + 1) % c.length]; a += (p.x * q.y - q.x * p.y) / 2; }
    if (Math.abs(a) < speck) continue;
    const s = fitOutline(c, { grow });
    if (s && Math.sign(signedArea([s])) === Math.sign(a)) subs.push(s); // a hole that grow closed up turns inside out
  }
  return subs;
}
/** Do two pictures differ in the flooded area, all of it, and nowhere else? A soft edge of 2 pixels is allowed. */
export function changedOnly({ mask }, a, b, w, h) {
  let size = 0, same = 0, stray = 0;
  const near = i => { const x = i % w, y = (i - x) / w; for (let j = Math.max(0, y - 2); j <= Math.min(h - 1, y + 2); j++) for (let k = Math.max(0, x - 2); k <= Math.min(w - 1, x + 2); k++) if (mask[j * w + k] === 1) return true; return false; };
  for (let i = 0; i < mask.length; i++) {
    const d = diff(a, i, [b[4 * i], b[4 * i + 1], b[4 * i + 2]]), on = mask[i] === 1;
    if (on) { size++; if (d < 40) same++; } else if (d > 24 && !near(i) && ++stray > 4) return false;
  }
  return size > 0 && same <= size * .02;
}
