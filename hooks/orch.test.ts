import { expect, test } from 'claude-code/testing'

import type { Board, Item } from '../types'
import { type Budget, type LaterItem, type Reading, startBudget } from './budget'
import { type UsageLog, emptyUsageLog, spentSince } from './usage'
import { projectKeepsOrchestrate } from './shared'
import { DEFAULT_CODING_ORDER, TIERS, agyLevel, escalateTier, nextCodingTier, parseCodingOrder, tierModel } from './board'
import { AUTO_APPROVE_MS, agentTagFor, type OrchHost, approvePlan, budgetAllowsAuto, budgetProtocolLine, dispatchWithBudget, onMeasure, recordTurnUsage, runBudgetCommand, endOrchestration, maybeWake, rejectPlan, resetWake, scheduleAutoApprove, startWorker, steerAgent } from './orch'

const item = (over: Partial<Item> = {}): Item =>
  ({ id: 'a', title: 't', goal: 'g', files: ['x.ts'], deps: [], tier: 'sonnet', size: 'S', check: 'c', status: 'review', rework: 0, notes: '', ...over }) as Item

function fake(board: Board | null) {
  const log = { soon: [] as string[], sends: [] as unknown[], timers: [] as { ms: number; fn: () => void }[], ack: '', submits: 0 }
  const state = { board }
  const h = {
    st: {
      board: { get: async () => state.board, set: async (f: (b: Board | null) => Board | null) => (state.board = f(state.board)) },
      orchestrate: { get: async () => true, set: async (f: (b: boolean) => boolean) => f(true) },
      task: { get: async () => null, set: async () => null },
    },
    clock: { after: (ms: number, fn: () => void) => void log.timers.push({ ms, fn }), now: async () => 0 },
    prompt: { submit: async () => void log.submits++ },
    ui: { toast: () => undefined },
    submitSoon: (t: string) => void log.soon.push(t),
    wakeAck: { get: async () => log.ack, set: async (s: string) => void (log.ack = s) },
    send: async (r: unknown) => void log.sends.push(r),
  } as unknown as OrchHost
  return { h, log, state }
}

const plan = (state: Board['state'] = 'proposed'): Board => ({ goal: 'g', state, items: [item({ status: 'todo' })], createdAt: 0 })

test('approvePlan (pane press or auto-approve timer, already a fresh frame) submits directly', async () => {
  const { h, log, state } = fake(plan())
  await approvePlan(h)
  expect(state.board?.state).toBe('approved')
  expect(log.submits).toBe(1)
})

test('rejectPlan submits directly', async () => {
  const { h, log } = fake(plan())
  await rejectPlan(h)
  expect(log.submits).toBe(1)
})

test('wake goes through submitSoon, is acked in the store, and is not doubled', async () => {
  const { h, log } = fake({ ...plan('approved'), items: [item()] })
  await maybeWake(h)
  await maybeWake(h)
  expect(log.soon.length).toBe(1)
  expect(log.ack).toBe('a:0')
  expect(log.submits).toBe(0)
})

test('resetWake and endOrchestration clear the ack so the next wake fires', async () => {
  const { h, log } = fake({ ...plan('approved'), items: [item()] })
  await maybeWake(h)
  await resetWake(h)
  expect(log.ack).toBe('')
  await maybeWake(h)
  expect(log.soon.length).toBe(2)
  await endOrchestration(h)
  expect(log.ack).toBe('')
})

test('auto-approve waits the timeout then approves once, and a rejected plan stays rejected', async () => {
  const { h, log, state } = fake(plan())
  scheduleAutoApprove(h)
  expect(log.timers[0]?.ms).toBe(AUTO_APPROVE_MS)
  expect(log.soon.length).toBe(0)
  state.board = { ...plan('rejected') }
  log.timers[0]?.fn()
  await Promise.resolve()
  expect(state.board.state).toBe('rejected')
  expect(log.soon.length).toBe(0)
})

