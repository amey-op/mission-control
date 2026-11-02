import { expect, test } from 'claude-code/testing'

import {
  BLOCKERS,
  CORRIDORS,
  FLOOR_H,
  FLOOR_TOP,
  FLOOR_W,
  GRAPH,
  HALL_Y,
  LANES,
  LOWER_HALL_Y,
  MAX_WORKERS,
  PASSAGES,
  PLACED,
  PLACED_BY_ID,
  ROOM_TOP,
  ROOMS,
  STATION_BY_ID,
  SPINE_X,
  STATIONS,
  deskStation,
  floorRect,
  roomAt,
  roomRect,
  route,
  routeLength,
} from './map'
import type { Point, Rect } from './map'

const inside = (a: Rect, b: Rect): boolean => a.x >= b.x && a.y >= b.y && a.x + a.w <= b.x + b.w && a.y + a.h <= b.y + b.h
const overlap = (a: Rect, b: Rect): boolean => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
/** an axis-aligned segment passes through the rect's interior */
function crosses(p: Point, q: Point, b: Rect): boolean {
  const x0 = Math.min(p.x, q.x)
  const x1 = Math.max(p.x, q.x)
  const y0 = Math.min(p.y, q.y)
  const y1 = Math.max(p.y, q.y)
  if (x0 === x1) return x0 > b.x && x0 < b.x + b.w && y0 < b.y + b.h && y1 > b.y
  return y0 > b.y && y0 < b.y + b.h && x0 < b.x + b.w && x1 > b.x
}
const room = (id: string) => ROOMS.find(m => m.id === id)!

test('map coordinates are integers and fit the floor', () => {
  const nums: number[] = [FLOOR_W, FLOOR_H, HALL_Y]
  for (const p of PLACED) nums.push(p.x, p.y, p.w, p.h)
  for (const s of STATIONS) nums.push(s.x, s.y)
  for (const l of LANES) nums.push(...l)
  for (const n of nums) expect(Number.isInteger(n)).toBe(true)
  const floor = { x: 0, y: 0, w: FLOOR_W, h: FLOOR_H }
  for (const m of ROOMS) expect(inside(roomRect(m), floor)).toBe(true)
  expect(CORRIDORS.length).toBe(3)
  for (const c of CORRIDORS) expect(c.w > 0 && c.h > 0 && inside(c, floor)).toBe(true)
  // rooms and corridors never overlap one another
  const areas: Rect[] = [...ROOMS.map(roomRect), ...CORRIDORS]
  for (let i = 0; i < areas.length; i++) for (let j = i + 1; j < areas.length; j++) expect(overlap(areas[i]!, areas[j]!)).toBe(false)
})

test('portrait: work floor on top, head and reviewer side by side, break room below', () => {
  expect(FLOOR_H > FLOOR_W).toBe(true)
  const [work, head, reviewer, brk] = ['work', 'head', 'reviewer', 'break'].map(room)
  expect(work!.y < head!.y && head!.y === reviewer!.y && head!.x + head!.w < reviewer!.x).toBe(true)
  expect(head!.y + head!.h < brk!.y && reviewer!.y + reviewer!.h < brk!.y).toBe(true)
  expect(work!.y).toBe(ROOM_TOP)
  expect(work!.y + work!.h <= HALL_Y && HALL_Y <= head!.y).toBe(true)
  expect(head!.y + head!.h <= LOWER_HALL_Y && LOWER_HALL_Y <= brk!.y).toBe(true)
  expect(head!.x + head!.w < SPINE_X && SPINE_X < reviewer!.x).toBe(true)
})

test('six desks plus every other station kind exist', () => {
  expect(MAX_WORKERS).toBe(6)
  for (let i = 0; i < 6; i++) expect(deskStation(i).kind).toBe('desk')
  expect(() => deskStation(6)).toThrow()
  const kinds = new Set(STATIONS.map(s => s.kind))
  for (const k of ['head', 'visitor', 'reviewer', 'inbox', 'break', 'coffee', 'whiteboard', 'terminal', 'door']) expect(kinds.has(k as never)).toBe(true)
  for (const id of ['work', 'head', 'reviewer', 'break']) expect(STATIONS.some(s => s.kind === 'door' && s.room === id)).toBe(true)
  expect(new Set(STATIONS.map(s => s.id)).size).toBe(STATIONS.length)
})

