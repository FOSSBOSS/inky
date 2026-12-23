import assert from 'node:assert/strict';
import { p, T, near, blank, at, drag, click, run, sel, count, box, area, R1, R2 } from './helpers.js';

T('import removes active content and keeps CSS looks', async () => {
  const r = await p.eval(() => { window.hacked = 0; const { root, stripped } = inky.S.parseSVG(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10" onload="hacked=1"><style>.k{fill:#123456} body{display:none} #q{stroke:red}</style><script>hacked=1</script><rect class="k" id="q" width="5" height="5" onclick="hacked=1"/><image href="https://example.com/x.png"/><a href="javascript:hacked=1"><rect width="1" height="1" style="fill:url(https://example.com/#x);opacity:.5"/></a><foreignObject><iframe xmlns="http://www.w3.org/1999/xhtml" src="javascript:parent.hacked=1"/></foreignObject><animate attributeName="href" to="javascript:1"/></svg>`); document.getElementById('art').append(root); const out = { hacked, stripped, text: inky.S.serialize(root), fill: getComputedStyle(root.querySelector('#q')).fill }; root.remove(); return out; });
  assert.equal(r.hacked, 0); assert.ok(r.stripped >= 7); assert.equal(r.fill, 'rgb(18, 52, 86)'); assert.doesNotMatch(r.text, /script|onclick|onload|example\.com|foreignObject|animate/); assert.match(r.text, /opacity:\.5/);
});
T('save and reopen round-trips; Inkscape metadata survives', async () => {
  await blank(); await p.key('*'); await drag([200, 200], [250, 200]);
  assert.ok(await p.eval(() => { const again = t => inky.S.serialize(inky.S.parseSVG(t).root), t = again(inky.S.serialize(inky.ed.root)), b = again(t); return t === b && /sodipodi:type="star"/.test(b) && /inkscape:groupmode="layer"/.test(b); }));
});
T('PNG rendering: size, colour, selected only', async () => {
  await blank(R1 + R2);
  const px = await p.eval(async () => { const { ed, C } = inky, get = async o => { const c = await C.render(ed.doc.vb, 200, 200, o), x = c.getContext('2d'); return [[30, 30], [90, 90], [5, 5]].map(q => [...x.getImageData(...q, 1, 1).data].join()); }; return [await get(), await get({ only: [ed.root.querySelector('#b')] })]; });
  assert.deepEqual(px, [['255,0,0,255', '0,0,255,255', '0,0,0,0'], ['0,0,0,0', '0,0,255,255', '0,0,0,0']]);
});
T('open documents survive a reload, also from a subfolder as on GitHub Pages', async () => {
  await blank(R1); await click(100, 100); await p.key('d', ['ctrl']); await p.wait(1000); await p.open('/inky/'); assert.equal(await count(), 2); assert.deepEqual(p.errors, []);
});
T('output uses only forms that Inkscape 1.x understands', async () => {
  await blank(R1 + R2); await run('selectAll'); await run('clip'); await run('fShadow'); await run('clone');
  const t = await p.eval(() => inky.S.serialize(inky.ed.root)); assert.doesNotMatch(t, /feDropShadow|[^:]href=|style="[^"]*clip-path/); assert.match(t, / clip-path="url\(#/);
});
T('source editor applies changes and sanitises them', async () => {
  await blank(R1); await run('source'); await p.eval(() => { const t = document.querySelector('dialog textarea'); t.value = t.value.replace('width="100"', 'width="70" onclick="alert(1)"'); document.querySelector('dialog .primary').click(); });
  await run('selectAll'); near((await sel())[0].w, 70); assert.equal(await p.eval(() => inky.ed.sel[0].hasAttribute('onclick')), false);
});