test('steer sends straight to the agent with session.send({agentId})', async () => {
  const { h, log } = fake(null)
  await steerAgent(h, { id: 'p1', name: 'Mara', agentId: 'ag-7' }, 'use the cache')
  expect(log.sends).toEqual([{ to: { agentId: 'ag-7' }, text: 'Steering note from the user: use the cache' }])
  expect(log.soon.length).toBe(0)
})

test('steer without an agent goes to the lead via submitSoon', async () => {
  const { h, log } = fake(null)
  await steerAgent(h, { id: 'head', name: 'Head' }, 'hurry')
  await steerAgent(h, { id: 'p2', name: 'Ines' }, 'check it')
  expect(log.sends.length).toBe(0)
  expect(log.soon).toEqual(['hurry', 'Steering note for Ines: check it'])
})

// ---------- budget mode ----------

const H = 3_600_000
const T0 = Date.parse('2026-12-05T10:00:00Z')
const rd = (five: number, reset = T0 + 3 * H): Reading => [{ kind: 'five_hour', percentUsed: five, resetsAt: new Date(reset).toISOString() }]

function budgeted(board: Board, reading: Reading, now = T0) {
  const base = fake(board)
  const spawns: { prompt: string; subagentType?: string; model?: string }[] = []
  const cell = <T>(v: T) => {
    const c = { v, get: async () => c.v, set: async (f: (x: T) => T) => (c.v = f(c.v)) }
    return c
  }
  const bud = { budget: cell<Budget | null>(startBudget({ fiveHour: 10 }, rd(0), T0)), reading: cell<Reading>(reading), later: cell<LaterItem[]>([]) }
  const h = base.h as unknown as Record<string, any>
  h.bud = bud
  h.clock.now = async () => now
  h.agent = { spawn: async (a: (typeof spawns)[number]) => (spawns.push(a), { agentId: 'ag', model: a.model }) }
  h.ui.toast = (m: string) => void base.log.soon.push(`toast:${m}`)
  return { ...base, h: base.h, bud, spawns }
}
const todo = (over: Partial<Item> = {}): Board => ({ goal: 'g', state: 'approved', createdAt: 5, workdir: 'C:/w', items: [item({ status: 'todo', ...over })] })
const ok = () => null

test('Sonnet and Codex worker briefs require browser evidence for visible work', async () => {
  for (const tier of ['sonnet', 'codex'] as const) {
    const { h, spawns } = budgeted(todo({ tier, files: ['index.html'] }), rd(2))
    await startWorker(h, 'a')
    const brief = spawns[0]?.prompt.split('\n\nCodex runner:')[0]
    expect(brief).toContain('For visible work, open the page in a browser at viewport widths of 390 px and 1280 px.')
    expect(brief).toContain('In HANDOFF checks, report the measured scrollWidth vs innerWidth and what you saw at each width.')
    expect(brief).toContain('A visual check claim without this evidence counts as unchecked.')
  }
})

test('Codex runner uses temporary paths and waits for a terminal status before handing off', async () => {
  const { h, spawns } = budgeted(todo({ tier: 'codex' }), rd(2))
  await startWorker(h, 'a')
  const brief = spawns[0]?.prompt
  expect(brief).toContain('Codex runner: node "./scripts/codex.js" paths "C:/w" "a"')
  expect(brief).toContain('Write the brief to the returned briefFile under the OS temp directory.')
  expect(brief).toContain('run "C:/w" "<briefFile>" --detach using that absolute path')
  expect(brief).toContain('wait "<statusFile>" 540 using the absolute statusFile path printed by the launch')
  expect(brief).toContain('Call wait repeatedly until the status is done or failed. Never hand off while the status is running.')
  expect(brief).toContain("HANDOFF with Codex's lastReport and exitCode")
  expect(brief).toContain("On failed, include 'codex unavailable'")
})

