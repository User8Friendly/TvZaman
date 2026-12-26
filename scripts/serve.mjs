#!/usr/bin/env node
// Serves the built site (dist/) on this computer the way Cloudflare does, channel answers included.
// Run: node scripts/build-site.mjs && node scripts/serve.mjs [port]. tests/ui.mjs uses it too.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { answer } from '../lib/onair.js';

const root = path.join(import.meta.dirname, '../dist');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webp': 'image/webp', '.svg': 'image/svg+xml' };

// before(path, request): called first; an answer { status } ends it there. when(request): the time to answer for.
export async function serve(port = 0, { before = () => {}, when = () => Date.now() } = {}) {
  const { FOLDER } = await import('../lib/folder.gen.js');
  const readShelf = async place => {
    const f = path.join(root, FOLDER, `${place}.json`);
    return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f)) : null;
  };
  const server = http.createServer(async (q, a) => {
    const url = new URL(q.url, `http://${q.headers.host}`);
    const stop = await before(url.pathname, q);
    if (stop) { a.statusCode = stop.status; return a.end(); }
    if (url.pathname === '/api/channel') {
      const r = await answer(new Request(url, { headers: q.headers }), readShelf, { when: when(q), limit: false });
      a.writeHead(r.status, Object.fromEntries(r.headers));
      return a.end(await r.text());
    }
    if (url.pathname.startsWith('/admin/')) url.pathname = `/${FOLDER}${url.pathname}`; // no password here
    let f = path.join(root, url.pathname.endsWith('/') ? `${url.pathname}index.html` : url.pathname);
    if (!path.extname(f)) f += '.html'; // /about is about.html
    if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { a.statusCode = 404; return a.end(); }
    a.setHeader('content-type', types[path.extname(f)] || 'text/plain');
    fs.createReadStream(f).pipe(a);
  });
  await new Promise(r => server.listen(port, r));
  return { server, site: `http://localhost:${server.address().port}/` };
}

if (process.argv[1] === import.meta.filename) console.log(`Zaman TV at ${(await serve(Number(process.argv[2]) || 8000)).site}`);
