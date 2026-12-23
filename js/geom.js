// Pure geometry: matrices, units, path parsing/serialising, Bézier maths, curve fitting and shapes.
// No DOM access, so this file can be reused elsewhere and tested in Node.
//
// Path model: [{closed, nodes: [{x, y, hi, ho, t}]}]
//   hi / ho are the incoming / outgoing handles ({x, y}) or null when retracted.
//   t is the node type: 'c' cusp, 's' smooth, 'z' symmetric, 'a' auto-smooth.

// ---------- matrices ----------
export const I = Object.freeze({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 });
export const mul = (m, n) => ({
  a: m.a * n.a + m.c * n.b, b: m.b * n.a + m.d * n.b,
  c: m.a * n.c + m.c * n.d, d: m.b * n.c + m.d * n.d,
  e: m.a * n.e + m.c * n.f + m.e, f: m.b * n.e + m.d * n.f + m.f,
});
export const chain = (...ms) => ms.reduce(mul);
export const det = m => m.a * m.d - m.b * m.c;
export function inv(m) {
  const D = det(m);
  if (Math.abs(D) < 1e-18) return I;
  return {
    a: m.d / D, b: -m.b / D, c: -m.c / D, d: m.a / D,
    e: (m.c * m.f - m.d * m.e) / D, f: (m.b * m.e - m.a * m.f) / D,
  };
}
export const apply = (m, p) => ({ x: m.a * p.x + m.c * p.y + m.e, y: m.b * p.x + m.d * p.y + m.f });
export const translate = (x, y) => ({ a: 1, b: 0, c: 0, d: 1, e: x, f: y });
export const about = (m, c) => chain(translate(c.x, c.y), m, translate(-c.x, -c.y));
export const scaling = (sx, sy, c = { x: 0, y: 0 }) => about({ a: sx, b: 0, c: 0, d: sy, e: 0, f: 0 }, c);
export const rotation = (deg, c = { x: 0, y: 0 }) => {
  const r = deg * Math.PI / 180, k = Math.cos(r), s = Math.sin(r);
  return about({ a: k, b: s, c: -s, d: k, e: 0, f: 0 }, c);
};
export const skewing = (ax, ay, c = { x: 0, y: 0 }) =>
  about({ a: 1, b: Math.tan(ay * Math.PI / 180), c: Math.tan(ax * Math.PI / 180), d: 1, e: 0, f: 0 }, c);
export const isIdentity = m => Math.abs(m.a - 1) + Math.abs(m.b) + Math.abs(m.c) + Math.abs(m.d - 1) < 1e-9 && Math.abs(m.e) + Math.abs(m.f) < 1e-9;
export const num = (n, p = 6) => { const v = +(+n).toFixed(p); return Object.is(v, -0) ? 0 : v; };
export const matrixString = m => {
  if (isIdentity(m)) return '';
  if (Math.abs(m.a - 1) + Math.abs(m.b) + Math.abs(m.c) + Math.abs(m.d - 1) < 1e-9) return `translate(${num(m.e)},${num(m.f)})`;
  return `matrix(${num(m.a, 8)},${num(m.b, 8)},${num(m.c, 8)},${num(m.d, 8)},${num(m.e)},${num(m.f)})`;
};

// ---------- points, boxes, units ----------
export const dist = (p, q) => Math.hypot(p.x - q.x, p.y - q.y);
export const lerp = (p, q, t) => ({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t });
export const pt = (x, y) => ({ x, y });
const sub = (p, q) => ({ x: p.x - q.x, y: p.y - q.y });
const add = (p, q) => ({ x: p.x + q.x, y: p.y + q.y });
const scl = (p, k) => ({ x: p.x * k, y: p.y * k });
const dot = (p, q) => p.x * q.x + p.y * q.y;
const unit = p => { const l = Math.hypot(p.x, p.y); return l ? scl(p, 1 / l) : { x: 0, y: 0 }; };

export const boxOf = pts => {
  if (!pts.length) return null;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of pts) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
};
export const corners = b => [pt(b.x, b.y), pt(b.x + b.w, b.y), pt(b.x + b.w, b.y + b.h), pt(b.x, b.y + b.h)];
export const unionBox = bs => boxOf(bs.filter(Boolean).flatMap(corners));
export const center = b => pt(b.x + b.w / 2, b.y + b.h / 2);

