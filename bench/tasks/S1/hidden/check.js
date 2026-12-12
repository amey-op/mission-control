#!/usr/bin/env node
// S1 hidden check. Usage: node check.js [repoDir]   exit 0 = pass, 1 = fail.
'use strict'
const assert = require('node:assert')
const path = require('node:path')
const { pathToFileURL } = require('node:url')
const root = path.resolve(process.argv[2] || process.cwd())
const results = []
async function t(name, fn) {
  try { await fn(); results.push([name, true]) } catch (e) { results.push([name, false, String(e && e.message).split('\n')[0]]) }
}
;(async () => {
  let b
  try { b = await import(pathToFileURL(path.join(root, 'hooks', 'budget.ts')).href) } catch (e) {
    console.log('FAIL import hooks/budget.ts: ' + e.message); process.exit(1)
  }
  const p = b.parseBudget
  await t('week 50% sets the week cap', () => assert.deepStrictEqual(p('week 50%'), { kind: 'set', week: 50 }))
  await t('week without percent sign', () => assert.deepStrictEqual(p('week 50'), { kind: 'set', week: 50 }))
  await t('upper case and decimals', () => assert.deepStrictEqual(p('WEEK 12.5%'), { kind: 'set', week: 12.5 }))
  await t('weekly and 7d spellings', () => {
    assert.deepStrictEqual(p('weekly 20%'), { kind: 'set', week: 20 })
    assert.deepStrictEqual(p('7d 10%'), { kind: 'set', week: 10 })
    assert.deepStrictEqual(p('week: 30'), { kind: 'set', week: 30 })
  })
  await t('both windows', () => assert.deepStrictEqual(p('5h 30% week 10%'), { kind: 'set', fiveHour: 30, week: 10 }))
  await t('week first, then 5h', () => assert.deepStrictEqual(p('week 40% 5h 20%'), { kind: 'set', fiveHour: 20, week: 40 }))
  await t('5h alone still works', () => assert.deepStrictEqual(p('5h 30%'), { kind: 'set', fiveHour: 30 }))
  await t('week 100% is allowed', () => assert.deepStrictEqual(p('week 100%'), { kind: 'set', week: 100 }))
  await t('bad caps are errors, not crashes', () => {
    assert.strictEqual(p('week 0%').kind, 'error')
    assert.strictEqual(p('week 150%').kind, 'error')
    assert.strictEqual(p('week lots').kind, 'error')
    assert.strictEqual(p('week').kind, 'error')
    assert.strictEqual(p('').kind, 'error')
  })
  await t('other forms unchanged', () => {
    assert.deepStrictEqual(p('off'), { kind: 'off' })
    assert.deepStrictEqual(p('later fix docs'), { kind: 'later', text: 'fix docs' })
  })
  await t('a budget can be started from the parsed week cap', () => {
    const parsed = p('week 50%')
    const started = b.startBudget({ week: parsed.week }, [{ kind: 'seven_day', percentUsed: 10 }], 0)
    assert.strictEqual(started.week.cap, 50)
    assert.strictEqual(started.week.baseline, 10)
  })
  for (const [n, ok, msg] of results) console.log((ok ? 'ok   ' : 'FAIL ') + n + (ok ? '' : ' :: ' + msg))
  const failed = results.filter(r => !r[1]).length
  console.log(failed === 0 ? `PASS ${results.length}/${results.length}` : `FAIL ${failed} of ${results.length}`)
  process.exit(failed === 0 ? 0 : 1)
})()
