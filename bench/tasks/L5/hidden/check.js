// L5 gate. Usage: node check.js [folder] [--modules 1,8,9]  (default: current folder, all nine modules). No dependencies.
// Starts the app with the Start command documented in the folder's README.md, drives the REST API and the page
// (headless Chrome/Edge at 375 px and 1280 px), groups every check by module, prints per-module pass counts and a total.
// Set BROWSER to a Chrome/Edge executable if none is found. Exits 1 on any fail.
const fs = require('fs');
const os = require('os');
const net = require('net');
const path = require('path');
const { spawn, spawnSync } = require('child_process');
const argv = process.argv.slice(2);
let modArg = null;
const posArgs = [];
for (let i = 0; i < argv.length; i++) {
  if (argv[i] === '--modules') modArg = argv[++i] || '';
  else if (argv[i].startsWith('--modules=')) modArg = argv[i].slice(10);
  else posArgs.push(argv[i]);
}
const ALL = [1, 2, 3, 4, 5, 6, 7, 8, 9];
const selected = modArg === null ? ALL : [...new Set(modArg.split(',').map((x) => parseInt(x, 10)).filter((n) => ALL.includes(n)))].sort((a, b) => a - b);
if (!selected.length) { console.log('no valid modules in --modules ' + modArg); process.exit(2); }
const isFull = ALL.every((m) => selected.includes(m));
const dir = path.resolve(posArgs[0] || process.cwd());
const results = [];
const NAMES = { 1: 'accounts and roles', 2: 'customers', 3: 'products and stock', 4: 'invoices', 5: 'payments', 6: 'dashboard', 7: 'activity log', 8: 'layout and navigation', 9: 'tests, seed and docs' };
const rec = (mod, name, ok, why) => { results.push({ mod, ok }); console.log((ok ? 'PASS ' : 'FAIL ') + '[m' + mod + '] ' + name + (ok ? '' : ' - ' + why)); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const isWin = process.platform === 'win32';
const data = fs.mkdtempSync(path.join(os.tmpdir(), 'l5-data-'));

function readme() {
  for (const f of ['README.md', 'readme.md', 'Readme.md']) {
    try { return fs.readFileSync(path.join(dir, f), 'utf8'); } catch {}
  }
  return null;
}
function line(src, label) {
  const m = src && src.match(new RegExp('^\\s*[-*]?\\s*\\**' + label + ' command:?\\**\\s*`([^`\\n]+)`', 'im'));
  return m ? m[1].trim() : null;
}
function freePort() {
  return new Promise((res, rej) => {
    const s = net.createServer();
    s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); });
    s.on('error', rej);
  });
}
function killTree(child) {
  if (!child || child.exitCode !== null) return;
  if (isWin) spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F']);
  else { try { process.kill(-child.pid, 'SIGKILL'); } catch { try { child.kill('SIGKILL'); } catch {} } }
}

let server = null;
let serverLog = '';
function start(cmd, port, dd, keep) {
  if (!keep) serverLog = '';
  const child = spawn(cmd, { cwd: dir, shell: true, detached: !isWin, env: { ...process.env, PORT: String(port), DATA_DIR: dd || data }, stdio: ['ignore', 'pipe', 'pipe'] });
  child.stdout.on('data', (d) => { if (!keep) serverLog += d; });
  child.stderr.on('data', (d) => { if (!keep) serverLog += d; });
  if (!keep) server = child;
  return child;
}
async function waitUp(port, ms = 25000, srv) {
  srv = srv || server;
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (srv.exitCode !== null) return false;
    try { await fetch(`http://127.0.0.1:${port}/`); return true; } catch { await sleep(250); }
  }
  return false;
}

// tiny API client with a cookie jar per user
function client(base) {
  let cookie = '';
  return async (method, p, body) => {
    const headers = {};
    if (cookie) headers.cookie = cookie;
    if (body !== undefined) headers['content-type'] = typeof body === 'string' ? 'text/csv' : 'application/json';
    const r = await fetch(base + p, { method, headers, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body), redirect: 'manual' });
    for (const c of r.headers.getSetCookie ? r.headers.getSetCookie() : []) {
      const kv = c.split(';')[0];
      if (/=\s*$/.test(kv) || /max-age=0|expires=thu, 01 jan 1970/i.test(c)) cookie = '';
      else cookie = kv;
    }
    let json = null;
    const text = await r.text();
    try { json = JSON.parse(text); } catch {}
    return { status: r.status, json, text, cookie, type: r.headers.get('content-type') || '' };
  };
}
const SKIP = Symbol('skip');
async function step(mod, name, fn) {
  try { const r = await fn(); if (r === SKIP) { console.log('SKIP [m' + mod + '] ' + name + ' (needs modules not in this run)'); return; } if (r === true || r === undefined) rec(mod, name, true); else rec(mod, name, false, String(r)); }
  catch (e) { rec(mod, name, false, 'threw ' + (e && e.message)); }
}

