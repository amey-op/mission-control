import { expect, test } from 'claude-code/testing'

import { measureText } from './pixeltext'
import { BINS, BIN_H, SVG_BUDGET, WIDTH, binOf, counts, fillRows, fileName, terminalSvg, percent } from './terminal'
import type { Item, Status } from '../../types'

const item = (id: string, status: Status, rework = 0): Item => ({
  id,
  title: `Task ${id}`,
  goal: '',
  files: [],
  deps: [],
  tier: 'sonnet',
  size: 'S',
  check: '',
  status,
  rework,
  notes: '',
})

const plan: Item[] = [item('A', 'todo'), item('B', 'todo'), item('C', 'doing'), item('D', 'doing', 1), item('E', 'review'), item('F', 'done'), item('G', 'done', 2)]

test('five bins in order', () => {
  expect(BINS.map(b => b.label)).toEqual(['TO DO', 'DOING', 'REVIEW', 'REWORK', 'DONE'])
})

test('a sent-back item is in Rework until it is handed on again', () => {
  expect(binOf(item('x', 'doing', 1))).toBe('rework')
  expect(binOf(item('x', 'review', 1))).toBe('review')
  expect(binOf(item('x', 'done', 2))).toBe('done')
  expect(counts(plan)).toEqual({ todo: 2, doing: 1, review: 1, rework: 1, done: 2 })
})

test('percent and fill rows', () => {
  expect(percent(plan)).toBe(28)
  expect(percent([])).toBe(0)
  expect(fillRows(0, 7)).toBe(0)
  expect(fillRows(1, 1000)).toBe(1)
  expect(fillRows(7, 7)).toBe(BIN_H - 2)
})

test('file name comes from the goal and fits', () => {
  expect(fileName('Ship the login flow')).toBe('SHIP_THE_LOGIN_FLOW.PLN')
  expect(fileName('')).toBe('PLAN.PLN')
  const long = fileName('Rewrite the authentication middleware so session tokens rotate and the legacy cookie path is retired')
  expect(measureText(long, 'jost', 7).width <= 160).toBe(true)
  expect(long.endsWith('.PLN')).toBe(true)
})

test('svg is pure, integer, in budget and scales with the plan', () => {
  const s = terminalSvg('Ship the new login flow', plan)
  expect(s).toBe(terminalSvg('Ship the new login flow', plan))
  expect(s.length < SVG_BUDGET).toBe(true)
  expect(s.includes('<script') || s.includes('$')).toBe(false)
  expect(s.includes(`viewBox="0 0 ${WIDTH} `)).toBe(true)
  for (const m of s.matchAll(/ (?:x|y|width|height)="([^"]*)"/g)) expect(/^-?\d+$/.test(m[1]!)).toBe(true)
  const big = Array.from({ length: 200 }, (_, i) => item(`I${i}`, (['todo', 'doing', 'review', 'done'] as Status[])[i % 4]!, i % 7 === 0 ? 1 : 0))
  expect(terminalSvg('Big', big).length < SVG_BUDGET).toBe(true)
  expect(terminalSvg('Empty', []).length < SVG_BUDGET).toBe(true)
})
