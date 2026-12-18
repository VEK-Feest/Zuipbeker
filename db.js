// Koppelt de pagina aan de server en zet het beheer achter een wachtwoord.
{
  let docs = {}, ready = false, me = null, up = true, downT;
  const subs = new Set(), status = new Set();
  const snap = (p, v) => ({ id: p.split('/').pop(), exists: v !== undefined, data: () => v, metadata: { fromCache: false } });
  const emit = p => { if (ready) subs.forEach(s => s(p)); };
  const setUp = v => { if (v !== up) { up = v; status.forEach(f => f(v)); } };
  const es = () => {
    const e = new EventSource('/api/events');
    e.onmessage = m => {
      clearTimeout(downT); downT = null; setUp(true);
      const d = JSON.parse(m.data);
      if (d.all) { docs = d.all; ready = true; emit(null); }
      else { docs = { ...docs }; if (d.d === null) delete docs[d.p]; else docs[d.p] = d.d; emit(d.p); }
    };
    e.onerror = () => { downT ??= setTimeout(() => setUp(false), 8000); if (e.readyState === 2) { e.close(); setTimeout(es, 3000); } };
  };
  es();
  async function write(path, data) {
    const r = await fetch('/api/write', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ path, data }), signal: AbortSignal.timeout(10000) });
    if (r.ok) return;
    if (r.status === 401) { me = { ...me, auth: false }; gate(); }
    throw { code: r.status === 400 ? 'invalid_argument' : r.status === 401 ? 'login' : 'unavailable' };
  }
  const sub = (match, next) => { const f = p => { if (p === null || match(p)) next(); }; subs.add(f); if (ready) next(); return () => subs.delete(f); };
  const doc = path => ({
    set: d => write(path, d), delete: () => write(path, null),
    onSnapshot: n => sub(p => p === path, () => n(snap(path, docs[path])))
  });
  const collection = c => ({ onSnapshot: n => sub(p => p.startsWith(c + '/'), () => n({ docs: Object.keys(docs).filter(k => k.startsWith(c + '/')).map(k => snap(k, docs[k])), metadata: { fromCache: false } })) });
  window.claude = { use: async () => ({ doc, collection, onStatus: f => { status.add(f); if (!up) f(false); } }) };

  /* ---------- inloggen ---------- */
  const el = document.createElement('div');
  el.id = 'gate'; el.hidden = true;
  el.innerHTML = `<style>#gate{position:fixed;inset:0;z-index:200;background:#00291b;display:grid;place-items:center;padding:20px;overflow:auto}#gate[hidden]{display:none}#gate form{background:#fff;color:#00291b;border-radius:20px;padding:28px;width:min(100%,380px)}#gate .l{display:flex;gap:18px;align-items:center;background:#00291b;border-radius:12px;padding:12px 18px;margin-bottom:18px}#gate .l img{height:60px}#gate h1{font-size:30px;margin-bottom:14px}#gate input{background:#fff;color:#00291b;border-color:#b9cdc3;margin:6px 0 12px}#gate button{width:100%;background:#57bc3d;color:#00291b;min-height:52px}#gate p{color:#b4161c;font-weight:600;margin:10px 0 0;min-height:1.4em}#gate a{color:#00291b;display:inline-block;margin-top:8px}</style>
  <form><div class="l"><img src="logo.png" alt="VEK-logo"><img src="yucca.png" alt="Yucca-logo"></div><h1>Zuipbeker beheer</h1><label for="pw">Wachtwoord<input id="pw" type="password" autocomplete="current-password" required></label><button>Inloggen</button><p role="alert"></p><a href="#home">Terug naar de startpagina</a></form>`;
  document.body.append(el);
  const err = el.querySelector('p'), pw = el.querySelector('#pw'), form = el.querySelector('form');
  function gate() {
    const show = location.hash === '#beheer' && !me?.auth, was = el.hidden;
    el.hidden = !show;
    if (show && me && !me.configured) err.textContent = 'Er is nog geen wachtwoord ingesteld. Zet DASHBOARD_PASSWORD bij Variables in Railway.';
    if (show && was) pw.focus();
    const n = document.getElementById('vol');
    if (n) n.hidden = !(me?.auth && me.persistent === false);
  }
  const check = async () => { try { me = await (await fetch('/api/me')).json(); err.textContent = ''; gate(); } catch (e) { setTimeout(check, 3000); } };
  form.onsubmit = async e => {
    e.preventDefault(); err.textContent = '';
    try {
      const r = await fetch('/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: pw.value }) });
      if (r.ok) { pw.value = ''; await check(); status.forEach(f => f(up)); }
      else err.textContent = r.status === 401 ? 'Dat wachtwoord klopt niet.' : r.status === 429 ? 'Te veel pogingen. Wacht een minuut.' : r.status === 503 ? 'Er is nog geen wachtwoord ingesteld in Railway.' : 'Inloggen lukte niet. Probeer opnieuw.';
    } catch (x) { err.textContent = 'Geen verbinding. Controleer de wifi.'; }
  };
  addEventListener('hashchange', gate); gate(); check();
}