export const UNITS = { px: 1, mm: 96 / 25.4, cm: 96 / 2.54, in: 96, pt: 96 / 72, pc: 16 };
/** Evaluate "10+5", "2*3.5", "1in" and return a number in `unit`. NaN when invalid. No eval. */
export function parseQuantity(text, unitName = 'px') {
  const src = String(text).replace(/,/g, '.').trim();
  const tok = src.match(/\d*\.?\d+(?:e[+-]?\d+)?\s*(?:px|mm|cm|in|pt|pc|%)?|[-+*/()]/gi);
  if (!tok || tok.join('').replace(/\s/g, '') !== src.replace(/\s/g, '')) return NaN;
  let i = 0;
  const atom = () => {
    const t = tok[i++];
    if (t === '-') return -atom();
    if (t === '+') return atom();
    if (t === '(') { const v = sum(); return tok[i++] === ')' ? v : NaN; }
    const m = /^([\d.]+(?:e[+-]?\d+)?)\s*([a-z%]*)$/i.exec(t || '');
    if (!m) return NaN;
    const u = m[2].toLowerCase();
    return +m[1] * (UNITS[u] && UNITS[unitName] ? UNITS[u] / UNITS[unitName] : 1);
  };
  const prod = () => { let v = atom(); while (tok[i] === '*' || tok[i] === '/') v = tok[i++] === '*' ? v * atom() : v / atom(); return v; };
  const sum = () => { let v = prod(); while (tok[i] === '+' || tok[i] === '-') v = tok[i++] === '+' ? v + prod() : v - prod(); return v; };
  const v = sum();
  return i === tok.length ? v : NaN;
}

// ---------- cubic Béziers: arrays of four points ----------
export const evalC = (c, t) => {
  const s = 1 - t, a = s * s * s, b = 3 * s * s * t, d = 3 * s * t * t, e = t * t * t;
  return { x: a * c[0].x + b * c[1].x + d * c[2].x + e * c[3].x, y: a * c[0].y + b * c[1].y + d * c[2].y + e * c[3].y };
};
export const derivC = (c, t) => {
  const s = 1 - t, a = 3 * s * s, b = 6 * s * t, d = 3 * t * t;
  return {
    x: a * (c[1].x - c[0].x) + b * (c[2].x - c[1].x) + d * (c[3].x - c[2].x),
    y: a * (c[1].y - c[0].y) + b * (c[2].y - c[1].y) + d * (c[3].y - c[2].y),
  };
};
/** Unit tangent that copes with retracted handles. */
export function tangentC(c, t) {
  let d = derivC(c, t);
  if (Math.hypot(d.x, d.y) < 1e-9) {
    d = t < .5 ? sub(c[2], c[0]) : sub(c[3], c[1]);
    if (Math.hypot(d.x, d.y) < 1e-9) d = sub(c[3], c[0]);
  }
  return unit(d);
}
export function splitC(c, t) {
  const a = lerp(c[0], c[1], t), b = lerp(c[1], c[2], t), d = lerp(c[2], c[3], t), e = lerp(a, b, t), f = lerp(b, d, t), g = lerp(e, f, t);
  return [[c[0], a, e, g], [g, f, d, c[3]]];
}
export function sliceC(c, t0, t1) {
  let r = c;
  if (t1 < 1) r = splitC(r, t1)[0];
  if (t0 > 0) r = splitC(r, t0 / t1)[1];
  return r;
}
/** Parameters in (0,1) where the curve turns in x or y. */
export function extremaC(c) {
  const out = [];
  for (const k of ['x', 'y']) {
    const p0 = c[0][k], p1 = c[1][k], p2 = c[2][k], p3 = c[3][k];
    const a = -p0 + 3 * p1 - 3 * p2 + p3, b = 2 * (p0 - 2 * p1 + p2), d = p1 - p0;
    if (Math.abs(a) < 1e-12) { if (Math.abs(b) > 1e-12) out.push(-d / b); }
    else { const q = b * b - 4 * a * d; if (q >= 0) { const r = Math.sqrt(q); out.push((-b + r) / (2 * a), (-b - r) / (2 * a)); } }
  }
  return out.filter(t => t > 1e-6 && t < 1 - 1e-6).sort((x, y) => x - y);
}
export const boxC = c => boxOf([c[0], c[3], ...extremaC(c).map(t => evalC(c, t))]);
export function nearestC(c, p, n = 20) {
  let best = 0, bd = Infinity;
  for (let i = 0; i <= n; i++) { const d = dist(evalC(c, i / n), p); if (d < bd) { bd = d; best = i / n; } }
  let step = 1 / n;
  for (let i = 0; i < 40; i++) {
    let moved = false;
    for (const t of [best - step, best + step]) {
      if (t < 0 || t > 1) continue;
      const d = dist(evalC(c, t), p);
      if (d < bd) { bd = d; best = t; moved = true; }
    }
    if (!moved) step /= 2;
  }
  return { t: best, d: bd, p: evalC(c, best) };
}

