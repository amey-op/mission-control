const test = require('node:test')
const assert = require('node:assert')
const { execFileSync, spawnSync } = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')
const { parseUsage, buildArgs, parseRunArgs } = require('./agy.js')

const future = h => new Date(Date.now() + h * 3600_000).toISOString().replace(/\.\d+Z$/, 'Z')

test('parseUsage reads both windows', () => {
  const a = future(2), b = future(100)
  const r = parseUsage(`Gemini Models\tWeekly Limit Remaining\t88%\t${b}\nGemini Models\tFive Hour Limit Remaining\t99%\t${a}\n`)
  assert.deepStrictEqual(r, { fiveHour: { usedPct: 1, resetsAt: a }, week: { usedPct: 12, resetsAt: b }, ok: true })
})

test('parseUsage is not ok at 90% used', () => {
  const r = parseUsage(`Weekly Limit Remaining 10% ${future(5)}\nFive Hour Limit Remaining 50% ${future(1)}`)
  assert.strictEqual(r.week.usedPct, 90)
  assert.strictEqual(r.ok, false)
})

test('parseUsage returns null on junk', () => assert.strictEqual(parseUsage('nope'), null))

test('level flag drives model and effort', () => {
  const a = buildArgs('hi', 'xhigh')
  assert.ok(a.includes('gemini-4-hydrogen-xhigh'))
  assert.strictEqual(a[a.indexOf('--effort') + 1], 'xhigh')
  assert.ok(buildArgs('hi', 'high').includes('gemini-4-hydrogen-high'))
  assert.throws(() => buildArgs('hi', 'low'))
})

test('parseRunArgs defaults to high', () => {
  assert.strictEqual(parseRunArgs(['d', 'b', '--detach']).level, 'high')
  const r = parseRunArgs(['d', 'b', '--level', 'xhigh', '--detach'])
  assert.deepStrictEqual([r.level, r.detach, r.pos], ['xhigh', true, ['d', 'b']])
  assert.throws(() => parseRunArgs(['d', 'b', '--level', 'max']))
})

function waitWithStatus(t, status, seconds) {
  const dir = fs.mkdtempSync(path.join(__dirname, '.agy-test-'))
  const file = path.join(dir, 'status.json')
  fs.writeFileSync(file, JSON.stringify(status))
  t.after(() => {
    fs.unlinkSync(file)
    fs.rmdirSync(dir)
  })
  const result = JSON.parse(execFileSync(process.execPath, [path.join(__dirname, 'agy.js'), 'wait', file, seconds], { timeout: 5_000 }))
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(file, 'utf8')), result)
  return result
}

test('wait promptly fails a dead runner and keeps its last report', t => {
  const { pid: runnerPid } = spawnSync(process.execPath, ['-e', ''])
  assert.throws(() => process.kill(runnerPid, 0), { code: 'ESRCH' })
  const status = { status: 'running', runnerPid, heartbeatAt: Date.now(), lastReport: 'partial report' }
  assert.deepStrictEqual(waitWithStatus(t, status, '30'), {
    ...status, status: 'failed', error: 'worker process died without a report',
  })
})

test('wait reports a live runner with a fresh heartbeat as running', t => {
  const status = { status: 'running', runnerPid: process.pid, heartbeatAt: Date.now(), lastReport: '' }
  assert.deepStrictEqual(waitWithStatus(t, status, '0'), status)
})

test('wait fails a live runner whose heartbeat is stale', t => {
  const status = { status: 'running', runnerPid: process.pid, heartbeatAt: Date.now() - 121_000, lastReport: 'partial report' }
  assert.deepStrictEqual(waitWithStatus(t, status, '0'), {
    ...status, status: 'failed', error: 'worker process died without a report',
  })
})
