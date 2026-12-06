import { expect, test } from 'claude-code/testing'

import { readCodexUsage } from './codexusage'

const home = 'C:/Users/test'
const root = `${home}/.codex/sessions`
const file = (name: string, mtimeMs: number) => ({ name, mtimeMs, kind: 'file' as const })
const dir = (name: string) => ({ name, mtimeMs: 0, kind: 'dir' as const })
const snapshot = (fiveHour: number, week: number) => JSON.stringify({
  type: 'event_msg',
  payload: {
    type: 'token_count',
    rate_limits: {
      primary: { used_percent: fiveHour, resets_at: 3600 },
      secondary: { used_percent: week, resets_at: 86400 },
    },
  },
})

function fakeFs(
  dirs: Record<string, (ReturnType<typeof file> | ReturnType<typeof dir>)[]>,
  files: Record<string, string>,
) {
  return {
    list: async (path: string) => {
      if (!(path in dirs)) throw new Error('missing directory')
      return dirs[path] ?? []
    },
    read: async (path: string) => {
      const data = files[path]
      if (data === undefined) throw new Error('missing file')
      return data
    },
  }
}

test('Codex usage reads the newest nested JSONL by modification time and uses its last snapshot', async () => {
  const fs = fakeFs({
    [root]: [dir('2025'), file('newer.txt', 40), file('latest-name.jsonl', 10)],
    [`${root}/2025`]: [dir('12')],
    [`${root}/2025/12`]: [file('rollout.jsonl', 20)],
  }, {
    [`${root}/2025/12/rollout.jsonl`]: [
      snapshot(90, 95), snapshot(12.5, 89), '{"payload":{"rate_limits":null}}', '{"rate_limits":',
    ].join('\r\n'),
  })

  expect(await readCodexUsage(fs, 'C:\\Users\\test\\', 0)).toEqual({
    fiveHour: { usedPct: 12.5, resetsAt: '1970-01-01T01:00:00.000Z' },
    week: { usedPct: 89, resetsAt: '1970-01-02T00:00:00.000Z' },
    ok: true,
  })
})

test('Codex usage is over the threshold when either window reaches 90%', async () => {
  for (const [fiveHour, week] of [[90, 10], [10, 90]] as const) {
    const fs = fakeFs({ [root]: [file('log.jsonl', 1)] }, { [`${root}/log.jsonl`]: snapshot(fiveHour, week) })
    expect((await readCodexUsage(fs, home, 0))?.ok).toBe(false)
  }
})

test('Codex usage zeroes expired windows independently and omits their reset times', async () => {
  const fs = fakeFs({ [root]: [file('log.jsonl', 1)] }, { [root + '/log.jsonl']: snapshot(99, 90) })
  expect(await readCodexUsage(fs, home, 3_600_001)).toEqual({
    fiveHour: { usedPct: 0 },
    week: { usedPct: 90, resetsAt: '1970-01-02T00:00:00.000Z' },
    ok: false,
  })
  expect(await readCodexUsage(fs, home, 86_400_001)).toEqual({
    fiveHour: { usedPct: 0 },
    week: { usedPct: 0 },
    ok: true,
  })
})

test('Codex usage returns null when the session directory or log is missing', async () => {
  expect(await readCodexUsage(fakeFs({}, {}), home)).toBeNull()
  expect(await readCodexUsage(fakeFs({ [root]: [file('log.jsonl', 1)] }, {}), home)).toBeNull()
})

test('Codex usage does not fall back to an older session when the newest has no snapshot', async () => {
  const fs = fakeFs({ [root]: [file('old.jsonl', 1), file('new.jsonl', 2)] }, {
    [`${root}/old.jsonl`]: snapshot(10, 20),
    [`${root}/new.jsonl`]: '{"type":"session_meta"}',
  })
  expect(await readCodexUsage(fs, home)).toBeNull()
})
