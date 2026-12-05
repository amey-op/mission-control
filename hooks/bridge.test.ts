import { expect, test } from 'claude-code/testing'

import { pollInbox, writeState, type BridgeFs, type BridgeInput } from './bridge'

function memFs(): BridgeFs & { files: Map<string, string> } {
  const files = new Map<string, string>()
  return {
    files,
    read: async p => files.get(p) ?? null,
    write: async (p, d) => void files.set(p, d),
    rename: async (a, b) => {
      const d = files.get(a)
      if (d === undefined) throw new Error('missing')
      files.delete(a)
      files.set(b, d)
    },
    list: async dir => [...files.keys()].filter(k => k.startsWith(dir + '/') && !k.slice(dir.length + 1).includes('/')).map(k => k.slice(dir.length + 1)),
    remove: async p => void files.delete(p),
  }
}

const D = '/boards/office'
const input = (over: Partial<BridgeInput> = {}): BridgeInput => ({
  at: 1,
  board: [{ id: 'a', title: 'A', status: 'todo', tier: 'low', role: 'builder', owner: 'w1' }],
  phase: 'build',
  budget: '5h 20%',
  workers: [{ id: 'w1', item: 'a', status: 'busy' }],
  memos: [],
  ...over,
})
const put = (fs: ReturnType<typeof memFs>, name: string, o: unknown) => fs.files.set(`${D}/inbox/${name}`, typeof o === 'string' ? o : JSON.stringify(o))

test('writeState writes state.json via tmp and seq rises', async () => {
  const fs = memFs()
  const a = await writeState(fs, D, input())
  const b = await writeState(fs, D, input({ at: 2 }))
  expect(a.seq).toBe(1)
  expect(b.seq).toBe(2)
  expect(fs.files.has(`${D}/state.json.tmp`)).toBe(false)
  const s = JSON.parse(fs.files.get(`${D}/state.json`)!)
  expect(s.seq).toBe(2)
  expect(s.board[0].owner).toBe('w1')
  expect(s.phase).toBe('build')
})

test('writeState keeps only the last 20 memos', async () => {
  const fs = memFs()
  const memos = Array.from({ length: 30 }, (_, i) => ({ from: 'a', to: 'b', text: `m${i}`, at: i }))
  const s = await writeState(fs, D, input({ memos }))
  expect(s.memos.length).toBe(20)
  expect(s.memos[0]!.text).toBe('m10')
})

test('writeState holds the 64 KB cap by dropping old log lines and notes first', async () => {
  const fs = memFs()
  const log = Array.from({ length: 2000 }, (_, i) => `line ${i} ${'x'.repeat(60)}`)
  const notes = Array.from({ length: 500, }, (_, i) => `note ${i} ${'y'.repeat(60)}`)
  await writeState(fs, D, input({ log, notes }))
  const raw = fs.files.get(`${D}/state.json`)!
  expect(new TextEncoder().encode(raw).length <= 64 * 1024).toBe(true)
  const s = JSON.parse(raw)
  expect(s.log.at(-1)).toBe(log.at(-1))
  expect(s.board.length).toBe(1)
})

test('pollInbox accepts a valid command and moves it to done/', async () => {
  const fs = memFs()
  put(fs, 'a.json', { type: 'send', nonce: 'n1', text: 'hi' })
  const r = await pollInbox(fs, D)
  expect(r.commands).toEqual([{ type: 'send', nonce: 'n1', text: 'hi' }])
  expect(r.acks[0]).toEqual({ file: 'a.json', nonce: 'n1', ok: true })
  expect(fs.files.has(`${D}/inbox/a.json`)).toBe(false)
  expect(fs.files.has(`${D}/inbox/done/a.json`)).toBe(true)
})

test('pollInbox ignores a type outside the whitelist', async () => {
  const fs = memFs()
  put(fs, 'a.json', { type: 'rm-rf', nonce: 'n1', item: 'x' })
  const r = await pollInbox(fs, D)
  expect(r.commands).toEqual([])
  expect(r.acks[0]!.ok).toBe(false)
  expect(fs.files.has(`${D}/inbox/done/a.json`)).toBe(true)
})

test('pollInbox leaves .tmp files alone', async () => {
  const fs = memFs()
  put(fs, 'a.json.tmp', { type: 'send', nonce: 'n1', text: 'hi' })
  put(fs, 'b.tmp', { type: 'send', nonce: 'n2', text: 'hi' })
  const r = await pollInbox(fs, D)
  expect(r.commands).toEqual([])
  expect(r.acks).toEqual([])
  expect(fs.files.has(`${D}/inbox/a.json.tmp`)).toBe(true)
})

test('pollInbox ignores a replayed nonce, across polls with the same seen set', async () => {
  const fs = memFs()
  const seen = new Set<string>()
  put(fs, 'a.json', { type: 'approve', nonce: 'n1', item: 'x' })
  put(fs, 'b.json', { type: 'approve', nonce: 'n1', item: 'x' })
  const r = await pollInbox(fs, D, seen)
  expect(r.commands.length).toBe(1)
  expect(r.acks[1]!.reason).toBe('replayed nonce')
  put(fs, 'c.json', { type: 'approve', nonce: 'n1', item: 'x' })
  expect((await pollInbox(fs, D, seen)).commands).toEqual([])
})

test('pollInbox schema checks per type and bad json', async () => {
  const fs = memFs()
  put(fs, 'a.json', { type: 'send', nonce: 'a' })
  put(fs, 'b.json', { type: 'pick-direction', nonce: 'b', choice: 2 })
  put(fs, 'c.json', { type: 'reject', nonce: 'c', item: 'x', reason: 'no' })
  put(fs, 'd.json', '{nope')
  put(fs, 'e.json', { type: 'branch', item: 'x' })
  const r = await pollInbox(fs, D)
  expect(r.commands.map(c => c.type)).toEqual(['pick-direction', 'reject'])
  expect(r.acks.filter(a => !a.ok).length).toBe(3)
})
