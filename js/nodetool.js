// Node tool: edit path nodes, handles and segments, and the handles of parametric shapes.
import * as G from './geom.js';
import * as S from './svg.js';
import * as C from './commands.js';
import { ed, say, emit, commit, select, pick, k, toScreen, snap, snapStart, snapEnd, draw, O, screenPath, screenBox, objects } from './editor.js';
import { shapeHandles, drawShapeHandles } from './tools.js';

const editable = e => S.isShape(e) && !S.sodi(e, 'type') && ['path', 'line', 'polyline', 'polygon'].includes(e.localName);
const far = (a, e) => Math.hypot(e.clientX - a.clientX, e.clientY - a.clientY) > 3;

export const nodeTool = {
  cursor: 'default', hint: 'Drag nodes, handles or segments. Double-click a segment to add a node. Delete removes nodes and keeps the shape.',
  items: [], on: new Set(), own: false,
  activate() { this.on.clear(); this.load(); },
  /** Re-read the selected paths, unless this tool made the change itself. */
  load() {
    if (this.own) return;
    this.items = ed.sel.flatMap(S.leaves).filter(editable).map(e => ({ e, M: S.toRoot(e, ed.root), subs: S.getPath(e) }));
    this.on = new Set(); draw();
  },
  all() { return this.items.flatMap(it => it.subs.flatMap((s, si) => s.nodes.map((n, i) => ({ it, s, si, n, i })))); },
  picked() { return this.all().filter(o => this.on.has(o.n)); },
  write(it) {
    if (it.e.localName !== 'path') { const p = C.asPath(it.e, it.subs); ed.doc.sel = ed.sel.map(x => x === it.e ? p : x); it.e = p; } else S.setPath(it.e, it.subs);
  },
  save(label, merge) {
    this.own = true;
    for (const it of [...this.items]) {
      it.subs = it.subs.filter(s => s.nodes.length > 1);
      if (it.subs.length) this.write(it); else { it.e.remove(); this.items.splice(this.items.indexOf(it), 1); }
    }
    const live = new Set(this.all().map(o => o.n)); this.on = new Set([...this.on].filter(n => live.has(n)));
    commit(label, merge); emit('selection'); emit('nodes'); this.own = false; draw();
  },
  autos(s) { s.nodes.forEach((n, i) => { if (n.t === 'a') G.autoHandles(s, i); }); },
  setHandle(n, side, p) {
    const other = side === 'hi' ? 'ho' : 'hi';
    n[side] = p;
    if (n.t === 'a') n.t = 's';
    if (!n[other] || n.t === 'c') return;
    const l = G.dist(n, p) || 1e-9, m = n.t === 'z' ? l : G.dist(n, n[other]);
    n[other] = G.pt(n.x - (p.x - n.x) / l * m, n.y - (p.y - n.y) / l * m);
  },
  nearest(p) {
    let best = null;
    for (const it of this.items) { const r = G.nearestOnPath(it.subs, G.apply(G.inv(it.M), p)); if (!r) continue; const d = G.dist(G.apply(it.M, r.p), p) * k(); if (d < 7 && (!best || d < best.px)) best = { ...r, it, px: d }; }
    return best;
  },
  down(e, p) {
    const h = e.target.h, a = this.a = { e, p };
    snapStart(ed.sel);
    if (h?.kind === 'shape') { a.mode = 'shape'; a.grab = shapeHandles(h.e)[h.i]; a.inv = G.inv(S.toRoot(h.e, ed.root)); return; }
    if (h?.kind === 'handle') { Object.assign(a, { mode: 'handle', ...h }); return; }
    if (h?.kind === 'node') {
      if (e.shiftKey) { if (e.ctrlKey) return; a.toggle = h.n; } else if (!this.on.has(h.n)) { this.on = new Set([h.n]); emit('nodes'); }
      Object.assign(a, { mode: 'node', n: h.n, it: h.it }); draw(); return;
    }
    const near = this.nearest(p);
    if (near) { Object.assign(a, { mode: 'seg', near }); return; }
    a.mode = 'band'; a.hit = pick(e.clientX, e.clientY, { deep: e.ctrlKey });
  },
  move(e, p) {
    const a = this.a;
    if (!a) return;
    if (!a.moved) {
      if (!far(a.e, e)) return;
      a.moved = true;
      if (a.mode === 'node') {
        if (a.toggle) { this.on.add(a.toggle); a.toggle = null; }
        a.start = this.picked().map(o => ({ ...o, was: { ...o.n } }));
        a.from = G.apply(a.it.M, a.n);
      }
      if (a.mode === 'seg') { const { it, si, i } = a.near, s = it.subs[si], n0 = s.nodes[i], n1 = s.nodes[(i + 1) % s.nodes.length], c = G.isLineSeg(s, i) ? [n0, G.lerp(n0, n1, 1 / 3), G.lerp(n0, n1, 2 / 3), n1] : G.segAt(s, i); if (G.isLineSeg(s, i)) { a.near.t = Math.max(.1, Math.min(.9, G.nearestC(c, a.near.p).t)); } a.curve = c.map(q => G.pt(q.x, q.y)); a.n0 = n0; a.n1 = n1; }
    }
    const ctrl = e.ctrlKey || e.metaKey;
    if (a.mode === 'shape') { a.grab.set(G.apply(a.inv, snap(p)), e); emit('live'); draw(); return; }
    if (a.mode === 'band') { a.q = p; draw(); return; }
    if (a.mode === 'node') {
      let q = snap(G.pt(a.from.x + p.x - a.p.x, a.from.y + p.y - a.p.y));
      if (ctrl) Math.abs(q.x - a.from.x) > Math.abs(q.y - a.from.y) ? q.y = a.from.y : q.x = a.from.x;
      const dx = q.x - a.from.x, dy = q.y - a.from.y;
      for (const o of a.start) {
        const m = G.inv({ ...o.it.M, e: 0, f: 0 }), d = G.apply(m, G.pt(dx, dy)), mv = r => r && G.pt(r.x + d.x, r.y + d.y);
        Object.assign(o.n, mv(o.was), { hi: mv(o.was.hi), ho: mv(o.was.ho) });
      }
      for (const it of new Set(a.start.map(o => o.it))) { it.subs.forEach(s => this.autos(s)); this.write(it); }
    } else if (a.mode === 'handle') {
      const inv = G.inv(a.it.M), o = G.apply(a.it.M, a.n), q = ctrl ? G.snapAngle(o, p) : snap(p);
      this.setHandle(a.n, a.side, G.apply(inv, q)); this.write(a.it);
    } else if (a.mode === 'seg') {
      const { it, t } = a.near, m = G.inv({ ...it.M, e: 0, f: 0 }), d = G.apply(m, G.pt(p.x - a.p.x, p.y - a.p.y)), c = a.curve;
      const T = Math.max(.05, Math.min(.95, t)), w = T <= 1 / 6 ? 0 : T <= .5 ? ((6 * T - 1) / 2) ** 3 / 2 : T <= 5 / 6 ? (1 - ((6 * (1 - T) - 1) / 2) ** 3) / 2 + .5 : 1;
      const f1 = (1 - w) / (3 * T * (1 - T) ** 2), f2 = w / (3 * T * T * (1 - T));
      this.setHandle(a.n0, 'ho', G.pt(c[1].x + d.x * f1, c[1].y + d.y * f1)); this.setHandle(a.n1, 'hi', G.pt(c[2].x + d.x * f2, c[2].y + d.y * f2));
      this.write(it);
    }
    emit('nodes'); draw();
  },
  up(e) {
    const a = this.a;
    this.a = null; snapEnd();
    if (!a) return;
    if (a.moved) {
      if (a.mode === 'band') {
        const r = G.boxOf([a.p, a.q]), hit = this.all().filter(o => { const q = G.apply(o.it.M, o.n); return q.x >= r.x && q.x <= r.x + r.w && q.y >= r.y && q.y <= r.y + r.h; }).map(o => o.n);
        if (!this.items.length) { select(objects().filter(o => { const b = S.bbox(o, ed.root); return b && b.x >= r.x && b.y >= r.y && b.x + b.w <= r.x + r.w && b.y + b.h <= r.y + r.h; })); return; }
        this.on = new Set(e.shiftKey ? [...this.on, ...hit] : hit); emit('nodes');
      } else if (a.mode === 'shape') { this.own = true; commit('Edit shape'); emit('selection'); this.own = false; }
      else this.save({ node: 'Move nodes', handle: 'Move node handle', seg: 'Bend segment' }[a.mode]);
    } else if (a.toggle) { this.on.has(a.toggle) ? this.on.delete(a.toggle) : this.on.add(a.toggle); emit('nodes'); }
    else if (a.mode === 'node') {
      if (e.ctrlKey && this.was === a.n) { const c = ['c', 's', 'z', 'a']; this.setType(c[(c.indexOf(a.n.t) + 1) % 4]); }
      this.on = new Set([a.n]); this.was = a.n; emit('nodes');
    } else if (a.mode === 'handle' && (e.ctrlKey || e.metaKey)) { a.n[a.side] = null; if (a.n.t !== 'c') a.n.t = 'c'; this.save('Retract handle'); }
    else if (a.mode === 'seg') {
      const { it, si, i } = a.near;
      if (e.ctrlKey && e.altKey) this.addAt(a.near);
      else { const s = it.subs[si], two = [s.nodes[i], s.nodes[(i + 1) % s.nodes.length]]; this.on = new Set(e.shiftKey ? [...this.on, ...two] : two); emit('nodes'); }
    } else if (a.mode === 'band') { if (a.hit && !ed.sel.includes(a.hit)) select(e.shiftKey ? [...ed.sel, a.hit] : [a.hit]); else if (!a.hit) { if (this.on.size) { this.on.clear(); emit('nodes'); } else select([]); } }
    draw();
  },
  dbl(e, p) { const n = this.nearest(p); if (n && !(e.target.h?.kind === 'node')) this.addAt(n); },
  addAt({ it, si, i, t }) { const m = G.insertNode(it.subs[si], i, t); this.on = new Set([m]); this.save('Add node'); },

  // ----- operations on the picked nodes -----
  setType(t) {
    const l = this.picked();
    if (!l.length) return say('Select some nodes first.');
    for (const { s, n, i } of l) {
      n.t = t;
      if (t === 'c') continue;
      if (t === 'a') { G.autoHandles(s, i); continue; }
      const len = s.nodes.length, a = s.closed || i ? s.nodes[(i - 1 + len) % len] : null, b = s.closed || i < len - 1 ? s.nodes[(i + 1) % len] : null;
      if (!a || !b) continue;
      const keep = { hi: n.hi, ho: n.ho };
      if (!n.hi && !n.ho) G.autoHandles(s, i);
      else {
        const p = keep.hi || a, q = keep.ho || b, lp = G.dist(n, p) || 1, lq = G.dist(n, q) || 1, dx = (q.x - n.x) / lq - (p.x - n.x) / lp, dy = (q.y - n.y) / lq - (p.y - n.y) / lp, d = Math.hypot(dx, dy) || 1;
        let h = keep.hi ? lp : lp / 3, o = keep.ho ? lq : lq / 3;
        if (t === 'z') h = o = (h + o) / 2;
        n.hi = G.pt(n.x - dx / d * h, n.y - dy / d * h); n.ho = G.pt(n.x + dx / d * o, n.y + dy / d * o);
      }
    }
    this.save('Change node type');
  },
  /** Segments whose two ends are both picked: [{s, i}]. */
  segments() { return this.items.flatMap(it => it.subs.flatMap(s => Array.from({ length: G.segCount(s) }, (_, i) => ({ it, s, i })))).filter(({ s, i }) => this.on.has(s.nodes[i]) && this.on.has(s.nodes[(i + 1) % s.nodes.length])); },
  insert() {
    const l = this.segments();
    if (!l.length) return say('Select two neighbouring nodes to add one between them.');
    for (const { s, i } of l.reverse()) this.on.add(G.insertNode(s, i, .5));
    this.save('Add nodes');
  },
  remove(keepShape = true) {
    const l = this.picked();
    if (!l.length) return false;
    for (const { it } of new Map(l.map(o => [o.it, o])).values()) for (const s of it.subs) {
      const dead = n => this.on.has(n), N = s.nodes;
      if (!N.some(dead)) continue;
      if (N.every(dead)) { s.nodes = []; continue; }
      if (s.closed) while (dead(N[0])) N.push(N.shift()); // start on a survivor
      const out = [], len = N.length, last = G.segCount(s);
      for (let i = 0; i < len; i++) {
        if (dead(N[i])) continue;
        out.push(N[i]);
        let j = i + 1;
        while (j < len && dead(N[j])) j++;
        if (j === i + 1) continue;
        const end = j < len ? N[j] : s.closed ? N[0] : null;
        if (!end) { N[i].ho = null; break; }
        const segs = []; for (let q = i; q < j && q < last; q++) segs.push(q);
        if (segs.every(q => G.isLineSeg(s, q))) continue;
        if (keepShape && end !== N[i]) {
          const pts = segs.flatMap(q => { const c = G.segAt(s, q); return Array.from({ length: 16 }, (_, u) => G.evalC(c, u / 16)); }); pts.push(G.pt(end.x, end.y));
          const f = G.fitCurve(pts, 1e9); N[i].ho = f[0].ho; end.hi = f[1].hi;
          for (const q of [N[i], end]) if (q.t !== 'c') q.t = 'c';
        }
      }
      if (!s.closed && dead(N[0])) out[0].hi = null;
      s.nodes = out;
    }
    this.save('Delete nodes');
    return true;
  },
  breakAt() {
    const l = this.picked();
    if (!l.length) return say('Select a node to break the path at.');
    for (const { it, n } of l) {
      const si = it.subs.findIndex(s => s.nodes.includes(n)), s = it.subs[si], i = s.nodes.indexOf(n), twin = { ...n, hi: null, t: 'c' };
      if (s.closed) { const N = [...s.nodes.slice(i + 1), ...s.nodes.slice(0, i)]; it.subs[si] = { closed: false, nodes: [twin, ...N, n] }; }
      else if (i > 0 && i < s.nodes.length - 1) it.subs.splice(si, 1, { closed: false, nodes: s.nodes.slice(0, i + 1) }, { closed: false, nodes: [twin, ...s.nodes.slice(i + 1)] });
      else continue;
      n.ho = null; n.t = 'c';
    }
    this.save('Break path at node');
  },
  join(segment) {
    const l = this.picked().filter(o => !o.s.closed && (o.i === 0 || o.i === o.s.nodes.length - 1));
    if (l.length !== 2 || l[0].it !== l[1].it) return say('Select two end nodes of the same path. Use Path > Combine first for separate paths.');
    const [a, b] = l, it = a.it;
    const merge = (p, q) => { const m = G.lerp(p, q, .5), sh = (h, o) => h && G.pt(h.x + m.x - o.x, h.y + m.y - o.y); return { ...G.node(m.x, m.y, sh(p.hi, p), sh(q.ho, q)) }; };
    let nd;
    if (a.s === b.s) {
      const N = a.s.nodes;
      if (N.length < 3 && !segment) return say('This path is too short to close.');
      a.s.closed = true;
      if (!segment) { const l = N.pop(); nd = merge(l, N[0]); N[0] = nd; }
    } else {
      const A = a.i ? a.s.nodes : G.reversePath([a.s])[0].nodes, B = b.i ? G.reversePath([b.s])[0].nodes : b.s.nodes;
      if (a.s.nodes.length === 1 || b.s.nodes.length === 1) return;
      const nodes = segment ? [...A, ...B] : [...A.slice(0, -1), nd = merge(A[A.length - 1], B[0]), ...B.slice(1)];
      it.subs = it.subs.filter(s => s !== a.s && s !== b.s); it.subs.push({ closed: false, nodes });
    }
    if (nd) this.on = new Set([nd]);
    this.save(segment ? 'Join with segment' : 'Join nodes');
  },
  deleteSegment() {
    const l = this.segments();
    if (l.length !== 1) return say('Select the two nodes of one segment.');
    const { it, s, i } = l[0], si = it.subs.indexOf(s), N = s.nodes;
    if (s.closed) it.subs[si] = { closed: false, nodes: [...N.slice(i + 1), ...N.slice(0, i + 1)] };
    else it.subs.splice(si, 1, { closed: false, nodes: N.slice(0, i + 1) }, { closed: false, nodes: N.slice(i + 1) });
    N[i].ho = null; N[(i + 1) % N.length].hi = null;
    this.save('Delete segment');
  },
  toLine() { const l = this.segments(); if (!l.length) return say('Select both ends of a segment.'); for (const { s, i } of l) { const a = s.nodes[i], b = s.nodes[(i + 1) % s.nodes.length]; a.ho = b.hi = null; a.t = b.t = 'c'; } this.save('Make segments straight'); },
  toCurve() { const l = this.segments(); if (!l.length) return say('Select both ends of a segment.'); for (const { s, i } of l) { const a = s.nodes[i], b = s.nodes[(i + 1) % s.nodes.length]; a.ho ||= G.lerp(a, b, 1 / 3); b.hi ||= G.lerp(a, b, 2 / 3); } this.save('Make segments curved'); },
  /** Position of the picked nodes in root units, and a setter for the toolbar. */
  where() { return G.boxOf(this.picked().map(o => G.apply(o.it.M, o.n))); },
  place(axis, v) { const b = this.where(); if (b) this.nudge(axis === 'x' ? v - b.x : 0, axis === 'y' ? v - b.y : 0, 'Move nodes'); },
  nudge(dx, dy, label, merge) {
    for (const o of this.picked()) { const d = G.apply(G.inv({ ...o.it.M, e: 0, f: 0 }), G.pt(dx, dy)), mv = r => r && G.pt(r.x + d.x, r.y + d.y); Object.assign(o.n, mv(o.n), { hi: mv(o.n.hi), ho: mv(o.n.ho) }); }
    this.items.forEach(it => it.subs.forEach(s => this.autos(s))); this.save(label, merge);
  },

  selectAll() { this.on = new Set(this.all().map(o => o.n)); emit('nodes'); draw(); return this.items.length > 0; },
  deleteSelected() { return this.remove(); },
  key(e) {
    if (e.key === 'Escape') { if (this.a?.moved) { this.cancel(); } else if (this.on.size) { this.on.clear(); emit('nodes'); draw(); } else select([]); return true; }
    if (e.key === 'Tab') { const l = this.all().map(o => o.n); if (l.length) { const i = l.findIndex(n => this.on.has(n)); this.on = new Set([l[(i + (e.shiftKey ? l.length - 1 : 1)) % l.length]]); emit('nodes'); draw(); } return true; }
    const v = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (v && this.on.size) { const s = (e.altKey ? 1 / k() : 2 / ed.doc.scale) * (e.shiftKey ? 10 : 1); this.nudge(v[0] * s, v[1] * s, 'Move nodes', 'nodenudge'); return true; }
    if (e.key === 'Insert') { this.insert(); return true; }
    if ((e.key === 'Delete' || e.key === 'Backspace') && (e.ctrlKey || e.altKey) && this.on.size) { e.altKey ? this.deleteSegment() : this.remove(false); return true; }
    if (e.shiftKey && !e.ctrlKey && !e.altKey) { const f = { C: () => this.setType('c'), S: () => this.setType('s'), Y: () => this.setType('z'), A: () => this.setType('a'), B: () => this.breakAt(), J: () => this.join(), L: () => this.toLine(), U: () => this.toCurve() }[e.key.toUpperCase()]; if (f && this.items.length) { f(); return true; } }
    return false;
  },
  cancel() { const l = this.a?.moved && this.a.mode !== 'band'; this.a = null; snapEnd(); if (l) emit('revert'); this.items = []; this.on.clear(); this.load(); },
  finish() { this.a = null; this.on.clear(); this.items = []; },

  draw() {
    const out = [], a = this.a;
    for (const e of ed.sel) if (!editable(e)) { if (S.isShape(e)) out.push(...drawShapeHandles(e)); else if (!S.isGroup(e)) { const b = S.bbox(e, ed.root); if (b) out.push(O('rect', screenBox(b), 'selbox')); } }
    const many = this.all().length > 1500;
    for (const it of this.items) {
      const at = q => toScreen(G.apply(it.M, q));
      out.push(O('path', { d: screenPath(it.subs, it.M) }, 'outline'));
      for (const s of it.subs) s.nodes.forEach((n, i) => {
        const N = s.nodes.length, near = this.on.has(n) || (i || s.closed) && this.on.has(s.nodes[(i - 1 + N) % N]) || (i < N - 1 || s.closed) && this.on.has(s.nodes[(i + 1) % N]);
        if (near) for (const side of ['hi', 'ho']) if (n[side]) {
          const p = at(n), q = at(n[side]), c = O('circle', { cx: q.x, cy: q.y, r: 4 }, 'knob lever-end'); c.h = { kind: 'handle', it, n, side };
          out.push(O('line', { x1: p.x, y1: p.y, x2: q.x, y2: q.y }, 'lever'), c);
        }
      });
      if (!many || this.on.size) for (const s of it.subs) for (const n of s.nodes) {
        if (many && !this.on.has(n)) continue;
        const p = at(n), r = this.on.has(n) ? 5 : 4, cls = 'node' + (this.on.has(n) ? ' on' : '');
        const m = n.t === 'c' ? O('path', { d: `M${p.x} ${p.y - r - 1}l${r + 1} ${r + 1}-${r + 1} ${r + 1}-${r + 1}-${r + 1}z` }, cls) : n.t === 'a' ? O('circle', { cx: p.x, cy: p.y, r }, cls) : O('rect', { x: p.x - r, y: p.y - r, width: 2 * r, height: 2 * r }, cls);
        m.h = { kind: 'node', it, n }; out.push(m);
      }
    }
    if (a?.mode === 'band' && a.q) out.push(O('rect', screenBox(G.boxOf([a.p, a.q])), 'rubber'));
    return out;
  },
};
