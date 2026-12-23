// Minimal Firefox driver over the Marionette socket. Same interface as chrome.js; no packages needed.
import { spawn } from 'node:child_process';
import { connect, createServer as tcp } from 'node:net';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { serve } from './serve.js';

export const firefoxPath = [process.env.FIREFOX, '/usr/bin/firefox', '/usr/local/bin/firefox', '/Applications/Firefox.app/Contents/MacOS/firefox'].find(p => p && existsSync(p));
const wait = ms => new Promise(r => setTimeout(r, ms));
const freePort = () => new Promise(r => { const s = tcp().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => r(port)); }); });
const KEYS = { Enter: '\uE007', Escape: '\uE00C', Delete: '\uE017', Backspace: '\uE003', ArrowLeft: '\uE012', ArrowUp: '\uE013', ArrowRight: '\uE014', ArrowDown: '\uE015', Tab: '\uE004', shift: '\uE008', ctrl: '\uE009', alt: '\uE00A' };

export async function launch({ width = 1400, height = 900, prefs = [] } = {}) {
  const server = await serve(), port = await freePort(), profile = await mkdtemp(join(tmpdir(), 'inky-test-'));
  await writeFile(join(profile, 'user.js'), [['marionette.port', port], ['datareporting.policy.dataSubmissionEnabled', false], ['browser.shell.checkDefaultBrowser', false], ['browser.startup.homepage_override.mstone', 'ignore'], ['app.update.enabled', false], ...prefs].map(([k, v]) => `user_pref(${JSON.stringify(k)}, ${JSON.stringify(v)});`).join('\n'));
  const proc = spawn(firefoxPath, ['--headless', '--no-remote', '--marionette', '--profile', profile], { stdio: 'ignore' });
  let sock;
  for (let i = 0; i < 150 && !sock; i++) { await wait(100); sock = await new Promise(r => { const s = connect(port, '127.0.0.1', () => r(s)); s.on('error', () => r(null)); }); }
  if (!sock) { proc.kill(); throw Error('Firefox did not start'); }
  let buf = Buffer.alloc(0), id = 0, hello;
  const ready = new Promise(r => { hello = r; }), pending = new Map(), errors = [], dialogs = [];
  sock.on('data', d => {
    buf = Buffer.concat([buf, d]);
    for (;;) {
      const c = buf.indexOf(58); if (c < 0) return;
      const n = +buf.subarray(0, c), end = c + 1 + n; if (buf.length < end) return;
      const m = JSON.parse(buf.subarray(c + 1, end)); buf = buf.subarray(end);
      if (!Array.isArray(m)) { hello(); continue; }
      const p = pending.get(m[1]); pending.delete(m[1]); m[2] ? p.no(Error(`${m[2].error}: ${m[2].message}`)) : p.ok(m[3]);
    }
  });
  await ready;
  const send = (name, params = {}) => new Promise((ok, no) => { pending.set(++id, { ok, no }); const s = JSON.stringify([0, id, name, params]); sock.write(`${Buffer.byteLength(s)}:${s}`); });
  await send('WebDriver:NewSession', { unhandledPromptBehavior: 'accept' });
  const run = async (script, args = []) => (await send('WebDriver:ExecuteAsyncScript', { script, args, newSandbox: false, sandbox: null })).value;
  const resize = async (w, h) => { // set the size of the page itself, not of the window
    const [dw, dh] = await run('arguments[0]([outerWidth-innerWidth,outerHeight-innerHeight])');
    await send('WebDriver:SetWindowRect', { width: w + dw, height: h + dh }); await wait(150);
  };
  let at = [0, 0];
  const act = async (mods, pointer, keys = []) => {
    const m = mods || [], K = [...m.map(x => ({ type: 'keyDown', value: KEYS[x] })), ...keys, ...[...m].reverse().map(x => ({ type: 'keyUp', value: KEYS[x] }))];
    const pad = n => Array.from({ length: n }, () => ({ type: 'pause' }));
    // modifiers go down before the pointer moves and come up after it
    const down = K.slice(0, m.length + keys.length), up = K.slice(m.length + keys.length);
    await send('WebDriver:PerformActions', { actions: [{ type: 'key', id: 'k', actions: [...down, ...pad(pointer.length), ...up] }, { type: 'pointer', id: 'm', parameters: { pointerType: 'mouse' }, actions: [...pad(down.length), ...pointer, ...pad(up.length)] }] });
  };
  const mv = ([x, y]) => { at = [x, y]; return { type: 'pointerMove', x: Math.round(x), y: Math.round(y), duration: 0, origin: 'viewport' }; }, dn = { type: 'pointerDown', button: 0 }, up = { type: 'pointerUp', button: 0 };
  const page = {
    errors, dialogs, wait, resize,
    async eval(fn, ...args) {
      // no eval() here: Inky's content security policy blocks it
      let r = await run(`const done=arguments[arguments.length-1];window.__r=null;(async()=>(${fn})(${args.map(a => JSON.stringify(a)).join(',')}))().then(v=>JSON.stringify([1,v]),e=>JSON.stringify([0,String(e)+' '+(e&&e.stack||'')])).then(t=>{window.__r=t;done(t)})`);
      // A prompt() or alert() ends the script early. The next command accepts it, then the result is waiting.
      for (let i = 0; r === null && i < 100; i++) { await wait(20); r = await run('arguments[0](window.__r)'); }
      if (r === null) throw Error('The page did not answer');
      const [ok, v] = JSON.parse(r); if (!ok) throw Error(v);
errors.push(...JSON.parse(await run('arguments[0](JSON.stringify((window.__errs||[]).splice(0)))')));
      return v === null ? undefined : v;
    },
    async open(path = '/') {
      await send('WebDriver:Navigate', { url: server.url + path });
      await run(`window.__errs=[];addEventListener('error',e=>window.__errs.push(String(e.error&&e.error.stack||e.message)));addEventListener('unhandledrejection',e=>window.__errs.push(String(e.reason)));arguments[0](1)`);
      for (let i = 0; i < 100; i++) { if (await page.eval(() => !!window.inky).catch(() => false)) break; await wait(50); }
      await wait(150);
    },
    async move(x, y, o = {}) { await act(o.mods, [mv([x, y])]); },
    async click(x, y, o = {}) { await act(o.mods, [mv([x, y]), dn, up]); await wait(30); },
    async dbl(x, y) { await wait(420); await act([], [mv([x, y]), dn, up, dn, up]); await wait(30); },
    async drag(pts, o = {}) {
      const a = [mv(pts[0]), dn];
      for (let i = 1; i < pts.length; i++) for (let s = 1; s <= 5; s++) { const q = [0, 1].map(j => pts[i - 1][j] + (pts[i][j] - pts[i - 1][j]) * s / 5); a.push(mv(q), { type: 'pause', duration: 8 }); }
      await act(o.mods, [...a, up]); await wait(40);
    },
    async key(k, mods) { const v = KEYS[k] || (mods?.includes('shift') ? k.toUpperCase() : k); await act(mods, [], [{ type: 'keyDown', value: v }, { type: 'keyUp', value: v }]); await wait(30); },
    async type(s) { for (const c of s) await page.key(c === '\n' ? 'Enter' : c); },
    async shot() { return Buffer.from((await send('WebDriver:TakeScreenshot', { full: false })).value, 'base64'); },
    async close() { await send('Marionette:Quit', { flags: ['eForceQuit'] }).catch(() => {}); sock.destroy(); proc.kill(); server.close(); await wait(300); await rm(profile, { recursive: true, force: true, maxRetries: 5 }).catch(() => {}); },
  };
  await send('WebDriver:Navigate', { url: server.url + '/icon.svg' }); // scripts cannot run on the built-in start page
  await resize(width, height);
  return page;
}
