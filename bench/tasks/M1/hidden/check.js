#!/usr/bin/env node
// M1 hidden check. Usage: node check.js [repoDir]   exit 0 = pass, 1 = fail.
'use strict'
const assert = require('node:assert')
const path = require('node:path')
const { register } = require('node:module')
const { pathToFileURL } = require('node:url')
const root = path.resolve(process.argv[2] || process.cwd())

// the repo imports './lib' without an extension: resolve those to .ts / .tsx
register('data:text/javascript,' + encodeURIComponent(`
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
export async function resolve(spec, ctx, next) {
  if ((spec.startsWith('./') || spec.startsWith('../')) && !/\\.[cm]?[jt]sx?$/.test(spec) && ctx.parentURL) {
    for (const ext of ['.ts', '.tsx', '/index.ts']) {
      const u = new URL(spec + ext, ctx.parentURL)
      if (existsSync(fileURLToPath(u))) return next(u.href, ctx)
    }
  }
  return next(spec, ctx)
}`))

const results = []
async function t(name, fn) {
  try { await fn(); results.push([name, true]) } catch (e) { results.push([name, false, String(e && e.message).split('\n')[0]]) }
}
const mk = (id, o = {}) => ({ id, title: 'item ' + id, goal: 'g', files: [], deps: [], tier: 'sonnet', size: 'S', check: '', status: 'todo', rework: 0, notes: '', ...o })
const cell = v => ({ get: async () => v, set: async f => (v = f(v)) })

;(async () => {
  let board, orch
  try {
    board = await import(pathToFileURL(path.join(root, 'hooks', 'board.ts')).href)
    orch = await import(pathToFileURL(path.join(root, 'hooks', 'orch.ts')).href)
  } catch (e) { console.log('FAIL import: ' + e.message); process.exit(1) }

  await t('a dependant waits while its dependency is doing', () => {
    assert.deepStrictEqual(board.nextRunnable([mk('A', { status: 'doing' }), mk('B', { deps: ['A'] })]), [])
  })
  await t('a dependant waits while its dependency is in review', () => {
    assert.deepStrictEqual(board.nextRunnable([mk('A', { status: 'review' }), mk('B', { deps: ['A'] })]), [])
  })
  await t('a dependant waits for every dependency', () => {
    const items = [mk('A', { status: 'done' }), mk('B', { status: 'review' }), mk('C', { deps: ['A', 'B'] })]
    assert.deepStrictEqual(board.nextRunnable(items), [])
  })
  await t('a dependant runs once its dependency is done', () => {
    assert.deepStrictEqual(board.nextRunnable([mk('A', { status: 'done' }), mk('B', { deps: ['A'] })]), ['B'])
  })
  await t('canStart still refuses a dependant of an unfinished item', () => {
    const msg = board.canStart([mk('A', { status: 'review' }), mk('B', { deps: ['A'] })], 'B')
    assert.ok(msg && /waiting for A/.test(msg), String(msg))
    assert.strictEqual(board.canStart([mk('A', { status: 'done' }), mk('B', { deps: ['A'] })], 'B'), null)
  })

  await t('timeline: a failed item waiting in review is not marked done', () => {
    const failed = mk('F', { status: 'review', addedAt: 1000, startedAt: 2000, reviewAt: 5000, endedAt: 5000, handoff: { summary: 'codex unavailable', files: '', checks: '', issues: 'codex unavailable: error', status: 'blocked' } })
    const rows = board.timelineRows([failed, mk('X', { status: 'doing', addedAt: 1000, startedAt: 2000 })], 8000)
    assert.ok(!rows[0].bar.includes('✔'), 'review item shows a check mark: ' + rows[0].bar)
    assert.ok(!rows[1].bar.includes('✔'), 'running item shows a check mark: ' + rows[1].bar)
  })
  await t('timeline: a reworked item sent back to todo is not marked done', () => {
    const back = mk('R', { status: 'todo', addedAt: 1000, startedAt: 2000, rework: 1 })
    assert.ok(!board.timelineRows([back], 8000)[0].bar.includes('✔'))
  })
  await t('timeline: a done item ends with a check mark', () => {
    const done = mk('D', { status: 'done', addedAt: 1000, startedAt: 2000, endedAt: 6000 })
    const bar = board.timelineRows([done, mk('Z', { status: 'doing', addedAt: 1000, startedAt: 2000 })], 8000)[0].bar
    assert.ok(bar.includes('✔'), bar)
  })

  await t('removing an item only drops it from the deps of others', async () => {
    const b = { goal: 'g', state: 'approved', createdAt: 1, items: [mk('A'), mk('B'), mk('C', { deps: ['A', 'B'] }), mk('D', { deps: ['B'] }), mk('E')] }
    const h = { st: { board: cell(b) } }
    await orch.removeItem(h, 'A')
    const items = (await h.st.board.get()).items
    assert.deepStrictEqual(items.map(i => i.id), ['B', 'C', 'D', 'E'])
    assert.deepStrictEqual(items.find(i => i.id === 'C').deps, ['B'])
    assert.deepStrictEqual(items.find(i => i.id === 'D').deps, ['B'])
    assert.deepStrictEqual(board.nextRunnable(items).includes('C'), false)
  })

  for (const [n, ok, msg] of results) console.log((ok ? 'ok   ' : 'FAIL ') + n + (ok ? '' : ' :: ' + msg))
  const failed = results.filter(r => !r[1]).length
  console.log(failed === 0 ? `PASS ${results.length}/${results.length}` : `FAIL ${failed} of ${results.length}`)
  process.exit(failed === 0 ? 0 : 1)
})()
