// Static file server for the tests. Also answers under /inky/, as GitHub Pages does.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { join, extname, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };

export async function serve() {
  const server = createServer(async (q, r) => {
    const p = normalize(new URL(q.url, 'http://x').pathname).replace(/^\/inky\//, '/');
    try { const f = p === '/' ? '/index.html' : p, b = await readFile(join(ROOT, f)); r.writeHead(200, { 'content-type': MIME[extname(f)] || 'application/octet-stream', 'cache-control': 'no-store' }).end(b); } catch { r.writeHead(404).end(); }
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  return { url: `http://127.0.0.1:${server.address().port}`, close() { server.close(); server.closeAllConnections?.(); } };
}