// ---------- paths ----------
export const node = (x, y, hi = null, ho = null, t = 'c') => ({ x, y, hi, ho, t });
export const segCount = s => s.closed ? s.nodes.length : s.nodes.length - 1;
export const segAt = (s, i) => { const p = s.nodes[i], q = s.nodes[(i + 1) % s.nodes.length]; return [p, p.ho || p, q.hi || q, q]; };
export const isLineSeg = (s, i) => !s.nodes[i].ho && !s.nodes[(i + 1) % s.nodes.length].hi;
export const clonePath = subs => subs.map(s => ({ closed: s.closed, nodes: s.nodes.map(n => ({ ...n, hi: n.hi && { ...n.hi }, ho: n.ho && { ...n.ho } })) }));
export const mapPath = (subs, m) => subs.map(s => ({
  closed: s.closed,
  nodes: s.nodes.map(n => ({ ...apply(m, n), hi: n.hi && apply(m, n.hi), ho: n.ho && apply(m, n.ho), t: n.t })),
}));
export const pathBox = subs => unionBox(subs.flatMap(s => s.nodes.length === 1 ? [boxOf(s.nodes)] : Array.from({ length: segCount(s) }, (_, i) => boxC(segAt(s, i)))));
export const reversePath = subs => subs.map(s => ({ closed: s.closed, nodes: [...s.nodes].reverse().map(n => ({ ...n, hi: n.ho, ho: n.hi })) }));

/** SVG arc to cubic segments: returns [[c1, c2, end], …]. */
export function arcToCubics(p, rx, ry, phi, large, sweep, q) {
  rx = Math.abs(rx); ry = Math.abs(ry);
  if (!rx || !ry) return [[null, null, q]];
  if (dist(p, q) < 1e-12) return [];
  const r = phi * Math.PI / 180, k = Math.cos(r), s = Math.sin(r);
  const dx = (p.x - q.x) / 2, dy = (p.y - q.y) / 2, x = k * dx + s * dy, y = -s * dx + k * dy;
  const L = x * x / (rx * rx) + y * y / (ry * ry);
  if (L > 1) { rx *= Math.sqrt(L); ry *= Math.sqrt(L); }
  const n = rx * rx * ry * ry - rx * rx * y * y - ry * ry * x * x, d = rx * rx * y * y + ry * ry * x * x;
  const f = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, n / d));
  const cx = f * rx * y / ry, cy = -f * ry * x / rx;
  const m = { a: rx * k, b: rx * s, c: -ry * s, d: ry * k, e: k * cx - s * cy + (p.x + q.x) / 2, f: s * cx + k * cy + (p.y + q.y) / 2 };
  const a0 = Math.atan2((y - cy) / ry, (x - cx) / rx);
  let da = Math.atan2((-y - cy) / ry, (-x - cx) / rx) - a0;
  if (sweep && da < 0) da += 2 * Math.PI;
  if (!sweep && da > 0) da -= 2 * Math.PI;
  const cnt = Math.max(1, Math.ceil(Math.abs(da) / (Math.PI / 2) - 1e-6)), st = da / cnt, h = 4 / 3 * Math.tan(st / 4), out = [];
  for (let i = 0; i < cnt; i++) {
    const u = a0 + i * st, v = u + st;
    out.push([
      apply(m, pt(Math.cos(u) - h * Math.sin(u), Math.sin(u) + h * Math.cos(u))),
      apply(m, pt(Math.cos(v) + h * Math.sin(v), Math.sin(v) - h * Math.cos(v))),
      i === cnt - 1 ? q : apply(m, pt(Math.cos(v), Math.sin(v))),
    ]);
  }
  return out;
}

