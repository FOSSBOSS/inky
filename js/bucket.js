// Paint bucket: draws the visible picture into pixels, floods from the click and traces the result back into a path.
import * as G from './geom.js';
import * as S from './svg.js';
import * as P from './paint.js';
import * as C from './commands.js';
import { flood, outlines, changedOnly } from './trace.js';
import { ed, say, warn, hideToast, emit, commit, select, k, toUser, viewport, drawingBox, create, canDraw, usable } from './editor.js';

/** Sizes are in screen pixels, so zooming in makes them finer. `tolerance` is a percentage, `gap` half the width of the widest gap to close. */
export const bucketOpts = { tolerance: 10, gap: 0, grow: .5 };
const DEFAULT = '#3771c8';
const VIEW_PIXELS = 4e6, ALL_PIXELS = 6e6, SIDE = 8000;

/** The area around user point p, looking at `box` drawn with `scale` pixels per user unit. */
async function look(box, scale, p) {
  const w = Math.max(1, Math.round(box.w * scale)), h = Math.max(1, Math.round(box.h * scale)), x = Math.floor((p.x - box.x) * scale), y = Math.floor((p.y - box.y) * scale), f = scale / k();
  if (x < 0 || y < 0 || x >= w || y >= h) return { open: true };
  const part = { x: box.x, y: box.y, w: w / scale, h: h / scale }, background = ed.doc.view(false)?.getAttribute('pagecolor') || '#ffffff';
  const picture = async change => (await C.render(part, w, h, { background, change })).getContext('2d').getImageData(0, 0, w, h).data;
  const px = await picture(), found = flood(px, w, h, x, y, { tolerance: bucketOpts.tolerance * 2.55, gap: bucketOpts.gap * f });
  const toDoc = { a: 1 / scale, b: 0, c: 0, d: 1 / scale, e: box.x, f: box.y };
  return {
    open: found.open, seed: found.seed, part,
    /** Well inside the area, so the soft edge of a neighbouring line does not count. */
    inside(q) {
      const i = Math.floor((q.x - box.x) * scale), j = Math.floor((q.y - box.y) * scale);
      return i > 1 && j > 1 && i < w - 2 && j < h - 2 && [0, -2, 2, -2 * w, 2 * w].every(d => found.mask[j * w + i + d] === 1);
    },
    /** Outline in document units. `covers(point)` says where growing would hide something that has to stay visible. */
    path(covers = () => false) {
      const g = bucketOpts.grow * f, off = .3 * f;
      const grow = q => {
        const step = Math.max(1, q.length >> 5); let n = 0, hit = 0;
        for (let i = Math.min(2, q.length >> 1); i < q.length; i += step) {
          const a = q[Math.max(0, i - 2)], b = q[Math.min(q.length - 1, i + 2)], l = Math.hypot(b.x - a.x, b.y - a.y) || 1;
          n++; if (covers(G.apply(toDoc, G.pt(q[i].x + (b.y - a.y) / l * off, q[i].y - (b.x - a.x) / l * off)))) hit++;
        }
        return hit > n * .15 ? Math.min(g, 0) : g;
      };
      return G.mapPath(outlines(found, px, w, h, { grow: g > 0 ? grow : g }), toDoc);
    },
    /** Would giving this shape another fill change this area and nothing else? Tried out on a copy, in a strongly different colour. */
    async isFillOf(e) {
      const b = S.visualBox(e, ed.root);
      if (!b || b.x < part.x || b.y < part.y || b.x + b.w > part.x + part.w || b.y + b.h > part.y + part.h) return false;
      e.id ||= S.uid(ed.root, e.localName);
      const id = e.id, test = P.hex({ r: found.seed[0] < 128 ? 255 : 0, g: found.seed[1] < 128 ? 255 : 0, b: found.seed[2] < 128 ? 255 : 0 });
      return changedOnly(found, px, await picture(root => { const c = S.byId(root, id); if (c) { S.setCSS(c, 'fill', test); S.setCSS(c, 'fill-opacity', '1'); } }), w, h);
    },
  };
}
/** First what is on screen, in fine detail. If the area runs off the screen, the whole drawing. */
async function findArea(p) {
  const v = viewport(), a = toUser(G.pt(0, 0)), b = toUser(G.pt(v.width, v.height)), view = G.boxOf([a, b]);
  const fine = k() * Math.min(Math.max(2, devicePixelRatio || 1), Math.sqrt(VIEW_PIXELS / (v.width * v.height)), SIDE / v.width, SIDE / v.height);
  const near = await look(view, fine, p);
  const all = drawingBox();
  if (!near.open || !all) return near;
  const pad = 8 / k(), box = { x: all.x - pad, y: all.y - pad, w: all.w + 2 * pad, h: all.h + 2 * pad };
  return look(box, Math.min(fine, Math.sqrt(ALL_PIXELS / (box.w * box.h)), SIDE / box.w, SIDE / box.h), p);
}

