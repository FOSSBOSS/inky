// Reading and writing fills, strokes and gradients.
import * as G from './geom.js';
import * as S from './svg.js';
import { ed, commit, emit, say, strokeWidth } from './editor.js';

// ---------- colour ----------
const probe = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
export function parseColor(c) {
  probe.fillStyle = '#000'; probe.fillStyle = c;
  const v = probe.fillStyle, m = /^#(..)(..)(..)$/.exec(v);
  if (m) return { r: parseInt(m[1], 16), g: parseInt(m[2], 16), b: parseInt(m[3], 16), a: 1 };
  const n = (v.match(/[\d.]+/g) || [0, 0, 0]).map(Number);
  return { r: n[0], g: n[1], b: n[2], a: n[3] ?? 1 };
}
export const hex = ({ r, g, b }) => '#' + [r, g, b].map(v => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('');
export function toHSL({ r, g, b }) {
  r /= 255; g /= 255; b /= 255;
  const M = Math.max(r, g, b), m = Math.min(r, g, b), d = M - m, l = (M + m) / 2;
  const h = !d ? 0 : M === r ? ((g - b) / d + 6) % 6 : M === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: h * 60, s: d ? d / (1 - Math.abs(2 * l - 1)) * 100 : 0, l: l * 100 };
}
export function fromHSL({ h, s, l }) {
  s /= 100; l /= 100;
  const f = n => { const q = (n + h / 30) % 12; return 255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(q - 3, 9 - q, 1))); };
  return { r: f(0), g: f(8), b: f(4) };
}

// ---------- plain styles ----------
export const targets = () => [...new Set(ed.sel.flatMap(S.leaves))];
export function style(props, label = 'Set style', quiet = false) {
  for (const e of targets()) for (const [k, v] of Object.entries(props)) S.setCSS(e, k, v);
  for (const k of Object.keys(ed.style)) if (k in props && !String(props[k]).startsWith('url')) ed.style[k] = String(props[k] ?? '');
  if (quiet) return;
  if (ed.sel.length) commit(label); else emit('selection');
}

/** What an element is painted with: {type, color, alpha, grad}. */
export function getPaint(e, prop) {
  const v = getComputedStyle(e)[prop], alpha = +getComputedStyle(e)[prop + 'Opacity'];
  const id = S.refId(v);
  if (id) {
    const grad = S.byId(ed.root, id);
    if (grad?.localName === 'linearGradient') return { type: 'linear', grad, alpha };
    if (grad?.localName === 'radialGradient') return { type: 'radial', grad, alpha };
    return { type: 'other', name: grad?.localName || 'missing', alpha };
  }
  if (!v || v === 'none') return { type: 'none', alpha };
  const c = parseColor(v);
  return { type: 'flat', color: hex(c), alpha: alpha * c.a };
}
/** Paint shared by the whole selection; mixed is true when objects differ. */
export function currentPaint(prop) {
  const t = targets();
  if (!t.length) return { type: ed.style[prop] === 'none' ? 'none' : 'flat', color: ed.style[prop], alpha: +ed.style[prop + '-opacity'] || 0, empty: true };
  const p = getPaint(t[0], prop), key = q => [q.type, q.color, q.alpha, q.grad?.id].join();
  return { ...p, mixed: t.slice(1, 200).some(e => key(getPaint(e, prop)) !== key(p)) };
}

