// Drawing tools except node editing, text and gradients. A tool is an object with optional methods:
// down/move/up/hover(event, point), dbl, key, draw() → overlay elements, finish() and cancel().
import * as G from './geom.js';
import * as S from './svg.js';
import * as P from './paint.js';
import * as C from './commands.js';
import { booleanOp, strokeOutline } from './boolean.js';
import { ed, say, emit, commit, select, objects, pick, selBox, k, toScreen, eventPoint, zoomTo, fitBox, viewport, snap, snapStart, snapDelta, snapEnd, draw, O, screenPath, screenBox, create, canDraw, shapeStyle, lineStyle, strokeWidth, show, toUnit, fromUnit, view } from './editor.js';

export const opts = {
  star: { polygon: false, sides: 5, ratio: .5, rounded: 0 }, spiral: { revolution: 3, expansion: 1, t0: 0 }, rect: { rx: 0, ry: 0 },
  pencil: { smooth: 20 }, calligraphy: { width: 15, angle: 30, thin: 20, fixation: 90 }, eraser: { mode: 'delete', width: 10 },
};
const MOVED = 3; // screen pixels before a press counts as a drag
const far = (a, e) => Math.hypot(e.clientX - a.clientX, e.clientY - a.clientY) > MOVED;
const flat = subs => G.pathString(subs);
const boxFrom = (a, b) => G.boxOf([a, b]);
const square = (x, y, cls, size = 8) => O('rect', { x: x - size / 2, y: y - size / 2, width: size, height: size }, cls);
const rubber = b => O('rect', screenBox(b), 'rubber');
const inside = (b, r) => b && b.x >= r.x && b.y >= r.y && b.x + b.w <= r.x + r.w && b.y + b.h <= r.y + r.h;
const labelAt = (p, text) => O('text', { x: p.x, y: p.y }, 'measure').appendChild(document.createTextNode(text)).parentNode;

