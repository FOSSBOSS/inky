// Everything reachable from menus, toolbars and shortcuts.
import * as G from './geom.js';
import * as S from './svg.js';
import * as P from './paint.js';
import { booleanOp, strokeOutline, offsetPath, splitShapes } from './boolean.js';
import { ed, $, say, emit, commit, undo, redo, newDoc, addDoc, closeDoc, select, ordered, objects, usable, selBox, zoomTo, fit, fitBox, drawingBox, viewport, eventPoint, toUser, draw, view, guides, setGuide } from './editor.js';

const need = (n, what = 'object') => { if (ed.sel.length >= n) return true; say(n === 1 ? `Select an ${what} first.` : `Select at least ${n} ${what}s first.`); return false; };
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

// ---------- files ----------
const TYPES = [{ description: 'SVG drawing', accept: { 'image/svg+xml': ['.svg'] } }];
const fileText = root => '<?xml version="1.0" encoding="UTF-8" standalone="no"?>\n' + S.serialize(root) + '\n';
export function download(blob, name) {
  const a = document.createElement('a'), url = URL.createObjectURL(blob);
  a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
async function writeFile(d, ask) {
  ed.tool?.finish?.();
  const text = fileText(d.root), snapshot = d.history[d.index].text, name = /\.svg$/i.test(d.name) ? d.name : d.name + '.svg';
  if (window.showSaveFilePicker) {
    try {
      if (!d.handle || ask) d.handle = await window.showSaveFilePicker({ suggestedName: name, types: TYPES });
      const w = await d.handle.createWritable();
      await w.write(text); await w.close();
      d.name = d.handle.name;
    } catch (e) {
      if (e.name === 'AbortError') return;
      d.handle = null; download(new Blob([text], { type: 'image/svg+xml' }), name);
    }
  } else download(new Blob([text], { type: 'image/svg+xml' }), name);
  d.saved = snapshot;
  emit('docs'); say(`Saved ${d.name}`);
}
async function openPicker() {
  if (!window.showOpenFilePicker) { $('file').click(); return; }
  let hs;
  try { hs = await window.showOpenFilePicker({ multiple: true, types: TYPES }); } catch { return; }
  for (const h of hs) openText(h.name, await (await h.getFile()).text(), h);
}
export function openText(name, text, handle) {
  try {
    const { root, stripped } = S.parseSVG(text), d = addDoc(name, root);
    d.handle = stripped ? null : handle; // never silently overwrite a file we could not read completely
    say(stripped ? `Opened ${name}. ${plural(stripped, 'unsupported or unsafe item')} left out; saving will ask for a new file.` : `Opened ${name}`);
  } catch (e) { say(`Could not open ${name}: ${e.message}`); alert(`Could not open ${name}.\n${e.message}`); }
}
const readURL = f => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = no; r.readAsDataURL(f); });
export async function openFiles(files, at) {
  for (const f of files) {
    if (/svg/.test(f.type) || /\.svg$/i.test(f.name)) openText(f.name, await f.text());
    else if (/^image\/(png|jpeg|gif|webp|bmp)$/.test(f.type)) await placeImage(await readURL(f), at);
    else say(`${f.name} is not an SVG or image file`);
  }
}
async function placeImage(url, at) {
  const img = new Image(); img.src = url;
  try { await img.decode(); } catch { say('That image could not be read'); return; }
  const s = ed.doc.scale, w = img.naturalWidth / s, h = img.naturalHeight / s, vb = ed.doc.vb, c = at || G.center(vb), f = Math.min(1, vb.w / w, vb.h / h);
  const e = S.el('image', { id: S.uid(ed.root, 'image'), x: G.num(c.x - w * f / 2), y: G.num(c.y - h * f / 2), width: G.num(w * f), height: G.num(h * f), preserveAspectRatio: 'none', 'xlink:href': url });
  insert([e]); commit('Import image');
}
/** Add nodes given in root coordinates to the current layer. */
function insert(nodes) {
  const c = usable(ed.doc.container) ? ed.doc.container : ed.root, m = G.inv(S.toRoot(c, ed.root));
  for (const n of nodes) { if (!n.id) n.id = S.uid(ed.root, n.localName); c.append(n); if (!G.isIdentity(m)) S.setLocal(n, G.mul(m, S.local(n))); }
  select(nodes);
}
function importRoot(root) {
  const vb = S.viewBox(root), s = (S.lengthPx(root.getAttribute('width')) || vb[2]) / vb[2] / ed.doc.scale, m = G.mul(G.scaling(s, s), G.translate(-vb[0], -vb[1]));
  const res = [...root.querySelectorAll('defs > *')], nodes = S.kids(root);
  for (const n of nodes) { S.setLocal(n, G.mul(m, S.local(n))); n.removeAttributeNS(S.INK, 'groupmode'); }
  S.adopt(ed.root, nodes, res);
  return nodes;
}
export async function importFiles(files) {
  for (const f of files) {
    if (!/svg/.test(f.type) && !/\.svg$/i.test(f.name)) { await openFiles([f]); continue; }
    try {
      const nodes = importRoot(S.parseSVG(await f.text()).root);
      if (nodes.length > 1) { const g = S.el('g', { id: S.uid(ed.root, 'g') }); g.append(...nodes); insert([g]); } else insert(nodes);
      commit(`Import ${f.name}`);
    } catch (e) { say(`Could not import ${f.name}: ${e.message}`); }
  }
}