test('props are placed in their own room, by layer', () => {
  expect(new Set(PLACED.map(p => p.id)).size).toBe(PLACED.length)
  for (const p of PLACED) {
    const m = room(p.room)
    if (p.layer === 'wall') expect(inside(p, { x: m.x, y: m.y - 4, w: m.w, h: FLOOR_TOP - ROOM_TOP + 4 })).toBe(true)
    else expect(inside(p, floorRect(m))).toBe(true)
    if (p.layer === 'onTop') {
      const parent = PLACED_BY_ID.get(p.on ?? '')
      expect(parent?.layer).toBe('furniture')
      expect(inside(p, parent!)).toBe(true)
    }
  }
})

test('no overlapping props', () => {
  const groups: Rect[][] = [BLOCKERS, PLACED.filter(p => p.layer === 'wall')]
  for (const parent of BLOCKERS) groups.push(PLACED.filter(p => p.on === parent.id))
  for (const g of groups)
    for (let i = 0; i < g.length; i++) for (let j = i + 1; j < g.length; j++) expect(overlap(g[i]!, g[j]!)).toBe(false)
})

test('every station stands on the graph, in its room, clear of furniture other than its seat', () => {
  for (const s of STATIONS) {
    expect(GRAPH.nodes.some(n => n.x === s.x && n.y === s.y)).toBe(true)
    expect(roomAt(s)).toBe(s.room)
    for (const b of BLOCKERS) if (b.id !== s.seat) expect(s.x > b.x && s.x < b.x + b.w && s.y > b.y && s.y < b.y + b.h).toBe(false)
    if (s.seat) expect(PLACED_BY_ID.get(s.seat)?.layer).toBe('furniture')
  }
})

test('every station is reachable from every other, along lanes', () => {
  for (const a of STATIONS)
    for (const b of STATIONS) {
      const pts = route(a.id, b.id)
      expect(pts !== null).toBe(true)
      expect(pts![0]).toEqual({ x: a.x, y: a.y })
      expect(pts![pts!.length - 1]).toEqual({ x: b.x, y: b.y })
      for (let i = 1; i < pts!.length; i++) expect(pts![i - 1]!.x === pts![i]!.x || pts![i - 1]!.y === pts![i]!.y).toBe(true)
    }
  expect(route('desk.0', 'nowhere')).toBe(null)
  expect(route('door.work', 'door.work')).toEqual([{ x: 276, y: FLOOR_TOP + 4 }])
})

test('routes never cross furniture (the endpoints\' own chairs aside)', () => {
  for (const a of STATIONS)
    for (const b of STATIONS) {
      const pts = route(a.id, b.id)!
      const skip = new Set([a.seat, b.seat])
      for (let i = 1; i < pts.length; i++)
        for (const f of BLOCKERS) if (!skip.has(f.id)) expect(crosses(pts[i - 1]!, pts[i]!, f)).toBe(false)
    }
})

test('routes never walk through a seated person', () => {
  const seated = STATIONS.filter(s => s.seat)
  for (const a of STATIONS)
    for (const b of STATIONS) {
      const pts = route(a.id, b.id)!
      for (const s of seated) {
        if (s.id === a.id || s.id === b.id) continue
        for (let i = 1; i < pts.length; i++) {
          const p = pts[i - 1]!
          const q = pts[i]!
          const on = s.x >= Math.min(p.x, q.x) && s.x <= Math.max(p.x, q.x) && s.y >= Math.min(p.y, q.y) && s.y <= Math.max(p.y, q.y)
          expect(on).toBe(false)
        }
      }
    }
})