// ---------- selector ----------
const HANDLES = { nw: [0, 0], n: [.5, 0], ne: [1, 0], e: [1, .5], se: [1, 1], s: [.5, 1], sw: [0, 1], w: [0, .5] };
const ANGLE = { nw: 45, se: 45, ne: -45, sw: -45, n: 90, s: 90, e: 0, w: 0 };
const SCALE_ICON = 'M-8 0l5-4.5v3h6v-3l5 4.5-5 4.5v-3h-6v3z', TURN_ICON = 'M-7 3a8 8 0 0 1 14 0l2.5-1.5-1 6-5.5-2 2-1.2a5.5 5.5 0 0 0-10 0l2 1.2-5.5 2-1-6z';
const TURN = { nw: -45, ne: 45, se: 135, sw: -135 };
const selector = {
  cursor: 'default', hint: 'Click to select. Shift+click adds, Alt+click selects under, drag on empty canvas selects an area.',
  down(e, p) {
    const h = e.target.h;
    this.a = { e, p, moved: false };
    if (h && ed.sel.length) { Object.assign(this.a, { mode: h.kind, h: h.id, box: selBox(), start: C.begin(ed.sel), pivot: C.pivot() }); snapStart(ed.sel); return; }
    const hit = pick(e.clientX, e.clientY, { deep: e.ctrlKey || e.metaKey });
    this.a.hit = hit;
    this.a.mode = e.altKey && ed.sel.length ? 'maybeMove' : hit && !e.shiftKey ? 'maybeMove' : 'band';
  },
  move(e, p) {
    const a = this.a;
    if (!a) return;
    if (!a.moved) {
      if (!far(a.e, e)) return;
      a.moved = true;
      if (a.mode === 'maybeMove') {
        if (!a.e.altKey && !ed.sel.includes(a.hit)) select([a.hit]);
        Object.assign(a, { mode: 'move', box: selBox(), start: C.begin(ed.sel) }); snapStart(ed.sel);
      }
    }
    a.q = p;
    if (a.mode === 'band') { draw(); return; }
    let m;
    const b = a.box;
    if (a.mode === 'move') {
      let dx = p.x - a.p.x, dy = p.y - a.p.y;
      if (e.ctrlKey || e.metaKey) Math.abs(dx) > Math.abs(dy) ? dy = 0 : dx = 0;
      if (b && !e.shiftKey) {
        const c = G.pt(b.x + dx, b.y + dy), d = snapDelta([c, G.pt(c.x + b.w / 2, c.y + b.h / 2), G.pt(c.x + b.w, c.y + b.h), G.pt(c.x + b.w, c.y), G.pt(c.x, c.y + b.h)], dy === 0 && e.ctrlKey ? 'x' : dx === 0 && e.ctrlKey ? 'y' : 'xy');
        dx += d.x; dy += d.y;
      }
      m = G.translate(dx, dy); say(`Move by ${show(dx)}, ${show(dy)} ${ed.prefs.unit}`);
    } else if (a.mode === 'center') { ed.pivot = snap(p); draw(); return; }
    else if (a.mode === 'scale') {
      const [hx, hy] = HANDLES[a.h], H = G.pt(b.x + b.w * hx, b.y + b.h * hy), A = e.shiftKey ? a.pivot : G.pt(b.x + b.w * (1 - hx), b.y + b.h * (1 - hy));
      let q = G.pt(H.x + p.x - a.p.x, H.y + p.y - a.p.y);
      const d = snapDelta([q], (hx !== .5 ? 'x' : '') + (hy !== .5 ? 'y' : '')); q = G.pt(q.x + d.x, q.y + d.y);
      let sx = hx !== .5 && H.x !== A.x ? (q.x - A.x) / (H.x - A.x) : 1, sy = hy !== .5 && H.y !== A.y ? (q.y - A.y) / (H.y - A.y) : 1;
      if (e.ctrlKey || e.metaKey || ed.prefs.lockRatio) { const s = hx === .5 ? sy : hy === .5 ? sx : Math.abs(sx) > Math.abs(sy) ? sx : sy; sx = hx === .5 ? Math.abs(s) : Math.sign(sx || 1) * Math.abs(s); sy = hy === .5 ? Math.abs(s) : Math.sign(sy || 1) * Math.abs(s); }
      const min = (v, w) => w && Math.abs(v * w * k()) < .5 ? Math.sign(v || 1) * .5 / (w * k()) : v;
      sx = min(sx, b.w); sy = min(sy, b.h);
      m = G.scaling(sx, sy, A); say(`Scale to ${G.num(sx * 100, 1)}% × ${G.num(sy * 100, 1)}%`);
    } else if (a.mode === 'rotate') {
      const c = a.pivot;
      let d = (Math.atan2(p.y - c.y, p.x - c.x) - Math.atan2(a.p.y - c.y, a.p.x - c.x)) * 180 / Math.PI;
      if (e.ctrlKey || e.metaKey) d = Math.round(d / 15) * 15;
      m = G.rotation(d, c); say(`Rotate by ${G.num(-((d + 540) % 360 - 180), 2)}°`);
    } else if (a.mode === 'skew') {
      const hor = a.h === 'n' || a.h === 's', c = e.shiftKey ? a.pivot : G.pt(b.x + b.w * (1 - HANDLES[a.h][0]), b.y + b.h * (1 - HANDLES[a.h][1]));
      let ang = hor ? Math.atan2(p.x - a.p.x, a.p.y - c.y) : Math.atan2(p.y - a.p.y, a.p.x - c.x);
      ang = ang * 180 / Math.PI; if (ang > 90) ang -= 180; if (ang < -90) ang += 180;
      if (e.ctrlKey || e.metaKey) ang = Math.round(ang / 15) * 15;
      ang = Math.max(-85, Math.min(85, ang));
      m = hor ? G.skewing(ang, 0, c) : G.skewing(0, ang, c); say(`Skew by ${G.num(ang, 2)}°`);
    }
    a.m = m; C.drag(a.start, m); draw(); emit('live');
  },
  up(e) {
    const a = this.a;
    this.a = null;
    if (!a) return;
    snapEnd();
    if (!a.moved) {
      if (a.start) { draw(); return; }
      const add = e.shiftKey;
      let hit = a.hit;
      if (e.altKey) { hit = pick(e.clientX, e.clientY, { below: ed.sel[ed.sel.length - 1] }) || hit; }
      if (add) { if (hit) select(ed.sel.includes(hit) ? ed.sel.filter(x => x !== hit) : [...ed.sel, hit]); }
      else if (hit && ed.sel.includes(hit) && !e.altKey) { ed.spin = !ed.spin; draw(); }
      else select(hit ? [hit] : []);
      this.describe();
      return;
    }
    if (a.mode === 'band') {
      const r = boxFrom(a.p, a.q), found = objects().filter(o => inside(S.bbox(o, ed.root), r));
      select(e.shiftKey ? [...ed.sel, ...found] : found); this.describe();
    } else if (a.mode === 'center') draw();
    else if (a.m) {
      if (a.mode !== 'move' && ed.pivot) ed.pivot = G.apply(a.m, ed.pivot); else if (ed.pivot) ed.pivot = G.apply(a.m, ed.pivot);
      C.finish(a.start, { move: 'Move', scale: 'Scale', rotate: 'Rotate', skew: 'Skew' }[a.mode]);
    }
  },
  describe() {
    const n = ed.sel.length;
    if (!n) return say(ed.doc.entered ? 'Nothing selected. You are inside a group; press Esc to leave it.' : this.hint);
    const names = { g: 'Group', use: 'Clone', rect: 'Rectangle', ellipse: 'Ellipse', circle: 'Circle', path: 'Path', text: 'Text', image: 'Image' }, e = ed.sel[0], t = S.sodi(e, 'type');
    say(n > 1 ? `${n} objects selected. Click again for rotate and skew handles.` : `${t ? t[0].toUpperCase() + t.slice(1) : names[e.localName] || e.localName}${e.localName === 'g' ? ` of ${S.kids(e).length} objects; double-click to enter` : ''}. Click again for rotate and skew handles.`);
  },
  dbl(e) {
    const hit = pick(e.clientX, e.clientY);
    if (!hit) { if (ed.doc.entered) { const g = ed.doc.entered, p = g.parentElement; ed.doc.entered = p !== ed.root && S.isGroup(p) ? p : null; select([g]); } return; }
    if (S.isGroup(hit)) { ed.doc.entered = hit; const inner = pick(e.clientX, e.clientY); select(inner ? [inner] : []); say('Entered group. Press Esc or double-click empty canvas to leave.'); return; }
    select([hit]);
    const type = S.sodi(hit, 'type');
    emit('settool', hit.localName === 'text' ? 'text' : { star: 'star', spiral: 'spiral' }[type] || { rect: 'rect', circle: 'ellipse', ellipse: 'ellipse' }[hit.localName] || 'node');
    if (hit.localName === 'text') ed.tool.edit?.(hit, e);
  },
  key(e) {
    if (e.key === 'Escape') { if (this.a) return this.cancel(), true; if (ed.sel.length) select([]); else if (ed.doc.entered) { const g = ed.doc.entered; ed.doc.entered = null; select([g]); } return true; }
    if (e.key === 'Tab') { const l = objects(), i = l.indexOf(ed.sel[0]); if (l.length) select([l[(i + (e.shiftKey ? -1 + l.length : 1) + (i < 0 && e.shiftKey ? 1 : 0)) % l.length]]); return true; }
    const v = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (v && !e.ctrlKey) { const s = (e.altKey ? 1 / k() : 2 / ed.doc.scale) * (e.shiftKey ? 10 : 1); C.transform(G.translate(v[0] * s, v[1] * s), 'Move with arrow keys', ed.sel, 'nudge'); return true; }
    const turn = { '[': -15, ']': 15 }[e.key], size = { '<': -1, ',': -1, '>': 1, '.': 1 }[e.key];
    if (turn && !e.ctrlKey && ed.sel.length) { C.transform(G.rotation(turn, C.pivot()), 'Rotate', ed.sel, 'turn'); return true; }
    if (size && !e.ctrlKey && ed.sel.length) { const b = selBox(), M = Math.max(b.w, b.h), f = Math.max(.05, (M + size * 4 / ed.doc.scale) / M); C.transform(G.scaling(f, f, C.pivot()), 'Scale', ed.sel, 'size'); return true; }
    return false;
  },
  cancel() { if (this.a?.start) { C.drag(this.a.start, G.I); for (const { e, L } of this.a.start) S.setLocal(e, L); } this.a = null; snapEnd(); draw(); },
  draw() {
    const out = [], a = this.a;
    if (a?.mode === 'band' && a.moved) out.push(rubber(boxFrom(a.p, a.q)));
    if (ed.doc.entered?.isConnected) { const b = S.bbox(ed.doc.entered, ed.root); if (b) out.push(O('rect', screenBox(b), 'entered')); }
    if (!ed.sel.length) return out;
    if (ed.sel.length <= 200) for (const e of ed.sel) { const b = S.bbox(e, ed.root); if (b) out.push(O('rect', screenBox(b), 'selbox')); }
    if (a?.moved && a.mode !== 'center') return out;
    const b = selBox();
    if (!b) return out;
    const s = screenBox(b), gap = 12;
    for (const [id, [x, y]] of Object.entries(HANDLES)) {
      const side = x === .5 || y === .5, X = s.x + s.width * x + (x - .5) * 2 * gap, Y = s.y + s.height * y + (y - .5) * 2 * gap;
      if (!ed.spin && ((x === .5 && !b.w && y !== .5 && !b.h) || (!b.w && y === .5) || (!b.h && x === .5))) continue;
      const g = O('g', { transform: `translate(${X} ${Y}) rotate(${ed.spin && !side ? TURN[id] : ANGLE[id] + (ed.spin ? 90 : 0)})` }, 'handle ' + (ed.spin ? side ? 'skew' : 'rotate' : id));
      g.append(O('rect', { x: -9, y: -9, width: 18, height: 18 }, 'hit'), O('path', { d: ed.spin && !side ? TURN_ICON : SCALE_ICON }));
      const h = { kind: ed.spin ? side ? 'skew' : 'rotate' : 'scale', id };
      for (const n of g.children) n.h = h;
      out.push(g);
    }
    if (ed.spin) {
      const c = toScreen(C.pivot()), g = O('g', { transform: `translate(${c.x} ${c.y})` }, 'handle center');
      g.append(O('rect', { x: -8, y: -8, width: 16, height: 16 }, 'hit'), O('path', { d: 'M-7 0H7M0-7V7M3 0A3 3 0 1 1-3 0A3 3 0 1 1 3 0' }));
      for (const n of g.children) n.h = { kind: 'center' };
      out.push(g);
    }
    return out;
  },
};