// ---------- clipboard ----------
function copy() {
  if (!need(1)) return null;
  const list = ordered(), nodes = list.map(e => { const c = e.cloneNode(true); S.setLocal(c, S.toRoot(e, ed.root)); return c; });
  const props = {}, cs = S.leaves(list[0])[0];
  if (cs) for (const p of cs.style) props[p] = cs.style.getPropertyValue(p);
  ed.clip = { nodes, defs: S.collectDefs(list, ed.root), box: selBox(), scale: ed.doc.scale, style: props };
  const root = S.emptySVG(ed.doc.vb.w, ed.doc.vb.h, ''); // a complete SVG for other programs
  const v = ed.doc.vb; root.setAttribute('viewBox', `${v.x} ${v.y} ${v.w} ${v.h}`);
  root.setAttribute('width', ed.root.getAttribute('width')); root.setAttribute('height', ed.root.getAttribute('height'));
  S.kids(root).forEach(n => n.remove());
  S.defs(root).append(...ed.clip.defs.map(n => n.cloneNode(true))); root.append(...nodes.map(n => n.cloneNode(true)));
  ed.clip.text = S.serialize(root);
  say(`Copied ${plural(nodes.length, 'object')}`);
  return ed.clip.text;
}
let pointer = null;
export const trackPointer = e => { pointer = e; };
function paste(inPlace) {
  if (!ed.clip) { say('Nothing to paste'); return; }
  const c = ed.clip, nodes = c.nodes.map(n => n.cloneNode(true)), f = c.scale / ed.doc.scale;
  let m = G.scaling(f, f);
  if (!inPlace && c.box) {
    const r = viewport(), over = pointer && pointer.clientX > r.left && pointer.clientX < r.right && pointer.clientY > r.top && pointer.clientY < r.bottom;
    const at = over ? eventPoint(pointer) : toUser(G.pt(r.width / 2, r.height / 2)), b = G.center(c.box);
    m = G.mul(G.translate(at.x - b.x * f, at.y - b.y * f), m);
  }
  if (!G.isIdentity(m)) for (const n of nodes) S.setLocal(n, G.mul(m, S.local(n)));
  S.adopt(ed.root, nodes, c.defs.map(n => n.cloneNode(true)));
  insert(nodes); commit('Paste'); say(`Pasted ${plural(nodes.length, 'object')}`);
}
export function onCopy(ev, cut) { const t = copy(); if (!t) return; ev.preventDefault(); ev.clipboardData.setData('text/plain', t); ev.clipboardData.setData('image/svg+xml', t); if (cut) remove('Cut'); }
export async function onPaste(ev) {
  ev.preventDefault();
  const data = ev.clipboardData, text = data.getData('image/svg+xml') || data.getData('text/plain');
  if (ed.clip && (!text || text === ed.clip.text) && !data.files.length) return paste();
  if (data.files.length) return importFiles([...data.files]);
  if (/<svg[\s>]/i.test(text)) { try { insert(importRoot(S.parseSVG(text).root)); commit('Paste SVG'); } catch (e) { say(`Could not paste: ${e.message}`); } return; }
  if (ed.clip) paste(); else say('The clipboard has no SVG or image');
}

// ---------- editing ----------
function remove(label = 'Delete') {
  if (ed.tool?.deleteSelected?.()) return;
  if (!need(1)) return;
  const n = ed.sel.length;
  ed.sel.forEach(e => e.remove()); S.vacuum(ed.root); select([]); commit(label); say(`Deleted ${plural(n, 'object')}`);
}
function fresh(e) { const c = e.cloneNode(true); S.adopt(ed.root, [c]); return c; }
function duplicate() { if (!need(1)) return; const l = ordered().map(e => { const c = fresh(e); e.parentNode.append(c); return c; }); select(l); commit('Duplicate'); }
function clone() {
  if (!need(1)) return;
  const l = ordered().map(e => { e.id ||= S.uid(ed.root, e.localName); const u = S.el('use', { id: S.uid(ed.root, 'use'), 'xlink:href': '#' + e.id }); e.parentNode.append(u); return u; });
  select(l); commit('Clone'); say('Clone created on top of the original. Drag it away; it follows edits to the original.');
}
function unlink() {
  const l = ed.sel.map(u => {
    const src = u.localName === 'use' && S.byId(ed.root, S.href(u));
    if (!src) return u;
    const c = fresh(src), x = u.x.baseVal.value, y = u.y.baseVal.value;
    S.setLocal(c, G.chain(S.local(u), G.translate(x, y), S.local(src)));
    for (const p of u.style) if (!c.style.getPropertyValue(p)) c.style.setProperty(p, u.style.getPropertyValue(p));
    u.replaceWith(c); return c;
  });
  select(l); commit('Unlink clone');
}
function group() {
  if (!need(1)) return;
  const l = ordered(), top = l[l.length - 1], g = S.el('g', { id: S.uid(ed.root, 'g') });
  top.after(g);
  const m = G.inv(S.toRoot(g, ed.root));
  for (const e of l) { if (e.parentNode !== g.parentNode) S.setLocal(e, G.mul(m, S.toRoot(e, ed.root))); g.append(e); }
  select([g]); commit('Group');
}
function ungroup() {
  const out = [];
  let n = 0;
  for (const g of ordered()) {
    if (!S.isGroup(g)) { out.push(g); continue; }
    if (['clip-path', 'mask', 'filter'].some(p => S.refId(S.css(g, p)))) { say('Release the clip, mask or filter before ungrouping.'); out.push(g); continue; }
    const m = S.local(g), op = S.css(g, 'opacity');
    for (const c of S.kids(g)) {
      const before = S.local(c);
      S.setLocal(c, G.mul(m, before));
      for (const p of g.style) if (p !== 'opacity' && !S.css(c, p)) c.style.setProperty(p, g.style.getPropertyValue(p));
      for (const p of ['fill', 'stroke', 'stroke-width', 'fill-rule', 'stroke-linecap', 'stroke-linejoin', 'font-size', 'font-family']) if (g.hasAttribute(p) && !S.css(c, p)) c.setAttribute(p, g.getAttribute(p));
      if (op) S.setCSS(c, 'opacity', String(G.num(+op * (S.css(c, 'opacity') || 1), 4)));
      g.before(c);
      out.push(S.settle(c, before));
    }
    g.remove(); n++;
  }
  if (!n) { say('No groups to ungroup in the selection.'); return; }
  ed.doc.entered = null; select(out); commit('Ungroup');
}
function order(how) {
  if (!need(1)) return;
  const l = ordered(), S_ = new Set(l);
  const go = (list, step) => { for (const e of list) step(e); };
  if (how === 'top') go(l, e => e.parentNode.append(e));
  if (how === 'bottom') go([...l].reverse(), e => { const f = S.kids(e.parentNode)[0]; if (f !== e) f.before(e); });
  if (how === 'up') go([...l].reverse(), e => { const n = e.nextElementSibling; if (n && !S_.has(n)) n.after(e); });
  if (how === 'down') go(l, e => { const n = e.previousElementSibling; if (n && S.drawable(n) && !S_.has(n)) n.before(e); });
  commit({ top: 'Raise to top', bottom: 'Lower to bottom', up: 'Raise', down: 'Lower' }[how]);
}

