import { expect, test } from 'claude-code/testing'

import type { Board, ShipRun } from '../types'
import { boardKey, restorePersisted, savePersisted, shipKey, type PersistHost } from './persist'
import type { Cell } from './shared'

const board: Board = { goal: 'Update docs', state: 'approved', items: [], createdAt: 1 }
const ship: ShipRun = { goal: 'Update docs', phase: 'scouting', scouts: {} }

function cell<T>(value: T): Cell<T> {
  return {
    get: async () => value,
    set: async change => (value = change(value)),
  }
}

function memoryStore() {
  const values = new Map<string, unknown>()
  const writes: string[] = []
  const store: PersistHost['store'] = {
    get: async key => values.get(key),
    set: async (key, value) => {
      writes.push(key)
      values.set(key, JSON.parse(JSON.stringify(value)))
    },
  }
  return { store, values, writes }
}

function host(store: PersistHost['store'], sid = 'chat-1', plan: Board | null = null,
  run: ShipRun | null = null): PersistHost {
  return { session: { id: async () => sid }, store, board: cell(plan), ship: cell(run) }
}

test('save writes both session keys', async () => {
  const { store, values } = memoryStore()
  expect(await savePersisted(host(store, ' chat-1_2:/ ', board, ship))).toBe(true)
  expect(values.get('board:chat-1_2')).toEqual(board)
  expect(values.get('ship:chat-1_2')).toEqual(ship)
})

test('saving twice without changes writes each key once', async () => {
  const { store, writes } = memoryStore()
  const h = host(store, 'chat-1', board, ship)
  expect(await savePersisted(h)).toBe(true)
  expect(await savePersisted(h)).toBe(false)
  expect(writes).toEqual([boardKey('chat-1'), shipKey('chat-1')])
})

test('Orchestrate restores both on and off for the same session', async () => {
  const { store, values } = memoryStore()
  const h = { ...host(store), orchestrate: cell(true) }
  const restarted = { ...host(store), orchestrate: cell(false) }

  expect(await savePersisted(h)).toBe(true)
  expect(values.get('orchestrate:chat-1')).toBe(true)
  expect(await savePersisted(h)).toBe(false)
  await restorePersisted(restarted)
  expect(await restarted.orchestrate.get()).toBe(true)

  await h.orchestrate.set(() => false)
  expect(await savePersisted(h)).toBe(true)
  expect(values.get('orchestrate:chat-1')).toBe(false)
  await restorePersisted(restarted)
  expect(await restarted.orchestrate.get()).toBe(false)

  const otherSession = { ...host(store, 'chat-2'), orchestrate: cell(true) }
  await restorePersisted(otherSession)
  expect(await otherSession.orchestrate.get()).toBe(true)
})

test('a cleared board stays cleared after restore', async () => {
  const { store, values } = memoryStore()
  const h = host(store, 'chat-1', board, ship)
  await savePersisted(h)
  await h.board.set(() => null)
  expect(await savePersisted(h)).toBe(true)
  expect(values.get(boardKey('chat-1'))).toBe(null)
  const restarted = host(store)
  expect(await restorePersisted(restarted)).toEqual({ board: false, ship: true })
  expect(await restarted.board.get()).toBe(null)
})

test('restore fills null cells', async () => {
  const { store } = memoryStore()
  await savePersisted(host(store, 'chat-1', board, ship))
  const restarted = host(store)
  expect(await restorePersisted(restarted)).toEqual({ board: true, ship: true })
  expect(await restarted.board.get()).toEqual(board)
  expect(await restarted.ship.get()).toEqual(ship)
})

test('restore preserves a non-null cell', async () => {
  const { store } = memoryStore()
  await savePersisted(host(store, 'chat-1', board, ship))
  const current = { ...board, goal: 'Review changes' }
  const h = host(store, 'chat-1', current)
  expect(await restorePersisted(h)).toEqual({ board: false, ship: true })
  expect(await h.board.get()).toEqual(current)
})

test('restore ignores junk values', async () => {
  const { store, values } = memoryStore()
  values.set(boardKey('chat-1'), { goal: 'Invalid board', items: 'none' })
  values.set(shipKey('chat-1'), { goal: 'Invalid run', phase: 1 })
  const h = host(store)
  expect(await restorePersisted(h)).toEqual({ board: false, ship: false })
  expect(await h.board.get()).toBe(null)
  expect(await h.ship.get()).toBe(null)
})

test('sessions restore their own board and ship run', async () => {
  const { store } = memoryStore()
  const otherBoard = { ...board, goal: 'Fix tests' }
  const otherShip = { ...ship, goal: 'Fix tests' }
  await savePersisted(host(store, 'chat-1', board, ship))
  await savePersisted(host(store, 'chat-2', otherBoard, otherShip))

  const first = host(store, 'chat-1')
  const second = host(store, 'chat-2')
  await restorePersisted(first)
  await restorePersisted(second)
  expect(await first.board.get()).toEqual(board)
  expect(await first.ship.get()).toEqual(ship)
  expect(await second.board.get()).toEqual(otherBoard)
  expect(await second.ship.get()).toEqual(otherShip)
})
