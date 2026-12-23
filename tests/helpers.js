// Shared set-up for the browser tests: real mouse and keyboard input. Skipped when the browser is not installed.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import * as chrome from './chrome.js';
import * as firefox from './firefox.js';

// Chrome by default; BROWSER=firefox runs the same tests in Firefox.
export const isFirefox = process.env.BROWSER === 'firefox';
const { launch } = isFirefox ? firefox : chrome, browserPath = isFirefox ? firefox.firefoxPath : chrome.chromePath;

export let p;
export const T = (name, fn) => test(name, { skip: !browserPath && 'Browser not found' }, fn);
export const near = (a, b, t = .02) => assert.ok(Math.abs(a - b) <= t, `${a} ≉ ${b}`);
before(async () => { if (browserPath) { p = await launch(); await p.open(); } });
after(async () => { const e = p?.errors; await p?.close(); assert.deepEqual(e || [], []); });

/** Blank 400×400 px document at 100% with its page origin at a known client position. */
export const X = 200, Y = 150;
export async function blank(body = '') {
  await p.eval(b => {
    const { ed, C, S } = inky; document.querySelectorAll('dialog').forEach(d => d.close());
    ed.clip = null; ed.prefs.snap = false; ed.prefs.scaleStroke = true; ed.prefs.lockRatio = false; ed.docs.forEach(d => { d.saved = d.history[d.index].text; });
    C.openText('t.svg', `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" width="400" height="400" viewBox="0 0 400 400" xmlns:sodipodi="http://sodipodi.sourceforge.net/DTD/sodipodi-0.dtd"><sodipodi:namedview id="nv" pagecolor="#ffffff"/><g id="layer1" inkscape:groupmode="layer" inkscape:label="Layer 1">${b}</g></svg>`);
    ed.docs.filter(d => d !== ed.doc).forEach(d => ed.docs.splice(ed.docs.indexOf(d), 1));
    const r = document.getElementById('viewport').getBoundingClientRect(); Object.assign(ed.doc.cam, { z: 1, x: 200 - r.left, y: 150 - r.top }); inky.view();
    ed.style.fill = '#3771c8'; ed.style.stroke = 'none'; ed.strokePx = 1;
  }, body);
  await p.key('Escape'); await p.key('s'); await p.wait(450);
}
export const at = (x, y) => [X + x, Y + y];
export const drag = (a, b, o) => p.drag([at(...a), at(...b)], o);
export const click = (x, y, o) => p.click(...at(x, y), o);
export const run = id => p.eval(i => { inky.C.run(i); }, id);
export const sel = () => p.eval(() => inky.ed.sel.map(e => { const b = inky.S.bbox(e, inky.ed.root); return { tag: e.localName, id: e.id, ...b, style: e.getAttribute('style') || '', tf: e.getAttribute('transform'), d: e.getAttribute('d'), nodes: e.localName === 'path' ? inky.S.getPath(e).map(s => s.nodes.length) : null, closed: e.localName === 'path' ? inky.S.getPath(e).map(s => s.closed) : null }; }));
export const count = () => p.eval(() => inky.S.kids(inky.ed.doc.layer).length);
export const box = (o, x, y, w, h, t = .6) => { near(o.x, x, t); near(o.y, y, t); near(o.w, w, t); near(o.h, h, t); };
export const R1 = '<rect id="a" x="50" y="50" width="100" height="100" style="fill:#ff0000"/>', R2 = '<rect id="b" x="100" y="100" width="100" height="100" style="fill:#0000ff"/>';
export const area = () => p.eval(() => inky.ed.sel.reduce((t, e) => t + Math.abs(inky.G.signedArea(inky.S.getPath(e))), 0));

