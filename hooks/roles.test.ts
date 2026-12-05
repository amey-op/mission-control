import { expect, test } from 'claude-code/testing'

import { ROLES, validateAll, validateSpec, registerAll, useRole, shouldRetire, noteContext, retireRole, roleType, storeKey, type RoleEngine, type RoleRecord, type RoleStore } from './roles'

const M = 60_000
const T0 = Date.parse('2026-12-05T10:00:00Z')
const load = (f: string) => `prompt for ${f}`

function mock(opts: { missingTypes?: boolean } = {}) {
  const calls = { register: [] as any[], spawn: [] as any[], send: [] as any[] }
  let n = 0
  let registered = new Set<string>()
  const engine: RoleEngine = {
    register(s) { calls.register.push(s); registered.add(s.name) },
    spawn(a) {
      if (!registered.has(a.type)) throw new Error('unknown agent type ' + a.type)
      calls.spawn.push(a)
      return { agentId: 'a' + ++n }
    },
    send(a) { calls.send.push(a) },
    list: () => [],
  }
  return { engine, calls, forget: () => { registered = new Set() } }
}
function memStore() {
  const m = new Map<string, RoleRecord>()
  const store: RoleStore = { get: (k) => m.get(k), set: (k, v) => { v ? m.set(k, v) : m.delete(k) } }
  return { store, m }
}

test('specs are valid and cover the roles', () => {
  expect(validateAll()).toEqual([])
  expect(ROLES.map((r) => r.name)).toEqual(['planner', 'scout', 'researcher', 'critic', 'writer', 'social', 'thinker'])
  expect(validateSpec({ ...ROLES[0]!, model: 'gpt' as any, maxTurns: 0, promptFile: 'x.md' }).length).toBe(3)
})

test('registerAll registers every role with offer false', async () => {
  const { engine, calls } = mock()
  expect(await registerAll(engine, load)).toEqual([])
  expect(calls.register.length).toBe(ROLES.length)
  expect(calls.register.every((r) => r.offer === false)).toBe(true)
  expect(calls.register[0]!.name).toBe(roleType('planner'))
  expect(calls.register[0]!.prompt).toBe('prompt for hooks/roles/planner.md')
})

test('spawn once, then wake by send', async () => {
  const { engine, calls } = mock()
  await registerAll(engine, load)
  const { store } = memStore()
  const a = await useRole(engine, store, 'critic', 'check A', load, { now: T0 })
  const b = await useRole(engine, store, 'critic', 'check B', load, { now: T0 + M })
  expect(a.mode).toBe('spawn')
  expect(b).toEqual({ mode: 'send', agentId: a.agentId })
  expect(calls.spawn.length).toBe(1)
  expect(calls.spawn[0]).toEqual({ type: 'mission-control:critic', name: 'critic', prompt: 'check A' })
  expect(calls.send).toEqual([{ to: { agentId: a.agentId }, text: 'check B' }])
  expect(store.get(storeKey('critic'))?.wakes).toBe(1)
})

test('re-registers lazily when the type is missing', async () => {
  const m = mock()
  await registerAll(m.engine, load)
  m.forget() // /clear
  const { store } = memStore()
  const r = await useRole(m.engine, store, 'scout', 'go', load, { now: T0 })
  expect(r.mode).toBe('spawn')
  expect(m.calls.register.length).toBe(ROLES.length + 1)
  expect(m.calls.spawn.length).toBe(1)
})

test('retire rule: idle, context cap, wake cap', async () => {
  const rec: RoleRecord = { agentId: 'x', spawnedAt: T0, lastUsed: T0, wakes: 1 }
  expect(shouldRetire(rec, T0 + 29 * M)).toBe(false)
  expect(shouldRetire(rec, T0 + 31 * M)).toBe(true)
  expect(shouldRetire({ ...rec, contextTokens: 90_000 }, T0 + M)).toBe(true)
  expect(shouldRetire({ ...rec, wakes: 25 }, T0 + M)).toBe(true)

  const { engine, calls } = mock()
  await registerAll(engine, load)
  const { store } = memStore()
  const a = await useRole(engine, store, 'writer', 'one', load, { now: T0 })
  noteContext(store, 'writer', 95_000)
  const b = await useRole(engine, store, 'writer', 'two', load, { now: T0 + M })
  expect(b.mode).toBe('spawn')
  expect(b.retired).toBe(a.agentId)
  expect(b.agentId).not.toBe(a.agentId)
  expect(calls.send.length).toBe(0)
  const c = await useRole(engine, store, 'writer', 'three', load, { now: T0 + 40 * M })
  expect(c.mode).toBe('spawn')
  expect(retireRole(store, 'writer')).toBe(true)
  expect(retireRole(store, 'writer')).toBe(false)
})

test('unknown role throws', async () => {
  const { engine } = mock()
  const { store } = memStore()
  let err = ''
  try { await useRole(engine, store, 'nope', 'x', load, { now: T0 }) } catch (e) { err = String(e) }
  expect(err).toContain('unknown role')
})
