import { expect, test } from 'claude-code/testing'

import type { Board, Item } from '../types'
import { AUTO_APPROVE_MS, type OrchHost, approvePlan, endOrchestration, maybeWake, rejectPlan, resetWake, scheduleAutoApprove, steerAgent } from './orch'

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