// ---------- transforms ----------
const OPTS = () => ({ scaleStroke: ed.prefs.scaleStroke, scaleCorners: ed.prefs.scaleCorners });
/** Record starting matrices so that a gesture can be re-applied from scratch on each move. */
export const begin = list => list.map(e => ({ e, P: S.toRoot(e.parentNode, ed.root), L: S.local(e) }));
export function drag(start, m) { for (const { e, P, L } of start) S.setLocal(e, G.chain(G.inv(P), typeof m === 'function' ? m(e) : m, P, L)); }
export function finish(start, label, merge) {
  const map = new Map(start.map(({ e, L }) => [e, S.settle(e, L, OPTS())]));
  ed.doc.sel = ed.sel.map(e => map.get(e) || e);
  commit(label, merge); emit('selection');
}
export function transform(m, label, list = ed.sel, merge) { if (!list.length) return; const s = begin(list); drag(s, m); finish(s, label, merge); }
export const pivot = () => ed.pivot || (selBox() && G.center(selBox()));
const turn = (deg, l) => need(1) && transform(G.rotation(deg, pivot()), l || 'Rotate');
const flip = (x, y) => need(1) && transform(G.scaling(x, y, pivot()), x < 0 ? 'Flip horizontally' : 'Flip vertically');
/** Set x, y, w or h of the selection. */
export function setBox(key, v) {
  const b = selBox();
  if (!b || !Number.isFinite(v)) return;
  if (key === 'x') return transform(G.translate(v - b.x, 0), 'Move');
  if (key === 'y') return transform(G.translate(0, v - b.y), 'Move');
  if (v <= 0 || !b[key]) return;
  const f = v / b[key], o = ed.prefs.lockRatio;
  transform(G.scaling(key === 'w' || o ? f : 1, key === 'h' || o ? f : 1, b), 'Scale');
}
export function align(edge, to) {
  let l = [...ed.sel], ref;
  if (to === 'page') ref = ed.doc.vb;
  else if (to === 'drawing') ref = G.unionBox(objects().map(e => S.bbox(e, ed.root)));
  else if (to === 'selection') ref = selBox();
  else { const a = to === 'first' ? l[0] : l[l.length - 1]; ref = a && S.bbox(a, ed.root); l = l.filter(e => e !== a); }
  if (!ref || !l.length) { say('Select more objects, or align relative to the page.'); return; }
  transform(e => {
    const b = S.bbox(e, ed.root);
    return { left: () => G.translate(ref.x - b.x, 0), hcenter: () => G.translate(ref.x + ref.w / 2 - b.x - b.w / 2, 0), right: () => G.translate(ref.x + ref.w - b.x - b.w, 0),
      top: () => G.translate(0, ref.y - b.y), vcenter: () => G.translate(0, ref.y + ref.h / 2 - b.y - b.h / 2), bottom: () => G.translate(0, ref.y + ref.h - b.y - b.h) }[edge]();
  }, 'Align', l);
}
export function distribute(axis, how) {
  if (!need(3)) return;
  const s = axis === 'x' ? 'w' : 'h', l = ed.sel.map(e => ({ e, b: S.bbox(e, ed.root) })).filter(o => o.b), at = { start: 0, center: .5, end: 1 }[how] ?? 0, pos = o => o.b[axis] + o.b[s] * at;
  l.sort((a, b) => pos(a) - pos(b));
  const d = new Map(), n = l.length;
  if (how === 'gap') {
    const gap = (l[n - 1].b[axis] + l[n - 1].b[s] - l[0].b[axis] - l.reduce((t, o) => t + o.b[s], 0)) / (n - 1);
    let p = l[0].b[axis];
    for (const o of l) { d.set(o.e, p - o.b[axis]); p += o.b[s] + gap; }
  } else l.forEach((o, i) => d.set(o.e, pos(l[0]) + (pos(l[n - 1]) - pos(l[0])) * i / (n - 1) - pos(o)));
  transform(e => axis === 'x' ? G.translate(d.get(e) || 0, 0) : G.translate(0, d.get(e) || 0), 'Distribute');
}

