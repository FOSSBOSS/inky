import assert from 'node:assert/strict';
import { p, T, near, blank, at, drag, click, run, sel, count, box, area, R1, R2 } from './helpers.js';

T('every menu command and every panel runs without an exception', async () => {
  p.errors.length = 0;
  const skip = ['print', 'open', 'import', 'save', 'saveAs', 'savePlain', 'close', 'new', 'source', 'about', 'shortcuts'];
  const ids = (await p.eval(() => Object.keys(inky.C.commands))).filter(i => !skip.includes(i));
  const body = R1 + R2 + '<text id="t" x="20" y="300" style="font-size:20px">Hi</text><g id="g"><circle id="c" cx="300" cy="100" r="30"/><path id="o" d="M250,250C280,200 300,300 350,250" style="fill:none;stroke:#000;stroke-width:3"/></g>';
  for (const pre of ['deselect', 'selectAll']) for (const id of ids) {
    await p.eval((b, q, i) => { const { ed, C, S } = inky; const root = S.parseSVG(`<svg xmlns="http://www.w3.org/2000/svg" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" viewBox="0 0 400 400"><g id="layer1" inkscape:groupmode="layer">${b}</g></svg>`).root; ed.doc.root = root; ed.doc.sel = []; ed.doc.entered = null; document.getElementById('art').replaceChildren(root); C.run(q); C.run(i); if (/NaN|undefined/.test(S.serialize(ed.root))) throw Error(i + ' wrote NaN'); }, body, pre, id);
  }
  for (const sub of ['fill', 'stroke', 'style']) { await p.eval(s => { inky.C.run('selectAll'); document.getElementById(s === 'stroke' ? 'strokeSwatch' : 'fillSwatch').click(); if (s === 'style') document.querySelectorAll('.subtabs button')[2].click(); }, sub); await p.wait(60); }
  await p.wait(300); assert.deepEqual(p.errors, []); assert.equal(await p.eval(() => { document.getElementById('viewport').classList.remove('outline'); return document.querySelectorAll('.dtab').length; }), 9);
});
