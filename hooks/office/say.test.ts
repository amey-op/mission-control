import { expect, test } from 'claude-code/testing'

import { AWAITING, DONE, NEEDS_YOU, TARGET_MAX, clip, commandWords, nameMap, sayMap, sayOf, sayOfCall } from './say'
import type { Person } from './people'

test('a tool call says what it does and to what, with its sign first', () => {
  expect(sayOfCall({ tool: 'Read', input: { file_path: 'C:\\dev\\x\\SPEC.md' } })).toBe('< reading SPEC.md')
  expect(sayOfCall({ tool: 'Edit', input: { file_path: 'hooks/office/scene.ts' } })).toBe('> editing scene.ts')
  expect(sayOfCall({ tool: 'Bash', input: { command: 'cd x && claude plugin test .' } })).toBe('$ running tests')
  expect(sayOfCall({ tool: 'Grep', input: { pattern: 'sayOf' } })).toBe('? finding sayOf')
  expect(sayOfCall({ tool: 'WebFetch', input: { url: 'https://www.github.com/a/b' } })).toBe('@ github.com')
  expect(sayOfCall({ tool: 'Read' })).toBe('< reading')
  expect(sayOfCall({ tool: 'TodoWrite' })).toBe(undefined)
})

test('long targets are cut, commands are said in a word or two', () => {
  expect(clip('a_really_long_file_name.ts').length).toBe(TARGET_MAX)
  expect(clip('a_really_long_file_name.ts').endsWith('..')).toBe(true)
  expect(clip('short.ts')).toBe('short.ts')
  expect(commandWords('npx tsc -p . --noEmit')).toBe('type checking')
  expect(commandWords('git status --short')).toBe('git status')
  expect(commandWords('ls -la')).toBe('ls')
})

test('a state wins over a tool and a person at rest says nothing', () => {
  const w: Person = { id: 'worker:I1', name: '', role: 'builder', activity: 'edit', itemId: 'I1', agentId: 'a1' }
  const calls = [{ tool: 'Edit', agentId: 'a1', input: { file_path: 'a/b/c.ts' } }, { tool: 'Read', input: { file_path: 'PLAN.md' } }]
  expect(sayOf(w, calls)).toBe('> editing c.ts')
  expect(sayOf({ ...w, waiting: true }, calls)).toBe(AWAITING)
  expect(sayOf({ ...w, signal: 'stamp' }, calls)).toBe(DONE)
  expect(sayOf({ id: 'head', name: '', role: 'head', activity: 'read', signal: 'hand' }, calls)).toBe(NEEDS_YOU)
  expect(sayOf({ id: 'head', name: '', role: 'head', activity: 'read' }, calls)).toBe('< reading PLAN.md')
  expect(sayOf({ ...w, activity: 'idle' }, calls)).toBe(undefined)
  // no call to read from: the activity alone
  expect(sayOf({ ...w, activity: 'bash' })).toBe('$ running')
})

test('maps for the scene: lines for those who talk, a name for everyone', () => {
  const people: Person[] = [
    { id: 'head', name: '', role: 'head', activity: 'idle' },
    { id: 'worker:I1', name: 'Mark S. 2', role: 'builder', activity: 'bash', agentId: 'a1' },
  ]
  const say = sayMap(people, [{ tool: 'Bash', agentId: 'a1', input: { command: 'npm test' } }])
  expect(say.size).toBe(1)
  expect(say.get('worker:I1')).toBe('$ running tests')
  const names = nameMap(people)
  expect(names.get('head')).toBe('Harmony Cobel')
  expect(names.get('worker:I1')).toBe('Mark S. 2')
})
