import { expect, test } from 'claude-code/testing'

import {
  COFFEE_SECONDS,
  IDLE_SEATS,
  NOTES_SECONDS,
  PAUSE_SECONDS,
  SPEED,
  STAND_SECONDS,
  buildTrack,
  cycleDef,
  cyclesOfTrack,
  facing,
  framesOfCycle,
  framesOfTrack,
  lookAt,
  planMoves,
  positionAt,
  seatSvg,
  stage,
  trackEnd,
  trackFor,
  trackSvg,
} from './anim'
import type { Board, Track } from './anim'
import { STATION_BY_ID, route, routeLength } from './map'
import type { Point } from './map'
import type { Person } from './people'
import type { Item } from '../../types'

const item = (id: string, extra: Partial<Item> = {}): Item => ({
  id,
  title: id,
  goal: 'g',
  files: [],
  deps: [],
  tier: 'sonnet',
  size: 'S',
  check: 'c',
  status: 'doing',
  rework: 0,
  notes: '',
  ...extra,
})
const head: Person = { id: 'head', name: 'Head', role: 'head', activity: 'idle' }
const worker = (agent: string, itemId: string, role: Person['role'] = 'builder'): Person => ({
  id: `agent:${agent}`,
  name: '',
  role,
  activity: 'edit',
  itemId,
  agentId: agent,
})
const st = (id: string): Point => {
  const s = STATION_BY_ID.get(id) as { x: number; y: number }
  return { x: s.x, y: s.y }
}

/** Where a person is drawn at clock c: on their walk if one is under way, else at their seat. */
function drawnAt(id: string, seats: Board['seats'], tracks: readonly Track[], c: number): Point | null {
  const t = trackFor(id, tracks, c)
  if (t) return positionAt(t, c)
  const s = seats?.find(x => x.id === id)
  return s ? st(s.station) : null
}

test('an empty board is the idle floor, and people take over their role or get a spare desk', () => {
  // nobody at work: everyone at their home station, nobody parked in the break room
  expect(stage([])).toEqual(IDLE_SEATS)
  const seats = stage([head, worker('a', 'A'), worker('b', 'B'), worker('c', 'C', 'reviewer')])
  const by = new Map(seats.map(s => [s.id, s]))
  expect(by.get('head')?.station).toBe('head')
  expect(by.get('agent:a')?.station).toBe('desk.0')
  expect(by.get('agent:b')?.station).toBe('visitor')
  expect(by.get('agent:c')?.station).toBe('reviewer')
  expect(by.has('idle:builder')).toBe(false)
  expect(by.has('idle:head')).toBe(false)
  expect(by.get('idle:writer')?.station).toBe('desk.4')
  expect(new Set(seats.map(s => s.station)).size).toBe(seats.length)
  // a desk already held is kept even when the role's lead would want it
  const again = stage([head, worker('b', 'B'), worker('a', 'A')], new Map([['agent:a', 'desk.0'], ['agent:b', 'visitor']]))
  expect(again.find(s => s.id === 'agent:b')?.station).toBe('visitor')
  expect(again.find(s => s.id === 'agent:a')?.station).toBe('desk.0')
})

test('walks follow the map route corner to corner, axis-aligned and unbroken', () => {
  const t = buildTrack('x', 'builder', 0, 'desk.5', [{ station: 'whiteboard' }, { station: 'break.1' }], 'front')
  const corners = [...(route('desk.5', 'whiteboard') as Point[]), ...(route('whiteboard', 'break.1') as Point[]).slice(1)]
  const walked = t.spans.filter(s => !s.look.startsWith('p:'))
  expect([walked[0]?.a, ...walked.map(s => s.b)]).toEqual(corners)
  let prev = st('desk.5')
  for (const s of t.spans) {
    expect(s.a).toEqual(prev)
    expect(s.a.x === s.b.x || s.a.y === s.b.y).toBe(true)
    prev = s.b
  }
  expect(prev).toEqual(st('break.1'))
  expect(t.to).toBe('break.1')
})

