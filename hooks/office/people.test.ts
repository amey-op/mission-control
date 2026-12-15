import { expect, test } from 'claude-code/testing'

import { activityOf, buildPeople, castOf } from './people'
import type { Item } from '../../types'

const mk = (id: string, extra: Partial<Item> = {}): Item => ({
  id,
  title: id,
  goal: 'g',
  files: [],
  deps: [],
  tier: 'sonnet',
  size: 'S',
  check: 'c',
  status: 'doing',
  rework: 0,
  notes: '',
  ...extra,
})

test('the harness is labeled Head and is idle without calls', () => {
  const p = buildPeople({ items: [] })
  expect(p.length).toBe(1)
  expect(p[0]!.name).toBe('Head')
  expect(p[0]!.activity).toBe('idle')
})

test('tool names map to activities', () => {
  expect(activityOf('Grep')).toBe('search')
  expect(activityOf('WebFetch')).toBe('web')
  expect(activityOf('PowerShell')).toBe('bash')
  expect(activityOf('Write')).toBe('edit')
  expect(activityOf('Read')).toBe('read')
  expect(activityOf('Mystery')).toBe('idle')
  expect(activityOf(undefined)).toBe('idle')
})

test('workers take their role character and hold their item', () => {
  const items = [mk('A', { role: 'researcher', owner: 'a1', ownerKind: 'agent' }), mk('B', { owner: 'a2', ownerKind: 'agent' })]
  const p = buildPeople({
    items,
    calls: [
      { tool: 'Bash' },
      { tool: 'Grep', agentId: 'a1' },
      { tool: 'Edit', agentId: 'a2' },
      { tool: 'Read', agentId: 'a1' },
    ],
  })
  expect(p.map(x => x.name)).toEqual(['Head', 'Researcher', 'Builder 1'])
  expect(p[0]!.activity).toBe('bash')
  expect(p[1]!.id).toBe('worker:A')
  expect(p[1]!.itemId).toBe('A')
  expect(p[1]!.activity).toBe('read')
  expect(p[2]!.activity).toBe('edit')
})

test('repeated builder items keep distinct role labels and sprites', () => {
  const items = [
    mk('A', { role: 'builder', owner: 'a1', ownerKind: 'agent' }),
    mk('B', { role: 'builder', owner: 'a2', ownerKind: 'agent' }),
    mk('C', { role: 'builder', owner: 'a3', ownerKind: 'agent' }),
  ]
  const p = buildPeople({ items })
  expect(p.slice(1).map(x => x.name)).toEqual(['Builder 1', 'Builder 2', 'Worker 1'])
  expect(p.slice(1).map(x => x.role)).toEqual(['builder', 'researcher', 'marketer'])
  const remaining = buildPeople({ items: [{ ...items[0]!, status: 'done' }, ...items.slice(1)] })
  expect(remaining.slice(1).map(x => x.name)).toEqual(['Builder 2', 'Worker 1'])
  expect(new Set(p.map(x => x.id)).size).toBe(4)
  // a spare character is one no item asks for, and the cast depends on the plan only
  const mixed = [mk('A', { role: 'designer' }), mk('B', { role: 'designer' }), mk('C', { role: 'builder' }), mk('D', { role: 'designer' })]
  expect([...castOf(mixed).values()]).toEqual(['designer', 'researcher', 'builder', 'marketer'])
  expect([...castOf(mixed.map(i => (i.id === 'A' ? { ...i, status: 'done' as const } : i))).values()]).toEqual(['designer', 'researcher', 'builder', 'marketer'])
})

test('there is one Reviewer for every reviewer; done or chat-owned items add nobody', () => {
  const items = [
    mk('A', { status: 'review', reviewerAgent: 'r1' }),
    mk('B', { status: 'review', reviewerAgent: 'r2' }),
    mk('C', { status: 'done', owner: 'a9', ownerKind: 'agent' }),
    mk('D', { owner: 'chat1', ownerKind: 'chat' }),
  ]
  const p = buildPeople({ items, calls: [{ tool: 'Grep', agentId: 'r2' }] })
  expect(p.slice(1).map(x => x.name)).toEqual(['Reviewer'])
  expect(p[1]!.id).toBe('reviewer')
  expect(p[1]!.itemId).toBe('A')
  expect(p[1]!.activity).toBe('search')
  // running reviewer agents share a single seat
  const q = buildPeople({ items, agents: [{ id: 'r3', type: 'reviewer', description: '', status: 'running' }] })
  expect(q.filter(x => x.role === 'reviewer').length).toBe(1)
})

