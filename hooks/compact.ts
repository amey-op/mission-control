import type { BoardEvent } from '../types'
import { replayEvents } from './board'

export const COMPACT_AFTER = 300
export const KEEP_EVENT_MS = 60 * 60_000

/** The snapshot stores one add-shaped record per item, including the full replayed item state. */
export function compactEvents(events: readonly BoardEvent[], keepMs: number, now = Math.max(0, ...events.map(e => e.t))) {
  const cutoff = now - keepMs
  const old: BoardEvent[] = []
  const recent: BoardEvent[] = []
  for (const event of events) (event.t <= cutoff ? old : recent).push(event)
  const adds = new Map<string, BoardEvent>()
  const sorted = [...old].sort((a, b) => a.t - b.t || (a.by + a.type).localeCompare(b.by + b.type))
  for (const event of sorted) {
    if (event.type === 'add' && event.item && !adds.has(event.item.id)) adds.set(event.item.id, event)
  }
  const snapshot = replayEvents(old).map((item): BoardEvent => {
    const add = adds.get(item.id)!
    return { t: add.t, by: add.by, type: 'add', id: item.id, item }
  })
  return { snapshot, recent }
}

/** Translate a materialized item back to the existing board event format for every current reader. */
export function hydrateSnapshot(snapshot: readonly BoardEvent[]): BoardEvent[] {
  return snapshot.flatMap(add => {
    const item = add.item
    if (!item || item.status === 'todo') return [add]
    const at = item.status === 'done' ? item.endedAt : item.status === 'review' ? item.reviewAt : item.startedAt
    return [add, { t: Math.max(add.t, at ?? add.t), by: add.by, id: add.id, type: 'status', status: item.status }]
  })
}

type Snapshot = {
  version: 1
  through: number
  files: string[]
  events: BoardEvent[]
}
type BoardFiles = {
  read: (path: string) => Promise<unknown>
  write: (path: string, data: string) => Promise<unknown>
  list: (path: string) => Promise<readonly { name: string }[]>
  exists: (path: string) => Promise<boolean>
  rename: (from: string, to: string) => Promise<unknown>
}
export type EventCache = {
  events: Record<string, BoardEvent>
  snapshots: Record<string, Snapshot>
}

const eventFile = (name: string) => /^\d+-[\w-]+\.json$/.test(name)
const snapshotFile = (name: string) => /^snapshot-[\w-]+\.json$/.test(name)
const isEvent = (data: unknown): data is BoardEvent => {
  if (typeof data !== 'object' || data === null) return false
  const e = data as Partial<BoardEvent>
  return Number.isFinite(e.t) && typeof e.id === 'string' && typeof e.by === 'string'
    && (e.type === 'add' || e.type === 'assign' || e.type === 'claim' || e.type === 'handoff' || e.type === 'note' || e.type === 'status')
}
const isSnapshot = (data: unknown): data is Snapshot => {
  if (typeof data !== 'object' || data === null) return false
  const s = data as Partial<Snapshot>
  return s.version === 1 && Number.isFinite(s.through)
    && Array.isArray(s.files) && s.files.every(name => typeof name === 'string' && eventFile(name))
    && Array.isArray(s.events) && s.events.every(e => isEvent(e) && e.type === 'add' && e.item?.id === e.id)
}

async function readFile<T>(fs: BoardFiles, dir: string, name: string, validate: (data: unknown) => data is T): Promise<T | undefined> {
  // A concurrent compactor may already have archived a file that was in this poll's listing.
  for (const path of [`${dir}/${name}`, `${dir}/archive/${name}`]) {
    try {
      const data: unknown = JSON.parse(String(await fs.read(path)))
      if (validate(data)) return data
    } catch {
      // Retry unreadable files on the next poll.
    }
  }
  return undefined
}

async function readFiles<T>(
  fs: BoardFiles, dir: string, names: readonly string[], cache: Record<string, T>, validate: (data: unknown) => data is T,
): Promise<Record<string, T>> {
  const read: Record<string, T> = {}
  for (let i = 0; i < names.length; i += 32) {
    await Promise.all(names.slice(i, i + 32).map(async name => {
      const value = cache[name] ?? await readFile(fs, dir, name, validate)
      if (value !== undefined) read[name] = value
    }))
  }
  return read
}