test('walkers face the way they go, with side frames mirrored for left', () => {
  expect(facing({ x: 0, y: 0 }, { x: 5, y: 0 })).toBe('R')
  expect(facing({ x: 5, y: 0 }, { x: 0, y: 0 })).toBe('L')
  expect(facing({ x: 0, y: 5 }, { x: 0, y: 0 })).toBe('U')
  expect(facing({ x: 0, y: 0 }, { x: 0, y: 5 })).toBe('D')
  const t = buildTrack('x', 'builder', 0, 'desk.0', [{ station: 'inbox', carry: true }, { station: 'desk.0' }], 'back')
  for (const s of t.spans) if (!s.look.startsWith('p:')) expect(s.look.replace('c', '')).toBe(facing(s.a, s.b))
  expect(t.spans.some(s => s.look === 'cR')).toBe(true)
  expect(t.spans.some(s => s.look === 'L')).toBe(true)
  const svg = trackSvg(t, 0)
  expect(svg.includes('#wc-builder-cS"')).toBe(true)
  expect(svg.includes('#wc-builder-S" transform="translate(24 0) scale(-1 1)"')).toBe(true)
  expect(cyclesOfTrack(t).sort()).toEqual(['B', 'F', 'S', 'cB', 'cF', 'cS'].filter(c => svg.includes(`#wc-builder-${c}"`)).sort())
  // the four walk frames of a cycle take turns by opacity; fewer when the scene is short of room
  const side = cycleDef('builder', 'S', 0)
  for (const f of ['walkS0', 'walkS1', 'walkS2', 'walkS3']) expect(side.includes(`#sp-builder-${f}"`)).toBe(true)
  expect((side.match(/attributeName="opacity"/g) ?? []).length).toBe(4)
  expect(cycleDef('builder', 'cB', 0).includes('#sp-builder-carryB2"')).toBe(true)
  expect((cycleDef('builder', 'S', 0, 2).match(/<use /g) ?? []).length).toBe(2)
  expect(cycleDef('builder', 'F', 0, 1).includes('opacity')).toBe(false)
  expect(framesOfTrack(t, 1).length < framesOfTrack(t).length).toBe(true)
})

test('timing: stand up, walk at SPEED, pause at stops, turn and sit', () => {
  const t = buildTrack('x', 'writer', 10, 'desk.4', [{ station: 'whiteboard' }, { station: 'desk.4' }], 'back')
  const len = routeLength(route('desk.4', 'whiteboard') as Point[]) * 2
  expect(Math.abs(t.dur - (len / SPEED + PAUSE_SECONDS + 2 * STAND_SECONDS)) < 1e-9).toBe(true)
  for (const s of t.spans) {
    const dist = Math.abs(s.b.x - s.a.x) + Math.abs(s.b.y - s.a.y)
    if (!s.look.startsWith('p:')) expect(Math.abs(dist / (s.t1 - s.t0) - SPEED) < 1e-9).toBe(true)
  }
  expect(trackEnd(t)).toBe(10 + t.dur)
  expect(lookAt(t, 10)).toBe('p:front')
  expect(lookAt(t, 10 + t.dur + 1)).toBe('p:back')
  expect(positionAt(t, 0)).toEqual(st('desk.4'))
  expect(positionAt(t, 1e6)).toEqual(st('desk.4'))
})

