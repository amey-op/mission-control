import { expect, test } from 'claude-code/testing'

import { checksResult, finishEvent, reviewPhase, pointsAutoApprove } from './shipfinish'

test('checksResult parses pass and fail', () => {
  expect(checksResult('x\nCHECKS pass: 12 tests, tsc clean')).toEqual({ ok: true, summary: '12 tests, tsc clean' })
  expect(checksResult('CHECKS fail: tsc errors')).toEqual({ ok: false, summary: 'tsc errors' })
  expect(checksResult('checks PASS').ok).toBe(true)
})

test('checksResult: last line wins, missing is a fail', () => {
  expect(checksResult('CHECKS fail: a\nCHECKS pass: b').ok).toBe(true)
  expect(checksResult('all good').ok).toBe(false)
})

test('finishEvent', () => {
  expect(finishEvent(true)).toBe('integrated')
  expect(finishEvent(false)).toBe('integrate-failed')
})

test('reviewPhase', () => {
  expect(reviewPhase([{ status: 'done' }, { status: 'review' }])).toBe('review')
  expect(reviewPhase([{ status: 'working' }])).toBe('build')
  expect(reviewPhase([])).toBe('build')
})

test('pointsAutoApprove needs both to fit', () => {
  expect(pointsAutoApprove(1, 2, null, 50)).toBe(true)
  expect(pointsAutoApprove(3, 2, null, 5)).toBe(false)
  expect(pointsAutoApprove(1, 2, 100, 50)).toBe(true)
  expect(pointsAutoApprove(1, 2, 40, 50)).toBe(false)
})
