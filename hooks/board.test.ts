import { expect, test } from 'claude-code/testing'

import {
  canStart,
  codexFallback,
  codingOrderLine,
  escalate,
  escalateTier,
  estimateSavings,
  nextRunnable,
  normalizeItems,
  parseHandoff,
  replayEvents,
  timelineRows,
  validatePlan,
  applyAgentDone,
  briefFor,
  reviewBriefFor,
  tierModel,
  tierGate,
  mirrorEvents,
  parseCodingOrder,
  parseProjectConfig,
  REWORK_CAP,
  SHIP_LIMIT_USD,
  orchText,
  parallelism,
  rulesText,
  timelineSegments,
  wakeText,
  reviewWake,
  GOAL_CAP,
} from './board'
import type { BoardEvent, Item } from './board'

const mk = (id: string, extra: Partial<Item> = {}): Item => ({
  id,
  title: `Item ${id}`,
  goal: 'g',
  files: [],
  deps: [],
  tier: 'sonnet',
  size: 'M',
  check: '',
  status: 'todo',
  rework: 0,
  notes: '',
  ...extra,
})

test('Coding tier fallback uses a blocked handoff or a matching unavailable prefix', () => {
  const handoff = parseHandoff('HANDOFF\nstatus: blocked\nsummary: could not start\nissues: none')
  const codex = mk('A', { tier: 'codex', handoff })
  const done = { ...handoff, status: 'done' }

  expect(codexFallback(codex)).toBe(true)
  expect(codexFallback({ ...codex, tier: 'sonnet' })).toBe(false)
  expect(codexFallback({ ...codex, handoff: { ...done, issues: 'codex unavailable: usage at 95%' } })).toBe(true)
  expect(codexFallback({ ...codex, handoff: { ...done, issues: '  Codex Unavailable: usage limit  ' } })).toBe(true)
  expect(codexFallback({ tier: 'agy', handoff: { ...done, issues: 'agy unavailable' } })).toBe(true)
  expect(codexFallback({ ...codex, handoff: { ...done, issues: 'agy unavailable' } })).toBe(false)
  expect(codexFallback({
    ...codex,
    handoff: { ...done, issues: 'none. Codex exitCode 0, status done, no codex unavailable. Brief file deleted.' },
  })).toBe(false)
  expect(codexFallback({ ...codex, handoff: { ...done, issues: 'Status done. Earlier issue: codex unavailable.' } })).toBe(false)
  expect(codexFallback({ ...codex, handoff: { ...done, issues: 'not codex unavailable' } })).toBe(false)
  expect(codexFallback({ ...codex, handoff: done })).toBe(false)
  expect(codexFallback(mk('B', { tier: 'codex' }))).toBe(false)
})

test('normalizes junk plan input', () => {
  const items = normalizeItems(
    [{ id: 'A1', title: 'Do it', tier: 'gpt', files: ['a.ts', 5], size: 'XL' }, 'nope', null],
    1000,
  )
  expect(items.length).toBe(3)
  expect(items[0]?.tier).toBe('sonnet')
  expect(items[0]?.size).toBe('M')
  expect(items[0]?.files).toEqual(['a.ts'])
  expect(items[1]?.id).toBe('P2')
  expect(normalizeItems('x', 0)).toEqual([])
})

test('validates plans', () => {
  expect(validatePlan([]).errors.length).toBe(1)
  expect(validatePlan([mk('A'), mk('A')]).errors[0]).toContain('Duplicate')
  expect(validatePlan([mk('A', { deps: ['Z'] })]).errors[0]).toContain('unknown')
  expect(validatePlan([mk('A', { deps: ['B'] }), mk('B', { deps: ['A'] })]).errors.join(' ')).toContain('cycle')
  const warn = validatePlan([mk('A', { files: ['src/x.ts'] }), mk('B', { files: ['SRC\\x.ts'] })])
  expect(warn.errors.length).toBe(0)
  expect(warn.warnings.length).toBe(1)
})

test('accepts a Codex item in a plan', () => {
  const items = normalizeItems([{ id: 'A', title: 'Build it', goal: 'g', files: ['a.ts'], tier: 'codex', check: 'Run the test' }], 0)
  expect(items[0]?.tier).toBe('codex')
  expect(validatePlan(items)).toEqual({ errors: [], warnings: [] })
})