// ---------- gradients ----------
const chainOf = g => { const c = []; while (g && !c.includes(g)) { c.push(g); g = S.byId(ed.root, S.href(g)); } return c; };
export const stopsOf = g => { for (const x of chainOf(g)) { const s = [...x.children].filter(c => c.localName === 'stop'); if (s.length) return s; } return []; };
export const stopData = s => {
  const c = parseColor(S.css(s, 'stop-color') || '#000'), o = S.css(s, 'stop-opacity');
  let t = s.getAttribute('offset') || '0';
  t = t.includes('%') ? parseFloat(t) / 100 : parseFloat(t);
  return { t: Math.min(1, Math.max(0, t || 0)), color: hex(c), alpha: o === '' ? c.a : +o };
};
/** Geometry in the element's own coordinates: {a, b} for linear, {c, u, v} for radial. */
export function gradientShape(e, prop) {
  const p = getPaint(e, prop), g = p.grad;
  if (!g) return null;
  const get = k => chainOf(g).map(x => x.getAttribute(k)).find(v => v !== null), user = get('gradientUnits') === 'userSpaceOnUse', vb = ed.doc.vb;
  const val = (k, d, size) => { const v = get(k) ?? d; return String(v).includes('%') ? parseFloat(v) / 100 * (user ? size : 1) : parseFloat(v); };
  const holder = chainOf(g).find(x => x.hasAttribute('gradientTransform')), list = holder?.gradientTransform?.baseVal;
  let m = G.I;
  for (let i = 0; list && i < list.numberOfItems; i++) m = G.mul(m, list.getItem(i).matrix);
  if (!user) { const b = e.getBBox(); m = G.mul({ a: b.width || 1, b: 0, c: 0, d: b.height || 1, e: b.x, f: b.y }, m); }
  if (p.type === 'linear') {
    const x1 = val('x1', '0%', vb.w), y1 = val('y1', '0%', vb.h), x2 = val('x2', '100%', vb.w), y2 = val('y2', '0%', vb.h);
    const a = G.apply(m, G.pt(x1, y1)), b = G.apply(m, G.pt(x2, y2)), o = G.apply(m, G.pt(x1 - (y2 - y1), y1 + x2 - x1));
    const nx = -(o.y - a.y), ny = o.x - a.x, l = nx * nx + ny * ny || 1, d = ((b.x - a.x) * nx + (b.y - a.y) * ny) / l; // keep colour bands where they were
    return { type: 'linear', a, b: G.pt(a.x + nx * d, a.y + ny * d) };
  }
  const cx = val('cx', '50%', vb.w), cy = val('cy', '50%', vb.h), r = val('r', '50%', Math.hypot(vb.w, vb.h) / Math.SQRT2);
  return { type: 'radial', c: G.apply(m, G.pt(cx, cy)), u: G.apply(m, G.pt(cx + r, cy)), v: G.apply(m, G.pt(cx, cy + r)) };
}
function writeShape(g, s) {
  const n = G.num;
  if (s.type === 'linear') S.set(g, { gradientUnits: 'userSpaceOnUse', gradientTransform: null, x1: n(s.a.x), y1: n(s.a.y), x2: n(s.b.x), y2: n(s.b.y) });
  else S.set(g, { gradientUnits: 'userSpaceOnUse', cx: '0', cy: '0', r: '1', fx: null, fy: null, gradientTransform: `matrix(${[s.u.x - s.c.x, s.u.y - s.c.y, s.v.x - s.c.x, s.v.y - s.c.y, s.c.x, s.c.y].map(v => n(v)).join(',')})` });
}
export const makeStop = (t, color, alpha) => { const s = S.el('stop', { offset: G.num(t, 4) }); s.style.setProperty('stop-color', color); s.style.setProperty('stop-opacity', String(alpha)); return s; };
/** A gradient that belongs to this element alone, in a normalised form that is easy to edit. */
export function ownGradient(e, prop) {
  const p = getPaint(e, prop), old = p.grad;
  if (!old) return null;
  const s = gradientShape(e, prop), uses = [...ed.root.querySelectorAll('*')].filter(n => ['fill', 'stroke'].some(k => S.refId(S.css(n, k)) === old.id) || S.href(n) === old.id).length;
  if (uses <= 1 && !S.href(old) && S.css(e, prop)) { writeShape(old, s); return old; }
  const g = S.el(old.localName, { id: S.uid(ed.root, old.localName), spreadMethod: chainOf(old).map(x => x.getAttribute('spreadMethod')).find(Boolean) });
  g.append(...stopsOf(old).map(x => { const d = stopData(x); return makeStop(d.t, d.color, d.alpha); }));
  writeShape(g, s);
  S.defs(ed.root).append(g);
  S.setCSS(e, prop, `url(#${g.id})`);
  return g;
}
export function setGradientShape(e, prop, s) { const g = ownGradient(e, prop); if (g) writeShape(g, s); }
/** Give an element a new gradient, keeping its stops or colour. */
export function makeGradient(e, prop, type, shape) {
  const p = getPaint(e, prop), b = e.getBBox(), c = G.pt(b.x + b.width / 2, b.y + b.height / 2);
  const g = S.el(type + 'Gradient', { id: S.uid(ed.root, type + 'Gradient') });
  if (p.grad) g.append(...stopsOf(p.grad).map(x => { const d = stopData(x); return makeStop(d.t, d.color, d.alpha); }));
  else { const col = p.type === 'flat' ? p.color : '#3771c8'; g.append(makeStop(0, col, 1), makeStop(1, col, 0)); }
  writeShape(g, shape || (type === 'linear' ? { type, a: G.pt(b.x, c.y), b: G.pt(b.x + b.width, c.y) } : { type, c, u: G.pt(c.x + (b.width / 2 || 1), c.y), v: G.pt(c.x, c.y + (b.height / 2 || 1)) }));
  S.defs(ed.root).append(g);
  S.setCSS(e, prop, `url(#${g.id})`);
  return g;
}
/**
 * Taking the fill off something that has no stroke would make it vanish as soon as it is deselected,
 * so it gets a black outline instead. Removing the stroke afterwards still works, with a warning.
 */
