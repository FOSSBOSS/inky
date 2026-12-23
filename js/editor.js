// Editor state: documents, history, selection, camera, snapping and the overlay. Tools and panels build on this.
import * as G from './geom.js';
import * as S from './svg.js';

export const $ = id => document.getElementById(id);
const handlers = {};
export const on = (names, fn) => names.split(' ').forEach(n => (handlers[n] ||= []).push(fn));
export const emit = (name, arg) => (handlers[name] || []).forEach(fn => fn(arg));

const KEEP = 100;
export const ed = {
  docs: [], doc: null, tool: null, toolName: '', clip: null,
  style: { fill: '#3771c8', 'fill-opacity': '1', stroke: 'none', 'stroke-opacity': '1', opacity: '1' },
  strokePx: 1, // default stroke width in screen pixels at 100%
  prefs: { grid: false, gridSize: 10, snap: true, snapGrid: true, snapGuides: true, snapBox: true, snapNodes: true, snapPage: true, scaleStroke: true, scaleCorners: true, unit: 'mm', lockRatio: false },
  spin: false, // selector shows rotate handles
  pivot: null,
  get root() { return this.doc.root; },
  get sel() { return this.doc.sel; },
};

export const say = text => { $('status').textContent = text; };
/** For when an action did nothing: also shown on the canvas for a few seconds, as the status bar is easy to miss. */
let toastTimer = 0;
export function warn(text) {
  say(text);
  let t = $('toast');
  if (!t) { t = document.createElement('div'); t.id = 'toast'; t.setAttribute('aria-hidden', 'true'); $('viewport').append(t); } // the status bar is what screen readers announce
  t.textContent = text; t.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(hideToast, 7000);
}
export const hideToast = () => { if ($('toast')) $('toast').hidden = true; };

// ---------- documents ----------
export class Doc {
  constructor(name, root) {
    this.name = name; this.root = root; this.sel = []; this.history = []; this.index = -1;
    this.cam = { x: 0, y: 0, z: 0 }; this.entered = null; this.layerId = '';
    this.push('New document');
    this.saved = this.history[0].text;
    const l = this.layers().filter(x => !S.locked(x) && !S.hidden(x)).pop();
    this.layerId = l?.id || '';
  }
  /** Rapid steps with the same `merge` key (such as arrow-key nudges) become a single undo step. */
  push(text, merge = '') {
    const s = S.serialize(this.root), last = this.history[this.index], now = Date.now();
    if (last && last.text === s) return false;
    if (merge && last?.merge === merge && now - last.time < 1000 && this.index === this.history.length - 1 && last.text !== this.saved) { last.text = s; last.time = now; return true; }
    this.history.splice(this.index + 1);
    this.history.push({ text: s, label: text, merge, time: now });
    if (this.history.length > KEEP) this.history.shift();
    this.index = this.history.length - 1;
    return true;
  }
  get dirty() { return this.history[this.index].text !== this.saved; }
  get vb() { const [x, y, w, h] = S.viewBox(this.root); return { x, y, w, h }; }
  /** CSS pixels per user unit at 100% zoom. */
  get scale() { return (S.lengthPx(this.root.getAttribute('width')) || this.vb.w) / this.vb.w || 1; }
  get unit() { return S.ink(this.view(false) || this.root, 'document-units') || 'px'; }
  view(create = true) {
    let v = [...this.root.children].find(c => c.localName === 'namedview');
    if (!v && create) { v = document.createElementNS(S.SODI, 'sodipodi:namedview'); v.setAttribute('id', S.uid(this.root, 'namedview')); this.root.prepend(v); }
    return v;
  }
  layers(from = this.root) { return S.kids(from).filter(S.isLayer).flatMap(l => [l, ...this.layers(l)]); }
  get layer() { return S.byId(this.root, this.layerId) || this.layers().pop() || null; }
  /** Where new objects go. */
  get container() { return this.entered?.isConnected ? this.entered : this.layer || this.root; }
}

