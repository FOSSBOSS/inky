// Boolean operations, stroke outlining and offsetting on Bézier paths. Pure, no DOM.
//
// Method: split every segment wherever it meets another one, then test which side of each
// piece is inside the result. Pieces with the inside on exactly one side form the outline.
// Curves stay curves; nothing is polygonised.
import { evalC, derivC, tangentC, splitC, sliceC, extremaC, nearestC, boxOf, dist, lerp, node, pt, segAt, segCount, signedArea, reversePath, pathBox } from './geom.js';

const straight = c => {
  const L = dist(c[0], c[3]);
  if (!L) return dist(c[0], c[1]) + dist(c[0], c[2]) < 1e-9;
  const off = p => Math.abs((c[3].x - c[0].x) * (p.y - c[0].y) - (c[3].y - c[0].y) * (p.x - c[0].x)) / L;
  return off(c[1]) < 1e-9 * L && off(c[2]) < 1e-9 * L;
};
const hull = c => boxOf(c);
const touch = (a, b, e) => a.x <= b.x + b.w + e && b.x <= a.x + a.w + e && a.y <= b.y + b.h + e && b.y <= a.y + a.h + e;
const flatness = c => {
  const d = (p, t) => { const q = lerp(c[0], c[3], t); return Math.hypot(p.x - q.x, p.y - q.y); };
  return Math.max(d(c[1], 1 / 3), d(c[2], 2 / 3));
};

function chordHit(p, q, r, s, slack) {
  const ax = q.x - p.x, ay = q.y - p.y, bx = s.x - r.x, by = s.y - r.y, D = ax * by - ay * bx;
  if (Math.abs(D) <= 1e-10 * Math.hypot(ax, ay) * Math.hypot(bx, by)) return null;
  const t = ((r.x - p.x) * by - (r.y - p.y) * bx) / D, u = ((r.x - p.x) * ay - (r.y - p.y) * ax) / D;
  return t >= -slack && t <= 1 + slack && u >= -slack && u <= 1 + slack ? [t, u] : null;
}

/** Intersections of two cubics as [t, u] pairs. */
function intersect(A, B, size) {
  if (A.line && B.line) { const h = chordHit(A.c[0], A.c[3], B.c[0], B.c[3], 1e-9); return h ? [h] : []; }
  const out = [], tol = size * 1e-4;
  const add = (t, u) => {
    for (let i = 0; i < 8; i++) { // Newton refinement
      const p = evalC(A.c, t), q = evalC(B.c, u), d = derivC(A.c, t), e = derivC(B.c, u), D = -d.x * e.y + d.y * e.x;
      const rx = q.x - p.x, ry = q.y - p.y;
      if (Math.abs(D) < 1e-14 || Math.hypot(rx, ry) < size * 1e-13) break;
      t += (-rx * e.y + ry * e.x) / D; u += (d.x * ry - d.y * rx) / D;
    }
    if (!(t > -1e-7 && t < 1 + 1e-7 && u > -1e-7 && u < 1 + 1e-7)) return;
    t = Math.min(1, Math.max(0, t)); u = Math.min(1, Math.max(0, u));
    if (dist(evalC(A.c, t), evalC(B.c, u)) > size * 1e-7) return;
    if (!out.some(([a, b]) => Math.abs(a - t) < 1e-7 && Math.abs(b - u) < 1e-7)) out.push([t, u]);
  };
  const go = (a, t0, t1, b, u0, u1, depth) => {
    if (out.length > 40 || !touch(hull(a), hull(b), size * 1e-9)) return;
    const fa = flatness(a), fb = flatness(b);
    if ((fa < tol && fb < tol) || depth > 40) {
      const h = chordHit(a[0], a[3], b[0], b[3], .1);
      if (h) add(t0 + (t1 - t0) * h[0], u0 + (u1 - u0) * h[1]);
      return;
    }
    if (fa >= fb) { const [x, y] = splitC(a, .5), m = (t0 + t1) / 2; go(x, t0, m, b, u0, u1, depth + 1); go(y, m, t1, b, u0, u1, depth + 1); }
    else { const [x, y] = splitC(b, .5), m = (u0 + u1) / 2; go(a, t0, t1, x, u0, m, depth + 1); go(a, t0, t1, y, m, u1, depth + 1); }
  };
  go(A.c, 0, 1, B.c, 0, 1, 0);
  return out;
}