test('budget stop denies dispatch and parks the asked items as todo with a later note', async () => {
  const { h, bud, state } = budgeted(todo(), rd(10))
  const out = await dispatchWithBudget(h, ['a'], ok)
  expect('deny' in out && out.deny).toContain('Budget reached')
  expect(state.board?.items[0]?.status).toBe('todo')
  expect(state.board?.items[0]?.notes).toBe('later: budget')
  expect(bud.later.v.map(q => q.id)).toEqual(['a'])
})

test('budget slow starts opus items on sonnet and says so', async () => {
  const { h, spawns } = budgeted(todo({ tier: 'opus' }), rd(8))
  const out = await dispatchWithBudget(h, ['a'], ok)
  expect(spawns[0]?.subagentType).toBe('mission-control:worker-sonnet')
  expect('lines' in out && out.lines.join(' ')).toContain('started on sonnet')
})

test('no budget leaves dispatch as it was', async () => {
  const { h, spawns, bud } = budgeted(todo({ tier: 'opus' }), rd(8))
  bud.budget.v = null
  await dispatchWithBudget(h, ['a'], ok)
  expect(spawns[0]?.subagentType).toBe('mission-control:worker-opus')
})

test('windows reset wakes the lead once with the later items', async () => {
  const { h, bud, log, state } = budgeted(todo(), rd(10), T0)
  await dispatchWithBudget(h, ['a'], ok)
  const after = T0 + 4 * H
  ;(h as any).clock.now = async () => after
  await onMeasure(h, rd(1, after + 5 * H))
  await onMeasure(h, rd(1, after + 5 * H))
  expect(log.soon.filter(t => t === 'Budget windows reset; later items runnable: a').length).toBe(1)
  expect(bud.later.v.length).toBe(0)
  expect(state.board?.items[0]?.notes).toBe('')
})

test('typed /budget sets, shows and clears', async () => {
  const { h, bud } = budgeted(todo(), rd(3))
  bud.budget.v = null
  expect(await runBudgetCommand(h, '5h 30% week 10%')).toContain('Budget set')
  expect((bud.budget.v as Budget | null)?.fiveHour?.cap).toBe(30)
  expect(await runBudgetCommand(h, '')).toContain('5h')
  expect(await runBudgetCommand(h, 'later fix docs')).toContain('Parked')
  expect(await runBudgetCommand(h, 'off')).toContain('off')
  expect(bud.budget.v).toBeNull()
})

test('protocol line and auto-approve gate', async () => {
  const { h, bud } = budgeted(todo(), rd(2))
  expect(await budgetProtocolLine(h)).toContain('points left')
  expect(await budgetAllowsAuto(h, 0.5, 2)).toBe(true)
  expect(await budgetAllowsAuto(h, 0.5, undefined)).toBe(false)
  bud.reading.v = rd(9)
  expect(await budgetAllowsAuto(h, 0.5, 2)).toBe(false)
})

test('usage rows carry the run id and the budget setAt', async () => {
  const { h } = budgeted(todo(), rd(2))
  let log: UsageLog = emptyUsageLog()
  const sink = { read: async () => log, write: async (l: UsageLog) => void (log = l) }
  const usage = { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 0, cache_creation_input_tokens: 0, model: 'sonnet' }
  await recordTurnUsage(h, { usage }, 'build', sink, { goal: 'ship it', startedAt: 7 })
  await recordTurnUsage(h, { usage }, undefined, sink, null)
  expect(log.rows?.[0]?.runId).toBe('ship:ship it@7')
  expect(log.rows?.[1]?.runId).toBe('plan:5')
  expect(log.rows?.[0]?.budgetSetAt).toBe(T0)
  expect(spentSince(log, T0).tokens).toBe(30)
})

