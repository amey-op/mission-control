#!/usr/bin/env node
// S4 hidden check. Usage: node check.js [repoDir]   exit 0 = pass, 1 = fail.
'use strict'
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const root = path.resolve(process.argv[2] || process.cwd())
const script = path.join(root, 'scripts', 'scan-usage.js')

// fixture: one project, one chat on three days, plus a subagent file on a fourth
const fx = fs.mkdtempSync(path.join(os.tmpdir(), 'scan-fixture-'))
const line = (id, ts, n) => JSON.stringify({ type: 'assistant', timestamp: ts, message: { id, usage: { input_tokens: n, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } } })
fs.mkdirSync(path.join(fx, 'proj', 'chat1', 'subagents'), { recursive: true })
fs.writeFileSync(path.join(fx, 'proj', 'chat1.jsonl'), [
  line('m1', '2026-12-01T09:00:00.000Z', 100),
  line('m2', '2026-12-05T00:00:00.000Z', 200),
  line('m3', '2026-12-10T23:59:59.000Z', 400),
].join('\n') + '\n')
fs.writeFileSync(path.join(fx, 'proj', 'chat1', 'subagents', 'a.jsonl'), line('m4', '2026-12-03T12:00:00.000Z', 800) + '\n')

const run = (...args) => spawnSync(process.execPath, [script, '--root=' + fx, ...args], { encoding: 'utf8' })
const rows = r => { assert.strictEqual(r.status, 0, 'exit ' + r.status + ' ' + r.stderr); return JSON.parse(r.stdout) }
const days = r => rows(r).map(x => x.day)

const results = []
function t(name, fn) {
  try { fn(); results.push([name, true]) } catch (e) { results.push([name, false, String(e && e.message).split('\n')[0]]) }
}

t('without --since every day is listed', () => {
  assert.deepStrictEqual(days(run()), ['2026-12-01', '2026-12-03', '2026-12-05', '2026-12-10'])
})
t('--since keeps days on or after the date, the day itself included', () => {
  assert.deepStrictEqual(days(run('--since=2026-12-05')), ['2026-12-05', '2026-12-10'])
})
t('--since counts subagent files and keeps token totals', () => {
  const r = rows(run('--since=2026-12-02'))
  assert.deepStrictEqual(r.map(x => [x.day, x.tokens]), [['2026-12-03', 800], ['2026-12-05', 200], ['2026-12-10', 400]])
})
t('--since after the last day gives an empty list', () => {
  assert.deepStrictEqual(rows(run('--since=2027-01-01')), [])
})
t('--since before the first day changes nothing', () => {
  assert.deepStrictEqual(rows(run('--since=2020-01-01')), rows(run()))
})
t('rows keep their shape', () => {
  const r = rows(run('--since=2026-12-10'))
  assert.deepStrictEqual(Object.keys(r[0]).sort(), ['chat', 'day', 'project', 'tokens'])
})
t('an invalid date exits non-zero with a message on stderr and no rows', () => {
  for (const bad of ['--since=yesterday', '--since=2026-13-40', '--since=', '--since=2026-1-5']) {
    const r = run(bad)
    assert.notStrictEqual(r.status, 0, bad + ' exited 0')
    assert.ok(r.stderr.trim().length > 0, bad + ' printed nothing on stderr')
    assert.strictEqual(r.stdout.trim(), '', bad + ' printed rows')
  }
})
t('scan() is still exported', () => {
  assert.strictEqual(typeof require(script).scan, 'function')
})

fs.rmSync(fx, { recursive: true, force: true })
for (const [n, ok, msg] of results) console.log((ok ? 'ok   ' : 'FAIL ') + n + (ok ? '' : ' :: ' + msg))
const failed = results.filter(r => !r[1]).length
console.log(failed === 0 ? `PASS ${results.length}/${results.length}` : `FAIL ${failed} of ${results.length}`)
process.exit(failed === 0 ? 0 : 1)
