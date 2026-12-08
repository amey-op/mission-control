import { expect, test } from 'claude-code/testing'

import type { Board, ShipRun } from '../types'
import { applyAgentDone, normalizeItems } from './board'
import { finishShipCritic, shipScoreLines, shipStartCommand, shipWorkerReview, type ShipCommandHost, type ShipPlanRun } from './shipcmd'

test('a second ship_start for a live run says not to start another scout', async () => {
  let run: ShipRun | null = { goal: 'timer', phase: 'scout', scouts: {} }
  const h = { ship: { get: async () => run, set: async (f: (r: ShipRun | null) => ShipRun | null) => { run = f(run) } } } as unknown as Parameters<typeof shipStartCommand>[0]
  const first = await shipStartCommand(h, { args: 'timer' })
  expect(first.result).toContain('carry on with its first step')
  expect(run?.toolStarted).toBe(true)
  const second = await shipStartCommand(h, { args: 'timer' })
  expect(second.result).toContain('Do NOT start the scout again')
})

function reviewHarness(ship: ShipPlanRun | null, file = 'index.html') {
  let board: Board | null = {
    goal: 'timer', state: 'approved', createdAt: 10, workdir: '/timer',
    items: normalizeItems([{ id: 'build', title: 'Timer', goal: 'Open http://localhost:3000. Use a blue palette.', files: [file], check: 'npm test' }], 10),
  }
  let wakeAck = ''
  const wakes: string[] = []
  const spawns: { subagentType: string; prompt: string }[] = []
  const h = {
    ship: { get: async () => ship, set: async (f: (r: ShipRun | null) => ShipRun | null) => { ship = f(ship) } },
    st: { board: { get: async () => board, set: async (f: (b: Board | null) => Board | null) => { board = f(board) } } },
    agent: { spawn: async (args: typeof spawns[number]) => { spawns.push(args); return { agentId: `agent-${spawns.length}`, model: 'sonnet' } } },
    clock: { now: async () => 20 },
    wakeAck: { get: async () => wakeAck, set: async (sig: string) => { wakeAck = sig } },
    submitSoon: (message: string) => wakes.push(message),
  } as unknown as ShipCommandHost
  const handoff = (owner: string, summary: string) => {
    const b = board!
    const first = b.items.find(i => i.status !== 'done')?.id
    const items = b.items.map(i => (i.id === first ? { ...i, owner, status: 'doing' as const } : i))
    board = { ...b, items: applyAgentDone(items, owner, `HANDOFF\nsummary: ${summary}\nchecks: npm test passed`, undefined, 20).items }
  }
  return { h, handoff, spawns, wakes, item: () => board!.items[0]!, phase: () => ship?.phase }
}

const building: ShipPlanRun = { goal: 'timer', phase: 'build', startedAt: 8, boardCreatedAt: 10, scouts: {} }

test('visible ship hand-off waits for the critic and a 9 with no defects auto-accepts with one combined wake', async () => {
  const { h, handoff, spawns, wakes, item, phase } = reviewHarness(building)
  handoff('worker', 'Built the timer')
  await Promise.all([shipWorkerReview(h, 'worker'), shipWorkerReview(h, 'worker')])
  expect(spawns.length).toBe(1)
  expect(spawns[0]?.subagentType).toBe('mission-control:critic')
  expect(spawns[0]?.prompt).toContain('http://localhost:3000')
  expect(wakes.length).toBe(0)

  await finishShipCritic(h, 'agent-1', 'SCORE 9/10\nDEFECTS\nnone\nVERDICT accept')
  await finishShipCritic(h, 'agent-1', 'SCORE 9/10\nDEFECTS\nnone\nVERDICT accept')
  expect(item().status).toBe('done')
  expect(phase()).toBe('integrate')
  expect(wakes.length).toBe(1)
  expect(wakes[0]).toContain('build: 9/10')
  expect(wakes[0]).toContain('call ship_checks')
})

test('an 8 with only a minor defect auto-accepts', async () => {
  const { h, handoff, spawns, wakes, item } = reviewHarness(building)
  handoff('worker', 'Built the timer')
  await shipWorkerReview(h, 'worker')
  await finishShipCritic(h, 'agent-1', 'SCORE 8/10\nDEFECTS\n[minor] Reset spacing varies\nVERDICT accept')
  expect(item().status).toBe('done')
  expect(spawns.length).toBe(1)
  expect(wakes[0]).toContain('build: 8/10\n  [minor] Reset spacing varies')
})

test('an 8 with a blocking defect reworks with blockers first and accepts the fresh score', async () => {
  const { h, handoff, spawns, wakes, item } = reviewHarness(building)
  handoff('worker', 'First build')
  await shipWorkerReview(h, 'worker')
  await finishShipCritic(h, 'agent-1', 'SCORE 8/10\nDEFECTS\n[minor] Reset spacing varies\n[blocking] Tiles clip on phones\nVERDICT accept')
  expect(item().rework).toBe(1)
  expect(item().status).toBe('doing')
  expect(spawns[1]?.prompt).toContain('1. [blocking] Tiles clip on phones\n2. [minor] Reset spacing varies')
  expect(wakes.length).toBe(0)

  handoff('agent-2', 'Updated timer')
  await shipWorkerReview(h, 'agent-2')
  await finishShipCritic(h, 'agent-3', 'SCORE 9/10')
  expect(item().status).toBe('done')
  expect(item().rework).toBe(1)
  expect(wakes[0]).toContain('build: 9/10')
})

