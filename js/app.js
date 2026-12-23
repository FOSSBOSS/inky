// Start-up and input: pointer, keyboard, wheel, clipboard, file drop, dialogs and session storage.
import * as G from './geom.js';
import * as S from './svg.js';
import * as C from './commands.js';
import { ed, $, on, emit, say, newDoc, addDoc, activate, commit, select, view, zoomTo, k, eventPoint, setGuide, guides, draw, viewport, pick, fit } from './editor.js';
import { tools, pan } from './tools.js';
import { nodeTool } from './nodetool.js';
import { textTool, gradientTool } from './texttool.js';
import { bucketTool } from './bucket.js';
import { icon } from './icons.js';
import { h, build, contextMenu, closeMenus, trackMouse, shortcut } from './ui.js';
import { buildDock, setDock } from './panels.js';

const all = { ...tools, node: nodeTool, text: textTool, gradient: gradientTool, bucket: bucketTool };
const TOOLBOX = [['select', 'Select and transform', 's'], ['node', 'Edit nodes', 'n'], '-', ['rect', 'Rectangles', 'r'], ['ellipse', 'Ellipses and circles', 'e'], ['star', 'Stars and polygons', '*'], ['spiral', 'Spirals', 'i'], '-', ['pen', 'Bézier curves and lines', 'b'], ['pencil', 'Freehand lines', 'p'], ['calligraphy', 'Calligraphy', 'c'], ['text', 'Text', 't'], '-', ['gradient', 'Gradients', 'g'], ['bucket', 'Fill enclosed areas (paint bucket)', 'u'], ['dropper', 'Pick colours', 'd'], ['eraser', 'Eraser', 'shift+e'], '-', ['measure', 'Measure', 'm'], ['zoom', 'Zoom', 'z'], ['pan', 'Pan', 'q']];

function setTool(name) {
  if (!all[name]) return;
  ed.tool?.finish?.();
  ed.tool = all[name]; ed.toolName = name;
  document.querySelectorAll('#tools button').forEach(b => { b.classList.toggle('on', b.dataset.tool === name); b.setAttribute('aria-pressed', b.dataset.tool === name); });
  $('viewport').style.cursor = ed.tool.cursor;
  ed.tool.activate?.(); emit('tool'); emit('selection'); draw(); say(ed.tool.hint);
}
on('settool', setTool);
on('selection change', () => { if (ed.tool === nodeTool) nodeTool.load(); });