test('a redraw resumes a walk from the clock instead of restarting it', () => {
  const t = buildTrack('x', 'builder', 100, 'desk.0', [{ station: 'whiteboard' }], 'front')
  const a = trackSvg(t, 101)
  const b = trackSvg(t, 103.5)
  expect(a.includes('begin="-1s"')).toBe(true)
  expect(b.includes('begin="-3.5s"')).toBe(true)
  expect(a.includes('begin="0s"')).toBe(false)
  const noBegin = (svg: string): string => svg.replace(/ begin="[^"]*"/g, '')
  expect(noBegin(a)).toBe(noBegin(b))
  // frames switch by opacity only
  expect(/visibility|display/.test(a)).toBe(false)
  expect(a.includes('attributeName="opacity"')).toBe(true)
  expect(/NaN|undefined/.test(a)).toBe(false)
  const loop = seatSvg(IDLE_SEATS[0]!, 64, 136, 12)
  expect(loop.includes('repeatCount="indefinite"')).toBe(true)
  expect(seatSvg({ ...IDLE_SEATS[6]!, loop: 'type' }, 496, 96, 3).includes('#sp-head-type1')).toBe(true)
})

test('dispatch, hand-off and rework move people without teleporting, even when the board changes mid-walk', () => {
  const b0: Board = { items: [item('A', { status: 'todo' })], people: [head] }
  const b1: Board = { items: [item('A', { owner: 'a', ownerKind: 'agent' })], people: [head, worker('a', 'A')] }
  const p1 = planMoves(b0, b1, 0)
  const t1 = p1.tracks.find(t => t.id === 'agent:a') as Track
  // the builder gets up from their desk, takes the note beside the manager (never on him) and goes back to work
  expect(t1.from).toBe('desk.0')
  expect(t1.to).toBe('desk.0')
  expect(t1.spans.some(s => s.look === 'p:front' && s.a.x === st('board.take').x && s.a.y === st('board.take').y)).toBe(true)

  // hand-off while the first walk is still under way
  const b2: Board = { items: [item('A', { status: 'review', owner: 'a', reviewerAgent: 'r' })], people: [head, { ...worker('r', 'A', 'reviewer'), id: 'review:r' }], seats: p1.seats }
  const now = 2
  const p2 = planMoves({ ...b1, seats: p1.seats }, b2, now, p1.tracks)
  const hand = p2.tracks.filter(t => t.id === 'idle:builder')
  expect(hand.length).toBe(2)
  expect(hand[1]!.start).toBe(trackEnd(hand[0]!))
  expect(hand[1]!.spans.some(s => s.look.startsWith('c'))).toBe(true)
  expect(hand[1]!.spans.some(s => s.b.x === st('inbox').x && s.b.y === st('inbox').y)).toBe(true)

  // rework: a new worker on the item goes to the break room
  const b3: Board = { items: [item('A', { status: 'doing', rework: 1, owner: 'w' })], people: [head, { ...worker('w', 'A'), reworking: true }], seats: p2.seats }
  const p3 = planMoves({ ...b2, seats: p2.seats }, b3, 40, p2.tracks)
  const t3 = p3.tracks.find(t => t.id === 'agent:w' && t.start >= 40) as Track
  expect(t3.to).toBe('break.0')

  // sample everyone the whole way through: nobody moves faster than walking speed
  const phases: [number, Board['seats'], Track[]][] = [
    [0, p1.seats, p1.tracks],
    [now, p2.seats, p2.tracks],
    [40, p3.seats, p3.tracks],
  ]
  const ids = ['agent:a', 'idle:builder', 'agent:w']
  const end = Math.max(...p3.tracks.map(trackEnd)) + 1
  const dt = 0.05
  const last = new Map<string, Point>()
  for (let c = 0; c < end; c += dt) {
    const [, seats, tracks] = [...phases].reverse().find(p => p[0] <= c) as (typeof phases)[number]
    // a person handed from one id to the next is the same body: track the builder as whichever id is drawn
    const where = ids.map(id => drawnAt(id, seats, tracks, c)).find(p => p !== null)
    if (!where) continue
    const prev = last.get('builder')
    if (prev) expect(Math.abs(where.x - prev.x) + Math.abs(where.y - prev.y) <= SPEED * dt + 1e-6).toBe(true)
    last.set('builder', where)
  }
})

