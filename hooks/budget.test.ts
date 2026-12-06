import { expect, test } from 'claude-code/testing'

import { parseBudget, startBudget, observe, spent, pace, tierFor, fits, remainingPoints, park, resumable, dueItems, unpark, budgetLine, type Reading } from './budget'

const H = 3_600_000
const T0 = Date.parse('2026-12-05T10:00:00Z')
const iso = (t: number) => new Date(t).toISOString()
const rd = (five: number, week: number, fiveReset = T0 + 3 * H, weekReset = T0 + 48 * H): Reading => [
  { kind: 'five_hour', percentUsed: five, resetsAt: iso(fiveReset) },
  { kind: 'seven_day', percentUsed: week, resetsAt: iso(weekReset) },
]

test('parse forms', () => {
  expect(parseBudget('5h 30% week 10%')).toEqual({ kind: 'set', fiveHour: 30, week: 10 })
  expect(parseBudget('5h 30 week 10')).toEqual({ kind: 'set', fiveHour: 30, week: 10 })
  expect(parseBudget('week 10%')).toEqual({ kind: 'set', week: 10 })
  expect(parseBudget('OFF')).toEqual({ kind: 'off' })
  expect(parseBudget('later fix the docs tomorrow')).toEqual({ kind: 'later', text: 'fix the docs tomorrow' })
  expect(parseBudget('later').kind).toBe('error')
  expect(parseBudget('').kind).toBe('error')
  expect(parseBudget('5h lots').kind).toBe('error')
  expect(parseBudget('5h 150%').kind).toBe('error')
})

test('spent counts points since the baseline', () => {
  const b = startBudget({ fiveHour: 30, week: 10 }, rd(20, 5), T0)
  expect(b.fiveHour?.baseline).toBe(20)
  expect(spent(b, rd(32, 8), T0 + H)).toEqual({ fiveHour: 12, week: 3 })
  expect(spent(startBudget({ week: 10 }, rd(20, 5), T0), rd(32, 8), T0 + H)).toEqual({ week: 3 })
})

test('a reset clears spend for the restarted window only', () => {
  let b = startBudget({ fiveHour: 30, week: 10 }, rd(20, 5), T0)
  b = observe(b, rd(30, 7), T0 + 2 * H)
  b.fiveHour!.carried = 3 // A budget saved before carry-over was removed: the old points are ignored.
  const after = rd(4, 7, T0 + 8 * H)
  expect(spent(b, rd(30, 7), T0 + 2 * H)).toEqual({ fiveHour: 10, week: 2 })
  expect(spent(b, [], T0 + 4 * H)).toEqual({ fiveHour: 0, week: 2 })
  expect(spent(b, after, T0 + 4 * H)).toEqual({ fiveHour: 4, week: 2 })
  b = observe(b, after, T0 + 4 * H)
  expect(b.fiveHour).toEqual({ cap: 30, baseline: 0, carried: 0, resetsAt: T0 + 8 * H, last: 4 })
  expect(spent(b, after, T0 + 4 * H)).toEqual({ fiveHour: 4, week: 2 })
  expect(spent(b, rd(6, 8, T0 + 8 * H), T0 + 5 * H)).toEqual({ fiveHour: 6, week: 3 })
})

test('27 points after a reset stays at normal pace under a 75-point cap', () => {
  const b = observe(startBudget({ fiveHour: 75 }, rd(30, 0), T0), rd(100, 0), T0 + 2 * H)
  const now = T0 + 3 * H
  const after = rd(27, 0, now + 5 * H)
  expect(spent(b, after, now)).toEqual({ fiveHour: 27 })
  expect(pace(b, after, now)).toBe('ok')
  const rolled = observe(b, after, now)
  expect(spent(rolled, after, now)).toEqual({ fiveHour: 27 })
  expect(pace(rolled, after, now)).toBe('ok')
})

test('slow at 70 percent of a cap, stop at 100', () => {
  const b = startBudget({ fiveHour: 30, week: 10 }, rd(0, 0), T0)
  expect(pace(b, rd(20, 1), T0)).toBe('ok')
  expect(pace(b, rd(21, 1), T0)).toBe('slow')
  expect(pace(b, rd(5, 7), T0)).toBe('slow')
  expect(pace(b, rd(5, 10), T0)).toBe('stop')
  expect(pace(b, rd(30, 0), T0)).toBe('stop')
  expect(remainingPoints(b, rd(21, 4), T0)).toBe(6)
  expect(remainingPoints({ setAt: T0 }, rd(1, 1), T0)).toBe(Infinity)
})

test('tier down when slow, none when stopped', () => {
  expect(tierFor('opus', 'ok')).toBe('opus')
  expect(tierFor('opus', 'slow')).toBe('sonnet')
  expect(tierFor('sonnet', 'slow')).toBe('sonnet')
  expect(tierFor('haiku', 'slow')).toBe('haiku')
  expect(tierFor('opus', 'stop')).toBe(null)
  expect(tierFor('sonnet', 'stop')).toBe(null)
})

test('fits needs a known estimate inside the room left', () => {
  expect(fits({ usd: 1 }, { usd: 2 })).toBe(true)
  expect(fits({ usd: 3 }, { usd: 2 })).toBe(false)
  expect(fits({ points: 2 }, { points: 2 })).toBe(true)
  expect(fits({ points: 3, usd: 1 }, { points: 2, usd: 5 })).toBe(false)
  expect(fits({}, { usd: 2, points: 2 })).toBe(false)
  expect(fits({ usd: 1 }, { points: 2 })).toBe(false)
})

test('later queue resumes after every capped window resets', () => {
  const b = startBudget({ fiveHour: 30, week: 10 }, rd(0, 0), T0)
  let q = park([], 'w1', 'week cap', b, T0)
  q = park(q, 'w2', 'five-hour cap', startBudget({ fiveHour: 30 }, rd(0, 0), T0), T0)
  expect(q.map(x => x.id)).toEqual(['w1', 'w2'])
  expect(resumable(q[0]!, T0 + 4 * H)).toBe(false)
  expect(resumable(q[1]!, T0 + 4 * H)).toBe(true)
  expect(dueItems(q, T0 + 49 * H).map(x => x.id)).toEqual(['w1', 'w2'])
  expect(unpark(q, ['w2']).map(x => x.id)).toEqual(['w1'])
  expect(park(q, 'w1', 'again', b, T0 + 1).filter(x => x.id === 'w1')).toHaveLength(1)
  expect(resumable(park([], 'x', 'r', undefined, T0)[0]!, T0)).toBe(true)
})

test('budget line', () => {
  const b = startBudget({ fiveHour: 30, week: 10 }, rd(10, 2), T0)
  expect(budgetLine(b, rd(22, 5), 4.1, 3_200_000, T0)).toBe('5h 12/30 pts, week 3/10 pts, $4.10, 3.2M tok')
  expect(budgetLine(startBudget({ week: 10 }, rd(0, 0), T0), rd(0, 1), undefined, 900, T0)).toBe('week 1/10 pts, 900 tok')
})

test('a budget set before any reading takes its baseline from the first reading', () => {
  const b0 = startBudget({ fiveHour: 15 }, undefined, 0)
  expect(spent(b0, [{ kind: 'five_hour', percentUsed: 67 }], 1).fiveHour).toBe(0)
  const b1 = observe(b0, [{ kind: 'five_hour', percentUsed: 67 }], 1)
  expect(spent(b1, [{ kind: 'five_hour', percentUsed: 70 }], 2).fiveHour).toBe(3)
})