const ARGC = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 };
export function parsePath(d, types = '') {
  const subs = [];
  let i = 0, cmd = '', cur = pt(0, 0), start = pt(0, 0), s = null, lastC = null, lastQ = null;
  d = d || '';
  const ws = () => { while (i < d.length && /[\s,]/.test(d[i])) i++; };
  const re = /[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/y;
  const number = () => { ws(); re.lastIndex = i; const m = re.exec(d); if (!m) return NaN; i = re.lastIndex; return +m[0]; };
  const flag = () => { ws(); const c = d[i]; if (c === '0' || c === '1') { i++; return +c; } return NaN; };
  const open = () => { if (!s) { s = { closed: false, nodes: [node(cur.x, cur.y)] }; subs.push(s); } };
  const line = p => { open(); s.nodes.push(node(p.x, p.y)); };
  const curve = (a, b, p) => {
    open();
    const l = s.nodes[s.nodes.length - 1];
    l.ho = dist(a, l) > 1e-9 ? a : null;
    s.nodes.push(node(p.x, p.y, dist(b, p) > 1e-9 ? b : null));
  };
  for (;;) {
    ws();
    if (i >= d.length) break;
    if (/[a-zA-Z]/.test(d[i])) { cmd = d[i++]; if (!(cmd.toUpperCase() in ARGC)) break; }
    else if (!cmd || /z/i.test(cmd)) break;
    const U = cmd.toUpperCase(), rel = cmd !== U;
    if (U === 'Z') {
      if (s) {
        s.closed = true;
        const f = s.nodes[0], l = s.nodes[s.nodes.length - 1];
        if (s.nodes.length > 1 && dist(f, l) < 1e-6) { f.hi = l.hi; s.nodes.pop(); }
      }
      cur = { ...start }; s = null; lastC = lastQ = null;
      continue;
    }
    const a = [];
    for (let k = 0; k < ARGC[U]; k++) a.push(U === 'A' && (k === 3 || k === 4) ? flag() : number());
    if (a.some(Number.isNaN)) break; // SVG: render up to the first error
    const P = k => pt(a[k] + (rel ? cur.x : 0), a[k + 1] + (rel ? cur.y : 0));
    let nc = null, nq = null;
    if (U === 'M') { cur = P(0); start = { ...cur }; s = null; open(); cmd = rel ? 'l' : 'L'; }
    else if (U === 'L') { const p = P(0); line(p); cur = p; }
    else if (U === 'H') { const p = pt(a[0] + (rel ? cur.x : 0), cur.y); line(p); cur = p; }
    else if (U === 'V') { const p = pt(cur.x, a[0] + (rel ? cur.y : 0)); line(p); cur = p; }
    else if (U === 'C') { const x = P(0), y = P(2), p = P(4); curve(x, y, p); nc = y; cur = p; }
    else if (U === 'S') { const x = lastC ? sub(scl(cur, 2), lastC) : cur, y = P(0), p = P(2); curve({ ...x }, y, p); nc = y; cur = p; }
    else if (U === 'Q' || U === 'T') {
      const q = U === 'Q' ? P(0) : lastQ ? sub(scl(cur, 2), lastQ) : { ...cur }, p = P(U === 'Q' ? 2 : 0);
      curve(lerp(cur, q, 2 / 3), lerp(p, q, 2 / 3), p); nq = q; cur = p;
    } else if (U === 'A') {
      const p = P(5);
      for (const [x, y, e] of arcToCubics(cur, a[0], a[1], a[2], a[3], a[4], p)) x ? curve(x, y, e) : line(e);
      cur = p;
    }
    lastC = nc; lastQ = nq;
  }
  // sodipodi:nodetypes lists the start node again at the end of closed subpaths
  let k = 0;
  for (const z of subs) {
    for (const n of z.nodes) { const c = types[k++]; n.t = c && 'csza'.includes(c) ? c : guessType(n); }
    if (z.closed && types) k++;
  }
  return subs.filter(z => z.nodes.length);
}
function guessType(n) {
  if (!n.hi || !n.ho) return 'c';
  const a = unit(sub(n.hi, n)), b = unit(sub(n.ho, n));
  return dot(a, b) < -.99995 ? 's' : 'c';
}
export const nodeTypes = subs => subs.map(s => s.nodes.map(n => n.t).join('') + (s.closed ? s.nodes[0].t : '')).join('');
export function pathString(subs, p = 5) {
  const f = q => `${num(q.x, p)},${num(q.y, p)}`;
  return subs.map(s => {
    let d = `M ${f(s.nodes[0])}`;
    for (let i = 0; i < segCount(s); i++) {
      const [a, b, c, e] = segAt(s, i), last = s.closed && i === s.nodes.length - 1;
      if (isLineSeg(s, i)) { if (!last) d += ` L ${f(e)}`; } else d += ` C ${f(b)} ${f(c)} ${f(e)}`;
    }
    return d + (s.closed ? ' Z' : '');
  }).join(' ');
}
export function nearestOnPath(subs, p) {
  let best = null;
  subs.forEach((s, si) => {
    for (let i = 0; i < segCount(s); i++) { const r = nearestC(segAt(s, i), p); if (!best || r.d < best.d) best = { ...r, si, i }; }
  });
  return best;
}
export function insertNode(s, i, t) {
  const n = s.nodes, p = n[i], q = n[(i + 1) % n.length], line = isLineSeg(s, i), c = segAt(s, i);
  let m;
  if (line) { const r = evalC(c, t); m = node(r.x, r.y); }
  else {
    const [a, b] = splitC(c, t);
    p.ho = a[1]; q.hi = b[2];
    m = node(a[3].x, a[3].y, a[2], b[1], 's');
  }
  n.splice(i + 1, 0, m);
  return m;
}
/** Recompute handles of an auto-smooth node from its neighbours. */
export function autoHandles(s, i) {
  const n = s.nodes, k = n.length, c = n[i], p = s.closed || i > 0 ? n[(i - 1 + k) % k] : null, q = s.closed || i < k - 1 ? n[(i + 1) % k] : null;
  if (!p || !q) return;
  const a = dist(p, c), b = dist(c, q);
  if (!a || !b) return;
  const dir = unit(add(scl(unit(sub(q, c)), a), scl(unit(sub(c, p)), b)));
  c.hi = sub(c, scl(dir, a / 3)); c.ho = add(c, scl(dir, b / 3));
}
export const flatten = (subs, n = 16) => subs.map(s => {
  const out = [pt(s.nodes[0].x, s.nodes[0].y)];
  for (let i = 0; i < segCount(s); i++) {
    const c = segAt(s, i), k = isLineSeg(s, i) ? 1 : n;
    for (let j = 1; j <= k; j++) out.push(evalC(c, j / k));
  }
  return out;
});
export const pathLength = subs => flatten(subs, 32).reduce((t, p) => t + p.slice(1).reduce((l, q, i) => l + dist(p[i], q), 0), 0);
export const signedArea = subs => flatten(subs.map(s => ({ ...s, closed: true })), 32).reduce((t, p) => {
  let a = 0;
  for (let i = 0; i < p.length; i++) { const q = p[(i + 1) % p.length]; a += p[i].x * q.y - q.x * p[i].y; }
  return t + a / 2;
}, 0);

// ---------- curve fitting (after Schneider, Graphics Gems I) ----------
/** Nodes of a smooth curve through `points`. The end tangents (unit vectors pointing into the curve) are optional. */
export function fitCurve(points, err, t1, t2) {
  const p = points.filter((q, i) => !i || dist(q, points[i - 1]) > 1e-9);
  if (p.length < 2) return p.map(q => node(q.x, q.y));
  const out = [node(p[0].x, p[0].y)];
  const push = c => {
    const l = out[out.length - 1];
    l.ho = c[1];
    if (l.hi) l.t = 's';
    out.push(node(c[3].x, c[3].y, c[2]));
  };
  fit(p, 0, p.length - 1, t1 || unit(sub(p[1], p[0])), t2 || unit(sub(p[p.length - 2], p[p.length - 1])), err * err, push);
  return out;
}
function fit(p, a, b, t1, t2, err, push) {
  if (b - a === 1) { const d = dist(p[a], p[b]) / 3; return push([p[a], add(p[a], scl(t1, d)), add(p[b], scl(t2, d)), p[b]]); }
  const u = [0];
  for (let i = a + 1; i <= b; i++) u.push(u[u.length - 1] + dist(p[i], p[i - 1]));
  const L = u[u.length - 1];
  for (let i = 0; i < u.length; i++) u[i] /= L;
  let c, max, at;
  for (let it = 0; it < 6; it++) {
    c = generate(p, a, b, u, t1, t2);
    max = 0; at = (a + b) >> 1;
    for (let i = a + 1; i < b; i++) { const q = sub(evalC(c, u[i - a]), p[i]), d = dot(q, q); if (d > max) { max = d; at = i; } }
    if (max < err) return push(c);
    if (max > err * 16) break;
    for (let i = a; i <= b; i++) u[i - a] = newton(c, p[i], u[i - a]);
  }
  let t = unit(sub(p[at - 1], p[at + 1]));
  if (!t.x && !t.y) t = unit(sub(p[at - 1], p[at]));
  fit(p, a, at, t1, t, err, push);
  fit(p, at, b, scl(t, -1), t2, err, push);
}
function generate(p, a, b, u, t1, t2) {
  const P = p[a], Q = p[b];
  let c00 = 0, c01 = 0, c11 = 0, x0 = 0, x1 = 0;
  for (let i = a; i <= b; i++) {
    const t = u[i - a], s = 1 - t, b0 = s * s * s, b1 = 3 * t * s * s, b2 = 3 * t * t * s, b3 = t * t * t;
    const A = scl(t1, b1), B = scl(t2, b2), v = sub(p[i], add(scl(P, b0 + b1), scl(Q, b2 + b3)));
    c00 += dot(A, A); c01 += dot(A, B); c11 += dot(B, B); x0 += dot(A, v); x1 += dot(B, v);
  }
  const D = c00 * c11 - c01 * c01, L = dist(P, Q);
  let l = D ? (x0 * c11 - x1 * c01) / D : 0, r = D ? (c00 * x1 - c01 * x0) / D : 0;
  if (l < 1e-6 * L || r < 1e-6 * L) l = r = L / 3;
  return [P, add(P, scl(t1, l)), add(Q, scl(t2, r)), Q];
}
function newton(c, p, t) {
  const d = sub(evalC(c, t), p), q1 = derivC(c, t), s = 1 - t;
  const q2 = {
    x: 6 * s * (c[2].x - 2 * c[1].x + c[0].x) + 6 * t * (c[3].x - 2 * c[2].x + c[1].x),
    y: 6 * s * (c[2].y - 2 * c[1].y + c[0].y) + 6 * t * (c[3].y - 2 * c[2].y + c[1].y),
  };
  const den = dot(q1, q1) + dot(d, q2);
  return Math.abs(den) < 1e-12 ? t : Math.min(1, Math.max(0, t - dot(d, q1) / den));
}
/** Refit a path with fewer nodes, keeping corners sharper than ~30°. */
export function simplifyPath(subs, tol) {
  return subs.map(s => {
    const S = segCount(s);
    if (S < 2) return s;
    const corner = i => {
      const n = s.nodes.length, a = tangentC(segAt(s, (i - 1 + n) % n), 1), b = tangentC(segAt(s, i % n), 0);
      return dot(a, b) < .87;
    };
    let first = 0;
    if (s.closed) for (let i = 0; i < s.nodes.length; i++) if (corner(i)) { first = i; break; }
    const runs = [];
    let run = null;
    for (let k = 0; k < S; k++) {
      const i = (first + k) % s.nodes.length, c = segAt(s, i);
      if (!run || corner(i)) { run = [pt(c[0].x, c[0].y)]; runs.push(run); }
      const straight = isLineSeg(s, i), m = straight ? 4 : 12;
      for (let j = 1; j <= m; j++) run.push(evalC(c, j / m));
    }
    const out = [];
    for (const r of runs) {
      const direct = r.every(q => nearestC([r[0], r[0], r[r.length - 1], r[r.length - 1]], q).d < tol / 4);
      const f = direct ? [node(r[0].x, r[0].y), node(r[r.length - 1].x, r[r.length - 1].y)] : fitCurve(r, tol);
      if (out.length) { const l = out[out.length - 1]; l.ho = f[0].ho; out.push(...f.slice(1)); } else out.push(...f);
    }
    if (s.closed && out.length > 2) { const l = out.pop(); out[0].hi = l.hi; }
    return { closed: s.closed, nodes: out };
  });
}

// ---------- shapes ----------
const K = .5522847498;
export function rectPath(x, y, w, h, rx = 0, ry = rx) {
  rx = Math.min(Math.max(0, rx), w / 2); ry = Math.min(Math.max(0, ry), h / 2);
  if (!rx || !ry) return [{ closed: true, nodes: corners({ x, y, w, h }).map(p => node(p.x, p.y)) }];
  const kx = rx * (1 - K), ky = ry * (1 - K), X = x + w, Y = y + h;
  const nodes = [
    node(x + rx, y, pt(x + kx, y)), node(X - rx, y, null, pt(X - kx, y)),
    node(X, y + ry, pt(X, y + ky)), node(X, Y - ry, null, pt(X, Y - ky)),
    node(X - rx, Y, pt(X - kx, Y)), node(x + rx, Y, null, pt(x + kx, Y)),
    node(x, Y - ry, pt(x, Y - ky)), node(x, y + ry, null, pt(x, y + ky)),
  ];
  return [{ closed: true, nodes }];
}
export function ellipsePath(cx, cy, rx, ry) {
  const X = rx * K, Y = ry * K;
  return [{ closed: true, nodes: [
    node(cx + rx, cy, pt(cx + rx, cy - Y), pt(cx + rx, cy + Y), 's'), node(cx, cy + ry, pt(cx + X, cy + ry), pt(cx - X, cy + ry), 's'),
    node(cx - rx, cy, pt(cx - rx, cy + Y), pt(cx - rx, cy - Y), 's'), node(cx, cy - ry, pt(cx - X, cy - ry), pt(cx + X, cy - ry), 's'),
  ] }];
}
export const polyPath = (pts, closed) => pts.length ? [{ closed, nodes: pts.map(p => node(p.x, p.y)) }] : [];
export function starPath({ sides, cx, cy, r1, r2, arg1, arg2, flat, rounded = 0 }) {
  const v = [];
  for (let i = 0; i < sides; i++) {
    const a = 2 * Math.PI * i / sides;
    v.push(pt(cx + r1 * Math.cos(arg1 + a), cy + r1 * Math.sin(arg1 + a)));
    if (!flat) v.push(pt(cx + r2 * Math.cos(arg2 + a), cy + r2 * Math.sin(arg2 + a)));
  }
  const n = v.length;
  return [{ closed: true, nodes: v.map((p, i) => {
    if (!rounded) return node(p.x, p.y);
    const a = v[(i - 1 + n) % n], b = v[(i + 1) % n], d = unit(sub(b, a));
    return node(p.x, p.y, sub(p, scl(d, rounded * dist(a, p))), add(p, scl(d, rounded * dist(p, b))), 's');
  }) }];
}
export function spiralPath({ cx, cy, expansion = 1, revolution = 3, radius, argument = 0, t0 = 0 }) {
  const at = t => { const r = radius * Math.pow(t, expansion), a = 2 * Math.PI * revolution * t + argument; return pt(cx + r * Math.cos(a), cy + r * Math.sin(a)); };
  const n = Math.max(2, Math.ceil(revolution * (1 - t0) * 8)), h = (1 - t0) / n, nodes = [];
  const der = t => { const e = 1e-5, a = Math.max(t0, t - e), b = Math.min(1, t + e); return scl(sub(at(b), at(a)), 1 / (b - a)); };
  for (let i = 0; i <= n; i++) {
    const t = t0 + i * h, p = at(t), d = scl(der(t), h / 3);
    nodes.push(node(p.x, p.y, i ? sub(p, d) : null, i < n ? add(p, d) : null, i && i < n ? 's' : 'c'));
  }
  return [{ closed: false, nodes }];
}

/** Constrain q so that the angle p→q is a multiple of `step` degrees. */
export function snapAngle(p, q, step = 15) {
  const s = step * Math.PI / 180, a = Math.round(Math.atan2(q.y - p.y, q.x - p.x) / s) * s;
  const l = (q.x - p.x) * Math.cos(a) + (q.y - p.y) * Math.sin(a);
  return pt(p.x + l * Math.cos(a), p.y + l * Math.sin(a));
}