test('a worker stays seated and works in the break room until handing off again', () => {
  const reviewer: Person = { id: 'reviewer', name: '', role: 'reviewer', activity: 'read', itemId: 'A', agentId: 'r' }
  const me = (waiting: boolean): Person => ({ ...worker('a', 'A', 'writer'), id: 'worker:A', ...(waiting ? { waiting: true, activity: 'idle' as const } : {}) })
  const doing = item('A', { role: 'writer', owner: 'a', ownerKind: 'agent' })
  const b1: Board = { items: [doing], people: [head, me(false)] }
  const s1 = stage(b1.people)
  expect(s1.find(s => s.id === 'worker:A')?.station).toBe('desk.4')
  // hand-off: carry the folder to the inbox and wait there, keeping the desk
  const b2: Board = { items: [{ ...doing, status: 'review', reviewerAgent: 'r' }], people: [head, me(true), reviewer] }
  const p2 = planMoves({ ...b1, seats: s1 }, b2, 0)
  const seat2 = p2.seats.find(s => s.id === 'worker:A')
  expect(seat2?.station).toBe('inbox')
  expect(seat2?.desk).toBe('desk.4')
  expect(p2.seats.find(s => s.id === 'reviewer')?.station).toBe('reviewer')
  expect(p2.seats.filter(s => s.role === 'reviewer').length).toBe(1)
  expect(p2.seats.some(s => s.station === 'desk.4')).toBe(false)
  const hand = p2.tracks.find(t => t.id === 'worker:A') as Track
  expect([hand.from, hand.to]).toEqual(['desk.4', 'inbox'])
  expect(hand.spans.some(s => s.look.startsWith('c'))).toBe(true)
  expect(p2.tracks.some(t => t.id === 'reviewer')).toBe(false)
  // a second worker in review waits in the reviewer's room too
  const two = stage([head, me(true), { ...worker('b', 'B'), id: 'worker:B', waiting: true }])
  expect(two.find(s => s.id === 'worker:B')?.station).toBe('door.reviewer')
  const b3: Board = { items: [{ ...doing, rework: 1 }], people: [head, { ...me(false), reworking: true }] }
  const p3 = planMoves({ ...b2, seats: p2.seats }, b3, 3, p2.tracks)
  const back = p3.tracks.filter(t => t.id === 'worker:A')
  const rework = back[back.length - 1] as Track
  expect(rework.start).toBe(trackEnd(hand))
  expect([rework.from, rework.to, rework.end]).toEqual(['inbox', 'break.0', 'type0'])
  const chair = p3.seats.find(s => s.id === 'worker:A')
  expect([chair?.station, chair?.desk, chair?.frame, chair?.loop]).toEqual(['break.0', 'desk.4', 'type0', 'type'])
  const stillWorking: Board = { ...b3, people: [head, { ...me(false), reworking: true, activity: 'edit' }] }
  const later = planMoves({ ...b3, seats: p3.seats }, stillWorking, 100, p3.tracks)
  expect(later.tracks).toEqual([])
  expect(later.seats.find(s => s.id === 'worker:A')?.loop).toBe('type')
  expect(drawnAt('worker:A', later.seats, later.tracks, 100)).toEqual(st('break.0'))

  const reviewAgain: Board = { ...b2, items: [{ ...b2.items[0]!, rework: 1 }] }
  const handed = planMoves({ ...stillWorking, seats: later.seats }, reviewAgain, 101)
  const nextHand = handed.tracks.find(t => t.id === 'worker:A') as Track
  expect([nextHand.from, nextHand.to]).toEqual(['break.0', 'inbox'])
  expect(nextHand.spans.some(s => s.look.startsWith('c'))).toBe(true)
  // accepted: the worker walks from the inbox back to the desk and sits down as the idle writer
  const b4: Board = { items: [{ ...doing, status: 'done', rework: 1 }], people: [head] }
  const p4 = planMoves({ ...reviewAgain, seats: handed.seats }, b4, 200)
  const home = p4.tracks.find(t => t.id === 'idle:writer') as Track
  expect([home.from, home.to]).toEqual(['inbox', 'desk.4'])
  expect(home.spans.some(s => s.look.startsWith('c'))).toBe(false)
})

