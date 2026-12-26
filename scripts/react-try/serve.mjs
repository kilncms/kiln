/** Serves one build of a try-out app: node scripts/react-try/serve.mjs <folder> <build-old|build-new> <port>. Next.js starts its own server. */
import { createServer } from 'node:http';
import { readFileSync, statSync } from 'node:fs';
import { extname, join, normalize, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { spawn } from 'node:child_process';

const [folder, name, port] = process.argv.slice(2);
const at = resolve(folder, name);
const { kind } = JSON.parse(readFileSync(join(folder, 'try.json'), 'utf8'));
if (kind === 'next') {
  const p = spawn(process.execPath, ['node_modules/next/dist/bin/next', process.env.DEV ? 'dev' : 'start', '-H', '127.0.0.1', '-p', port], { cwd: folder, stdio: 'inherit', env: { ...process.env, DIST_DIR: process.env.DEV ? 'build-dev' : name, NEXT_TELEMETRY_DISABLED: '1' } });
  for (const s of ['SIGTERM', 'SIGINT']) process.on(s, () => p.kill(s));
  p.on('exit', () => process.exit());
} else {
  const files = kind === 'start' ? join(at, 'client') : at;
  const app = kind === 'start' ? (await import(pathToFileURL(join(at, 'server/server.js')).href)).default : null;
  const TYPES = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html; charset=utf-8', '.json': 'application/json', '.txt': 'text/plain' };
  const isFile = (p) => { try { return statSync(p).isFile(); } catch { return false; } };
  createServer(async (req, res) => {
    const url = new URL(req.url, `http://127.0.0.1:${port}`);
    const p = join(files, normalize(decodeURIComponent(url.pathname)));
    let hit = [p, join(p, 'index.html')].find(isFile);
    if (!hit && !app && !extname(p)) hit = join(files, 'index.html');   // an app of one page
    if (hit) { res.writeHead(200, { 'Content-Type': TYPES[extname(hit)] || 'application/octet-stream' }); res.end(readFileSync(hit)); return; }
    if (!app) { res.writeHead(404); res.end('Not found'); return; }
    try {
      const r = await app.fetch(new Request(url, { method: req.method, headers: Object.entries(req.headers).filter(([, v]) => typeof v === 'string') }));
      res.writeHead(r.status, Object.fromEntries(r.headers));
      if (r.body) for await (const c of r.body) res.write(c);
      res.end();
    } catch (e) { res.writeHead(500); res.end(String(e)); }
  }).listen(Number(port), '127.0.0.1');
}