/** Closed outline → monotone segments that remember which source curve they came from. */
function segments(subs, owner, list, src) {
  for (const s of subs) {
    if (s.nodes.length < 2) continue;
    const z = { closed: true, nodes: s.nodes };
    for (let i = 0; i < segCount(z); i++) {
      let c = segAt(z, i).map(p => pt(p.x, p.y));
      const line = straight(c);
      if (line) c = [c[0], lerp(c[0], c[3], 1 / 3), lerp(c[0], c[3], 2 / 3), c[3]]; // makes t linear along the line
      if (line && dist(c[0], c[3]) < 1e-9) continue;
      const id = src.push({ c, line }) - 1, ts = line ? [] : extremaC(c);
      let a = 0;
      for (const t of [...ts, 1]) { const p = sliceC(c, a, t); list.push({ c: p, line, owner, src: id, a, b: t, box: boxOf([p[0], p[3]]) }); a = t; }
    }
  }
}

/** Winding number of p. Segments are monotone in y, so each crosses the ray at most once. */
function winding(segs, p) {
  let w = 0;
  for (const s of segs) {
    const y0 = s.c[0].y, y1 = s.c[3].y;
    if ((y0 <= p.y) === (y1 <= p.y) || s.box.x + s.box.w < p.x) continue;
    let x;
    if (s.box.x > p.x) x = Infinity;
    else if (s.line) x = s.c[0].x + (s.c[3].x - s.c[0].x) * (p.y - y0) / (y1 - y0);
    else {
      let a = 0, b = 1;
      for (let i = 0; i < 48; i++) { const m = (a + b) / 2; if ((evalC(s.c, m).y <= p.y) === (y0 <= p.y)) a = m; else b = m; }
      x = evalC(s.c, (a + b) / 2).x;
    }
    if (x > p.x) w += y1 > y0 ? 1 : -1;
  }
  return w;
}

const OPS = {
  union: (a, b) => a || b,
  intersection: (a, b) => a && b,
  difference: (a, b) => a && !b,
  exclusion: (a, b) => a !== b,
};
const RULE = { nonzero: w => w !== 0, evenodd: w => (w & 1) !== 0 };

export function booleanOp(A, B, op, ruleA = 'nonzero', ruleB = 'nonzero') {
  const list = [], src = [];
  segments(A, 0, list, src); segments(B, 1, list, src);
  if (!list.length) return [];
  const bb = boxOf(list.flatMap(s => [s.c[0], s.c[3]])), size = Math.max(bb.w, bb.h, 1e-9), eps = size * 1e-6;
  const cuts = list.map(() => [0, 1]);
  const order = list.map((_, i) => i).sort((i, j) => list[i].box.x - list[j].box.x);
  for (let x = 0; x < order.length; x++) {
    const i = order[x], P = list[i];
    for (let y = x + 1; y < order.length; y++) {
      const j = order[y], Q = list[j];
      if (Q.box.x > P.box.x + P.box.w + eps) break;
      if (!touch(P.box, Q.box, eps)) continue;
      for (const [t, u] of intersect(P, Q, size)) { cuts[i].push(t); cuts[j].push(u); }
      // endpoints lying on the other segment: covers touching and overlapping edges
      for (const [S, T, c] of [[P, Q, cuts[j]], [Q, P, cuts[i]]]) for (const p of [S.c[0], S.c[3]]) {
        if (!touch({ ...p, w: 0, h: 0 }, T.box, eps)) continue;
        const r = nearestC(T.c, p);
        if (r.d < eps) c.push(r.t);
      }
    }
  }
  // merge nearby vertices so that pieces link up exactly
  const cell = eps * 4, grid = new Map(), verts = [];
  const vertex = p => {
    const gx = Math.floor(p.x / cell), gy = Math.floor(p.y / cell);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const v of grid.get(`${gx + i},${gy + j}`) || []) if (dist(verts[v], p) < eps * 2) return v;
    const id = verts.push(pt(p.x, p.y)) - 1, k = `${gx},${gy}`;
    grid.has(k) ? grid.get(k).push(id) : grid.set(k, [id]);
    return id;
  };
  const segA = list.filter(s => !s.owner), segB = list.filter(s => s.owner), f = OPS[op], ra = RULE[ruleA], rb = RULE[ruleB];
  const inside = p => f(ra(winding(segA, p)), rb(winding(segB, p)));
  const seen = new Map(), out = new Map(), pieces = [], delta = size * 1e-5;
  list.forEach((s, i) => {
    const ts = cuts[i].sort((a, b) => a - b);
    let a = ts[0];
    for (const t of ts.slice(1)) {
      if (t - a < 1e-9) continue;
      const c = sliceC(s.c, a, t), v0 = vertex(c[0]), v1 = vertex(c[3]), t0 = a;
      a = t;
      if (v0 === v1 && dist(evalC(c, .5), c[0]) < eps * 2) continue;
      const m = evalC(c, .5), key = v0 < v1 ? `${v0},${v1}` : `${v1},${v0}`, twins = seen.get(key) || [];
      if (twins.some(q => dist(q, m) < eps * 4)) continue; // coincident edge
      twins.push(m); seen.set(key, twins);
      const d = tangentC(c, .5), h = Math.min(delta, dist(c[0], c[3]) / 8 || delta);
      const l = inside(pt(m.x - d.y * h, m.y + d.x * h)), r = inside(pt(m.x + d.y * h, m.y - d.x * h));
      if (l === r) continue;
      const map = x => s.a + (s.b - s.a) * x;
      const e = l ? { v0, v1, c, src: s.src, a: map(t0), b: map(t) } : { v0: v1, v1: v0, c: [...c].reverse(), src: s.src, a: map(t), b: map(t0) };
      e.line = s.line; pieces.push(e);
      out.has(e.v0) ? out.get(e.v0).push(e) : out.set(e.v0, [e]);
    }
  });
  const result = [];
  for (const first of pieces) {
    if (first.used) continue;
    const loop = [];
    let e = first;
    while (e && !e.used) {
      e.used = true; loop.push(e);
      if (e.v1 === first.v0) break;
      const next = (out.get(e.v1) || []).filter(q => !q.used);
      if (next.length > 1) { // take the turn that hugs the interior
        const d = tangentC(e.c, 1), turn = q => { const g = tangentC(q.c, 0); return Math.atan2(d.x * g.y - d.y * g.x, d.x * g.x + d.y * g.y); };
        next.sort((p, q) => turn(q) - turn(p));
      }
      e = next[0];
    }
    const s = joinLoop(loop, src, verts);
    if (s) result.push(s);
  }
  const min = size * size * 1e-9;
  return result.filter(s => Math.abs(signedArea([s])) > min);
}