test('schedules runnable items', () => {
  const items = [
    mk('A'),
    mk('B', { deps: ['A'] }),
    mk('C', { files: ['f.ts'] }),
    mk('D', { files: ['f.ts'] }),
    mk('E', { tier: 'inline' }),
  ]
  expect(nextRunnable(items)).toEqual(['A', 'C'])
  expect(nextRunnable(items, 1)).toEqual(['A'])
  expect(canStart(items, 'B')).toContain('waiting for A')
  expect(canStart(items, 'E')).toContain('inline')
  expect(canStart(items, 'A')).toBe(null)
  const running = [mk('A', { status: 'doing', files: ['f.ts'] }), mk('B', { files: ['f.ts'] })]
  expect(canStart(running, 'B')).toContain('same files')
  const done = [mk('A', { status: 'done' }), mk('B', { deps: ['A'] })]
  expect(nextRunnable(done)).toEqual(['B'])
})

test('escalates tiers', () => {
  expect(escalate('haiku')).toBe('sonnet')
  expect(escalate('sonnet')).toBe('opus')
  expect(escalate('opus')).toBe('inline')
  expect(escalate('codex')).toBe('sonnet')
})

test('parses handoffs', () => {
  const h = parseHandoff('did stuff\nHANDOFF\nsummary: added button\nfiles: a.ts, b.ts\nchecks: tests pass\nissues: none')
  expect(h.summary).toBe('added button')
  expect(h.files).toBe('a.ts, b.ts')
  expect(h.issues).toBe('none')
  const loose = parseHandoff('I just did the thing and it works.')
  expect(loose.summary).toContain('did the thing')
  expect(loose.issues).toContain('no HANDOFF')
})

test('replays shared board events', () => {
  const item = mk('B1')
  const events: BoardEvent[] = [
    { t: 30, by: 'chat2', type: 'claim', id: 'B1', chat: 'chat2' },
    { t: 20, by: 'chat1', type: 'claim', id: 'B1', chat: 'chat1' },
    { t: 10, by: 'chat1', type: 'add', id: 'B1', item },
    { t: 40, by: 'chat1', type: 'status', id: 'B1', status: 'doing' },
    { t: 50, by: 'chat1', type: 'handoff', id: 'B1', handoff: { summary: 's', files: '', checks: '', issues: 'none' } },
    { t: 60, by: 'chat1', type: 'status', id: 'B1', status: 'review' },
  ]
  const out = replayEvents(events)
  expect(out.length).toBe(1)
  expect(out[0]?.owner).toBe('chat1')
  expect(out[0]?.status).toBe('review')
  expect(out[0]?.startedAt).toBe(40)
  expect(out[0]?.handoff?.summary).toBe('s')
  const back = replayEvents([...events, { t: 70, by: 'chat2', type: 'status', id: 'B1', status: 'todo', text: 'fix' }])
  expect(back[0]?.status).toBe('todo')
  expect(back[0]?.rework).toBe(1)
  expect(replayEvents([{ t: 1, by: 'x', type: 'status', id: 'nope', status: 'done' }]).length).toBe(0)
})

test('draws a timeline', () => {
  const items = [
    mk('A', { addedAt: 0, startedAt: 10, endedAt: 50, status: 'done' }),
    mk('B', { addedAt: 0, startedAt: 40, status: 'doing' }),
  ]
  const rows = timelineRows(items, 100, 20)
  expect(rows.length).toBe(2)
  expect(rows[0]?.bar.length).toBe(20)
  expect(rows[0]?.bar).toContain('✔')
  expect(rows[1]?.bar).toContain('█')
})

test('estimates savings against the harness model', () => {
  const usage = { input: 100000, output: 20000, cacheRead: 0, cacheWrite: 0 }
  const items = [mk('A', { usage, model: 'claude-haiku-4-5', status: 'done' })]
  const s = estimateSavings(items, 'claude-opus-5-5', { input: 1000, output: 1000, cacheRead: 0, cacheWrite: 0 })
  expect(s.saved > 0).toBe(true)
  expect(s.verdict).toContain('Estimated saving')
  expect(estimateSavings([mk('A')], 'x', { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }).verdict).toContain('No worker usage')
})