function keepVisible(prop) {
  const bare = targets().filter(e => ['fill', 'stroke'].every(p => getPaint(e, p).type === 'none'));
  if (prop === 'fill') {
    for (const e of bare) {
      const scale = Math.sqrt(Math.abs(G.det(S.toRoot(e, ed.root)))) || 1;
      S.setCSS(e, 'stroke', '#000000'); S.setCSS(e, 'stroke-width', String(G.num(+strokeWidth() / scale)));
    }
    if (ed.style.fill === 'none' && ed.style.stroke === 'none') ed.style.stroke = '#000000';
    if (bare.length) return 'Fill removed. A black outline was added so the object stays visible; Shift+click a colour to change it.';
  } else if (bare.length) return 'No fill and no stroke: this object is now invisible unless it is selected. Click a colour to fill it.';
  return '';
}
export function setPaintType(prop, type) {
  if (!targets().length) { if (type === 'none' || type === 'flat') { ed.style[prop] = type === 'none' ? 'none' : prop === 'fill' ? '#3771c8' : '#000000'; if (type === 'none') keepVisible(prop); emit('selection'); } return; }
  for (const e of targets()) {
    const p = getPaint(e, prop);
    if (type === 'none') S.setCSS(e, prop, 'none');
    else if (type === 'flat') { const s = p.grad && stopsOf(p.grad)[0]; S.setCSS(e, prop, s ? stopData(s).color : p.type === 'flat' ? p.color : '#000000'); }
    else if (p.type !== type) makeGradient(e, prop, type);
    else ownGradient(e, prop);
  }
  if (type === 'none' || type === 'flat') ed.style[prop] = getPaint(targets()[0], prop).color || 'none';
  const note = type === 'none' ? keepVisible(prop) : '';
  S.vacuum(ed.root);
  commit(`Set ${prop} to ${type}`);
  if (note) say(note);
}
/** Selected gradient stop, shared by the canvas tool and the panel. */
export const active = { stop: 0 };
export function editStops(prop, fn, label = 'Edit gradient', quiet = false) {
  for (const e of targets()) { const g = ownGradient(e, prop); if (g) fn(g, stopsOf(g)); }
  if (!quiet) commit(label);
}
export function setStop(prop, i, { color, alpha, t }, quiet) {
  editStops(prop, (g, st) => {
    const s = st[Math.min(i, st.length - 1)];
    if (!s) return;
    if (color !== undefined) S.setCSS(s, 'stop-color', color);
    if (alpha !== undefined) S.setCSS(s, 'stop-opacity', String(alpha));
    if (t !== undefined) { const lo = i ? stopData(st[i - 1]).t : 0, hi = i < st.length - 1 ? stopData(st[i + 1]).t : 1; s.setAttribute('offset', G.num(Math.min(hi, Math.max(lo, t)), 4)); }
  }, 'Edit gradient stop', quiet);
}
export function addStop(prop, t) {
  editStops(prop, (g, st) => {
    const d = st.map(stopData);
    if (d.length < 2) return;
    let i = t === undefined ? Math.min(active.stop, d.length - 2) : d.findIndex((x, j) => j < d.length - 1 && t >= x.t && t <= d[j + 1].t);
    if (i < 0) i = d.length - 2;
    const a = d[i], b = d[i + 1], at = t ?? (a.t + b.t) / 2, f = (at - a.t) / (b.t - a.t || 1), x = parseColor(a.color), y = parseColor(b.color);
    st[i].after(makeStop(at, hex({ r: x.r + (y.r - x.r) * f, g: x.g + (y.g - x.g) * f, b: x.b + (y.b - x.b) * f }), G.num(a.alpha + (b.alpha - a.alpha) * f, 3)));
    active.stop = i + 1;
  }, 'Add gradient stop');
}
export function removeStop(prop, i) { editStops(prop, (g, st) => { if (st.length > 2) st[i]?.remove(); }, 'Delete gradient stop'); active.stop = Math.max(0, i - 1); }
export function reverseStops(prop) { editStops(prop, (g, st) => { st.forEach(s => s.setAttribute('offset', G.num(1 - stopData(s).t, 4))); g.append(...st.reverse()); }, 'Reverse gradient'); }