test('parallel reworkers keep distinct chairs when the board order changes and a newcomer takes a free chair', () => {
  const people = [worker('a', 'A'), worker('b', 'B', 'writer'), worker('c', 'C', 'designer'), worker('d', 'D', 'analyst')]
    .map(p => ({ ...p, reworking: true }))
  const items = people.map(p => item(p.itemId!, { rework: 1 }))
  const first = { people, items, seats: stage(people) }
  expect(first.seats.slice(0, 4).map(s => s.station)).toEqual(['break.0', 'break.1', 'break.rework.0', 'break.rework.1'])
  expect(STATION_BY_ID.has('break.2')).toBe(false)

  const newcomer = { ...worker('e', 'E', 'researcher'), reworking: true }
  const continuing = people.slice(1).reverse()
  const next = {
    people: [newcomer, ...continuing],
    items: [{ ...items[0]!, status: 'done' as const }, ...items.slice(1), item('E', { rework: 1 })],
  }
  const moved = planMoves(first, next, 100)
  expect(moved.seats.slice(0, 4).map(s => s.station)).toEqual(['break.0', 'break.rework.1', 'break.rework.0', 'break.1'])
  expect(moved.tracks.find(t => t.id === newcomer.id)?.to).toBe('break.0')
  expect(moved.tracks.some(t => continuing.some(p => p.id === t.id))).toBe(false)
  const done = moved.tracks.find(t => t.id === 'idle:builder') as Track
  expect(done.from).toBe('break.0')
  expect(done.spans.some(s => s.look.startsWith('c') && s.b.x === st('inbox').x && s.b.y === st('inbox').y)).toBe(true)

  const review = { people: [{ ...people[3]!, reworking: false, waiting: true }], items: [{ ...items[3]!, status: 'review' as const }] }
  const hand = planMoves(first, review, 100).tracks.find(t => t.id === 'agent:d') as Track
  expect([hand.from, hand.to, hand.spans[0]?.a]).toEqual(['break.rework.1', 'inbox', st('break.rework.1')])
})

test('a new extra worker comes in by the door and a leaving one walks out of it', () => {
  const b0: Board = { items: [], people: [head, worker('a', 'A')] }
  const b1: Board = { items: [item('A', { owner: 'a' }), item('B', { owner: 'b' })], people: [head, worker('a', 'A'), worker('b', 'B')] }
  const p1 = planMoves(b0, b1, 5)
  const enter = p1.tracks.find(t => t.id === 'agent:b') as Track
  expect(enter.from).toBe('door.work')
  expect(enter.to).toBe('visitor')
  const p2 = planMoves({ ...b1, seats: p1.seats }, { items: b1.items, people: [head, worker('a', 'A')] }, 100, p1.tracks)
  const out = p2.tracks.find(t => t.id === 'agent:b' && t.start >= 100) as Track
  expect(out.end).toBe(null)
  expect(out.to).toBe('door.work')
  expect(lookAt(out, trackEnd(out) + 1)).toBe('')
  expect(trackSvg(out, 100).endsWith('</g></g>')).toBe(true)
})

test('a signal on a person becomes the seat bubble, ahead of the tool bubble', () => {
  const seats = stage([{ ...head, signal: 'hand' }, { ...worker('a', 'A'), signal: 'stamp', activity: 'bash' }])
  expect(seats.find(s => s.id === 'head')?.bubble).toBe('hand')
  expect(seats.find(s => s.id === 'agent:a')?.bubble).toBe('stamp')
})