/** Some privacy settings make browsers hand out false pixels. */
function canRead() {
  const x = Object.assign(document.createElement('canvas'), { width: 8, height: 8 }).getContext('2d'); x.fillStyle = '#c04080'; x.fillRect(0, 0, 8, 8);
  return x.getImageData(0, 0, 8, 8).data.every((v, i) => Math.abs(v - [192, 64, 128, 255][i % 4]) < 9);
}
const shown = e => { for (let n = e; n && n !== ed.root; n = n.parentElement) if (S.hidden(n)) return false; return true; };
/** Does this object paint any part of the area? */
function paintsIn(e, area, box) {
  const b = shown(e) && S.visualBox(e, ed.root); if (!b) return false;
  const x = Math.max(b.x, box.x), y = Math.max(b.y, box.y), w = Math.min(b.x + b.w, box.x + box.w) - x, h = Math.min(b.y + b.h, box.y + box.h) - y, N = 14;
  if (w <= 0 || h <= 0) return false;
  const cs = getComputedStyle(e), shape = S.isShape(e), m = shape && G.inv(S.toRoot(e, ed.root));
  for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
    const q = G.pt(x + w * (i + .5) / N, y + h * (j + .5) / N);
    if (!area.inside(q)) continue;
    if (!shape) return true;
    const l = G.apply(m, q);
    if ((cs.fill !== 'none' && e.isPointInFill(l)) || (cs.stroke !== 'none' && e.isPointInStroke(l))) return true;
  }
  return false;
}
async function fill(p) {
  if (!canDraw()) return;
  if (!canRead()) { warn('This browser does not let Inky read the picture, which the paint bucket needs. Allow canvas access for this site, or turn off fingerprinting protection for it.'); return; }
  const unset = ed.style.fill === 'none' || !+ed.style['fill-opacity'], paint = unset ? { fill: DEFAULT, 'fill-opacity': '1', stroke: 'none' } : { fill: ed.style.fill, 'fill-opacity': ed.style['fill-opacity'], stroke: 'none' };
  const doc = ed.doc, step = doc.index, stale = () => ed.doc !== doc || doc.index !== step; // the drawing changed while it was being read
  const area = await findArea(p);
  if (stale()) return;
  if (area.open) { warn(`This area is not enclosed. Close the outline, zoom out, or ${bucketOpts.gap ? 'choose a larger' : 'set'} “Close gaps” in the bar above.`); return; }
  const box = G.pathBox(area.path());
  if (!box) { warn('There is no room to fill here. Click inside an area, not on a line, or zoom in.'); return; }

  // The topmost thing painted in the area. The fill goes above it, but stays below the lines around it, so no gap shows.
  const into = doc.container, list = S.kids(into), paints = e => paintsIn(e, area, box);
  let i = list.length - 1, top = null;
  for (; i >= 0; i--) if ((top = S.leaves(list[i]).reverse().find(paints))) break;
  const c = P.parseColor(paint.fill);
  if (top && c && +paint['fill-opacity'] === 1 && [c.r, c.g, c.b].every((v, j) => Math.abs(v - area.seed[j]) < 4)) { warn('This area already has this colour. Click another colour in the strip at the bottom, then click the area again.'); return; }
  const own = !!top && S.isShape(top) && usable(top) && await area.isFillOf(top);
  if (stale()) return;
  const all = S.kids(ed.root).flatMap(S.leaves), covered = all.some(e => !into.contains(e) && into.compareDocumentPosition(e) & 4 && paints(e));
  if (own) { S.setCSS(top, 'fill', paint.fill); S.setCSS(top, 'fill-opacity', paint['fill-opacity']); S.vacuum(ed.root); } // the shape's own colour: its outline stays as it is
  else {
    // Outlines of objects that end up below the fill must not be covered.
    const under = list[i], first = list[0], isBelow = e => into.contains(e) ? !!under && (under.contains(e) || !!(under.compareDocumentPosition(e) & 2)) : !!(into.compareDocumentPosition(e) & 2);
    const lines = all.filter(e => S.isShape(e) && isBelow(e) && shown(e) && getComputedStyle(e).stroke !== 'none').map(e => [e, G.inv(S.toRoot(e, ed.root))]);
    const subs = area.path(q => lines.some(([e, m]) => e.isPointInStroke(G.apply(m, q))));
    let e = create('path', {}, paint);
    S.setPath(e, subs); e = S.settle(e, G.I);
    if (under) under.after(e); else if (first) first.before(e);
  }
  if (unset) { ed.style.fill = paint.fill; ed.style['fill-opacity'] = '1'; } // so the indicators show what is being used
  select([]); commit('Fill area'); emit('selection'); hideToast();
  (covered ? warn : say)(covered ? 'Filled, but objects on a higher layer cover it. Choose that layer first to fill above them.' : 'Area filled. Pick another colour and click again to change it.');
}

let queue = Promise.resolve();
export const bucketTool = {
  cursor: 'crosshair', hint: 'Pick a colour in the strip below, then click inside an enclosed area to fill it. Zoom in first for a more exact edge.',
  activate() { if (ed.sel.length) select([]); }, // otherwise picking a colour would repaint the last shape
  down(e, p) { this.p = p; },
  up() { const p = this.p; this.p = null; if (p) queue = queue.then(() => fill(p)).catch(err => { console.error(err); warn('This area could not be filled.'); }); return queue; },
  cancel() { this.p = null; },
};