export function addDoc(name, root, options = {}) {
  const d = new Doc(name, root);
  if (options.cam) d.cam = options.cam;
  ed.docs.push(d); activate(d);
  if (!options.cam) fit();
  return d;
}
let untitled = 1;
export const newDoc = () => addDoc(`New document ${untitled++}.svg`, S.emptySVG());
export function activate(d) {
  ed.tool?.finish?.();
  ed.doc = d;
  $('art').replaceChildren(d.root);
  ed.pivot = null;
  emit('docs'); emit('change'); emit('selection'); view();
}
export function closeDoc(d) {
  if (d.dirty && !confirm(`Close “${d.name}” without saving?`)) return;
  const i = ed.docs.indexOf(d);
  if (d === ed.doc) ed.tool?.cancel?.();
  ed.docs.splice(i, 1);
  if (!ed.docs.length) newDoc(); else if (d === ed.doc) activate(ed.docs[Math.max(0, i - 1)]); else emit('docs');
}

/** Record an undo step. Call once per finished gesture or command. */
export function commit(text, merge) {
  ed.doc.sel = ed.sel.filter(e => e.isConnected);
  if (!ed.doc.push(text, merge)) { draw(); return; }
  emit('change'); draw();
}
const pathTo = e => { const p = []; while (e && e !== ed.root) { p.unshift([...e.parentNode.children].indexOf(e)); e = e.parentNode; } return p; };
const follow = p => p.reduce((e, i) => e?.children[i], ed.root);
export function goto(i, force = false) {
  const d = ed.doc;
  if (i < 0 || i >= d.history.length || (i === d.index && !force)) return;
  if (!force) ed.tool?.cancel?.();
  const ids = d.sel.map(e => [e.id, pathTo(e)]), entered = d.entered?.id;
  d.index = i;
  d.root = S.parseTrusted(d.history[i].text);
  $('art').replaceChildren(d.root);
  d.sel = [...new Set(ids.map(([id, p]) => id ? S.byId(d.root, id) : follow(p)).filter(e => e && S.drawable(e)))];
  d.entered = entered ? S.byId(d.root, entered) : null;
  ed.pivot = null;
  emit('change'); emit('selection'); view();
}
on('revert', () => goto(ed.doc.index, true)); // drop an unfinished gesture
export function undo() { if (ed.tool?.undo?.()) return; const h = ed.doc.history[ed.doc.index]; if (ed.doc.index > 0) { goto(ed.doc.index - 1); say(`Undid: ${h.label}`); } else say('Nothing to undo'); }
export function redo() { if (ed.doc.index < ed.doc.history.length - 1) { goto(ed.doc.index + 1); say(`Redid: ${ed.doc.history[ed.doc.index].label}`); } else say('Nothing to redo'); }

// ---------- selection ----------
export function select(list, keepMode = false) {
  ed.doc.sel = [...new Set(list)].filter(e => e?.isConnected);
  if (!keepMode) ed.spin = false;
  ed.pivot = null;
  const one = ed.sel[0]?.closest('g');
  for (let p = one; p && p !== ed.root; p = p.parentElement) if (S.isLayer(p)) { ed.doc.layerId = p.id; break; }
  emit('selection'); draw();
}
/** Selection in document (z) order. */
export const ordered = () => [...ed.sel].sort((a, b) => a.compareDocumentPosition(b) & 4 ? -1 : 1);
export const usable = e => { for (let n = e; n && n !== ed.root; n = n.parentElement) if (S.locked(n) || S.hidden(n)) return false; return true; };
/** Objects that can be selected directly: children of layers, or of the entered group. */
export function objects(from = ed.doc.entered || ed.root) {
  return S.kids(from).flatMap(k => S.isLayer(k) ? (S.locked(k) || S.hidden(k) ? [] : objects(k)) : S.locked(k) || S.hidden(k) ? [] : [k]);
}
export const selBox = () => G.unionBox(ed.sel.map(e => S.bbox(e, ed.root)));

