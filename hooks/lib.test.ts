import { expect, test } from 'claude-code/testing'

import {
  BIG_AT,
  addUsage,
  bar,
  detectIntent,
  finishTask,
  fmtDuration,
  fmtTokens,
  fmtUsd,
  groupByChat,
  ledgerMarkdown,
  migrateHistory,
  newTask,
  parseFrontmatter,
  recommend,
  scoreBigness,
  summarizeByLevel,
  tierOf,
  totalTokens,
} from './lib'

test('parses frontmatter', () => {
  const fm = parseFrontmatter('---\nname: pdf\ndescription: "Work with PDF files"\n---\nbody')
  expect(fm.name).toBe('pdf')
  expect(fm.description).toBe('Work with PDF files')
})

test('reads the origin marker of a skill you made', () => {
  const mine = parseFrontmatter('---\nname: motion-reel\ndescription: Make a video\norigin: mine\n---\nbody')
  expect(mine.origin).toBe('mine')
  expect(parseFrontmatter('---\nname: x\ndescription: y\n---\nbody').origin).toBe(undefined)
})

test('recommends by keyword', () => {
  const skills = [
    { name: 'pdf', description: 'Read, merge and split PDF files', source: 'x' },
    { name: 'xlsx', description: 'Spreadsheet files', source: 'x' },
  ]
  expect(recommend('please merge these pdf files', skills)).toEqual(['pdf'])
  expect(recommend('hello', skills)).toEqual([])
})

test('detects real research asks but not the word as a feature name', () => {
  expect(detectIntent('research solar panels').isResearch).toBe(true)
  expect(detectIntent('firstly i want you to research a bit about agents').isResearch).toBe(true)
  expect(detectIntent('Can you research the best CRDT library?').isResearch).toBe(true)
  expect(detectIntent('remove the Now and Research panel from the pane').isResearch).toBe(false)
  expect(detectIntent('Research panel looks bland').isResearch).toBe(false)
  expect(detectIntent('improve the ui of the mod and research a bit').isResearch).toBe(false)
  expect(detectIntent('/research x').isResearch).toBe(false)
})

test('detects browse intent', () => {
  expect(detectIntent('go to amazon.com and search for a lamp').isBrowse).toBe(true)
  expect(detectIntent('fix the bug in app.ts').isBrowse).toBe(false)
})

test('scores big and small drafts', () => {
  const big = scoreBigness(
    'Refactor all of the codebase:\n- move auth to src/auth.ts\n- update src/api.ts and src/db.ts\n- migrate every test\n- audit docs in README.md',
  )
  expect(big.score >= BIG_AT).toBe(true)
  expect(big.level).toBe('big')
  const small = scoreBigness('fix a typo in README.md')
  expect(small.level).toBe('small')
  expect(scoreBigness('/mc').score).toBe(0)
  expect(scoreBigness('do it', { toolCalls: 30 }).reasons.length > 0).toBe(true)
})

test('ledger records tokens and cost per task', () => {
  const t0 = newTask('t1', 'Add   a button to the pane', 1000, 1.0, { score: 2, level: 'small' })
  expect(t0.title).toBe('Add a button to the pane')
  const usage = {
    input_tokens: 100,
    output_tokens: 50,
    cache_read_input_tokens: 1000,
    cache_creation_input_tokens: 10,
    model: 'claude-sonnet-5-5',
  }
  const t1 = addUsage(addUsage(t0, false, usage), true, { ...usage, model: 'claude-haiku-4-5' })
  expect(totalTokens(t1.main)).toBe(1160)
  expect(totalTokens(t1.sub)).toBe(1160)
  expect(t1.agents).toBe(1)
  expect(t1.models.length).toBe(2)
  const done = finishTask(t1, 5000, 1.4, 12)
  expect(Math.round((done.usd ?? 0) * 100)).toBe(40)
  expect('startUsd' in done).toBe(false)
  expect(finishTask(t1, 5000, undefined, undefined).usd).toBe(undefined)
})

test('summarizes by level', () => {
  const mk = (level: 'small' | 'big', usd: number) => ({
    ...finishTask(newTask(level + usd, 'x', 0, 0, { score: 1, level }), 10, usd, 1),
    toolCalls: level === 'big' ? 100 : 5,
  })
  const sums = summarizeByLevel([mk('small', 0.1), mk('big', 1), mk('big', 3)])
  expect(sums.length).toBe(2)
  expect(sums.find(s => s.level === 'big')?.avgUsd).toBe(2)
})

test('formats', () => {
  expect(fmtTokens(950)).toBe('950')
  expect(fmtTokens(1500)).toBe('1.5k')
  expect(fmtTokens(2500000)).toBe('2.5M')
  expect(fmtUsd(0.004)).toBe('<$0.01')
  expect(fmtUsd(1.236)).toBe('$1.24')
  expect(fmtDuration(125000)).toBe('2m05s')
  expect(bar(3, 5, 10)).toBe('▰▰▰▰▰▰▱▱▱▱')
  expect(tierOf('claude-haiku-4-5-20251001')).toBe('haiku')
  expect(tierOf('claude-opus-5-5')).toBe('opus')
})

test('groups history by chat and migrates old rows', () => {
  const adv = { score: 1, level: 'small' as const }
  const a = newTask('1', 'one', 1, undefined, adv, { id: 'a', title: 'Alpha' })
  const b = newTask('2', 'two', 2, undefined, adv, { id: 'b', title: 'Beta' })
  const a2 = newTask('3', 'three', 3, undefined, adv, { id: 'a', title: 'Alpha' })
  const g = groupByChat([a2, b, a])
  expect(g.map(x => x.chat)).toEqual(['a', 'b'])
  expect(g[0]!.tasks.length).toBe(2)
  const { chat: _c, chatTitle: _t, ...old } = a
  const m = migrateHistory([old, b])
  expect(m[0]!.chat).toBe('old')
  expect(m[0]!.chatTitle).toBe('Earlier chats')
  expect(m[1]!.chat).toBe('b')
  expect(ledgerMarkdown(m, 'b')).toContain('two')
  expect(ledgerMarkdown(m, 'b')).not.toContain('one')
})
