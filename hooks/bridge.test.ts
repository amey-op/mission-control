import { expect, test } from 'claude-code/testing'

import { fitState, buildState, pollInbox, writeChatState, writeState, type BridgeFs, type BridgeInput } from './bridge'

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

test('directions, plan and usage are written; usage trimmed to top 12 agents', async () => {
  const fs = memFs()
  const byAgent = Array.from({ length: 20 }, (_, i) => ({ name: 'a' + i, input: 1, output: 2, usd: i }))
  const s = await writeState(
    fs,
    D,
    input({
      directions: [{ name: 'Warm', concept: 'c', palette: 'p', type: 't', layout: 'l' }],
      plan: { goal: 'g', items: [{ id: 'W1', title: 'T', tier: 'sonnet', size: 'M' }], estimateUsd: 1.5 },
      usage: { byAgent, byPhase: [{ name: 'build', usd: 2 }] },
    }),
  )
  expect(s.directions![0]!.name).toBe('Warm')
  expect(s.plan!.estimateUsd).toBe(1.5)
  expect(s.usage!.byAgent.length).toBe(12)
  expect(s.usage!.byAgent[0]!.name).toBe('a19')
  const disk = JSON.parse(fs.files.get(`${D}/state.json`)!)
  expect(disk.usage.byPhase[0].name).toBe('build')
  expect(buildState(1, input()).plan).toBe(undefined)
})

test('fitState drops usage agents before board items under a tight cap', () => {
  const st = buildState(1, input({ usage: { byAgent: Array.from({ length: 12 }, (_, i) => ({ name: 'agent-' + i, usd: i })), byPhase: [] } }))
  const out = JSON.parse(fitState(st, 400))
  expect(out.board.length).toBe(1)
  expect(out.usage.byAgent.length < 12).toBe(true)
})

test('writeChatState writes state-<id>.json and a newest-first index', async () => {
  const fs = memFs()
  await writeChatState(fs, D, 's1', '/p/one', input({ at: 10 }))
  await writeChatState(fs, D, 's2', '/p/two', input({ at: 20 }))
  await writeChatState(fs, D, 's1', '/p/one', input({ at: 30 }))
  expect(JSON.parse(fs.files.get(`${D}/state-s1.json`)!).seq).toBe(2)
  expect(JSON.parse(fs.files.get(`${D}/state-s2.json`)!).seq).toBe(1)
  expect(JSON.parse(fs.files.get(`${D}/index.json`)!)).toEqual([
    { sessionId: 's1', cwd: '/p/one', updatedAt: 30 },
    { sessionId: 's2', cwd: '/p/two', updatedAt: 20 },
  ])
  expect(fs.files.has(`${D}/index.json.tmp`)).toBe(false)
  expect(fs.files.has(`${D}/state-s1.json.tmp`)).toBe(false)
})

test('writeChatState rejects unsafe session ids and survives a corrupt index', async () => {
  const fs = memFs()
  let err = ''
  try {
    await writeChatState(fs, D, '../x', '/p', input())
  } catch (e) {
    err = (e as Error).message
  }
  expect(err).toBe('bad sessionId')
  fs.files.set(`${D}/index.json`, '{nope')
  await writeChatState(fs, D, 'ok', '/p', input({ at: 5 }))
  expect(JSON.parse(fs.files.get(`${D}/index.json`)!).length).toBe(1)
})