test('agentTagFor names role agents by subagent type', () => {
  const types = { s1: 'mission-control:scout', e1: 'Explore' }
  expect(agentTagFor(null, 's1', types)).toEqual({ kind: 'role', id: 'scout' })
  expect(agentTagFor(null, 'e1', types)).toEqual({ kind: 'role', id: 'Explore' })
  expect(agentTagFor(null, 'zz', types)).toEqual({ kind: 'other', id: 'zz' })
  expect(agentTagFor(null, undefined, types)).toEqual({ kind: 'lead', id: '' })
  expect(agentTagFor(null, 's1')).toEqual({ kind: 'other', id: 's1' })
})

test('a finished board keeps Orchestrate on only when the project config asks for it', async () => {
  const host = (text: string | null) => ({
    session: { cwd: async () => 'C:\\proj\\' },
    fs: { read: async (p: string) => { if (text === null || p !== 'C:/proj/.mission-control.json') throw new Error('ENOENT'); return text } },
  }) as unknown as Parameters<typeof projectKeepsOrchestrate>[0]
  expect(await projectKeepsOrchestrate(host('{"orchestrate": true}'))).toBe(true)
  expect(await projectKeepsOrchestrate(host('{"orchestrate": false}'))).toBe(false)
  expect(await projectKeepsOrchestrate(host('not json'))).toBe(false)
  expect(await projectKeepsOrchestrate(host(null))).toBe(false)
})

test('agy is a valid tier and spawns on the haiku runner', () => {
  expect(TIERS).toContain('agy')
  expect(tierModel('agy')).toBe('haiku')
})

test('agy runner uses scripts/agy.js with the level by size and says agy unavailable', async () => {
  for (const [size, level] of [['S', 'high'], ['M', 'high'], ['L', 'xhigh']] as const) {
    const { h, spawns } = budgeted(todo({ tier: 'agy', size }), rd(2))
    await startWorker(h, 'a')
    const brief = spawns[0]?.prompt ?? ''
    expect(spawns[0]?.subagentType).toBe('mission-control:worker-agy')
    expect(brief).toContain('Agy runner: node "./scripts/agy.js" paths "C:/w" "a"')
    expect(brief).toContain(`run "C:/w" "<briefFile>" --level ${level} --detach`)
    expect(brief).toContain("include 'agy unavailable'")
  }
})

test('agy level is xhigh after a rework, high for a first M run', () => {
  expect(agyLevel({ size: 'M', rework: 0 })).toBe('high')
  expect(agyLevel({ size: 'M', rework: 1 })).toBe('xhigh')
})

test('fallback order is codex, agy, sonnet by default and follows a custom order', () => {
  expect(DEFAULT_CODING_ORDER).toEqual(['codex', 'agy', 'claude'])
  expect(nextCodingTier('codex')).toBe('agy')
  expect(nextCodingTier('agy')).toBe('sonnet')
  expect(nextCodingTier('codex', ['codex', 'claude', 'agy'])).toBe('sonnet')
  expect(nextCodingTier('agy', ['agy', 'codex', 'claude'])).toBe('codex')
  const un = { summary: '', files: '', checks: '', issues: 'agy unavailable: no login' }
  expect(escalateTier({ tier: 'agy', rework: 0, handoff: un })).toBe('sonnet')
  expect(escalateTier({ tier: 'agy', rework: 0 })).toBe('agy')
  expect(escalateTier({ tier: 'agy', rework: 1 })).toBe('sonnet')
  expect(escalateTier({ tier: 'codex', rework: 0 }, ['codex', 'agy', 'claude'])).toBe('agy')
})

test('coding order parsing keeps valid tiers and defaults otherwise', () => {
  expect(parseCodingOrder(['agy', 'claude', 'agy', 'x'])).toEqual(['agy', 'claude'])
  expect(parseCodingOrder([])).toEqual(['codex', 'agy', 'claude'])
  expect(parseCodingOrder(undefined)).toEqual(['codex', 'agy', 'claude'])
})