test('a worker is one person through doing, review and rework, and only reworks while doing', () => {
  const doing = mk('A', { role: 'writer', owner: 'w1', ownerKind: 'agent' })
  const review = { ...doing, status: 'review' as const, reviewerAgent: 'r1' }
  const rework = { ...doing, rework: 1, owner: 'w2' }
  const reviewedAgain = { ...review, rework: 1 }
  const done = { ...rework, status: 'done' as const }
  const [a, b, c, d, e] = [doing, review, rework, reviewedAgain, done]
    .map(it => buildPeople({ items: [it], accepted: ['A'] }).find(x => x.role === 'writer'))
  expect([a?.id, b?.id, c?.id, d?.id, e?.id]).toEqual(Array(5).fill('worker:A'))
  expect([a?.waiting, b?.waiting, c?.waiting]).toEqual([undefined, true, undefined])
  expect([a?.reworking, b?.reworking, c?.reworking, d?.reworking, e?.reworking]).toEqual([undefined, undefined, true, undefined, undefined])
  expect(b?.activity).toBe('idle')
  expect(c?.agentId).toBe('w2')
  expect(buildPeople({ items: [{ ...doing, status: 'done' }] }).length).toBe(1)
})

test('running subagents without an item still appear once', () => {
  const items = [mk('A', { owner: 'a1', ownerKind: 'agent' })]
  const agents = [
    { id: 'a1', type: 'builder', description: '', status: 'running' },
    { id: 'x', type: 'analyst', description: '', status: 'running' },
    { id: 'y', type: 'analyst', description: '', status: 'done' },
  ]
  const p = buildPeople({ items, agents })
  expect(p.map(x => x.id)).toEqual(['head', 'worker:A', 'agent:x'])
  expect(p[2]!.name).toBe('Analyst')
})

test('the head raises a hand while the plan is proposed or an item awaits the human', () => {
  expect(buildPeople({ items: [], planState: 'proposed' })[0]!.signal).toBe('hand')
  expect(buildPeople({ items: [], planState: 'approved' })[0]!.signal).toBeUndefined()
  const waiting = { ...mk('A'), status: 'review', ownerKind: 'chat' } as Item
  expect(buildPeople({ items: [waiting], planState: 'approved' })[0]!.signal).toBe('hand')
  const reviewed = { ...waiting, reviewerAgent: 'r1' } as Item
  expect(buildPeople({ items: [reviewed] })[0]!.signal).toBeUndefined()
})

test('a worker shows the stamp only for an item accepted now', () => {
  const done = { ...mk('A'), status: 'done', owner: 'a1', ownerKind: 'agent' } as Item
  expect(buildPeople({ items: [done] }).some(p => p.id === 'worker:A')).toBe(false)
  const w = buildPeople({ items: [done], accepted: ['A'] }).find(p => p.id === 'worker:A')
  expect(w?.signal).toBe('stamp')
})

test('a worker spawned before dispatch writes the owner is already that item\'s worker (no id flip)', () => {
  // real run: U7 (role reviewer) was spawned as 'mission-control:worker-sonnet' and the agent list refreshed
  // before setItem made it the owner, so it showed as 'agent:<id>' (a builder) and then as 'worker:U7'
  const agents = [{ id: 'ag7', type: 'mission-control:worker-sonnet', description: 'U7: Review and retire Usage Meter', status: 'running' }]
  const before = buildPeople({ items: [mk('U7', { status: 'todo', role: 'reviewer' })], agents })
  const after = buildPeople({ items: [mk('U7', { status: 'doing', role: 'reviewer', owner: 'ag7', ownerKind: 'agent' })], agents })
  const b = before.find(p => p.agentId === 'ag7')
  const a = after.find(p => p.agentId === 'ag7')
  expect(b?.id).toBe('worker:U7')
  expect(b?.role).toBe('reviewer')
  expect(a?.id).toBe(b?.id)
  expect(before.length).toBe(after.length)
})

test('a rework spawn is matched to its item, but an unrelated agent stays a visitor', () => {
  const agents = [
    { id: 'new', type: 'mission-control:worker-sonnet', description: 'U3: Per-chat ledger data', status: 'running' },
    { id: 'gp', type: 'general-purpose', description: 'U3: something else', status: 'running' },
  ]
  const queued = mk('U3', { status: 'todo', rework: 1, owner: 'old', ownerKind: 'agent' })
  const p = buildPeople({ items: [queued], agents })
  const dispatched = p.find(x => x.agentId === 'new')
  expect(dispatched?.id).toBe('worker:U3')
  expect(dispatched?.reworking).toBeUndefined()
  expect(p.find(x => x.agentId === 'gp')?.id).toBe('agent:gp')
  const doing = buildPeople({ items: [{ ...queued, status: 'doing', owner: 'new' }], agents })
  const working = doing.find(x => x.agentId === 'new')
  expect(working?.id).toBe(dispatched?.id)
  expect(working?.reworking).toBe(true)
})

test('the plugin reviewer agent type is folded into Reviewer', () => {
  const p = buildPeople({ items: [], agents: [{ id: 'rv', type: 'mission-control:reviewer', description: 'review A', status: 'running' }] })
  expect(p.find(x => x.agentId === 'rv')?.id).toBe('reviewer')
})

test('visiting agents use role labels or numbered worker labels', () => {
  const agents = ['mission-control:critic', 'mission-control:scout', 'mission-control:planner', 'other', 'visitor']
    .map(type => ({ id: type, type, description: '', status: 'running' }))
  expect(buildPeople({ items: [], agents }).slice(1).map(p => p.name))
    .toEqual(['Critic', 'Scout', 'Planner', 'Worker 1', 'Worker 2'])
})