// ---------- paths ----------
const GEOM = ['d', 'x', 'y', 'width', 'height', 'rx', 'ry', 'r', 'cx', 'cy', 'x1', 'y1', 'x2', 'y2', 'points'];
/** Replace an element by a path with the same style. `subs` are in the element's own coordinates. */
export function asPath(e, subs = S.getPath(e)) {
  const p = S.el('path');
  for (const a of e.attributes) if (!GEOM.includes(a.name) && a.namespaceURI !== S.SODI) p.setAttributeNodeNS(a.cloneNode());
  S.setPath(p, subs); e.replaceWith(p);
  return p;
}
const shapesIn = list => list.flatMap(S.leaves).filter(S.isShape);
const inRoot = e => G.mapPath(S.getPath(e), S.toRoot(e, ed.root));
const ruleOf = e => getComputedStyle(e).fillRule;
const swapSel = map => select(ed.sel.map(e => map.get(e) || e).flat());
function toPath() {
  const all = ed.sel.flatMap(S.leaves), l = all.filter(e => S.isShape(e) && (e.localName !== 'path' || S.sodi(e, 'type'))), text = all.some(e => e.localName === 'text'), map = new Map();
  if (!l.length) { say(text ? 'Browsers do not expose font outlines, so text cannot be converted to a path here.' : 'Select a shape to convert.'); return; }
  for (const e of l) map.set(e, asPath(e));
  swapSel(map); commit('Object to path');
  if (text) say('Shapes converted. Text was left as it is: browsers do not expose font outlines.');
}
function strokeToPath() {
  const l = shapesIn(ed.sel).filter(e => getComputedStyle(e).stroke !== 'none'), map = new Map();
  if (!l.length) { say('Select an object with a stroke.'); return; }
  let dashed = false;
  for (const e of l) {
    const cs = getComputedStyle(e), out = strokeOutline(S.getPath(e), parseFloat(cs.strokeWidth), { join: cs.strokeLinejoin, cap: cs.strokeLinecap, miter: +cs.strokeMiterlimit });
    dashed ||= cs.strokeDasharray !== 'none';
    const p = S.el('path', { id: S.uid(ed.root, 'path'), transform: e.getAttribute('transform') }), s = S.css(e, 'stroke') || cs.stroke;
    S.setPath(p, out); p.style.setProperty('fill', s); p.style.setProperty('fill-opacity', cs.strokeOpacity); p.style.setProperty('stroke', 'none');
    if (cs.opacity !== '1') p.style.setProperty('opacity', cs.opacity);
    if (cs.fill === 'none') { p.id = e.id || p.id; e.replaceWith(p); map.set(e, p); }
    else { const g = S.el('g', { id: S.uid(ed.root, 'g') }); e.replaceWith(g); S.setCSS(e, 'stroke', 'none'); g.append(e, p); map.set(e, g); }
  }
  swapSel(map); commit('Stroke to path');
  if (dashed) say('Converted. Dashes became a solid outline.');
}
export function boolean(op) {
  if (!need(op === 'union' ? 1 : 2)) return;
  const l = shapesIn(ordered());
  if (!l.length || (l.length < 2 && op !== 'union')) { say('Path operations need shapes or paths; text and images are not supported.'); return; }
  if ((op === 'difference' || op === 'division') && l.length !== 2) { say(`${op === 'division' ? 'Division' : 'Difference'} needs exactly two objects.`); return; }
  const base = l[0], back = G.inv(S.toRoot(base, ed.root)), A = inRoot(base), B = l[1] && inRoot(l[1]);
  let res;
  if (op === 'division') res = [...splitShapes(booleanOp(A, B, 'difference', ruleOf(base), ruleOf(l[1]))), ...splitShapes(booleanOp(A, B, 'intersection', ruleOf(base), ruleOf(l[1])))];
  else {
    let acc = A, rule = ruleOf(base);
    if (l.length === 1) acc = booleanOp(A, [], 'union', rule);
    for (const e of l.slice(1)) { acc = booleanOp(acc, inRoot(e), op, rule, ruleOf(e)); rule = 'nonzero'; }
    res = [acc];
  }
  if (!res.some(r => r.length)) { say('The result is empty, so nothing was changed.'); return; }
  const holder = base.parentNode, mark = document.createComment(''); base.before(mark);
  const paths = res.map(r => { const p = S.el('path'); for (const a of base.attributes) if (!GEOM.includes(a.name) && a.namespaceURI !== S.SODI) p.setAttributeNodeNS(a.cloneNode()); S.setPath(p, G.mapPath(r, back)); S.setCSS(p, 'fill-rule', ''); return p; });
  l.forEach(e => e.remove());
  paths.forEach((p, i) => { if (i || !p.id) p.id = S.uid(ed.root, 'path'); holder.insertBefore(p, mark); });
  mark.remove();
  ed.sel.forEach(e => { if (S.isGroup(e) && !S.kids(e).length) e.remove(); });
  S.vacuum(ed.root); select(paths); commit(op[0].toUpperCase() + op.slice(1));
}
function combine() {
  const l = shapesIn(ordered());
  if (l.length < 2) { say('Select at least 2 paths to combine.'); return; }
  const m = G.inv(S.toRoot(l[0], ed.root)), p = asPath(l[0], l.flatMap(inRoot).length ? G.mapPath(l.flatMap(inRoot), m) : []);
  l.slice(1).forEach(e => e.remove()); S.setCSS(p, 'fill-rule', 'evenodd');
  ed.sel.forEach(e => { if (S.isGroup(e) && !S.kids(e).length) e.remove(); });
  select([p]); commit('Combine');
}
function breakApart(holes) {
  const out = [];
  let n = 0;
  for (const e of ed.sel) {
    const subs = S.isShape(e) && S.getPath(e), parts = subs && (holes ? splitShapes(subs.filter(s => s.nodes.length > 1)) : subs.map(s => [s]));
    if (!parts || parts.length < 2) { out.push(e); continue; }
    n++;
    for (const s of parts) { const p = e.cloneNode(); p.removeAttribute('d'); S.set(p, { id: S.uid(ed.root, 'path') }); e.before(p); const q = asPath(p, s); out.push(q); }
    e.remove();
  }
  if (!n) { say('Nothing to break apart: select a path with several subpaths.'); return; }
  select(out); commit(holes ? 'Split path' : 'Break apart');
}
function editPaths(fn, label) {
  const l = shapesIn(ed.sel), map = new Map();
  if (!l.length) { say('Select a path first.'); return; }
  let empty = false;
  for (const e of l) { const r = fn(S.getPath(e), e); if (r.length) map.set(e, asPath(e, r)); else empty = true; }
  swapSel(map); commit(label);
  if (empty) say('An object would have vanished, so it was left unchanged.');
}
export const offsetBy = px => editPaths((s, e) => offsetPath(s, px / ed.doc.scale / (Math.sqrt(Math.abs(G.det(S.toRoot(e, ed.root)))) || 1), ruleOf(e)), px > 0 ? 'Outset' : 'Inset');
const simplify = () => editPaths(s => { const b = G.pathBox(s); return G.simplifyPath(s, Math.hypot(b.w, b.h) * .003); }, 'Simplify');