// ---------- parametric shapes (stored the way Inkscape stores them) ----------
export function readStar(e) { const n = q => +S.sodi(e, q) || 0; return { sides: n('sides') || 5, cx: n('cx'), cy: n('cy'), r1: n('r1'), r2: n('r2'), arg1: n('arg1'), arg2: n('arg2'), flat: S.ink(e, 'flatsided') === 'true', rounded: +S.ink(e, 'rounded') || 0 }; }
export function writeStar(e, s) {
  const n = G.num;
  return S.set(e, { 'sodipodi:type': 'star', 'inkscape:flatsided': String(!!s.flat), 'sodipodi:sides': s.sides, 'sodipodi:cx': n(s.cx), 'sodipodi:cy': n(s.cy), 'sodipodi:r1': n(s.r1), 'sodipodi:r2': n(s.r2), 'sodipodi:arg1': n(s.arg1), 'sodipodi:arg2': n(s.arg2), 'inkscape:rounded': n(s.rounded), 'inkscape:randomized': '0', d: flat(G.starPath(s)) });
}
export function readSpiral(e) { const n = (q, d = 0) => { const v = S.sodi(e, q); return v === null ? d : +v; }; return { cx: n('cx'), cy: n('cy'), expansion: n('expansion', 1), revolution: n('revolution', 3), radius: n('radius'), argument: n('argument'), t0: n('t0') }; }
export function writeSpiral(e, s) { const a = { 'sodipodi:type': 'spiral', d: flat(G.spiralPath(s)) }; for (const [q, v] of Object.entries(s)) a['sodipodi:' + q] = G.num(v); return S.set(e, a); }
/** Editing handles of a shape: [{p, set(point, event)}] in its own coordinates. */
export function shapeHandles(e) {
  const v = q => e[q].baseVal.value, n = G.num, type = S.sodi(e, 'type');
  if (type === 'star') {
    const s = readStar(e), at = (r, a) => G.pt(s.cx + r * Math.cos(a), s.cy + r * Math.sin(a)), polar = p => [Math.hypot(p.x - s.cx, p.y - s.cy), Math.atan2(p.y - s.cy, p.x - s.cx)];
    const h = [{ p: at(s.r1, s.arg1), set(p, ev) { const [r, a] = polar(p), d = ev.ctrlKey ? 0 : a - s.arg1; writeStar(e, { ...s, r1: r, r2: s.r2 * r / s.r1, arg1: s.arg1 + d, arg2: s.arg2 + d }); } }];
    if (!s.flat) h.push({ p: at(s.r2, s.arg2), set(p, ev) { const [r, a] = polar(p); writeStar(e, { ...s, r2: r, arg2: ev.ctrlKey ? s.arg1 + Math.PI / s.sides : a }); } });
    return h;
  }
  if (type === 'spiral') {
    const s = readSpiral(e), at = t => { const r = s.radius * t ** s.expansion, a = 2 * Math.PI * s.revolution * t + s.argument; return G.pt(s.cx + r * Math.cos(a), s.cy + r * Math.sin(a)); };
    return [{ p: at(1), set(p) { const a = Math.atan2(p.y - s.cy, p.x - s.cx) - 2 * Math.PI * s.revolution; writeSpiral(e, { ...s, radius: G.dist(p, G.pt(s.cx, s.cy)), argument: a % (2 * Math.PI) }); } },
      { p: at(s.t0), set(p) { writeSpiral(e, { ...s, t0: Math.min(.98, (G.dist(p, G.pt(s.cx, s.cy)) / s.radius) ** (1 / s.expansion)) }); } }];
  }
  if (e.localName === 'rect') {
    const x = v('x'), y = v('y'), w = v('width'), h = v('height'), rx = Math.min(v('rx') || v('ry'), w / 2), ry = Math.min(v('ry') || v('rx'), h / 2);
    return [{ p: G.pt(x, y), set(p) { const X = Math.min(p.x, x + w), Y = Math.min(p.y, y + h); S.set(e, { x: n(X), y: n(Y), width: n(x + w - X), height: n(y + h - Y) }); } },
      { p: G.pt(x + w, y + h), set(p) { S.set(e, { width: n(Math.max(0, p.x - x)), height: n(Math.max(0, p.y - y)) }); } },
      { round: true, p: G.pt(x + w - rx, y), set(p, ev) { const r = Math.min(w / 2, Math.max(0, x + w - p.x)); S.set(e, { rx: n(r) || null, ry: ev.ctrlKey || rx === ry ? n(Math.min(r, h / 2)) || null : n(ry) }); } },
      ...(!rx && !ry ? [] : [{ round: true, p: G.pt(x + w, y + ry), set(p, ev) { const r = Math.min(h / 2, Math.max(0, p.y - y)); S.set(e, { ry: n(r) || null, rx: ev.ctrlKey ? n(Math.min(r, w / 2)) || null : n(rx) || n(r) }); } }])];
  }
  if (e.localName === 'circle' || e.localName === 'ellipse') {
    const c = G.pt(v('cx'), v('cy')), circle = e.localName === 'circle', rx = v(circle ? 'r' : 'rx'), ry = v(circle ? 'r' : 'ry');
    const put = (a, b) => { let t = e; if (circle && a !== b) { t = S.el('ellipse'); for (const q of [...e.attributes]) if (q.name !== 'r') t.setAttributeNodeNS(q.cloneNode()); e.replaceWith(t); ed.doc.sel = ed.sel.map(q => q === e ? t : q); e = t; } S.set(t, t.localName === 'circle' ? { r: n(a) } : { rx: n(a), ry: n(b) }); };
    return [{ p: G.pt(c.x + rx, c.y), set(p, ev) { const r = Math.abs(p.x - c.x); put(r, ev.ctrlKey ? r : ry); } }, { p: G.pt(c.x, c.y - ry), set(p, ev) { const r = Math.abs(p.y - c.y); put(ev.ctrlKey ? r : rx, r); } }];
  }
  return [];
}
export function drawShapeHandles(e) {
  const M = S.toRoot(e, ed.root), subs = S.isShape(e) && S.getPath(e), out = subs?.length ? [O('path', { d: screenPath(subs, M) }, 'outline')] : [];
  shapeHandles(e).forEach((h, i) => {
    const s = toScreen(G.apply(M, h.p)), n = h.round ? O('circle', { cx: s.x, cy: s.y, r: 4.5 }, 'knob') : square(s.x, s.y, 'knob');
    n.h = { kind: 'shape', e, i }; out.push(n);
  });
  return out;
}