test('wake text lists handoffs to review', () => {
  const items = [
    mk('A', { status: 'review', handoff: { summary: 'built it', files: 'a.ts', checks: 'ok', issues: 'none' } }),
    mk('B', { deps: ['A'] }),
  ]
  const text = wakeText(items)
  expect(text).toContain('A (sonnet): built it')
  expect(text).toContain('review')
})

test('folds a finished worker turn into the board', () => {
  const items = [mk('A', { status: 'doing', owner: 'ag1', tier: 'haiku' }), mk('B', { status: 'review', reviewerAgent: 'rv1' })]
  const usage = { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 2, cache_creation_input_tokens: 1, model: 'claude-haiku-4-5' }
  const w = applyAgentDone(items, 'ag1', 'HANDOFF\nsummary: ok\nfiles: a\nchecks: c\nissues: none', usage, 99)
  expect(w.kind).toBe('worker')
  const a = w.items.find(i => i.id === 'A')
  expect(a?.status).toBe('review')
  expect(a?.endedAt).toBe(99)
  expect(a?.handoff?.summary).toBe('ok')
  expect(a?.usage?.input).toBe(10)
  expect(a?.model).toBe('claude-haiku-4-5')
  const again = applyAgentDone(w.items, 'ag1', 'late chatter', usage, 120)
  expect(again.items.find(i => i.id === 'A')?.handoff?.summary).toBe('ok')
  expect(again.items.find(i => i.id === 'A')?.usage?.input).toBe(20)
  const r = applyAgentDone(items, 'rv1', 'VERDICT: accept looks fine', undefined, 5)
  expect(r.kind).toBe('reviewer')
  expect(r.items.find(i => i.id === 'B')?.reviewNotes).toContain('VERDICT: accept')
  expect(applyAgentDone(items, 'zzz', '', undefined, 1).kind).toBe('none')
})

test('timeline segments are proportional and never overflow', () => {
  const items = [
    mk('A', { addedAt: 0, startedAt: 20, reviewAt: 60, endedAt: 80, status: 'done' }),
    mk('B', { addedAt: 0, startedAt: 50, status: 'doing' }),
    mk('C', { addedAt: 0, status: 'todo' }),
    mk('D', { addedAt: 0, startedAt: 90, reviewAt: 95, status: 'review' }),
  ]
  const { rows, spanMs } = timelineSegments(items, 100)
  expect(spanMs).toBe(100)
  const a = rows[0]
  expect(a?.queued).toBe(20)
  expect(a?.work).toBe(40)
  expect(a?.review).toBe(20)
  expect(rows[1]?.work).toBe(50)
  expect(rows[2]?.queued).toBe(100)
  for (const r of rows) expect(r.pre + r.queued + r.work + r.review <= 100.1).toBe(true)
  expect(timelineSegments([], 5).rows.length).toBe(0)
})

test('parallel time ends at the hand-off, not at the review', () => {
  const items = [
    mk('A', { ownerKind: 'agent', startedAt: 0, reviewAt: 100, endedAt: 500 }),
    mk('B', { ownerKind: 'agent', startedAt: 50, reviewAt: 150, endedAt: 600 }),
  ]
  expect(parallelism(items)).toEqual({ sumMs: 200, wallMs: 150, savedMs: 50 })
})

test('worker briefs and the protocol carry the folder and git rules', () => {
  const brief = briefFor('goal', mk('A', { files: ['a.ts'] }), 'C:/dev/proj')
  expect(brief).toContain('Project folder: C:/dev/proj')
  expect(brief).toContain('git rev-parse --show-toplevel')
  expect(brief).toContain('Never run git write commands')
  expect(briefFor('goal', mk('A')).includes('Project folder')).toBe(false)
  expect(briefFor('goal', mk('A'))).toContain('Never add AI attribution')
  expect(orchText({ git: 'items' })).toContain('Co-Authored-By')
  expect(rulesText({ git: 'leave' })).toContain('uncommitted')
  expect(rulesText({ git: 'commit' })).toContain('CURRENT branch')
  expect(rulesText({ git: 'branch' })).toContain('orch/')
  expect(rulesText({ git: 'items' })).toContain('pull request')
  expect(rulesText({ git: 'items' })).toContain('keep the branch')
  expect(parseProjectConfig('{"git":"items"}')).toEqual({ git: 'items', budgets: { allowStop: true }, shipLimitUsd: 20 })
  expect(rulesText({ git: 'pr' })).toContain('pull request')
  const text = orchText({ git: 'pr' })
  expect(text).toContain('workdir')
  expect(text).toContain('propose_plan')
})

