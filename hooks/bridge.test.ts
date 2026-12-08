import { expect, test } from 'claude-code/testing'

import { fitState, buildState, pollInbox, writeChatState, writeHello, writeState, type BridgeFs, type BridgeInput } from './bridge'
import { readOfficeHandoffs } from './officebridge'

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
    remove: async () => { throw new Error('inbox files must be archived') },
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

test('hand-offs follow scene keys and use the latest summary from each owner', async () => {
  const fs = memFs()
  await writeState(fs, D, input({
    board: [
      { id: 'a', title: 'A', status: 'done', handoff: { summary: 'Latest build' }, handoffAt: 8 },
      { id: 'b', title: 'B', status: 'done', role: 'builder', seatRole: 'designer', owner: 'designer', handoff: { summary: 'Polish' }, handoffAt: 7 },
      { id: 'old', title: 'Old', status: 'done', owner: 'w1', handoff: { summary: 'Earlier build' }, handoffAt: 2 },
    ],
    roleHandoffs: {
      directions: [{ name: 'Warm', concept: 'Chai poster', palette: 'p', type: 't', layout: 'l' }],
      critic: { score: 4, defects: ['Title clipped'] },
      lead: 'Run report',
    },
  }))
  const { handoffs } = JSON.parse(fs.files.get(`${D}/state.json`)!)
  expect(handoffs['worker:a']).toBe('Latest build')
  expect(handoffs['worker:old']).toBe('Latest build')
  expect(handoffs['agent:w1']).toBe('Latest build')
  expect(handoffs['idle:builder']).toBe('Latest build')
  expect(handoffs['idle:designer']).toBe('Polish')
  expect(handoffs['idle:researcher']).toBe('Warm — Chai poster')
  expect(handoffs['idle:reviewer']).toBe('Score 4/10. Defects: Title clipped')
  expect(handoffs.reviewer).toBe(handoffs['idle:reviewer'])
  expect(handoffs.head).toBe('Run report')
  expect(handoffs['idle:writer']).toBe(undefined)
})

test('recovers missing hand-offs from completed chat and subagent answers', async () => {
  const fs = memFs()
  const path = '/projects/C--chai/chat'
  const agents = `${path}/subagents`
  const answer = (text: string, at: number) => JSON.stringify({
    type: 'assistant', timestamp: new Date(at).toISOString(), message: { stop_reason: 'end_turn', content: [{ type: 'text', text }] },
  })
  fs.files.set(`${path}.jsonl`, answer('Lead report', 40))
  fs.files.set(`${agents}/agent-w1.jsonl`, answer('HANDOFF\nsummary: Fixed the title', 10))
  fs.files.set(`${agents}/agent-scout.meta.json`, JSON.stringify({ agentType: 'mission-control:scout' }))
  const directions = ['Poster', 'Index card', 'Newspaper'].map((name, i) =>
    `DIRECTION ${i + 1}\nname: ${name}\nconcept: Chai recipe\npalette: Palette ${i}\ntype: Sans\nlayout: Layout ${i}`)
  fs.files.set(`${agents}/agent-scout.jsonl`, answer(directions.join('\n\n'), 5))
  for (const [id, score, at] of [['a', 4, 30], ['z', 6, 20]] as const) {
    fs.files.set(`${agents}/agent-${id}.meta.json`, JSON.stringify({ agentType: 'mission-control:critic' }))
    fs.files.set(`${agents}/agent-${id}.jsonl`, answer(`SCORE ${score}/10\nDEFECTS\n- Clipped title\nVERDICT rework`, at))
  }
  const result = await readOfficeHandoffs(fs, '/projects', 'C:/chai', 'chat', [{ id: 'a', title: 'A', status: 'done', owner: 'w1' }])
  expect(result.workers.a).toEqual({ owner: 'w1', summary: 'Fixed the title', at: 10 })
  expect(result.directions?.map(d => d.name)).toEqual(['Poster', 'Index card', 'Newspaper'])
  expect(result.critic?.score).toBe(4)
  expect(result.critic?.defects).toEqual(['Clipped title'])
  expect(result.lead).toBe('Lead report')
})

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
  const ack = JSON.parse(fs.files.get(`${D}/ack.json`)!)
  expect(ack.lastId).toBe('n1')
  expect(typeof ack.at).toBe('number')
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

test('pollInbox accepts worker controls, run stop and plan approval without an item, and maps deny to reject', async () => {
  const fs = memFs()
  const types = ['pause', 'resume', 'stop', 'ship-stop', 'approve', 'deny'] as const
  for (const [i, type] of types.entries()) {
    const target = i < 3 ? { to: 'worker_1' } : {}
    put(fs, `${i}.json`, { type, nonce: `n${i}`, ...target })
  }
  put(fs, '9.json', { type: 'stop', nonce: 'missing-target' })
  const result = await pollInbox(fs, D)
  expect(result.commands.map(c => c.type)).toEqual(['pause', 'resume', 'stop', 'ship-stop', 'approve', 'reject'])
  expect(result.commands.slice(0, 3).map(c => c.to)).toEqual(['worker_1', 'worker_1', 'worker_1'])
  expect(result.acks.at(-1)?.reason).toBe('missing target')
})