function shapeTool({ matches, make, name, hint }) {
  return {
    cursor: 'crosshair', hint,
    down(e, p) {
      const h = e.target.h;
      if (h?.kind === 'shape') { snapStart([h.e]); this.a = { h, e, grab: shapeHandles(h.e)[h.i], M: G.inv(S.toRoot(h.e, ed.root)) }; return; }
      if (!canDraw()) return;
      snapStart(); this.a = { e, p: snap(p) };
    },
    move(e, p) {
      const a = this.a;
      if (!a) return;
      if (a.h) { a.grab.set(G.apply(a.M, snap(p)), e); emit('live'); draw(); return; }
      if (!a.el) { if (!far(a.e, e)) return; select([]); }
      let q = snap(p), b = a.p;
      const info = make.drag ? null : (() => {
        let w = q.x - b.x, h = q.y - b.y;
        if (e.ctrlKey || e.metaKey) { const m = Math.max(Math.abs(w), Math.abs(h)); w = Math.sign(w || 1) * m; h = Math.sign(h || 1) * m; }
        return e.shiftKey ? { x: b.x - Math.abs(w), y: b.y - Math.abs(h), w: 2 * Math.abs(w), h: 2 * Math.abs(h) } : G.boxOf([b, G.pt(b.x + w, b.y + h)]);
      })();
      if (make.drag && (e.ctrlKey || e.metaKey)) q = G.snapAngle(b, q);
      if (!a.el) a.el = create(make.tag, {}, make.style?.() || shapeStyle());
      if (make.drag) make.drag(a.el, b, q); else make.box(a.el, info);
      const bb = S.bbox(a.el, ed.root); if (bb) say(`${name}: ${show(bb.w)} × ${show(bb.h)} ${ed.prefs.unit}`);
      draw();
    },
    up(e) {
      const a = this.a; this.a = null; snapEnd();
      if (!a) return;
      if (a.h) { commit(`Edit ${name.toLowerCase()}`); emit('selection'); return; }
      if (a.el) { const t = S.sodi(a.el, 'type') ? a.el : S.settle(a.el, G.I); select([t]); commit(`Create ${name.toLowerCase()}`); emit('selection'); }
      else { const hit = pick(e.clientX, e.clientY); select(hit ? [hit] : []); }
    },
    key(e) { if (e.key === 'Escape') { if (this.a) this.cancel(); else select([]); return true; } return false; },
    cancel() { if (this.a?.el) this.a.el.remove(); this.a = null; snapEnd(); draw(); },
    draw() { return ed.sel.length === 1 && matches(ed.sel[0]) ? drawShapeHandles(ed.sel[0]) : ed.sel.map(o => S.bbox(o, ed.root)).filter(Boolean).map(b => O('rect', screenBox(b), 'selbox')); },
  };
}
const n = G.num;
const rect = shapeTool({
  name: 'Rectangle', hint: 'Drag to create a rectangle. Ctrl makes a square, Shift draws from the centre. Drag the round handles to round the corners.',
  matches: e => e.localName === 'rect',
  make: { tag: 'rect', box: (e, b) => { const { rx, ry } = opts.rect; S.set(e, { x: n(b.x), y: n(b.y), width: n(b.w), height: n(b.h), rx: rx ? n(rx) : null, ry: ry ? n(ry) : null }); } },
});
const ellipse = shapeTool({
  name: 'Ellipse', hint: 'Drag to create an ellipse. Ctrl makes a circle, Shift draws from the centre.',
  matches: e => e.localName === 'ellipse' || e.localName === 'circle',
  make: { tag: 'ellipse', box: (e, b) => S.set(e, { cx: n(b.x + b.w / 2), cy: n(b.y + b.h / 2), rx: n(b.w / 2), ry: n(b.h / 2) }) },
});
const star = shapeTool({
  name: 'Star', hint: 'Drag from the centre to create a star or polygon. Ctrl snaps the angle. Set corners in the bar above.',
  matches: e => S.sodi(e, 'type') === 'star',
  make: { tag: 'path', drag: (e, c, q) => { const o = opts.star, r = G.dist(c, q), a = Math.atan2(q.y - c.y, q.x - c.x); writeStar(e, { sides: o.sides, cx: c.x, cy: c.y, r1: r, r2: r * (o.polygon ? Math.cos(Math.PI / o.sides) : o.ratio), arg1: a, arg2: a + Math.PI / o.sides, flat: o.polygon, rounded: o.rounded }); } },
});
const spiral = shapeTool({
  name: 'Spiral', hint: 'Drag from the centre to create a spiral. Drag its ends to resize or roll.',
  matches: e => S.sodi(e, 'type') === 'spiral',
  make: { tag: 'path', style: lineStyle, drag: (e, c, q) => { const o = opts.spiral, a = Math.atan2(q.y - c.y, q.x - c.x) - 2 * Math.PI * o.revolution; writeSpiral(e, { cx: c.x, cy: c.y, expansion: o.expansion, revolution: o.revolution, radius: G.dist(c, q), argument: a % (2 * Math.PI), t0: o.t0 }); } },
});

