import { expect, test } from 'claude-code/testing'

import type { Board, Item, ShipRun } from '../types'
import { officeTick, type OfficeBridgeHost } from './officebridge'
import type { UsageRowOut } from './usage'

const officeDir = '/home/.claude/boards/office'

function officeHost(board: Board, sessionLog?: string) {
  const current = { board, ship: null as ShipRun | null, at: 1000, chat: 'test' }
  const files = new Map<string, string>()
  const store = new Map<string, unknown>()
  const h = {
    env: { profile: async () => '/home' },
    session: { id: async () => current.chat, cwd: async () => '/project' },
    clock: { now: async () => current.at },
    st: { board: { get: async () => current.board } },
    ship: { get: async () => current.ship },
    fs: {
      read: async (p: string) => {
        const data = files.get(p)
        if (data === undefined) throw new Error(`Missing file ${p}`)
        return data
      },
      write: async (p: string, data: string) => void files.set(p, data),
      rename: async (a: string, b: string) => {
        files.set(b, files.get(a)!)
        files.delete(a)
      },
      list: async (p: string) => p === '/home/.codex/sessions' && sessionLog
        ? [{ name: 'test.jsonl', kind: 'file', mtimeMs: 1 }]
        : [],
    },
    store: { get: async (k: string) => store.get(k), set: async (k: string, v: unknown) => void store.set(k, v) },
  } as unknown as OfficeBridgeHost
  if (sessionLog) files.set('/home/.codex/sessions/test.jsonl', sessionLog)
  return { h, files, current, read: (name: string) => JSON.parse(files.get(officeDir + '/' + name)!) }
}

test('Office indexes the latest custom chat title even when the run is unchanged', async () => {
  const { h, files, read } = officeHost({ goal: 'First prompt', state: 'approved', createdAt: 0, items: [] })
  const path = '/home/.claude/projects/-project/test.jsonl'
  const titleRow = (customTitle: string, sessionId = 'test') => JSON.stringify({ type: 'custom-title', customTitle, sessionId })

  await officeTick(h)
  expect(read('index.json')[0].title).toBeUndefined()
  expect(read('index.json')[0].goal).toBe('First prompt')

  const latest = 'Renamed chat '.repeat(6).slice(0, 60)
  files.set(path, [titleRow('Old name'), titleRow(`  ${latest} continued  `), titleRow('Other chat', 'other'), '{"type":"custom-title",'].join('\n'))
  await officeTick(h)

  expect(read('index.json')[0].title).toBe(latest)
  expect(read('index.json')[0].goal).toBe('First prompt')
})

test('Office state writes cast labels without agent ids for doing, review and done owners', async () => {
  const item = (id: string, status: Item['status'], role: Item['role'], owner?: string): Item => ({
    id, status, role, owner, title: id, goal: '', files: [], deps: [], tier: 'sonnet', size: 'S', check: '', rework: 0, notes: '',
  })
  const { h, read } = officeHost({
    goal: 'Office labels', state: 'approved', createdAt: 0,
    items: [
      item('a', 'doing', 'builder', 'agent-a'),
      item('b', 'review', 'builder', 'agent-b'),
      item('c', 'done', 'writer', 'agent-c'),
      item('d', 'todo', 'designer'),
    ],
  })

  await officeTick(h)

  const expected = [
    { id: 'agent-a', item: 'a', status: 'doing', label: 'Builder 1 (builder)' },
    { id: 'agent-b', item: 'b', status: 'review', label: 'Builder 2 (builder)' },
    { id: 'agent-c', item: 'c', status: 'done', label: 'Writer (writer)' },
  ]
  for (const name of ['state.json', 'state-test.json']) {
    const state = read(name)
    expect(state.workers).toEqual(expected)
    for (const worker of state.workers) expect(worker.label).not.toContain(worker.id)
  }
})

test('Office publishes only the current run usage and keeps finished runs scoped to their chat', async () => {
  const { h, files, current, read } = officeHost({ goal: 'Board goal', state: 'approved', createdAt: 10, items: [] })
  const ship: ShipRun = { goal: 'Ship goal', phase: 'build', startedAt: 20, scouts: {} }
  const row = (runId: string, agent: string, tokens: number, usd: number): UsageRowOut =>
    ({ at: 100, runId, agent, phase: 'build', tokens, usd })
  const rows = [
    row('plan:10', 'board worker', 30, 1),
    row('ship:Ship goal@20', 'ship worker', 40, 2),
    row('ship:Ship goal@99', 'other worker', 99, 9),
  ]
  const writeUsage = () => files.set('/home/.claude/boards/usage-log.json', JSON.stringify({
    byAgent: { lifetime: { tokens: 200, usd: 200 } }, byPhase: {}, rows,
  }))
  writeUsage()
  await officeTick(h)
  expect(read('index.json')[0]).toEqual({ sessionId: 'test', cwd: '/project', updatedAt: 1000, goal: 'Board goal', active: true })
  expect(read('state-test.json').usage.byAgent).toEqual([{ name: 'board worker', input: 30, output: 0, usd: 1 }])

  current.board.state = 'done'
  await officeTick(h)
  expect(read('index.json')[0].active).toBe(false)
  const boardEntry = { goal: 'Board goal', usd: 1, tokens: 30, when: 1000 }
  expect(read('state-test.json').ledger).toEqual([boardEntry])

  current.ship = ship
  current.at = 2000
  await officeTick(h)
  expect(read('index.json')[0]).toEqual({ sessionId: 'test', cwd: '/project', updatedAt: 2000, goal: 'Ship goal', active: true })
  expect(read('state-test.json').usage).toEqual({
    byAgent: [{ name: 'ship worker', input: 40, output: 0, usd: 2 }],
    byPhase: [{ name: 'build', input: 40, output: 0, usd: 2 }],
  })
  expect(read('state-test.json').ledger).toEqual([boardEntry])

  rows.push(row('ship:Ship goal@20', 'ship worker', 10, 1))
  writeUsage()
  await officeTick(h)
  expect(read('state-test.json').usage.byAgent).toEqual([{ name: 'ship worker', input: 50, output: 0, usd: 3 }])

  ship.phase = 'stopped'
  current.at = 3000
  await officeTick(h)
  const shipEntry = { goal: 'Ship goal', usd: 3, tokens: 50, when: 3000 }
  expect(read('index.json')[0].active).toBe(false)
  expect(read('state-test.json').ledger).toEqual([shipEntry, boardEntry])

  current.at = 4000
  current.ship = { ...ship, phase: 'build', startedAt: 50 }
  await officeTick(h)
  expect(read('state-test.json').usage).toEqual({ byAgent: [], byPhase: [] })
  expect(read('state-test.json').ledger).toEqual([shipEntry, boardEntry])
  current.chat = 'other'
  await officeTick(h)
  expect(read('state-other.json').ledger).toEqual([])
})

test('Office refreshes cached Codex usage when a window resets', async () => {
  const snapshot = JSON.stringify({
    rate_limits: {
      primary: { used_percent: 99, resets_at: 2 },
      secondary: { used_percent: 10, resets_at: 300 },
    },
  })
  const { h, current, read } = officeHost({ goal: 'Board', state: 'approved', createdAt: 10, items: [] }, snapshot)
  await officeTick(h)
  expect(read('state-test.json').codex.ok).toBe(false)
  current.at = 2001
  await officeTick(h)
  expect(read('state-test.json').codex).toEqual({
    fiveHour: { usedPct: 0 },
    week: { usedPct: 10, resetsAt: '1970-01-01T00:05:00.000Z' },
    ok: true,
  })
})
