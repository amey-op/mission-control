import { expect, test } from 'claude-code/testing'

import type { Item } from './board'
import { autoApprove, estimateUsd, nextPhase, parseShip, planPrompt, scoutBriefs, shipReport, shipSkillText, startShip, typedShip, type ShipEvent, type ShipPhase } from './ship'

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
  for (const p of ['scout', 'plan', 'approve', 'build', 'review', 'integrate', 'report'] as const) expect(step(p, 'stop')).toBe('stopped')
  expect(step('scout', 'built')).toBe('scout')
  expect(step('done', 'stop')).toBe('done')
  expect(step('stopped', 'approved')).toBe('stopped')
})

test('parseShip', () => {
  expect(parseShip('/ship add a dark mode')).toBe('add a dark mode')
  expect(parseShip('/ship')).toBeUndefined()
  expect(parseShip('hello')).toBeUndefined()
})

test('scout briefs and plan prompt', () => {
  const b = scoutBriefs('add X')
  expect(b.length).toBeGreaterThanOrEqual(2)
  expect(b.length).toBeLessThanOrEqual(3)
  for (const s of b) {
    expect(s.tier).toBe('haiku')
    expect(s.brief).toContain('add X')
    expect(s.brief).toContain('150 words')
  }
  const p = planPrompt('add X', ['use A', ' '])
  expect(p).toContain('propose_plan')
  expect(p).toContain('1. use A')
  expect(p).toContain('cheapest tier')
  expect(planPrompt('add X', [])).toContain('No scout notes')
})

test('estimate and auto-approve both ways and with no limit', () => {
  expect(estimateUsd([])).toBe(0)
  expect(Math.round(estimateUsd([{ tier: 'haiku', size: 'S' }, { tier: 'sonnet', size: 'M' }, { tier: 'inline', size: 'L' }]) * 100)).toBe(42)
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
