import { expect, test } from 'claude-code/testing'

import { formatSpike, runSpike, SPIKE_STEPS, type SpikeEngine } from './agentspike'

const good = (over: Partial<SpikeEngine> = {}): SpikeEngine => {
  let n = 0
  return {
    fork: async () => ({ isAnswered: true, text: 'a line' }),
    classify: async () => 'changes',
    spawn: async (a) => (a.name ? { agentId: 'm1', teammateId: 'mc-spike-mate@t' } : { agentId: 'f1' }),
    send: async () => ({}),
    messages: async () => [{ role: 'user' }],
    listAgents: async () => [{ id: 'f1' }, { id: 'm1' }],
    otherSessionId: async () => 's2',
    now: () => (n += 5),
    ...over,
  }
}

test('every step passes on a good engine, in order', async () => {
  const r = await runSpike(good())
  expect(r.map((x) => x.step)).toEqual([...SPIKE_STEPS])
  expect(r.every((x) => x.ok)).toBe(true)
  expect(r[0]?.ms).toBe(5)
  expect(formatSpike(r)).toContain('ok   model.fork')
})

test('failing paths are recorded, not thrown', async () => {
  const r = await runSpike(
    good({
      fork: async () => ({ isAnswered: false, reason: 'nothing-to-fork' }),
      classify: async () => 'bogus',
      spawn: async () => ({ deny: 'no' }),
      otherSessionId: async () => undefined,
      listAgents: async () => {
        throw new Error('boom')
      },
    }),
  )
  const at = (s: string) => r.find((x) => x.step === s)
  expect(at('model.fork')?.ok).toBe(false)
  expect(at('model.fork')?.detail).toContain('nothing-to-fork')
  expect(at('model.classify')?.ok).toBe(false)
  expect(at('spawn.fork')?.detail).toContain('denied')
  expect(at('spawn.teammate')?.ok).toBe(false)
  expect(at('send.agent')?.detail).toContain('skipped')
  expect(at('send.session')?.detail).toContain('skipped')
  expect(at('session.messages')?.ok).toBe(false)
  expect(at('agent.list')?.detail).toContain('boom')
  expect(r.length).toBe(SPIKE_STEPS.length)
})

test('deny results from send and messages, and a missing agentId, fail', async () => {
  const r = await runSpike(good({ spawn: async () => ({}) }))
  expect(r.find((x) => x.step === 'spawn.fork')?.detail).toBe('no agentId')
  const r2 = await runSpike(good({ send: async () => ({ deny: 'x' }), messages: async () => ({ deny: 'y' }) }))
  expect(r2.find((x) => x.step === 'send.agent')?.ok).toBe(false)
  expect(r2.find((x) => x.step === 'send.session')?.ok).toBe(false)
  expect(r2.find((x) => x.step === 'session.messages')?.ok).toBe(false)
})
