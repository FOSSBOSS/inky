// Widgets, menus, the tool controls bar, rulers, palette, tabs and status bar.
import * as G from './geom.js';
import * as S from './svg.js';
import * as P from './paint.js';
import * as C from './commands.js';
import { ed, $, on, emit, say, commit, select, selBox, activate, closeDoc, newDoc, zoomTo, toUnit, fromUnit, show, k, draw, viewport, usable } from './editor.js';
import { icon } from './icons.js';
import { opts, readStar, writeStar, readSpiral, writeSpiral } from './tools.js';
import { nodeTool } from './nodetool.js';
import { bucketOpts } from './bucket.js';
import { font, relayout, lineHeight, gradientOpts, textTool } from './texttool.js';

// ---------- widgets ----------
export function h(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [a, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (a.startsWith('on')) e.addEventListener(a.slice(2), v); else if (a === 'html') e.innerHTML = v; // static icon markup only
    else if (a in e && a !== 'list') e[a] = v; else e.setAttribute(a, v === true ? '' : v);
  }
  e.append(...kids.flat().filter(x => x !== null && x !== undefined && x !== false));
  return e;
}
export const keyText = s => !s ? '' : s.split('+').map((w, i, a) => w === '' ? (i === a.length - 1 ? '+' : '') : { ctrl: 'Ctrl', shift: 'Shift', alt: 'Alt', pageup: 'PgUp', pagedown: 'PgDn', delete: 'Del', home: 'Home', end: 'End', enter: 'Enter' }[w] || w.toUpperCase()).filter(Boolean).join('+');
export const shortcut = id => C.commands[id][4] || keyText(C.commands[id][2]);
export const cmdButton = (id, ic) => { const [label] = C.commands[id], s = shortcut(id), t = label.replace('…', '') + (s ? ` (${s})` : ''); return h('button', { className: 'ib', title: t, 'aria-label': t, html: icon(ic || C.commands[id][3]), onclick: () => C.run(id) }); };
export const iconButton = (ic, title, onclick, cls = '') => h('button', { className: 'ib ' + cls, title, 'aria-label': title, html: icon(ic), onclick });
/** Number box with − and + buttons that also understands sums and units ("20mm + 1in"). */
export function numField({ label, title = label, get, set, step = 1, min = -Infinity, max = Infinity, unit, suffix, wide }) {
  const input = h('input', { type: 'text', inputMode: 'decimal', title, 'aria-label': title, className: wide ? 'wide' : '' });
  const put = v => { if (Number.isFinite(v)) set(Math.min(max, Math.max(min, v))); refresh(true); };
  const read = () => G.parseQuantity(input.value.replace(/[%°]/g, ''), unit ? unit() : 'px');
  const bump = d => { const v = read(); if (Number.isFinite(v)) put(G.num(v + d * step, 4)); };
  function refresh(force) { if (document.activeElement === input && force !== true) return; const v = get(); input.disabled = v === null; box.classList.toggle('off', v === null); input.value = v === null ? '' : v; }
  input.addEventListener('change', () => put(read()));
  input.addEventListener('focus', () => input.select());
  input.addEventListener('keydown', e => { if (e.key === 'Enter') { input.blur(); } else if (e.key === 'Escape') { refresh(true); input.blur(); } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); bump((e.key === 'ArrowUp' ? 1 : -1) * (e.shiftKey ? 10 : 1)); } });
  const box = h('span', { className: 'num' }, input, suffix && h('span', { className: 'suffix' }, suffix), h('button', { tabIndex: -1, 'aria-label': `Decrease ${title}`, onclick: e => bump(e.shiftKey ? -10 : -1) }, '−'), h('button', { tabIndex: -1, 'aria-label': `Increase ${title}`, onclick: e => bump(e.shiftKey ? 10 : 1) }, '+'));
  const wrap = label ? h('label', { className: 'field' }, h('span', {}, label), box) : box;
  wrap.refresh = refresh; refresh();
  return wrap;
}
export function choice({ label, options, get, set, title = label }) {
  const s = h('select', { title, 'aria-label': title, onchange: () => { set(s.value); s.blur(); } }, options.map(o => { const [v, t] = Array.isArray(o) ? o : [o, o]; return h('option', { value: v }, t); }));
  const w = label ? h('label', { className: 'field' }, h('span', {}, label), s) : s;
  w.refresh = () => { const v = get(); s.disabled = v === null; if (v !== null) { if (![...s.options].some(o => o.value === v)) s.append(h('option', { value: v }, v)); s.value = v; } };
  w.refresh(); return w;
}
export function check({ label, get, set }) { const c = h('input', { type: 'checkbox', onchange: () => set(c.checked) }), w = h('label', { className: 'check' }, c, label); w.refresh = () => { c.checked = get(); }; w.refresh(); return w; }
export function toggleButton(ic, title, get, set) { const b = iconButton(ic, title, () => { set(!get()); b.refresh(); }); b.refresh = () => { b.classList.toggle('on', !!get()); b.setAttribute('aria-pressed', !!get()); }; b.refresh(); return b; }
export const refreshAll = root => root.querySelectorAll('*').forEach(e => e.refresh?.());
export const unitChoice = () => choice({ title: 'Units', options: Object.keys(G.UNITS), get: () => ed.prefs.unit, set: v => { ed.prefs.unit = ed.doc.unitPref = v; emit('prefs'); emit('view'); draw(); } });
const sep = () => h('i', { className: 'sep' });
const unitName = () => ed.prefs.unit;

