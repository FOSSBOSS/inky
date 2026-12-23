import assert from 'node:assert/strict';
import { p, T, near, blank, at, drag, click, run, sel, count, box, area, R1, R2 } from './helpers.js';

T('starts with an A4 page and one layer', async () => {
  const s = await p.eval(() => ({ w: inky.ed.root.getAttribute('width'), l: inky.ed.doc.layers().length, tabs: document.querySelectorAll('.tab').length }));
  assert.deepEqual(s, { w: '210mm', l: 1, tabs: 1 }); assert.deepEqual(p.errors, []);
});
T('draw shapes, select, move, scale, undo', async () => {
  await blank(); await p.key('r'); await drag([50, 50], [150, 110]);
  box((await sel())[0], 50, 50, 100, 60); assert.equal((await sel())[0].tf, null);
  await p.key('s'); await drag([100, 80], [120, 100]); box((await sel())[0], 70, 70, 100, 60);
  await drag([182, 142], [232, 172]); box((await sel())[0], 70, 70, 150, 90); // corner handle sits 12px outside
  await p.key('z', ['ctrl']); await p.key('z', ['ctrl']); box((await sel())[0], 50, 50, 100, 60);
  await p.key('z', ['ctrl', 'shift']); box((await sel())[0], 70, 70, 100, 60);
  await p.key('e'); await drag([250, 250], [300, 300], { mods: ['ctrl', 'shift'] }); box((await sel())[0], 200, 200, 100, 100);
  await p.key('*'); await drag([300, 80], [340, 80]); assert.deepEqual((await sel())[0].nodes, [10]);
  await p.key('i'); await drag([80, 300], [120, 300]); assert.equal((await sel())[0].closed[0], false); assert.equal(await count(), 4);
});
T('click again gives rotate handles; rotation keeps the centre', async () => {
  await blank(R1); await click(100, 100); await p.wait(450); await click(100, 100); // slower than a double-click
  await drag([162, 38], [162, 162], { mods: ['ctrl'] });
  const s = (await sel())[0]; near(s.x + s.w / 2, 100, .1); assert.match(s.tf, /matrix/); box(s, 50, 50, 100, 100);
});
T('stroke width scales, or not, with the preference', async () => {
  await blank('<path id="a" d="M50,50H150V150H50Z" style="fill:#f00;stroke:#000;stroke-width:4"/>'); await click(100, 100);
  await p.eval(() => inky.C.setBox('w', 200)); assert.match((await sel())[0].style, /stroke-width: 5\.65/); await run('undo');
  await p.eval(() => { inky.ed.prefs.scaleStroke = false; inky.C.setBox('w', 200); }); assert.match((await sel())[0].style, /stroke-width: ?4/);
});
T('rubber band, shift-click, group, enter group, ungroup', async () => {
  await blank(R1 + R2); await drag([20, 20], [220, 220]); assert.equal((await sel()).length, 2);
  await p.key('g', ['ctrl']); assert.equal((await sel())[0].tag, 'g'); await p.eval(() => { inky.C.transform(inky.G.translate(10, 0), 'x'); });
  await p.dbl(...at(70, 70)); assert.equal((await sel())[0].id, 'a'); await p.key('Escape'); await p.key('Escape'); assert.equal((await sel())[0].tag, 'g');
  await p.key('g', ['ctrl', 'shift']); const s = await sel(); assert.deepEqual(s.map(o => o.id), ['a', 'b']); box(s[0], 60, 50, 100, 100);
  await click(300, 300); await click(70, 70); await click(190, 190, { mods: ['shift'] }); assert.equal((await sel()).length, 2);
});
