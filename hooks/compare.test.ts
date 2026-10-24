import { expect, test } from 'claude-code/testing'

import { costOf, estimateSavings, parallelism, priceKey, workerCost } from './board'
import type { Item } from './board'
import { compareModes, modeStats, runVs } from './lib'
import type { LedgerTask } from './lib'
import { drawLedger } from './ui/ledger'

const near = (a: number | undefined, b: number) => Math.abs((a ?? Number.NaN) - b) < 1e-6
const tok = (input: number, output: number, cacheRead: number, cacheWrite: number) => ({ input, output, cacheRead, cacheWrite })

const item = (id: string, extra: Partial<Item> = {}): Item => ({
  id,
  title: id,
  goal: '',
  files: [],
  deps: [],
  tier: 'sonnet',
  size: 'M',
  check: '',
  status: 'done',
  rework: 0,
  notes: '',
  ...extra,
})

const task = (id: string, level: LedgerTask['level'], usd: number, minutes: number, orch = false): LedgerTask => ({
  id,
  title: `task ${id}`,
  level,
  score: 2,
  startedAt: 0,
  endedAt: minutes * 60000,
  usd,
  toolCalls: { small: 5, medium: 30, big: 100 }[level],
  subToolCalls: 0,
  main: tok(10, 50000, 5_000_000, 100000),
  sub: orch ? tok(10, 30000, 3_000_000, 200000) : tok(0, 0, 0, 0),
  agents: orch ? 6 : 0,
  models: [],
  ...(orch
    ? { orch: { items: 7, saved: 0.28, coord: 1.9, verdict: 'v', workerUsd: 1.1, startupUsd: 0.7, sumMs: 420000, wallMs: 200000 } }
    : {}),
})

test('picks the rate card by model id', () => {
  expect(priceKey('claude-haiku-5-5')).toBe('haiku5')
  expect(priceKey('claude-haiku-4-5-20251001')).toBe('haiku4')
  expect(priceKey('haiku')).toBe('haiku5')
  expect(priceKey('claude-sonnet-5-5')).toBe('sonnet5')
  expect(priceKey('claude-sonnet-4-6')).toBe('sonnet4')
  expect(priceKey('claude-opus-5-5')).toBe('opus55')
  expect(priceKey('claude-opus-4-8')).toBe('opus5')
  expect(priceKey('claude-fable-5-1')).toBe('fable')
  // Haiku 5.5 is a tenth of Haiku 4.5 on the same tokens
  const t = tok(1_000_000, 1_000_000, 0, 0)
  expect(Math.round((costOf(t, 'haiku4') / costOf(t, 'haiku5')) * 10) / 10).toBe(10)
})

test('worker cost and its start-up share', () => {
  const w = workerCost(item('A', { model: 'claude-sonnet-5-5', usage: tok(0, 1_000_000, 0, 1_000_000) }))
  expect(near(w.usd, 12.5)).toBe(true)
  expect(near(w.startup, 2.5)).toBe(true)
  expect(workerCost(item('B'))).toEqual({ usd: 0, startup: 0 })
})

test('savings use the right rate for each worker', () => {
  const items = [item('A', { model: 'claude-haiku-5-5', usage: tok(1_000_000, 1_000_000, 0, 0) })]
  const s = estimateSavings(items, 'claude-sonnet-5-5', tok(0, 0, 0, 0))
  expect(near(s.workerActual, 0.6)).toBe(true)
  expect(near(s.workerAtHarness, 12)).toBe(true)
  expect(near(s.saved, 11.4)).toBe(true)
})

test('parallel time merges overlaps', () => {
  const items = [
    item('A', { ownerKind: 'agent', startedAt: 0, endedAt: 100 }),
    item('B', { ownerKind: 'agent', startedAt: 50, endedAt: 150 }),
    item('C', { ownerKind: 'agent', startedAt: 300, endedAt: 400 }),
    item('D', { ownerKind: 'chat', startedAt: 0, endedAt: 1000 }),
    item('E', { ownerKind: 'agent', startedAt: 10 }),
  ]
  expect(parallelism(items)).toEqual({ sumMs: 300, wallMs: 250, savedMs: 50 })
  expect(parallelism([])).toEqual({ sumMs: 0, wallMs: 0, savedMs: 0 })
})

test('compares normal against orchestrated, like for like', () => {
  const normal = [task('a', 'small', 2.0, 10), task('b', 'small', 3.0, 20), task('c', 'big', 5, 40)]
  const orch = [task('d', 'small', 2.5, 12, true)]
  const c = compareModes([...normal, ...orch])
  expect(c.normal.count).toBe(3)
  expect(c.orch.count).toBe(1)
  expect(c.likeForLike.length).toBe(1)
  expect(c.likeForLike[0]?.level).toBe('small')
  // normal small average is $2.50 and 15 min; orchestrated was $2.50 and 12 min
  expect(near(c.savedUsd ?? Number.NaN, 0)).toBe(true)
  expect(c.savedMs).toBe(3 * 60000)
  const none = compareModes([task('a', 'big', 5, 40), task('d', 'small', 2.5, 12, true)])
  expect(none.savedUsd).toBe(null)
  expect(modeStats([]).count).toBe(0)
  expect(modeStats([{ ...task('x', 'small', 1, 1), usd: undefined }]).count).toBe(0)
})

test('the ledger draws the versus table', () => {
  const part = (name: string) => (props: Record<string, unknown>) => ({ name, props })
  const kit = { Box: part('Box'), Text: part('Text'), Button: part('Button') } as never
  const acts = { copy: () => undefined, clear: () => undefined }

  const lacking = JSON.stringify(
    drawLedger(kit, { width: 70, usd: 1, pct: 10, task: null, history: [task('a', 'small', 2, 10)] }, acts),
  )
  expect(lacking).toContain('No normal task of the same size')

  const history = [task('d', 'small', 2.99, 15.7, true), task('b', 'small', 2.94, 15.4)]
  const text = JSON.stringify(drawLedger(kit, { width: 70, usd: 3, pct: 40, task: null, history }, acts))
  expect(text).toContain('THIS RUN VS INLINE')
  expect(text).toContain('by orchestrating (estimate)')
  expect(text).toContain('LAST ORCHESTRATED RUN')
  expect(text).toContain('PAST TASKS, SAME SIZE')
  expect(text).toContain('parallel')
})

test('one orchestrated run against its own inline estimate', () => {
  const t = task('d', 'big', 6.26, 23, true)
  const v = runVs(t)
  expect(v === null).toBe(false)
  expect(near(v?.savedUsd, 0.28)).toBe(true)
  expect(near(v?.inlineUsd, 6.54)).toBe(true)
  expect(v?.savedMs).toBe(220000)
  expect(v?.inlineMs).toBe(23 * 60000 + 220000)
  expect(runVs(task('a', 'small', 1, 1))).toBe(null)
})