// ---------- clip, mask, text on path, links ----------
function setClip(kind) {
  if (!need(2)) return;
  const l = ordered(), top = l.pop(), M = S.toRoot(top, ed.root), tag = kind === 'clip' ? 'clipPath' : 'mask', prop = kind === 'clip' ? 'clip-path' : 'mask';
  if (kind === 'clip' && !S.leaves(top).every(e => S.isShape(e) || e.localName === 'text')) { say('The topmost object must be a shape, path or text to clip with it.'); return; }
  for (const e of l) {
    const c = S.el(tag, { id: S.uid(ed.root, tag), [tag + 'Units']: 'userSpaceOnUse' }), inside = G.inv(S.toRoot(e, ed.root));
    for (const x of kind === 'clip' ? S.leaves(top) : [top]) { // clipPath cannot contain groups
      const n = x.cloneNode(true); S.setLocal(n, G.mul(inside, x === top ? M : S.toRoot(x, ed.root))); S.adopt(ed.root, [n]); c.append(n);
    }
    if (kind === 'mask') { const b = visual(e, inside); S.set(c, { x: G.num(b.x), y: G.num(b.y), width: G.num(b.w), height: G.num(b.h) }); }
    S.defs(ed.root).append(c); S.setCSS(e, prop, `url(#${c.id})`);
  }
  top.remove(); select(l); commit(kind === 'clip' ? 'Set clip' : 'Set mask');
}
const visual = (e, m) => { const b = S.visualBox(e, ed.root) || { x: 0, y: 0, w: 1, h: 1 }; return G.boxOf(G.corners(b).map(p => G.apply(m, p))); };
function releaseClip(kind) {
  const prop = kind === 'clip' ? 'clip-path' : 'mask', out = [...ed.sel];
  let n = 0;
  for (const e of ed.sel) {
    const c = S.byId(ed.root, S.refId(S.css(e, prop)));
    if (!c) continue;
    n++; S.setCSS(e, prop, '');
    for (const x of S.kids(c).reverse()) { const y = x.cloneNode(true); S.adopt(ed.root, [y]); S.setLocal(y, G.mul(S.local(e), S.local(x))); e.after(y); out.push(y); }
  }
  if (!n) { say(`No ${kind} to release in the selection.`); return; }
  S.vacuum(ed.root); select(out); commit(`Release ${kind}`);
}
function textOnPath() {
  const t = ed.sel.find(e => e.localName === 'text'), p = ed.sel.find(S.isShape);
  if (!t || !p) { say('Select a text and a path.'); return; }
  const path = p.localName === 'path' ? p : asPath(p); path.id ||= S.uid(ed.root, 'path');
  const text = [...t.querySelectorAll('tspan')].map(x => x.textContent).join(' ') || t.textContent;
  // textPath uses the path's own transform, so match the text to the path's surroundings
  S.setLocal(t, G.mul(G.inv(S.toRoot(t.parentNode, ed.root)), S.toRoot(path.parentNode, ed.root)));
  t.removeAttribute('x'); t.removeAttribute('y');
  t.replaceChildren(S.el('textPath', { id: S.uid(ed.root, 'textPath'), 'xlink:href': '#' + path.id }, text));
  select([t]); commit('Put text on path');
}
function textOffPath() {
  for (const t of ed.sel) { const p = t.querySelector?.('textPath'); if (!p) continue; const b = t.getBBox(); S.set(t, { x: G.num(b.x), y: G.num(b.y + b.height) }); t.replaceChildren(S.el('tspan', { 'sodipodi:role': 'line', x: G.num(b.x), y: G.num(b.y + b.height) }, p.textContent)); }
  commit('Remove text from path');
}

// ---------- layers ----------
export function addLayer(where = 'above') {
  const cur = ed.doc.layer, n = ed.doc.layers().length + 1, name = prompt('Layer name:', `Layer ${n}`);
  if (name === null) return;
  const g = S.el('g', { id: S.uid(ed.root, 'layer'), 'inkscape:groupmode': 'layer', 'inkscape:label': name || `Layer ${n}` });
  if (!cur) ed.root.append(g); else if (where === 'above') cur.after(g); else if (where === 'below') cur.before(g); else cur.append(g);
  ed.doc.layerId = g.id; ed.doc.entered = null; select([]); ed.doc.layerId = g.id; commit('Add layer');
}
function moveToLayer(d) {
  if (!need(1)) return;
  const ls = ed.doc.layers(), i = ls.indexOf(ed.doc.layer) + d, t = ls[i];
  if (!t) { say(d > 0 ? 'No layer above the current one.' : 'No layer below the current one.'); return; }
  const m = G.inv(S.toRoot(t, ed.root));
  for (const e of ordered()) { S.setLocal(e, G.mul(m, S.toRoot(e, ed.root))); t.append(e); }
  ed.doc.layerId = t.id; select(ed.sel); commit('Move to layer');
}
function layerOrder(d) { const l = ed.doc.layer, n = l && (d > 0 ? l.nextElementSibling : l.previousElementSibling); if (!n || !S.isLayer(n)) { say('The layer cannot move further.'); return; } d > 0 ? n.after(l) : n.before(l); commit(d > 0 ? 'Raise layer' : 'Lower layer'); }
function deleteLayer() { const l = ed.doc.layer; if (!l) return; l.remove(); ed.doc.layerId = ''; ed.doc.entered = null; select([]); commit('Delete layer'); }
export function toggleHidden(e, on = !S.hidden(e)) { e.removeAttribute('display'); S.setCSS(e, 'display', on ? 'none' : ''); if (S.isLayer(e) && !on) e.style.display = 'inline'; select(ed.sel.filter(usable)); commit(on ? 'Hide' : 'Show'); }
export function toggleLocked(e) { S.set(e, { 'sodipodi:insensitive': S.locked(e) ? null : 'true' }); select(ed.sel.filter(usable)); commit(S.locked(e) ? 'Lock' : 'Unlock'); }

// ---------- page ----------
export function setPage(b, unit = ed.doc.unit, scale = ed.doc.scale) {
  if (!(b.w > 0 && b.h > 0)) return;
  const u = G.UNITS[unit] ? unit : 'px', f = scale / G.UNITS[u];
  S.set(ed.root, { width: G.num(b.w * f) + u, height: G.num(b.h * f) + u, viewBox: [b.x, b.y, b.w, b.h].map(v => G.num(v)).join(' ') });
  S.set(ed.doc.view(), { 'inkscape:document-units': u });
  commit('Resize page'); view();
}

