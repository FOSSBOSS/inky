// Text and gradient tools.
import * as G from './geom.js';
import * as S from './svg.js';
import * as P from './paint.js';
import { ed, $, say, emit, commit, select, pick, k, toScreen, eventPoint, snap, snapStart, snapEnd, draw, O, screenPath, screenBox, create, canDraw } from './editor.js';

export const font = { family: 'sans-serif', px: 24, weight: 'normal', style: 'normal' };
const holder = e => e.querySelector('textPath');
const lines = e => {
  if (holder(e)) return [holder(e).textContent];
  const t = [...e.children].filter(c => c.localName === 'tspan'), rows = t.filter(c => S.sodi(c, 'role') === 'line');
  return rows.length ? rows.map(c => c.textContent) : [e.textContent.replace(/\s+/g, ' ').trim()];
};
export function setLines(e, list) {
  if (holder(e)) { holder(e).textContent = list.join(' '); return; }
  const first = e.querySelector('tspan'), x = e.getAttribute('x') || first?.getAttribute('x') || '0', y = parseFloat(e.getAttribute('y') || first?.getAttribute('y') || '0');
  const style = first?.getAttribute('style'), size = parseFloat(getComputedStyle(e).fontSize), lh = lineHeight(e);
  S.set(e, { 'xml:space': 'preserve', x, y });
  e.replaceChildren(...list.map((t, i) => { const s = S.el('tspan', { 'sodipodi:role': 'line', x: parseFloat(x), y: G.num(y + i * size * lh), style }); s.textContent = t; return s; }));
}
export const lineHeight = e => { const v = S.css(e, 'line-height'); return /^[\d.]+$/.test(v) ? +v : /%$/.test(v) ? parseFloat(v) / 100 : 1.25; };
/** Lay lines out again after a font size or line spacing change. */
export const relayout = e => { if (!holder(e) && [...e.children].some(c => S.sodi(c, 'role') === 'line')) setLines(e, lines(e)); };

export const textTool = {
  cursor: 'text', hint: 'Click to type, or click existing text to edit it. Enter starts a new line, Esc finishes.',
  e: null,
  edit(e, ev) {
    this.finish(); this.e = e; this.isNew = false; this.before = lines(e).join('\n');
    select([e]);
    const t = $('typing'); t.value = this.before; t.focus({ preventScroll: true });
    const i = ev ? this.indexAt(eventPoint(ev)) : t.value.length; t.setSelectionRange(i, i);
    draw(); say('Editing text. Press Esc to finish.');
  },
  down(e, p) {
    e.preventDefault();
    const hit = pick(e.clientX, e.clientY, { deep: true });
    if (this.e && hit === this.e) { const i = this.indexAt(p); this.anchor = i; $('typing').setSelectionRange(i, i); $('typing').focus({ preventScroll: true }); draw(); return; }
    if (hit?.localName === 'text') { this.edit(hit, e); this.anchor = $('typing').selectionStart; return; }
    this.finish();
    if (!canDraw()) return;
    const q = snap(p), fill = ed.style.fill === 'none' ? '#000000' : ed.style.fill;
    this.e = create('text', { 'xml:space': 'preserve', x: G.num(q.x), y: G.num(q.y) }, { 'font-size': G.num(font.px / ed.doc.scale) + 'px', 'font-family': font.family, 'font-weight': font.weight === 'normal' ? '' : font.weight, 'font-style': font.style === 'normal' ? '' : font.style, 'line-height': '1.25', fill, 'fill-opacity': ed.style['fill-opacity'], stroke: 'none' });
    setLines(this.e, ['']); this.isNew = true; this.before = '';
    select([this.e]); const t = $('typing'); t.value = ''; t.focus({ preventScroll: true }); draw();
  },
  move(e, p) { if (this.e && this.anchor !== undefined) { const i = this.indexAt(p); $('typing').setSelectionRange(Math.min(i, this.anchor), Math.max(i, this.anchor)); draw(); } },
  up() { this.anchor = undefined; if (this.e) $('typing').focus({ preventScroll: true }); },
  input() { if (this.e) { setLines(this.e, $('typing').value.split('\n')); draw(); } },
  finish() {
    const e = this.e;
    if (!e) return;
    this.e = null; $('typing').blur();
    if (!e.isConnected) return;
    if (!$('typing').value.trim()) { e.remove(); select([]); if (!this.isNew) commit('Delete empty text'); }
    else if (this.isNew || $('typing').value !== this.before) { commit(this.isNew ? 'Create text' : 'Edit text'); emit('selection'); }
    draw();
  },
  cancel() { this.finish(); }, beforeCommand(id) { if (!/^(zoom|grid|snap|fillStroke|textDlg)/.test(id)) this.finish(); },
  key(e) { if (e.key === 'Escape') { this.e ? this.finish() : select([]); return true; } return false; },
  // ----- caret geometry. Character numbers in the SVG do not count line breaks. -----
  spans() { return holder(this.e) ? [holder(this.e)] : [...this.e.children].filter(c => c.localName === 'tspan'); },
  locate(i) { const v = $('typing').value.slice(0, i), row = v.split('\n').length - 1; return { row, col: i - (v.lastIndexOf('\n') + 1), n: i - row }; },
  caret(i) {
    const { row, col, n } = this.locate(i), rows = $('typing').value.split('\n'), sp = this.spans()[row];
    try { if (col) return this.e.getEndPositionOfChar(n - 1); if (rows[row].length) return this.e.getStartPositionOfChar(n); } catch { /* off the end of a path */ }
    return G.pt(parseFloat(sp?.getAttribute('x')) || 0, parseFloat(sp?.getAttribute('y')) || 0);
  },
  indexAt(p) {
    const q = G.apply(G.inv(S.toRoot(this.e, ed.root)), p), v = $('typing').value, size = parseFloat(getComputedStyle(this.e).fontSize);
    let best = v.length, bd = Infinity;
    for (let i = 0; i <= v.length; i++) { const c = this.caret(i), d = Math.hypot(c.x - q.x, (c.y - size * .35 - q.y) * 4); if (d < bd) { bd = d; best = i; } }
    return best;
  },
  draw() {
    const out = ed.sel.map(e => S.bbox(e, ed.root)).filter(Boolean).map(b => O('rect', screenBox(b), 'selbox'));
    if (!this.e?.isConnected) return out;
    const M = S.toRoot(this.e, ed.root), size = parseFloat(getComputedStyle(this.e).fontSize), t = $('typing'), at = (x, y) => toScreen(G.apply(M, G.pt(x, y)));
    if (t.selectionStart !== t.selectionEnd) for (let i = t.selectionStart; i < t.selectionEnd; i++) {
      if (t.value[i] === '\n') continue;
      try { const r = this.e.getExtentOfChar(this.locate(i).n); out.push(O('polygon', { points: G.corners({ x: r.x, y: r.y, w: r.width, h: r.height }).map(c => at(c.x, c.y)).map(c => `${c.x},${c.y}`).join(' ') }, 'textsel')); } catch { /* not rendered */ }
    }
    const c = this.caret(t.selectionDirection === 'backward' ? t.selectionStart : t.selectionEnd), a = at(c.x, c.y - size * .85), b = at(c.x, c.y + size * .2);
    out.push(O('line', { x1: a.x, y1: a.y, x2: b.x, y2: b.y }, 'caret'));
    return out;
  },
};

