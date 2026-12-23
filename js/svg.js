// SVG DOM layer: creating, sanitising, reading and transforming elements.
import * as G from './geom.js';

export const NS = 'http://www.w3.org/2000/svg';
export const XLINK = 'http://www.w3.org/1999/xlink';
export const SODI = 'http://sodipodi.sourceforge.net/DTD/sodipodi-0.dtd';
export const INK = 'http://www.inkscape.org/namespaces/inkscape';
const XMLNS = 'http://www.w3.org/2000/xmlns/';
const INERT = new Set([SODI, INK, 'http://www.w3.org/1999/02/22-rdf-syntax-ns#', 'http://creativecommons.org/ns#', 'http://web.resource.org/cc/', 'http://purl.org/dc/elements/1.1/']);

export function set(e, attrs) {
  for (const [k, v] of Object.entries(attrs)) {
    const ns = k.startsWith('sodipodi:') ? SODI : k.startsWith('inkscape:') ? INK : k === 'xlink:href' ? XLINK : k === 'xml:space' ? 'http://www.w3.org/XML/1998/namespace' : null;
    if (v === null || v === undefined || v === '') ns ? e.removeAttributeNS(ns, k.split(':')[1]) : e.removeAttribute(k);
    else ns ? e.setAttributeNS(ns, k, v) : e.setAttribute(k, v);
  }
  return e;
}
export const el = (tag, attrs = {}, ...kids) => { const e = set(document.createElementNS(NS, tag), attrs); e.append(...kids); return e; };
export const sodi = (e, k) => e.getAttributeNS(SODI, k);
export const ink = (e, k) => e.getAttributeNS(INK, k);
export const serialize = root => new XMLSerializer().serializeToString(root);

const ALLOWED = new Set(('svg g a defs title desc metadata symbol use path rect circle ellipse line polyline polygon text tspan textPath image clipPath mask pattern ' +
  'linearGradient radialGradient stop filter feBlend feColorMatrix feComponentTransfer feComposite feConvolveMatrix feDiffuseLighting feDisplacementMap feDistantLight ' +
  'feDropShadow feFlood feFuncA feFuncB feFuncG feFuncR feGaussianBlur feMerge feMergeNode feMorphology feOffset fePointLight feSpecularLighting feSpotLight feTile ' +
  'feTurbulence marker switch').split(' '));