test('timeline widths are whole-number percentages that never add past 100', () => {
  const items = [
    mk('A', { addedAt: 0, startedAt: 333, reviewAt: 777, endedAt: 901, status: 'done' }),
    mk('B', { addedAt: 111, startedAt: 457, status: 'doing' }),
    mk('C', { addedAt: 222, status: 'todo' }),
    mk('D', { addedAt: 0, startedAt: 640, reviewAt: 999, status: 'review' }),
    mk('E', { addedAt: 5, startedAt: 6, reviewAt: 6, endedAt: 7, status: 'done' }),
  ]
  const { rows } = timelineSegments(items, 1013)
  for (const r of rows) {
    for (const n of [r.pre, r.queued, r.work, r.review]) expect(Number.isInteger(n)).toBe(true)
    expect(r.pre + r.queued + r.work + r.review <= 100).toBe(true)
  }
  expect((rows[4]?.work ?? 0) >= 1).toBe(true)
})

test('the local plan is mirrored onto the shared board without overwriting it', () => {
  const handoff = { summary: 'built it', files: 'a.ts', checks: 'ok', issues: 'none' }
  // an item the board has never seen is added
  const fresh = mirrorEvents([mk('A')], [], {})
  expect(fresh.events.map(e => e.type)).toEqual(['add'])
  // a fresh plan does not wipe progress already on the board
  const kept = mirrorEvents([mk('A')], [mk('A', { status: 'done' })], {})
  expect(kept.events.length).toBe(0)
  // progress made locally on first sight is posted
  const first = mirrorEvents([mk('A', { status: 'doing' })], [mk('A')], {})
  expect(first.events.map(e => e.type)).toEqual(['status'])
  // a change after that is posted: hand-off first, then the status
  const done = mirrorEvents([mk('A', { status: 'review', handoff })], [mk('A', { status: 'doing' })], first.seen)
  expect(done.events.map(e => e.type)).toEqual(['handoff', 'status'])
  // nothing changed, nothing posted
  const quiet = mirrorEvents([mk('A', { status: 'review', handoff })], [mk('A', { status: 'review', handoff })], done.seen)
  expect(quiet.events.length).toBe(0)
  // rework goes back to todo with the review notes as text
  const back = mirrorEvents([mk('A', { status: 'todo', rework: 1, notes: 'fix x', handoff })], [mk('A', { status: 'review', handoff })], done.seen)
  expect(back.events[0]?.status).toBe('todo')
  expect(back.events[0]?.text).toBe('fix x')
})

test('reads the project config file defensively', () => {
  expect(parseProjectConfig('{"board":"office-floor","orchestrate":true,"git":"leave"}')).toEqual({
    board: 'office-floor',
    orchestrate: true,
    git: 'leave',
    budgets: { allowStop: true },
    shipLimitUsd: 20,
  })
  expect(parseProjectConfig('not json')).toEqual({ budgets: { allowStop: true }, shipLimitUsd: 20 })
  expect(parseProjectConfig('[1]')).toEqual({ budgets: { allowStop: true }, shipLimitUsd: 20 })
  expect(parseProjectConfig('{"board":"../evil path","git":"force","orchestrate":"yes"}')).toEqual({ budgets: { allowStop: true }, shipLimitUsd: 20 })
})

test('role is optional and parsed from the field or a goal prefix', () => {
  const items = normalizeItems(
    [
      { id: 'A', title: 'a', goal: 'plain', tier: 'haiku' },
      { id: 'B', title: 'b', goal: '[builder · WO] build it', tier: 'sonnet' },
      { id: 'C', title: 'c', goal: '[writer] text', role: 'analyst' },
      { id: 'D', title: 'd', goal: '[nonsense] keep', role: 'boss' },
      { id: 'E', title: 'e', goal: '[reviewer] only role' },
    ],
    1,
  )
  expect(items[0]?.role).toBe(undefined)
  expect(items[1]?.role).toBe('builder')
  expect(items[1]?.goal).toBe('build it')
  expect(items[2]?.role).toBe('analyst')
  expect(items[3]?.role).toBe(undefined)
  expect(items[3]?.goal).toBe('[nonsense] keep')
  expect(items[4]?.role).toBe('reviewer')
  expect('temper' in (items[1] ?? {})).toBe(false)
})

