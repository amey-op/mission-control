import { expect, test } from 'claude-code/testing'

import type { Board, Item } from '../types'
import { officeTick, type OfficeBridgeHost } from './officebridge'

test('Office state writes cast labels without agent ids for doing, review and done owners', async () => {
  const item = (id: string, status: Item['status'], role: Item['role'], owner?: string): Item => ({
    id, status, role, owner, title: id, goal: '', files: [], deps: [], tier: 'sonnet', size: 'S', check: '', rework: 0, notes: '',
  })
  const board: Board = {
    goal: 'Office labels', state: 'approved', createdAt: 0,
    items: [
      item('a', 'doing', 'builder', 'agent-a'),
      item('b', 'review', 'builder', 'agent-b'),
      item('c', 'done', 'writer', 'agent-c'),
      item('d', 'todo', 'designer'),
    ],
  }
  const files = new Map<string, string>()
  const store = new Map<string, unknown>()
  const h = {
    env: { profile: async () => '/home' },
    session: { id: async () => 'test', cwd: async () => '/project' },
    clock: { now: async () => 1000 },
    st: { board: { get: async () => board } },
    ship: { get: async () => null },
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
      list: async () => [],
    },
    store: { get: async (k: string) => store.get(k), set: async (k: string, v: unknown) => void store.set(k, v) },
  } as unknown as OfficeBridgeHost

  await officeTick(h)

  const expected = [
    { id: 'agent-a', item: 'a', status: 'doing', label: 'Mark S. (builder)' },
    { id: 'agent-b', item: 'b', status: 'review', label: 'Irving B. (builder)' },
    { id: 'agent-c', item: 'c', status: 'done', label: 'Helly R. (writer)' },
  ]
  for (const name of ['state.json', 'state-test.json']) {
    const state = JSON.parse(files.get(`/home/.claude/boards/office/${name}`)!)
    expect(state.workers).toEqual(expected)
    for (const worker of state.workers) expect(worker.label).not.toContain(worker.id)
  }
})