/** Topmost object at a client position. `deep` ignores groups; `below` skips past the given element. */
export function pick(x, y, { deep = false, below = null } = {}) {
  const r = 3, found = [];
  for (const [dx, dy] of [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r], [r, r], [-r, -r], [r, -r], [-r, r]]) {
    for (const e of document.elementsFromPoint(x + dx, y + dy)) {
      if (e === ed.root || !ed.root.contains(e)) continue;
      const o = lift(e, deep);
      if (o && usable(o) && !found.includes(o)) found.push(o);
    }
    if (found.length && !below) return found[0];
  }
  return below ? found[(found.indexOf(below) + 1) % found.length] || null : null;
}
function lift(e, deep) {
  while (e && !S.drawable(e)) e = e.parentElement; // tspan and friends
  if (!e || e === ed.root) return null;
  if (deep) return e;
  for (let p = e.parentElement; p && p !== ed.root && !S.isLayer(p) && p !== ed.doc.entered; p = p.parentElement) if (S.drawable(p)) e = p;
  return e;
}

// ---------- camera ----------
export const viewport = () => $('viewport').getBoundingClientRect();
export const k = () => ed.doc.cam.z * ed.doc.scale; // screen pixels per user unit
export const toScreen = p => { const { cam, vb } = ed.doc, s = k(); return G.pt((p.x - vb.x) * s + cam.x, (p.y - vb.y) * s + cam.y); };
export const toUser = p => { const { cam, vb } = ed.doc, s = k(); return G.pt((p.x - cam.x) / s + vb.x, (p.y - cam.y) / s + vb.y); };
export const eventPoint = e => { const r = viewport(); return toUser(G.pt(e.clientX - r.left, e.clientY - r.top)); };
export function view() {
  const { cam, vb } = ed.doc, s = k(), a = $('art').style, p = $('page').style;
  for (const t of [a, p]) { t.left = cam.x + 'px'; t.top = cam.y + 'px'; t.width = vb.w * s + 'px'; t.height = vb.h * s + 'px'; }
  p.backgroundColor = ed.doc.view(false)?.getAttribute('pagecolor') || '#ffffff';
  emit('view'); draw();
}
export function zoomTo(z, at) {
  const c = ed.doc.cam, r = viewport();
  at ||= G.pt(r.width / 2, r.height / 2);
  z = Math.min(256, Math.max(.01, z));
  c.x = at.x - (at.x - c.x) * z / c.z; c.y = at.y - (at.y - c.y) * z / c.z; c.z = z;
  view();
}
export function fitBox(b, pad = 40) {
  if (!b) return;
  const r = viewport(), d = ed.doc, s = d.scale;
  const z = Math.min(256, Math.max(.01, Math.min((r.width - 2 * pad) / (b.w * s || 1e-6), (r.height - 2 * pad) / (b.h * s || 1e-6))));
  d.cam = { z, x: r.width / 2 - (b.x + b.w / 2 - d.vb.x) * z * s, y: r.height / 2 - (b.y + b.h / 2 - d.vb.y) * z * s };
  view();
}
export const fit = () => fitBox(ed.doc.vb);
export const drawingBox = () => G.unionBox(S.kids(ed.root).map(e => S.visualBox(e, ed.root)));

