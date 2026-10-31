import { expect, test } from 'claude-code/testing'
import { BREAK_IDS, breakSeatFor } from './breaks'
import { STATION_BY_ID } from './map'

test('there are three break stations, all in the break room', () => {
  expect(BREAK_IDS.length).toBe(3)
  for (const id of BREAK_IDS) expect(STATION_BY_ID.get(id)?.room).toBe('break')
})

test('deterministic, and never a taken station', () => {
  expect(breakSeatFor('ann')).toBe(breakSeatFor('ann'))
  const taken: string[] = []
  for (const p of ['a', 'b', 'c']) {
    const s = breakSeatFor(p, taken)!
    expect(taken).not.toContain(s)
    taken.push(s)
  }
  expect(new Set(taken).size).toBe(3)
  expect(breakSeatFor('d', taken)).toBeNull()
})
