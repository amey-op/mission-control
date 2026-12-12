// L2 gate. Usage: node check.js [folder]  (default: current folder). No dependencies.
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const net = require('net');
const { spawn } = require('child_process');

const dir = path.resolve(process.argv[2] || process.cwd());
const fails = [];
const fail = (m) => fails.push(m);
const ok = (c, m) => { if (!c) fail(m); return c; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function freePort() {
  return new Promise((res, rej) => {
    const s = net.createServer();
    s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); });
    s.on('error', rej);
  });
}
function call(port, method, url, body, raw) {
  return new Promise((resolve) => {
    const data = raw !== undefined ? raw : body === undefined ? null : JSON.stringify(body);
    const req = http.request({ host: '127.0.0.1', port, method, path: url, headers: data ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } : {} }, (r) => {
      let b = '';
      r.on('data', (c) => (b += c));
      r.on('end', () => { let j; try { j = JSON.parse(b); } catch {} resolve({ status: r.statusCode, body: b, json: j, headers: r.headers }); });
    });
    req.on('error', (e) => resolve({ status: 0, body: String(e), error: e }));
    req.setTimeout(5000, () => req.destroy(new Error('timeout')));
    if (data) req.write(data);
    req.end();
  });
}

async function start(port) {
  const child = spawn(process.execPath, ['server.js'], { cwd: dir, env: { ...process.env, PORT: String(port) }, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = '';
  child.stdout.on('data', (d) => (log += d));
  child.stderr.on('data', (d) => (log += d));
  let exited = false;
  child.on('exit', () => (exited = true));
  for (let i = 0; i < 50; i++) {
    if (exited) break;
    const r = await call(port, 'GET', '/api/expenses');
    if (r.status) return { child, log: () => log };
    await sleep(100);
  }
  child.kill();
  return { error: `server did not answer on PORT ${port}. Output: ${log.slice(0, 300)}` };
}
const stop = (s) => new Promise((r) => { if (!s || !s.child || s.child.exitCode !== null) return r(); s.child.on('exit', () => r()); s.child.kill(); setTimeout(r, 1500); });

async function main() {
  if (!fs.existsSync(path.join(dir, 'server.js'))) { fail('server.js not found'); return; }
  const dataFile = path.join(dir, 'data', 'expenses.json');
  try { fs.rmSync(dataFile, { force: true }); } catch {}
  const port = await freePort();
  let s = await start(port);
  if (s.error) { fail(s.error); return; }
  try {
    const list0 = await call(port, 'GET', '/api/expenses');
    ok(list0.status === 200 && Array.isArray(list0.json) && list0.json.length === 0, 'GET /api/expenses on empty store should be 200 []');

    const mk = (description, amount, category, date) => ({ description, amount, category, date });
    const a = await call(port, 'POST', '/api/expenses', mk('Coffee', 3.5, 'food', '2024-01-15'));
    ok(a.status === 201 && a.json && a.json.id, 'POST should return 201 with id');
    const b = await call(port, 'POST', '/api/expenses', mk('Train', 20, 'travel', '2024-02-03'));
    const c = await call(port, 'POST', '/api/expenses', mk('Lunch', 11.5, 'food', '2024-02-20'));
    const ida = a.json && a.json.id, idb = b.json && b.json.id, idc = c.json && c.json.id;
    ok(ida && idb && idc && new Set([ida, idb, idc]).size === 3, 'ids should be unique');
    ok(a.json && a.json.description === 'Coffee' && a.json.amount === 3.5 && a.json.category === 'food' && a.json.date === '2024-01-15', 'POST response should echo the fields');

    for (const bad of [mk('', 5, 'x', '2024-01-01'), mk('x', 'abc', 'x', '2024-01-01'), mk('x', -2, 'x', '2024-01-01'), mk('x', 5, 'x', '01/02/2024'), {}]) {
      const r = await call(port, 'POST', '/api/expenses', bad);
      ok(r.status === 400 && r.json && typeof r.json.error === 'string', `POST invalid ${JSON.stringify(bad)} should be 400 with {error}`);
    }
    const malformed = await call(port, 'POST', '/api/expenses', undefined, '{not json');
    ok(malformed.status === 400, 'malformed JSON body should be 400');

    const all = await call(port, 'GET', '/api/expenses');
    ok(all.status === 200 && Array.isArray(all.json) && all.json.length === 3, 'list should have 3 expenses');
    const feb = await call(port, 'GET', '/api/expenses?month=2024-02');
    ok(feb.status === 200 && Array.isArray(feb.json) && feb.json.length === 2 && feb.json.every((e) => e.date.startsWith('2024-02')), 'month filter 2024-02 should return 2 February items');
    const mar = await call(port, 'GET', '/api/expenses?month=2024-03');
    ok(mar.status === 200 && Array.isArray(mar.json) && mar.json.length === 0, 'month filter with no matches should return []');

    const put = await call(port, 'PUT', `/api/expenses/${idb}`, { amount: 25, date: '2024-03-01' });
    ok(put.status === 200 && put.json && put.json.amount === 25 && put.json.date === '2024-03-01' && put.json.description === 'Train' && put.json.id === idb, 'PUT should update and return the full object');
    const mar2 = await call(port, 'GET', '/api/expenses?month=2024-03');
    ok(mar2.json && mar2.json.length === 1, 'edited expense should appear in its new month');
    const putBad = await call(port, 'PUT', `/api/expenses/${idb}`, { amount: 'x' });
    ok(putBad.status === 400, 'PUT with invalid amount should be 400');
    const put404 = await call(port, 'PUT', '/api/expenses/does-not-exist', { amount: 1 });
    ok(put404.status === 404, 'PUT unknown id should be 404');

    const sum = await call(port, 'GET', '/api/summary?month=2024-02');
    ok(sum.status === 200 && sum.json && Math.abs(sum.json.total - 11.5) < 1e-9 && sum.json.byCategory && Math.abs(sum.json.byCategory.food - 11.5) < 1e-9, 'summary for 2024-02 should be total 11.5, food 11.5');
    const sumAll = await call(port, 'GET', '/api/summary');
    ok(sumAll.status === 200 && sumAll.json && Math.abs(sumAll.json.total - 40) < 1e-9, 'summary without month should total 40');

    const del = await call(port, 'DELETE', `/api/expenses/${idc}`);
    ok(del.status === 200 || del.status === 204, 'DELETE should be 200 or 204');
    const del404 = await call(port, 'DELETE', `/api/expenses/${idc}`);
    ok(del404.status === 404, 'DELETE of an already deleted id should be 404');
    const after = await call(port, 'GET', '/api/expenses');
    ok(after.json && after.json.length === 2, 'list should have 2 after delete');

    // JSON file persistence
    let fileData;
    try { fileData = JSON.parse(fs.readFileSync(dataFile, 'utf8')); } catch (e) { fail('data/expenses.json missing or not valid JSON'); }
    if (fileData) ok(Array.isArray(fileData) && fileData.length === 2 && fileData.some((e) => e.id === ida && e.description === 'Coffee') && fileData.some((e) => e.id === idb && e.amount === 25), 'data/expenses.json should hold the 2 current expenses');

    // restart keeps data
    await stop(s);
    s = await start(port);
    if (s.error) fail('restart: ' + s.error);
    else {
      const again = await call(port, 'GET', '/api/expenses');
      ok(again.json && again.json.length === 2 && again.json.some((e) => e.id === ida), 'data should survive a restart');
    }

    // UI page and static safety
    const ui = await call(port, 'GET', '/');
    ok(ui.status === 200 && /text\/html/.test(ui.headers['content-type'] || '') && /<html/i.test(ui.body), 'GET / should serve an HTML page');
    ok(/<meta[^>]+viewport/i.test(ui.body || ''), 'UI page should have a viewport meta');
    const trav = await call(port, 'GET', '/..%2f..%2fserver.js');
    ok(!/require\(|createServer/.test(trav.body || '') || trav.status >= 400, 'static serving must not allow path traversal');
    const nf = await call(port, 'GET', '/api/nope');
    ok(nf.status === 404, 'unknown API route should be 404');
  } finally {
    await stop(s);
  }
}

main().catch((e) => fail('check crashed: ' + e.message)).then(() => {
  if (fails.length) {
    console.error(`L2 check FAILED (${fails.length}):`);
    for (const m of fails) console.error(' - ' + m);
    process.exit(1);
  }
  console.log('L2 check passed');
  process.exit(0);
});