// ---------- pointer ----------
const vp = $('viewport');
let press = null, space = false, lastDown = { t: 0 };
function guideDrag(e, g, axis) {
  const at = p => axis === 'x' ? p.x : p.y, start = g && guides().find(o => o.g === g)?.at;
  return {
    move(ev) { let v = at(eventPoint(ev)); if (ed.prefs.snap) { const vb = ed.doc.vb, [o, s] = axis === 'x' ? [vb.x, vb.w] : [vb.y, vb.h]; for (const t of [o, o + s / 2, o + s]) if (Math.abs(t - v) * k() < 6) v = t; } g = setGuide(g, axis, v); draw(); this.moved = true; },
    up(ev) { const r = viewport(), out = ev.clientX < r.left || ev.clientY < r.top || ev.clientX > r.right || ev.clientY > r.bottom; if (!this.moved) return; if (out) g?.remove(); commit(out ? 'Remove guide' : start === undefined ? 'Add guide' : 'Move guide'); },
  };
}
vp.addEventListener('pointerdown', e => {
  closeMenus();
  if (press) return;
  if (document.activeElement !== $('typing')) document.activeElement?.blur?.();
  if (e.button === 2 && ed.toolName !== 'pen') return;
  vp.setPointerCapture(e.pointerId);
  if (e.button === 1 || space) { e.preventDefault(); press = { tool: pan, id: e.pointerId }; vp.style.cursor = 'grabbing'; pan.down(e); return; }
  if (e.button > 2) return;
  if (e.target.guide && ['select', 'node'].includes(ed.toolName)) { press = { tool: guideDrag(e, e.target.guide.g, e.target.guide.axis), id: e.pointerId }; return; }
  // Our own double-click test: the overlay is redrawn between clicks, which breaks the native one.
  const dbl = e.button === 0 && performance.now() - lastDown.t < 400 && Math.hypot(e.clientX - lastDown.x, e.clientY - lastDown.y) < 5;
  lastDown = { t: dbl ? 0 : performance.now(), x: e.clientX, y: e.clientY };
  press = { tool: ed.tool, id: e.pointerId, dbl: dbl && ed.tool.dbl };
  if (!press.dbl) ed.tool.down?.(e, eventPoint(e));
});
vp.addEventListener('pointermove', e => {
  const p = eventPoint(e), r = viewport();
  C.trackPointer(e); trackMouse(p, e.clientX - r.left, e.clientY - r.top);
  if (press) { if (press.id === e.pointerId && !press.dbl) press.tool.move?.(e, p); } else ed.tool.hover?.(e, p);
});
function release(e) {
  if (!press || press.id !== e.pointerId) return;
  const t = press; press = null; vp.style.cursor = ed.tool.cursor;
  if (e.type === 'pointercancel') { t.tool.cancel?.(); return; }
  if (t.dbl) t.tool.dbl(e, eventPoint(e)); else t.tool.up?.(e, eventPoint(e));
}
vp.addEventListener('pointerup', release); vp.addEventListener('pointercancel', release);
vp.addEventListener('contextmenu', e => { e.preventDefault(); if (ed.toolName === 'pen' && tools.pen.nodes) return; if (ed.toolName === 'select' || ed.toolName === 'node') { const hit = pick(e.clientX, e.clientY); if (hit && !ed.sel.includes(hit)) select([hit]); } contextMenu(e); });
vp.addEventListener('wheel', e => {
  e.preventDefault();
  const u = e.deltaMode === 1 ? 32 : e.deltaMode === 2 ? 400 : 1, r = viewport();
  if (e.ctrlKey || e.metaKey) return zoomTo(ed.doc.cam.z * Math.exp(-Math.max(-120, Math.min(120, e.deltaY * u)) * (Math.abs(e.deltaY) < 20 ? .01 : .0025)), G.pt(e.clientX - r.left, e.clientY - r.top));
  const c = ed.doc.cam; if (e.shiftKey && !e.deltaX) c.x -= e.deltaY * u; else { c.x -= e.deltaX * u; c.y -= e.deltaY * u; }
  view();
}, { passive: false });
for (const [id, axis] of [['rulerX', 'y'], ['rulerY', 'x']]) $(id).addEventListener('pointerdown', e => {
  const c = $(id), g = guideDrag(e, null, axis); c.setPointerCapture(e.pointerId);
  const mv = ev => g.move(ev); c.addEventListener('pointermove', mv);
  c.addEventListener('pointerup', ev => { c.removeEventListener('pointermove', mv); g.up(ev); }, { once: true });
});