// ---------- pen ----------
/** Open end of a selected path near a client position, so drawing can continue from it. */
function endAt(p) {
  for (const e of ed.sel) {
    if (e.localName !== 'path' || S.sodi(e, 'type')) continue;
    const M = S.toRoot(e, ed.root), subs = G.mapPath(S.getPath(e), M);
    for (let i = 0; i < subs.length; i++) { const s = subs[i], a = s.nodes[0], b = s.nodes[s.nodes.length - 1]; if (s.closed) continue; if (G.dist(b, p) * k() < 8) return { e, M, subs, i }; if (G.dist(a, p) * k() < 8) { subs[i] = G.reversePath([s])[0]; return { e, M, subs, i }; } }
  }
  return null;
}
function placePath(nodes, closed, from, style, label) {
  let e;
  if (from) { from.subs[from.i] = { closed, nodes }; e = from.e; S.setPath(e, G.mapPath(from.subs, G.inv(from.M))); }
  else { e = create('path', {}, style); S.setPath(e, [{ closed, nodes }]); e = S.settle(e, G.I); }
  select([e]); commit(label);
  return e;
}
const pen = {
  cursor: 'crosshair', hint: 'Click for corners, drag for curves. Click the first node to close, Enter or double-click to finish, Backspace removes the last node.',
  nodes: null,
  down(e, p) {
    if (e.button === 2) { this.finish(); return; }
    if (!this.nodes) {
      if (!canDraw()) return;
      const from = endAt(p);
      snapStart();
      if (from) { this.from = from; this.nodes = G.clonePath([from.subs[from.i]])[0].nodes; this.base = this.nodes.length; this.drag = this.nodes[this.base - 1]; this.at = e; say('Continuing the selected path'); draw(); return; }
      this.from = null; this.base = 0; select([]); this.nodes = [];
    }
    const first = this.nodes[0], last = this.nodes[this.nodes.length - 1];
    if (this.nodes.length > 1 && G.dist(p, first) * k() < 8) { this.closing = true; this.drag = first; this.at = e; return; }
    let q = snap(p);
    if (last && (e.ctrlKey || e.metaKey)) q = G.snapAngle(last, q);
    if (last && G.dist(last, q) * k() < 2) return; // second press of a double-click
    const nd = G.node(q.x, q.y); this.nodes.push(nd); this.drag = nd; this.at = e; draw();
  },
  move(e, p) { this.hover(e, p); },
  hover(e, p) {
    if (!this.nodes) return;
    this.q = snap(p);
    const last = this.nodes[this.nodes.length - 1], d = this.drag;
    if ((e.ctrlKey || e.metaKey) && last) this.q = G.snapAngle(d || last, this.q);
    if (d && far(this.at, e)) {
      const back = G.pt(2 * d.x - this.q.x, 2 * d.y - this.q.y);
      if (this.closing) { d.hi = back; if (d.ho && !e.shiftKey) d.ho = { ...this.q }; }
      else { d.ho = { ...this.q }; if (!e.shiftKey && this.nodes.indexOf(d) >= this.base) { if (this.nodes.length > 1) d.hi = back; d.t = 'z'; } }
    }
    draw();
  },
  up() { this.drag = null; if (this.closing) { this.closing = false; this.done(true); } },
  dbl() { this.finish(); },
  done(closed) {
    const { nodes, from } = this;
    this.nodes = null; this.from = null; this.drag = null; snapEnd();
    if (nodes && nodes.length > 1) placePath(nodes, closed, from, lineStyle(), 'Draw path');
    draw();
  },
  finish() { if (this.nodes) this.done(false); },
  cancel() { this.nodes = null; this.drag = null; this.closing = false; snapEnd(); draw(); },
  undo() { if (!this.nodes) return false; this.back(); return true; },
  back() { if (this.nodes.length > Math.max(1, this.base)) this.nodes.pop(); else this.cancel(); draw(); },
  deleteSelected() { if (!this.nodes) return false; this.back(); return true; },
  key(e) {
    if (e.key === 'Enter' && this.nodes) { this.finish(); return true; }
    if (e.key === 'Escape') { if (this.nodes) this.cancel(); else select([]); return true; }
    if (e.key === 'Backspace' && this.nodes) { this.back(); return true; }
    return false;
  },
  draw() {
    const out = ends();
    if (!this.nodes?.length) return out;
    const ns = this.nodes, last = ns[ns.length - 1];
    out.push(O('path', { d: screenPath([{ closed: false, nodes: ns }]) }, 'preview'));
    if (this.q && !this.drag) out.push(O('path', { d: screenPath([{ closed: false, nodes: [last, G.node(this.q.x, this.q.y)] }]) }, 'preview next'));
    for (const h of [last.hi, last.ho]) if (h) { const a = toScreen(last), b = toScreen(h); out.push(O('line', { x1: a.x, y1: a.y, x2: b.x, y2: b.y }, 'lever'), O('circle', { cx: b.x, cy: b.y, r: 3.5 }, 'knob')); }
    for (const q of [ns[0], last]) { const s = toScreen(q); out.push(square(s.x, s.y, 'knob')); }
    return out;
  },
};
const ends = () => ed.sel.filter(e => e.localName === 'path').flatMap(e => G.mapPath(S.getPath(e), S.toRoot(e, ed.root))).filter(s => !s.closed).flatMap(s => [s.nodes[0], s.nodes[s.nodes.length - 1]]).map(q => { const s = toScreen(q); return square(s.x, s.y, 'knob', 6); });

