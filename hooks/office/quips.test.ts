import { expect, test } from 'claude-code/testing'
import { QUIPS, quipFor } from './quips'

test('quips are short and unique', () => {
  expect(new Set(QUIPS).size).toBe(QUIPS.length)
  for (const q of QUIPS) expect(q.length).toBeLessThanOrEqual(40)
})

test('a person keeps their quip, and n moves on', () => {
  expect(quipFor('ann')).toBe(quipFor('ann'))
  expect(quipFor('ann', 1)).not.toBe(quipFor('ann'))
  expect(QUIPS).toContain(quipFor('zed', 99))
})