// ---------- guides (Inkscape stores them with the y axis pointing up) ----------
export function guides() {
  const v = ed.doc.view(false), vb = ed.doc.vb;
  return [...(v?.children || [])].filter(g => g.localName === 'guide').map(g => {
    const [x, y] = (g.getAttribute('position') || '0,0').split(',').map(Number), [a, b] = (g.getAttribute('orientation') || '0,1').split(',').map(Number);
    return Math.abs(a) < 1e-6 ? { g, axis: 'y', at: vb.y + vb.h - y } : Math.abs(b) < 1e-6 ? { g, axis: 'x', at: vb.x + x } : null;
  }).filter(Boolean);
}
export function setGuide(g, axis, at) {
  const vb = ed.doc.vb;
  if (!g) { g = document.createElementNS(S.SODI, 'sodipodi:guide'); g.setAttribute('id', S.uid(ed.root, 'guide')); ed.doc.view().append(g); }
  g.setAttribute('position', axis === 'y' ? `0,${G.num(vb.y + vb.h - at)}` : `${G.num(at - vb.x)},0`);
  g.setAttribute('orientation', axis === 'y' ? '0,1' : '1,0');
  return g;
}

// ---------- snapping ----------
let targets = null;
export function snapStart(exclude = []) {
  const p = ed.prefs, t = targets = { xs: [], ys: [], pts: [] };
  if (!p.snap) return;
  if (p.snapPage) { const v = ed.doc.vb; t.xs.push(v.x, v.x + v.w / 2, v.x + v.w); t.ys.push(v.y, v.y + v.h / 2, v.y + v.h); }
  if (p.snapGuides) for (const g of guides()) (g.axis === 'x' ? t.xs : t.ys).push(g.at);
  for (const e of objects().filter(o => !exclude.includes(o)).slice(-300)) {
    if (p.snapBox) { const b = S.bbox(e, ed.root); if (b) { t.xs.push(b.x, b.x + b.w / 2, b.x + b.w); t.ys.push(b.y, b.y + b.h / 2, b.y + b.h); } }
    if (p.snapNodes && S.isShape(e) && t.pts.length < 3000) for (const s of G.mapPath(S.getPath(e), S.toRoot(e, ed.root))) t.pts.push(...s.nodes.map(n => G.pt(n.x, n.y)));
  }
}
let marks = [];
/** Best correction {x, y} for any of the candidate points. */
export function snapDelta(cands, axes = 'xy') {
  marks = [];
  const p = ed.prefs, tol = 8 / k(), out = { x: 0, y: 0 };
  if (!p.snap || !targets) return out;
  let best = tol;
  for (const c of cands) for (const q of targets.pts) { const d = G.dist(c, q); if (d < best && axes === 'xy') { best = d; out.x = q.x - c.x; out.y = q.y - c.y; marks = [{ p: q }]; } }
  if (marks.length) return out;
  const grid = p.grid && p.snapGrid ? p.gridSize * G.UNITS[p.unit] / ed.doc.scale : 0;
  for (const [a, list, o] of [['x', targets.xs, ed.doc.vb.x], ['y', targets.ys, ed.doc.vb.y]]) {
    if (!axes.includes(a)) continue;
    let bd = tol, hit = null;
    const test = (v, c) => { const d = Math.abs(v - c); if (d < bd) { bd = d; hit = v; out[a] = v - c; } };
    for (const c of cands) { for (const v of list) test(v, c[a]); if (grid && hit === null) test(o + Math.round((c[a] - o) / grid) * grid, c[a]); }
    if (hit !== null) marks.push({ axis: a, at: hit });
  }
  return out;
}
export const snap = p => { const d = snapDelta([p]); return G.pt(p.x + d.x, p.y + d.y); };
export function snapEnd() { targets = null; marks = []; }