// ---------- export ----------
export async function render(area, w, h, { only = null, background = null, change = null } = {}) {
  const c = S.plain(ed.root);
  if (only) { // keep the chosen objects, their ancestors and all definitions
    const live = [...ed.root.querySelectorAll('*')], marks = new Map(live.map((e, i) => [e, i])), keep = new Set();
    for (const e of only) { for (let p = e; p && p !== ed.root; p = p.parentElement) keep.add(marks.get(p)); e.querySelectorAll('*').forEach(x => keep.add(marks.get(x))); }
    const full = ed.root.cloneNode(true);
    [...full.querySelectorAll('*')].forEach((e, i) => { if (S.drawable(e) && !e.closest('defs') && !keep.has(i)) S.setCSS(e, 'display', 'none'); });
    c.replaceChildren(...S.plain(full).childNodes);
  }
  change?.(c); // works on the copy, not on the document
  S.set(c, { viewBox: `${area.x} ${area.y} ${area.w} ${area.h}`, width: w, height: h, preserveAspectRatio: 'none' });
  c.removeAttribute('style');
  const url = URL.createObjectURL(new Blob([S.serialize(c)], { type: 'image/svg+xml' }));
  try {
    const img = new Image(); img.src = url; await img.decode();
    const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
    const x = cv.getContext('2d');
    if (background) { x.fillStyle = background; x.fillRect(0, 0, w, h); }
    x.drawImage(img, 0, 0, w, h);
    return cv;
  } finally { URL.revokeObjectURL(url); }
}
function print() {
  ed.tool?.finish?.();
  const c = S.plain(ed.root); c.style.overflow = 'hidden';
  const st = document.createElement('style'); st.textContent = `@page{size:${ed.root.getAttribute('width')} ${ed.root.getAttribute('height')};margin:0}`;
  $('print').replaceChildren(st, c);
  window.addEventListener('afterprint', () => $('print').replaceChildren(), { once: true });
  window.print();
}

// ---------- filters ----------
const F = S.el;
const matrixFilter = values => () => [F('feColorMatrix', { type: 'matrix', values })];
const filter = (name, prims) => () => { if (!need(1)) return; P.addFilter(name, prims); S.vacuum(ed.root); commit(`Filter: ${name}`); };
const px = n => G.num(n / ed.doc.scale);

const dlg = id => emit('panel', id);
const toggle = (key, name) => () => { ed.prefs[key] = !ed.prefs[key]; emit('prefs'); draw(); say(`${name} ${ed.prefs[key] ? 'on' : 'off'}`); };

