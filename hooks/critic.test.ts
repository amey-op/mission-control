import { expect, test } from 'claude-code/testing'

import { parseCritic, routeReview, reworkNotes } from './critic'

const GOOD = `SCORE 6/10
DEFECTS
- Hero text has low contrast
- 2. Footer overlaps content
VERDICT rework`

test('parses score, defects, verdict', () => {
  const p = parseCritic(GOOD)
  expect(p.score).toBe(6)
  expect(p.defects).toEqual(['Hero text has low contrast', '2. Footer overlaps content'])
  expect(p.verdict).toBe('rework')
})

test('accept with no defects', () => {
  expect(parseCritic('SCORE 9/10\nDEFECTS\nnone\nVERDICT accept')).toEqual({ score: 9, defects: [], verdict: 'accept' })
})

test('malformed text fails safe', () => {
  expect(parseCritic('looks fine to me')).toEqual({ score: 0, defects: [], verdict: 'rework' })
  expect(parseCritic(undefined as unknown as string).verdict).toBe('rework')
  expect(parseCritic('SCORE 15/10\nVERDICT maybe').score).toBe(10)
})

test('routes visible items to the critic', () => {
  expect(routeReview({ role: 'designer' })).toBe('critic')
  expect(routeReview({ role: 'builder', files: ['a.ts', 'site/index.html'] })).toBe('critic')
  expect(routeReview({ files: ['x.SVG'] })).toBe('critic')
  expect(routeReview({ role: 'builder', files: ['a.ts', 'b.json'] })).toBe('lead')
  expect(routeReview({})).toBe('lead')
})

test('rework notes', () => {
  expect(reworkNotes(parseCritic('SCORE 9/10\nVERDICT accept'))).toBe('')
  const n = reworkNotes(parseCritic(GOOD))
  expect(n).toContain('6/10')
  expect(n).toContain('1. Hero text has low contrast')
})