/** Apply a colour to the fill or stroke; goes to the active stop when that paint is a gradient being edited. */
export function setColor(prop, color, alpha, quiet = false, label) {
  if (ed.toolName === 'gradient' && color !== 'none' && targets().some(e => getPaint(e, prop).grad)) return setStop(prop, active.stop, { color, alpha }, quiet);
  const p = { [prop]: color };
  if (alpha !== undefined) p[prop + '-opacity'] = String(G.num(alpha, 3));
  if (color !== 'none') return style(p, label || `Set ${prop} colour`, quiet);
  style(p, '', true);
  const note = keepVisible(prop);
  if (ed.sel.length) commit(`Remove ${prop}`); else emit('selection');
  if (note) say(note);
}

// ---------- blur and filters ----------
export function getBlur(e) { const f = S.byId(ed.root, S.refId(S.css(e, 'filter'))), b = f && f.children.length === 1 && f.querySelector('feGaussianBlur'); return b ? parseFloat(b.getAttribute('stdDeviation')) || 0 : 0; }
export function addFilter(name, prims, region = .5) {
  for (const e of ed.sel) {
    const p = prims(e), f = S.el('filter', { id: S.uid(ed.root, 'filter'), x: -region, y: -region, width: 1 + 2 * region, height: 1 + 2 * region, 'inkscape:label': name, style: 'color-interpolation-filters:sRGB' }, ...p);
    S.defs(ed.root).append(f);
    S.setCSS(e, 'filter', `url(#${f.id})`);
  }
}
export function setBlur(v, quiet) {
  for (const e of ed.sel) {
    const old = S.byId(ed.root, S.refId(S.css(e, 'filter')));
    if (!v) { S.setCSS(e, 'filter', ''); continue; }
    const b = e.getBBox(), pad = d => G.num(Math.min(10, 3 * v / (d || 1)) + .05, 3), attrs = { x: -pad(b.width), y: -pad(b.height), width: 1 + 2 * pad(b.width), height: 1 + 2 * pad(b.height) };
    if (old && getBlur(e)) { old.querySelector('feGaussianBlur').setAttribute('stdDeviation', G.num(v)); S.set(old, attrs); continue; }
    const f = S.el('filter', { id: S.uid(ed.root, 'filter'), ...attrs, style: 'color-interpolation-filters:sRGB' }, S.el('feGaussianBlur', { stdDeviation: G.num(v) }));
    S.defs(ed.root).append(f); S.setCSS(e, 'filter', `url(#${f.id})`);
  }
  if (!quiet) { S.vacuum(ed.root); commit('Change blur'); }
}

// ---------- markers ----------
const MARKERS = {
  arrow: ['M 0,-3 L 6,0 L 0,3 Z', 'fill:context-stroke;stroke:none'], stealth: ['M -2,-3 L 6,0 L -2,3 L 0,0 Z', 'fill:context-stroke;stroke:none'],
  open: ['M -1,-3 L 4,0 L -1,3', 'fill:none;stroke:context-stroke;stroke-width:1'], dot: ['M 2,0 A 2,2 0 1 1 -2,0 A 2,2 0 1 1 2,0 Z', 'fill:context-stroke;stroke:none'],
  square: ['M -2,-2 H 2 V 2 H -2 Z', 'fill:context-stroke;stroke:none'], bar: ['M 0,-3 V 3', 'fill:none;stroke:context-stroke;stroke-width:1'],
};
export const markerNames = ['none', ...Object.keys(MARKERS)];
export const getMarker = (e, where) => { const id = S.refId(S.css(e, 'marker-' + where)); return id ? id.replace(/^marker-/, '') : 'none'; };
export function setMarker(where, name) {
  if (name !== 'none' && !S.byId(ed.root, 'marker-' + name)) {
    const [d, style] = MARKERS[name];
    S.defs(ed.root).append(S.el('marker', { id: 'marker-' + name, viewBox: '-7 -7 14 14', markerWidth: 14, markerHeight: 14, refX: 0, refY: 0, orient: 'auto-start-reverse', 'inkscape:label': name }, S.el('path', { d, style })));
  }
  style({ ['marker-' + where]: name === 'none' ? '' : `url(#marker-${name})` }, 'Set marker');
}