/** Pieces → subpath, undoing splits that turned out not to matter. */
function joinLoop(loop, src, verts) {
  const m = [];
  const follows = (p, q) => p.src === q.src && Math.abs(p.b - q.a) < 1e-7 && Math.sign(p.b - p.a) === Math.sign(q.b - q.a);
  for (const e of loop) {
    const l = m[m.length - 1];
    if (l && follows(l, e)) { l.b = e.b; l.v1 = e.v1; } else m.push({ ...e });
  }
  if (m.length > 1 && follows(m[m.length - 1], m[0])) { const l = m.pop(); m[0].a = l.a; m[0].v0 = l.v0; }
  if (m.length < 2 && (!m.length || m[0].line)) return null;
  const nodes = m.map(e => node(verts[e.v0].x, verts[e.v0].y));
  m.forEach((e, i) => {
    if (e.line) return;
    let c = sliceC(src[e.src].c, Math.min(e.a, e.b), Math.max(e.a, e.b));
    if (e.a > e.b) c = [...c].reverse();
    nodes[i].ho = c[1]; nodes[(i + 1) % nodes.length].hi = c[2];
  });
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i];
    if (!n.hi || !n.ho) continue;
    const a = { x: n.hi.x - n.x, y: n.hi.y - n.y }, b = { x: n.ho.x - n.x, y: n.ho.y - n.y };
    if ((a.x * b.x + a.y * b.y) / (Math.hypot(a.x, a.y) * Math.hypot(b.x, b.y) || 1) < -.9999) n.t = 's';
  }
  return { closed: true, nodes };
}

