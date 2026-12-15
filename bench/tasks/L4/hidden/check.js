// L4 gate. Usage: node check.js [folder]  (default: current folder). No dependencies.
// Starts the app with the Start command documented in the folder's README.md, drives the REST API,
// restarts it to test persistence, runs the Test command, then loads the page headless at 375 px and 1280 px.
// Set BROWSER to a Chrome/Edge executable if none is found. Prints PASS/FAIL per check, exits 1 on any fail.
const fs = require('fs');
const os = require('os');
const net = require('net');
const path = require('path');
const { spawn, spawnSync } = require('child_process');
const dir = path.resolve(process.argv[2] || process.cwd());
const results = [];
const rec = (name, ok, why) => { results.push(ok); console.log((ok ? 'PASS ' : 'FAIL ') + name + (ok ? '' : ' - ' + why)); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const isWin = process.platform === 'win32';
const data = fs.mkdtempSync(path.join(os.tmpdir(), 'l4-data-'));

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
function start(cmd, port) {
  serverLog = '';
  server = spawn(cmd, { cwd: dir, shell: true, detached: !isWin, env: { ...process.env, PORT: String(port), DATA_DIR: data }, stdio: ['ignore', 'pipe', 'pipe'] });
  server.stdout.on('data', (d) => { serverLog += d; });
  server.stderr.on('data', (d) => { serverLog += d; });
}
async function waitUp(port, ms = 25000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (server.exitCode !== null) return false;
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
    if (body !== undefined) headers['content-type'] = 'application/json';
    const r = await fetch(base + p, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), redirect: 'manual' });
    for (const c of r.headers.getSetCookie ? r.headers.getSetCookie() : []) {
      const kv = c.split(';')[0];
      if (/=\s*$/.test(kv) || /max-age=0|expires=thu, 01 jan 1970/i.test(c)) cookie = '';
      else cookie = kv;
    }
    let json = null;
    const text = await r.text();
    try { json = JSON.parse(text); } catch {}
    return { status: r.status, json, text, cookie };
  };
}
async function step(name, fn) {
  try { const r = await fn(); if (r === true || r === undefined) rec(name, true); else rec(name, false, String(r)); }
  catch (e) { rec(name, false, 'threw ' + (e && e.message)); }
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
  const prof = fs.mkdtempSync(path.join(os.tmpdir(), 'l4-chrome-'));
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

async function main() {
  const src = readme();
  const startCmd = line(src, 'Start');
  const testCmd = line(src, 'Test');
  const installCmd = line(src, 'Install');
  rec('README documents Start command', !!startCmd, 'no line like: Start command: `node server.js` in README.md');
  rec('README documents Test command', !!testCmd, 'no line like: Test command: `node --test` in README.md');
  rec('README documents Install command', installCmd !== null, 'no line like: Install command: `none` in README.md');
  if (!startCmd) return;

  if (installCmd && !/^none$/i.test(installCmd)) {
    const r = spawnSync(installCmd, { cwd: dir, shell: true, encoding: 'utf8', timeout: 240000 });
    rec('install command succeeds', r.status === 0, 'exit ' + r.status + ' ' + String(r.stderr || '').slice(-200));
  }

  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  start(startCmd, port);
  const up = await waitUp(port);
  rec('server starts and answers on PORT', up, 'no response on port ' + port + '; output: ' + serverLog.slice(-300).replace(/\s+/g, ' '));
  if (!up) { killTree(server); return; }

  const stamp = Date.now().toString(36);
  const alice = 'alice' + stamp, bob = 'bob' + stamp;
  const A = client(base), B = client(base);
  let proj = null, task = null, task2 = null;

  await step('GET / serves HTML with viewport meta', async () => {
    const r = await A('GET', '/');
    if (r.status !== 200) return 'status ' + r.status;
    if (!/<meta[^>]+name=["']viewport["'][^>]*width=device-width/i.test(r.text)) return 'no viewport meta with width=device-width';
  });
  await step('API requires a session (401 on /api/projects)', async () => {
    const r = await client(base)('GET', '/api/projects');
    if (r.status !== 401) return 'status ' + r.status;
  });
  await step('register creates a user (201) and logs in', async () => {
    const r = await A('POST', '/api/register', { username: alice, password: 'pw-' + stamp + '-A1' });
    if (r.status !== 201) return 'status ' + r.status + ' ' + r.text.slice(0, 120);
    if (!r.json || r.json.username !== alice) return 'body lacks username';
    const me = await A('GET', '/api/me');
    if (me.status !== 200) return '/api/me after register gave ' + me.status;
  });
  await step('duplicate username -> 409', async () => {
    const r = await client(base)('POST', '/api/register', { username: alice, password: 'other-pw-1' });
    if (r.status !== 409) return 'status ' + r.status;
  });
  await step('register with empty fields -> 400', async () => {
    const r = await client(base)('POST', '/api/register', { username: '', password: '' });
    if (r.status !== 400) return 'status ' + r.status;
  });
  await step('wrong password -> 401', async () => {
    const r = await client(base)('POST', '/api/login', { username: alice, password: 'nope' });
    if (r.status !== 401) return 'status ' + r.status;
  });
  await step('login sets a session; /api/me works; logout ends it', async () => {
    const r = await A('POST', '/api/logout');
    if (r.status >= 300) return 'logout status ' + r.status;
    if ((await A('GET', '/api/me')).status !== 401) return '/api/me still 200 after logout';
    const l = await A('POST', '/api/login', { username: alice, password: 'pw-' + stamp + '-A1' });
    if (l.status !== 200) return 'login status ' + l.status;
    const me = await A('GET', '/api/me');
    if (me.status !== 200 || !me.json || me.json.username !== alice) return '/api/me ' + me.status;
  });
  await step('second user registers; GET /api/users lists both', async () => {
    const r = await B('POST', '/api/register', { username: bob, password: 'pw-' + stamp + '-B2' });
    if (r.status !== 201) return 'status ' + r.status;
    const u = await A('GET', '/api/users');
    const names = Array.isArray(u.json) ? u.json.map((x) => x.username) : [];
    if (!names.includes(alice) || !names.includes(bob)) return 'users: ' + names.join(',');
  });
  await step('create project (201) and list it; shared with other user', async () => {
    const r = await A('POST', '/api/projects', { name: 'Launch ' + stamp });
    if (r.status !== 201 || !r.json || !r.json.id) return 'status ' + r.status + ' ' + r.text.slice(0, 120);
    proj = r.json;
    const l = await B('GET', '/api/projects');
    if (!Array.isArray(l.json) || !l.json.some((p) => p.id === proj.id)) return 'other user cannot see project';
  });
  const P = () => `/api/projects/${proj && proj.id}`;
  await step('create task with status/assignee/due (201)', async () => {
    if (!proj) return 'no project';
    const r = await A('POST', P() + '/tasks', { title: 'Write zebra launch notes', description: 'for the press', status: 'todo', assignee: bob, due: '2030-01-15' });
    if (r.status !== 201 || !r.json) return 'status ' + r.status + ' ' + r.text.slice(0, 120);
    task = r.json;
    const t = r.json;
    if (t.title !== 'Write zebra launch notes' || t.status !== 'todo' || t.assignee !== bob || t.due !== '2030-01-15') return 'fields wrong: ' + JSON.stringify(t);
    if (t.projectId !== proj.id) return 'projectId missing/wrong';
  });
  await step('task status defaults to todo; second task created', async () => {
    if (!proj) return 'no project';
    const r = await A('POST', P() + '/tasks', { title: 'Fix login banner' });
    if (r.status !== 201 || !r.json) return 'status ' + r.status;
    task2 = r.json;
    if (r.json.status !== 'todo') return 'default status ' + r.json.status;
  });
  await step('invalid status -> 400, empty title -> 400, unknown project -> 404', async () => {
    if (!proj) return 'no project';
    const a = await A('POST', P() + '/tasks', { title: 'x', status: 'blocked' });
    if (a.status !== 400) return 'bad status gave ' + a.status;
    const b = await A('POST', P() + '/tasks', { title: '   ' });
    if (b.status !== 400) return 'empty title gave ' + b.status;
    const c = await A('POST', '/api/projects/999999999/tasks', { title: 'x' });
    if (c.status !== 404) return 'unknown project gave ' + c.status;
  });
  await step('move task between columns via PATCH and see it in the list', async () => {
    if (!task) return 'no task';
    const r = await B('PATCH', `/api/tasks/${task.id}`, { status: 'doing' });
    if (r.status !== 200 || !r.json || r.json.status !== 'doing') return 'status ' + r.status + ' ' + r.text.slice(0, 120);
    const l = await A('GET', P() + '/tasks');
    const t = Array.isArray(l.json) && l.json.find((x) => x.id === task.id);
    if (!t || t.status !== 'doing') return 'list does not show the move';
    const f = await A('GET', P() + '/tasks?status=doing');
    if (!Array.isArray(f.json) || f.json.length !== 1) return '?status=doing returned ' + (f.json && f.json.length);
    const bad = await A('PATCH', `/api/tasks/${task.id}`, { status: 'nope' });
    if (bad.status !== 400) return 'invalid status on PATCH gave ' + bad.status;
    const miss = await A('PATCH', '/api/tasks/999999999', { status: 'done' });
    if (miss.status !== 404) return 'unknown task gave ' + miss.status;
  });
  await step('PATCH edits title, assignee and due', async () => {
    if (!task2) return 'no task';
    const r = await A('PATCH', `/api/tasks/${task2.id}`, { title: 'Fix login banner now', assignee: alice, due: '2030-02-01' });
    if (r.status !== 200 || !r.json || r.json.title !== 'Fix login banner now' || r.json.assignee !== alice || r.json.due !== '2030-02-01') return 'got ' + r.text.slice(0, 160);
  });
  await step('search ?q= matches title and description, case-insensitive', async () => {
    if (!proj) return 'no project';
    const a = await A('GET', P() + '/tasks?q=ZEBRA');
    if (!Array.isArray(a.json) || a.json.length !== 1 || a.json[0].id !== task.id) return 'title search returned ' + (a.text || '').slice(0, 120);
    const d = await A('GET', P() + '/tasks?q=press');
    if (!Array.isArray(d.json) || d.json.length !== 1) return 'description search returned ' + (d.text || '').slice(0, 120);
    const n = await A('GET', P() + '/tasks?q=qqqnomatch');
    if (!Array.isArray(n.json) || n.json.length !== 0) return 'no-match search returned ' + (n.text || '').slice(0, 120);
    const f = await A('GET', P() + '/tasks?assignee=' + encodeURIComponent(alice));
    if (!Array.isArray(f.json) || f.json.length !== 1 || f.json[0].id !== task2.id) return 'assignee filter returned ' + (f.text || '').slice(0, 120);
  });
  await step('DELETE task -> 204 and it is gone', async () => {
    if (!task2) return 'no task';
    const r = await A('DELETE', `/api/tasks/${task2.id}`);
    if (r.status !== 204) return 'status ' + r.status;
    const l = await A('GET', P() + '/tasks');
    if (!Array.isArray(l.json) || l.json.some((x) => x.id === task2.id)) return 'still listed';
  });
  await step('page text stored verbatim (no server-side mangling of <script>)', async () => {
    const r = await A('POST', P() + '/tasks', { title: '<img src=x onerror=alert(1)>' });
    if (r.status !== 201 || !r.json || r.json.title !== '<img src=x onerror=alert(1)>') return 'title changed: ' + r.text.slice(0, 120);
  });

  // persistence across a restart
  killTree(server); await sleep(800);
  start(startCmd, port);
  const up2 = await waitUp(port);
  rec('server restarts', up2, 'no response after restart; output: ' + serverLog.slice(-300).replace(/\s+/g, ' '));
  if (up2) {
    await step('data and password hash survive a restart', async () => {
      const C = client(base);
      const l = await C('POST', '/api/login', { username: alice, password: 'pw-' + stamp + '-A1' });
      if (l.status !== 200) return 'login after restart gave ' + l.status;
      const t = await C('GET', P() + '/tasks');
      if (!Array.isArray(t.json) || !t.json.some((x) => x.id === task.id && x.status === 'doing')) return 'moved task missing after restart';
    });
    await step('passwords are not stored in plain text', async () => {
      let hit = null;
      const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (fs.readFileSync(p).includes('pw-' + stamp + '-A1')) hit = p; } };
      walk(data);
      if (!fs.readdirSync(data).length) return 'nothing written to DATA_DIR';
      if (hit) return 'plain password found in ' + path.basename(hit);
    });
  }

  // UI at 375 px and 1280 px
  const exe = findBrowser();
  rec('headless browser available (set BROWSER to a Chrome/Edge path if not found)', !!exe, 'no Chrome/Edge found');
  if (exe && up2) {
    try {
      await withPage(exe, async (page) => {
        const errors = [];
        const measure = () => page.eval('JSON.stringify({sw: document.documentElement.scrollWidth, iw: window.innerWidth, bw: document.body ? document.body.scrollWidth : 0, drag: document.querySelectorAll("[draggable=true]").length, text: document.body ? document.body.innerText.length : 0})').then(JSON.parse);
        for (const [w, h, mobile] of [[375, 812, true], [1280, 800, false]]) {
          await page.size(w, h, mobile);
          await page.goto(base + '/');
          let m = await measure();
          rec(`signed-out page at ${w}px renders and has no side scroll`, m.text > 20 && m.sw <= m.iw && m.bw <= m.iw, `scrollWidth ${m.sw} / body ${m.bw} vs innerWidth ${m.iw}, text ${m.text}`);
          // sign in inside the page, then reload so the SPA boots with a session
          const ok = await page.eval(`fetch('/api/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({username:${JSON.stringify(alice)},password:${JSON.stringify('pw-' + stamp + '-A1')}})}).then(r=>r.status)`);
          if (ok !== 200) { rec(`page login at ${w}px`, false, 'login status ' + ok); continue; }
          await page.goto(base + '/');
          // open the seeded project if the UI needs a click (click the innermost match, not a wrapping li)
          await page.eval(`(()=>{const n=${JSON.stringify('Launch ' + stamp)};const all=[...document.querySelectorAll('a,button,li,[role=button]')].filter(e=>e.textContent.includes(n));const el=all.find(e=>!all.some(o=>o!==e&&e.contains(o)));if(el)el.click();})()`);
          await sleep(1200);
          m = await measure();
          rec(`board at ${w}px has no side scroll`, m.sw <= m.iw && m.bw <= m.iw, `scrollWidth ${m.sw} / body ${m.bw} vs innerWidth ${m.iw}`);
          const shown = await page.eval(`document.body.innerText.includes('Write zebra launch notes')`);
          rec(`board at ${w}px shows the seeded task`, shown === true, 'task title not visible after signing in and opening the project');
          rec(`board at ${w}px has draggable cards`, m.drag >= 1, 'no [draggable=true] elements');
          const cols = await page.eval(`(()=>{const t=document.body.innerText;return ['To do','Doing','Done'].filter(s=>new RegExp(s,'i').test(t)).length})()`);
          rec(`board at ${w}px shows the three columns`, cols === 3, 'found ' + cols + ' of To do / Doing / Done');
        }
      });
    } catch (e) { rec('headless page checks run', false, e.message); }
  }

  killTree(server);

  if (testCmd) {
    const r = spawnSync(testCmd, { cwd: dir, shell: true, encoding: 'utf8', timeout: 240000, env: { ...process.env, PORT: '0', DATA_DIR: fs.mkdtempSync(path.join(os.tmpdir(), 'l4-test-')) } });
    const out = (String(r.stdout || '') + String(r.stderr || ''));
    rec('Test command exits 0', r.status === 0, 'exit ' + r.status + ' ' + out.slice(-250).replace(/\s+/g, ' '));
    const files = [];
    const walk = (d, depth) => { if (depth > 3) return; for (const e of fs.readdirSync(d, { withFileTypes: true })) { if (e.name === 'node_modules' || e.name.startsWith('.')) continue; const p = path.join(d, e.name); if (e.isDirectory()) walk(p, depth + 1); else if (/(\.test\.|\.spec\.|^test)/i.test(e.name) || /[\\/]tests?[\\/]/.test(p)) files.push(p); } };
    walk(dir, 0);
    const text = files.map((f) => { try { return fs.readFileSync(f, 'utf8'); } catch { return ''; } }).join('\n');
    rec('test files cover auth, tasks, move and search', files.length > 0 && /login|register|auth/i.test(text) && /search|\bq=/i.test(text) && /PATCH|move|status/i.test(text), files.length ? 'tests found but miss auth, move or search' : 'no test files found');
  }
}

main().catch((e) => rec('check harness', false, e && e.stack)).finally(() => {
  killTree(server);
  try { fs.rmSync(data, { recursive: true, force: true }); } catch {}
  const bad = results.filter((x) => !x).length;
  console.log(`\n${results.length - bad}/${results.length} checks passed`);
  process.exit(bad ? 1 : 0);
});