export const gradientOpts = { type: 'linear', prop: 'fill' };
export const gradientTool = {
  cursor: 'crosshair', hint: 'Drag across a selected object to give it a gradient. Drag the handles to adjust; double-click the line to add a stop.',
  list() { return P.targets().flatMap(e => ['fill', 'stroke'].map(prop => ({ e, prop, s: P.gradientShape(e, prop), M: S.toRoot(e, ed.root) }))).filter(g => g.s).slice(0, 50); },
  axis: g => g.s.type === 'linear' ? [g.s.a, g.s.b] : [g.s.c, g.s.u],
  down(e, p) {
    const h = e.target.h;
    snapStart();
    this.a = { e, p };
    if (h?.kind === 'grad') { this.a.h = h; if (h.stop !== undefined) { P.active.stop = h.stop; gradientOpts.prop = h.g.prop; emit('selection'); } return; }
    const hit = pick(e.clientX, e.clientY, { deep: e.ctrlKey });
    this.a.hit = hit;
  },
  move(e, p) {
    const a = this.a;
    if (!a || (!a.moved && Math.hypot(e.clientX - a.e.clientX, e.clientY - a.e.clientY) < 4)) return;
    a.moved = true;
    let q = snap(p);
    if (a.h) {
      const { g, id, stop } = a.h, L = G.apply(G.inv(g.M), q), s = structuredClone(g.s), [A, B] = this.axis(g);
      if (id === 'mid') { const dx = B.x - A.x, dy = B.y - A.y; P.setStop(g.prop, stop, { t: ((L.x - A.x) * dx + (L.y - A.y) * dy) / (dx * dx + dy * dy || 1) }, true); }
      else if (s.type === 'linear') s[id] = e.ctrlKey ? G.snapAngle(id === 'a' ? s.b : s.a, L) : L;
      else if (id === 'c') { const dx = L.x - s.c.x, dy = L.y - s.c.y; for (const w of ['c', 'u', 'v']) s[w] = G.pt(s[w].x + dx, s[w].y + dy); }
      else { // turn both axes together, keep them perpendicular
        const o = id === 'u' ? 'v' : 'u', len = G.dist(s.c, L) || 1e-6, ol = e.ctrlKey ? len : G.dist(s.c, s[o]), sg = id === 'u' ? 1 : -1, ux = (L.x - s.c.x) / len, uy = (L.y - s.c.y) / len;
        s[id] = L; s[o] = G.pt(s.c.x - uy * ol * sg, s.c.y + ux * ol * sg);
      }
      if (id !== 'mid') P.setGradientShape(g.e, g.prop, s);
    } else {
      if (!P.targets().length || (a.hit && !ed.sel.includes(a.hit) && !a.made)) { if (!a.hit) return; select([a.hit]); }
      if (e.ctrlKey) q = G.snapAngle(a.p, q);
      for (const t of P.targets()) {
        const m = G.inv(S.toRoot(t, ed.root)), A = G.apply(m, a.p), B = G.apply(m, q), type = gradientOpts.type, shape = type === 'linear' ? { type, a: A, b: B } : { type, c: A, u: B, v: G.pt(A.x - (B.y - A.y), A.y + B.x - A.x) };
        if (a.made) P.setGradientShape(t, gradientOpts.prop, shape); else P.makeGradient(t, gradientOpts.prop, type, shape);
      }
      a.made = true;
    }
    draw(); emit('live');
  },
  up(e) {
    const a = this.a; this.a = null; snapEnd();
    if (!a) return;
    if (a.moved && (a.h || a.made)) { P.active.stop = a.made ? 0 : P.active.stop; S.vacuum(ed.root); commit(a.made ? 'Create gradient' : 'Edit gradient'); emit('selection'); }
    else if (!a.h) select(a.hit ? e.shiftKey ? [...ed.sel, a.hit] : [a.hit] : []);
  },
  dbl(e, p) {
    for (const g of this.list()) {
      const [A, B] = this.axis(g).map(q => G.apply(g.M, q)), r = G.nearestC([A, G.lerp(A, B, 1 / 3), G.lerp(A, B, 2 / 3), B], p);
      if (r.d * k() < 8 && r.t > .02 && r.t < .98) { gradientOpts.prop = g.prop; P.addStop(g.prop, r.t); emit('selection'); return; }
    }
  },
  deleteSelected() { const g = this.list().find(q => q.prop === gradientOpts.prop); if (!g || P.stopsOf(P.getPaint(g.e, g.prop).grad).length < 3) return false; P.removeStop(g.prop, P.active.stop); return true; },
  key(e) { if (e.key === 'Escape') { select([]); return true; } return false; },
  cancel() { if (this.a?.moved) emit('revert'); this.a = null; snapEnd(); draw(); },
  draw() {
    const out = ed.sel.map(e => S.bbox(e, ed.root)).filter(Boolean).map(b => O('rect', screenBox(b), 'selbox'));
    for (const g of this.list()) {
      const at = q => toScreen(G.apply(g.M, q)), arms = g.s.type === 'linear' ? [[g.s.a, g.s.b]] : [[g.s.c, g.s.u], [g.s.c, g.s.v]], st = P.stopsOf(P.getPaint(g.e, g.prop).grad).map(P.stopData);
      for (const [p, q] of arms) { const a = at(p), b = at(q); out.push(O('line', { x1: a.x, y1: a.y, x2: b.x, y2: b.y }, 'gradline ' + g.prop)); }
      const [A, B] = this.axis(g), on = i => g.prop === gradientOpts.prop && P.active.stop === i ? ' on' : '';
      const put = (p, id, stop, shape) => { const s = at(p), n = shape(s, stop); n.h = { kind: 'grad', g, id, stop }; if (stop !== undefined) n.style.fill = st[stop]?.color; out.push(n); };
      const L = st.length - 1, sq = (s, i) => O('rect', { x: s.x - 5, y: s.y - 5, width: 10, height: 10 }, 'gradknob' + on(i)), ci = (s, i) => O('circle', { cx: s.x, cy: s.y, r: 5.5 }, 'gradknob' + on(i));
      st.forEach((s, i) => { if (i && i < L) put(G.lerp(A, B, s.t), 'mid', i, (c, j) => O('path', { d: `M${c.x} ${c.y - 7}l7 7-7 7-7-7z` }, 'gradknob' + on(j))); });
      put(A, g.s.type === 'linear' ? 'a' : 'c', 0, sq); put(B, g.s.type === 'linear' ? 'b' : 'u', L, ci);
      if (g.s.type === 'radial') put(g.s.v, 'v', undefined, ci);
    }
    return out;
  },
};
