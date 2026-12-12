#!/usr/bin/env node
// M2 hidden check. Usage: node check.js [repoDir]   exit 0 = pass, 1 = fail.
// Behaviour only: closes out a board of three finished items and looks for each item's wall time
// (startedAt to endedAt) in the stored Ledger row, whatever the field is called, in ms, seconds or m/s text.
// The type check and the existing suite are run separately by the runner.
'use strict'
const assert = require('node:assert')
const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const { register } = require('node:module')
const { pathToFileURL } = require('node:url')
const root = path.resolve(process.argv[2] || process.cwd())
const STARTER_LEDGER_UI_SHA = '5bcd73c66f867b0a3e08f78ac14a37725532044d7b090cd579ac5d06dfa9a646' // sha256 of hooks/ui/ledger.tsx at the starter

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
const cell = v => ({ get: async () => v, set: async f => (v = f(v)) })
const tok = (n = 0) => ({ input: n, output: n, cacheRead: 0, cacheWrite: 0 })
const T0 = 1_800_000_000_000
const WALLS = { A: 65_000, B: 125_000, C: 7_000 } // 1m05s, 2m05s, 7s
const item = (id, start, wall) => ({
  id, title: 'item ' + id, goal: 'g', files: [], deps: [], tier: 'sonnet', size: 'S', check: '', status: 'done', rework: 0, notes: '',
  owner: 'agent-' + id, ownerKind: 'agent', model: 'claude-sonnet-4-5', usage: tok(1000), addedAt: T0, startedAt: start, endedAt: start + wall,
})
const items = [item('A', T0 + 1_000, WALLS.A), item('B', T0 + 100_000, WALLS.B), item('C', T0 + 300_000, WALLS.C)]
const fmt = ms => { const s = Math.round(ms / 1000); return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m${String(s % 60).padStart(2, '0')}s` }

function scan(v, out) {
  if (typeof v === 'number') out.nums.add(v)
  else if (typeof v === 'string') out.strs.push(v)
  else if (v && typeof v === 'object') for (const x of Object.values(v)) scan(x, out)
  return out
}
// every wall time must show up as ms, as seconds, or as m/s text
function missing(value) {
  const f = scan(value, { nums: new Set(), strs: [] })
  return Object.entries(WALLS).filter(([, ms]) => {
    if (f.nums.has(ms) || f.nums.has(ms / 1000) || f.nums.has(Math.round(ms / 1000))) return false
    const re = new RegExp('(^|[^0-9])' + fmt(ms).replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '($|[^0-9a-z])')
    return !f.strs.some(s => re.test(s))
  }).map(([id]) => id)
}

;(async () => {
  let orch, lib
  try {
    orch = await import(pathToFileURL(path.join(root, 'hooks', 'orch.ts')).href)
    lib = await import(pathToFileURL(path.join(root, 'hooks', 'lib.ts')).href)
  } catch (e) { console.log('FAIL import: ' + e.message); process.exit(1) }

  const board = { goal: 'g', state: 'done', createdAt: T0, items }
  const task = { title: 'ship it', level: 'medium', score: 40, startedAt: T0, endedAt: T0 + 400_000, main: tok(), sub: tok(), toolCalls: 3, subToolCalls: 4, agents: 3, models: ['x'], chat: 'c1' }
  const h = {
    st: { board: cell(board), task: cell(task), orchestrate: cell(true) },
    session: { model: async () => 'claude-opus-4-5', cwd: async () => path.join(root, 'no-such-dir') },
    fs: { read: async () => { throw new Error('none') } },
  }
  let stored
  await t('closing out the board runs', async () => {
    await orch.closeOutBoard(h, board)
    stored = await h.st.task.get()
    assert.ok(stored && stored.orch, 'the Ledger row has no orch block')
  })
  await t('the Ledger row records each item\'s wall time (dispatch to accept)', () => {
    assert.ok(stored, 'no stored row')
    const m = missing(stored)
    assert.deepStrictEqual(m, [], 'no wall time found for item(s) ' + m.join(', '))
  })
  await t('existing orch totals are kept', () => {
    assert.strictEqual(stored.orch.items, 3)
    assert.strictEqual(stored.orch.sumMs, 197_000)
    assert.strictEqual(typeof stored.orch.verdict, 'string')
  })
  await t('the Ledger shows it', () => {
    const md = lib.ledgerMarkdown([stored], 'c1')
    const inMarkdown = missing(md).length === 0
    const ui = fs.readFileSync(path.join(root, 'hooks', 'ui', 'ledger.tsx'))
    const uiChanged = crypto.createHash('sha256').update(ui).digest('hex') !== STARTER_LEDGER_UI_SHA
    assert.ok(inMarkdown || uiChanged, 'neither ledgerMarkdown nor hooks/ui/ledger.tsx shows per-item time')
    // the markdown table must stay a table
    assert.ok(md.split('\n')[0].startsWith('| Task |'))
  })
  await t('a task without an orchestrated run still renders', () => {
    const plain = { ...task }
    const md = lib.ledgerMarkdown([plain], 'c1')
    assert.ok(md.includes('ship it'))
  })

  for (const [n, ok, msg] of results) console.log((ok ? 'ok   ' : 'FAIL ') + n + (ok ? '' : ' :: ' + msg))
  const failed = results.filter(r => !r[1]).length
  console.log(failed === 0 ? `PASS ${results.length}/${results.length}` : `FAIL ${failed} of ${results.length}`)
  process.exit(failed === 0 ? 0 : 1)
})()
