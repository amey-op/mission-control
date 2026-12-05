import { expect, test } from 'claude-code/testing'

import type { Item } from './board'
import { autoApprove, dispatchDenied, estimateUsd, integrateEvent, nextPhase, shipReport, shipSkillText, startShip, stopShip, typedShip, type ShipEvent, type ShipPhase } from './ship'

const at = (phase: ShipPhase) => ({ goal: 'g', phase })
const step = (phase: ShipPhase, e: ShipEvent) => nextPhase(at(phase), e).phase

test('every phase transition', () => {
  expect(startShip(' x ')).toEqual({ goal: 'x', phase: 'scout' })
  expect(step('scout', 'scouted')).toBe('plan')
  expect(step('plan', 'planned')).toBe('approve')
  expect(step('approve', 'approved')).toBe('build')
  expect(step('approve', 'rejected')).toBe('plan')
  expect(step('build', 'built')).toBe('review')
  expect(step('review', 'accepted')).toBe('integrate')
  expect(step('review', 'rework')).toBe('build')
  expect(step('integrate', 'integrated')).toBe('report')
  expect(step('report', 'reported')).toBe('done')
})

test('stop ends live phases; wrong events and finished runs do not move', () => {
  for (const p of ['scout', 'plan', 'approve', 'build', 'review', 'integrate', 'integrate-failed', 'report'] as const) expect(step(p, 'stop')).toBe('stopped')
  expect(step('scout', 'built')).toBe('scout')
  expect(step('done', 'stop')).toBe('done')
  expect(step('stopped', 'approved')).toBe('stopped')
})

test('done only after the integrate check passes; a failed check is integrate-failed', () => {
  expect(step('integrate', integrateEvent(true))).toBe('report')
  expect(step('integrate', integrateEvent(false))).toBe('integrate-failed')
  expect(step('integrate-failed', 'reported')).toBe('integrate-failed')
  expect(step('integrate-failed', 'integrated')).toBe('integrate-failed')
  expect(step('integrate', 'reported')).toBe('integrate')
  expect(step('review', 'reported')).toBe('review')
  expect(step('integrate-failed', 'accepted')).toBe('integrate')
  expect(step('integrate-failed', 'stop')).toBe('stopped')
  let s = at('review')
  for (const e of ['accepted', 'integrated', 'reported'] as const) s = nextPhase(s, e)
  expect(s.phase).toBe('done')
})

test('stop denies dispatch and messages every running worker', async () => {
  const sent: { to: { agentId: string }; text: string }[] = []
  const w = (status: Item['status'], owner?: string) => ({ status, owner, ownerKind: 'agent' as const })
  const r = await stopShip(at('build'), [w('doing', 'a1'), w('done', 'a2'), w('doing', 'a3'), w('doing', 'a1')], {
    send: async q => {
      if (q.to.agentId === 'a3') throw new Error('gone')
      sent.push(q)
    },
  })
  expect(r.state.phase).toBe('stopped')
  expect(r.notified).toEqual(['a1'])
  expect(sent.map(x => x.to.agentId)).toEqual(['a1'])
  expect(sent[0]?.text).toContain('stopped')
  expect(dispatchDenied(r.state)).toContain('stopped')
  expect(dispatchDenied(at('build'))).toBeUndefined()
  expect(dispatchDenied(null)).toBeUndefined()
})

test('estimate and auto-approve both ways and with no limit', () => {
  expect(estimateUsd([])).toBe(0)
  expect(Math.round(estimateUsd([{ tier: 'haiku', size: 'S' }, { tier: 'sonnet', size: 'M' }, { tier: 'inline', size: 'L' }]) * 100)).toBe(170)
  expect(autoApprove(1, 0.42)).toBe(true)
  expect(autoApprove(1, 1)).toBe(false)
  expect(autoApprove(0.1, 0.42)).toBe(false)
  expect(autoApprove(undefined, 0)).toBe(false)
  expect(autoApprove(0, 0)).toBe(false)
})

const item = (id: string, status: Item['status'], summary?: string): Item =>
  ({ id, title: `t${id}`, goal: '', files: [], deps: [], tier: 'sonnet', size: 'M', check: '', status, rework: 0, notes: '', handoff: summary ? { summary, files: '', checks: '', issues: '' } : undefined }) as Item

test('report text', () => {
  const r = shipReport('add X', [item('a', 'done', 'did a'), item('b', 'todo')], { estimate: 0.5, actualUsd: 0.3 })
  expect(r).toContain('Shipped: add X')
  expect(r).toContain('1 of 2 items done.')
  expect(r).toContain('- a (sonnet): did a')
  expect(r).toContain('Left open: b (todo)')
  expect(r).toContain('Cost: spent $0.30, estimated $0.50.')
  expect(shipReport('g', [item('a', 'done')])).not.toContain('Cost:')
})

test('typedShip catches a bare or full /ship that the engine left as text', () => {
  expect(typedShip('/ship $65 a small site')).toBe('$65 a small site')
  expect(typedShip('/mission-control:ship stop')).toBe('stop')
  expect(typedShip('/ship')).toBe('')
  expect(typedShip('/shipping now')).toBeUndefined()
  expect(typedShip('please /ship it')).toBeUndefined()
})

test('shipSkillText names the skill and quotes the arguments', () => {
  const t = shipSkillText('$65 a "fun" site')
  expect(t).toContain('mission-control:ship')
  expect(t).toContain('"$65 a \\"fun\\" site"')
})

test('report line shows estimate, actual and the top three agents by cost', () => {
  const e = (usd: number) => ({ turns: 1, tokens: 1, usd })
  const actual = { byAgent: { lead: e(1), 'role:scout': e(0.2), 'worker:a': e(2), 'reviewer:a': e(0.5) }, byPhase: {}, usd: 3.7, tokens: 4, turns: 4 }
  const r = shipReport('g', [item('a', 'done')], { estimate: 3, actual })
  expect(r).toContain('Cost: estimated $3.00, actual $3.70.')
  expect(r).toContain('Top agents by cost: worker:a $2.00, lead $1.00, reviewer:a $0.50.')
  expect(r).not.toContain('role:scout')
})