test('brief carries a role persona only when a role is set', () => {
  expect(briefFor('g', mk('A', { role: 'builder' })).includes('Role: you are the builder')).toBe(true)
  expect(briefFor('g', mk('A')).includes('Role:')).toBe(false)
})

test('mirroring carries role and old events still replay', () => {
  const local = [mk('A', { role: 'designer' })]
  const { events } = mirrorEvents(local, [], {})
  const replayed = replayEvents(events.map((e, i) => ({ ...e, t: i, by: 'x' }) as BoardEvent))
  expect(replayed[0]?.role).toBe('designer')
  const old = replayEvents([{ t: 1, by: 'x', type: 'add', id: 'Z', item: mk('Z') }])
  expect(old[0]?.role).toBe(undefined)
  expect(old[0]?.id).toBe('Z')
})

test('reviewWake fires per handoff even while others run', () => {
  const h = { summary: 'done', files: 'a', checks: 'ok', issues: 'none' }
  const items = [mk('A', { status: 'review', handoff: h }), mk('B', { status: 'doing' }), mk('C', { deps: ['A'] })]
  const w = reviewWake(items, '')
  expect(w?.sig).toBe('A:0')
  expect(w?.text).toContain('Still running: B')
  expect(w?.text).toContain('without waiting')
  expect(reviewWake(items, 'A:0')).toBe(null)
  const two = [mk('A', { status: 'review', handoff: h }), mk('B', { status: 'review', handoff: h }), mk('C', { deps: ['A'] })]
  const w2 = reviewWake(two, 'A:0')
  expect(w2?.sig).toBe('A:0,B:0')
  expect(w2?.text).toContain('B (sonnet)')
  expect(w2?.text).not.toContain('A (sonnet)')
  expect(reviewWake([mk('A')], '')).toBe(null)
})

test('briefs carry only the item and cap hand-off summaries at 400 chars', () => {
  const dep = mk('A', { handoff: { summary: 'x'.repeat(900), files: '', checks: '', issues: 'none' } })
  const brief = briefFor('goal', mk('B', { deps: ['A'] }), undefined, [dep])
  const line = brief.split('\n').find(l => l.startsWith('Hand-off from A: ')) ?? ''
  expect(line.length).toBeLessThanOrEqual('Hand-off from A: '.length + 400)
  expect(line.includes('x'.repeat(401))).toBe(false)
  expect(briefFor('goal', mk('B')).includes('Hand-off from')).toBe(false)
})

test('reviewer brief points at the diff of the item files only', () => {
  const it = mk('A', { files: ['a.ts', 'b.ts'], check: 'plugin test .', handoff: { summary: 'did it', files: 'a.ts', checks: 'ok', issues: 'none' } })
  const b = reviewBriefFor(it)
  expect(b).toContain('git diff -- a.ts b.ts')
  expect(b).toContain('read-only')
  expect(b).toContain('cheapest command')
  expect(b).toContain('did it')
  expect(b).toContain('plugin test .')
})

test('tierModel maps tiers to the aliases the Agent tool accepts', () => {
  expect(tierModel('haiku')).toBe('haiku')
  expect(tierModel('sonnet')).toBe('sonnet')
  expect(tierModel('opus')).toBe('opus')
  expect(tierModel('codex')).toBe('haiku')
  expect(tierModel('inline')).toBeUndefined()
})

test('a long item goal reaches the worker whole', () => {
  const goal = 'x'.repeat(1500)
  const [it] = normalizeItems([{ id: 'A', title: 'a', goal }], 0)
  expect(it?.goal.length).toBe(1500)
  const [cut] = normalizeItems([{ id: 'B', title: 'b', goal: 'y'.repeat(GOAL_CAP + 50) }], 0)
  expect(cut?.goal.length).toBe(GOAL_CAP)
})

