import { expect, test } from 'claude-code/testing'

import type { Item } from './board'
import { buildState } from './bridge'
import { autoApprove, dispatchDenied, estimateUsd, nextPhase, shipReport, shipSkillText, stopShip, typedShip, type ShipPhase } from './ship'

const at = (phase: ShipPhase) => ({ goal: 'g', phase })

test('bridge phase is pick once scout directions arrive', () => {
  const directions = [{ name: 'Chai', concept: '', palette: '', type: '', layout: '' }]
  const input = { at: 0, board: [], phase: 'scout' }
  expect(buildState(1, { ...input, directions: [] }).phase).toBe('scout')
  const waiting = buildState(1, { ...input, directions })
  expect(waiting.phase).toBe('pick')
  expect(buildState(1, { ...input, phase: 'plan', directions }).phase).toBe('plan')

})

test('every phase transition', () => {
  const events = ['scouted', 'picked', 'planned', 'approved', 'built', 'accepted', 'integrated', 'reported'] as const
  let phase: ShipPhase = 'scout'
  const phases = events.map(event => (phase = nextPhase(phase, event)))
  expect(phases).toEqual(['pick', 'plan', 'plan', 'build', 'review', 'integrate', 'report', 'done'])
  expect(nextPhase('review', 'rework')).toBe('build')
  expect(nextPhase('approve', 'approved')).toBe('build')
  expect(nextPhase('approve', 'rejected')).toBe('plan')
  expect(nextPhase(at('scout'), 'scouted')).toEqual(at('pick'))
})

test('stop works from every phase while unrelated events keep the current phase', () => {
  for (const p of ['scout', 'pick', 'plan', 'approve', 'build', 'review', 'integrate', 'integrate-failed', 'report', 'done', 'stopped'] as const)
    expect(nextPhase(p, 'stop')).toBe('stopped')
  expect(nextPhase('scout', 'built')).toBe('scout')
  expect(nextPhase('pick', 'approved')).toBe('pick')
  expect(nextPhase('done', 'approved')).toBe('done')
  expect(nextPhase('stopped', 'approved')).toBe('stopped')
})

test('a failed integration can retry and reach done only after passing and reporting', () => {
  const failed = nextPhase('integrate', 'integrate-failed')
  expect(failed).toBe('integrate-failed')
  expect(nextPhase(failed, 'reported')).toBe(failed)
  expect(nextPhase(failed, 'integrate-failed')).toBe(failed)
  expect(nextPhase(failed, 'accepted')).toBe('integrate')
  expect(nextPhase('integrate', 'reported')).toBe('integrate')
  expect(nextPhase('review', 'reported')).toBe('review')
  expect(nextPhase(nextPhase(failed, 'integrated'), 'reported')).toBe('done')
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
  expect(Math.round(estimateUsd([{ tier: 'haiku', size: 'S' }, { tier: 'sonnet', size: 'M' }, { tier: 'inline', size: 'L' }], { lead: false }) * 100)).toBe(170)
  // the habits run: codex M build + sonnet S polish cost $9.51 in all; the estimate lands within 30%
  const habits = estimateUsd([{ tier: 'codex', size: 'M' }, { tier: 'sonnet', size: 'S' }])
  expect(Math.abs(habits - 9.51) / 9.51 < 0.3).toBe(true)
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