test('a low score dispatches the defects once and wakes only for the fresh final score', async () => {
  const { h, handoff, spawns, wakes, item } = reviewHarness(building)
  handoff('worker', 'First build')
  await shipWorkerReview(h, 'worker')
  const review = 'SCORE 7.5/10\nDEFECTS\n1. Timer overflows on mobile\n2. Reset button clips\nVERDICT rework'
  await Promise.all([finishShipCritic(h, 'agent-1', review), finishShipCritic(h, 'agent-1', review)])
  expect(item().rework).toBe(1)
  expect(item().status).toBe('doing')
  expect(spawns[1]?.prompt).toContain('Timer overflows on mobile')
  expect(spawns[1]?.prompt).toContain('Reset button clips')
  expect(wakes.length).toBe(0)

  handoff('agent-2', 'Updated timer')
  await shipWorkerReview(h, 'agent-2')
  expect(spawns[2]?.prompt).toContain('score-only')
  await finishShipCritic(h, 'agent-3', 'SCORE 7/10')
  expect(item().status).toBe('review')
  expect(item().rework).toBe(1)
  expect(spawns.length).toBe(3)
  expect(wakes.length).toBe(1)
  expect(wakes[0]).toContain('Critic scored 7/10. Rework used.')
  expect(wakes[0]).toContain('Updated timer')
})

test('normal orchestration and non-visual ship hand-offs still wake the lead for manual review', async () => {
  for (const [run, file] of [[null, 'index.html'], [{ ...building, boardCreatedAt: 9 }, 'index.html'], [building, 'logic.js']] as const) {
    const { h, handoff, spawns, wakes, item } = reviewHarness(run, file)
    handoff('worker', 'Ready')
    await shipWorkerReview(h, 'worker')
    expect(spawns.length).toBe(0)
    expect(wakes.length).toBe(1)
    expect(wakes[0]).toContain('new handoffs to review')
    expect(item().status).toBe('review')
  }
})

test('an invalid critic score leaves the hand-off for manual review', async () => {
  const { h, handoff, spawns, wakes, item } = reviewHarness(building)
  handoff('worker', 'Built the timer')
  await shipWorkerReview(h, 'worker')
  await finishShipCritic(h, 'agent-1', 'SCORE 80/10\nVERDICT accept')
  expect(item().status).toBe('review')
  expect(item().rework).toBe(0)
  expect(spawns.length).toBe(1)
  expect(wakes.length).toBe(1)
  expect(wakes[0]).toContain('no valid score')
})

test('after an auto-accept the next runnable item is dispatched without waking the lead, then one compact end wake', async () => {
  const { h, handoff, spawns, wakes } = reviewHarness(building)
  const hb = h as unknown as { st: { board: { get: () => Promise<Board | null>; set: (f: (b: Board | null) => Board | null) => Promise<void> } } }
  await hb.st.board.set(b => b && {
    ...b, items: normalizeItems([
      { id: 'build', title: 'Timer', goal: 'Open http://localhost:3000.', files: ['index.html'], check: 'npm test' },
      { id: 'polish', title: 'Polish', goal: 'Polish it.', files: ['index.html'], check: 'npm test', deps: ['build'] },
    ], 10),
  })
  handoff('worker', 'Built the timer')
  await shipWorkerReview(h, 'worker')
  await finishShipCritic(h, 'agent-1', 'SCORE 9/10\nDEFECTS\n[minor] a\n[minor] b\n[minor] c\n[minor] d\nVERDICT accept')
  const items = () => hb.st.board.get().then(b => b!.items)
  expect(wakes.length).toBe(0)
  expect((await items())[0]?.status).toBe('done')
  expect((await items())[1]?.status).toBe('doing')
  expect(spawns.length).toBe(2)
  expect(spawns[1]?.prompt).toContain('Polish')

  handoff('agent-2', 'Polished')
  await hb.st.board.set(b => b && { ...b, items: b.items.map(i => (i.id === 'polish' ? { ...i, owner: 'worker', status: 'review' as const } : i)) })
  await shipWorkerReview(h, 'worker')
  await finishShipCritic(h, 'agent-3', 'SCORE 10/10')
  expect(wakes.length).toBe(1)
  expect(wakes[0]).toContain('build: 9/10')
  expect(wakes[0]).toContain('polish: 10/10')
  expect(wakes[0]).toContain('call ship_checks')
  expect(wakes[0]).not.toContain('[minor] d')
})

test('shipScoreLines caps defects at three lines per item and a ship wake stays short', async () => {
  const text = shipScoreLines([{ id: 'a', reviewNotes: 'Critic scored 9/10.\nd1\nd2\nd3\nd4' }] as never)
  expect(text.split('\n').length).toBe(4)
  expect(text).not.toContain('d4')
  const { h, handoff, wakes } = reviewHarness(building)
  handoff('worker', 'x'.repeat(900))
  await shipWorkerReview(h, 'worker')
  await finishShipCritic(h, 'agent-1', 'SCORE 7/10')
  await finishShipCritic(h, 'agent-1', 'SCORE 7/10')
  expect((wakes[0] ?? '').length).toBeLessThan(500)
})
