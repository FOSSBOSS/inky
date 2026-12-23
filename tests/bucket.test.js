import assert from 'node:assert/strict';
import { p, T, near, blank, at, drag, click, run, count } from './helpers.js';

const LINE = 'fill:none;stroke:#000000;stroke-width:2';
const boxes = `<rect id="a" x="50" y="50" width="100" height="100" style="${LINE}"/><rect id="b" x="100" y="100" width="100" height="100" style="${LINE}"/>`;
const bucket = async (color = '#ff0000') => { await p.key('Escape'); await p.key('u'); await p.eval(c => { inky.ed.style.fill = c; }, color); };
/** Click in the area and wait for the answer in the status bar. */
async function pour(x, y) {
  await p.wait(60); await p.eval(() => { document.getElementById('status').textContent = ''; }); await click(x, y);
  for (let i = 0; i < 200; i++) { const s = await p.eval(() => document.getElementById('status').textContent); if (s) return s; await p.wait(25); }
  throw Error('The bucket did not answer');
}
/** Every object in the layer, bottom to top. */
const list = () => p.eval(() => inky.S.kids(inky.ed.doc.layer).map(e => { const { S, G, ed } = inky, b = S.bbox(e, ed.root), subs = e.localName === 'path' ? G.mapPath(S.getPath(e), S.toRoot(e, ed.root)) : []; return { id: e.id, tag: e.localName, fill: getComputedStyle(e).fill, stroke: getComputedStyle(e).stroke, ...b, nodes: subs.map(s => s.nodes.length), area: Math.abs(G.signedArea(subs)) }; }));
const color = (x, y) => p.eval(async q => { const c = await inky.C.render({ x: q[0] - .5, y: q[1] - .5, w: 1, h: 1 }, 1, 1, { background: '#ffffff' }); return [...c.getContext('2d').getImageData(0, 0, 1, 1).data].slice(0, 3).join(); }, [x, y]);
const RED = 'rgb(255, 0, 0)', BLUE = 'rgb(0, 0, 255)';
const rectish = (o, x, y, w, h, t = .7) => { near(o.x, x, t); near(o.y, y, t); near(o.w, w, t); near(o.h, h, t); };

