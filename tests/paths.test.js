import assert from 'node:assert/strict';
import { p, T, near, blank, at, drag, click, run, sel, count, box, area, R1, R2 } from './helpers.js';

T('boolean operations, clip, combine and break apart', async () => {
  for (const [id, a] of [['union', 17500], ['difference', 7500], ['intersection', 2500], ['exclusion', 15000]]) { await blank(R1 + R2); await p.key('a', ['ctrl']); await run(id); near(await area(), a, 1); assert.match((await sel())[0].style, /ff0000|255, 0, 0/); assert.equal(await count(), 1); }
  await blank(R1 + R2); await run('selectAll'); await run('division'); assert.equal((await sel()).length, 2); near(await area(), 10000, 1);
  await blank(R1 + R2); await run('selectAll'); await run('combine'); assert.deepEqual((await sel())[0].nodes, [4, 4]); await run('breakApart'); assert.equal((await sel()).length, 2);
  await blank(R1 + R2); await run('selectAll'); await run('clip'); assert.equal(await count(), 1); await run('unclip'); assert.equal(await count(), 2);
  await blank(R1); await run('selectAll'); await run('outset'); box((await sel())[0], 48, 48, 104, 104, .01);
});
T('pen: corners, curves, closing; stroke to path', async () => {
  await blank(); await p.key('b'); await click(50, 50); await click(150, 50); await drag([150, 150], [120, 150]); await p.key('Enter');
  let s = (await sel())[0]; assert.deepEqual(s.nodes, [3]); assert.match(s.d, /C/); assert.match(s.style, /fill: none/); assert.equal(s.closed[0], false);
  await run('strokePath'); s = (await sel())[0]; assert.equal(s.closed[0], true); assert.match(s.style, /stroke: none/);
  await p.key('Escape'); await p.key('b'); await click(250, 50); await click(300, 50); await click(300, 100); await click(250, 50);
  s = (await sel())[0]; assert.deepEqual(s.closed, [true]); assert.deepEqual(s.nodes, [3]);
});
T('pen continues a selected open path', async () => {
  await blank('<path id="a" d="M50,50L100,50" style="fill:none;stroke:#000;stroke-width:3"/>'); await click(75, 50); await p.key('b'); await click(100, 50); await click(150, 90); await p.key('Enter');
  assert.deepEqual((await sel())[0].nodes, [3]); assert.equal(await count(), 1);
});
T('node tool: move, bend, insert, delete, types, break and join', async () => {
  await blank('<path id="a" d="M50,50H150V150H50Z" style="fill:#f00"/>'); await click(100, 100); await p.key('n');
  await drag([150, 50], [180, 30]); box((await sel())[0], 50, 30, 130, 120, .1);
  await p.key('z', ['ctrl']); box((await sel())[0], 50, 50, 100, 100, .1);
  await drag([150, 100], [180, 100]); let s = (await sel())[0]; assert.match(s.d, /C/); near(s.w, 130, 1);
  await p.wait(450); await p.dbl(...at(100, 150)); s = (await sel())[0]; assert.deepEqual(s.nodes, [5]);
  assert.equal(await p.eval(() => inky.ed.tool.on.size), 1); await p.key('Delete'); assert.deepEqual((await sel())[0].nodes, [4]);
  await click(50, 50); await p.key('s', ['shift']); assert.equal(await p.eval(() => inky.S.getPath(inky.ed.sel[0])[0].nodes[0].t), 's');
  await click(50, 150); await p.key('b', ['shift']); assert.deepEqual((await sel())[0].closed, [false]); assert.deepEqual((await sel())[0].nodes, [5]);
  await drag([30, 130], [70, 170]); await p.key('j', ['shift']); assert.deepEqual((await sel())[0].closed, [true]); assert.deepEqual((await sel())[0].nodes, [4]);
});
T('node tool edits rectangle corners', async () => {
  await blank(R1); await click(100, 100); await p.key('n'); await drag([150, 50], [130, 50]);
  near(await p.eval(() => inky.ed.sel[0].rx.baseVal.value), 20, .5);
});