// id: [label, action, shortcut, icon]
export const commands = {
  new: ['New', () => newDoc(), 'ctrl+alt+n', 'new'],
  open: ['Open…', openPicker, 'ctrl+o', 'open'],
  import: ['Import…', () => $('importFile').click(), 'ctrl+i', 'import'],
  save: ['Save', () => writeFile(ed.doc), 'ctrl+s', 'save'],
  saveAs: ['Save As…', () => writeFile(ed.doc, true), 'ctrl+shift+s'],
  savePlain: ['Save Plain SVG Copy', () => download(new Blob([fileText(S.plain(ed.root))], { type: 'image/svg+xml' }), ed.doc.name.replace(/(\.svg)?$/i, '-plain.svg'))],
  export: ['Export…', () => dlg('export'), 'ctrl+shift+e', 'export'],
  print: ['Print…', print, 'ctrl+p', 'print'],
  rename: ['Rename Document…', () => { const n = prompt('Document name:', ed.doc.name); if (n?.trim()) { ed.doc.name = n.trim(); ed.doc.handle = null; emit('docs'); } }],
  cleanup: ['Clean Up Document', () => { const n = S.vacuum(ed.root); commit('Clean up document'); say(`Removed ${plural(n, 'unused definition')}`); }],
  docprops: ['Document Properties…', () => dlg('document'), 'ctrl+shift+d', 'document'],
  close: ['Close', () => closeDoc(ed.doc)],

  undo: ['Undo', undo, 'ctrl+z', 'undo'], redo: ['Redo', redo, 'ctrl+shift+z', 'redo'], history: ['Undo History…', () => dlg('history'), 'ctrl+shift+h'],
  cut: ['Cut', () => { if (copy()) { navigator.clipboard?.writeText(ed.clip.text).catch(() => {}); remove('Cut'); } }, '', 'cut', 'Ctrl+X'],
  copy: ['Copy', () => { if (copy()) navigator.clipboard?.writeText(ed.clip.text).catch(() => {}); }, '', 'copy', 'Ctrl+C'],
  paste: ['Paste', () => paste(), '', 'paste', 'Ctrl+V'],
  pasteInPlace: ['Paste In Place', () => paste(true), 'ctrl+alt+v'],
  pasteStyle: ['Paste Style', () => { if (!ed.clip) { say('Copy an object first.'); return; } if (need(1)) { const n = ed.clip.defs.map(d => d.cloneNode(true)), holder = S.el('g', {}); for (const [k, v] of Object.entries(ed.clip.style)) holder.style.setProperty(k, v); S.adopt(ed.root, [holder], n); const p = {}; for (const k of holder.style) if (!/^(display|clip-path|mask|filter|font|text|line-height|letter)/.test(k)) p[k] = holder.style.getPropertyValue(k); P.style(p, 'Paste style'); } }, 'ctrl+shift+v'],
  duplicate: ['Duplicate', duplicate, 'ctrl+d', 'duplicate'], clone: ['Create Clone', clone, 'alt+d', 'clone'], unlink: ['Unlink Clone', unlink, 'alt+shift+d', 'unlink'],
  delete: ['Delete', () => remove(), 'delete', 'delete'],
  selectAll: ['Select All', () => { if (ed.tool?.selectAll?.()) return; const l = ed.doc.layer; select(ed.doc.entered ? objects() : l && usable(l) ? objects(l) : objects()); }, 'ctrl+a', 'selectall'],
  selectAllLayers: ['Select All in All Layers', () => { ed.doc.entered = null; select(objects()); }, 'ctrl+alt+a', 'selectlayers'],
  invert: ['Invert Selection', () => { const s = new Set(ed.sel); select(objects().filter(e => !s.has(e))); }, '!'],
  sameFill: ['Select Same Fill Colour', () => { if (!need(1)) return; const f = e => getComputedStyle(S.leaves(e)[0] || e).fill, v = f(ed.sel[0]); select(objects().filter(e => f(e) === v)); }],
  sameStroke: ['Select Same Stroke Colour', () => { if (!need(1)) return; const f = e => getComputedStyle(S.leaves(e)[0] || e).stroke, v = f(ed.sel[0]); select(objects().filter(e => f(e) === v)); }],
  deselect: ['Deselect', () => select([]), '', 'deselect', 'Esc'],
  pageToSel: ['Resize Page to Selection', () => { const l = ed.sel.length ? ed.sel : objects(), b = G.unionBox(l.map(e => S.visualBox(e, ed.root))); if (b) setPage(b); }, 'ctrl+shift+r'],
  source: ['Edit SVG Source…', () => emit('source')], xml: ['Object Attributes (XML)…', () => dlg('xml'), 'ctrl+shift+x', 'xml'],

  zoomIn: ['Zoom In', () => zoomTo(ed.doc.cam.z * Math.SQRT2), '+', 'zoomin'], zoomOut: ['Zoom Out', () => zoomTo(ed.doc.cam.z / Math.SQRT2), '-', 'zoomout'],
  zoom1: ['Zoom 1:1', () => zoomTo(1), '1'], zoom2: ['Zoom 2:1', () => zoomTo(2), '2'],
  zoomSel: ['Zoom Selection', () => fitBox(selBox()), '3', 'zoomsel'], zoomDraw: ['Zoom Drawing', () => fitBox(drawingBox() || ed.doc.vb), '4', 'zoomdraw'], zoomPage: ['Zoom Page', fit, '5', 'zoompage'],
  grid: ['Page Grid', toggle('grid', 'Grid'), '#', 'grid'], snap: ['Snapping', toggle('snap', 'Snapping'), '%', 'snap'],
  clearGuides: ['Delete All Guides', () => { guides().forEach(g => g.g.remove()); commit('Delete guides'); }],
  pageGuides: ['Create Guides Around the Page', () => { const v = ed.doc.vb; setGuide(null, 'x', v.x); setGuide(null, 'x', v.x + v.w); setGuide(null, 'y', v.y); setGuide(null, 'y', v.y + v.h); commit('Create guides'); }],
  outline: ['Outline Display Mode', () => { $('viewport').classList.toggle('outline'); }, 'ctrl+5'],

  addLayer: ['Add Layer…', () => addLayer(), 'ctrl+shift+n', 'layeradd'], layers: ['Layers and Objects…', () => dlg('layers'), 'ctrl+shift+l', 'layers'],
  layerUp: ['Raise Layer', () => layerOrder(1), 'ctrl+shift+pageup'], layerDown: ['Lower Layer', () => layerOrder(-1), 'ctrl+shift+pagedown'], layerDelete: ['Delete Current Layer', deleteLayer],
  toLayerUp: ['Move Selection to Layer Above', () => moveToLayer(1), 'shift+pageup'], toLayerDown: ['Move Selection to Layer Below', () => moveToLayer(-1), 'shift+pagedown'],
  hideLayer: ['Show/Hide Current Layer', () => ed.doc.layer && toggleHidden(ed.doc.layer)], lockLayer: ['Lock/Unlock Current Layer', () => ed.doc.layer && toggleLocked(ed.doc.layer)],

  fillStroke: ['Fill and Stroke…', () => dlg('fill'), 'ctrl+shift+f', 'fillstroke'], transformDlg: ['Transform…', () => dlg('transform'), 'ctrl+shift+m', 'transform'], alignDlg: ['Align and Distribute…', () => dlg('align'), 'ctrl+shift+a', 'align'],
  group: ['Group', group, 'ctrl+g', 'group'], ungroup: ['Ungroup', ungroup, 'ctrl+shift+g', 'ungroup'],
  enter: ['Enter Group', () => { if (ed.sel[0] && S.isGroup(ed.sel[0])) { ed.doc.entered = ed.sel[0]; select([]); say('Entered group. Press Esc or double-click empty canvas to leave.'); } }, 'ctrl+enter'],
  clip: ['Set Clip', () => setClip('clip')], unclip: ['Release Clip', () => releaseClip('clip')], mask: ['Set Mask', () => setClip('mask')], unmask: ['Release Mask', () => releaseClip('mask')],
  top: ['Raise to Top', () => order('top'), 'home', 'top'], raise: ['Raise', () => order('up'), 'pageup', 'raise'], lower: ['Lower', () => order('down'), 'pagedown', 'lower'], bottom: ['Lower to Bottom', () => order('bottom'), 'end', 'bottom'],
  ccw: ['Rotate 90° Anticlockwise', () => turn(-90), 'ctrl+[', 'ccw'], cw: ['Rotate 90° Clockwise', () => turn(90), 'ctrl+]', 'cw'],
  flipH: ['Flip Horizontal', () => flip(-1, 1), 'h', 'fliph'], flipV: ['Flip Vertical', () => flip(1, -1), 'v', 'flipv'],
  hide: ['Hide', () => { if (!need(1)) return; ed.sel.forEach(e => S.setCSS(e, 'display', 'none')); select([]); commit('Hide'); }],
  showAll: ['Unhide All', () => { ed.root.querySelectorAll('*').forEach(e => { if (S.drawable(e) && S.hidden(e)) { e.removeAttribute('display'); S.setCSS(e, 'display', S.isLayer(e) ? 'inline' : ''); } }); commit('Unhide all'); }],
  lock: ['Lock', () => { if (!need(1)) return; ed.sel.forEach(e => S.set(e, { 'sodipodi:insensitive': 'true' })); select([]); commit('Lock'); }],
  unlockAll: ['Unlock All', () => { ed.root.querySelectorAll('*').forEach(e => { if (S.drawable(e) && S.locked(e)) S.set(e, { 'sodipodi:insensitive': null }); }); commit('Unlock all'); }],

  toPath: ['Object to Path', toPath, 'ctrl+shift+c'], strokePath: ['Stroke to Path', strokeToPath, 'ctrl+alt+c'],
  union: ['Union', () => boolean('union'), 'ctrl++'], difference: ['Difference', () => boolean('difference'), 'ctrl+-'], intersection: ['Intersection', () => boolean('intersection'), 'ctrl+*'],
  exclusion: ['Exclusion', () => boolean('exclusion'), 'ctrl+^'], division: ['Division', () => boolean('division'), 'ctrl+/'],
  combine: ['Combine', combine, 'ctrl+k'], breakApart: ['Break Apart', () => breakApart(false), 'ctrl+shift+k'], splitPath: ['Split Path', () => breakApart(true)],
  inset: ['Inset', () => offsetBy(-2), 'ctrl+('], outset: ['Outset', () => offsetBy(2), 'ctrl+)'],
  offset: ['Offset by…', () => { const v = prompt(`Offset in ${ed.prefs.unit} (negative shrinks):`, '2'); if (v === null) return; const n = G.parseQuantity(v, ed.prefs.unit); if (n) offsetBy(n * G.UNITS[ed.prefs.unit]); }],
  simplify: ['Simplify', simplify, 'ctrl+l'], reverse: ['Reverse', () => editPaths(s => G.reversePath(s), 'Reverse path'), 'shift+r'],

  textDlg: ['Text and Font…', () => dlg('text'), 'ctrl+shift+t', 'textdlg'], textPath: ['Put on Path', textOnPath], textUnpath: ['Remove from Path', textOffPath],

  fBlur: ['Blur', filter('Blur', () => [F('feGaussianBlur', { stdDeviation: px(4) })])],
  // Built from basic steps: Inkscape does not know feDropShadow.
  fShadow: ['Drop Shadow', filter('Drop shadow', () => [F('feGaussianBlur', { in: 'SourceAlpha', stdDeviation: px(3), result: 'blur' }), F('feOffset', { in: 'blur', dx: px(4), dy: px(4), result: 'off' }), F('feFlood', { 'flood-color': '#000000', 'flood-opacity': '.5', result: 'ink' }), F('feComposite', { in: 'ink', in2: 'off', operator: 'in', result: 'shadow' }), F('feMerge', {}, F('feMergeNode', { in: 'shadow' }), F('feMergeNode', { in: 'SourceGraphic' }))])],
  fGlow: ['Glow', filter('Glow', () => [F('feGaussianBlur', { stdDeviation: px(6), result: 'b' }), F('feMerge', {}, F('feMergeNode', { in: 'b' }), F('feMergeNode', { in: 'SourceGraphic' }))])],
  fGrey: ['Greyscale', filter('Greyscale', () => [F('feColorMatrix', { type: 'saturate', values: '0' })])],
  fSepia: ['Sepia', filter('Sepia', matrixFilter('.393 .769 .189 0 0 .349 .686 .168 0 0 .272 .534 .131 0 0 0 0 0 1 0'))],
  fInvert: ['Invert', filter('Invert', matrixFilter('-1 0 0 0 1 0 -1 0 0 1 0 0 -1 0 1 0 0 0 1 0'))],
  fRough: ['Roughen Edges', filter('Roughen', () => [F('feTurbulence', { type: 'fractalNoise', baseFrequency: G.num(.04 * ed.doc.scale), numOctaves: 3, result: 'n' }), F('feDisplacementMap', { in: 'SourceGraphic', in2: 'n', scale: px(12), xChannelSelector: 'R', yChannelSelector: 'G' })])],
  fNone: ['Remove Filters', () => { if (!need(1)) return; ed.sel.forEach(e => S.setCSS(e, 'filter', '')); S.vacuum(ed.root); commit('Remove filters'); }],

  shortcuts: ['Keys and Mouse Reference', () => emit('shortcuts'), '?'], about: ['About Inky', () => emit('about')],
};
export function run(id) { const c = commands[id]; if (!c) return; if (!['undo', 'redo', 'delete', 'selectAll'].includes(id)) ed.tool?.beforeCommand?.(id); c[1](); }

