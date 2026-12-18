// Yerel geliştirme sunucusu: Vercel yapısının aynısı (statik dosyalar + /api/intent).
import { createServer } from 'node:http';
import { existsSync, readFileSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('.', import.meta.url));
if (existsSync(join(ROOT, '.env'))) {
  for (const line of readFileSync(join(ROOT, '.env'), 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z_]+)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
  }
}
const { default: handler } = await import('./api/intent.js');
const PUBLIC = new Set(['/index.html', '/app.js', '/widgets.js', '/style.css', '/src/schema.js']);
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css' };

createServer(async (req, res) => {
  const path = req.url.split('?')[0];
  if (path === '/api/intent') {
    let raw = '';
    for await (const c of req) { raw += c; if (raw.length > 20000) break; }
    const shim = { status(c) { res.statusCode = c; return shim; }, setHeader: (k, v) => res.setHeader(k, v),
      json(b) { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(b)); } };
    await handler({ method: req.method, body: raw }, shim);
    return;
  }
  const file = path === '/' ? '/index.html' : normalize(path).replace(/\\/g, '/');
  if (!PUBLIC.has(file)) { res.statusCode = 404; res.end('404'); return; }
  res.setHeader('content-type', TYPES[extname(file)]);
  res.end(readFileSync(join(ROOT, file)));
}).listen(Number(process.env.PORT || 3100), () => console.log(`Niyet Tuvali: http://localhost:${process.env.PORT || 3100}`));