const safeValue = v => !/url\s*\(|image-set|\\/i.test(v) || (!/\\|image-set/i.test(v) && v.match(/url\s*\(/gi).length === (v.match(/url\(\s*['"]?#[^'"()\\]+['"]?\s*\)/gi) || []).length);
const RASTER = /^data:image\/(?:png|jpeg|jpg|gif|webp|bmp);base64,[a-z0-9+/=\s]*$/i;

/** Is this attribute safe to keep on an element in the live page? */
export function safeAttr(tag, name, value) {
  const n = name.toLowerCase().replace(/^.*:/, ''), v = value.trim();
  if (n.startsWith('on') || n === 'base') return false;
  if (n === 'href') return /^#/.test(v) || (tag === 'image' && RASTER.test(v));
  if (n === 'style') return cleanStyle(v) === v;
  return safeValue(v);
}
function cleanStyle(v) {
  return v.split(';').filter(d => safeValue(d) && !/expression\s*\(|javascript:|@import|^\s*(behavior|-moz-binding)/i.test(d)).join(';');
}

/** Turn <style> rules into inline styles, so imported CSS can never touch the editor's own page. */
function inlineCSS(root) {
  const rules = [];
  for (const s of [...root.querySelectorAll('style')]) {
    try {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(s.textContent);
      for (const r of sheet.cssRules) if (r.selectorText) for (const sel of r.selectorText.split(',')) {
        const spec = (sel.match(/#/g) || []).length * 10000 + (sel.match(/[.[:]/g) || []).length * 100 + (sel.match(/(^|[\s>+~])[a-z]/gi) || []).length;
        rules.push({ sel, spec, style: r.style, i: rules.length });
      }
    } catch { /* unsupported CSS is dropped */ }
    s.remove();
  }
  rules.sort((a, b) => a.spec - b.spec || a.i - b.i);
  const merged = new Map();
  for (const { sel, style } of rules) {
    let hits = [];
    try { hits = root.parentNode.querySelectorAll(sel); } catch { /* bad selector */ }
    for (const e of hits) {
      if (!merged.has(e)) merged.set(e, {});
      for (const p of style) merged.get(e)[p] = style.getPropertyValue(p);
    }
  }
  for (const [e, props] of merged) {
    const own = e.getAttribute('style') || '';
    e.setAttribute('style', Object.entries(props).map(([k, v]) => `${k}:${v}`).join(';') + (own ? ';' + own : ''));
  }
  return rules.length;
}

/** Parse untrusted SVG text. Returns {root, stripped} with scripts, handlers and external references removed. */
export function parseSVG(text) {
  const xml = new DOMParser().parseFromString(text, 'image/svg+xml'), r = xml.documentElement;
  if (!r || r.localName !== 'svg' || r.namespaceURI !== NS || xml.querySelector('parsererror')) throw Error('This is not a valid SVG document');
  inlineCSS(r);
  let stripped = 0;
  const walk = (e, inert) => {
    for (const c of [...e.childNodes]) {
      if (c.nodeType === 8 || c.nodeType === 7) { c.remove(); continue; }
      if (c.nodeType !== 1) continue;
      const foreign = INERT.has(c.namespaceURI);
      if (!foreign && !(c.namespaceURI === NS && ALLOWED.has(c.localName) && !inert)) { c.remove(); stripped++; } else walk(c, foreign);
    }
    for (const a of [...e.attributes]) {
      if (a.namespaceURI === XMLNS || INERT.has(e.namespaceURI)) continue;
      if (a.localName === 'style' && !a.namespaceURI) {
        const v = cleanStyle(a.value);
        if (v !== a.value) { stripped++; e.setAttribute('style', v); }
      } else if (!safeAttr(e.localName, a.name, a.value)) { e.removeAttributeNode(a); stripped++; }
    }
  };
  walk(r, false);
  const root = document.importNode(r, true), vb = (root.getAttribute('viewBox') || '').trim().split(/[ ,]+/).map(Number);
  const w = lengthPx(root.getAttribute('width')), h = lengthPx(root.getAttribute('height'));
  if (vb.length !== 4 || !vb.every(Number.isFinite) || vb[2] <= 0 || vb[3] <= 0) root.setAttribute('viewBox', `0 0 ${w || 794} ${h || 1123}`);
  const b = viewBox(root);
  if (!w || !h) { root.setAttribute('width', w || (h ? h * b[2] / b[3] : b[2])); root.setAttribute('height', h || (w ? w * b[3] / b[2] : b[3])); }
  return { root, stripped };
}
/** Restore our own snapshots: already sanitised. */
export const parseTrusted = text => document.importNode(new DOMParser().parseFromString(text, 'image/svg+xml').documentElement, true);

export function emptySVG(w = 210, h = 297, unit = 'mm') {
  const root = el('svg', { width: w + unit, height: h + unit, viewBox: `0 0 ${w} ${h}`, version: '1.1' });
  root.setAttributeNS(XMLNS, 'xmlns:inkscape', INK);
  root.setAttributeNS(XMLNS, 'xmlns:sodipodi', SODI);
  root.setAttributeNS(XMLNS, 'xmlns:xlink', XLINK);
  const nv = document.createElementNS(SODI, 'sodipodi:namedview');
  set(nv, { id: 'namedview1', pagecolor: '#ffffff', 'inkscape:document-units': unit });
  root.append(nv, el('defs', { id: 'defs1' }), el('g', { id: 'layer1', 'inkscape:groupmode': 'layer', 'inkscape:label': 'Layer 1' }));
  return root;
}
export function lengthPx(s) {
  const m = /^\s*([\d.]+(?:e[+-]?\d+)?)\s*(px|mm|cm|in|pt|pc)?\s*$/i.exec(s || '');
  return m ? +m[1] * G.UNITS[(m[2] || 'px').toLowerCase()] : 0;
}
export const viewBox = r => r.getAttribute('viewBox').trim().split(/[ ,]+/).map(Number);

// ---------- element classification ----------
const SHAPES = new Set(['path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon']);
const DRAW = new Set([...SHAPES, 'g', 'a', 'text', 'image', 'use', 'svg', 'switch']);
export const drawable = e => e.nodeType === 1 && e.namespaceURI === NS && DRAW.has(e.localName);
export const isShape = e => SHAPES.has(e.localName);
export const isLayer = e => e.localName === 'g' && ink(e, 'groupmode') === 'layer';
export const isGroup = e => (e.localName === 'g' || e.localName === 'a') && !isLayer(e);
export const kids = e => [...e.children].filter(drawable);
export const hidden = e => e.style.display === 'none' || e.getAttribute('display') === 'none';
export const locked = e => sodi(e, 'insensitive') === 'true';
export const label = e => ink(e, 'label') || e.id || e.localName;
export const leaves = e => e.localName === 'g' || e.localName === 'a' ? kids(e).flatMap(leaves) : [e];

// ---------- transforms ----------
export function local(e) {
  const l = e.transform?.baseVal;
  let m = G.I;
  for (let i = 0; l && i < l.numberOfItems; i++) m = G.mul(m, l.getItem(i).matrix);
  return m;
}
export function toRoot(e, root) { let m = G.I; for (let n = e; n && n !== root && n.nodeType === 1; n = n.parentNode) m = G.mul(local(n), m); return m; }
export const setLocal = (e, m) => set(e, { transform: G.matrixString(m) });
const scaleOf = m => Math.sqrt(Math.abs(G.det(m)));

// ---------- geometry ----------
/** Outline of a basic shape in its own coordinates, or null (text, image, group, …). */
export function getPath(e) {
  const v = k => e[k].baseVal.value;
  switch (e.localName) {
    case 'path': return G.parsePath(e.getAttribute('d'), sodi(e, 'nodetypes') || '');
    case 'rect': {
      const rx = e.getAttribute('rx'), ry = e.getAttribute('ry'), a = rx !== null ? v('rx') : v('ry');
      return v('width') > 0 && v('height') > 0 ? G.rectPath(v('x'), v('y'), v('width'), v('height'), a, ry !== null ? v('ry') : a) : [];
    }
    case 'circle': return G.ellipsePath(v('cx'), v('cy'), v('r'), v('r'));
    case 'ellipse': return G.ellipsePath(v('cx'), v('cy'), v('rx'), v('ry'));
    case 'line': return G.polyPath([G.pt(v('x1'), v('y1')), G.pt(v('x2'), v('y2'))], false);
    case 'polyline': case 'polygon': return G.polyPath(points(e), e.localName === 'polygon');
  }
  return null;
}
const points = e => { const n = (e.getAttribute('points') || '').match(/[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/gi) || [], r = []; for (let i = 0; i + 1 < n.length; i += 2) r.push(G.pt(+n[i], +n[i + 1])); return r; };
export function setPath(e, subs) { return set(e, { d: G.pathString(subs), 'sodipodi:nodetypes': G.nodeTypes(subs) }); }

/** Bounding box in root user units. */
export function bbox(e, root, m = toRoot(e, root)) {
  if (hidden(e)) return null;
  if (isShape(e)) return G.pathBox(G.mapPath(getPath(e), m));
  if (e.localName === 'g' || e.localName === 'a') return G.unionBox(kids(e).map(k => bbox(k, root, G.mul(m, local(k)))));
  try { const b = e.getBBox(); return b.width || b.height ? G.boxOf(G.corners({ x: b.x, y: b.y, w: b.width, h: b.height }).map(p => G.apply(m, p))) : null; } catch { return null; }
}
/** Box including stroke width, used for exporting. */
export function visualBox(e, root) {
  return G.unionBox(leaves(e).map(l => {
    const b = bbox(l, root), cs = getComputedStyle(l);
    if (!b) return null;
    const w = cs.stroke !== 'none' ? parseFloat(cs.strokeWidth) / 2 * scaleOf(toRoot(l, root)) : 0;
    return { x: b.x - w, y: b.y - w, w: b.w + 2 * w, h: b.h + 2 * w };
  }));
}

// ---------- style ----------
export const css = (e, k) => e.style?.getPropertyValue(k) || e.getAttribute(k) || '';
export function setCSS(e, k, v) {
  if (k === 'clip-path' || k === 'mask') { e.style.removeProperty(k); set(e, { [k]: v }); return; } // Inkscape reads these from attributes only
  e.removeAttribute(k);
  if (v === null || v === '') e.style.removeProperty(k); else e.style.setProperty(k, v);
  if (!e.getAttribute('style')) e.removeAttribute('style');
}
export const refId = v => /url\(\s*['"]?#([^'")]+)/.exec(v || '')?.[1] || null;
const REF_PROPS = ['fill', 'stroke', 'clip-path', 'mask', 'filter', 'marker-start', 'marker-mid', 'marker-end'];
const TRANSFORM_SENSITIVE = REF_PROPS.slice(0, 5);
export const href = e => (e.getAttribute('href') || e.getAttributeNS(XLINK, 'href') || '').replace(/^#/, '');

/**
 * Finish a transform gesture. The new transform attribute is folded into the geometry where the shape
 * allows it, the way Inkscape's "optimised" transforms work, and stroke width is compensated.
 */
export function settle(e, before, { scaleStroke = true, scaleCorners = true } = {}) {
  const L = local(e), ratio = scaleOf(L) / (scaleOf(before) || 1);
  const widths = k => { if (Math.abs(k - 1) > 1e-9) for (const l of leaves(e)) scaleStrokeBy(l, k); };
  const keep = !isShape(e) || sodi(e, 'type') || TRANSFORM_SENSITIVE.some(p => refId(css(e, p))) || Math.abs(G.det(L)) < 1e-12;
  const axis = Math.abs(L.b) + Math.abs(L.c) < 1e-9 * (Math.abs(L.a) + Math.abs(L.d)) && L.a > 0 && L.d > 0, tag = e.localName;
  if (keep || ((tag === 'rect' || tag === 'circle' || tag === 'ellipse') && !axis)) { if (!scaleStroke) widths(1 / ratio); return e; }
  const v = k => e[k].baseVal.value, n = G.num;
  if (tag === 'path') setPath(e, G.mapPath(getPath(e), L));
  else if (tag === 'line') { const [p, q] = getPath(e)[0].nodes.map(p => G.apply(L, p)); set(e, { x1: n(p.x), y1: n(p.y), x2: n(q.x), y2: n(q.y) }); }
  else if (tag === 'polyline' || tag === 'polygon') set(e, { points: points(e).map(p => G.apply(L, p)).map(p => `${n(p.x)},${n(p.y)}`).join(' ') });
  else if (tag === 'rect') {
    const p = G.apply(L, G.pt(v('x'), v('y')));
    const has = e.hasAttribute('rx') || e.hasAttribute('ry'), rx = v('rx') || v('ry'), ry = v('ry') || v('rx');
    set(e, { x: n(p.x), y: n(p.y), width: n(v('width') * L.a), height: n(v('height') * L.d) });
    if (has && scaleCorners) set(e, { rx: n(rx * L.a), ry: n(ry * L.d) });
  } else {
    const p = G.apply(L, G.pt(v('cx'), v('cy'))), rx = v(tag === 'circle' ? 'r' : 'rx') * L.a, ry = v(tag === 'circle' ? 'r' : 'ry') * L.d;
    if (tag === 'circle' && Math.abs(rx - ry) > 1e-6 * rx) {
      const x = el('ellipse');
      for (const a of [...e.attributes]) if (!['r', 'cx', 'cy'].includes(a.name)) x.setAttributeNodeNS(a.cloneNode());
      e.replaceWith(x); e = x;
    }
    set(e, { cx: n(p.x), cy: n(p.y), ...(e.localName === 'circle' ? { r: n(rx) } : { rx: n(rx), ry: n(ry) }) });
  }
  e.removeAttribute('transform');
  widths(scaleStroke ? scaleOf(L) : scaleOf(before));
  return e;
}
function scaleStrokeBy(e, k) {
  const cs = getComputedStyle(e);
  if (cs.stroke === 'none' && !css(e, 'stroke-width')) return;
  setCSS(e, 'stroke-width', String(G.num(parseFloat(cs.strokeWidth) * k)));
  if (cs.strokeDasharray !== 'none') setCSS(e, 'stroke-dasharray', cs.strokeDasharray.split(/[ ,]+/).map(v => G.num(parseFloat(v) * k)).join(','));
}

// ---------- ids, references and moving nodes between documents ----------
export function uid(root, prefix) { let i = 1; while (root.querySelector(`[id="${prefix}${i}"]`)) i++; return prefix + i; }
export function defs(root) {
  let d = [...root.children].find(c => c.localName === 'defs' && c.namespaceURI === NS);
  if (!d) { d = el('defs', { id: uid(root, 'defs') }); root.prepend(d); }
  return d;
}
export const byId = (root, id) => id ? root.querySelector(`[id="${CSS.escape(id)}"]`) : null;
const allOf = e => [e, ...e.querySelectorAll('*')];
export function refsOf(e) {
  const out = new Set();
  for (const n of allOf(e)) for (const a of n.attributes) {
    if (a.localName === 'href' && a.value.startsWith('#')) out.add(a.value.slice(1));
    for (const m of a.value.matchAll(/url\(\s*['"]?#([^'")]+)/g)) out.add(m[1]);
  }
  return out;
}
/** Everything that `nodes` refer to, directly or indirectly, that is not inside them. */
export function collectDefs(nodes, root) {
  const have = new Set(nodes.flatMap(n => allOf(n).map(x => x.id)).filter(Boolean)), out = [], queue = [...nodes];
  while (queue.length) for (const id of refsOf(queue.pop())) {
    if (have.has(id)) continue;
    const t = byId(root, id);
    if (t) { have.add(id); out.push(t.cloneNode(true)); queue.push(t); }
  }
  return out;
}
/** Give incoming nodes ids that are free in `root`, updating the references between them. */
export function adopt(root, nodes, resources = []) {
  const map = new Map(), taken = new Set(allOf(root).map(n => n.id).filter(Boolean)), keep = [];
  for (const r of resources) {
    const mine = byId(root, r.id);
    if (mine && serialize(mine) === serialize(r)) continue; // the same definition already exists
    keep.push(r);
  }
  for (const n of [...keep, ...nodes].flatMap(allOf)) {
    if (!n.id) continue;
    if (taken.has(n.id)) { const base = n.id.replace(/\d+$/, '') || 'id'; let i = 1; while (taken.has(base + i)) i++; map.set(n.id, base + i); n.id = base + i; }
    taken.add(n.id);
  }
  if (map.size) for (const n of [...keep, ...nodes].flatMap(allOf)) for (const a of [...n.attributes]) {
    if (a.localName === 'href' && map.has(a.value.slice(1))) a.value = '#' + map.get(a.value.slice(1));
    else if (a.value.includes('url(')) a.value = a.value.replace(/url\(\s*(['"]?)#([^'")]+)\1\s*\)/g, (s, q, id) => map.has(id) ? `url(#${map.get(id)})` : s);
  }
  if (keep.length) defs(root).append(...keep);
  return nodes;
}
/** Remove unreferenced gradients, clips, filters and so on. */
export function vacuum(root) {
  let n = 0;
  for (;;) {
    const used = refsOf(root), dead = [...defs(root).children].filter(d => d.namespaceURI === NS && !used.has(d.id) && ![...d.querySelectorAll('[id]')].some(c => used.has(c.id)));
    if (!dead.length) return n;
    dead.forEach(d => d.remove()); n += dead.length;
  }
}
/** Copy without editor metadata. */
export function plain(root) {
  const c = root.cloneNode(true);
  for (const n of allOf(c)) {
    if (n !== c && INERT.has(n.namespaceURI) || n.localName === 'metadata') { n.remove(); continue; }
    for (const a of [...n.attributes]) if (a.namespaceURI === SODI || a.namespaceURI === INK || (a.namespaceURI === XMLNS && (a.value === SODI || a.value === INK))) n.removeAttributeNode(a);
  }
  return c;
}
