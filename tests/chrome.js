// Minimal Chrome driver over the DevTools pipe, plus a static file server. No packages needed.
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { readFile, mkdtemp, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join, extname, normalize } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };
export const chromePath = [process.env.CHROME, '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find(p => p && existsSync(p));
const wait = ms => new Promise(r => setTimeout(r, ms));

export async function launch({ width = 1400, height = 900 } = {}) {
  const server = createServer(async (q, r) => {
    const p = normalize(new URL(q.url, 'http://x').pathname).replace(/^\/inky\//, '/');
    try { const f = p === '/' ? '/index.html' : p, b = await readFile(join(ROOT, f)); r.writeHead(200, { 'content-type': MIME[extname(f)] || 'application/octet-stream', 'cache-control': 'no-store' }).end(b); } catch { r.writeHead(404).end(); }
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const profile = await mkdtemp(join(tmpdir(), 'inky-test-'));
  const proc = spawn(chromePath, ['--headless=new', '--remote-debugging-pipe', '--no-first-run', '--no-default-browser-check', '--hide-scrollbars', `--user-data-dir=${profile}`, 'about:blank'], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });
  let id = 0, buf = '';
  const pending = new Map(), errors = [], dialogs = [];
  let session;
  const send = (method, params = {}, s = session) => new Promise((ok, no) => { pending.set(++id, { ok, no, method }); proc.stdio[3].write(JSON.stringify({ id, method, params, sessionId: s }) + '\0'); });
  proc.stdio[4].on('data', d => {
    buf += d;
    for (let i; (i = buf.indexOf('\0')) >= 0; buf = buf.slice(i + 1)) {
      const m = JSON.parse(buf.slice(0, i)), p = pending.get(m.id);
      if (p) { pending.delete(m.id); m.error ? p.no(Error(`${p.method}: ${m.error.message}`)) : p.ok(m.result); }
      if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
      if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') errors.push(m.params.entry.text + ' ' + (m.params.entry.url || ''));
      if (m.method === 'Page.javascriptDialogOpening') send('Page.handleJavaScriptDialog', { accept: true, promptText: dialogs.shift() ?? m.params.defaultPrompt });
    }
  });
  const { targetInfos } = await send('Target.getTargets', {}, undefined);
  ({ sessionId: session } = await send('Target.attachToTarget', { targetId: targetInfos.find(t => t.type === 'page').targetId, flatten: true }, undefined));
  for (const d of ['Page', 'Runtime', 'Log']) await send(d + '.enable');
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
  await send('Emulation.setFocusEmulationEnabled', { enabled: true });

  const MODS = { alt: 1, ctrl: 2, shift: 8 }, bits = m => (m || []).reduce((t, x) => t | MODS[x], 0);
  let at = [0, 0];
  const mouse = (type, x, y, o = {}) => send('Input.dispatchMouseEvent', { type, x, y, button: o.button || (type === 'mouseMoved' && !o.held ? 'none' : 'left'), buttons: o.held || type === 'mousePressed' ? 1 : 0, clickCount: type === 'mouseMoved' ? 0 : 1, modifiers: bits(o.mods) });
  const page = {
    errors, dialogs, wait,
    async eval(fn, ...args) { const r = await send('Runtime.evaluate', { expression: `(${fn})(${args.map(a => JSON.stringify(a)).join(',')})`, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; },
    async open(path = '/') { await send('Page.navigate', { url: `http://127.0.0.1:${server.address().port}${path}` }); for (let i = 0; i < 100; i++) { await wait(50); if (await page.eval(() => !!window.inky).catch(() => false)) break; } await wait(150); },
    async move(x, y, o) { at = [x, y]; await mouse('mouseMoved', x, y, o); },
    async click(x, y, o = {}) { await page.move(x, y, { mods: o.mods }); await mouse('mousePressed', x, y, o); await mouse('mouseReleased', x, y, o); await wait(30); },
    async dbl(x, y) { await wait(420); await page.click(x, y); await page.click(x, y); },
    async drag(pts, o = {}) {
      await page.move(...pts[0], { mods: o.mods }); await mouse('mousePressed', ...pts[0], o);
      for (let i = 1; i < pts.length; i++) for (let s = 1; s <= 5; s++) await page.move(pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * s / 5, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * s / 5, { held: true, mods: o.mods });
      await mouse('mouseReleased', ...pts[pts.length - 1], o); await wait(40);
    },
    async key(k, mods) {
      const codes = { Enter: 13, Escape: 27, Delete: 46, Backspace: 8, ArrowLeft: 37, ArrowRight: 39, ArrowUp: 38, ArrowDown: 40, Tab: 9 }, l = k.length === 1, ch = mods?.includes('shift') && l ? k.toUpperCase() : k;
      const p = { key: ch, code: /^[a-z]$/i.test(k) ? 'Key' + k.toUpperCase() : l ? '' : k, windowsVirtualKeyCode: codes[k] || (/^[a-z0-9]$/i.test(k) ? k.toUpperCase().charCodeAt(0) : 0), modifiers: bits(mods) };
      const text = k === 'Enter' ? '\r' : l && !mods?.includes('ctrl') && !mods?.includes('alt') ? ch : undefined;
      await send('Input.dispatchKeyEvent', { type: text ? 'keyDown' : 'rawKeyDown', ...p, text }); await send('Input.dispatchKeyEvent', { type: 'keyUp', ...p }); await wait(30);
    },
    async type(s) { for (const c of s) await page.key(c === '\n' ? 'Enter' : c); },
    async shot() { return Buffer.from((await send('Page.captureScreenshot', { format: 'png' })).data, 'base64'); },
    resize: (w, h) => send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false }),
    async close() { proc.kill(); server.close(); await wait(200); await rm(profile, { recursive: true, force: true, maxRetries: 5 }).catch(() => {}); },
  };
  return page;
}