test('one agent under a new person id walks on, never out of the work-room door and back in (real-run regression)', () => {
  // the real run: 'agent:ag7' (a builder at a desk) became 'worker:U7' (role reviewer); paired only by role,
  // one walked up to door.work and another came in from it, down into the reviewer room
  const visitor: Person = { id: 'agent:ag7', name: '', role: 'builder', activity: 'idle', agentId: 'ag7' }
  const u7: Person = { id: 'worker:U7', name: '', role: 'reviewer', activity: 'edit', itemId: 'U7', agentId: 'ag7' }
  const b0: Board = { items: [item('U7', { status: 'todo', role: 'reviewer' })], people: [head, visitor] }
  const s0 = stage(b0.people)
  const b1: Board = { items: [item('U7', { role: 'reviewer', owner: 'ag7', ownerKind: 'agent' })], people: [head, u7] }
  const p = planMoves({ ...b0, seats: s0 }, b1, 0)
  const mine = p.tracks.filter(t => t.id === 'worker:U7' || t.id === 'agent:ag7')
  expect(mine.some(t => t.from === 'door.work' || t.to === 'door.work')).toBe(false)
  const walk = p.tracks.filter(t => t.id === 'worker:U7')
  expect(walk.length).toBe(1)
  expect(walk[0]!.from).toBe(s0.find(s => s.id === 'agent:ag7')!.station)
  expect(p.tracks.some(t => t.id === 'agent:ag7')).toBe(false)
})

test("rooms have jobs: the Manager presents a waiting plan in the head's office, and an escalated worker is called in there", () => {
  const presenting = stage([{ ...head, signal: 'hand', presenting: true }])
  expect(presenting.find(s => s.role === 'manager')?.station).toBe('head.present')
  expect(stage([head]).find(s => s.role === 'manager')?.station).toBe('whiteboard')
  const me: Person = { ...worker('a', 'A'), id: 'worker:A', waiting: true, activity: 'idle' }
  const inReview: Board = { items: [item('A', { status: 'review', owner: 'a', ownerKind: 'agent' })], people: [head, me] }
  const seats = stage(inReview.people)
  const up = planMoves({ ...inReview, seats }, { items: [item('A', { status: 'todo', tier: 'opus', rework: 1 })], people: [head] }, 10)
  // the worker leaves the item (it waits for a stronger worker) as the builder stand-in, by way of the head's office
  const t = up.tracks.find(x => x.from === 'inbox') as Track
  expect(t.id).toBe('idle:builder')
  expect(t.spans.some(sp => sp.a.x === st('head.present').x && sp.a.y === st('head.present').y && sp.a.x === sp.b.x && sp.a.y === sp.b.y)).toBe(true)
})

test('an accepted worker has a coffee on the work floor; a sent-back one reads the notes with the Manager standing by', () => {
  const me = (waiting: boolean): Person => ({ ...worker('a', 'A'), id: 'worker:A', ...(waiting ? { waiting: true, activity: 'idle' as const } : {}) })
  const review: Board = { items: [item('A', { status: 'review', owner: 'a', ownerKind: 'agent' })], people: [head, me(true)] }
  const seats = stage(review.people)
  // accepted: a pause at a coffee spot, then home
  const done = planMoves({ ...review, seats }, { items: [item('A', { status: 'done', owner: 'a', ownerKind: 'agent' })], people: [head] }, 0)
  const home = done.tracks.find(t => t.spans.some(sp => Math.abs(sp.t1 - sp.t0 - COFFEE_SECONDS) < 1e-9)) as Track
  const cup = home.spans.find(sp => Math.abs(sp.t1 - sp.t0 - COFFEE_SECONDS) < 1e-9)
  expect(STATION_BY_ID.get(['coffee.0', 'coffee.1'].find(c => st(c).x === cup?.a.x && st(c).y === cup?.a.y) ?? '')?.room).toBe('work')
  // sent back: the worker reads the notes in the break room, and the Manager walks to break.watch and stays until they are done
  const back = planMoves({ ...review, seats }, { items: [item('A', { status: 'doing', owner: 'a', ownerKind: 'agent', rework: 1 })], people: [head, { ...me(false), reworking: true }] }, 0)
  const reader = back.tracks.find(t => t.id === 'worker:A') as Track
  const boss = back.tracks.find(t => t.role === 'manager') as Track
  const watch = boss.spans.find(sp => sp.a.x === st('break.watch').x && sp.a.y === st('break.watch').y && sp.a.x === sp.b.x && sp.a.y === sp.b.y && sp.t1 - sp.t0 >= PAUSE_SECONDS - 1e-9)
  expect(watch).toBeDefined()
  expect(boss.start + (watch?.t1 ?? 0) >= trackEnd(reader) + NOTES_SECONDS - 1e-9).toBe(true)
  expect(boss.to).toBe('whiteboard')
})

