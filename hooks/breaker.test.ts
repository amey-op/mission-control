import { expect, test } from 'claude-code/testing'

import { verdict, report, STEER_TEXT, type Call } from './breaker'

const M = 60_000
const c = (at: number, o: Partial<Call> = {}): Call => ({ agentId: 'a', tool: 'Read', inputKey: 'x', ok: true, tokens: 1, at, ...o })
const loop = (from: number, n = 4, o: Partial<Call> = {}) => Array.from({ length: n }, (_, i) => c(from + i * 1000, o))

test('quiet history gives none', () => {
  expect(verdict([c(0), c(1000, { inputKey: 'y' })])).toEqual({ a: 'none' })
})

test('loop: 4 identical calls in 10 minutes', () => {
  expect(verdict(loop(0, 3))).toEqual({ a: 'none' })
  expect(verdict(loop(0, 4))).toEqual({ a: 'steer' })
  expect(report(loop(0, 4)).a?.steer).toBe(STEER_TEXT)
  const spread = [0, 4, 8, 12].map(m => c(m * M))
  expect(verdict(spread)).toEqual({ a: 'none' })
})

test('error storm: 5 failures in a row', () => {
  const bad = Array.from({ length: 5 }, (_, i) => c(i * 1000, { inputKey: 'k' + i, ok: false }))
  expect(report(bad).a?.reason).toBe('errors')
  const broken = [...bad.slice(0, 2), c(3000, { inputKey: 'z' }), ...bad.slice(3)].map((x, i) => ({ ...x, at: i * 1000 }))
  expect(verdict(broken)).toEqual({ a: 'none' })
})

test('runaway spend: agent and run budgets', () => {
  const h = [c(0, { tokens: 600 }), c(1000, { inputKey: 'y', tokens: 600 })]
  expect(verdict(h, { agentTokens: 1000 })).toEqual({ a: 'steer' })
  expect(report(h, { agentTokens: 1000 }).a?.reason).toBe('spend')
  expect(verdict(h, { agentTokens: 5000 })).toEqual({ a: 'none' })
  const two = [c(0, { agentId: 'a', tokens: 300 }), c(1000, { agentId: 'b', tokens: 300 }), c(2000, { agentId: 'b', inputKey: 'q', tokens: 300 })]
  expect(verdict(two, { runTokens: 800 })).toEqual({ a: 'steer', b: 'steer' })
})

test('escalates steer then limit, stop only when allowed; mute holds for 10 minutes', () => {
  const first = loop(0)
  const inMute = [...first, ...loop(5 * M)]
  expect(verdict(inMute)).toEqual({ a: 'steer' })
  const second = [...first, ...loop(11 * M)]
  expect(verdict(second)).toEqual({ a: 'limit' })
  const third = [...second, ...loop(22 * M)]
  expect(verdict(third)).toEqual({ a: 'stop' })
  expect(verdict(third, { allowStop: false })).toEqual({ a: 'limit' })
  expect(verdict(second, { allowStop: true })).toEqual({ a: 'limit' })
})

test('different reasons escalate without muting each other; agents are independent', () => {
  const h = [...loop(0), ...Array.from({ length: 5 }, (_, i) => c(10_000 + i, { inputKey: 'e' + i, ok: false })), c(0, { agentId: 'b', inputKey: 'n' })]
  expect(verdict(h)).toEqual({ a: 'limit', b: 'none' })
})