/** Closed area covered by a stroke. */
export function strokeOutline(subs, width, { join = 'miter', cap = 'butt', miter = 4 } = {}) {
  const r = width / 2, parts = [];
  if (!(r > 0)) return [];
  const put = nodes => { const s = [{ closed: true, nodes }]; parts.push(...(signedArea(s) < 0 ? reversePath(s) : s)); };
  const off = (p, d, k) => pt(p.x - d.y * k, p.y + d.x * k);
  const arc = (o, a, sweep) => { // nodes along an arc, with handles
    const n = Math.max(1, Math.ceil(Math.abs(sweep) / (Math.PI / 2) - 1e-9)), st = sweep / n, h = 4 / 3 * Math.tan(st / 4) * r, res = [];
    for (let i = 0; i <= n; i++) {
      const u = a + i * st, x = Math.cos(u), y = Math.sin(u), px = o.x + r * x, py = o.y + r * y;
      res.push(node(px, py, i ? pt(px + h * y, py - h * x) : null, i < n ? pt(px - h * y, py + h * x) : null));
    }
    return res;
  };
  for (const s of subs) {
    const cs = [];
    for (let i = 0; i < segCount(s); i++) { const c = segAt(s, i); if (!(straight(c) && dist(c[0], c[3]) < 1e-9)) cs.push(c.map(p => pt(p.x, p.y))); }
    if (!cs.length) {
      if (cap === 'round') { const a = arc(s.nodes[0], 0, 2 * Math.PI), l = a.pop(); a[0].hi = l.hi; put(a); }
      continue;
    }
    const body = c => {
      const a = tangentC(c, 0), b = tangentC(c, 1), line = straight(c);
      const bend = line ? 0 : Math.acos(Math.min(1, Math.max(-1, a.x * b.x + a.y * b.y)));
      const poly = line ? 0 : dist(c[0], c[1]) + dist(c[1], c[2]) + dist(c[2], c[3]);
      if (bend > .5 || (poly > dist(c[0], c[3]) * 1.05 && poly > r * 1e-3)) { const [x, y] = splitC(c, .5); body(x); body(y); return; }
      const side = k => {
        const p = off(c[0], a, k), q = off(c[3], b, k);
        if (line) return [node(p.x, p.y), node(q.x, q.y)];
        const f = dist(p, q) / dist(c[0], c[3]);
        const sgn = (q.x - p.x) * (c[3].x - c[0].x) + (q.y - p.y) * (c[3].y - c[0].y) < 0 ? -1 : 1;
        const l1 = dist(c[0], c[1]) * f * sgn, l2 = dist(c[2], c[3]) * f * sgn;
        return [node(p.x, p.y, null, pt(p.x + a.x * l1, p.y + a.y * l1)), node(q.x, q.y, pt(q.x - b.x * l2, q.y - b.y * l2))];
      };
      const L = side(r), R = side(-r);
      put([L[0], L[1], node(R[1].x, R[1].y, null, R[1].hi), node(R[0].x, R[0].y, R[0].ho)]);
    };
    cs.forEach(body);
    const corner = (c, d) => {
      const a = tangentC(c, 1), b = tangentC(d, 0), o = c[3], cr = a.x * b.y - a.y * b.x, dt = a.x * b.x + a.y * b.y, th = Math.atan2(cr, dt);
      if (Math.abs(th) < 1e-4) return;
      const k = th > 0 ? -r : r, p = off(o, a, k), q = off(o, b, k), nodes = [node(o.x, o.y)];
      if (join === 'round') nodes.push(...arc(o, Math.atan2(p.y - o.y, p.x - o.x), th));
      else {
        nodes.push(node(p.x, p.y));
        const half = Math.cos(th / 2);
        if (join !== 'bevel' && half > 1e-6 && 1 / half <= miter) { const l = r * Math.tan(Math.abs(th) / 2); nodes.push(node(p.x + a.x * l, p.y + a.y * l)); }
        nodes.push(node(q.x, q.y));
      }
      put(nodes);
    };
    for (let i = 1; i < cs.length; i++) corner(cs[i - 1], cs[i]);
    if (s.closed) corner(cs[cs.length - 1], cs[0]);
    else if (cap !== 'butt') {
      const end = (o, d) => { // d points away from the stroke
        const p = off(o, d, r), q = off(o, d, -r);
        if (cap === 'round') put(arc(o, Math.atan2(q.y - o.y, q.x - o.x), Math.PI));
        else put([node(p.x, p.y), node(p.x + d.x * r, p.y + d.y * r), node(q.x + d.x * r, q.y + d.y * r), node(q.x, q.y)]);
      };
      const a = tangentC(cs[0], 0);
      end(cs[0][0], pt(-a.x, -a.y)); end(cs[cs.length - 1][3], tangentC(cs[cs.length - 1], 1));
    }
  }
  return booleanOp(parts, [], 'union');
}

/** Grow (r > 0) or shrink (r < 0) a closed path. */
export function offsetPath(subs, r, rule = 'nonzero') {
  const closed = subs.map(s => ({ ...s, closed: true })), band = strokeOutline(closed, Math.abs(r) * 2, { join: 'round' });
  return booleanOp(closed, band, r > 0 ? 'union' : 'difference', rule, 'nonzero');
}

/** Group a path's outlines into separate pieces, keeping holes with the shape that contains them. */
export function splitShapes(subs) {
  const info = subs.map(s => ({ s, a: Math.abs(signedArea([s])), box: pathBox([s]) })).sort((p, q) => q.a - p.a);
  const within = (p, q) => { // is outline p inside outline q?
    const list = []; segments([q.s], 0, list, []);
    const n = p.s.nodes[0], c = segAt({ closed: true, nodes: p.s.nodes }, 0), m = evalC(c, .37);
    return touch(p.box, q.box, 0) && winding(list, m) !== 0 && winding(list, lerp(m, n, .3)) !== 0;
  };
  const groups = [];
  info.forEach((p, i) => {
    const parents = info.slice(0, i).filter(q => within(p, q));
    p.depth = parents.length;
    if (p.depth % 2) { const own = parents.filter(q => q.depth === p.depth - 1).pop(); (own?.group || groups[0]).push(p.s); }
    else { p.group = [p.s]; groups.push(p.group); }
  });
  return groups;
}