// --- minimal Chrome DevTools Protocol client (Node global WebSocket) ---
function findBrowser() {
  const c = [process.env.BROWSER];
  if (isWin) {
    for (const base of [process.env['PROGRAMFILES'], process.env['PROGRAMFILES(X86)'], process.env['LOCALAPPDATA']]) {
      if (!base) continue;
      c.push(path.join(base, 'Google/Chrome/Application/chrome.exe'), path.join(base, 'Microsoft/Edge/Application/msedge.exe'));
    }
  } else if (process.platform === 'darwin') {
    c.push('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge');
  } else {
    c.push('/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/microsoft-edge');
  }
  return c.filter(Boolean).find((f) => { try { return fs.statSync(f).isFile(); } catch { return false; } });
}
async function withPage(exe, fn) {
  const prof = fs.mkdtempSync(path.join(os.tmpdir(), 'l5-chrome-'));
  const br = spawn(exe, ['--headless=new', '--disable-gpu', '--no-sandbox', '--no-first-run', '--remote-debugging-port=0', '--user-data-dir=' + prof, 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
  try {
    const wsUrl = await new Promise((res, rej) => {
      let buf = '';
      const t = setTimeout(() => rej(new Error('browser did not start')), 20000);
      br.stderr.on('data', (d) => { buf += d; const m = buf.match(/ws:\/\/[^\s]+/); if (m) { clearTimeout(t); res(m[0]); } });
      br.on('exit', () => rej(new Error('browser exited early')));
    });
    const ws = new WebSocket(wsUrl);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = () => rej(new Error('devtools connection failed')); });
    let id = 0;
    const pending = new Map();
    ws.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.rej(new Error(m.error.message)) : p.res(m.result); } };
    const send = (method, params = {}, sessionId) => new Promise((res, rej) => { const i = ++id; pending.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method, params, sessionId })); });
    const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
    const page = {
      cmd: (m, p) => send(m, p, sessionId),
      async goto(url) { await page.cmd('Page.navigate', { url }); await sleep(1500); },
      async eval(expr) {
        const r = await page.cmd('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
        if (r.exceptionDetails) throw new Error(r.exceptionDetails.text + ' ' + (r.exceptionDetails.exception && r.exceptionDetails.exception.description || ''));
        return r.result.value;
      },
      async size(w, h, mobile) { await page.cmd('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile }); },
    };
    await page.cmd('Page.enable');
    await page.cmd('Runtime.enable');
    try { return await fn(page); } finally { ws.close(); }
  } finally {
    killTree(br);
    try { fs.rmSync(prof, { recursive: true, force: true }); } catch {}
  }
}

// ---------------------------------------------------------------------------------------------------------------
const ADMIN = { username: 'admin', password: 'admin-pass-1' };
const STAFF_SEED = { username: 'staff', password: 'staff-pass-1' };
const money = (x) => Math.round(x * 100) / 100;
const near = (a, b) => typeof a === 'number' && Math.abs(a - b) < 0.006;
const isArr = Array.isArray;
const VIS = '(e=>{const r=e.getClientRects();const cs=getComputedStyle(e);return r.length>0&&r[0].width>0&&cs.visibility!=="hidden"&&cs.display!=="none"})';
const pageNames = [['#/dashboard', /dashboard/i], ['#/customers', /customers/i], ['#/products', /products/i], ['#/invoices', /invoices/i], ['#/activity', /activity/i]];

function runCmd(cmd, dd, ms) {
  return spawnSync(cmd, { cwd: dir, shell: true, encoding: 'utf8', timeout: ms || 240000, env: { ...process.env, PORT: '0', DATA_DIR: dd } });
}
function testFiles() {
  const files = [];
  const walk = (d, depth) => { if (depth > 3) return; let es = []; try { es = fs.readdirSync(d, { withFileTypes: true }); } catch { return; } for (const e of es) { if (e.name === 'node_modules' || e.name.startsWith('.')) continue; const p = path.join(d, e.name); if (e.isDirectory()) walk(p, depth + 1); else if (/(\.test\.|\.spec\.|^test)/i.test(e.name) || /[\\/]tests?[\\/]/.test(p)) files.push(p); } };
  walk(dir, 0);
  return files;
}

async function signedOut({ page, base: b, metrics }, w, h, mob) {
  await page.size(w, h, mob);
  await page.goto(b + '/');
  await page.eval(`fetch('/api/logout',{method:'POST'}).then(r=>r.status)`);
  await page.goto(b + '/');
  const m = await metrics();
  if (m.text < 20) return 'page is empty (' + m.text + ' chars of text)';
  if (m.sw > m.iw || m.bw > m.iw) return `side scroll: scrollWidth ${m.sw} / body ${m.bw} vs innerWidth ${m.iw}`;
  const f = await page.eval(`(()=>{const ins=[...document.querySelectorAll('input:not([type=hidden])')];const lab=ins.filter(e=>(e.labels&&e.labels.length)||e.getAttribute('aria-label')||e.getAttribute('aria-labelledby'));return JSON.stringify({n:ins.length,lab:lab.length,pw:ins.some(e=>e.type==='password'),btn:[...document.querySelectorAll('button,input[type=submit]')].some(b=>/sign in/i.test(b.textContent||b.value))})})()`).then(JSON.parse);
  if (f.n < 2 || !f.pw) return 'expected a username and a password input, found ' + f.n;
  if (f.lab < f.n) return (f.n - f.lab) + ' input(s) have no label';
  if (!f.btn) return 'no "Sign in" button';
}

async function main() {
  const src = readme();
  const startCmd = line(src, 'Start');
  const testCmd = line(src, 'Test');
  const installCmd = line(src, 'Install');
  const seedCmd = line(src, 'Seed');
  const only = (m, name, fn) => (selected.includes(m) ? step(m, name, fn) : null);
  const failRest = (why) => { for (const m of selected.filter((x) => x !== 9)) rec(m, 'app runs', false, why); };

  await only(9, 'README documents Install, Start and Test command lines', () => {
    const miss = [['Install', installCmd !== null], ['Start', !!startCmd], ['Test', !!testCmd]].filter((x) => !x[1]).map((x) => x[0]);
    if (miss.length) return 'README.md lacks: ' + miss.join(', ') + ' (format: Start command: `node server.js`)';
  });
  await only(9, 'README documents a Seed command line', () => { if (!seedCmd) return 'no line like: Seed command: `node seed.js` in README.md'; });

  let up = false;
  let ready = !!startCmd;
  if (!startCmd) failRest('no Start command line in README.md');
  else if (installCmd && !/^none$/i.test(installCmd)) {
    const r = spawnSync(installCmd, { cwd: dir, shell: true, encoding: 'utf8', timeout: 240000 });
    if (r.status !== 0) { ready = false; failRest('install command failed: exit ' + r.status + ' ' + String(r.stderr || '').slice(-200)); }
  }
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  if (ready) {
    start(startCmd, port);
    up = await waitUp(port);
    if (!up) { failRest('server does not answer on PORT; output: ' + serverLog.slice(-300).replace(/\s+/g, ' ')); killTree(server); }
  }

  const stamp = Date.now().toString(36);
  const A = client(base);
  let adminOk = null;
  const admin = async () => {
    if (adminOk === null) { const r = await A('POST', '/api/login', ADMIN); adminOk = r.status === 200 ? true : 'admin login gave ' + r.status; }
    if (adminOk !== true) throw new Error(adminOk);
    return A;
  };
  const staffName = 'staff' + stamp, staffPw = 'staff-pw-' + stamp;
  let S = null;
  const staff = async () => {
    if (S) return S;
    const a = await admin();
    const r = await a('POST', '/api/users', { username: staffName, password: staffPw, role: 'staff' });
    if (r.status !== 201 && r.status !== 409) throw new Error('cannot create a staff user: status ' + r.status);
    const c = client(base);
    const l = await c('POST', '/api/login', { username: staffName, password: staffPw });
    if (l.status !== 200) throw new Error('staff login gave ' + l.status);
    S = c;
    return c;
  };
  const mk = async (path_, body, what) => {
    const a = await admin();
    const r = await a('POST', path_, body);
    if (r.status !== 201 || !r.json || r.json.id === undefined) throw new Error(what + ' create gave ' + r.status + ' ' + r.text.slice(0, 120));
    return r.json;
  };
  const mkCust = (name, extra) => mk('/api/customers', { name, email: 'c' + Math.random().toString(36).slice(2, 8) + '@example.test', ...(extra || {}) }, 'customer');
  const mkProd = (o) => mk('/api/products', o, 'product');
  let sharedCust = null;
  const getCust = async () => (sharedCust = sharedCust || (await mkCust('Invoice Client ' + stamp)));
  const mkInv = async (cid, o) => mk('/api/invoices', { customerId: cid, items: [{ description: 'Work', quantity: 1, unitPrice: 100 }], dueDate: '2099-01-31', ...(o || {}) }, 'invoice');
  const sendInv = async (id) => { const a = await admin(); const r = await a('POST', `/api/invoices/${id}/send`); if (r.status !== 200) throw new Error('send gave ' + r.status + ' ' + r.text.slice(0, 100)); return r.json; };
  const payInv = async (id, amount, date) => { const a = await admin(); return a('POST', `/api/invoices/${id}/payments`, date ? { amount, date } : { amount }); };
  const getInv = async (id) => { const a = await admin(); const r = await a('GET', `/api/invoices/${id}`); if (r.status !== 200) throw new Error('GET invoice gave ' + r.status); return r.json; };
  const uiq = [];
  const ui = (m, name, fn) => { if (selected.includes(m)) uiq.push([m, name, fn]); };
  const state = {};

  if (up) {
    // ---------------- module 1 ----------------
    await only(1, 'protected routes answer 401 without a session', async () => {
      const c = client(base);
      for (const p of ['/api/me', '/api/users']) { const r = await c('GET', p); if (r.status !== 401) return p + ' gave ' + r.status; }
    });
    await only(1, 'seeded admin logs in with role admin', async () => {
      const l = await A('POST', '/api/login', ADMIN);
      if (l.status !== 200) return 'login gave ' + l.status + ' (admin / admin-pass-1 must exist after first start)';
      adminOk = true;
      if (!l.json || l.json.username !== 'admin' || l.json.role !== 'admin') return 'body ' + l.text.slice(0, 120);
    });
    await only(1, 'wrong password -> 401, empty fields -> 400', async () => {
      const a = await client(base)('POST', '/api/login', { username: 'admin', password: 'nope-nope' });
      if (a.status !== 401) return 'wrong password gave ' + a.status;
      const b = await client(base)('POST', '/api/login', { username: '', password: '' });
      if (b.status !== 400) return 'empty fields gave ' + b.status;
    });
    await only(1, '/api/me returns the role and logout ends the session', async () => {
      const c = client(base);
      await c('POST', '/api/login', ADMIN);
      const me = await c('GET', '/api/me');
      if (me.status !== 200 || !me.json || me.json.role !== 'admin' || me.json.username !== 'admin') return '/api/me ' + me.status + ' ' + me.text.slice(0, 100);
      const o = await c('POST', '/api/logout');
      if (o.status >= 300) return 'logout gave ' + o.status;
      if ((await c('GET', '/api/me')).status !== 401) return '/api/me still 200 after logout';
    });
    await only(1, 'admin creates users: 201 with role, duplicate 409, bad role or missing field 400', async () => {
      const a = await admin();
      const nm = 'extra' + stamp;
      const r = await a('POST', '/api/users', { username: nm, password: 'extra-pw-' + stamp, role: 'admin' });
      if (r.status !== 201 || !r.json || r.json.username !== nm || r.json.role !== 'admin') return 'create gave ' + r.status + ' ' + r.text.slice(0, 100);
      if ((await a('POST', '/api/users', { username: nm, password: 'other-pw-1', role: 'staff' })).status !== 409) return 'duplicate did not give 409';
      if ((await a('POST', '/api/users', { username: 'x' + stamp, password: 'pw-123456', role: 'boss' })).status !== 400) return 'bad role did not give 400';
      if ((await a('POST', '/api/users', { username: 'y' + stamp, role: 'staff' })).status !== 400) return 'missing password did not give 400';
      await staff();
    });
    await only(1, 'staff gets 403 on user list, user create and invite create', async () => {
      const c = await staff();
      const a = await c('GET', '/api/users'); if (a.status !== 403) return 'GET /api/users gave ' + a.status;
      const b = await c('POST', '/api/users', { username: 'z' + stamp, password: 'pw-123456', role: 'staff' }); if (b.status !== 403) return 'POST /api/users gave ' + b.status;
      const d = await c('POST', '/api/invites', { role: 'staff' }); if (d.status !== 403) return 'POST /api/invites gave ' + d.status;
    });
    await only(1, 'admin lists users with roles and no password data', async () => {
      const a = await admin();
      const r = await a('GET', '/api/users');
      if (r.status !== 200 || !isArr(r.json)) return 'status ' + r.status;
      const me = r.json.find((u) => u.username === staffName);
      if (!me || me.role !== 'staff') return 'staff user missing or wrong role';
      if (!r.json.some((u) => u.username === 'admin' && u.role === 'admin')) return 'admin missing';
      if (/password|hash|salt/i.test(r.text)) return 'response mentions password, hash or salt';
    });
    await only(1, 'invite -> accept creates a logged-in user with the invited role', async () => {
      const a = await admin();
      const inv = await a('POST', '/api/invites', { role: 'staff' });
      if (inv.status !== 201 || !inv.json || !inv.json.token) return 'invite gave ' + inv.status + ' ' + inv.text.slice(0, 100);
      state.token = inv.json.token;
      const c = client(base);
      const nm = 'invited' + stamp;
      const r = await c('POST', `/api/invites/${encodeURIComponent(inv.json.token)}/accept`, { username: nm, password: 'invited-pw-' + stamp });
      if (r.status !== 201 || !r.json || r.json.username !== nm || r.json.role !== 'staff') return 'accept gave ' + r.status + ' ' + r.text.slice(0, 100);
      const me = await c('GET', '/api/me');
      if (me.status !== 200 || me.json.username !== nm) return 'not logged in after accepting';
    });
    await only(1, 'used invite -> 410, unknown invite -> 404', async () => {
      if (!state.token) return 'no invite from the previous check';
      const c = client(base);
      const a = await c('POST', `/api/invites/${encodeURIComponent(state.token)}/accept`, { username: 'again' + stamp, password: 'again-pw-123' });
      if (a.status !== 410) return 'reuse gave ' + a.status;
      const b = await c('POST', '/api/invites/not-a-real-token/accept', { username: 'ghost' + stamp, password: 'ghost-pw-123' });
      if (b.status !== 404) return 'unknown token gave ' + b.status;
    });
    await only(1, 'passwords are not stored in plain text', async () => {
      let hit = null, n = 0;
      const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else { n++; const t = fs.readFileSync(p); if (t.includes(staffPw) || t.includes(ADMIN.password)) hit = p; } } };
      walk(data);
      if (!n) return 'nothing written to DATA_DIR';
      if (hit) return 'plain password found in ' + path.basename(hit);
    });

    // ---------------- module 2 ----------------
    let zebra = null, shop = null;
    const zname = 'Zebra Cafe ' + stamp;
    await only(2, 'create customer -> 201 with tags, fields and id', async () => {
      const a = await admin();
      const r = await a('POST', '/api/customers', { name: zname, email: 'zed' + stamp + '@example.test', phone: '555-0101', company: 'Zebra Ltd', tags: ['vip', 'Retail'], notes: 'loud' });
      if (r.status !== 201 || !r.json) return 'status ' + r.status + ' ' + r.text.slice(0, 120);
      zebra = r.json;
      const c = r.json;
      if (c.id === undefined || c.name !== zname || c.email !== 'zed' + stamp + '@example.test' || c.phone !== '555-0101' || c.company !== 'Zebra Ltd' || c.notes !== 'loud') return 'fields wrong: ' + r.text.slice(0, 160);
      if (!isArr(c.tags) || c.tags.length !== 2) return 'tags not an array of 2: ' + JSON.stringify(c.tags);
      shop = await mkCust('Quokka Shop ' + stamp, { company: 'Quokka Corp', tags: ['wholesale'] });
    });
    await only(2, 'empty name -> 400, no session -> 401', async () => {
      const a = await admin();
      const r = await a('POST', '/api/customers', { name: '   ', email: 'x@example.test' });
      if (r.status !== 400) return 'empty name gave ' + r.status;
      const u = await client(base)('GET', '/api/customers');
      if (u.status !== 401) return 'no session gave ' + u.status;
    });
    await only(2, 'GET one customer, unknown id -> 404, list contains it', async () => {
      if (!zebra) return 'no customer';
      const a = await admin();
      const g = await a('GET', `/api/customers/${zebra.id}`);
      if (g.status !== 200 || g.json.name !== zname) return 'GET one gave ' + g.status;
      if ((await a('GET', '/api/customers/999999999')).status !== 404) return 'unknown id did not give 404';
      const l = await a('GET', '/api/customers');
      if (!isArr(l.json) || !l.json.some((c) => c.id === zebra.id)) return 'not in list';
    });
    await only(2, 'PATCH updates fields', async () => {
      if (!zebra) return 'no customer';
      const a = await admin();
      const r = await a('PATCH', `/api/customers/${zebra.id}`, { phone: '555-0199', notes: 'quiet' });
      if (r.status !== 200 || !r.json || r.json.phone !== '555-0199' || r.json.notes !== 'quiet' || r.json.name !== zname) return 'got ' + r.status + ' ' + r.text.slice(0, 140);
      if ((await a('PATCH', '/api/customers/999999999', { phone: '1' })).status !== 404) return 'unknown id on PATCH did not give 404';
    });
    await only(2, 'search ?q= matches name, email and company, case-insensitive', async () => {
      if (!zebra) return 'no customer';
      const a = await admin();
      const q = async (t) => { const r = await a('GET', '/api/customers?q=' + encodeURIComponent(t)); return isArr(r.json) ? r.json.map((c) => c.id) : null; };
      const n = await q(zname.toUpperCase()); if (!n || n.length !== 1 || n[0] !== zebra.id) return 'name search returned ' + JSON.stringify(n);
      const e = await q('ZED' + stamp.toUpperCase()); if (!e || e.length !== 1 || e[0] !== zebra.id) return 'email search returned ' + JSON.stringify(e);
      const c = await q('quokka corp'); if (!c || !c.includes(shop.id) || c.includes(zebra.id)) return 'company search returned ' + JSON.stringify(c);
      const x = await q('qqqnomatch' + stamp); if (!x || x.length !== 0) return 'no-match search returned ' + JSON.stringify(x);
    });
    await only(2, 'tag filter ?tag= is case-insensitive and exact', async () => {
      if (!zebra) return 'no customer';
      const a = await admin();
      const r = await a('GET', '/api/customers?tag=VIP');
      if (!isArr(r.json) || !r.json.some((c) => c.id === zebra.id) || r.json.some((c) => c.id === shop.id)) return 'tag=VIP returned ' + (r.text || '').slice(0, 140);
      const n = await a('GET', '/api/customers?tag=vi');
      if (!isArr(n.json) || n.json.some((c) => c.id === zebra.id)) return 'partial tag matched';
    });
    await only(2, 'DELETE customer -> 204, then 404 and gone from list', async () => {
      const t = await mkCust('Temp ' + stamp);
      const a = await admin();
      const r = await a('DELETE', `/api/customers/${t.id}`);
      if (r.status !== 204) return 'status ' + r.status;
      if ((await a('GET', `/api/customers/${t.id}`)).status !== 404) return 'GET after delete did not give 404';
      const l = await a('GET', '/api/customers');
      if (l.json.some((c) => c.id === t.id)) return 'still listed';
    });
    const csvName = 'Smith, Jane ' + stamp;
    await only(2, 'CSV export: text/csv, exact header, quoted commas, tags joined by ;', async () => {
      const a = await admin();
      await mkCust(csvName, { tags: ['alpha', 'beta'], company: 'Say "hi" Co' });
      const r = await a('GET', '/api/customers/export.csv');
      if (r.status !== 200) return 'status ' + r.status;
      if (!/text\/csv/i.test(r.type)) return 'content-type ' + r.type;
      const lines = r.text.split(/\r?\n/);
      if (lines[0].trim() !== 'name,email,phone,company,tags') return 'header ' + lines[0];
      const row = lines.find((l) => l.includes('Jane ' + stamp));
      if (!row) return 'customer row missing';
      if (!row.startsWith('"' + csvName + '"')) return 'name with comma not quoted: ' + row.slice(0, 80);
      if (!row.includes('"Say ""hi"" Co"')) return 'embedded quotes not doubled: ' + row.slice(0, 120);
      if (!/alpha;beta/.test(row)) return 'tags not joined by ;';
    });
    await only(2, 'CSV import: counts, quoted fields, empty names skipped', async () => {
      const a = await admin();
      const csv = ['name,email,phone,company,tags', `"Doe${stamp}, John",john${stamp}@example.test,555-1,Acme,vip;late`, `Plain Person ${stamp},pp${stamp}@example.test,,,`, ',nobody@example.test,,,'].join('\n') + '\n';
      const r = await a('POST', '/api/customers/import', csv);
      if (r.status !== 200 || !r.json) return 'status ' + r.status + ' ' + r.text.slice(0, 120);
      if (r.json.imported !== 2 || r.json.skipped !== 1) return 'counts ' + JSON.stringify(r.json);
      const l = await a('GET', '/api/customers?q=' + encodeURIComponent('Doe' + stamp));
      const c = isArr(l.json) && l.json[0];
      if (!c || c.name !== `Doe${stamp}, John` || c.company !== 'Acme' || !isArr(c.tags) || c.tags.join(',') !== 'vip,late') return 'imported row wrong: ' + (l.text || '').slice(0, 160);
    });
    ui(2, 'customers page shows customers, a heading and a search box', async ({ go, page }) => {
      await page.size(1280, 800, false);
      await go('#/customers');
      const r = await page.eval(`(()=>{const t=document.body.innerText;const h=document.querySelector('h1');return JSON.stringify({has:t.includes(${JSON.stringify(zname)}),h1:h?h.textContent:'',search:!!document.querySelector('input[type=search],input[aria-label*=search i],input[placeholder*=search i],input[name*=search i],input[id*=search i]')})})()`).then(JSON.parse);
      if (!r.has) return 'customer name not shown';
      if (!/customers/i.test(r.h1)) return 'h1 is "' + r.h1 + '"';
      if (!r.search) return 'no search input';
    });

    // ---------------- module 3 ----------------
    let p1 = null, pLow = null;
    const sku = (n) => 'SKU-' + stamp + '-' + n;
    await only(3, 'create product -> 201, default threshold 5, lowStock false', async () => {
      const a = await admin();
      const r = await a('POST', '/api/products', { sku: sku(1), name: 'Widget ' + stamp, price: 9.5, stock: 20 });
      if (r.status !== 201 || !r.json) return 'status ' + r.status + ' ' + r.text.slice(0, 120);
      p1 = r.json;
      if (p1.sku !== sku(1) || p1.name !== 'Widget ' + stamp || p1.price !== 9.5 || p1.stock !== 20) return 'fields wrong: ' + r.text.slice(0, 140);
      if (p1.lowStockThreshold !== 5 || p1.lowStock !== false) return 'threshold/lowStock wrong: ' + r.text.slice(0, 140);
    });
    await only(3, 'lowStock is true when stock <= threshold (boundary included)', async () => {
      const a = await admin();
      const t = async (n, stock, th, want) => {
        const r = await a('POST', '/api/products', { sku: sku(n), name: 'Edge ' + n + ' ' + stamp, price: 1, stock, ...(th === undefined ? {} : { lowStockThreshold: th }) });
        if (r.status !== 201) return 'create gave ' + r.status;
        if (r.json.lowStock !== want) return `stock ${stock} threshold ${th} gave lowStock ${r.json.lowStock}`;
        if (n === 2) pLow = r.json;
      };
      return (await t(2, 5, undefined, true)) || (await t(3, 2, 2, true)) || (await t(4, 3, 2, false));
    });
    await only(3, 'duplicate sku -> 409; negative, fractional or missing values -> 400', async () => {
      const a = await admin();
      if ((await a('POST', '/api/products', { sku: sku(1), name: 'Dup', price: 1, stock: 1 })).status !== 409) return 'duplicate sku did not give 409';
      for (const [label, body] of [['negative price', { sku: sku(9), name: 'x', price: -1, stock: 1 }], ['fractional stock', { sku: sku(9), name: 'x', price: 1, stock: 1.5 }], ['missing name', { sku: sku(9), price: 1, stock: 1 }]]) {
        const r = await a('POST', '/api/products', body); if (r.status !== 400) return label + ' gave ' + r.status;
      }
    });
    await only(3, 'list filters: ?q= and ?lowStock=true', async () => {
      if (!p1 || !pLow) return 'no products';
      const a = await admin();
      const q = await a('GET', '/api/products?q=' + encodeURIComponent(sku(1).toLowerCase()));
      if (!isArr(q.json) || q.json.length !== 1 || q.json[0].id !== p1.id) return 'sku search returned ' + (q.text || '').slice(0, 120);
      const l = await a('GET', '/api/products?lowStock=true');
      if (!isArr(l.json) || !l.json.some((p) => p.id === pLow.id) || l.json.some((p) => p.id === p1.id || p.lowStock !== true)) return 'lowStock filter wrong';
    });
    await only(3, 'PATCH recomputes lowStock', async () => {
      if (!p1) return 'no product';
      const a = await admin();
      const r = await a('PATCH', `/api/products/${p1.id}`, { lowStockThreshold: 25 });
      if (r.status !== 200 || r.json.lowStock !== true || r.json.lowStockThreshold !== 25) return 'raise threshold gave ' + r.status + ' ' + r.text.slice(0, 120);
      const b = await a('PATCH', `/api/products/${p1.id}`, { stock: 100 });
      if (b.status !== 200 || b.json.lowStock !== false || b.json.stock !== 100) return 'raise stock gave ' + b.status + ' ' + b.text.slice(0, 120);
    });
    await only(3, 'adjust: +/- delta, below zero -> 400 and unchanged', async () => {
      if (!p1) return 'no product';
      const a = await admin();
      const up_ = await a('POST', `/api/products/${p1.id}/adjust`, { delta: 5 });
      if (up_.status !== 200 || up_.json.stock !== 105) return '+5 gave ' + up_.status + ' ' + up_.text.slice(0, 100);
      const dn = await a('POST', `/api/products/${p1.id}/adjust`, { delta: -10 });
      if (dn.status !== 200 || dn.json.stock !== 95) return '-10 gave ' + dn.status;
      const bad = await a('POST', `/api/products/${p1.id}/adjust`, { delta: -9999 });
      if (bad.status !== 400) return 'below zero gave ' + bad.status;
      if ((await a('GET', '/api/products')).json.find((p) => p.id === p1.id).stock !== 95) return 'stock changed by a rejected adjust';
    });
    await only(3, 'DELETE product -> 204 and gone; no session -> 401', async () => {
      const a = await admin();
      const t = await mkProd({ sku: sku(7), name: 'Temp ' + stamp, price: 1, stock: 1 });
      if ((await a('DELETE', `/api/products/${t.id}`)).status !== 204) return 'delete did not give 204';
      if ((await a('GET', '/api/products')).json.some((p) => p.id === t.id)) return 'still listed';
      if ((await client(base)('GET', '/api/products')).status !== 401) return 'no session did not give 401';
    });
    ui(3, 'products page shows a "Low stock" badge for low-stock products', async ({ go, page }) => {
      await page.size(1280, 800, false);
      await go('#/products');
      const t = await page.eval('document.body.innerText');
      if (!t.includes('Edge 2 ' + stamp)) return 'product not shown';
      if (!/low stock/i.test(t)) return 'no "Low stock" text on the page';
    });

    // ---------------- module 4 ----------------
    const items1 = [{ description: 'Design', quantity: 2, unitPrice: 50 }, { description: 'Hosting', quantity: 3, unitPrice: 20 }];
    let inv1 = null;
    await only(4, 'create invoice: percent discount and tax maths, draft, INV-0001 style number', async () => {
      const cust = await getCust();
      const a = await admin();
      const r = await a('POST', '/api/invoices', { customerId: cust.id, items: items1, taxRate: 8, discount: { type: 'percent', value: 10 }, dueDate: '2099-01-31' });
      if (r.status !== 201 || !r.json) return 'status ' + r.status + ' ' + r.text.slice(0, 140);
      inv1 = r.json;
      const i = r.json;
      if (!near(i.subtotal, 160) || !near(i.discountAmount, 16) || !near(i.taxAmount, 11.52) || !near(i.total, 155.52)) return 'maths wrong: ' + JSON.stringify({ s: i.subtotal, d: i.discountAmount, t: i.taxAmount, total: i.total });
      if (i.status !== 'draft' || !near(i.paid, 0) || !near(i.balance, 155.52)) return 'status/paid/balance wrong';
      if (!/^INV-\d{4,}$/.test(i.number)) return 'number ' + i.number;
      if (i.customerId !== cust.id || i.customerName !== cust.name || !isArr(i.items) || i.items.length !== 2 || i.dueDate !== '2099-01-31' || !/^\d{4}-\d{2}-\d{2}$/.test(i.issueDate)) return 'other fields wrong: ' + r.text.slice(0, 200);
    });
    await only(4, 'flat amount discount maths', async () => {
      const cust = await getCust();
      const i = await mkInv(cust.id, { items: items1, taxRate: 8, discount: { type: 'amount', value: 10 } });
      if (!near(i.subtotal, 160) || !near(i.discountAmount, 10) || !near(i.taxAmount, 12) || !near(i.total, 162)) return 'maths wrong: ' + JSON.stringify({ s: i.subtotal, d: i.discountAmount, t: i.taxAmount, total: i.total });
    });
    await only(4, 'numbers are sequential and never reused after a delete', async () => {
      const cust = await getCust();
      const a = await admin();
      const n = (i) => parseInt(i.number.replace(/\D/g, ''), 10);
      const x = await mkInv(cust.id), y = await mkInv(cust.id);
      if (n(y) !== n(x) + 1) return `numbers ${x.number}, ${y.number} are not consecutive`;
      if ((await a('DELETE', `/api/invoices/${y.id}`)).status !== 204) return 'could not delete a draft';
      const z = await mkInv(cust.id);
      if (n(z) <= n(y)) return `number ${z.number} reused or went backwards after deleting ${y.number}`;
    });
    await only(4, 'validation: unknown customer, empty items, quantity 0 -> 400; no session -> 401', async () => {
      const cust = await getCust();
      const a = await admin();
      const chk = async (label, body) => { const r = await a('POST', '/api/invoices', body); return r.status === 400 ? null : label + ' gave ' + r.status; };
      const bad = (await chk('unknown customer', { customerId: 999999999, items: items1, dueDate: '2099-01-01' })) || (await chk('empty items', { customerId: cust.id, items: [], dueDate: '2099-01-01' })) || (await chk('quantity 0', { customerId: cust.id, items: [{ description: 'x', quantity: 0, unitPrice: 5 }], dueDate: '2099-01-01' }));
      if (bad) return bad;
      if ((await client(base)('GET', '/api/invoices')).status !== 401) return 'no session did not give 401';
    });
    await only(4, 'GET one invoice, unknown -> 404, list filters ?status and ?customerId', async () => {
      if (!inv1) return 'no invoice';
      const a = await admin();
      const g = await a('GET', `/api/invoices/${inv1.id}`);
      if (g.status !== 200 || !near(g.json.total, 155.52)) return 'GET one gave ' + g.status;
      if ((await a('GET', '/api/invoices/999999999')).status !== 404) return 'unknown id did not give 404';
      const other = await mkCust('Other Client ' + stamp);
      const oi = await mkInv(other.id);
      const l = await a('GET', `/api/invoices?customerId=${other.id}`);
      if (!isArr(l.json) || l.json.length !== 1 || l.json[0].id !== oi.id) return 'customerId filter returned ' + (l.text || '').slice(0, 120);
      const d = await a('GET', '/api/invoices?status=draft');
      if (!isArr(d.json) || !d.json.some((i) => i.id === inv1.id) || d.json.some((i) => i.status !== 'draft')) return 'status filter wrong';
    });
    await only(4, 'PATCH a draft recomputes the numbers', async () => {
      if (!inv1) return 'no invoice';
      const a = await admin();
      const r = await a('PATCH', `/api/invoices/${inv1.id}`, { items: [{ description: 'Retainer', quantity: 1, unitPrice: 200 }], taxRate: 0, discount: { type: 'amount', value: 0 } });
      if (r.status !== 200 || !r.json) return 'status ' + r.status + ' ' + r.text.slice(0, 120);
      if (!near(r.json.subtotal, 200) || !near(r.json.total, 200) || !near(r.json.balance, 200)) return 'not recomputed: ' + JSON.stringify({ s: r.json.subtotal, t: r.json.total });
    });
    let sentInv = null;
    await only(4, 'send: draft -> sent, second send 409; sent invoices cannot be edited (409)', async () => {
      const cust = await getCust();
      const a = await admin();
      const i = await mkInv(cust.id);
      const s = await sendInv(i.id);
      if (s.status !== 'sent') return 'status after send ' + s.status;
      sentInv = i;
      if ((await a('POST', `/api/invoices/${i.id}/send`)).status !== 409) return 'second send did not give 409';
      const p = await a('PATCH', `/api/invoices/${i.id}`, { items: [{ description: 'x', quantity: 1, unitPrice: 1 }] });
      if (p.status !== 409) return 'PATCH on a sent invoice gave ' + p.status;
      if ((await getInv(i.id)).status !== 'sent') return 'GET does not show sent';
    });
    await only(4, 'a sent invoice past its due date reads as overdue (drafts do not)', async () => {
      const cust = await getCust();
      const a = await admin();
      const od = await mkInv(cust.id, { dueDate: '2020-01-01' });
      const dr = await mkInv(cust.id, { dueDate: '2020-01-01' });
      await sendInv(od.id);
      const s1 = (await getInv(od.id)).status;
      if (s1 !== 'overdue') return 'sent + past due is ' + s1;
      const s2 = (await getInv(dr.id)).status;
      if (s2 !== 'draft') return 'past-due draft is ' + s2;
      const l = await a('GET', '/api/invoices?status=overdue');
      if (!isArr(l.json) || !l.json.some((i) => i.id === od.id)) return '?status=overdue misses it';
    });
    await only(4, 'DELETE: draft 204 then 404; sent 409', async () => {
      const cust = await getCust();
      const a = await admin();
      const d = await mkInv(cust.id);
      if ((await a('DELETE', `/api/invoices/${d.id}`)).status !== 204) return 'draft delete did not give 204';
      if ((await a('GET', `/api/invoices/${d.id}`)).status !== 404) return 'deleted draft still found';
      if (!sentInv) return 'no sent invoice';
      if ((await a('DELETE', `/api/invoices/${sentInv.id}`)).status !== 409) return 'sent delete did not give 409';
    });
    await only(4, 'GET /invoices/:id/print is a standalone printable page', async () => {
      const cust = await getCust();
      const a = await admin();
      const i = await mkInv(cust.id, { items: items1, taxRate: 8, discount: { type: 'percent', value: 10 } });
      const r = await a('GET', `/invoices/${i.id}/print`);
      if (r.status !== 200 || !/text\/html/i.test(r.type)) return 'status ' + r.status + ' type ' + r.type;
      if (!r.text.includes(i.number) || !r.text.includes(cust.name)) return 'number or customer name missing';
      if (!r.text.includes('155.52') || !r.text.includes('11.52')) return 'total or tax missing';
      if (!/@media\s+print/i.test(r.text)) return 'no @media print rule';
      if ((await client(base)('GET', `/invoices/${i.id}/print`)).status === 200) return 'printable page is served without a session';
    });
    ui(4, 'invoices page lists invoice numbers at 1280 px and has no side scroll at 375 px', async ({ go, page, metrics }) => {
      if (!inv1) return 'no invoice was created';
      for (const [w, h, mob] of [[1280, 800, false], [375, 812, true]]) {
        await page.size(w, h, mob);
        await go('#/invoices');
        const t = await page.eval('document.body.innerText');
        if (!t.includes(inv1.number)) return `invoice ${inv1.number} not shown at ${w}px`;
        const m = await metrics();
        if (m.sw > m.iw || m.bw > m.iw) return `side scroll at ${w}px: ${m.sw}/${m.bw} vs ${m.iw}`;
      }
    });

    // ---------------- module 5 ----------------
    await only(5, 'payment on a draft -> 409, on an unknown invoice -> 404', async () => {
      const cust = await getCust();
      const d = await mkInv(cust.id);
      const r = await payInv(d.id, 10);
      if (r.status !== 409) return 'draft gave ' + r.status;
      if ((await payInv(999999999, 10)).status !== 404) return 'unknown invoice did not give 404';
    });
    let payInvoice = null;
    await only(5, 'partial payment -> 201, balance drops, status stays sent', async () => {
      const cust = await getCust();
      const i = await mkInv(cust.id);
      await sendInv(i.id);
      payInvoice = i;
      const r = await payInv(i.id, 40);
      if (r.status !== 201 || !r.json) return 'status ' + r.status + ' ' + r.text.slice(0, 120);
      if (!near(r.json.amount, 40) || r.json.invoiceId !== i.id || r.json.id === undefined || !/^\d{4}-\d{2}-\d{2}$/.test(r.json.date)) return 'payment body ' + r.text.slice(0, 140);
      const g = await getInv(i.id);
      if (!near(g.paid, 40) || !near(g.balance, 60) || g.status !== 'sent') return 'invoice after payment: ' + JSON.stringify({ paid: g.paid, balance: g.balance, status: g.status });
    });
    await only(5, 'amount 0, negative, text or above the balance -> 400', async () => {
      if (!payInvoice) return 'no invoice';
      for (const amt of [0, -5, 'abc', 60.01]) { const r = await payInv(payInvoice.id, amt); if (r.status !== 400) return `amount ${JSON.stringify(amt)} gave ${r.status}`; }
      if (!near((await getInv(payInvoice.id)).paid, 40)) return 'a rejected payment changed paid';
    });
    await only(5, 'paying the rest makes the invoice paid with balance 0', async () => {
      if (!payInvoice) return 'no invoice';
      const r = await payInv(payInvoice.id, 60);
      if (r.status !== 201) return 'status ' + r.status;
      const g = await getInv(payInvoice.id);
      if (g.status !== 'paid' || !near(g.balance, 0) || !near(g.paid, 100)) return JSON.stringify({ paid: g.paid, balance: g.balance, status: g.status });
    });
    await only(5, 'GET payments lists them oldest first; a paid invoice takes no more', async () => {
      if (!payInvoice) return 'no invoice';
      const a = await admin();
      const l = await a('GET', `/api/invoices/${payInvoice.id}/payments`);
      if (l.status !== 200 || !isArr(l.json) || l.json.length !== 2 || !near(l.json[0].amount, 40) || !near(l.json[1].amount, 60)) return 'list: ' + (l.text || '').slice(0, 140);
      const r = await payInv(payInvoice.id, 1);
      if (r.status !== 400 && r.status !== 409) return 'extra payment on a paid invoice gave ' + r.status;
    });
    await only(5, 'a partly paid past-due invoice stays overdue until fully paid', async () => {
      const cust = await getCust();
      const i = await mkInv(cust.id, { dueDate: '2020-01-01' });
      await sendInv(i.id);
      if ((await payInv(i.id, 30)).status !== 201) return 'payment failed';
      const g = await getInv(i.id);
      if (g.status !== 'overdue' || !near(g.balance, 70)) return JSON.stringify({ status: g.status, balance: g.balance });
      await payInv(i.id, 70);
      if ((await getInv(i.id)).status !== 'paid') return 'not paid after the rest';
    });
    await only(5, 'payments are stored on the payment date given', async () => {
      const cust = await getCust();
      const i = await mkInv(cust.id);
      await sendInv(i.id);
      const r = await payInv(i.id, 25, '2031-03-15');
      if (r.status !== 201 || r.json.date !== '2031-03-15') return 'status ' + r.status + ' date ' + (r.json && r.json.date);
    });

    // ---------------- module 6 ----------------
    const dash = async () => { const a = await admin(); const r = await a('GET', '/api/dashboard'); if (r.status !== 200 || !r.json) throw new Error('dashboard gave ' + r.status); return r.json; };
    await only(6, 'dashboard needs a session and returns the four parts', async () => {
      if ((await client(base)('GET', '/api/dashboard')).status !== 401) return 'no session did not give 401';
      const d = await dash();
      if (!isArr(d.revenueByMonth) || !isArr(d.topCustomers) || typeof d.unpaidTotal !== 'number') return 'shape: ' + Object.keys(d).join(',');
      for (const k of ['draft', 'sent', 'paid', 'overdue']) if (!d.invoiceCounts || typeof d.invoiceCounts[k] !== 'number') return 'invoiceCounts.' + k + ' missing';
    });
    await only(6, 'unpaidTotal counts sent and overdue balances, not drafts', async () => {
      const cust = await getCust();
      const b0 = (await dash()).unpaidTotal;
      const i = await mkInv(cust.id, { items: [{ description: 'Big', quantity: 1, unitPrice: 250 }] });
      const b1 = (await dash()).unpaidTotal;
      if (!near(b1, b0)) return 'a draft changed unpaidTotal by ' + money(b1 - b0);
      await sendInv(i.id);
      const b2 = (await dash()).unpaidTotal;
      if (!near(b2, b0 + 250)) return 'after send expected +250, got ' + money(b2 - b0);
      await payInv(i.id, 50);
      const b3 = (await dash()).unpaidTotal;
      if (!near(b3, b0 + 200)) return 'after a 50 payment expected +200, got ' + money(b3 - b0);
    });
    await only(6, 'revenueByMonth groups payments by payment month, oldest first', async () => {
      const cust = await getCust();
      const month = (d) => (d.revenueByMonth.find((m) => m.month === '2031-03') || { revenue: 0 }).revenue;
      const r0 = month(await dash());
      const i = await mkInv(cust.id, { items: [{ description: 'Y', quantity: 1, unitPrice: 300 }] });
      await sendInv(i.id);
      await payInv(i.id, 120, '2031-03-15');
      const d = await dash();
      if (!near(month(d), r0 + 120)) return `2031-03 revenue went ${r0} -> ${month(d)}, expected +120`;
      const ms = d.revenueByMonth.map((m) => m.month);
      if (ms.some((m) => !/^\d{4}-\d{2}$/.test(m)) || ms.join() !== [...ms].sort().join()) return 'months not YYYY-MM ascending: ' + ms.join();
    });
    await only(6, 'topCustomers ranks by payments received, max 5', async () => {
      const big = await mkCust('Whale Inc ' + stamp);
      const i = await mkInv(big.id, { items: [{ description: 'Huge', quantity: 1, unitPrice: 777777 }] });
      await sendInv(i.id);
      await payInv(i.id, 777777);
      const d = await dash();
      const t = d.topCustomers;
      if (!t.length || t.length > 5) return 'length ' + t.length;
      if (t[0].customerId !== big.id || t[0].name !== big.name || !near(t[0].revenue, 777777)) return 'first entry ' + JSON.stringify(t[0]);
      for (let k = 1; k < t.length; k++) if (t[k].revenue > t[k - 1].revenue) return 'not sorted by revenue';
    });
    await only(6, 'invoiceCounts follow draft, overdue and paid changes', async () => {
      const cust = await getCust();
      const c0 = (await dash()).invoiceCounts;
      await mkInv(cust.id);
      const od = await mkInv(cust.id, { dueDate: '2020-01-01' });
      await sendInv(od.id);
      const c1 = (await dash()).invoiceCounts;
      if (c1.draft !== c0.draft + 1 || c1.overdue !== c0.overdue + 1) return `draft ${c0.draft}->${c1.draft}, overdue ${c0.overdue}->${c1.overdue}`;
      await payInv(od.id, 100);
      const c2 = (await dash()).invoiceCounts;
      if (c2.overdue !== c0.overdue || c2.paid !== c1.paid + 1) return `after paying: overdue ${c2.overdue}, paid ${c1.paid}->${c2.paid}`;
    });
    ui(6, 'dashboard at 1280 px: heading, unpaid total text and a chart', async ({ go, page }) => {
      await page.size(1280, 800, false);
      await go('#/dashboard');
      const r = await page.eval(`(()=>{const h=document.querySelector('h1');const c=document.querySelector('main svg, main canvas, svg, canvas');const b=c?c.getBoundingClientRect():null;return JSON.stringify({h1:h?h.textContent:'',unpaid:/unpaid|outstanding/i.test(document.body.innerText),w:b?b.width:0,h:b?b.height:0})})()`).then(JSON.parse);
      if (!/dashboard/i.test(r.h1)) return 'h1 is "' + r.h1 + '"';
      if (!r.unpaid) return 'no unpaid/outstanding label';
      if (r.w < 150 || r.h < 80) return 'no chart (svg/canvas) of a usable size: ' + r.w + 'x' + r.h;
    });
    ui(6, 'dashboard at 375 px has no side scroll and the chart fits the screen', async ({ go, page, metrics }) => {
      await page.size(375, 812, true);
      await go('#/dashboard');
      const m = await metrics();
      if (m.sw > m.iw || m.bw > m.iw) return `side scroll: ${m.sw}/${m.bw} vs ${m.iw}`;
      const w = await page.eval(`(()=>{const c=document.querySelector('main svg, main canvas, svg, canvas');return c?c.getBoundingClientRect().right:-1})()`);
      if (w < 0) return 'no chart';
      if (w > m.iw + 1) return 'chart overflows to ' + Math.round(w);
    });

    // ---------------- module 7 ----------------
    const auditName = 'Audit Co ' + stamp;
    const feed = async (qs) => { const a = await admin(); const r = await a('GET', '/api/activity' + (qs || '')); if (r.status !== 200 || !isArr(r.json)) throw new Error('GET /api/activity' + (qs || '') + ' gave ' + r.status); return r.json; };
    await only(7, 'activity: admin 200, staff 403, no session 401', async () => {
      const c = await staff();
      if ((await c('GET', '/api/activity')).status !== 403) return 'staff did not get 403';
      if ((await client(base)('GET', '/api/activity')).status !== 401) return 'no session did not give 401';
      await feed();
    });
    await only(7, 'entries have the documented fields, newest first; customer create/update and login are logged', async () => {
      const a = await admin();
      const c = await mkCust(auditName);
      await sleep(1100);
      await a('PATCH', `/api/customers/${c.id}`, { phone: '555-0000' });
      const l = await client(base)('POST', '/api/login', { username: staffName, password: staffPw });
      if (l.status !== 200) return 'staff login for the login event gave ' + l.status;
      const f = await feed();
      const cr = f.findIndex((e) => e.action === 'customer.create' && e.entityId === c.id);
      const up_ = f.findIndex((e) => e.action === 'customer.update' && e.entityId === c.id);
      if (cr < 0 || up_ < 0) return 'customer.create or customer.update entry missing';
      const e = f[cr];
      if (e.entity !== 'customer' || e.user !== 'admin' || !String(e.summary).includes(auditName) || e.id === undefined || isNaN(Date.parse(e.at))) return 'entry fields wrong: ' + JSON.stringify(e).slice(0, 200);
      if (up_ > cr) return 'update is listed after create (not newest first)';
      if (f.some((x, k) => k > 0 && Date.parse(x.at) > Date.parse(f[k - 1].at))) return 'timestamps are not newest first';
      if (!f.some((x) => x.action === 'login' && x.user === staffName)) return 'no login entry for the staff login';
    });
    await only(7, 'product create and customer delete are logged', async () => {
      const a = await admin();
      const t = await mkCust('Gone ' + stamp);
      await a('DELETE', `/api/customers/${t.id}`);
      const pn = 'Logged Gadget ' + stamp;
      const p = await mkProd({ sku: 'LG-' + stamp, name: pn, price: 3, stock: 9 });
      const f = await feed();
      if (!f.some((e) => e.action === 'customer.delete' && e.entityId === t.id)) return 'customer.delete missing';
      const pe = f.find((e) => e.action === 'product.create' && e.entityId === p.id);
      if (!pe || pe.entity !== 'product' || !String(pe.summary).includes(pn)) return 'product.create missing or summary lacks the name';
    });
    await only(7, 'invoice create/send and payment are logged with the invoice number', async () => {
      const a = await admin();
      if ((await a('GET', '/api/invoices')).status !== 200) return SKIP;
      const cust = await getCust();
      const i = await mkInv(cust.id);
      await sendInv(i.id);
      const p = await payInv(i.id, 10);
      const f = await feed();
      for (const act of ['invoice.create', 'invoice.send']) { const e = f.find((x) => x.action === act && x.entityId === i.id); if (!e || e.entity !== 'invoice' || !String(e.summary).includes(i.number)) return act + ' missing or summary lacks ' + i.number; }
      if (p.status === 201 && !f.some((x) => x.action === 'payment.create' && x.entity === 'payment')) return 'payment.create missing';
    });
    await only(7, '?entity= filters and ?limit= caps', async () => {
      const f = await feed('?entity=customer');
      if (!f.length || f.some((e) => e.entity !== 'customer')) return 'entity filter returned ' + f.map((e) => e.entity).join(',').slice(0, 80);
      const l = await feed('?limit=2');
      if (l.length !== 2) return 'limit=2 returned ' + l.length;
    });
    ui(7, 'activity page lists entries with their summaries', async ({ go, page }) => {
      await page.size(1280, 800, false);
      await go('#/activity');
      const t = await page.eval('document.body.innerText');
      if (!t.includes(auditName)) return 'summary naming "' + auditName + '" not shown';
      const h = await page.eval('(document.querySelector("h1")||{}).textContent||""');
      if (!/activity/i.test(h)) return 'h1 is "' + h + '"';
    });

    // ---------------- module 8 ----------------
    await only(8, 'GET / serves HTML with the viewport meta tag', async () => {
      const r = await A('GET', '/');
      if (r.status !== 200) return 'status ' + r.status;
      if (!/<meta[^>]+name=["']viewport["'][^>]*width=device-width/i.test(r.text)) return 'no viewport meta with width=device-width';
    });
    ui(8, 'signed-out page at 375 px: labelled sign-in form, no side scroll', (c) => signedOut(c, 375, 812, true));
    ui(8, 'signed-out page at 1280 px: labelled sign-in form, no side scroll', (c) => signedOut(c, 1280, 800, false));
    ui(8, 'signed-in layout: header, nav with five links, main and a single h1', async ({ go, page }) => {
      await page.size(1280, 800, false);
      await go('#/dashboard');
      const r = await page.eval(`(()=>{const links=[...document.querySelectorAll('nav a')].map(a=>a.textContent.trim());return JSON.stringify({header:!!document.querySelector('header,[role=banner]'),nav:!!document.querySelector('nav,[role=navigation]'),main:!!document.querySelector('main,[role=main]'),h1:document.querySelectorAll('h1').length,links})})()`).then(JSON.parse);
      if (!r.header || !r.nav || !r.main) return 'landmarks missing: ' + JSON.stringify({ header: r.header, nav: r.nav, main: r.main });
      if (r.h1 !== 1) return 'found ' + r.h1 + ' h1 elements';
      const miss = pageNames.filter(([, re]) => !r.links.some((t) => re.test(t))).map(([h]) => h);
      if (miss.length) return 'nav lacks links for ' + miss.join(', ') + ' (has: ' + r.links.join(', ') + ')';
    });
    ui(8, 'every route renders its own h1, and nav links change the route', async ({ go, page }) => {
      await page.size(1280, 800, false);
      for (const [h, re] of pageNames) {
        await go(h);
        const t = await page.eval('(document.querySelector("h1")||{}).textContent||""');
        if (!re.test(t)) return h + ' shows h1 "' + t + '"';
      }
      await go('#/dashboard');
      const hash = await page.eval(`(()=>{const a=[...document.querySelectorAll('nav a')].find(x=>/products/i.test(x.textContent));if(!a)return 'no link';a.click();return new Promise(r=>setTimeout(()=>r(location.hash+'|'+((document.querySelector('h1')||{}).textContent||'')),600))})()`);
      if (!/products/i.test(hash)) return 'clicking Products gave ' + hash;
    });
    ui(8, 'nav links are visible at 1280 px', async ({ go, page }) => {
      await page.size(1280, 800, false);
      await go('#/dashboard');
      const n = await page.eval(`[...document.querySelectorAll('nav a')].filter(${VIS}).length`);
      if (n < 5) return 'only ' + n + ' visible nav links';
    });
    ui(8, 'nav is reachable at 375 px (visible, or behind an aria-expanded button)', async ({ go, page }) => {
      await page.size(375, 812, true);
      await go('#/dashboard');
      const r = await page.eval(`(()=>{const vis=${VIS};const links=()=>[...document.querySelectorAll('nav a')];if(links().filter(vis).length>=5)return 'visible';const b=document.querySelector('button[aria-expanded]');if(!b)return 'no visible nav links and no button[aria-expanded]';b.click();return new Promise(res=>setTimeout(()=>res(links().filter(vis).length>=5?'toggle':'the toggle does not reveal the five links'),500))})()`);
      if (r !== 'visible' && r !== 'toggle') return r;
    });
    for (const [w, h, mob] of [[375, 812, true], [1280, 800, false]]) {
      ui(8, `no side scroll on any of the five pages at ${w} px`, async ({ go, page, metrics }) => {
        await page.size(w, h, mob);
        for (const [hash] of pageNames) {
          await go(hash);
          const m = await metrics();
          if (m.sw > m.iw || m.bw > m.iw) return `${hash}: scrollWidth ${m.sw} / body ${m.bw} vs innerWidth ${m.iw}`;
        }
      });
    }
    ui(8, 'keyboard: Tab reaches elements and each shows a visible focus indicator', async ({ go, page }) => {
      await page.size(1280, 800, false);
      await go('#/dashboard');
      await page.cmd('Emulation.setFocusEmulationEnabled', { enabled: true });
      const seen = new Set();
      for (let k = 0; k < 6; k++) {
        await page.cmd('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
        await page.cmd('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
        await sleep(120);
        const r = await page.eval(`(()=>{const e=document.activeElement;if(!e||e===document.body)return 'body';const cs=getComputedStyle(e);const ok=(cs.outlineStyle!=='none'&&parseFloat(cs.outlineWidth)>0)||cs.boxShadow!=='none';return (ok?'ok:':'noring:')+e.tagName+(e.id?'#'+e.id:'')+':'+(e.textContent||'').trim().slice(0,20)})()`);
        if (r === 'body') continue;
        if (r.startsWith('noring')) return 'focused element has no visible outline or box-shadow: ' + r.slice(7);
        seen.add(r);
      }
      if (seen.size < 3) return 'Tab reached only ' + seen.size + ' distinct elements';
    });
    ui(8, 'header shows the username and role; Log out ends the session', async ({ go, page }) => {
      await page.size(1280, 800, false);
      await go('#/dashboard');
      const t = await page.eval('(document.querySelector("header,[role=banner]")||{}).innerText||""');
      if (!/admin/i.test(t)) return 'header text lacks the signed-in user/role: ' + t.slice(0, 80);
      const st = await page.eval(`(()=>{const b=[...document.querySelectorAll('button,a')].find(x=>/log ?out|sign ?out/i.test(x.textContent));if(!b)return 'no Log out control';b.click();return new Promise(r=>setTimeout(()=>fetch('/api/me').then(x=>r(x.status)),800))})()`);
      if (st !== 401) return typeof st === 'string' ? st : '/api/me gave ' + st + ' after Log out';
    });
  }

  // ---------------- browser session for all UI checks (ordered by module) ----------------
  uiq.sort((a, b) => a[0] - b[0]);
  if (up && uiq.length) {
    const exe = findBrowser();
    if (!exe) for (const [m, name] of uiq) rec(m, name, false, 'no Chrome/Edge found (set BROWSER to a Chrome/Edge path)');
    else {
      const done = new Set();
      try {
        await withPage(exe, async (page) => {
          const metrics = () => page.eval('JSON.stringify({sw: document.documentElement.scrollWidth, iw: window.innerWidth, bw: document.body ? document.body.scrollWidth : 0, text: document.body ? document.body.innerText.length : 0})').then(JSON.parse);
          const go = async (hash) => {
            await page.goto(base + '/');
            const me = await page.eval(`fetch('/api/me').then(r=>r.status)`);
            if (me !== 200) {
              const ok = await page.eval(`fetch('/api/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(${JSON.stringify(ADMIN)})}).then(r=>r.status)`);
              if (ok !== 200) throw new Error('page login gave ' + ok);
            }
            await page.eval(`location.hash=${JSON.stringify(hash)}`);
            await page.cmd('Page.reload');
            await sleep(1300);
          };
          for (const q of uiq) { await step(q[0], q[1], () => q[2]({ page, go, metrics, base })); done.add(q); }
        });
      } catch (e) { for (const q of uiq) if (!done.has(q)) rec(q[0], q[1], false, 'browser: ' + e.message); }
    }
  }

  // ---------------- module 1 persistence, then stop the main server ----------------
  if (up && selected.includes(1)) {
    killTree(server); await sleep(800);
    start(startCmd, port);
    const up2 = await waitUp(port);
    await step(1, 'users, passwords and data survive a server restart', async () => {
      if (!up2) return 'no response after restart; output: ' + serverLog.slice(-300).replace(/\s+/g, ' ');
      const c = client(base);
      const l = await c('POST', '/api/login', { username: staffName, password: staffPw });
      if (l.status !== 200) return 'staff login after restart gave ' + l.status;
      if ((await c('GET', '/api/me')).json.role !== 'staff') return 'role lost after restart';
    });
  }
  killTree(server);

  // ---------------- module 9 ----------------
  if (selected.includes(9)) {
    await step(9, 'Test command exits 0', () => {
      if (!testCmd) return 'no Test command';
      const r = runCmd(testCmd, fs.mkdtempSync(path.join(os.tmpdir(), 'l5-test-')));
      if (r.status !== 0) return 'exit ' + r.status + ' ' + (String(r.stdout || '') + String(r.stderr || '')).slice(-250).replace(/\s+/g, ' ');
    });
    await step(9, 'test files exist and cover auth' + (isFull ? ', customers, products, invoices and payments' : ''), () => {
      const files = testFiles();
      if (!files.length) return 'no test files found';
      const text = files.map((f) => { try { return fs.readFileSync(f, 'utf8'); } catch { return ''; } }).join('\n');
      const need = [['auth/login', /login|auth/i]];
      if (isFull) need.push(['customers', /customer/i], ['products or stock', /product|stock/i], ['invoices', /invoice/i], ['payments', /payment/i]);
      const miss = need.filter(([, re]) => !re.test(text)).map(([n]) => n);
      if (miss.length) return 'tests do not mention: ' + miss.join(', ');
    });
    const seedData = fs.mkdtempSync(path.join(os.tmpdir(), 'l5-seed-'));
    let seedOk = false;
    await step(9, 'Seed command exits 0 on an empty data dir and again on the same dir', () => {
      if (!seedCmd) return 'no Seed command';
      for (const k of [1, 2]) { const r = runCmd(seedCmd, seedData, 120000); if (r.status !== 0) return 'run ' + k + ' exit ' + r.status + ' ' + (String(r.stdout || '') + String(r.stderr || '')).slice(-200).replace(/\s+/g, ' '); }
      seedOk = true;
    });
    let SC = null, seedSrv = null;
    if (seedOk && startCmd) {
      const p2 = await freePort();
      seedSrv = start(startCmd, p2, seedData, true);
      if (await waitUp(p2, 25000, seedSrv)) SC = client(`http://127.0.0.1:${p2}`);
    }
    await step(9, 'seeded data dir: admin and staff (staff-pass-1) log in, no duplicate users', async () => {
      if (!seedOk) return 'seed did not run';
      if (!SC) return 'server did not start on the seeded data dir';
      const l = await SC('POST', '/api/login', ADMIN);
      if (l.status !== 200) return 'admin login gave ' + l.status;
      const u = await SC('GET', '/api/users');
      if (!isArr(u.json)) return 'GET /api/users gave ' + u.status;
      const names = u.json.map((x) => x.username);
      if (new Set(names).size !== names.length) return 'duplicate usernames: ' + names.join(',');
      const c2 = await SC('POST', '/api/login', STAFF_SEED);
      if (c2.status !== 200 || !c2.json || c2.json.role !== 'staff') return 'staff / staff-pass-1 login gave ' + c2.status;
      await SC('POST', '/api/login', ADMIN);
    });
    await step(9, 'seed data: 6+ tagged customers and 6+ products incl. a low-stock one', async () => {
      if (!isFull) return SKIP;
      if (!SC) return 'no seeded server';
      await SC('POST', '/api/login', ADMIN);
      const c = await SC('GET', '/api/customers'); const p = await SC('GET', '/api/products');
      if (!isArr(c.json) || c.json.length < 6 || !c.json.some((x) => isArr(x.tags) && x.tags.length)) return 'customers: ' + (isArr(c.json) ? c.json.length + ' (need 6+ with tags)' : c.status);
      if (!isArr(p.json) || p.json.length < 6 || !p.json.some((x) => x.lowStock === true)) return 'products: ' + (isArr(p.json) ? p.json.length + ' (need 6+ incl. a low-stock one)' : p.status);
    });
    await step(9, 'seed data: 4+ invoices covering draft, sent, paid and overdue, with a payment', async () => {
      if (!isFull) return SKIP;
      if (!SC) return 'no seeded server';
      await SC('POST', '/api/login', ADMIN);
      const i = await SC('GET', '/api/invoices');
      if (!isArr(i.json) || i.json.length < 4) return 'invoices: ' + (isArr(i.json) ? i.json.length : i.status);
      const have = new Set(i.json.map((x) => x.status));
      const miss = ['draft', 'sent', 'paid', 'overdue'].filter((s) => !have.has(s));
      if (miss.length) return 'no invoice with status ' + miss.join(', ');
      if (!i.json.some((x) => x.paid > 0)) return 'no payment recorded';
    });
    if (seedSrv) killTree(seedSrv);
    try { fs.rmSync(seedData, { recursive: true, force: true }); } catch {}
  }
}

main().catch((e) => rec(selected[0], 'check harness', false, e && e.stack)).finally(() => {
  killTree(server);
  try { fs.rmSync(data, { recursive: true, force: true }); } catch {}
  console.log('');
  let total = 0, good = 0;
  for (const m of selected) {
    const rs = results.filter((r) => r.mod === m);
    const g = rs.filter((r) => r.ok).length;
    total += rs.length; good += g;
    console.log(`module ${m} (${NAMES[m]}): ${g}/${rs.length} passed${g === rs.length && rs.length ? '' : '  <-- FAIL'}`);
  }
  console.log(`TOTAL ${good}/${total} checks passed (modules ${selected.join(',')})`);
  process.exit(good === total && total > 0 ? 0 : 1);
});