// ---------- keyboard ----------
const keymap = new Map(Object.entries(C.commands).filter(([, c]) => c[2]).map(([id, c]) => [c[2], id]));
keymap.set('ctrl+y', 'redo'); keymap.set('=', 'zoomIn'); keymap.set('ctrl+=', 'union'); keymap.set('backspace', 'delete'); keymap.set('ctrl+shift+i', 'import');
const toolkeys = new Map(TOOLBOX.filter(t => t !== '-').map(t => [t[2], t[0]]));
function combo(e) {
  const key = e.key.toLowerCase(), mod = (e.ctrlKey || e.metaKey ? 'ctrl+' : '') + (e.altKey ? 'alt+' : '');
  const list = [mod + (e.shiftKey ? 'shift+' : '') + key];
  if (e.key.length === 1 && !/[a-z]/i.test(e.key)) list.push(mod + key); // !, #, +, ( … already include Shift
  if ((e.ctrlKey || e.altKey) && /^Key[A-Z]$/.test(e.code)) list.push(mod + (e.shiftKey ? 'shift+' : '') + e.code[3].toLowerCase());
  return list;
}
const typingIn = t => t.matches?.('input:not([type=checkbox]):not([type=range]),textarea,select,[contenteditable]');
document.addEventListener('keydown', e => {
  if (document.querySelector('dialog[open]')) return;
  if (e.target === $('typing')) { if (e.key === 'Escape') { textTool.finish(); e.preventDefault(); } else requestAnimationFrame(draw); if (!(e.ctrlKey && /^[sd]$/i.test(e.key)) && !(e.ctrlKey && e.shiftKey && !/^[zv]$/i.test(e.key))) return; }
  else if (typingIn(e.target)) { if (e.key === 's' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); e.target.blur(); C.run('save'); } return; }
  if (e.target.closest?.('.menu')) return;
  if (e.key === ' ' && !e.target.closest?.('button')) { e.preventDefault(); if (!space) { space = true; if (!press) vp.style.cursor = 'grab'; } return; }
  if (press && e.key !== 'Escape') return; // finish the gesture first
  if (press) { press.tool.cancel?.(); press = null; e.preventDefault(); return; }
  if (e.target.closest?.('button') && ['Enter', 'Tab', ' '].includes(e.key)) return;
  if (e.key === 'Tab' && document.activeElement !== document.body && document.activeElement !== vp) return;
  if (ed.tool.key?.(e)) { e.preventDefault(); return; }
  const keys = combo(e), id = keys.map(c => keymap.get(c)).find(Boolean);
  if (id) { e.preventDefault(); C.run(id); return; }
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const t = keys.map(c => toolkeys.get(c)).find(Boolean);
  if (t) { e.preventDefault(); setTool(t); }
});
document.addEventListener('keyup', e => { if (e.key === ' ') { space = false; if (!press) vp.style.cursor = ed.tool.cursor; } });
window.addEventListener('blur', () => { space = false; });
for (const n of ['input', 'select']) $('typing').addEventListener(n, () => n === 'input' ? textTool.input() : draw());
document.addEventListener('selectionchange', () => { if (document.activeElement === $('typing')) draw(); });

// ---------- clipboard and files ----------
const canClip = e => !typingIn(e.target) && !document.querySelector('dialog[open]');
document.addEventListener('copy', e => { if (canClip(e)) C.onCopy(e, false); });
document.addEventListener('cut', e => { if (canClip(e)) C.onCopy(e, true); });
document.addEventListener('paste', e => { if (canClip(e)) C.onPaste(e); });
$('file').onchange = e => { C.openFiles([...e.target.files]); e.target.value = ''; };
$('importFile').onchange = e => { C.importFiles([...e.target.files]); e.target.value = ''; };
document.addEventListener('dragover', e => { if (e.dataTransfer?.types.includes('Files')) e.preventDefault(); });
document.addEventListener('drop', e => { if (e.dataTransfer?.files.length) { e.preventDefault(); C.openFiles([...e.dataTransfer.files], eventPoint(e)); } });

