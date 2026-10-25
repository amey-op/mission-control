import { expect, test } from 'claude-code/testing'

import { DEMO_SECONDS, STAGE_STARTS, demoState } from './demo'
import { stage, trackEnd } from './anim'
import { SVG_BUDGET, layout, whiteboardSvg } from './whiteboard'
import { SVG_BUDGET as MDR_BUDGET, counts, mdrSvg, percent } from './mdr'
import { MAX_WORKERS } from './map'

const all = Array.from({ length: DEMO_SECONDS * 2 + 1 }, (_, i) => demoState(i / 2))

test('every stage occurs, in order', () => {
  const seen = all.map(s => s.stage).filter((s, i, a) => i === 0 || s !== a[i - 1])
  expect(seen).toEqual(STAGE_STARTS.map(s => s.stage))
})

test('the plan has four items and runs from proposed to complete', () => {
  expect(all.every(s => s.items.length === 4)).toBe(true)
  expect(demoState(0).planState).toBe('proposed')
  expect(demoState(8).planState).toBe('approved')
  expect(demoState(60).planState).toBe('done')
  expect(demoState(60).items.every(i => i.status === 'done')).toBe(true)
  expect(demoState(60).percent).toBe(100)
  expect(demoState(-5).t).toBe(0)
  expect(demoState(999).t).toBe(60)
})

test('workers hold items, type with tools, and hand off to a reviewer', () => {
  const workers = demoState(18).people.filter(p => p.itemId && p.role !== 'reviewer')
  expect(workers.length).toBe(2)
  expect(all.some(x => x.people.some(p => p.activity === 'edit'))).toBe(true)
  expect(all.some(x => x.people.some(p => p.activity === 'read' || p.activity === 'search'))).toBe(true)
  expect(demoState(26).people.some(p => p.role === 'reviewer' && p.itemId === 'B')).toBe(true)
  expect(demoState(26).items.find(i => i.id === 'B')?.status).toBe('review')
})

test('one rework goes back to doing, then is accepted with a stamp', () => {
  const back = demoState(34).items.find(i => i.id === 'B')
  expect(back?.status).toBe('doing')
  expect(back?.rework).toBe(1)
  expect(all.flatMap(s => s.items).filter(i => i.rework > 0).every(i => i.id === 'B')).toBe(true)
  const stamped = demoState(48.5)
  expect(stamped.items.find(i => i.id === 'B')?.status).toBe('done')
  expect(whiteboardSvg(stamped.items, stamped.whiteboard)).not.toBe(whiteboardSvg(stamped.items))
  expect(demoState(32).moves.tracks.some(t => t.id.startsWith('agent:'))).toBe(true)
})

test('states are valid for anim.ts', () => {
  for (const s of all) {
    expect(s.people[0]?.id).toBe('head')
    expect(s.people.length).toBeLessThanOrEqual(MAX_WORKERS)
    expect(new Set(s.people.map(p => p.id)).size).toBe(s.people.length)
    expect(stage(s.people).length).toBeGreaterThanOrEqual(s.people.length)
    for (const p of s.people) if (p.itemId) expect(s.items.some(i => i.id === p.itemId)).toBe(true)
    expect(s.moves.seats.length).toBeGreaterThan(0)
    for (const t of s.moves.tracks) expect(trackEnd(t)).toBeGreaterThan(s.at)
  }
  expect(all.some(s => s.moves.tracks.length > 0)).toBe(true)
})

test('states are valid for whiteboard.ts and mdr.ts', () => {
  for (const s of all) {
    expect(layout(s.items).notes.length).toBe(4)
    expect(whiteboardSvg(s.items, s.whiteboard).length).toBeLessThan(SVG_BUDGET)
    expect(mdrSvg(s.goal, s.items).length).toBeLessThan(MDR_BUDGET)
    expect(Object.values(counts(s.items)).reduce((a, b) => a + b, 0)).toBe(4)
    expect(percent(s.items)).toBe(s.percent)
  }
})

test('same time, same state', () => {
  expect(demoState(37.5)).toEqual(demoState(37.5))
})
