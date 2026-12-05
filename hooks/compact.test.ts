import { expect, test } from 'claude-code/testing'
import type { BoardEvent, Item } from '../types'
import { replayEvents } from './board'
import { compactEvents, hydrateSnapshot, KEEP_EVENT_MS, syncEvents } from './compact'

const item = (id: string): Item => ({
  id, title: id, goal: id, files: [], deps: [], tier: 'haiku', size: 'S', status: 'todo', check: '', rework: 0, notes: '',
})
const add = (t: number, id: string): BoardEvent => ({ t, by: 'sam', type: 'add', id, item: item(id) })
const note = (t: number, text: string): BoardEvent => ({ t, by: 'sam', type: 'note', id: 'A', text })
const status = (t: number, id: string, value: Item['status'], text?: string): BoardEvent =>
  ({ t, by: 'sam', type: 'status', id, status: value, ...(text === undefined ? {} : { text }) })

test('the snapshot keeps item state and replay timestamps, and recent events keep their identity', () => {
  const old: BoardEvent[] = [
    add(1, 'A'),
    add(1, 'B'),
    { t: 2, by: 'sam', type: 'claim', id: 'A' },
    { t: 3, by: 'lee', type: 'assign', id: 'A', chat: 'lee' },
    status(4, 'A', 'doing'),
    status(5, 'A', 'review'),
    status(6, 'A', 'todo', 'rework'),
    status(7, 'A', 'doing'),
    { t: 8, by: 'sam', type: 'handoff', id: 'A', handoff: { summary: 'fixed', files: 'a.ts', checks: 'test', issues: '' } },
    status(9, 'A', 'review'),
    status(10, 'A', 'done'),
    status(1, 'B', 'doing'),
    add(12, 'C'),
    status(13, 'C', 'review'),
    add(14, 'D'),
    status(15, 'D', 'todo', 'needs work'),
  ]
  const recent = [status(22, 'A', 'todo', 'more work'), note(25, 'new note')]
  const all = [...old, ...recent].reverse()
  const result = compactEvents(all, 5)
  expect(result.snapshot.length).toBe(4)
  expect(result.recent[0]).toBe(recent[1])
  expect(replayEvents(hydrateSnapshot(result.snapshot))).toEqual(replayEvents(all.filter(event => event.t <= 20)))
  expect(replayEvents([...hydrateSnapshot(result.snapshot), ...result.recent])).toEqual(replayEvents(all))
})

const dir = '/board/events'
const now = 2 * KEEP_EVENT_MS
const filename = (t: number) => `${String(t).padStart(10, '0')}-sam.json`
const path = (t: number) => `${dir}/${filename(t)}`

function fakeFs(events: BoardEvent[]) {
  const files = new Map(events.map(event => [path(event.t), JSON.stringify(event)]))
  const failed = new Set<string>()
  const fs = {
    list: async (prefix: string) => [...files.keys()]
      .filter(name => name.startsWith(`${prefix}/`) && !name.slice(prefix.length + 1).includes('/'))
      .map(name => ({ name: name.slice(prefix.length + 1) })),
    exists: async (prefix: string) => [...files.keys()].some(name => name.startsWith(`${prefix}/`)),
    read: async (name: string) => {
      if (!files.has(name)) throw new Error('not found')
      return files.get(name)
    },
    write: async (name: string, data: string) => { files.set(name, data) },
    rename: async (from: string, to: string) => {
      if (failed.has(from) || !files.has(from)) throw new Error('rename failed')
      files.set(to, files.get(from)!)
      files.delete(from)
    },
  }
  return { fs, files, failed }
}

const longBoard = () => [add(1, 'A'), ...Array.from({ length: 301 }, (_, i) => note(i + 2, `note ${i}`)), status(now - 1, 'A', 'done')]

test('older raw files are archived after snapshot publication and a fresh chat reads the same board', async () => {
  const events = longBoard()
  const { fs, files, failed } = fakeFs(events)
  failed.add(path(2))
  const first = await syncEvents(fs, dir, now)
  expect(replayEvents(first.events)).toEqual(replayEvents(events))
  expect(files.has(path(2))).toBe(true)
  expect(files.has(path(now - 1))).toBe(true)
  expect([...files.keys()].filter(name => name.startsWith(`${dir}/archive/`)).length).toBe(301)
  failed.clear()
  const reloaded = await syncEvents(fs, dir, now)
  expect(replayEvents(reloaded.events)).toEqual(replayEvents(events))
  expect(files.has(path(2))).toBe(false)
  expect(files.get(`${dir}/archive/${filename(2)}`)).toBe(JSON.stringify(events[1]))
})

test('archives are untouched if publishing the snapshot fails', async () => {
  const events = longBoard()
  const { fs, files } = fakeFs(events)
  const rename = fs.rename
  fs.rename = async (from, to) => {
    if (from.endsWith('.pending')) throw new Error('snapshot could not be published')
    await rename(from, to)
  }
  expect(await syncEvents(fs, dir, now).then(() => false, () => true)).toBe(true)
  expect(events.every(event => files.has(path(event.t)))).toBe(true)
})

test('a late old event is replayed from the original history and folded into a replacement snapshot', async () => {
  const old = longBoard()
  const { fs, files } = fakeFs(old)
  await syncEvents(fs, dir, now)
  const late = status(11, 'A', 'doing')
  files.set(`${dir}/0000000011-lee.json`, JSON.stringify({ ...late, by: 'lee' }))
  const loaded = await syncEvents(fs, dir, now + 1)
  expect(replayEvents(loaded.events)).toEqual(replayEvents([...old, late]))
  expect(files.has(`${dir}/archive/0000000011-lee.json`)).toBe(true)
  expect((await fs.list(dir)).filter(({ name }) => name.startsWith('snapshot-')).length).toBe(1)
})

test('two snapshots published by different chats reconcile using the archived originals', async () => {
  const source = [add(1, 'A'), add(2, 'B'), status(3, 'A', 'doing')]
  const { fs, files } = fakeFs(source)
  for (const [i, batch] of [[source[0]!, source[2]!], [source[1]!]].entries()) {
    for (const event of batch) await fs.rename(path(event.t), `${dir}/archive/${filename(event.t)}`)
    await fs.write(`${dir}/snapshot-${i}.json`, JSON.stringify({
      version: 1, through: 10, files: batch.map(event => filename(event.t)), events: compactEvents(batch, 0).snapshot,
    }))
  }
  const loaded = await syncEvents(fs, dir, now)
  expect(replayEvents(loaded.events)).toEqual(replayEvents(source))
  expect((await fs.list(dir)).filter(({ name }) => name.startsWith('snapshot-')).length).toBe(1)
  expect(files.has(`${dir}/archive/snapshot-0.json`)).toBe(true)
  expect(files.has(`${dir}/archive/snapshot-1.json`)).toBe(true)
})