// ---------- dialogs ----------
const dialog = (title, ...body) => { const d = h('dialog', { 'aria-label': title, onclose: () => d.remove() }, h('h2', {}, title), ...body); document.body.append(d); d.showModal(); return d; };
on('source', () => {
  ed.tool?.finish?.();
  const t = h('textarea', { className: 'source', spellcheck: false, 'aria-label': 'SVG source' }), msg = h('p', { className: 'note' }, 'Scripts and external links are removed when you apply.'); t.value = S.serialize(ed.root).replace(/></g, '>\n<');
  const d = dialog('SVG source', t, msg, h('div', { className: 'row end' }, h('button', { className: 'tb', onclick: () => d.close() }, 'Cancel'), h('button', { className: 'primary', onclick: () => {
    try { const { root } = S.parseSVG(t.value); ed.doc.root = root; $('art').replaceChildren(root); ed.doc.sel = []; ed.doc.entered = null; commit('Edit source'); emit('selection'); view(); d.close(); } catch (e) { msg.textContent = e.message; msg.classList.add('error'); }
  } }, 'Apply')));
});
on('about', () => { const d = dialog('About Inky', h('p', {}, 'A vector drawing editor that runs entirely in the browser. Your drawings stay on this computer.'), h('p', {}, 'Inky is an independent project written from scratch. It is inspired by Inkscape and uses the same SVG extensions, but it is not made or endorsed by the Inkscape project.'), h('p', {}, h('a', { href: 'https://github.com/FOSSBOSS/inky', target: '_blank', rel: 'noopener' }, 'Source code'), ' (MIT licence)'), h('div', { className: 'row end' }, h('button', { className: 'primary', onclick: () => d.close() }, 'Close'))); });
on('shortcuts', () => {
  const rows = (t, l) => [h('h3', {}, t), h('dl', {}, l.flatMap(([a, b]) => [h('dt', {}, a), h('dd', {}, b)]))];
  const d = dialog('Keys and mouse', h('div', { className: 'keys' },
    h('div', {}, rows('Mouse', [['Wheel', 'Scroll up and down'], ['Shift+wheel', 'Scroll sideways'], ['Ctrl+wheel', 'Zoom at the pointer'], ['Space+drag, middle drag', 'Pan'], ['Click selected object', 'Switch to rotate and skew'], ['Alt+click', 'Select under'], ['Alt+drag', 'Move the selection from anywhere'], ['Ctrl+click', 'Select inside a group'], ['Ctrl+drag', 'Keep ratio, axis or 15° steps'], ['Shift+drag handle', 'Scale around the centre'], ['Drag from ruler', 'Add a guide']]), rows('Tools', TOOLBOX.filter(t => t !== '-').map(t => [t[2].replace('shift+e', 'Shift+E').toUpperCase(), t[1]]))),
    h('div', {}, rows('Commands', Object.keys(C.commands).filter(shortcut).map(i => [shortcut(i), C.commands[i][0].replace('…', '')])))), h('div', { className: 'row end' }, h('button', { className: 'primary', onclick: () => d.close() }, 'Close')));
});

// ---------- session: open documents survive a reload ----------
const KEY = 'inky.session.v1';
let timer = 0, stored = true;
function store() {
  timer = 0;
  try { localStorage.setItem(KEY, JSON.stringify({ active: ed.docs.indexOf(ed.doc), docs: ed.docs.map(d => ({ name: d.name, text: d.history[d.index].text, clean: !d.dirty, cam: d.cam })) })); stored = true; }
  catch { if (stored) say('This drawing is too large to back up in the browser. Save it to a file.'); stored = false; }
}
on('docs change', () => { if (!timer) timer = setTimeout(store, 800); });
window.addEventListener('pagehide', () => { ed.tool?.finish?.(); store(); });
window.addEventListener('beforeunload', e => { if (!stored && ed.docs.some(d => d.dirty)) e.preventDefault(); });
function restore() {
  let s;
  try { s = JSON.parse(localStorage.getItem(KEY)); } catch { return false; }
  if (!s?.docs?.length) return false;
  for (const d of s.docs) { try { const doc = addDoc(d.name, S.parseSVG(d.text).root, { cam: d.cam?.z > 0 ? d.cam : null }); if (!d.clean) doc.saved = ''; } catch { /* skip a damaged entry */ } }
  if (!ed.docs.length) return false;
  activate(ed.docs[s.active] || ed.docs[0]);
  return true;
}

// ---------- start ----------
for (const t of TOOLBOX) $('tools').append(t === '-' ? h('i', { className: 'sep' }) : (() => { const label = `${t[1]} (${t[2].replace('shift+', 'Shift+').replace(/.$/, c => c.toUpperCase())})`, b = h('button', { className: 'ib', title: label, 'aria-label': label, html: icon(t[0]), onclick: () => setTool(t[0]) }); b.dataset.tool = t[0]; return b; })());
$('dockToggle').innerHTML = icon('dock'); $('dockToggle').onclick = () => setDock($('dock').hidden);
let last = null;
on('docs', () => { if (ed.doc !== last) { last = ed.doc; ed.prefs.unit = ed.doc.unitPref || (G.UNITS[ed.doc.unit] ? ed.doc.unit : 'px'); emit('prefs'); } });
ed.tool = tools.select; ed.toolName = 'select';
const restored = restore();
if (!restored) newDoc();
build(); buildDock(); setTool('select');
emit('docs'); emit('change');
if (restored) view(); else fit();
window.inky = { ed, C, S, G, view }; // handy in the browser console
