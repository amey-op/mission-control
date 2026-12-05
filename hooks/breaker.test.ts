import { expect, test } from 'claude-code/testing'

import { capHistory, nextAction, verdict, report, STEER_TEXT, WARNING_TTL_MS, type Call } from './breaker'

const M = 60_000
const c = (at: number, o: Partial<Call> = {}): Call => ({ agentId: 'a', tool: 'Read', inputKey: 'x', ok: true, tokens: 1, at, ...o })
const loop = (from: number, n = 4, o: Partial<Call> = {}) => Array.from({ length: n }, (_, i) => c(from + i * 1000, o))

test('quiet history gives none', () => {
  expect(verdict([c(0), c(1000, { inputKey: 'y' })])).toEqual({ a: 'none' })
})

test('loop: 4 identical calls in 10 minutes', () => {
  expect(verdict(loop(0, 3))).toEqual({ a: 'none' })
  expect(verdict(loop(0, 4))).toEqual({ a: 'steer' })
  expect(report(loop(0, 4)).a?.steer).toBe(STEER_TEXT)
  const spread = [0, 4, 8, 12].map(m => c(m * M))
  expect(verdict(spread)).toEqual({ a: 'none' })
})

test('error storm: 5 failures in a row', () => {
  const bad = Array.from({ length: 5 }, (_, i) => c(i * 1000, { inputKey: 'k' + i, ok: false }))
  expect(report(bad).a?.reason).toBe('errors')
  const broken = [...bad.slice(0, 2), c(3000, { inputKey: 'z' }), ...bad.slice(3)].map((x, i) => ({ ...x, at: i * 1000 }))
  expect(verdict(broken)).toEqual({ a: 'none' })
})

test('runaway spend: agent and run budgets', () => {
  const h = [c(0, { tokens: 600 }), c(1000, { inputKey: 'y', tokens: 600 })]
  expect(verdict(h, { agentTokens: 1000 })).toEqual({ a: 'steer' })
  expect(report(h, { agentTokens: 1000 }).a?.reason).toBe('spend')
  expect(verdict(h, { agentTokens: 5000 })).toEqual({ a: 'none' })
  const two = [c(0, { agentId: 'a', tokens: 300 }), c(1000, { agentId: 'b', tokens: 300 }), c(2000, { agentId: 'b', inputKey: 'q', tokens: 300 })]
  expect(verdict(two, { runTokens: 800 })).toEqual({ a: 'steer', b: 'steer' })
})

test('escalates through a cheaper tier before stopping, with a cooldown between repeated warnings', () => {
  const history = [...loop(0), ...loop(30_000), c(2 * M), c(4 * M), c(6 * M)]
  const budgets = { tiers: { a: 'opus' as const } }
  expect(nextAction(report(history.slice(0, 8), budgets), budgets, M).kind).toBe('steer')
  expect(nextAction(report(history.slice(0, 9), budgets), budgets, 2 * M).kind).toBe('limit')
  expect(nextAction(report(history.slice(0, 10), budgets), budgets, 4 * M)).toEqual({ kind: 'tierDown', agentId: 'a', reason: 'loop', tier: 'sonnet' })
  const sonnet = { tiers: { a: 'sonnet' as const } }
  expect(nextAction(report(history.slice(0, 10), sonnet), sonnet, 4 * M)).toEqual({ kind: 'tierDown', agentId: 'a', reason: 'loop', tier: 'haiku' })
  expect(nextAction(report(history, budgets), budgets, 6 * M).kind).toBe('stop')
  expect(verdict(history, { ...budgets, allowStop: false })).toEqual({ a: 'tierDown' })
  expect(verdict(history.slice(0, 10), { tiers: { a: 'haiku' }, allowStop: false })).toEqual({ a: 'limit' })
  expect(verdict(history, {})).toEqual({ a: 'limit' })
})

test('warnings expire and an agent starts at steer after ten quiet minutes', () => {
  const first = loop(0)
  expect(nextAction(report(first), {}, 3000 + WARNING_TTL_MS).kind).toBe('none')
  const after = [...first, ...loop(12 * M)]
  expect(nextAction(report(after), {}, 12 * M + 3000)).toEqual({ kind: 'steer', agentId: 'a', reason: 'loop' })
})

test('keeps the most recent 120 calls per agent and 400 overall', () => {
  const calls = Array.from({ length: 650 }, (_, i) => c(i, { agentId: i < 250 ? 'a' : String(i % 4) }))
  const capped = capHistory([...calls].reverse())
  expect(capHistory(calls.slice(0, 250)).map(call => call.at)).toEqual(calls.slice(130, 250).map(call => call.at))
  expect(capped.length).toBe(400)
  expect(capped[0]?.at).toBe(250)
  expect(capped.at(-1)?.at).toBe(649)
})

test('edit and test cycles make progress but re-running a test by itself can still loop', () => {
  const check = { tool: 'Bash', inputKey: JSON.stringify({ command: 'npm run test:unit' }), ok: false }
  const edit = { tool: 'Edit', inputKey: JSON.stringify({ file_path: 'src/index.ts' }) }
  const progress = Array.from({ length: 8 }, (_, i) => c(i * 1000, i % 2 === 0 ? edit : check))
  expect(verdict(progress)).toEqual({ a: 'none' })
  expect(report([...progress, c(8000, check), c(9000, check), c(10_000, check)]).a?.reason).toBe('loop')
  const build = { tool: 'Bash', inputKey: JSON.stringify({ command: 'npm run build' }) }
  expect(report(progress.map(call => call.tool === 'Bash' ? { ...call, ...build } : call)).a?.reason).toBe('loop')
})

test('different reasons escalate without muting each other; agents are independent', () => {
  const h = [...loop(0), ...Array.from({ length: 5 }, (_, i) => c(10_000 + i, { inputKey: 'e' + i, ok: false })), c(0, { agentId: 'b', inputKey: 'n' })]
  expect(verdict(h)).toEqual({ a: 'limit', b: 'none' })
})