// ---------- overlay ----------
let queued = false;
export function draw() { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; drawNow(); }); } }
export const O = (tag, attrs, cls) => S.el(tag, cls ? { ...attrs, class: cls } : attrs);
export function drawNow() {
  if (!ed.doc) return;
  const o = $('overlay'), r = viewport(), out = [];
  if (ed.prefs.grid) out.push(...gridLines(r));
  for (const { g, axis, at } of guides()) {
    const s = toScreen(G.pt(at, at)), l = axis === 'x' ? { x1: s.x, x2: s.x, y1: 0, y2: r.height } : { x1: 0, x2: r.width, y1: s.y, y2: s.y };
    const hit = O('line', l, 'guidehit ' + axis); hit.guide = { g, axis };
    out.push(O('line', l, 'guide'), hit);
  }
  out.push(...(ed.tool?.draw?.() || []));
  for (const m of marks) {
    if (m.p) { const s = toScreen(m.p); out.push(O('path', { d: `M${s.x - 6} ${s.y - 6}l12 12m0-12l-12 12` }, 'snapmark')); }
    else { const s = toScreen(G.pt(m.at, m.at)); out.push(O('line', m.axis === 'x' ? { x1: s.x, x2: s.x, y1: 0, y2: r.height } : { x1: 0, x2: r.width, y1: s.y, y2: s.y }, 'snapmark')); }
  }
  o.replaceChildren(...out);
}
function gridLines(r) {
  const base = ed.prefs.gridSize * G.UNITS[ed.prefs.unit] * ed.doc.cam.z;
  let step = base;
  while (step < 6) step *= 5;
  const { x, y } = ed.doc.cam;
  let a = '', b = '';
  for (let i = Math.ceil(-x / step); i * step + x < r.width; i++) { const s = `M${i * step + x} 0V${r.height}`; i % 5 ? a += s : b += s; }
  for (let i = Math.ceil(-y / step); i * step + y < r.height; i++) { const s = `M0 ${i * step + y}H${r.width}`; i % 5 ? a += s : b += s; }
  return [O('path', { d: a }, 'grid'), O('path', { d: b }, 'grid major')];
}
/** Path data in user units (with matrix m) → overlay screen coordinates. */
export function screenPath(subs, m = G.I) {
  const { cam, vb } = ed.doc, s = k();
  return G.pathString(G.mapPath(subs, G.mul({ a: s, b: 0, c: 0, d: s, e: cam.x - vb.x * s, f: cam.y - vb.y * s }, m)), 2);
}
export const screenBox = b => { const p = toScreen(b); return { x: p.x, y: p.y, width: b.w * k(), height: b.h * k() }; };

// ---------- units ----------
export const toUnit = v => v * ed.doc.scale / G.UNITS[ed.prefs.unit];
export const fromUnit = v => v * G.UNITS[ed.prefs.unit] / ed.doc.scale;
export const show = (v, p = 3) => String(G.num(toUnit(v), p));

// ---------- creating objects ----------
export function create(tag, attrs, style = {}) {
  const e = S.el(tag, { id: S.uid(ed.root, tag), ...attrs });
  for (const [a, v] of Object.entries(style)) if (v !== null && v !== '') e.style.setProperty(a, v);
  const c = ed.doc.container, m = G.inv(S.toRoot(c, ed.root));
  if (!G.isIdentity(m)) S.setLocal(e, m);
  c.append(e);
  return e;
}
export function canDraw() {
  if (usable(ed.doc.container)) return true;
  warn('The current layer is hidden or locked. Unhide or unlock it before drawing on it.');
  return false;
}
export const strokeWidth = () => String(G.num(ed.strokePx / ed.doc.scale));
/** Style for a new shape. With neither fill nor stroke it would be invisible, so it gets a black outline. */
export const shapeStyle = () => {
  const bare = ed.style.fill === 'none' && ed.style.stroke === 'none', stroke = bare ? '#000000' : ed.style.stroke;
  return { ...ed.style, stroke, opacity: ed.style.opacity === '1' ? '' : ed.style.opacity, 'stroke-width': stroke === 'none' ? '' : strokeWidth() };
};
export const lineStyle = () => ({ fill: 'none', stroke: ed.style.stroke === 'none' ? '#000000' : ed.style.stroke, 'stroke-opacity': ed.style['stroke-opacity'], 'stroke-width': strokeWidth(), 'stroke-linecap': 'butt', 'stroke-linejoin': 'miter' });
