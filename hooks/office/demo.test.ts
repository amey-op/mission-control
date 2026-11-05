import { expect, test } from 'claude-code/testing'

import { DEMO_SECONDS, STAGE_STARTS, demoState } from './demo'
import { positionAt, stage, trackEnd, trackFor } from './anim'
import { idleErrands } from './idle'
import { MAX_WORKERS, STATION_BY_ID, roomAt } from './map'
import { SVG_BUDGET, layout, whiteboardSvg } from './whiteboard'
import { SVG_BUDGET as MDR_BUDGET, counts, mdrSvg, percent } from './mdr'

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
  const stamped = demoState(54.5)
  expect(stamped.items.find(i => i.id === 'B')?.status).toBe('done')
  expect(whiteboardSvg(stamped.items, stamped.whiteboard)).not.toBe(whiteboardSvg(stamped.items))
  expect(demoState(32).moves.tracks.some(t => t.id === 'worker:B')).toBe(true)
})

test('states are valid for anim.ts', () => {
  for (const s of all) {
    expect(s.people[0]?.id).toBe('head')
    expect(s.people.filter(p => !['head', 'manager', 'reviewer'].includes(p.role)).length).toBeLessThanOrEqual(MAX_WORKERS)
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

test('the demo walks a worker into the reviewer room and one to the break room, as the same person', () => {
  const rooms = new Map<string, Set<string>>()
  for (let i = 0; i <= DEMO_SECONDS * 4; i++) {
    const s = demoState(i / 4)
    const c = s.t
    for (const p of s.people) {
      if (!p.id.startsWith('worker:')) continue
      const tr = trackFor(p.id, s.moves.tracks, c)
      const seat = s.moves.seats.find(x => x.id === p.id)
      const at = tr ? positionAt(tr, c) : seat ? (STATION_BY_ID.get(seat.station) as { x: number; y: number }) : null
      const room = at ? roomAt(at) : null
      if (room) rooms.set(room, (rooms.get(room) ?? new Set()).add(p.id))
    }
  }
  expect(rooms.get('reviewer')?.size ?? 0).toBeGreaterThan(0)
  expect(rooms.get('break')?.has('worker:B')).toBe(true)
  // B is one person from first dispatch to acceptance, and Ms. Casey is only ever one, seated in her room
  expect([18, 26, 34, 42].every(t => demoState(t).people.filter(p => p.id === 'worker:B').length === 1)).toBe(true)
  for (const s of all) {
    const casey = s.people.filter(p => p.role === 'reviewer')
    expect(casey.length).toBeLessThanOrEqual(1)
    if (casey[0]) expect(s.moves.seats.find(x => x.id === casey[0]!.id)?.station).toBe('reviewer')
  }
  expect(demoState(26).moves.seats.find(x => x.id === 'worker:B')?.station).toBe('inbox')
})

test('same time, same state', () => {
  expect(demoState(37.5)).toEqual(demoState(37.5))
})

test('the head raises a hand while the plan awaits approval, and a worker shows the stamp when an item is accepted', () => {
  expect(demoState(2).people.find(p => p.role === 'head')?.signal).toBe('hand')
  expect(demoState(20).people.find(p => p.role === 'head')?.signal).toBe(undefined)
  expect(demoState(47).people.some(p => p.signal === 'stamp')).toBe(true)
  expect(demoState(20).people.some(p => p.signal === 'stamp')).toBe(false)
})

test('nobody is drawn twice at any moment of the demo, idle errands included', () => {
  for (let i = 0; i <= DEMO_SECONDS * 4; i++) {
    const s = demoState(i / 4)
    const c = s.t
    const tracks = [...s.moves.tracks, ...idleErrands(s.moves.seats, s.moves.tracks, c)]
    const drawn: string[] = []
    // a seat shows when its person has no walk under way; a walk shows from its start to its end
    for (const seat of s.moves.seats) {
      const tr = trackFor(seat.id, tracks, c)
      if (!tr || tr.start > c) drawn.push(seat.role)
    }
    for (const id of new Set(tracks.map(t => t.id))) {
      const tr = trackFor(id, tracks, c)
      if (tr && tr.start <= c) drawn.push(tr.role)
    }
    const twice = drawn.filter((r, k) => drawn.indexOf(r) !== k)
    expect([c, twice]).toEqual([c, []])
  }
})