test('the project config carries breaker budgets and the /ship limit, ignoring junk', () => {
  const c = parseProjectConfig(JSON.stringify({ budgets: { agentTokens: 200000, runTokens: -5, allowStop: true }, shipLimitUsd: 2 }))
  expect(c.budgets).toEqual({ agentTokens: 200000, allowStop: true })
  expect(c.shipLimitUsd).toBe(2)
  expect(parseProjectConfig(JSON.stringify({ shipLimitUsd: 'lots' })).shipLimitUsd).toBe(20)
})

test('defaults: /ship auto-approves under $20, breaker allowStop is on, one rework per item', () => {
  const d = parseProjectConfig('{}')
  expect(d.shipLimitUsd).toBe(20)
  expect(d.budgets?.allowStop).toBe(true)
  expect(REWORK_CAP).toBe(1)
  expect(SHIP_LIMIT_USD).toBe(20)
})

test('autoApprove is read only when it is exactly true', () => {
  expect(parseProjectConfig('{"autoApprove":true}').autoApprove).toBe(true)
  expect(parseProjectConfig('{"autoApprove":"yes"}').autoApprove).toBeUndefined()
  expect(parseProjectConfig('{}').autoApprove).toBeUndefined()
})

test('project config reads codingOrder only as an array of strings', () => {
  expect(parseProjectConfig('{"codingOrder":["agy","codex","claude"]}').codingOrder).toEqual(['agy', 'codex', 'claude'])
  expect(parseProjectConfig('{"codingOrder":["codex",1]}').codingOrder).toBeUndefined()
  expect(parseProjectConfig('{}').codingOrder).toBeUndefined()
})

test('tier gate refuses Sonnet builders and unassigned Sonnet items while the first tier is under 90%', () => {
  expect(tierGate([mk('A', { role: 'builder' })], ['codex', 'agy', 'claude'], 89)).toEqual({
    ok: false,
    msg: 'Auto-approve refused: item A is on sonnet but codex usage is 89%. Re-propose with tier codex.',
  })
  expect(tierGate([mk('A', { role: 'reviewer' }), mk('B')], ['agy', 'codex'], 0)).toEqual({
    ok: false,
    msg: 'Auto-approve refused: item B is on sonnet but agy usage is 0%. Re-propose with tier agy.',
  })
})

test('Claude-only projects refuse external coding tiers at proposal and dispatch', () => {
  const config = parseProjectConfig('{"codingOrder":["claude"]}')
  const order = parseCodingOrder(config.codingOrder)
  for (const tier of ['codex', 'agy'] as const) {
    const item = mk('A', { tier })
    const msg = `Plan refused: item A is on ${tier} but this project's coding order is claude only. Re-propose on sonnet.`
    expect(tierGate([item], order, undefined)).toEqual({ ok: false, msg })
    expect(canStart([item], 'A', 4, order)).toBe(msg)
    expect(escalateTier(item, order)).toBe('sonnet')
  }
  const allowed = [mk('S'), mk('H', { tier: 'haiku' }), mk('I', { tier: 'inline' })]
  expect(tierGate(allowed, order, undefined)).toEqual({ ok: true })
  expect(canStart(allowed, 'S', 4, order)).toBeNull()
  expect(canStart(allowed, 'H', 4, order)).toBeNull()
  expect(codingOrderLine(order, '/plugin')).toBe("Coding order: claude only, codex and agy are off ('claude' means sonnet). For raw coding use sonnet.")
})

test('the full coding order allows both external tiers and preserves escalation', () => {
  const order = parseCodingOrder(['codex', 'agy', 'claude'])
  const codex = mk('C', { tier: 'codex' })
  const agy = mk('G', { tier: 'agy' })
  expect(tierGate([codex, agy], order, 89)).toEqual({ ok: true })
  expect(escalateTier(codex, order)).toBe('agy')
  expect(escalateTier(agy, order)).toBe('agy')
})

test('tier gate allows fallback at the threshold or without a qualifying tier or item', () => {
  expect(tierGate([mk('A')], ['codex'], 90)).toEqual({ ok: true })
  expect(tierGate([mk('A')], ['codex'], undefined)).toEqual({ ok: true })
  expect(tierGate([mk('A')], ['claude', 'codex'], 10)).toEqual({ ok: true })
  expect(tierGate([mk('A')], undefined, 10)).toEqual({ ok: true })
  expect(tierGate([mk('A', { role: 'reviewer' }), mk('B', { tier: 'agy', role: 'builder' })], ['agy'], 10)).toEqual({ ok: true })
})