// ---------- freehand tools ----------
function freehand({ hint, begin, step, end, width }) {
  return {
    cursor: 'crosshair', hint,
    down(e, p) { if (!canDraw()) return; this.pts = [{ ...p, w: 1, t: e.timeStamp }]; begin?.(this, e, p); },
    move(e) {
      if (!this.pts) return;
      for (const c of e.getCoalescedEvents?.().length ? e.getCoalescedEvents() : [e]) {
        const p = eventPoint(c), l = this.pts[this.pts.length - 1], d = G.dist(p, l) * k();
        if (d < 2) continue;
        this.pts.push({ ...p, t: c.timeStamp, w: c.pointerType === 'pen' ? c.pressure : 1, v: d / Math.max(1, c.timeStamp - l.t) });
      }
      step?.(this, e); draw();
    },
    up(e, p) { const pts = this.pts; this.pts = null; if (pts) end(this, pts, e, p); draw(); },
    cancel() { this.pts = null; this.hits = null; draw(); },
    key(e) { if (e.key === 'Escape') { this.pts ? this.cancel() : select([]); return true; } return false; },
    draw() {
      if (!this.pts) return this === tools.pencil ? ends() : [];
      const line = O('path', { d: screenPath(G.polyPath(this.pts, false)) }, 'preview' + (width ? ' wide' : '')); if (width) line.style.strokeWidth = width() + 'px';
      return [line, ...(this.hits ? [...this.hits].map(o => O('rect', screenBox(S.bbox(o, ed.root) || { x: 0, y: 0, w: 0, h: 0 }), 'doomed')) : [])];
    },
  };
}
const smooth = pts => pts.map((p, i) => i && i < pts.length - 1 ? { ...p, x: (pts[i - 1].x + 2 * p.x + pts[i + 1].x) / 4, y: (pts[i - 1].y + 2 * p.y + pts[i + 1].y) / 4 } : p);
const pencil = freehand({
  hint: 'Drag to draw a freehand line. End near the start to close it. Raise Smoothing for fewer nodes.',
  begin(t, e, p) { t.from = endAt(p); if (!t.from) select([]); },
  end(t, pts, e) {
    if (pts.length < 3) { const h = pick(e.clientX, e.clientY); select(h ? [h] : []); return; }
    let nodes = G.fitCurve(smooth(pts), (.5 + opts.pencil.smooth / 8) / k());
    const from = t.from, closed = !from && G.dist(pts[0], pts[pts.length - 1]) * k() < 10 && pts.length > 8;
    if (from) { const old = from.subs[from.i].nodes, l = old[old.length - 1]; l.ho = nodes[0].ho && G.pt(l.x + nodes[0].ho.x - nodes[0].x, l.y + nodes[0].ho.y - nodes[0].y); nodes = [...old, ...nodes.slice(1)]; }
    if (closed && nodes.length > 2) { const l = nodes.pop(); nodes[0].hi = l.hi; }
    placePath(nodes, closed, from, lineStyle(), 'Draw freehand line');
  },
});
const calligraphy = freehand({
  hint: 'Drag to draw a calligraphic stroke. A pen tablet controls the width by pressure.', width: () => opts.calligraphy.width * ed.doc.cam.z,
  begin() { select([]); },
  end(t, raw) {
    if (raw.length < 3) return;
    const o = opts.calligraphy, pts = smooth(smooth(raw)), W = o.width / ed.doc.scale, L = [], R = [];
    let slow = 0;
    pts.forEach((p, i) => {
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)], l = G.dist(a, b) || 1;
      let nx = -(b.y - a.y) / l, ny = (b.x - a.x) / l;
      const an = -o.angle * Math.PI / 180; let ax = Math.cos(an), ay = Math.sin(an);
      if (ax * nx + ay * ny < 0) { ax = -ax; ay = -ay; }
      const f = o.fixation / 100; // a fixed nib is thin along its own direction
      const c = Math.abs(ax * nx + ay * ny); nx = nx * (1 - f) + nx * c * f; ny = ny * (1 - f) + ny * c * f;
      slow = slow * .8 + (p.v || 0) * .2;
      const w = Math.max(.04, p.w * (1 - o.thin / 100 * Math.min(1, slow / 3))) * W / 2, min = W * .04;
      const len = Math.hypot(nx, ny), s = Math.max(w, min / (len || 1));
      L.push(G.pt(p.x + nx * s, p.y + ny * s)); R.push(G.pt(p.x - nx * s, p.y - ny * s));
    });
    const err = .8 / k(), a = G.fitCurve(L, err), b = G.fitCurve(R.reverse(), err);
    const out = booleanOp([{ closed: true, nodes: [...a, ...b] }], [], 'union');
    if (!out.length) return;
    let e = create('path', {}, { fill: ed.style.fill === 'none' ? '#000000' : ed.style.fill, 'fill-opacity': ed.style['fill-opacity'], stroke: 'none' });
    S.setPath(e, out); e = S.settle(e, G.I); select([e]); commit('Draw calligraphic stroke');
  },
});
const eraser = freehand({
  hint: 'Drag over objects to delete them, or switch to Cut to erase part of filled shapes.', width: () => opts.eraser.width * ed.doc.cam.z,
  begin(t, e) { t.hits = opts.eraser.mode === 'delete' ? new Set() : null; t.last = e; },
  step(t, e) { // look along the whole way from the last event, so fast strokes miss nothing
    if (!t.hits) return;
    const a = t.last, n = Math.max(1, Math.ceil(Math.hypot(e.clientX - a.clientX, e.clientY - a.clientY) / 4));
    for (let i = 1; i <= n; i++) { const h = pick(a.clientX + (e.clientX - a.clientX) * i / n, a.clientY + (e.clientY - a.clientY) * i / n); if (h) t.hits.add(h); }
    t.last = e;
  },
  end(t, pts, e) {
    if (t.hits) {
      const h = pick(e.clientX, e.clientY); if (h) t.hits.add(h);
      const c = t.hits.size; t.hits.forEach(o => o.remove()); t.hits = null; select(ed.sel); if (c) { S.vacuum(ed.root); commit('Erase'); say(`Erased ${c} object${c > 1 ? 's' : ''}`); }
      return;
    }
    const line = pts.length < 2 ? [{ closed: false, nodes: [G.node(pts[0].x, pts[0].y)] }] : [{ closed: false, nodes: G.fitCurve(smooth(pts), 1 / k()) }];
    const cut = strokeOutline(line, opts.eraser.width / ed.doc.scale, { cap: 'round', join: 'round' }), cb = G.pathBox(cut), keep = new Map();
    let skipped = 0;
    for (const o of (ed.sel.length ? ed.sel : objects()).flatMap(S.leaves)) {
      const b = S.bbox(o, ed.root);
      if (!cb || !b || b.x > cb.x + cb.w || cb.x > b.x + b.w || b.y > cb.y + cb.h || cb.y > b.y + b.h) continue;
      const cs = getComputedStyle(o);
      if (!S.isShape(o) || cs.fill === 'none') { skipped++; continue; }
      const M = S.toRoot(o, ed.root), r = booleanOp(G.mapPath(S.getPath(o), M), cut, 'difference', cs.fillRule);
      if (r.length) keep.set(o, C.asPath(o, G.mapPath(r, G.inv(M)))); else { o.remove(); keep.set(o, null); }
    }
    ed.doc.sel = ed.sel.map(o => keep.has(o) ? keep.get(o) : o).filter(Boolean);
    commit('Cut with eraser'); emit('selection');
    if (skipped) say(`${skipped} object${skipped > 1 ? 's' : ''} without a fill could not be cut. Use Path > Stroke to Path first.`);
  },
});