test('Reviewer never reads notes in the break room or takes a coffee', () => {
  const reviewer: Person = { id: 'reviewer', name: '', role: 'reviewer', activity: 'read', itemId: 'A', agentId: 'r' }
  const b1: Board = { items: [item('A', { status: 'review', reviewerAgent: 'r' })], people: [head, reviewer] }
  const seats = stage(b1.people)
  for (const next of [item('A', { status: 'doing', rework: 1 }), item('A', { status: 'done' })]) {
    const p = planMoves({ ...b1, seats }, { items: [next], people: [head] }, 0)
    for (const t of p.tracks.filter(x => x.role === 'reviewer'))
      for (const c of ['break.0', 'break.1', 'coffee.0', 'coffee.1']) expect(t.spans.some(sp => sp.a.x === st(c).x && sp.a.y === st(c).y)).toBe(false)
  }
})

test('a worker whose stamp runs out mid-coffee stays one person: the walk carries on as the stand-in at that desk', () => {
  const me = (extra: Partial<Person>): Person => ({ ...worker('a', 'A'), id: 'worker:A', activity: 'idle', ...extra })
  const done = [item('A', { status: 'done', owner: 'a', ownerKind: 'agent' })]
  const review: Board = { items: [item('A', { status: 'review', owner: 'a', ownerKind: 'agent' })], people: [head, me({ waiting: true })] }
  const accepted = planMoves({ ...review, seats: stage(review.people) }, { items: done, people: [head, me({ signal: 'stamp' })] }, 0)
  const coffee = accepted.tracks.find(t => t.id === 'worker:A') as Track
  expect(trackEnd(coffee)).toBeGreaterThan(6)
  // six seconds later the stamp is gone, so worker:A is gone and the builder stand-in sits at that desk again
  const later = planMoves({ items: done, people: [head, me({ signal: 'stamp' })], seats: accepted.seats }, { items: done, people: [head] }, 6, accepted.tracks)
  const desk = accepted.seats.find(s => s.id === 'worker:A')?.station
  const standIn = later.seats.find(s => s.id === 'idle:builder')
  expect(standIn?.station).toBe(desk)
  // the coffee walk is now the stand-in's, so the scene hides the seat until it ends instead of drawing two
  expect(later.tracks.some(t => t.id === 'worker:A')).toBe(false)
  expect(trackFor('idle:builder', later.tracks, 7)?.spans).toEqual(coffee.spans)
})

test('walk cycles alternate opposite strides at both 4-frame and 2-frame detail', () => {
  for (const c of ['S', 'B', 'F', 'cS', 'cB', 'cF']) {
    const f4 = framesOfCycle(c, 4)
    const f2 = framesOfCycle(c, 2)
    expect(f4.length).toBe(4)
    expect(f2).toEqual([f4[0]!, f4[2]!])
    const def2 = cycleDef('builder', c, 0, 2)
    expect(def2.includes(`#sp-builder-${f4[0]}"`)).toBe(true)
    expect(def2.includes(`#sp-builder-${f4[2]}"`)).toBe(true)
    expect(def2.includes('values="1;0"')).toBe(true)
    expect(def2.includes('values="0;1"')).toBe(true)
    expect(def2.includes('keyTimes="0;0.5"')).toBe(true)
  }
})
