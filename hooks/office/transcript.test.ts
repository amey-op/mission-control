import { expect, test } from 'claude-code/testing'

import { handoff, parseTranscript, projectFolder, tailTranscript, totals, transcriptCandidates } from './transcript'
import type { TranscriptReader } from './transcript'

const FAKE = [
  { type: 'user', timestamp: 't1', message: { content: 'build the thing' } },
  { type: 'summary' },
  { type: 'assistant', timestamp: 't2', message: { id: 'm1', content: [{ type: 'thinking', thinking: 'x' }, { type: 'text', text: 'on it' }], usage: { input_tokens: 10, output_tokens: 5 } } },
  { type: 'assistant', timestamp: 't2', message: { id: 'm1', content: [{ type: 'tool_use', name: 'Bash', input: { command: 'ls  -la' } }], usage: { input_tokens: 10, output_tokens: 20, cache_read_input_tokens: 100 } } },
  { type: 'user', timestamp: 't3', message: { content: [{ type: 'tool_result', content: 'abcd', is_error: true }] } },
  { type: 'assistant', timestamp: 't4', message: { id: 'm2', content: [{ type: 'text', text: 'HANDOFF\nsummary: done' }] } },
]
const RAW = FAKE.map(o => JSON.stringify(o)).join('\n') + '\nnot json\n'

const reader = (files: Record<string, string>): TranscriptReader => ({
  find: id => (id in files ? id : null),
  read: f => files[f] ?? null,
})

test('parses, merges one API message and skips non-messages', () => {
  const m = parseTranscript(RAW)
  expect(m.length).toBe(4)
  expect(m[1]?.text).toBe('on it')
  expect(m[1]?.thinking).toBe(1)
  expect(m[1]?.tools).toEqual([{ name: 'Bash', input: 'command=ls -la' }])
  expect(m[1]?.usage?.out).toBe(20)
  expect(m[2]?.results).toEqual([{ ok: false, size: 4 }])
})

test('tail keeps the last n and reports the kind', () => {
  const t = tailTranscript(reader({ '/p/subagents/agent-a.jsonl': RAW }), '/p/subagents/agent-a.jsonl', 2)
  expect(t?.kind).toBe('subagent')
  expect([t?.total, t?.shown]).toEqual([4, 2])
  expect(tailTranscript(reader({}), 'nope')).toBeNull()
})

test('totals price the usage and handoff finds the block', () => {
  const m = parseTranscript(RAW)
  const t = totals(m)
  expect(t.tokens).toBe(130)
  expect(Math.abs(t.cost - (10 * 3 + 20 * 15 + 100 * 0.3) / 1e6) < 1e-9).toBe(true)
  expect(handoff(m)).toBe('HANDOFF summary: done')
  expect(handoff([])).toBeNull()
})

test('clips long text', () => {
  const long = JSON.stringify({ type: 'user', message: { content: 'x'.repeat(50) } })
  expect(parseTranscript(long, 10)[0]?.text).toBe('xxxxxxxxxx...(+40)')
})

test('transcriptCandidates tries the cwd folder first, then every other folder', () => {
  expect(projectFolder('C:/dev/severance-floor')).toBe('C--dev-severance-floor')
  const main = transcriptCandidates('/p', 'C:/dev/severance-floor', ['scratch-x', 'C--dev-severance-floor'], 'sid')
  expect(main).toEqual(['/p/C--dev-severance-floor/sid.jsonl', '/p/scratch-x/sid.jsonl'])
  const sub = transcriptCandidates('/p', 'C:/dev', ['scratch-x'], 'sid', 'a1')
  expect(sub[1]).toBe('/p/scratch-x/sid/subagents/agent-a1.jsonl')
})
