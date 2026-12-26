import { createServer } from 'node:http';
import { createReadStream, mkdirSync } from 'node:fs';
import { stat } from 'node:fs/promises';
import { timingSafeEqual, createHash } from 'node:crypto';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDb } from './src/db.js';
import { openDisk } from './src/sqlite.js';
import { createApp } from './src/app.js';
import { createClaude } from './src/claude.js';
import { createSimulated } from './src/simulated.js';
import { httpRequest } from './src/http.js';

const ROOT = fileURLToPath(new URL('.', import.meta.url));
const { PORT = 4600, HOST = '127.0.0.1', SIGNALBOX_TOKEN: TOKEN, SIGNALBOX_DATA: DATA = join(ROOT, 'data') } = process.env;
const LOCAL = ['127.0.0.1', 'localhost', '::1'].includes(HOST);
if (!LOCAL && !TOKEN) {
  console.error('Set SIGNALBOX_TOKEN before listening on another address. Anyone who can reach this server could spend your API credits.');
  process.exit(1);
}

mkdirSync(DATA, { recursive: true });
const disk = openDisk(join(DATA, 'signalbox.db'));
const app = createApp({ db: createDb(disk), claude: createClaude(), simulated: createSimulated(), http: httpRequest, env: process.env });

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.txt': 'text/plain; charset=utf-8' };
const HEADERS = {
  'content-security-policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
  'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer',
};
const FOLDERS = { shared: join(ROOT, 'src'), vendor: join(ROOT, 'node_modules/htm/preact'), three: join(ROOT, 'node_modules/three/build') };

const same = (a, b) => timingSafeEqual(createHash('sha256').update(a).digest(), createHash('sha256').update(b).digest());
const json = (res, status, data) => res.writeHead(status, { ...HEADERS, 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify(data));
const problem = (status, message) => Object.assign(new Error(message), { status });

async function body(req, limit = 5_000_000) {
  const parts = [];
  let size = 0;
  for await (const p of req) {
    if ((size += p.length) > limit) throw problem(413, 'The request is too large.');
    parts.push(p);
  }
  return Buffer.concat(parts).toString('utf8');
}

/** Blocks other websites: a page elsewhere must not be able to start runs here, also not through DNS rebinding. */
function guard(req, url, res) {
  const host = req.headers.host ?? '';
  if (!TOKEN && !/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host)) throw problem(403, 'Open Signalbox at http://localhost.');
  const origin = req.headers.origin;
  if (origin && new URL(origin).host !== host) throw problem(403, 'Requests from other sites are not allowed.');
  if (!TOKEN) return true;
  const given = url.searchParams.get('token');
  if (given && same(given, TOKEN)) {
    const secure = req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '';
    res.writeHead(302, { location: '/', 'set-cookie': `signalbox=${encodeURIComponent(TOKEN)}; HttpOnly; SameSite=Strict; Path=/; Max-Age=2592000${secure}` }).end();
    return false;
  }
  const cookie = /(?:^|;\s*)signalbox=([^;]+)/.exec(req.headers.cookie ?? '')?.[1];
  const bearer = /^Bearer (.+)$/.exec(req.headers.authorization ?? '')?.[1];
  if (!same(bearer ?? decodeURIComponent(cookie ?? ''), TOKEN)) throw problem(401, 'Add ?token=… with your SIGNALBOX_TOKEN to the address to sign in.');
  return true;
}

function stream(req, res) {
  res.writeHead(200, { ...HEADERS, 'content-type': 'text/event-stream', 'cache-control': 'no-store', 'x-accel-buffering': 'no' });
  res.write('retry: 1500\n\n');
  const stop = app.subscribe(m => res.write(`data: ${JSON.stringify(m)}\n\n`));
  const beat = setInterval(() => res.write(': still here\n\n'), 25_000);
  req.on('close', () => { stop(); clearInterval(beat); });
}

async function file(path, res) {
  const [, first, ...rest] = path.split('/');
  const base = FOLDERS[first] ?? join(ROOT, 'public');
  const target = normalize(join(base, FOLDERS[first] ? rest.join('/') : path === '/' ? 'index.html' : path));
  if (!target.startsWith(base + sep)) throw problem(404, 'Not found.');
  const info = await stat(target).catch(() => null);
  if (!info?.isFile()) throw problem(404, 'Not found.');
  res.writeHead(200, { ...HEADERS, 'content-type': TYPES[extname(target)] ?? 'application/octet-stream', 'content-length': info.size, 'cache-control': extname(target) === '.woff2' ? 'max-age=31536000' : 'no-cache' });
  createReadStream(target).pipe(res);
}

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://x');
    const path = decodeURIComponent(url.pathname);
    // Webhooks come from other machines and carry their own secret.
    const hook = /^\/hooks\/([\w-]+)\/(\w+)$/.exec(path);
    if (hook && req.method === 'POST') {
      const wait = url.searchParams.has('wait');
      return json(res, wait ? 200 : 202, await app.hook(hook[1], hook[2], await body(req, 1_000_000), wait));
    }
    if (!guard(req, url, res)) return;
    if (path === '/api/events') return stream(req, res);
    if (path.startsWith('/api/')) {
      const write = req.method !== 'GET';
      if (write && !/^application\/json\b/.test(req.headers['content-type'] ?? '')) throw problem(415, 'Send JSON.');
      const raw = write ? await body(req) : '';
      let data;
      try { data = raw ? JSON.parse(raw) : {}; } catch { throw problem(400, 'The request is not valid JSON.'); }
      return json(res, 200, await app.handle(req.method, path.slice(5), data, Object.fromEntries(url.searchParams)));
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') throw problem(405, 'Not allowed.');
    await file(path, res);
  } catch (e) {
    if (!e.status) console.error(e);
    if (!res.headersSent) json(res, e.status ?? 500, { error: e.message || 'Something went wrong.', problems: e.problems });
    else res.end();
  }
});

server.listen(PORT, HOST, async () => {
  console.log(`Signalbox is running at http://${LOCAL ? 'localhost' : HOST}:${PORT}`);
  await app.begin();
  const { simulated, status, message } = await app.handle('POST', 'provider/check');
  console.log(simulated ? 'No Claude credentials found, so runs are simulated. Set ANTHROPIC_API_KEY to go live.' : status === 'ready' ? 'Connected to Claude.' : `Claude: ${message}`);
});

// Runs in progress stay marked as running on disk and continue at the next start.
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => { disk.close(); process.exit(0); });
