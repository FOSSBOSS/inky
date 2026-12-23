import assert from 'node:assert/strict';
import { p, T, near, blank, at, drag, click, run, sel, count, box, area, R1, R2 } from './helpers.js';

T('pencil, calligraphy and eraser', async () => {
  await blank(); await p.key('p'); await p.drag([at(50, 50), at(90, 90), at(130, 50), at(170, 90)]); assert.ok((await sel())[0].nodes[0] < 14);
  await p.key('c'); await p.drag([at(50, 200), at(120, 260), at(220, 200)]); assert.equal((await sel())[0].closed[0], true); assert.ok(await area() > 300);
  await p.key('e', ['shift']); await p.drag([at(20, 70), at(200, 70)]); assert.equal(await count(), 1);
  await blank(R1); await p.eval(() => { document.querySelector('[data-tool=eraser]').click(); const s = document.querySelector('#controls select'); s.value = 'cut'; s.dispatchEvent(new Event('change')); });
  await p.drag([at(20, 100), at(180, 100)]); await run('selectAll'); near(await area(), 9000, 30); assert.equal((await sel())[0].nodes.length, 2);
});
T('text: type, edit in place, new line, selection', async () => {
  await blank(); await p.key('t'); await click(50, 100); await p.type('Hello\nworld'); await p.key('Escape');
  const text = () => p.eval(() => [...inky.ed.sel[0].children].map(c => c.textContent)); assert.deepEqual(await text(), ['Hello', 'world']); assert.equal(await count(), 1);
  await click(52, 95); await p.key('x'); await p.key('Escape'); assert.match((await text()).join('|'), /x/); await p.key('z', ['ctrl']); assert.deepEqual(await text(), ['Hello', 'world']);
  await p.key('Escape'); await p.key('t'); await click(200, 200); await p.key('Escape'); assert.equal(await count(), 1); // empty text leaves nothing behind
});
T('gradient tool and stops', async () => {
  await blank(R1); await click(100, 100); await p.key('g'); await drag([60, 100], [140, 100]);
  const g = () => p.eval(() => { const l = inky.ed.root.querySelector('defs linearGradient'); return l && { x1: +l.getAttribute('x1'), x2: +l.getAttribute('x2'), n: l.children.length }; });
  let v = await g(); near(v.x1, 60, .5); near(v.x2, 140, .5); assert.equal(v.n, 2);
  await p.dbl(...at(100, 100)); assert.equal((await g()).n, 3); await drag([140, 100], [140, 140]); assert.equal(await p.eval(() => inky.ed.sel.length), 1);
  await p.key('s'); await drag([100, 70], [120, 70]); assert.match((await sel())[0].tf, /translate/); // the gradient travels with the object
});
T('palette, clipboard, duplicate, clone, align', async () => {
  await blank(R1 + R2); await click(60, 60); await p.eval(() => document.querySelector('#palette button[title^="#00ff00"]').click()); assert.match((await sel())[0].style, /0, 255, 0|00ff00/);
  await run('copy'); await run('pasteInPlace'); assert.equal(await count(), 3); box((await sel())[0], 50, 50, 100, 100); await p.key('d', ['ctrl']); await p.key('d', ['alt']); assert.equal((await sel())[0].tag, 'use'); await run('unlink'); assert.equal((await sel())[0].tag, 'rect');
  await blank(R1 + R2); await run('selectAll'); await p.eval(() => inky.C.align('left', 'page')); assert.ok((await sel()).every(s => Math.abs(s.x) < .01));
  assert.equal(new Set(await p.eval(() => [...inky.ed.root.querySelectorAll('[id]')].map(e => e.id))).size, await p.eval(() => inky.ed.root.querySelectorAll('[id]').length));
});
T('new radial gradients reach the edge of the object', async () => {
  await blank(R1); await click(100, 100); await p.eval(() => document.querySelectorAll('.paints button')[3].click());
  assert.equal(await p.eval(() => inky.ed.root.querySelector('radialGradient').getAttribute('gradientTransform')), 'matrix(50,0,0,50,100,100)');
});
T('snapping to objects, and guides dragged from the ruler', async () => {
  await blank(R1 + '<rect id="c" x="250" y="260" width="50" height="50"/>'); await p.eval(() => { inky.ed.prefs.snap = true; });
  await drag([275, 285], [180, 200]); box((await sel())[0], 155, 175, 50, 50, 25); const free = (await sel())[0];
  await drag([free.x + 25, free.y + 25], [free.x + 25 + (150 - free.x) + 4, free.y + 25]); near((await sel())[0].x, 150, .01);
  const r = await p.eval(() => { const b = document.getElementById('rulerY').getBoundingClientRect(); return [b.left + 9, b.top + 200]; });
  await p.drag([r, at(222, 100)]); const g = () => p.eval(() => [...inky.ed.root.querySelectorAll('*')].filter(e => e.localName === 'guide').map(e => e.getAttribute('position')));
  assert.equal((await g()).length, 1); near(parseFloat((await g())[0]), 222, 1); await p.key('z', ['ctrl']); assert.equal((await g()).length, 0);
});
T('shapes never vanish by accident when the fill is removed', async () => {
  const paint = () => p.eval(() => inky.S.kids(inky.ed.doc.layer).map(e => { const c = getComputedStyle(e); return [c.fill, c.stroke].join('/'); })), none = shift => p.eval(s => document.querySelector('#palette .nopaint').dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: s })), shift);
  const line = 'none/rgb(0, 0, 0)';
  await blank(); await p.key('r'); await drag([50, 50], [150, 110]); await none(false); // on the selected shape
  await drag([200, 50], [300, 110]); await p.key('e'); await drag([50, 200], [150, 260]); assert.deepEqual(await paint(), [line, line, line]);
  await run('undo'); await run('undo'); await run('undo'); assert.deepEqual(await paint(), ['rgb(55, 113, 200)/none']); // one undo step brings the fill back
  await blank(); await p.eval(() => document.querySelector('.paints button').click()); await p.key('r'); await drag([50, 50], [150, 110]); assert.deepEqual(await paint(), [line]); // from the panel, before drawing
  await none(true); assert.deepEqual(await paint(), ['none/none']); assert.match(await p.eval(() => document.getElementById('status').textContent), /invisible/); // asked for explicitly
  await p.key('Escape'); await drag([200, 50], [300, 110]); assert.deepEqual(await paint(), ['none/none', line]);
});
