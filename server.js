// De Zuipbeker: kleine server zonder extra pakketten.
// Bewaart alles in één JSON-bestand en stuurt wijzigingen live naar elk scherm.
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');

const PORT = process.env.PORT || 3000;
const PASSWORD = (process.env.DASHBOARD_PASSWORD || '').trim();
const VOLUME = process.env.RAILWAY_VOLUME_MOUNT_PATH;
const DIR = process.env.DATA_DIR || VOLUME || path.join(__dirname, 'data');
// Op Railway zonder volume verdwijnen de gegevens bij elke nieuwe versie.
const PERSISTENT = !(process.env.RAILWAY_ENVIRONMENT || process.env.RAILWAY_PROJECT_ID) || !!VOLUME;
const FILE = path.join(DIR, 'zuipbeker.json'), BAK = FILE + '.bak';

/* ---------- opslag ---------- */
fs.mkdirSync(DIR, { recursive: true });
let docs = {};
function load() {
  if (!fs.existsSync(FILE) && !fs.existsSync(BAK)) return {};
  for (const f of [FILE, BAK]) {
    try { const d = JSON.parse(fs.readFileSync(f, 'utf8')); if (d && typeof d === 'object') return d; } catch (e) { console.error('Kan niet lezen:', f, e.message); }
  }
  throw new Error('De gegevens zijn beschadigd. De server start niet, zodat er niets overschreven wordt.');
}
docs = load();
if (Object.keys(docs).length) fs.writeFileSync(BAK, JSON.stringify(docs));
let chain = Promise.resolve();
// Pas bevestigen als het echt op schijf staat.
function commit(p, data) {
  const run = chain.then(async () => {
    const next = { ...docs };
    if (data === null) delete next[p]; else next[p] = data;
    await fs.promises.writeFile(FILE + '.tmp', JSON.stringify(next));
    await fs.promises.rename(FILE + '.tmp', FILE);
    docs = next;
    send({ p, d: data });
  });
  chain = run.catch(() => {});
  return run;
}

/* ---------- live ---------- */
const clients = new Set();
const send = m => { const s = `data: ${JSON.stringify(m)}\n\n`; clients.forEach(r => r.write(s)); };
setInterval(() => clients.forEach(r => r.write(': leeft\n\n')), 20000).unref();

/* ---------- toegang ---------- */
const TOKEN = PASSWORD ? crypto.createHmac('sha256', PASSWORD).update('zuipbeker-beheer').digest('hex') : '';
const same = (a, b) => crypto.timingSafeEqual(crypto.createHash('sha256').update(a).digest(), crypto.createHash('sha256').update(b).digest());
const authed = req => { const m = /(?:^|;\s*)zb=([a-f0-9]{64})/.exec(req.headers.cookie || ''); return !!(TOKEN && m && same(m[1], TOKEN)); };
let misses = []; // foute wachtwoorden van de laatste minuut

const PATHS = /^(?:(?:teams|orders)\/[A-Za-z0-9_-]{1,64}|config\/(?:main|msg))$/;
const FILES = { '/': ['index.html', 'text/html; charset=utf-8'], '/db.js': ['db.js', 'text/javascript; charset=utf-8'], '/logo.png': ['logo.png', 'image/png'], '/yucca.png': ['yucca.png', 'image/png'] };
const json = (res, code, o, h = {}) => { res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...h }); res.end(JSON.stringify(o)); };
const body = req => new Promise((ok, no) => {
  let n = 0; const b = [];
  req.on('data', c => { n += c.length; if (n > 100000) { no(new Error('te groot')); req.destroy(); } else b.push(c); });
  req.on('end', () => { try { ok(JSON.parse(Buffer.concat(b).toString('utf8'))); } catch (e) { no(e); } });
  req.on('error', no);
});

http.createServer(async (req, res) => {
  const url = req.url.split('?')[0];
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Robots-Tag', 'noindex');
  try {
    if (req.method === 'GET' || req.method === 'HEAD') {
      if (['/tv', '/beheer', '/demo'].includes(url)) { res.writeHead(302, { Location: '/#' + url.slice(1) }); return res.end(); }
      if (url === '/api/me') return json(res, 200, { auth: authed(req), configured: !!PASSWORD, persistent: PERSISTENT });
      if (url === '/health') return json(res, 200, { ok: true });
      if (url === '/api/events') {
        res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
        res.write(`retry: 2000\ndata: ${JSON.stringify({ all: docs })}\n\n`);
        clients.add(res); req.on('close', () => clients.delete(res)); return;
      }
      const f = FILES[url];
      if (f) { const b = await fs.promises.readFile(path.join(__dirname, f[0])); res.writeHead(200, { 'Content-Type': f[1], 'Cache-Control': f[1] === 'image/png' ? 'public, max-age=3600' : 'no-cache' }); return res.end(b); }
      return json(res, 404, { error: 'niet gevonden' });
    }
    if (req.method !== 'POST') return json(res, 405, { error: 'mag niet' });
    if (!/^application\/json/.test(req.headers['content-type'] || '')) return json(res, 415, { error: 'json verwacht' });
    const b = await body(req);
    if (url === '/api/login') {
      if (!PASSWORD) return json(res, 503, { error: 'geen wachtwoord ingesteld' });
      misses = misses.filter(t => t > Date.now() - 60000);
      if (misses.length >= 20) return json(res, 429, { error: 'te veel pogingen' });
      if (!same(String(b?.password ?? '').trim(), PASSWORD)) { misses.push(Date.now()); return json(res, 401, { error: 'fout wachtwoord' }); }
      const https = /https/.test(req.headers['x-forwarded-proto'] || '');
      return json(res, 200, { ok: true }, { 'Set-Cookie': `zb=${TOKEN}; Path=/; HttpOnly; SameSite=Strict; Max-Age=2592000${https ? '; Secure' : ''}` });
    }
    if (url === '/api/write') {
      if (!authed(req)) return json(res, 401, { error: 'niet ingelogd' });
      const isDel = b?.data === null, isSet = b?.data && typeof b.data === 'object' && !Array.isArray(b.data);
      if (!PATHS.test(b?.path || '') || !(isDel || isSet)) return json(res, 400, { error: 'ongeldig' });
      await commit(b.path, b.data);
      return json(res, 200, { ok: true });
    }
    return json(res, 404, { error: 'niet gevonden' });
  } catch (e) {
    console.error(e.message);
    if (!res.headersSent) json(res, e instanceof SyntaxError ? 400 : 500, { error: 'mislukt' });
  }
}).listen(PORT, () => {
  console.log(`Zuipbeker draait op poort ${PORT}, gegevens in ${DIR}`);
  if (!PASSWORD) console.warn('LET OP: DASHBOARD_PASSWORD is niet ingesteld, het beheer blijft op slot.');
  if (!PERSISTENT) console.warn('LET OP: geen volume gekoppeld, gegevens verdwijnen bij een nieuwe versie.');
});
