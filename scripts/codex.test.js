const test = require('node:test')
const assert = require('node:assert/strict')
const { execFileSync, spawnSync } = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')

function waitWithStatus(t, status, seconds) {
  const dir = fs.mkdtempSync(path.join(__dirname, '.codex-test-'))
  const file = path.join(dir, 'status.json')
  fs.writeFileSync(file, JSON.stringify(status))
  t.after(() => {
    fs.unlinkSync(file)
    fs.rmdirSync(dir)
  })
  const result = JSON.parse(execFileSync(process.execPath, [path.join(__dirname, 'codex.js'), 'wait', file, seconds], {
    env: { ...process.env, CODEX_EXE: process.execPath },
    timeout: 5_000,
  }))
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), result)
  return result
}

test('wait promptly fails a dead runner and keeps its last report', t => {
  const { pid: runnerPid } = spawnSync(process.execPath, ['-e', ''])
  assert.throws(() => process.kill(runnerPid, 0), { code: 'ESRCH' })
  const status = { status: 'running', runnerPid, heartbeatAt: Date.now(), lastReport: 'partial report' }
  assert.deepEqual(waitWithStatus(t, status, '30'), {
    ...status, status: 'failed', error: 'worker process died without a report',
  })
})

test('wait reports a live runner with a fresh heartbeat as running', t => {
  const status = { status: 'running', runnerPid: process.pid, heartbeatAt: Date.now(), lastReport: '' }
  assert.deepEqual(waitWithStatus(t, status, '0'), status)
})

test('wait fails a live runner whose heartbeat is stale', t => {
  const status = { status: 'running', runnerPid: process.pid, heartbeatAt: Date.now() - 121_000, lastReport: 'partial report' }
  assert.deepEqual(waitWithStatus(t, status, '0'), {
    ...status, status: 'failed', error: 'worker process died without a report',
  })
})