/** Publish an immutable snapshot before archiving any of its sources. Concurrent snapshots can be reconciled from originals. */
export async function syncEvents(fs: BoardFiles, dir: string, now: number, previous?: EventCache) {
  const listing = await fs.list(dir).catch(async error => {
    if (await fs.exists(dir)) throw error
    return []
  })
  const names = listing.map(entry => entry.name).sort()
  const active = names.filter(eventFile)
  const snapshotNames = names.filter(snapshotFile)
  const snapshots = await readFiles(fs, dir, snapshotNames, previous?.snapshots ?? {}, isSnapshot)
  if (Object.keys(snapshots).length !== snapshotNames.length) throw new Error('Unreadable board snapshot')
  const generations = Object.values(snapshots)
  const allCovered = new Set(generations.flatMap(s => s.files))
  const newest = generations.sort((a, b) => b.files.length - a.files.length || b.through - a.through)[0]
  const activeEvents = await readFiles(fs, dir, active.filter(name => !allCovered.has(name)), previous?.events ?? {}, isEvent)
  const extra = Object.entries(activeEvents).sort(([a], [b]) => a.localeCompare(b))
  const needsRecovery = newest !== undefined && (newest.files.length !== allCovered.size || extra.some(([, e]) => e.t <= newest.through))
  const originals = needsRecovery
    ? await readFiles(fs, dir, [...allCovered].sort(), {}, isEvent)
    : {}
  if (needsRecovery && Object.keys(originals).length !== allCovered.size) throw new Error('Unreadable archived board events')
  let events = needsRecovery
    ? Object.entries({ ...originals, ...activeEvents }).sort(([a], [b]) => a.localeCompare(b)).map(([, e]) => e)
    : [...hydrateSnapshot(newest?.events ?? []), ...extra.map(([, e]) => e)]
  let covered = needsRecovery ? new Set<string>() : allCovered
  let current = newest
  let obsolete = newest === undefined || needsRecovery
    ? []
    : Object.entries(snapshots).filter(([, snapshot]) => snapshot !== newest).map(([name]) => name)
  const complete = extra.length === active.filter(name => !allCovered.has(name)).length
  const old = extra.filter(([, e]) => e.t <= now - KEEP_EVENT_MS)
  if (complete && (needsRecovery || (active.length > COMPACT_AFTER && old.length > 0))) {
    // During recovery, every previously covered source stays covered even if a clock moved backwards.
    const through = Math.max(now - KEEP_EVENT_MS, ...generations.map(s => s.through))
    const { snapshot, recent } = compactEvents(events, 0, through)
    covered = new Set([...allCovered, ...extra.filter(([, e]) => e.t <= through).map(([name]) => name)])
    current = { version: 1, through, files: [...covered].sort(), events: snapshot }
    const name = `snapshot-${now}-${Math.random().toString(36).slice(2)}.json`
    const pending = `${dir}/archive/.${name}.pending`
    await fs.write(pending, JSON.stringify(current))
    await fs.rename(pending, `${dir}/${name}`)
    obsolete = snapshotNames
    events = [...hydrateSnapshot(snapshot), ...recent]
    snapshots[name] = current
  }
  const moves = [...active.filter(name => covered.has(name)), ...obsolete]
  for (let i = 0; i < moves.length; i += 16) {
    await Promise.all(moves.slice(i, i + 16).map(async name => {
      try {
        await fs.rename(`${dir}/${name}`, `${dir}/archive/${name}`)
      } catch {
        // The snapshot already covers this file. Another chat may have moved it, or the next poll can retry.
      }
    }))
  }
  const cache: EventCache = {
    events: Object.fromEntries(extra.filter(([name]) => !covered.has(name))),
    snapshots: Object.fromEntries(Object.entries(snapshots).filter(([name]) => !obsolete.includes(name))),
  }
  return { events, cache, fresh: extra.filter(([name]) => previous?.events[name] === undefined).map(([, e]) => e) }
}
