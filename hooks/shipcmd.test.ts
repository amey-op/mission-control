import { expect, test } from 'claude-code/testing'

import type { ShipRun } from '../types'
import { shipStartCommand } from './shipcmd'

test('a second ship_start for a live run says not to start another scout', async () => {
  let run: ShipRun | null = { goal: 'timer', phase: 'scout', scouts: {} }
  const h = { ship: { get: async () => run, set: async (f: (r: ShipRun | null) => ShipRun | null) => { run = f(run) } } } as unknown as Parameters<typeof shipStartCommand>[0]
  const first = await shipStartCommand(h, { args: 'timer' })
  expect(first.result).toContain('carry on with its first step')
  expect(run?.toolStarted).toBe(true)
  const second = await shipStartCommand(h, { args: 'timer' })
  expect(second.result).toContain('Do NOT start the scout again')
})