test('pollInbox clips text for all command types and drops invalid IDs even when optional', async () => {
  const fs = memFs()
  const text = '../as-text ' + 'x'.repeat(2100)
  put(fs, 'a.json', { type: 'send', nonce: 'a', text })
  put(fs, 'b.json', { type: 'branch', nonce: 'b', item: 'x'.repeat(64), text })
  put(fs, 'c.json', { type: 'send', nonce: 'c', text, item: '../x' })
  put(fs, 'd.json', { type: 'approve', nonce: 'd', to: 'x'.repeat(65) })
  put(fs, 'e.json', { type: 'steer', nonce: 'e', to: 'with spaces', text })
  put(fs, 'f.json', { type: 'open-chat', nonce: 'f', to: 'a_1' })
  const result = await pollInbox(fs, D)
  expect(result.commands.map(c => [c.nonce, c.text])).toEqual([['a', text.slice(0, 2000)], ['b', text.slice(0, 2000)], ['f', undefined]])
  expect(result.acks.filter(a => !a.ok).map(a => a.reason)).toEqual(['bad item', 'bad to', 'bad to'])
})

test('hello.json publishes the challenge and only matching commands pass when configured', async () => {
  const fs = memFs()
  await writeHello(fs, D, 'test-challenge')
  const hello = JSON.parse(fs.files.get(`${D}/hello.json`)!)
  expect(hello.nonce).toBe('test-challenge')
  expect(typeof hello.at).toBe('number')
  expect([...fs.files.keys()]).toEqual([`${D}/hello.json`])
  put(fs, 'a.json', { type: 'approve', nonce: 'a' })
  put(fs, 'b.json', { type: 'approve', nonce: 'b', hello: 'wrong' })
  put(fs, 'c.json', { type: 'approve', nonce: 'c', hello: hello.nonce })
  const result = await pollInbox(fs, D, new Set(), hello.nonce)
  expect(result.commands).toEqual([{ type: 'approve', nonce: 'c' }])
  expect(result.acks.map(a => a.reason)).toEqual(['bad hello', 'bad hello', undefined])
  expect(fs.files.has(`${D}/inbox/done/a.json`)).toBe(true)
  expect(fs.files.has(`${D}/inbox/done/b.json`)).toBe(true)
})

test('a failed move leaves the command for retry without dispatch, deletion or an ack', async () => {
  const fs = memFs()
  put(fs, 'a.json', { type: 'ship-stop', nonce: 'a' })
  const rename = fs.rename
  fs.rename = async () => { throw new Error('archive is temporarily unavailable') }
  const seen = new Set<string>()
  expect(await pollInbox(fs, D, seen)).toEqual({ commands: [], acks: [] })
  expect(fs.files.has(`${D}/inbox/a.json`)).toBe(true)
  expect(fs.files.has(`${D}/ack.json`)).toBe(false)
  expect(seen.size).toBe(0)
  fs.rename = rename
  expect((await pollInbox(fs, D, seen)).commands).toEqual([{ type: 'ship-stop', nonce: 'a' }])
})

test('concurrent polls claim the inbox file once and keep an older archive with the same name', async () => {
  const fs = memFs()
  const prior = JSON.stringify({ type: 'ship-stop', nonce: 'old' })
  fs.files.set(`${D}/inbox/done/a.json`, prior)
  put(fs, 'a.json', { type: 'ship-stop', nonce: 'new' })
  const results = await Promise.all([pollInbox(fs, D), pollInbox(fs, D)])
  expect(results.flatMap(r => r.commands)).toEqual([{ type: 'ship-stop', nonce: 'new' }])
  expect(fs.files.get(`${D}/inbox/done/a.json`)).toBe(prior)
  expect([...fs.files.entries()].some(([p, raw]) => p.startsWith(`${D}/inbox/done/a-`) && JSON.parse(raw).nonce === 'new')).toBe(true)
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
  const goal = 'x'.repeat(75)
  await writeChatState(fs, D, 's1', '/p/one', { ...input({ at: 30 }), goal, active: true })
  expect(JSON.parse(fs.files.get(`${D}/state-s1.json`)!).seq).toBe(2)
  expect(JSON.parse(fs.files.get(`${D}/state-s2.json`)!).seq).toBe(1)
  expect(JSON.parse(fs.files.get(`${D}/index.json`)!)).toEqual([
    { sessionId: 's1', cwd: '/p/one', updatedAt: 30, goal: goal.slice(0, 60), active: true },
    { sessionId: 's2', cwd: '/p/two', updatedAt: 20 },
  ])
  expect(fs.files.has(`${D}/index.json.tmp`)).toBe(false)
  expect(fs.files.has(`${D}/state-s1.json.tmp`)).toBe(false)
})

test('fitState retains the newest finished runs under a tight cap', () => {
  const newest = { goal: 'Latest', usd: 1, tokens: 10, when: 20 }
  const older = { goal: 'x'.repeat(1000), usd: 2, tokens: 20, when: 10 }
  const state = buildState(1, input({ ledger: [newest, older] }))
  expect(JSON.parse(fitState(state, 400)).ledger).toEqual([newest])
  expect(state.ledger).toEqual([newest, older])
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

test('pollInbox leaves a command addressed to another chat in the inbox', async () => {
  const fs = memFs()
  put(fs, 'a.json', { type: 'approve', nonce: 'n-other', chat: 'other' })
  put(fs, 'b.json', { type: 'approve', nonce: 'n-mine', chat: 'mine' })
  const { commands } = await pollInbox(fs, D, new Set(), undefined, 'mine')
  expect(commands.map(c => c.nonce)).toEqual(['n-mine'])
  expect(fs.files.has(`${D}/inbox/a.json`)).toBe(true)
  expect(fs.files.has(`${D}/inbox/b.json`)).toBe(false)
})
