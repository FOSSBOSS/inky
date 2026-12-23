// Docked panels on the right: Fill and Stroke, Layers, Export, Align, Transform, Text, Document, History, XML.
import * as G from './geom.js';
import * as S from './svg.js';
import * as P from './paint.js';
import * as C from './commands.js';
import { ed, $, on, emit, say, commit, select, goto, selBox, drawingBox, fromUnit, show, draw, view, usable } from './editor.js';
import { h, numField, choice, check, iconButton, unitChoice, textControls, textStyle, textTargets, cmdButton } from './ui.js';
import { icon } from './icons.js';
import { setLines, gradientOpts } from './texttool.js';

const row = (...k) => h('div', { className: 'row' }, ...k), head = t => h('h3', {}, t), unit = () => ed.prefs.unit;
const btn = (t, f, cls = 'tb') => h('button', { className: cls, onclick: f }, t);

// ---------- colour picker ----------
let mode = 'RGB';
const SL = { RGB: [['R', 255, 'r'], ['G', 255, 'g'], ['B', 255, 'b']], HSL: [['H', 360, 'h'], ['S', 100, 's'], ['L', 100, 'l']], CMYK: [['C', 100, 'c'], ['M', 100, 'm'], ['Y', 100, 'y'], ['K', 100, 'k']] };
const toCMYK = ({ r, g, b }) => { const q = 1 - Math.max(r, g, b) / 255, f = v => q === 1 ? 0 : (1 - v / 255 - q) / (1 - q) * 100; return { c: f(r), m: f(g), y: f(b), k: q * 100 }; };
const fromCMYK = ({ c, m, y, k }) => { const f = v => 255 * (1 - v / 100) * (1 - k / 100); return { r: f(c), g: f(m), b: f(y) }; };
const split = c => mode === 'RGB' ? { r: c.r, g: c.g, b: c.b } : mode === 'HSL' ? P.toHSL(c) : toCMYK(c), join = v => mode === 'RGB' ? v : mode === 'HSL' ? P.fromHSL(v) : fromCMYK(v);
/** `apply(color, alpha, quiet)` is called while dragging (quiet) and when done. */
function picker(color, alpha, apply) {
  let v = split(P.parseColor(color)), a = alpha;
  const sliders = [], hexIn = h('input', { type: 'text', 'aria-label': 'Colour as RRGGBBAA', maxLength: 9, onchange: () => { const m = /^#?([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(hexIn.value.trim()); if (m) { v = split(P.parseColor('#' + m[1])); if (m[2]) a = parseInt(m[2], 16) / 255; send(false); } paint(); } });
  const native = h('input', { type: 'color', title: 'Colour chooser', 'aria-label': 'Colour chooser', oninput: () => { v = split(P.parseColor(native.value)); send(true); paint(); }, onchange: () => send(false) });
  const send = quiet => apply(P.hex(join(v)), G.num(a, 3), quiet);
  const paint = () => {
    const c = P.hex(join(v)); native.value = c; hexIn.value = (c.slice(1) + Math.round(a * 255).toString(16).padStart(2, '0')).toUpperCase();
    for (const s of sliders) s();
  };
  const line = (name, max, get, set, stops) => {
    const r = h('input', { type: 'range', min: 0, max, step: 'any', 'aria-label': name, oninput: () => { set(+r.value); send(true); paint(); }, onchange: () => send(false) });
    const n = h('input', { type: 'text', inputMode: 'numeric', 'aria-label': name + ' value', onchange: () => { const x = G.parseQuantity(n.value); if (Number.isFinite(x)) { set(Math.min(max, Math.max(0, x))); send(false); } paint(); } });
    sliders.push(() => { r.value = get(); if (document.activeElement !== n) n.value = Math.round(get()); r.style.setProperty('--track', `linear-gradient(90deg,${stops().join(',')})`); });
    return h('label', { className: 'slider' }, h('span', {}, name), r, n);
  };
  const tabs = h('div', { className: 'seg' }, Object.keys(SL).map(m => h('button', { className: m === mode ? 'on' : '', onclick: () => { mode = m; emit('selection'); } }, m)));
  const body = SL[mode].map(([name, max, key]) => line(name, max, () => v[key], x => { v = { ...v, [key]: x }; }, () => Array.from({ length: 7 }, (_, i) => P.hex(join({ ...v, [key]: max * i / 6 })))));
  body.push(line('A', 100, () => a * 100, x => { a = x / 100; }, () => ['transparent', P.hex(join(v))]));
  const el = h('div', { className: 'picker' }, tabs, ...body, row(h('span', {}, 'RGBA:'), hexIn, native));
  paint(); return el;
}

// ---------- fill and stroke ----------
let paintTab = 'fill';
const TAB = { fill: 'Fill', stroke: 'Stroke paint', style: 'Stroke style' };
function fillPanel() {
  const out = [h('div', { className: 'subtabs', role: 'tablist' }, Object.entries(TAB).map(([id, t]) => h('button', { role: 'tab', className: id === paintTab ? 'on' : '', 'aria-selected': String(id === paintTab), onclick: () => { paintTab = id; if (id !== 'style') gradientOpts.prop = id; emit('selection'); } }, t)))];
  if (paintTab === 'style') out.push(...strokeStyle()); else out.push(...paintEditor(paintTab));
  const live = numField;
  out.push(h('hr'), row(live({ label: 'Blur', step: 1, min: 0, max: 1000, unit, get: () => ed.sel.length ? show(P.getBlur(ed.sel[0]), 2) : null, set: v => { P.setBlur(fromUnit(v)); emit('selection'); } }),
    live({ label: 'Opacity', suffix: '%', min: 0, max: 100, step: 5, get: () => ed.sel.length ? String(G.num(+getComputedStyle(ed.sel[0]).opacity * 100, 1)) : null, set: v => { ed.sel.forEach(e => S.setCSS(e, 'opacity', String(v / 100))); commit('Change opacity'); emit('selection'); } })),
    choice({ label: 'Blend mode', options: ['normal', 'multiply', 'screen', 'overlay', 'darken', 'lighten', 'color-dodge', 'color-burn', 'hard-light', 'soft-light', 'difference', 'exclusion', 'hue', 'saturation', 'color', 'luminosity'], get: () => ed.sel.length ? getComputedStyle(ed.sel[0]).mixBlendMode : null, set: v => { ed.sel.forEach(e => S.setCSS(e, 'mix-blend-mode', v === 'normal' ? '' : v)); commit('Change blend mode'); } }));
  return out;
}
function paintEditor(prop) {
  const p = P.currentPaint(prop), out = [], types = [['none', 'No paint'], ['flat', 'Flat colour'], ['linear', 'Linear gradient'], ['radial', 'Radial gradient']];
  out.push(h('div', { className: 'paints' }, types.map(([t, title]) => { const b = iconButton(t, title, () => { P.setPaintType(prop, t); emit('selection'); }, !p.mixed && p.type === t ? 'on' : ''); if (p.empty && (t === 'linear' || t === 'radial')) b.disabled = true; return b; }), prop === 'fill' && ed.sel.length ? choice({ title: 'Fill rule', options: [['nonzero', 'Fill solid'], ['evenodd', 'Leave holes']], get: () => getComputedStyle(P.targets()[0]).fillRule, set: v => P.style({ 'fill-rule': v }, 'Set fill rule') }) : null));
  if (p.empty) out.push(h('p', { className: 'note' }, 'Nothing selected. Changes apply to the next object you draw.'));
  else if (p.mixed) out.push(h('p', { className: 'note' }, 'The selected objects differ. Changing the paint applies to all of them.'));
  if (p.type === 'none') out.push(h('p', { className: 'note' }, 'No paint'));
  else if (p.type === 'flat') out.push(picker(p.color, p.alpha, (c, a, q) => { P.setColor(prop, c, a, q); }));
  else if (p.grad) {
    const st = P.stopsOf(p.grad), i = P.active.stop = Math.min(P.active.stop, st.length - 1), d = st.map(P.stopData);
    if (!st.length) return [...out, h('p', { className: 'note' }, 'This gradient has no stops.')];
    const css = `linear-gradient(90deg,${d.map(s => { const c = P.parseColor(s.color); return `rgba(${c.r},${c.g},${c.b},${s.alpha}) ${s.t * 100}%`; }).join(',')})`, bar = h('div', { className: 'gradbar' }, h('div', { className: 'gradfill' }));
    bar.firstChild.style.background = css;
    d.forEach((s, j) => { const b = h('button', { className: j === i ? 'on' : '', title: `Stop ${j + 1} at ${G.num(s.t * 100, 1)}%`, 'aria-label': `Stop ${j + 1}`, onclick: () => { P.active.stop = j; gradientOpts.prop = prop; emit('selection'); draw(); } }); b.style.left = s.t * 100 + '%'; b.style.background = s.color; bar.append(b); });
    out.push(bar, row(btn('Add stop', () => { P.addStop(prop); emit('selection'); }), btn('Delete stop', () => { P.removeStop(prop, i); emit('selection'); }), btn('Reverse', () => { P.reverseStops(prop); emit('selection'); })),
      row(numField({ label: 'Offset', suffix: '%', min: 0, max: 100, get: () => String(G.num(d[i].t * 100, 1)), set: v => { P.setStop(prop, i, { t: v / 100 }); emit('selection'); } }), choice({ label: 'Repeat', options: [['pad', 'None'], ['reflect', 'Reflected'], ['repeat', 'Direct']], get: () => p.grad.getAttribute('spreadMethod') || 'pad', set: v => P.editStops(prop, g => S.set(g, { spreadMethod: v === 'pad' ? null : v }), 'Gradient repeat') })),
      picker(d[i].color, d[i].alpha, (c, a, q) => P.setStop(prop, i, { color: c, alpha: a }, q)), btn('Edit on canvas', () => emit('settool', 'gradient')));
  } else out.push(h('p', { className: 'note' }, `Painted with a ${p.name}. Pick another paint type to replace it.`));
  return out;
}
function strokeStyle() {
  const e = P.targets()[0], cs = e && getComputedStyle(e), sel = () => e && getComputedStyle(e);
  const W = numField({ label: 'Width', unit, step: .25, min: 0, get: () => show(cs ? parseFloat(sel().strokeWidth) : ed.strokePx / ed.doc.scale), set: v => { ed.strokePx = fromUnit(v) * ed.doc.scale; P.style({ 'stroke-width': String(G.num(fromUnit(v))) }, 'Set stroke width'); } });
  const opt = (label, prop, js, options) => choice({ label, options, get: () => cs ? sel()[js] : null, set: v => P.style({ [prop]: v }, `Set ${label.toLowerCase()}`) });
  const w = cs ? parseFloat(cs.strokeWidth) || 1 : 1, now = cs && cs.strokeDasharray !== 'none' ? cs.strokeDasharray.split(/[ ,]+/).map(x => G.num(parseFloat(x) / w, 2)).join(' ') : 'none';
  const dash = choice({ label: 'Dashes', options: [['none', 'Solid'], ['1 1', '· · · ·'], ['1 3', '·   ·   ·'], ['3 1', '── ── ──'], ['3 3', '──   ──'], ['6 3', '────  ────'], ['6 2 1 2', '──── · ────'], ['6 2 1 2 1 2', '──── · · ────']], get: () => cs ? now : null, set: v => { for (const t of P.targets()) { const W2 = parseFloat(getComputedStyle(t).strokeWidth) || 1; S.setCSS(t, 'stroke-dasharray', v === 'none' ? 'none' : v.split(' ').map(x => G.num(x * W2)).join(',')); } commit('Set dashes'); emit('selection'); } });
  const mk = (label, where) => choice({ label, options: P.markerNames.map(m => [m, m[0].toUpperCase() + m.slice(1)]), get: () => e ? P.getMarker(e, where) : null, set: v => { P.setMarker(where, v); emit('selection'); } });
  return [row(W, unitChoice()), dash, head('Markers'), mk('Start', 'start'), mk('Middle', 'mid'), mk('End', 'end'), h('hr'), opt('Join', 'stroke-linejoin', 'strokeLinejoin', [['miter', 'Miter'], ['round', 'Round'], ['bevel', 'Bevel']]),
    numField({ label: 'Miter limit', min: 1, max: 100, get: () => cs ? sel().strokeMiterlimit : null, set: v => P.style({ 'stroke-miterlimit': String(v) }, 'Set miter limit') }), opt('Cap', 'stroke-linecap', 'strokeLinecap', [['butt', 'Butt'], ['round', 'Round'], ['square', 'Square']]),
    choice({ label: 'Order', options: [['normal', 'Fill, stroke, markers'], ['stroke', 'Stroke, fill, markers'], ['markers', 'Markers, fill, stroke']], get: () => cs ? sel().paintOrder.split(' ')[0].replace('fill', 'normal') : null, set: v => P.style({ 'paint-order': v === 'normal' ? '' : v }, 'Set paint order') })];
}

// ---------- layers and objects ----------
const closed = new Set();
let dragged = null;
function layersPanel() {
  const rows = [];
  const add = (e, depth) => {
    if (rows.length > 1500) return;
    const kids = S.isLayer(e) || S.isGroup(e) ? S.kids(e) : [], lay = S.isLayer(e), on = ed.sel.includes(e), key = e.id || e;
    const isClosed = closed.has(key) !== (!lay && kids.length > 0); // layers start open, groups closed
    const name = h('span', { className: 'name' }, S.label(e));
    const r = h('div', { className: 'obj' + (on ? ' on' : '') + (lay ? ' layer' : '') + (lay && e === ed.doc.layer ? ' cur' : ''), draggable: true, title: 'Double-click to rename, drag to reorder',
      onclick: ev => { if (lay) { ed.doc.layerId = e.id; ed.doc.entered = null; select([]); ed.doc.layerId = e.id; emit('selection'); } else if (usable(e)) { const p = e.parentElement; ed.doc.entered = S.isGroup(p) ? p : null; select(ev.shiftKey || ev.ctrlKey ? on ? ed.sel.filter(x => x !== e) : [...ed.sel, e] : [e]); } else say('This object is hidden or locked.'); },
      ondblclick: () => { const i = h('input', { type: 'text', value: S.label(e), 'aria-label': 'Name', onblur: () => { if (i.value.trim() && i.value !== S.label(e)) { S.set(e, { 'inkscape:label': i.value.trim() }); commit('Rename'); } emit('selection'); }, onkeydown: ev => { if (ev.key === 'Enter') i.blur(); if (ev.key === 'Escape') { i.value = ''; i.blur(); } } }); name.replaceChildren(i); i.focus(); i.select(); },
      ondragstart: ev => { dragged = e; ev.dataTransfer.effectAllowed = 'move'; ev.dataTransfer.setData('text/x-inky', '1'); },
      ondragover: ev => { if (!dragged || dragged.contains(e)) return; ev.preventDefault(); const b = r.getBoundingClientRect(), f = (ev.clientY - b.top) / b.height, into = (lay || S.isGroup(e)) && f > .3 && f < .7; r.dataset.drop = into ? 'in' : f < .5 ? 'over' : 'under'; },
      ondragleave: () => { delete r.dataset.drop; },
      ondrop: ev => { ev.preventDefault(); ev.stopPropagation(); const d = r.dataset.drop, x = dragged; dragged = null; delete r.dataset.drop; if (!x || !d || x.contains(e)) return; if (S.isLayer(x) && S.isGroup(d === 'in' ? e : e.parentElement)) { say('A layer cannot go inside a group.'); return; } const m = S.toRoot(x, ed.root); d === 'in' ? e.append(x) : d === 'over' ? e.after(x) : e.before(x); S.setLocal(x, G.mul(G.inv(S.toRoot(x.parentNode, ed.root)), m)); commit('Move in layers'); emit('selection'); } },
      h('button', { className: 'twist', 'aria-label': isClosed ? 'Expand' : 'Collapse', onclick: ev => { ev.stopPropagation(); closed.has(key) ? closed.delete(key) : closed.add(key); emit('selection'); } }, kids.length ? isClosed ? '▸' : '▾' : ''),
      h('span', { className: 'kind', html: icon(lay ? 'layers' : { g: 'group', a: 'group', rect: 'rect', circle: 'ellipse', ellipse: 'ellipse', text: 'text', image: 'document', use: 'clone' }[e.localName] || { star: 'star', spiral: 'spiral' }[S.sodi(e, 'type')] || 'pen') }), name,
      iconButton(S.hidden(e) ? 'eyeoff' : 'eye', S.hidden(e) ? 'Show' : 'Hide', ev => { ev.stopPropagation(); C.toggleHidden(e); }, S.hidden(e) ? 'dim' : 'faint'), iconButton(S.locked(e) ? 'lock' : 'unlock', S.locked(e) ? 'Unlock' : 'Lock', ev => { ev.stopPropagation(); C.toggleLocked(e); }, S.locked(e) ? '' : 'faint'));
    r.style.paddingLeft = depth * 14 + 'px'; rows.push(r);
    if (!isClosed) [...kids].reverse().forEach(c => add(c, depth + 1));
  };
  S.kids(ed.root).reverse().forEach(e => add(e, 0));
  return [row(iconButton('layeradd', 'Add layer', () => C.run('addLayer')), cmdButton('top'), cmdButton('raise'), cmdButton('lower'), cmdButton('bottom'), iconButton('delete', 'Delete selection, or the current layer when nothing is selected', () => C.run(ed.sel.length ? 'delete' : 'layerDelete'))), h('div', { className: 'tree' }, rows.length ? rows : h('p', { className: 'note' }, 'The document is empty.'))];
}

// ---------- export ----------
const ex = { area: 'page', dpi: 96, only: false, format: 'png', white: false, box: null };
const areaBox = () => { const b = ex.area === 'page' ? ed.doc.vb : ex.area === 'drawing' ? drawingBox() : ex.area === 'selection' ? G.unionBox(ed.sel.map(e => S.visualBox(e, ed.root))) : ex.box; return b && b.w > 0 && b.h > 0 ? b : null; };
const pixels = b => { const f = ed.doc.scale * ex.dpi / 96; return [Math.max(1, Math.round(b.w * f)), Math.max(1, Math.round(b.h * f))]; };
let previewId = 0;
function exportPanel() {
  const b = areaBox(), vb = ed.doc.vb, size = b ? pixels(b) : [0, 0];
  const custom = (label, get, set) => numField({ label, unit, get: () => b ? show(get(b)) : null, set: v => { ex.box = set({ ...b }, fromUnit(v)); ex.area = 'custom'; rebuild('export'); } });
  const pick = h('div', { className: 'seg' }, [['drawing', 'Document'], ['page', 'Page'], ['selection', 'Selection'], ['custom', 'Custom']].map(([id, t]) => h('button', { className: ex.area === id ? 'on' : '', disabled: id === 'selection' && !ed.sel.length, onclick: () => { if (id === 'custom') ex.box = b || { ...vb }; ex.area = id; rebuild('export'); } }, t)));
  const canvas = h('div', { className: 'preview' }), id = ++previewId;
  if (b) { const f = Math.min(1, 200 / Math.max(...size)); setTimeout(async () => { if (id !== previewId || !canvas.isConnected) return; try { const c = await C.render(b, Math.max(1, Math.round(size[0] * f)), Math.max(1, Math.round(size[1] * f)), { only: ex.only && ed.sel.length ? ed.sel : null, background: ex.white || ex.format === 'jpeg' ? '#fff' : null }); if (id === previewId) canvas.replaceChildren(c); } catch { canvas.textContent = 'No preview'; } }, 150); }
  const run = async () => {
    if (!b) return;
    const name = ed.doc.name.replace(/\.svgz?$/i, ''), only = ex.only && ed.sel.length ? ed.sel : null;
    if (ex.format === 'svg') { const c = S.plain(ed.root); S.set(c, { viewBox: `${b.x} ${b.y} ${b.w} ${b.h}`, width: G.num(b.w * ed.doc.scale), height: G.num(b.h * ed.doc.scale) }); C.download(new Blob([S.serialize(c)], { type: 'image/svg+xml' }), name + '-export.svg'); return; }
    if (size[0] * size[1] > 268e6 || Math.max(...size) > 32767) { say('That image is too large for a browser. Lower the DPI.'); return; }
    try {
      const c = await C.render(b, ...size, { only, background: ex.white || ex.format === 'jpeg' ? '#fff' : null }), blob = await new Promise(r => c.toBlob(r, 'image/' + ex.format, .92));
      if (!blob) throw Error('the browser could not encode the image');
      C.download(blob, `${name}.${ex.format === 'jpeg' ? 'jpg' : ex.format}`); say(`Exported ${size[0]} × ${size[1]} px`);
    } catch (e) { say(`Export failed: ${e.message}`); }
  };
  return [pick, h('div', { className: 'grid2' }, custom('Left', q => q.x - vb.x, (q, v) => ({ ...q, w: q.w + q.x - v - vb.x, x: v + vb.x })), custom('Top', q => q.y - vb.y, (q, v) => ({ ...q, h: q.h + q.y - v - vb.y, y: v + vb.y })), custom('Right', q => q.x + q.w - vb.x, (q, v) => ({ ...q, w: v + vb.x - q.x })), custom('Bottom', q => q.y + q.h - vb.y, (q, v) => ({ ...q, h: v + vb.y - q.y })), custom('Width', q => q.w, (q, v) => ({ ...q, w: v })), custom('Height', q => q.h, (q, v) => ({ ...q, h: v }))), row(h('span', {}, 'Units'), unitChoice()),
    head('Image size'), h('div', { className: 'grid2' }, ...[0, 1].map(i => numField({ label: i ? 'Height (px)' : 'Width (px)', min: 1, max: 32767, get: () => b ? String(size[i]) : null, set: v => { ex.dpi = v * 96 / ((i ? b.h : b.w) * ed.doc.scale); rebuild('export'); } })), numField({ label: 'DPI', min: 1, max: 9600, get: () => String(G.num(ex.dpi, 2)), set: v => { ex.dpi = v; rebuild('export'); } })),
    row(canvas, h('div', {}, check({ label: 'Export selected only', get: () => ex.only, set: v => { ex.only = v; rebuild('export'); } }), check({ label: 'White background', get: () => ex.white, set: v => { ex.white = v; rebuild('export'); } }))),
    choice({ label: 'Format', options: [['png', 'Portable Network Graphic (*.png)'], ['jpeg', 'JPEG (*.jpg)'], ['webp', 'WebP (*.webp)'], ['svg', 'Plain SVG (*.svg)']], get: () => ex.format, set: v => { ex.format = v; rebuild('export'); } }), h('button', { className: 'primary', disabled: !b, onclick: run }, 'Export'), h('p', { className: 'note' }, 'For PDF, use File > Print and choose “Save as PDF”.')];
}

// ---------- align, transform ----------
let rel = 'last';
function alignPanel() {
  const a = (ic, t, e) => iconButton(ic, t, () => C.align(e, rel)), d = (ic, t, x, y) => iconButton(ic, t, () => C.distribute(x, y));
  return [choice({ label: 'Relative to', options: [['last', 'Last selected'], ['first', 'First selected'], ['page', 'Page'], ['drawing', 'Drawing'], ['selection', 'Selection area']], get: () => rel, set: v => { rel = v; } }), head('Align'),
    row(a('al', 'Align left edges', 'left'), a('ahc', 'Centre on vertical axis', 'hcenter'), a('ar', 'Align right edges', 'right'), a('at', 'Align top edges', 'top'), a('avc', 'Centre on horizontal axis', 'vcenter'), a('ab', 'Align bottom edges', 'bottom')), head('Distribute'),
    row(d('al', 'Distribute left edges evenly', 'x', 'start'), d('dh', 'Distribute centres horizontally', 'x', 'center'), d('ar', 'Distribute right edges evenly', 'x', 'end'), d('dhg', 'Make horizontal gaps equal', 'x', 'gap')), row(d('at', 'Distribute top edges evenly', 'y', 'start'), d('dv', 'Distribute centres vertically', 'y', 'center'), d('ab', 'Distribute bottom edges evenly', 'y', 'end'), d('dvg', 'Make vertical gaps equal', 'y', 'gap')), h('p', { className: 'note' }, `${ed.sel.length} selected. Distributing needs at least three objects.`)];
}
const tf = { x: 0, y: 0, sx: 100, sy: 100, r: 0, kx: 0, ky: 0, each: false };
function transformPanel() {
  const f = (label, key, o = {}) => numField({ label, get: () => String(G.num(tf[key], 3)), set: v => { tf[key] = v; }, ...o });
  const go = (make, label) => { if (!ed.sel.length) { say('Select an object first.'); return; } C.transform(tf.each ? e => make(G.center(S.bbox(e, ed.root) || selBox())) : make(C.pivot()), label); };
  return [head('Move'), row(f('X', 'x', { unit }), f('Y', 'y', { unit }), btn('Apply', () => go(() => G.translate(fromUnit(tf.x), fromUnit(tf.y)), 'Move'))), head('Scale'), row(f('W', 'sx', { suffix: '%' }), f('H', 'sy', { suffix: '%' }), btn('Apply', () => tf.sx && tf.sy && go(c => G.scaling(tf.sx / 100, tf.sy / 100, c), 'Scale'))),
    head('Rotate'), row(f('Clockwise', 'r', { suffix: '°', step: 15 }), btn('Apply', () => go(c => G.rotation(tf.r, c), 'Rotate'))), head('Skew'), row(f('H', 'kx', { suffix: '°', min: -89, max: 89 }), f('V', 'ky', { suffix: '°', min: -89, max: 89 }), btn('Apply', () => go(c => G.skewing(tf.kx, tf.ky, c), 'Skew'))), check({ label: 'Apply to each object separately', get: () => tf.each, set: v => { tf.each = v; } })];
}

// ---------- text, document, history, XML ----------
function textPanel() {
  const t = textTargets()[0];
  if (!t) return [h('p', { className: 'note' }, 'Select a text object, or use the text tool (T) to create one.')];
  const area = h('textarea', { rows: 6, 'aria-label': 'Text', onchange: () => { setLines(t, area.value.split('\n')); commit('Edit text'); emit('selection'); } });
  area.value = t.querySelector('textPath') ? t.querySelector('textPath').textContent : [...t.children].map(c => c.textContent).join('\n') || t.textContent;
  return [h('div', { className: 'wrap' }, textControls()), choice({ label: 'Direction', options: [['horizontal-tb', 'Horizontal'], ['vertical-rl', 'Vertical']], get: () => getComputedStyle(t).writingMode, set: v => textStyle({ 'writing-mode': v === 'horizontal-tb' ? '' : v }) }), area, h('p', { className: 'note' }, 'Fonts come from this computer. Someone without the same font will see a substitute.')];
}
const SIZES = { A3: [297, 420, 'mm'], A4: [210, 297, 'mm'], A5: [148, 210, 'mm'], A6: [105, 148, 'mm'], Letter: [8.5, 11, 'in'], Legal: [8.5, 14, 'in'], 'Icon 16×16': [16, 16, 'px'], 'Icon 48×48': [48, 48, 'px'], 'Icon 512×512': [512, 512, 'px'], 'HD 1920×1080': [1920, 1080, 'px'], 'Business card': [85, 55, 'mm'] };
function documentPanel() {
  const vb = ed.doc.vb, p = ed.prefs, c = (label, key) => check({ label, get: () => p[key], set: v => { p[key] = v; emit('prefs'); draw(); } }), v = ed.doc.view(false);
  const col = h('input', { type: 'color', value: P.hex(P.parseColor(v?.getAttribute('pagecolor') || '#fff')), 'aria-label': 'Page colour', oninput: () => { S.set(ed.doc.view(), { pagecolor: col.value }); view(); }, onchange: () => commit('Page colour') });
  const size = (w, h_, u) => { const f = G.UNITS[u] / ed.doc.scale; C.setPage({ x: vb.x, y: vb.y, w: w * f, h: h_ * f }, u); if (u !== ed.prefs.unit) { ed.prefs.unit = ed.doc.unitPref = u; emit('prefs'); emit('view'); } emit('selection'); };
  return [head('Page'), choice({ label: 'Size', options: [['', 'Custom'], ...Object.keys(SIZES)], get: () => Object.keys(SIZES).find(k => { const [w, h2, u] = SIZES[k], f = G.UNITS[u] / ed.doc.scale; return (Math.abs(w * f - vb.w) < .01 * f && Math.abs(h2 * f - vb.h) < .01 * f) || (Math.abs(w * f - vb.h) < .01 * f && Math.abs(h2 * f - vb.w) < .01 * f); }) || '', set: k => { if (SIZES[k]) size(...SIZES[k]); } }),
    row(numField({ label: 'Width', unit, get: () => show(vb.w), set: x => x > 0 && C.setPage({ ...vb, w: fromUnit(x) }) }), numField({ label: 'Height', unit, get: () => show(vb.h), set: x => x > 0 && C.setPage({ ...vb, h: fromUnit(x) }) }), unitChoice()),
    row(btn('Portrait', () => C.setPage({ ...vb, w: Math.min(vb.w, vb.h), h: Math.max(vb.w, vb.h) })), btn('Landscape', () => C.setPage({ ...vb, w: Math.max(vb.w, vb.h), h: Math.min(vb.w, vb.h) })), btn('Fit to content', () => C.run('pageToSel'))), h('label', { className: 'field' }, h('span', {}, 'Page colour'), col), h('p', { className: 'note' }, 'The page colour is a backdrop. It is not part of exported images.'),
    head('Grid and guides'), row(c('Show grid', 'grid'), numField({ label: 'Spacing', unit, min: .01, get: () => String(p.gridSize), set: x => { p.gridSize = x; draw(); } })), row(btn('Guides around page', () => C.run('pageGuides')), btn('Delete guides', () => C.run('clearGuides'))), h('p', { className: 'note' }, 'Drag from a ruler to add a guide. Drag it back to remove it.'),
    head('Snapping'), c('Enable snapping', 'snap'), c('Page edges and centre', 'snapPage'), c('Bounding boxes', 'snapBox'), c('Nodes', 'snapNodes'), c('Guides', 'snapGuides'), c('Grid, when shown', 'snapGrid')];
}
function historyPanel() { const d = ed.doc; return [h('div', { className: 'tree history' }, d.history.map((s, i) => h('button', { className: i === d.index ? 'on' : i > d.index ? 'dim' : '', onclick: () => goto(i) }, s.label)))]; }
function xmlPanel() {
  const e = ed.sel[0];
  const all = btn('Edit full SVG source…', () => emit('source'));
  if (!e) return [h('p', { className: 'note' }, 'Select an object to see its attributes.'), all];
  const put = (name, value) => { if (!/^[A-Za-z_][\w.-]*(:[\w.-]+)?$/.test(name) || (/:/.test(name) && !/^(sodipodi|inkscape|xml):/.test(name))) { say('That is not a valid attribute name.'); return; } if (!S.safeAttr(e.localName, name, value)) { say('That value is not allowed: scripts and external links are blocked.'); return; } if (name === 'id' && value && S.byId(ed.root, value)) { say('Another object already uses that id.'); return; } S.set(e, { [name]: value }); commit(`Set ${name}`); emit('selection'); };
  const nn = h('input', { type: 'text', placeholder: 'name', 'aria-label': 'New attribute name' }), nv = h('input', { type: 'text', placeholder: 'value', 'aria-label': 'New attribute value' });
  return [h('p', { className: 'note' }, `<${e.localName}>${ed.sel.length > 1 ? ` (first of ${ed.sel.length})` : ''}`), h('div', { className: 'attrs' }, [...e.attributes].filter(a => a.prefix !== 'xmlns').map(a => { const i = h('textarea', { rows: a.value.length > 40 ? 3 : 1, 'aria-label': a.name, spellcheck: false, onchange: () => put(a.name, i.value) }); i.value = a.value; return h('label', {}, h('span', {}, a.name), i); })), row(nn, nv, btn('Add', () => nn.value && put(nn.value, nv.value))), h('p', { className: 'note' }, 'Clear a value to remove the attribute.'), all];
}

// ---------- dock ----------
const PANELS = { fill: ['Fill and Stroke', 'fillstroke', fillPanel], layers: ['Layers and Objects', 'layers', layersPanel], export: ['Export', 'export', exportPanel], align: ['Align and Distribute', 'align', alignPanel], transform: ['Transform', 'transform', transformPanel], text: ['Text and Font', 'textdlg', textPanel], document: ['Document Properties', 'document', documentPanel], history: ['Undo History', 'history', historyPanel], xml: ['Object Attributes', 'xml', xmlPanel] };
const open = ['fill', 'layers', 'export'];
let cur = 'fill';
function rebuild(id = cur) {
  if (id !== cur || $('dock').hidden || !ed.doc) return;
  const b = $('panel'), top = b.querySelector('.tree')?.scrollTop, st = b.scrollTop;
  b.replaceChildren(...PANELS[cur][2]().filter(Boolean)); b.scrollTop = st;
  if (top) { const t = b.querySelector('.tree'); if (t) t.scrollTop = top; }
}
function tabs() {
  $('docktabs').replaceChildren(...open.map(id => h('div', { className: 'dtab' + (id === cur ? ' on' : ''), title: PANELS[id][0] }, h('button', { role: 'tab', 'aria-selected': String(id === cur), 'aria-label': PANELS[id][0], html: icon(PANELS[id][1]), onclick: () => show_(id) }), id === cur && h('span', {}, PANELS[id][0]), id === cur && h('button', { className: 'x', 'aria-label': 'Close panel', onclick: () => { open.splice(open.indexOf(id), 1); if (open.length) show_(open[0]); else setDock(false); } }, '×'))));
}
export function setDock(on) { $('dock').hidden = $('splitter').hidden = !on; if (on && !open.length) { open.push('fill'); cur = 'fill'; } if (on) { tabs(); rebuild(); } draw(); }
function show_(arg) { const { id, tab } = typeof arg === 'string' ? { id: arg } : arg; if (tab) paintTab = tab; if (!open.includes(id)) open.push(id); cur = id; setDock(true); }
export function buildDock() {
  on('panel', show_);
  let q = false, late = 0;
  const editing = () => { const a = document.activeElement; return $('panel').contains(a) && (a.type === 'range' || a.type === 'color' || (a.matches('input,textarea') && a.type !== 'checkbox' && !a.dataset.free)); };
  // Do not rebuild a panel underneath a control that is being dragged or typed in.
  const go = () => { if (q) return; q = true; requestAnimationFrame(() => { q = false; if (editing() && pointerDown) { late = 1; return; } rebuild(); }); };
  let pointerDown = false;
  $('panel').addEventListener('pointerdown', () => { pointerDown = true; }); window.addEventListener('pointerup', () => { pointerDown = false; if (late) { late = 0; setTimeout(go); } });
  on('selection change prefs docs', go);
  tabs(); setDock(innerWidth > 900);
  const s = $('splitter');
  s.addEventListener('pointerdown', e => { s.setPointerCapture(e.pointerId); const x = e.clientX, w = $('dock').offsetWidth, mv = ev => { $('dock').style.width = Math.min(innerWidth * .6, Math.max(230, w + x - ev.clientX)) + 'px'; }; s.addEventListener('pointermove', mv); s.addEventListener('pointerup', () => s.removeEventListener('pointermove', mv), { once: true }); });
}