test('lanes stay on floors and corridors, crossing walls only at the passages', () => {
  const walk: Rect[] = [...ROOMS.map(floorRect), ...CORRIDORS, ...PASSAGES]
  const ok = (x: number, y: number) => walk.some(r => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h)
  for (const [a, b] of GRAPH.edges) {
    const p = GRAPH.nodes[a]!
    const q = GRAPH.nodes[b]!
    const n = Math.abs(p.x - q.x) + Math.abs(p.y - q.y)
    for (let i = 0; i <= n; i++) {
      const x = p.x + Math.sign(q.x - p.x) * i
      const y = p.y + Math.sign(q.y - p.y) * i
      expect(ok(x, y)).toBe(true)
    }
  }
  // every passage is actually walked through
  for (const g of PASSAGES)
    expect(LANES.some(([x1, y1, x2, y2]) => x1 === x2 && x1 > g.x && x1 < g.x + g.w && Math.min(y1, y2) <= g.y && Math.max(y1, y2) >= g.y + g.h)).toBe(true)
})

test('hand-offs and breaks walk the real corridors', () => {
  // a worker taking work to the reviewer leaves the work floor along the upper hallway
  const toReviewer = route('desk.0', 'reviewer')!
  const viaHall = (pts: Point[], y: number) => pts.some((p, i) => i > 0 && Math.min(p.y, pts[i - 1]!.y) <= y && Math.max(p.y, pts[i - 1]!.y) >= y)
  expect(viaHall(toReviewer, HALL_Y)).toBe(true)
  // the break room is reached down the spine between the head's office and the reviewer's room
  const toBreak = route('desk.4', 'break.0')!
  expect(toBreak.some(p => p.x === SPINE_X)).toBe(true)
  expect(viaHall(toBreak, LOWER_HALL_Y)).toBe(true)
  expect(route('reviewer', 'head')!.every(p => p.y >= HALL_Y)).toBe(true)
  const near = routeLength(route('desk.0', 'desk.1')!)
  const far = routeLength(route('desk.0', 'break.1')!)
  expect(near < far).toBe(true)
  expect(routeLength(route('desk.0', 'whiteboard')!)).toBe(routeLength(route('whiteboard', 'desk.0')!))
})

test('break room is plain: two chairs plus a standing spot by the table, reachable by the lanes', () => {
  expect(STATIONS.filter(s => s.kind === 'break').length).toBe(3)
  expect(STATION_BY_ID.has('break.2')).toBe(false)
  expect(PLACED_BY_ID.has('break.machine')).toBe(false)
  const r = route('desk.4', 'break.watch')
  expect(r).not.toBeNull()
})

test('the coffee corner is on the work floor, clear of desks, board, terminal and the lanes', () => {
  const room = ROOMS.find(m => m.id === 'work')!
  for (const id of ['coffee.counter', 'coffee.cooler']) {
    const a = PLACED_BY_ID.get(id)!
    expect(a.x >= room.x && a.x + a.w <= room.x + room.w && a.y + a.h <= room.y + room.h).toBe(true)
    for (const o of BLOCKERS) {
      if (o.id === a.id || o.id.startsWith('coffee.')) continue
      expect(a.x < o.x + o.w && o.x < a.x + a.w && a.y < o.y + o.h && o.y < a.y + a.h).toBe(false)
    }
    for (const [x1, y1, x2, y2] of LANES) {
      expect(Math.max(x1, x2) > a.x && Math.min(x1, x2) < a.x + a.w && Math.max(y1, y2) > a.y && Math.min(y1, y2) < a.y + a.h).toBe(false)
    }
  }
})

test('coffee stations stand in front of the coffee corner; the head has a presenting spot', () => {
  expect(STATIONS.filter(s => s.kind === 'coffee').map(s => s.id)).toEqual(['coffee.0', 'coffee.1'])
  expect(STATION_BY_ID.get('head.present')?.room).toBe('head')
  for (let i = 0; i < 6; i++) {
    expect(route(`desk.${i}`, 'coffee.0')).not.toBeNull()
    expect(route(`desk.${i}`, 'coffee.1')).not.toBeNull()
  }
  expect(route('door.work', 'head.present')).not.toBeNull()
})