export const menus = {
  File: ['new', 'open', 'import', '-', 'save', 'saveAs', 'savePlain', 'export', 'print', '-', 'rename', 'cleanup', 'docprops', '-', 'close'],
  Edit: ['undo', 'redo', 'history', '-', 'cut', 'copy', 'paste', 'pasteInPlace', 'pasteStyle', '-', 'duplicate', 'clone', 'unlink', 'delete', '-', 'selectAll', 'selectAllLayers', 'invert', 'sameFill', 'sameStroke', 'deselect', '-', 'pageToSel', 'pageGuides', 'clearGuides', '-', 'xml', 'source'],
  View: ['zoomIn', 'zoomOut', 'zoom1', 'zoom2', 'zoomSel', 'zoomDraw', 'zoomPage', '-', 'grid', 'snap', 'outline'],
  Layer: ['addLayer', 'layerDelete', '-', 'hideLayer', 'lockLayer', '-', 'toLayerUp', 'toLayerDown', '-', 'layerUp', 'layerDown', '-', 'layers'],
  Object: ['fillStroke', 'transformDlg', 'alignDlg', '-', 'group', 'ungroup', 'enter', '-', 'clip', 'unclip', 'mask', 'unmask', '-', 'top', 'raise', 'lower', 'bottom', '-', 'ccw', 'cw', 'flipH', 'flipV', '-', 'hide', 'showAll', 'lock', 'unlockAll'],
  Path: ['toPath', 'strokePath', '-', 'union', 'difference', 'intersection', 'exclusion', 'division', '-', 'combine', 'breakApart', 'splitPath', '-', 'inset', 'outset', 'offset', '-', 'simplify', 'reverse'],
  Text: ['textDlg', '-', 'textPath', 'textUnpath'],
  Filters: ['fBlur', 'fShadow', 'fGlow', '-', 'fGrey', 'fSepia', 'fInvert', 'fRough', '-', 'fNone'],
  Help: ['shortcuts', 'about'],
};
