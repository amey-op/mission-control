import type { Board, ShipRun } from '../types'
import type { Cell, KeyValueStore } from './shared'

export type PersistHost = {
  session: { id: () => Promise<string> }
  store: KeyValueStore
  board: Cell<Board | null>
  ship: Cell<ShipRun | null>
}

const cleanId = (sid: string) => sid.replace(/[^A-Za-z0-9_-]/g, '')
export const boardKey = (sid: string) => `board:${cleanId(sid)}`
export const shipKey = (sid: string) => `ship:${cleanId(sid)}`

async function saveCell(store: KeyValueStore, key: string, value: Board | ShipRun | null) {
  const stored = await store.get(key)
  if (JSON.stringify(value) === JSON.stringify(stored)) return false
  await store.set(key, value)
  return true
}

export async function savePersisted(h: PersistHost): Promise<boolean> {
  try {
    const sid = await h.session.id()
    const [board, ship] = await Promise.all([h.board.get(), h.ship.get()])
    const wroteBoard = await saveCell(h.store, boardKey(sid), board)
    const wroteShip = await saveCell(h.store, shipKey(sid), ship)
    return wroteBoard || wroteShip
  } catch {
    return false
  }
}

function hasGoal(value: unknown): value is { goal: string } {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    && 'goal' in value && typeof value.goal === 'string'
}

async function restoreCell<T>(cell: Cell<T | null>, store: KeyValueStore, key: string,
  isPlausible: (value: unknown) => value is T): Promise<boolean> {
  try {
    if (await cell.get() !== null) return false
    const stored = await store.get(key)
    if (!isPlausible(stored)) return false

    // Recheck inside the update in case the cell changed while reading the store.
    let restored = false
    await cell.set(current => {
      restored = current === null
      return current ?? stored
    })
    return restored
  } catch {
    return false
  }
}

export async function restorePersisted(h: PersistHost): Promise<{ board: boolean; ship: boolean }> {
  try {
    const sid = await h.session.id()
    const board = await restoreCell(h.board, h.store, boardKey(sid), (value): value is Board =>
      hasGoal(value) && 'items' in value && Array.isArray(value.items))
    const ship = await restoreCell(h.ship, h.store, shipKey(sid), (value): value is ShipRun =>
      hasGoal(value) && 'phase' in value && typeof value.phase === 'string')
    return { board, ship }
  } catch {
    return { board: false, ship: false }
  }
}
