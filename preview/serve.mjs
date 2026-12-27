// Local preview server: serves the repo, and serves index.html with its two CDN scripts swapped for local stubs.
// index.html on disk is never changed, and this server never hands out the un-stubbed page,
// so nothing opened from here can reach the real backend.   Usage: node preview/serve.mjs [port]
import http from 'node:http';
import crypto from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TYPES = {'.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml', '.md': 'text/plain', '.sql': 'text/plain', '.ts': 'text/plain'};
// second lock behind the fetch stub: the browser itself refuses anything off-origin except the web font
const CSP = "default-src 'self' data: blob:; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; " +
  "font-src 'self' data: https://fonts.gstatic.com; connect-src 'self'; form-action 'self'; worker-src 'none'; object-src 'none'; base-uri 'self'";

export function stubbed(html){
  const sb = /<script\b[^>]*\bsrc="https?:\/\/[^"]*supabase-js[^"]*"[^>]*><\/script>/i;
  if (!sb.test(html)) throw new Error('preview: the supabase-js <script> tag was not found in index.html, so it cannot be stubbed. Update preview/serve.mjs.');
  const out = html
    .replace(sb, '<script src="/preview/fixtures.js"></script>\n<script src="/preview/stub.js"></script>')
    .replace(/<script\b[^>]*\bsrc="https?:\/\/[^"]*\/marked[^"]*"[^>]*><\/script>/i, '<!-- marked: see preview/stub.js -->');
  const left = out.match(/<script\b[^>]*\bsrc="(?:https?:)?\/\/[^"]*"/i);
  if (left) throw new Error('preview: index.html loads another off-origin script that has no stub: ' + left[0]);
  return out;
}

async function handle(req, res){
  const send = (code, type, body, extra = {}) => { res.writeHead(code, {'Content-Type': type + '; charset=utf-8', 'Cache-Control': 'no-store', ...extra}); res.end(req.method === 'HEAD' ? undefined : body); };
  try {
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(405, 'text/plain', 'read only');
    const p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (p === '/' || p === '/index.html' || p === '/preview' || p === '/preview/') {
      const html = stubbed(await readFile(path.join(ROOT, 'index.html'), 'utf8'));
      return send(200, 'text/html', html, {'Content-Security-Policy': CSP, ETag: '"' + crypto.createHash('sha1').update(html).digest('hex').slice(0, 16) + '"'});
    }
    const file = path.resolve(ROOT, '.' + p), rel = path.relative(ROOT, file);
    if (rel.startsWith('..') || path.isAbsolute(rel) || rel.split(path.sep).some(s => s.startsWith('.'))) return send(404, 'text/plain', 'not found');
    if (!(await stat(file)).isFile()) return send(404, 'text/plain', 'not found');
    send(200, TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream', await readFile(file), {'Content-Security-Policy': CSP});
  } catch (e) { send(e.code === 'ENOENT' ? 404 : 500, 'text/plain', e.code === 'ENOENT' ? 'not found' : String(e.message || e)); }
}

/* port 0 = any free port. Resolves to {url, close}. Listens on this computer only. */
export function start(port = 0){
  return new Promise((ok, bad) => {
    const s = http.createServer(handle);
    s.on('error', bad);
    s.listen(port, '127.0.0.1', () => ok({url: `http://127.0.0.1:${s.address().port}`, close: () => new Promise(r => { s.close(r); s.closeAllConnections?.(); })}));
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  start(+process.argv[2] || 4173).then(s => {
    console.log('LifeOS preview (sample data, Ctrl+C to stop):');
    ['normal', 'clocked-task', 'clocked-general', 'overfull', 'empty', 'new-user-nulls', 'vacation', 'edges', 'failed'].forEach(n => console.log(`  ${s.url}/preview?scenario=${n}`));
  }, e => { console.error(e.code === 'EADDRINUSE' ? 'That port is busy. Try: node preview/serve.mjs 4180' : e.message); process.exit(1); });
}