// ---------- menus ----------
let openMenu = null;
export function closeMenus() { openMenu?.pop.remove(); openMenu?.b?.setAttribute('aria-expanded', 'false'); openMenu = null; }
function popup(ids, x, y, b) {
  closeMenus();
  const pop = h('div', { className: 'menu', role: 'menu' }, ids.map(id => id === '-' ? h('hr') : h('button', { role: 'menuitem', onclick: () => { closeMenus(); C.run(id); } }, h('span', { className: 'mi', html: C.commands[id][3] ? icon(C.commands[id][3]) : '' }), h('span', {}, C.commands[id][0]), h('kbd', {}, shortcut(id)))));
  document.body.append(pop);
  const r = pop.getBoundingClientRect();
  pop.style.left = Math.max(0, Math.min(x, innerWidth - r.width - 4)) + 'px'; pop.style.top = Math.max(0, Math.min(y, innerHeight - r.height - 4)) + 'px';
  pop.addEventListener('keydown', e => {
    const l = [...pop.querySelectorAll('button')], i = l.indexOf(document.activeElement), names = Object.keys(C.menus);
    if (e.key === 'ArrowDown') l[(i + 1) % l.length].focus(); else if (e.key === 'ArrowUp') l[(i - 1 + l.length) % l.length].focus();
    else if (b && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) { const j = names.indexOf(b.textContent), t = $('menus').children[(j + (e.key === 'ArrowRight' ? 1 : -1) + names.length) % names.length]; t.click(); }
    else if (e.key === 'Escape') { closeMenus(); b?.focus(); } else return;
    e.preventDefault(); e.stopPropagation();
  });
  openMenu = { pop, b };
  b?.setAttribute('aria-expanded', 'true');
}
export function contextMenu(e) {
  const g = ed.sel.length === 1 && S.isGroup(ed.sel[0]);
  popup(ed.sel.length ? ['cut', 'copy', 'paste', 'duplicate', 'delete', '-', ...(g ? ['enter', 'ungroup'] : ['group']), 'raise', 'lower', '-', 'clip', 'unclip', '-', 'hide', 'lock', '-', 'fillStroke', 'xml'] : ['undo', 'redo', '-', 'paste', 'pasteInPlace', 'selectAll', '-', 'zoomDraw', 'zoomPage', 'docprops'], e.clientX, e.clientY);
}
function buildMenus() {
  for (const [name, ids] of Object.entries(C.menus)) {
    const b = h('button', { 'aria-haspopup': 'menu', 'aria-expanded': 'false', onclick: () => { if (openMenu?.b === b) return closeMenus(); const r = b.getBoundingClientRect(); popup(ids, r.left, r.bottom, b); openMenu.pop.querySelector('button').focus(); }, onpointerenter: () => { if (openMenu?.b && openMenu.b !== b) b.click(); } }, name);
    $('menus').append(b);
  }
  document.addEventListener('pointerdown', e => { if (openMenu && !e.target.closest('.menu,#menus')) closeMenus(); }, true);
  const row = (id, ids) => $(id).append(...ids.map(i => i === '-' ? sep() : cmdButton(i)));
  row('commandbar', ['new', 'open', 'save', 'print', '-', 'import', 'export', '-', 'undo', 'redo', '-', 'copy', 'cut', 'paste', '-', 'zoomSel', 'zoomDraw', 'zoomPage', '-', 'duplicate', 'clone', 'unlink', '-', 'group', 'ungroup', '-', 'fillStroke', 'textDlg', 'layers', 'xml', 'alignDlg', 'transformDlg', '-', 'docprops']);
}

