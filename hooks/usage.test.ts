import { expect, test } from 'claude-code/testing'

import { byChat, byDay, byProject, lastDays, runSummary, scanFiles, sumTotal, type UsageRow } from './usage'

const line = (id: string, ts: string, u: [number, number, number, number]) =>
  JSON.stringify({
    type: 'assistant',
    timestamp: ts,
    message: {
      id,
      usage: { input_tokens: u[0], output_tokens: u[1], cache_read_input_tokens: u[2], cache_creation_input_tokens: u[3] },
    },
  })

const fixture = (): Record<string, string> => ({
  'projA/chat1.jsonl': [
    line('m1', '2026-10-01T10:00:00Z', [1, 2, 3, 4]),
    line('m1', '2026-10-01T10:00:01Z', [1, 2, 3, 4]),
    line('m2', '2026-10-02T10:00:00Z', [10, 0, 0, 0]),
    'not json',
    JSON.stringify({ type: 'user', timestamp: '2026-10-02T10:00:00Z', message: { content: 'hi' } }),
  ].join('\n'),
  'projA/chat1/subagents/agent-x.jsonl': line('s1', '2026-10-01T11:00:00Z', [5, 5, 0, 0]),
  'projA/chat1/other.txt': line('z', '2026-10-01T11:00:00Z', [999, 0, 0, 0]),
  'projB/chat2.jsonl': line('m3', '2026-10-02T09:00:00Z', [100, 0, 0, 0]),
})

test('scanner gives one total per chat per day', () => {
  const rows = scanFiles(fixture())
  expect(rows.length).toBe(3)
  expect(sumTotal(rows)).toBe(130)
  expect(byDay(rows)).toEqual([
    { key: '2026-10-01', tokens: 20 },
    { key: '2026-10-02', tokens: 110 },
  ])
  expect(byProject(rows)).toEqual([
    { key: 'projB', tokens: 100 },
    { key: 'projA', tokens: 30 },
  ])
  expect(byChat(rows)).toEqual([
    { key: 'chat2', tokens: 100 },
    { key: 'chat1', tokens: 30 },
  ])
})

test('lastDays keeps the window only', () => {
  const rows: UsageRow[] = [
    { day: '2026-10-01', project: 'p', chat: 'c', tokens: 1 },
    { day: '2026-10-05', project: 'p', chat: 'c', tokens: 2 },
  ]
  expect(sumTotal(lastDays(rows, '2026-10-05', 2))).toBe(2)
  expect(sumTotal(lastDays(rows, '2026-10-05', 5))).toBe(3)
})

import { agentKey, emptyUsageLog, formatUsageLog, phaseOf, recordTurn } from './usage'

const u = (i: number, o: number, model = 'claude-sonnet-4') => ({
  input_tokens: i,
  output_tokens: o,
  cache_read_input_tokens: 0,
  cache_creation_input_tokens: 0,
  model,
})

test('a turn.complete row lands under its agent and phase', () => {
  let log = emptyUsageLog()
  log = recordTurn(log, { kind: 'worker', id: 'W0-1', role: 'builder' }, 'build', u(1000, 500))
  log = recordTurn(log, { kind: 'lead', id: '' }, 'build', u(10, 10))
  log = recordTurn(log, { kind: 'worker', id: 'W0-1', role: 'builder' }, 'build', u(1000, 500))
  const w = log.byAgent[agentKey({ kind: 'worker', id: 'W0-1', role: 'builder' })]!
  expect(w.turns).toBe(2)
  expect(w.tokens).toBe(3000)
  expect(log.byAgent['lead']!.tokens).toBe(20)
  expect(log.byPhase['build']!.tokens).toBe(3020)
  expect(log.byPhase['scout']).toBe(undefined)
  expect(w.usd).toBeGreaterThan(0)
})

test('phases map from ship phases; no phase leaves byPhase alone', () => {
  expect(phaseOf('approve')).toBe('plan')
  expect(phaseOf('done')).toBe(undefined)
  expect(phaseOf('build', 'polish')).toBe('polish')
  const log = recordTurn(emptyUsageLog(), { kind: 'lead', id: '' }, undefined, u(1, 1, 'mystery'))
  expect(Object.keys(log.byPhase).length).toBe(0)
  expect(log.byAgent['lead']!.usd).toBe(0)
  expect(formatUsageLog(log)).toContain('lead: 2 tokens')
})

test('runSummary totals one run by agent and phase', () => {
  const row = (runId: string, agent: string, phase: string | undefined, tokens: number, usd: number) => ({ at: 1, runId, agent, ...(phase ? { phase } : {}), tokens, usd })
  const log = { byAgent: {}, byPhase: {}, rows: [row('r1', 'lead', 'plan', 10, 1), row('r1', 'role:scout', 'scout', 5, 0.5), row('r1', 'lead', 'build', 20, 2), row('r2', 'lead', 'plan', 99, 9)] }
  const s = runSummary(log, 'r1')
  expect(s.turns).toBe(3)
  expect(s.tokens).toBe(35)
  expect(Math.round(s.usd * 100)).toBe(350)
  expect(s.byAgent.lead).toEqual({ turns: 2, tokens: 30, usd: 3 })
  expect(s.byPhase.scout!.tokens).toBe(5)
  expect(runSummary(log, 'none').turns).toBe(0)
})

test('per project shows the folder name, from the recorded cwd or else the directory name', () => {
  const withCwd = JSON.stringify({ type: 'user', cwd: 'C:\\dev\\severance-floor', timestamp: '2026-10-01T10:00:00Z' })
  const rows = scanFiles({
    'C--dev-severance-floor/c1.jsonl': [withCwd, line('m1', '2026-10-01T10:00:00Z', [7, 0, 0, 0])].join('\n'),
    'D--work-other/c2.jsonl': line('m2', '2026-10-01T10:00:00Z', [3, 0, 0, 0]),
  })
  expect(byProject(rows)).toEqual([
    { key: 'severance-floor', tokens: 7 },
    { key: 'work-other', tokens: 3 },
  ])
})