// ---------- small tools ----------
const dropper = {
  cursor: 'crosshair', hint: 'Click to pick a fill colour from the drawing. Shift+click sets the stroke instead.',
  down() {},
  async up(e, p) {
    const s = 1 / k(), c = await C.render({ x: p.x - s / 2, y: p.y - s / 2, w: s, h: s }, 1, 1), d = c.getContext('2d').getImageData(0, 0, 1, 1).data, prop = e.shiftKey ? 'stroke' : 'fill';
    if (!d[3]) { say('There is no colour here.'); return; }
    const col = P.hex({ r: d[0], g: d[1], b: d[2] });
    P.setColor(prop, col, d[3] / 255, false, 'Pick colour'); say(`Picked ${col} for the ${prop}`);
  },
};
const measure = {
  cursor: 'crosshair', hint: 'Drag to measure. Ctrl snaps the angle.',
  down(e, p) { snapStart(); this.p = snap(p); this.q = null; this.on = true; },
  move(e, p) {
    if (!this.on) return;
    this.q = e.ctrlKey ? G.snapAngle(this.p, p) : snap(p);
    const dx = this.q.x - this.p.x, dy = this.q.y - this.p.y;
    this.text = `${show(Math.hypot(dx, dy), 2)} ${ed.prefs.unit}, ${G.num(-Math.atan2(dy, dx) * 180 / Math.PI, 1)}°`;
    say(`Length ${this.text}. ΔX ${show(dx, 2)}, ΔY ${show(dy, 2)} ${ed.prefs.unit}`); draw();
  },
  up() { this.on = false; snapEnd(); },
  finish() { this.q = null; }, cancel() { this.q = null; this.on = false; draw(); },
  key(e) { if (e.key === 'Escape') { this.cancel(); return true; } return false; },
  draw() { if (!this.q) return []; const a = toScreen(this.p), b = toScreen(this.q); return [O('line', { x1: a.x, y1: a.y, x2: b.x, y2: b.y }, 'ruleline'), square(a.x, a.y, 'knob', 6), square(b.x, b.y, 'knob', 6), labelAt(G.pt(b.x + 12, b.y - 10), this.text)]; },
};
const zoom = {
  cursor: 'zoom-in', hint: 'Click to zoom in, Shift+click to zoom out, or drag around an area.',
  down(e, p) { this.a = { e, p }; },
  move(e, p) { if (this.a && far(this.a.e, e)) { this.a.q = p; draw(); } },
  up(e) { const a = this.a; this.a = null; if (!a) return; if (a.q) return fitBox(boxFrom(a.p, a.q), 0); const r = viewport(); zoomTo(ed.doc.cam.z * (e.shiftKey || e.altKey ? 1 / 1.5 : 1.5), G.pt(e.clientX - r.left, e.clientY - r.top)); },
  cancel() { this.a = null; draw(); },
  draw() { return this.a?.q ? [rubber(boxFrom(this.a.p, this.a.q))] : []; },
};
export const pan = {
  cursor: 'grab', hint: 'Drag to move the view. With any tool, hold Space or use the middle mouse button.',
  down(e) { this.a = { x: e.clientX, y: e.clientY }; },
  move(e) { if (!this.a) return; ed.doc.cam.x += e.clientX - this.a.x; ed.doc.cam.y += e.clientY - this.a.y; this.a = { x: e.clientX, y: e.clientY }; view(); },
  up() { this.a = null; },
};

export const tools = { select: selector, rect, ellipse, star, spiral, pen, pencil, calligraphy, dropper, eraser, measure, zoom, pan };
