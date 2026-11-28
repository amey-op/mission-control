import { expect, test } from 'claude-code/testing'

import { byChat, byDay, byProject, lastDays, scanFiles, sumTotal, type UsageRow } from './usage'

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
