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
  MAX_WORKERS,
  PLACED,
  PLACED_BY_ID,
  ROOM_TOP,
  ROOMS,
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
  for (const m of ROOMS) expect(inside(roomRect(m), { x: 0, y: 0, w: FLOOR_W, h: FLOOR_H })).toBe(true)
  expect(CORRIDORS.length).toBe(3)
  for (const c of CORRIDORS) expect(c.w > 0).toBe(true)
})

test('nine desks plus every other station kind exist', () => {
  expect(MAX_WORKERS).toBe(9)
  for (let i = 0; i < 9; i++) expect(deskStation(i).kind).toBe('desk')
  expect(() => deskStation(9)).toThrow()
  const kinds = new Set(STATIONS.map(s => s.kind))
  for (const k of ['head', 'visitor', 'reviewer', 'inbox', 'break', 'whiteboard', 'terminal', 'door']) expect(kinds.has(k as never)).toBe(true)
  for (const id of ['work', 'head', 'reviewer', 'break']) expect(STATIONS.some(s => s.kind === 'door' && s.room === id)).toBe(true)
  expect(new Set(STATIONS.map(s => s.id)).size).toBe(STATIONS.length)
})

test('props are placed in their own room, by layer', () => {
  expect(new Set(PLACED.map(p => p.id)).size).toBe(PLACED.length)
  for (const p of PLACED) {
    const m = room(p.room)
    if (p.layer === 'wall') expect(inside(p, { x: m.x, y: ROOM_TOP - 4, w: m.w, h: FLOOR_TOP - ROOM_TOP + 4 })).toBe(true)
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
  expect(route('door.work', 'door.work')).toEqual([{ x: 276, y: 52 }])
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

test('lanes stay on one floor, except the hallway through the doorways', () => {
  for (const [a, b] of GRAPH.edges) {
    const p = GRAPH.nodes[a]!
    const q = GRAPH.nodes[b]!
    if (p.y === HALL_Y && q.y === HALL_Y) continue
    const m = ROOMS.find(r => inside({ x: Math.min(p.x, q.x), y: Math.min(p.y, q.y), w: Math.abs(p.x - q.x), h: Math.abs(p.y - q.y) }, floorRect(r)))
    expect(m !== undefined).toBe(true)
  }
})

test('routes are shortest-ish and cross rooms on the hallway', () => {
  const pts = route('desk.0', 'reviewer')!
  expect(pts.some(p => p.y === HALL_Y)).toBe(true)
  const near = routeLength(route('desk.0', 'desk.1')!)
  const far = routeLength(route('desk.0', 'break.1')!)
  expect(near < far).toBe(true)
  expect(routeLength(route('desk.0', 'whiteboard')!)).toBe(routeLength(route('whiteboard', 'desk.0')!))
})