// ---------- tool controls ----------
const one = fn => ed.sel.length === 1 && fn(ed.sel[0]) ? ed.sel[0] : null;
const box = key => numField({ label: key.toUpperCase(), title: { x: 'Horizontal position', y: 'Vertical position', w: 'Width', h: 'Height' }[key], unit: unitName, get: () => { const b = selBox(); if (!b) return null; const vb = ed.doc.vb; return show(key === 'x' ? b.x - vb.x : key === 'y' ? b.y - vb.y : b[key]); }, set: v => { const vb = ed.doc.vb; C.setBox(key, fromUnit(v) + (key === 'x' ? vb.x : key === 'y' ? vb.y : 0)); } });
const attr = (match, label, a, extra) => numField({ label, unit: unitName, min: 0, get: () => { const e = one(match); return e ? show(e[a].baseVal.value) : null; }, set: v => { const e = one(match); if (!e) return; S.set(e, { [a]: G.num(fromUnit(v)) }); extra?.(e, fromUnit(v)); commit('Edit shape'); emit('selection'); } });
const isRect = e => e.localName === 'rect', isStar = e => S.sodi(e, 'type') === 'star', isSpiral = e => S.sodi(e, 'type') === 'spiral';
const param = (match, read, write, store, key, o) => numField({ ...o, get: () => { const e = one(match); return String(G.num((e ? read(e) : store)[key], 3)); }, set: v => { store[key] = v; const e = one(match); if (e) { const s = read(e); write(e, { ...s, [key]: v }, s); commit('Edit shape'); emit('selection'); } } });
export const textTargets = () => P.targets().filter(e => e.localName === 'text');
export function textStyle(props, label = 'Change text style') { for (const e of textTargets()) { for (const [p, v] of Object.entries(props)) { S.setCSS(e, p, v); e.querySelectorAll('tspan,textPath').forEach(t => S.setCSS(t, p, '')); } relayout(e); } if (textTargets().length) { commit(label); emit('selection'); } if (textTool.e) $('typing').focus({ preventScroll: true }); }
const FONTS = ['sans-serif', 'serif', 'monospace', 'cursive', 'Arial', 'Helvetica', 'Verdana', 'Tahoma', 'Trebuchet MS', 'Times New Roman', 'Georgia', 'Garamond', 'Courier New', 'Ubuntu', 'DejaVu Sans', 'DejaVu Serif', 'Noto Sans', 'Noto Serif', 'Liberation Sans', 'Roboto', 'Open Sans', 'Impact', 'Comic Sans MS'];
export function textControls() {
  const cs = () => { const t = textTargets()[0]; return t && getComputedStyle(t.querySelector('tspan') || t); };
  const fam = h('input', { type: 'text', className: 'fontname', title: 'Font family', 'aria-label': 'Font family', onchange: () => { font.family = fam.value.replace(/[;{}"\\]/g, '') || 'sans-serif'; textStyle({ 'font-family': font.family }, 'Change font'); } }); fam.setAttribute('list', 'fonts');
  fam.refresh = () => { if (document.activeElement !== fam) fam.value = (cs()?.fontFamily || font.family).replace(/["']/g, ''); }; fam.refresh();
  const size = numField({ title: 'Font size in points', suffix: 'pt', min: .1, step: 1, get: () => String(G.num((cs() ? parseFloat(cs().fontSize) * ed.doc.scale : font.px) * .75, 2)), set: v => { font.px = v / .75; textStyle({ 'font-size': G.num(font.px / ed.doc.scale) + 'px' }, 'Change font size'); } });
  const tog = (txt, title, prop, onv, key, test) => { const b = h('button', { className: 'ib txt', title, 'aria-label': title, onclick: () => { const v = b.classList.contains('on') ? (prop === 'text-decoration-line' ? 'none' : 'normal') : onv; if (key) font[key] = v; textStyle({ [prop]: v }); refreshAll($('controls')); } }, txt); b.refresh = () => { const c = cs(); b.classList.toggle('on', c ? test(c) : key ? font[key] === onv : false); }; b.refresh(); return b; };
  const al = (ic, title, v) => { const b = iconButton(ic, title, () => textStyle({ 'text-anchor': v === 'start' ? '' : v }, 'Align text')); b.refresh = () => b.classList.toggle('on', (cs()?.textAnchor || 'start') === v); b.refresh(); return b; };
  return [fam, size, tog('B', 'Bold', 'font-weight', 'bold', 'weight', c => +c.fontWeight >= 600), tog('I', 'Italic', 'font-style', 'italic', 'style', c => c.fontStyle === 'italic'), tog('U', 'Underline', 'text-decoration-line', 'underline', null, c => c.textDecorationLine.includes('underline')), al('al', 'Align left', 'start'), al('ahc', 'Centre', 'middle'), al('ar', 'Align right', 'end'),
    numField({ label: 'Spacing', title: 'Line spacing', step: .1, min: .1, get: () => { const t = textTargets()[0]; return t ? String(G.num(lineHeight(t), 2)) : null; }, set: v => textStyle({ 'line-height': String(v) }, 'Change line spacing') }),
    numField({ label: 'Letters', title: 'Letter spacing', step: .5, unit: unitName, get: () => { const c = cs(); return c ? show(parseFloat(c.letterSpacing) || 0) : null; }, set: v => textStyle({ 'letter-spacing': v ? G.num(fromUnit(v)) + 'px' : '' }, 'Change letter spacing') })];
}
const slide = (store, key, label, o = {}) => numField({ label, get: () => String(store[key]), set: v => { store[key] = v; }, ...o });
const bars = {
  select: () => ['selectAll', 'selectAllLayers', 'deselect', '-', 'ccw', 'cw', 'flipH', 'flipV', '-', 'top', 'raise', 'lower', 'bottom', '-'].map(i => i === '-' ? sep() : cmdButton(i)).concat([
    box('x'), box('y'), box('w'), toggleButton('lock', 'Lock width and height ratio', () => ed.prefs.lockRatio, v => { ed.prefs.lockRatio = v; }), box('h'), unitChoice(), sep(),
    toggleButton('scalestroke', 'Scale stroke width with objects', () => ed.prefs.scaleStroke, v => { ed.prefs.scaleStroke = v; }), toggleButton('scalecorner', 'Scale rounded corners with rectangles', () => ed.prefs.scaleCorners, v => { ed.prefs.scaleCorners = v; })]),
  node: () => {
    const b = (ic, t, f) => iconButton(ic, t, () => { f(); }), xy = a => numField({ label: a.toUpperCase(), title: `Node ${a}`, unit: unitName, get: () => { const w = nodeTool.where(); return w ? show(w[a] - ed.doc.vb[a]) : null; }, set: v => nodeTool.place(a, fromUnit(v) + ed.doc.vb[a]) });
    return [b('nodeadd', 'Add nodes between selected ones (Insert)', () => nodeTool.insert()), b('nodedel', 'Delete selected nodes (Del)', () => nodeTool.remove()), sep(), b('nodejoin', 'Join end nodes (Shift+J)', () => nodeTool.join()), b('nodebreak', 'Break path at nodes (Shift+B)', () => nodeTool.breakAt()), b('segjoin', 'Join end nodes with a segment', () => nodeTool.join(true)), b('segdel', 'Delete segment (Alt+Del)', () => nodeTool.deleteSegment()), sep(),
      b('cusp', 'Make nodes corners (Shift+C)', () => nodeTool.setType('c')), b('smooth', 'Make nodes smooth (Shift+S)', () => nodeTool.setType('s')), b('symm', 'Make nodes symmetric (Shift+Y)', () => nodeTool.setType('z')), b('auto', 'Make nodes auto-smooth (Shift+A)', () => nodeTool.setType('a')), sep(), b('segline', 'Make segments lines (Shift+L)', () => nodeTool.toLine()), b('segcurve', 'Make segments curves (Shift+U)', () => nodeTool.toCurve()), sep(),
      h('button', { className: 'tb', title: 'Convert shape to path (Ctrl+Shift+C)', onclick: () => C.run('toPath') }, 'Object to path'), h('button', { className: 'tb', onclick: () => C.run('strokePath') }, 'Stroke to path'), sep(), xy('x'), xy('y'), unitChoice()];
  },
  rect: () => [attr(isRect, 'W', 'width'), attr(isRect, 'H', 'height'),
    ...['rx', 'ry'].map(a => numField({ label: a === 'rx' ? 'Rx' : 'Ry', title: 'Corner radius', unit: unitName, min: 0, get: () => { const e = one(isRect); return show(e ? e[a].baseVal.value : opts.rect[a]); }, set: v => { const u = fromUnit(v), e = one(isRect); opts.rect[a] = u; if (!opts.rect[a === 'rx' ? 'ry' : 'rx']) opts.rect.rx = opts.rect.ry = u; if (e) { S.set(e, { [a]: G.num(u) }); if (!e.hasAttribute(a === 'rx' ? 'ry' : 'rx')) S.set(e, { [a === 'rx' ? 'ry' : 'rx']: G.num(u) }); commit('Round corners'); emit('selection'); } } })),
    unitChoice(), h('button', { className: 'tb', onclick: () => { opts.rect.rx = opts.rect.ry = 0; ed.sel.filter(isRect).forEach(e => S.set(e, { rx: null, ry: null })); commit('Sharpen corners'); emit('selection'); } }, 'Make corners sharp')],
  ellipse: () => { const isEl = e => e.localName === 'ellipse' || e.localName === 'circle', r = (label, a) => numField({ label, unit: unitName, min: .001, get: () => { const e = one(isEl); return e ? show(e[e.localName === 'circle' ? 'r' : a].baseVal.value) : null; }, set: v => { const b = selBox(), key = a === 'rx' ? 'w' : 'h', f = 2 * fromUnit(v) / b[key]; C.transform(G.scaling(a === 'rx' ? f : 1, a === 'ry' ? f : 1, G.center(b)), 'Resize ellipse'); } }); return [r('Rx', 'rx'), r('Ry', 'ry'), unitChoice()]; },
  star: () => {
    const w = (e, s, old) => { const n = Math.max(3, Math.round(s.sides)); writeStar(e, { ...s, sides: n, arg2: old && old.sides !== n ? s.arg1 + Math.PI / n : s.arg2 }); };
    const mode = v => { opts.star.polygon = v; const e = one(isStar); if (e) { const s = readStar(e); writeStar(e, { ...s, flat: v }); commit(v ? 'Star to polygon' : 'Polygon to star'); emit('selection'); } refreshAll($('controls')); };
    const b = (t, v) => { const x = h('button', { className: 'tb', onclick: () => mode(v) }, t); x.refresh = () => { const e = one(isStar); x.classList.toggle('on', (e ? readStar(e).flat : opts.star.polygon) === v); }; x.refresh(); return x; };
    return [b('Polygon', true), b('Star', false), param(isStar, readStar, w, opts.star, 'sides', { label: 'Corners', min: 3, max: 1000 }),
      numField({ label: 'Spoke ratio', step: .05, min: .01, max: 1, get: () => { const e = one(isStar); if (!e) return String(opts.star.ratio); const s = readStar(e); return s.flat ? null : String(G.num(s.r2 / s.r1, 3)); }, set: v => { opts.star.ratio = v; const e = one(isStar); if (e) { const s = readStar(e); writeStar(e, { ...s, r2: s.r1 * v }); commit('Edit star'); emit('selection'); } } }), param(isStar, readStar, w, opts.star, 'rounded', { label: 'Rounded', step: .05, min: -10, max: 10 })];
  },
  spiral: () => [param(isSpiral, readSpiral, writeSpiral, opts.spiral, 'revolution', { label: 'Turns', step: .5, min: .05, max: 200 }), param(isSpiral, readSpiral, writeSpiral, opts.spiral, 'expansion', { label: 'Divergence', step: .1, min: .01, max: 50 }), param(isSpiral, readSpiral, writeSpiral, opts.spiral, 't0', { label: 'Inner radius', step: .05, min: 0, max: .98 })],
  pen: () => [widthField()], pencil: () => [slide(opts.pencil, 'smooth', 'Smoothing', { min: 0, max: 100, step: 5 }), widthField()],
  calligraphy: () => [slide(opts.calligraphy, 'width', 'Width (px)', { min: 1, max: 500 }), slide(opts.calligraphy, 'thin', 'Thinning', { min: -100, max: 100, step: 5, title: 'How much fast strokes get thinner' }), slide(opts.calligraphy, 'angle', 'Angle', { min: -90, max: 90, step: 5 }), slide(opts.calligraphy, 'fixation', 'Fixation', { min: 0, max: 100, step: 5, title: '100 keeps the nib angle fixed, 0 turns it with the stroke' })],
  text: textControls,
  gradient: () => [choice({ label: 'New', options: [['linear', 'Linear'], ['radial', 'Radial']], get: () => gradientOpts.type, set: v => { gradientOpts.type = v; } }), choice({ label: 'on', options: [['fill', 'Fill'], ['stroke', 'Stroke']], get: () => gradientOpts.prop, set: v => { gradientOpts.prop = v; emit('selection'); } }), sep(), h('button', { className: 'tb', onclick: () => { P.addStop(gradientOpts.prop); emit('selection'); } }, 'Add stop'), h('button', { className: 'tb', onclick: () => { P.removeStop(gradientOpts.prop, P.active.stop); emit('selection'); } }, 'Delete stop'), h('button', { className: 'tb', onclick: () => P.reverseStops(gradientOpts.prop) }, 'Reverse')],
  bucket: () => [slide(bucketOpts, 'tolerance', 'Similar colours', { suffix: '%', min: 0, max: 100, step: 5, title: 'How different a colour may be and still count as the same area' }),
    choice({ label: 'Close gaps', title: 'Gaps in the outline up to this wide on screen do not let the fill out', options: [['0', 'None'], ['3', 'Small (6 px)'], ['6', 'Medium (12 px)'], ['12', 'Large (24 px)']], get: () => String(bucketOpts.gap), set: v => { bucketOpts.gap = +v; } }),
    slide(bucketOpts, 'grow', 'Grow by (px)', { min: -20, max: 20, step: .5, title: 'Extend the fill under the lines around it, in screen pixels. It never covers an outline' })],
  eraser: () => [choice({ label: 'Mode', options: [['delete', 'Delete touched objects'], ['cut', 'Cut from filled shapes']], get: () => opts.eraser.mode, set: v => { opts.eraser.mode = v; } }), slide(opts.eraser, 'width', 'Width (px)', { min: 1, max: 500 })],
  measure: () => [h('span', { className: 'note' }, 'Units'), unitChoice()], zoom: () => ['zoomIn', 'zoomOut', '-', 'zoomSel', 'zoomDraw', 'zoomPage'].map(i => i === '-' ? sep() : cmdButton(i)),
};
const widthField = () => numField({ label: 'Stroke width (px)', min: .01, step: .5, get: () => String(G.num(ed.strokePx, 3)), set: v => { ed.strokePx = v; if (ed.sel.length) P.style({ 'stroke-width': String(G.num(v / ed.doc.scale)) }, 'Set stroke width'); } });
export function buildControls() { $('controls').replaceChildren(...(bars[ed.toolName]?.() || [h('span', { className: 'note' }, ed.tool.hint)])); }

// ---------- rulers ----------
function rulers(mouse) {
  const r = viewport(), dpr = devicePixelRatio || 1, u = G.UNITS[ed.prefs.unit] * ed.doc.cam.z, cam = ed.doc.cam;
  const steps = [1, 2, 5]; let major = 1;
  for (let e = -4; e < 8; e++) { const f = steps.map(s => s * 10 ** e).find(s => s * u >= 60); if (f) { major = f; break; } }
  const sub = major * u >= 100 ? 10 : 5;
  for (const [id, len, off, hor] of [['rulerX', r.width, cam.x, true], ['rulerY', r.height, cam.y, false]]) {
    const c = $(id), T = 18; c.width = Math.max(1, (hor ? len : T) * dpr); c.height = Math.max(1, (hor ? T : len) * dpr);
    const x = c.getContext('2d'), vb = ed.doc.vb, b = selBox();
    x.scale(dpr, dpr); x.font = '9px sans-serif';
    if (b) { x.fillStyle = '#2f5d8a'; const s = k(), p = hor ? (b.x - vb.x) * s + cam.x : (b.y - vb.y) * s + cam.y, w = (hor ? b.w : b.h) * s; hor ? x.fillRect(p, 14, w, 4) : x.fillRect(14, p, 4, w); }
    x.strokeStyle = '#8b8b8b'; x.fillStyle = '#b8b8b8'; x.beginPath();
    const st = major * u / sub;
    for (let i = Math.floor(-off / st); i * st + off < len; i++) {
      const p = Math.round(i * st + off) + .5, big = i % sub === 0, l = big ? 14 : i % (sub / 5 * (sub === 10 ? 2.5 : 1)) === 0 ? 6 : 4;
      hor ? (x.moveTo(p, T), x.lineTo(p, T - l)) : (x.moveTo(T, p), x.lineTo(T - l, p));
      if (big) { const t = String(G.num(i / sub * major, 4)); if (hor) x.fillText(t, p + 3, 9); else { x.save(); x.translate(9, p - 3); x.rotate(-Math.PI / 2); x.fillText(t, 0, 0); x.restore(); } }
    }
    x.stroke();
    if (mouse) { x.fillStyle = '#fff'; x.beginPath(); const m = hor ? mouse.x : mouse.y; hor ? (x.moveTo(m - 4, 12), x.lineTo(m + 4, 12), x.lineTo(m, 18)) : (x.moveTo(12, m - 4), x.lineTo(12, m + 4), x.lineTo(18, m)); x.fill(); }
  }
}
let mouse = null, rq = false;
export const redrawRulers = () => { if (!rq) { rq = true; requestAnimationFrame(() => { rq = false; if (ed.doc) rulers(mouse); }); } };
export function trackMouse(p, sx, sy) { mouse = { x: sx, y: sy }; $('cx').textContent = show(p.x - ed.doc.vb.x, 2); $('cy').textContent = show(p.y - ed.doc.vb.y, 2); redrawRulers(); }

// ---------- palette ----------
function buildPalette() {
  const c = ['none', '#000000']; for (let i = 1; i < 16; i += 1) c.push(P.hex({ r: i * 17, g: i * 17, b: i * 17 }));
  c.push('#800000', '#ff0000', '#808000', '#ffff00', '#008000', '#00ff00', '#008080', '#00ffff', '#000080', '#0000ff', '#800080', '#ff00ff');
  for (const hue of [0, 24, 45, 60, 80, 120, 160, 190, 210, 240, 270, 300, 330]) for (const l of [15, 28, 40, 50, 62, 75, 88]) c.push(P.hex(P.fromHSL({ h: hue, s: l === 50 ? 100 : 75, l })));
  $('palette').append(...c.map(v => { const t = `${v === 'none' ? 'No paint' : v}. Click for fill, Shift+click for stroke`, b = h('button', { title: t, 'aria-label': t, className: v === 'none' ? 'nopaint' : '', onclick: e => { P.setColor(e.shiftKey ? 'stroke' : 'fill', v); emit('selection'); }, oncontextmenu: e => { e.preventDefault(); P.setColor('stroke', v); emit('selection'); } }); if (v !== 'none') b.style.background = v; return b; }));
  $('palette').addEventListener('wheel', e => { $('palette').scrollLeft += e.deltaY || e.deltaX; }, { passive: true });
}

// ---------- document tabs ----------
function tabs() {
  $('tabs').replaceChildren(...ed.docs.map(d => h('div', { className: 'tab' + (d === ed.doc ? ' on' : ''), role: 'tab', 'aria-selected': String(d === ed.doc), tabIndex: 0, title: d.name, onclick: () => d !== ed.doc && activate(d), onkeydown: e => { if (e.key === 'Enter') activate(d); }, ondblclick: () => C.run('rename'), onauxclick: e => { if (e.button === 1) closeDoc(d); } }, h('span', {}, (d.dirty ? '*' : '') + d.name), h('button', { className: 'x', 'aria-label': `Close ${d.name}`, title: 'Close', onclick: e => { e.stopPropagation(); closeDoc(d); } }, '×'))), h('button', { className: 'addtab', title: 'New document', 'aria-label': 'New document', onclick: newDoc }, '+'));
  document.title = `${ed.doc.dirty ? '*' : ''}${ed.doc.name} - Inky`;
}

// ---------- status bar ----------
function status() {
  for (const prop of ['fill', 'stroke']) {
    const p = P.currentPaint(prop), s = $(prop + 'Swatch');
    s.className = 'swatch' + (p.type === 'none' ? ' nopaint' : ''); s.textContent = p.mixed ? 'Mixed' : p.type === 'none' ? 'None' : p.type === 'flat' ? '' : { linear: 'Linear', radial: 'Radial' }[p.type] || p.name;
    s.style.background = p.type === 'flat' && !p.mixed ? p.color : p.grad && !p.mixed ? `linear-gradient(90deg,${P.stopsOf(p.grad).map(x => { const d = P.stopData(x), c = P.parseColor(d.color); return `rgba(${c.r},${c.g},${c.b},${d.alpha}) ${d.t * 100}%`; }).join(',') || 'none'})` : '';
    s.title = `${prop[0].toUpperCase() + prop.slice(1)}: ${p.mixed ? 'different colours' : p.color || p.type}`;
  }
  const l = $('layerSel'), cur = ed.doc.layer;
  l.replaceChildren(...ed.doc.layers().reverse().map(x => h('option', { value: x.id }, S.label(x))), ...(cur ? [] : [h('option', {}, '(root)')])); l.value = cur?.id || '(root)';
  $('layerEye').innerHTML = icon(cur && S.hidden(cur) ? 'eyeoff' : 'eye'); $('layerLock').innerHTML = icon(cur && S.locked(cur) ? 'lock' : 'unlock');
}
let opacityField, zoomField;
export function build() {
  buildMenus(); buildPalette();
  document.body.append(h('datalist', { id: 'fonts' }, FONTS.map(f => h('option', { value: f }))));
  opacityField = numField({ title: 'Opacity', suffix: '%', min: 0, max: 100, step: 5, get: () => String(G.num((ed.sel[0] ? +getComputedStyle(ed.sel[0]).opacity : +ed.style.opacity) * 100, 1)), set: v => { if (!ed.sel.length) ed.style.opacity = String(v / 100); ed.sel.forEach(e => S.setCSS(e, 'opacity', String(G.num(v / 100, 4)))); commit('Change opacity'); emit('selection'); } });
  zoomField = numField({ title: 'Zoom', suffix: '%', min: 1, max: 25600, step: 10, get: () => String(G.num(ed.doc.cam.z * 100, ed.doc.cam.z < .1 ? 1 : 0)), set: v => zoomTo(v / 100) });
  $('opacitySlot').append(opacityField); $('zoomSlot').append(zoomField);
  for (const p of ['fill', 'stroke']) $(p + 'Swatch').onclick = () => emit('panel', { id: 'fill', tab: p });
  $('layerSel').onchange = e => { ed.doc.layerId = e.target.value; ed.doc.entered = null; e.target.blur(); emit('selection'); if (!usable(ed.doc.layer)) say('This layer is hidden or locked.'); };
  $('layerEye').onclick = () => C.run('hideLayer'); $('layerLock').onclick = () => C.run('lockLayer');
  const snap = toggleButton('snap', 'Snapping (%)', () => ed.prefs.snap, () => C.run('snap')); $('snapSlot').append(snap, h('button', { className: 'caretbtn', title: 'Snap settings', 'aria-label': 'Snap settings', onclick: () => emit('panel', 'document') }, '▾'), toggleButton('grid', 'Page grid (#)', () => ed.prefs.grid, () => C.run('grid')));
  let pend = false;
  const soon = () => { if (!pend) { pend = true; requestAnimationFrame(() => { pend = false; if (!ed.doc) return; status(); refreshAll($('controls')); opacityField.refresh(); redrawRulers(); }); } };
  on('selection change live prefs nodes', soon); on('prefs', () => refreshAll($('snapSlot')));
  on('docs change', tabs); on('view', () => { zoomField.refresh(); redrawRulers(); }); on('tool', buildControls);
  new ResizeObserver(() => { redrawRulers(); draw(); }).observe($('viewport'));
}