T('bucket fills only the overlap, square, and under the lines', async () => {
  await blank(boxes); await bucket(); assert.match(await pour(125, 125), /filled/i);
  const l = await list(); assert.deepEqual(l.map(o => o.id).slice(1), ['a', 'b']); // below both outlines
  assert.equal(l[0].fill, RED); assert.equal(l[0].stroke, 'none'); assert.deepEqual(l[0].nodes, [4]); rectish(l[0], 100.5, 100.5, 49, 49);
  assert.equal(await color(125, 125), '255,0,0'); assert.equal(await color(75, 75), '255,255,255'); assert.equal(await color(100, 125), '0,0,0');
  await p.eval(() => { inky.ed.style.fill = '#0000ff'; }); await pour(75, 75); assert.equal(await count(), 4); assert.equal(await color(75, 75), '0,0,255'); assert.equal(await color(125, 125), '255,0,0');
  await run('undo'); assert.equal(await count(), 3); await run('undo'); assert.equal(await count(), 2);
});
T('bucket: clicking an area again changes its colour', async () => {
  await blank(boxes); await bucket(); await pour(125, 125); await p.eval(() => { inky.ed.style.fill = '#0000ff'; }); await pour(125, 125);
  const l = await list(); assert.equal(l.length, 3); assert.equal(l[0].fill, BLUE);
});
T('bucket goes above what is painted in the area and below the lines on it', async () => {
  await blank(`<rect id="sky" x="40" y="40" width="200" height="200" style="fill:#0000ff"/><circle id="ring" cx="140" cy="140" r="50" style="${LINE}"/>`);
  await bucket(); await pour(140, 140); const l = await list(); assert.deepEqual([l[0].id, l[2].id], ['sky', 'ring']); rectish(l[1], 90.5, 90.5, 99, 99);
  near(l[1].area, Math.PI * 49.5 ** 2, 60); assert.ok(l[1].nodes[0] <= 12); assert.equal(await color(140, 140), '255,0,0'); assert.equal(await color(60, 60), '0,0,255');
  await p.eval(() => { inky.ed.style.fill = '#ffff00'; }); await pour(60, 60); assert.equal(await color(60, 60), '255,255,0'); assert.equal(await color(140, 140), '255,0,0'); // the rest is the square's own colour
  assert.deepEqual((await list()).map(o => o.fill), ['rgb(255, 255, 0)', RED, 'none']);
  await blank(`<rect x="40" y="40" width="200" height="200" style="${LINE}"/><circle cx="140" cy="140" r="50" style="${LINE}"/>`); await bucket(); await pour(60, 60); assert.equal((await list())[0].nodes.length, 2); assert.equal(await color(140, 140), '255,255,255'); // round hole
});
T('bucket: open outlines, gaps, empty pages and a missing colour', async () => {
  const gap = `<path id="g" d="M100 97V50H200V150H100V103" style="${LINE}"/>`;
  await blank(gap); await bucket(); assert.match(await pour(150, 100), /not enclosed/); assert.equal(await count(), 1);
  await p.eval(() => { const s = document.querySelector('#controls select'); s.value = '6'; s.dispatchEvent(new Event('change')); }); await pour(150, 100);
  const l = await list(); assert.equal(l.length, 2); near(l[0].x + l[0].w, 199.5, .7); near(l[0].y, 50.5, .7); near(l[0].h, 99, .7); assert.ok(l[0].x > 97.5, `${l[0].x}`); // at most a small bump into the gap
  await p.eval(() => { const s = document.querySelector('#controls select'); s.value = '0'; s.dispatchEvent(new Event('change')); });
  await blank(); await bucket(); assert.match(await pour(150, 100), /not enclosed/); assert.equal(await count(), 0);
  await blank(boxes); await bucket('none'); await pour(125, 125); assert.equal((await list())[0].fill, 'rgb(55, 113, 200)'); assert.equal(await p.eval(() => inky.ed.style.fill), '#3771c8'); // still fills, in a visible colour
});
T('bucket: areas larger than the screen, and moved layers', async () => {
  await blank(boxes); await p.eval(() => { const { ed } = inky, c = ed.doc.cam; c.x -= 125 * 11; c.y -= 125 * 11; c.z = 12; inky.view(); }); await bucket();
  const at2 = await p.eval(() => { const r = document.getElementById('viewport').getBoundingClientRect(), c = inky.ed.doc.cam; return [r.left + c.x + 125 * c.z, r.top + c.y + 125 * c.z]; });
  await p.click(...at2); for (let i = 0; i < 200 && await count() < 3; i++) await p.wait(25);
  const l = await list(); assert.equal(l.length, 3); rectish(l[0], 101, 101, 48, 48, .5);
  await blank(boxes); await p.eval(() => { inky.ed.doc.layer.setAttribute('transform', 'translate(60 20) scale(.5)'); inky.ed.doc.push('x'); }); await bucket(); await pour(122.5, 82.5);
  const m = await list(); assert.equal(m.length, 3); rectish(m[0], 110.3, 70.3, 24.5, 24.5);
});
T('bucket: sketch of separate strokes with a real mouse', async () => {
  await blank(); await p.key('b'); for (const q of [[60, 60], [260, 60]]) await click(...q); await p.key('Enter'); for (const q of [[80, 40], [80, 220]]) await click(...q); await p.key('Enter'); for (const q of [[50, 200], [270, 50]]) await click(...q); await p.key('Enter');
  assert.equal(await count(), 3); await bucket('#00aa00'); await pour(110, 90); const l = await list(); assert.equal(l.length, 4); assert.deepEqual(l[0].nodes, [3]); assert.equal(await color(110, 90), '0,170,0');
});
/** Click a colour in the strip at the bottom, as a person would. */
async function swatch(rgb) {
  const q = await p.eval(c => { const b = [...document.querySelectorAll('#palette button')].find(b => getComputedStyle(b).backgroundColor === c); if (!b) return null; const r = b.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; }, rgb);
  assert.ok(q, `no swatch ${rgb}`); await p.click(...q);
}
const toast = () => p.eval(() => { const t = document.getElementById('toast'); return t && !t.hidden ? t.textContent : ''; });
T('bucket on a first try: draw two shapes, pick a colour, click', async () => {
  const DEF = 'rgb(55, 113, 200)', YELLOW = 'rgb(255, 255, 0)';
  await blank(); await p.key('r'); await drag([50, 50], [150, 150]); await drag([100, 100], [200, 200]); await p.key('u');
  await pour(125, 125); assert.match(await toast(), /already has this colour/); assert.equal(await count(), 2); // same blue: says so instead of claiming success
  await swatch(YELLOW); assert.deepEqual((await list()).map(o => o.fill), [DEF, DEF]); // the shapes keep their colour
  await pour(70, 70); assert.equal(await color(70, 70), '255,255,0'); assert.equal(await toast(), '');
  await pour(350, 350); assert.match(await toast(), /not enclosed/);
});
T('bucket on a first try: hollow boxes made with No paint', async () => {
  await blank(); await p.key('r'); await p.eval(() => document.querySelector('#palette .nopaint').click()); await drag([50, 50], [150, 150]); await drag([100, 100], [200, 200]); await p.key('u');
  await pour(125, 125); assert.equal(await count(), 3); assert.equal(await color(125, 125), '55,113,200'); assert.equal(await color(75, 75), '255,255,255');
  await swatch(RED); await pour(75, 75); assert.equal(await color(75, 75), '255,0,0'); assert.equal(await color(125, 125), '55,113,200');
});
T('bucket never covers the outline of a filled shape', async () => {
  const STYLE = 'fill:#3771c8;stroke:#000000;stroke-width:2', small = () => p.eval(() => { const { ed } = inky, c = ed.doc.cam; c.x += 200; c.y += 100; c.z = .5; inky.view(); }); // outlines are one pixel wide on screen
  const at2 = (x, y) => p.eval(q => { const r = document.getElementById('viewport').getBoundingClientRect(), c = inky.ed.doc.cam; return [r.left + c.x + q[0] * c.z, r.top + c.y + q[1] * c.z]; }, [x, y]);
  const pour2 = async (x, y) => { await p.wait(450); await p.eval(() => { document.getElementById('status').textContent = ''; }); await p.click(...await at2(x, y)); for (let i = 0; i < 200 && !await p.eval(() => document.getElementById('status').textContent); i++) await p.wait(25); };
  /** Width of the black line met when walking from (x, y) in direction (dx, dy). */
  const lineWidth = (x, y, dx, dy) => p.eval(async q => { const c = await inky.C.render({ x: 0, y: 0, w: 400, h: 400 }, 4000, 4000, { background: '#ffffff' }), d = c.getContext('2d'); let n = 0; for (let i = 0; i < 80; i++) { const v = d.getImageData(Math.round((q[0] + q[2] * i / 10) * 10), Math.round((q[1] + q[3] * i / 10) * 10), 1, 1).data; if (Math.max(v[0], v[1], v[2]) < 70) n++; } return n / 10; }, [x, y, dx, dy]);

  await blank(`<rect id="a" x="50" y="50" width="200" height="120" style="${STYLE}"/><rect id="b" x="150" y="100" width="200" height="150" style="${STYLE}"/>`); await small(); await bucket('#ffcc00');
  await pour2(80, 80); await pour2(300, 200); assert.deepEqual((await list()).map(o => [o.id, o.fill, o.stroke]), [['a', 'rgb(255, 204, 0)', 'rgb(0, 0, 0)'], ['b', 'rgb(255, 204, 0)', 'rgb(0, 0, 0)']]); // the shapes themselves, nothing on top
  near(await lineWidth(46, 100, 1, 0), 2, .11); await run('undo'); await run('undo'); assert.deepEqual((await list()).map(o => o.fill), ['rgb(55, 113, 200)', 'rgb(55, 113, 200)']);

  for (const shape of ['<rect id="a" x="50" y="50" width="200" height="200" style="S"/>', '<circle id="a" cx="150" cy="150" r="100" style="S"/>']) { // split by a line: only the left half changes
    await blank(shape.replace('S', STYLE) + '<path id="cut" d="M150 20V280" style="fill:none;stroke:#000000;stroke-width:2"/>'); await small(); await bucket('#ffcc00'); await pour2(100, 150);
    const l = await list(); assert.deepEqual([l[0].id, l[1].tag, l[2].id], ['a', 'path', 'cut']); assert.equal(await color(100, 150), '255,204,0'); assert.equal(await color(200, 150), '55,113,200');
    const w = await lineWidth(46, 150, 1, 0); assert.ok(w > 1.6, `outline ${w} wide instead of 2`); near(await lineWidth(146, 150, 1, 0), 2, .11);
  }
});
