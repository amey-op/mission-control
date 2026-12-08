// Floor map (L1), portrait: the work floor across the top, the head's office and the reviewer's room side
// by side below it, the break room across the bottom, with corridors between them. Every station a person
// can stand or sit at, the props placed on the floor, and a walking graph of axis-aligned lanes with a
// shortest-route finder. Pure: no state, no `$`, integer coordinates.
import { ALL_PROPS, WALL_H } from './props/index'
import type { RoomId } from './props/index'

export type Point = { x: number; y: number }
export type Rect = { x: number; y: number; w: number; h: number }

export const FLOOR_W = 480
export const FLOOR_H = 608
/** top of the work floor, the topmost room (its back wall strip starts here) */
export const ROOM_TOP = 16
/** first walkable row of the work floor, just under its back wall */
export const FLOOR_TOP = ROOM_TOP + WALL_H
/** bottom of the lowest room (the break room) */
export const ROOM_BOTTOM = 592
/** the upper hallway lane, in the corridor under the work floor */
export const HALL_Y = 260
/** the lower corridor's centre line, above the break room (the spine crosses it) */
export const LOWER_HALL_Y = 460
/** the spine lane down the middle corridor, from the upper hallway to the break room door */
export const SPINE_X = 240

/** A room: (x, y) is its top-left corner, back wall included. */
export type Room = { id: RoomId; x: number; y: number; w: number; h: number }
export const ROOMS: Room[] = [
  { id: 'work', x: 16, y: ROOM_TOP, w: 448, h: 232 },
  { id: 'head', x: 16, y: 272, w: 216, h: 176 },
  { id: 'reviewer', x: 248, y: 272, w: 216, h: 176 },
  { id: 'break', x: 16, y: 472, w: 448, h: ROOM_BOTTOM - 472 },
]
const ROOM_BY_ID = new Map(ROOMS.map(m => [m.id, m]))
const roomOf = (id: RoomId): Room => ROOM_BY_ID.get(id) as Room

/** Whole room, back wall included. */
export const roomRect = (m: Room): Rect => ({ x: m.x, y: m.y, w: m.w, h: m.h })
/** Walkable floor of a room, under the back wall. */
export const floorRect = (m: Room): Rect => ({ x: m.x, y: m.y + WALL_H, w: m.w, h: m.h - WALL_H })
/** Corridors: under the work floor, between the head's office and the reviewer's room, above the break room. */
export const CORRIDORS: Rect[] = [
  { x: 16, y: 248, w: 448, h: 24 },
  { x: 232, y: 272, w: 16, h: 176 },
  { x: 16, y: 448, w: 448, h: 24 },
]
/** Gaps in the walls that a lane walks through: the work floor's front wall, then the back-wall doors of
 *  the head's office, the reviewer's room and the break room. */
export const PASSAGES: Rect[] = [
  { x: 264, y: 244, w: 24, h: 8 },
  { x: 192, y: 272, w: 24, h: WALL_H },
  { x: 264, y: 272, w: 24, h: WALL_H },
  { x: 228, y: 472, w: 24, h: WALL_H },
]
/** Centre of each passage, where a lane crosses the wall. */
export const DOORWAYS: Point[] = PASSAGES.map(p => ({ x: p.x + p.w / 2, y: p.y + p.h / 2 }))

export function roomAt(p: Point): RoomId | null {
  for (const m of ROOMS) if (p.x >= m.x && p.x <= m.x + m.w && p.y >= m.y && p.y <= m.y + m.h) return m.id
  return null
}

// ---------------------------------------------------------------- props

/** floor: drawn on the floor, walked over (rugs). furniture: blocks walking. onTop: sits on another
 *  placed prop (`on`). wall: hangs on the back wall strip. */
export type Layer = 'floor' | 'furniture' | 'onTop' | 'wall'
export type Placed = { id: string; prop: string; room: RoomId; layer: Layer; on?: string } & Rect

const SIZE = new Map(ALL_PROPS.map(p => [p.id, p]))

function place(id: string, prop: string, x: number, y: number, layer: Layer, on?: string): Placed {
  const p = SIZE.get(prop)
  if (!p) throw new Error(`unknown prop ${prop}`)
  const out: Placed = { id, prop, room: p.room, layer, x, y, w: p.w, h: p.h }
  if (on !== undefined) out.on = on
  return out
}

/** Cubicle grid on the work floor: 3 columns by 2 rows, one cell per worker. */
export const CUBE_COLS = [24, 104, 184]
export const CUBE_ROWS = [56, 152]
/** aisle under each cubicle row */
export const CUBE_AISLES = [143, 239]
/** a seated worker's feet, below the cubicle origin: on the front edge of the chair */
const SEAT_DY = 80
export const MAX_WORKERS = CUBE_COLS.length * CUBE_ROWS.length
/** the work floor's east lane, from its back door down through the front wall to the upper hallway */
const WORK_LANE_X = 276

/** a cubicle cell at (cx, cy): back partition, side dividers, desk against the partition with CRT and keyboard, chair in front so the worker faces the screen */
function cubicle(i: number, cx: number, cy: number): Placed[] {
  const d = `desk.${i}`
  const out = [
    place(`partition.${i}`, 'work.wall', cx + 8, cy, 'furniture'),
    place(`divider.${i}.l`, 'work.divider', cx + 2, cy, 'furniture'),
    place(`divider.${i}.r`, 'work.divider', cx + 72, cy, 'furniture'),
    place(d, 'work.desk', cx + 16, cy + 28, 'furniture'),
    place(`crt.${i}`, 'work.crt', cx + 31, cy + 29, 'onTop', d),
    place(`keyboard.${i}`, 'work.keyboard', cx + 33, cy + 48, 'onTop', d),
    place(`chair.${i}`, 'work.chair', cx + 32, cy + 58, 'furniture'),
  ]
  if (i % 4 === 0) out.push(place(`papers.${i}`, 'work.papers', cx + 18, cy + 32, 'onTop', d))
  return out
}

function cubicles(): Placed[] {
  const out: Placed[] = []
  CUBE_ROWS.forEach((cy, r) => CUBE_COLS.forEach((cx, c) => out.push(...cubicle(r * CUBE_COLS.length + c, cx, cy))))
  return out
}

/** y of a prop hung on a room's back wall */
const wallY = (id: RoomId): number => roomOf(id).y - 2

export const PLACED: Placed[] = [
  // work floor
  ...cubicles(),
  place('whiteboard', 'work.whiteboard', 300, 60, 'furniture'),
  place('terminal', 'work.terminal', 312, 180, 'furniture'),
  place('cabinet', 'work.cabinet', 436, 204, 'furniture'),
  place('bin', 'work.bin', 420, 220, 'furniture'),
  // coffee corner, right side clear of desks, board, terminal, cabinet and lanes
  place('coffee.counter', 'work.coffeeCounter', 404, 152, 'furniture'),
  place('coffee.maker', 'work.coffeeMaker', 408, 152, 'onTop', 'coffee.counter'),
  place('coffee.plant', 'work.plant', 428, 152, 'onTop', 'coffee.counter'),
  place('coffee.cooler', 'work.waterCooler', 446, 152, 'furniture'),
  place('clock', 'work.clock', 136, 24, 'wall'),
  place('door.work', 'work.door', 264, wallY('work'), 'wall'),
  // head's office
  place('head.shelf', 'head.shelf', 24, 308, 'furniture'),
  place('head.chair', 'head.chair', 99, 324, 'furniture'),
  place('head.desk', 'head.desk', 76, 356, 'furniture'),
  place('head.lamp', 'head.lamp', 82, 358, 'onTop', 'head.desk'),
  place('head.nameplate', 'head.nameplate', 116, 388, 'onTop', 'head.desk'),
  place('head.rug', 'head.rug', 72, 400, 'floor'),
  place('head.guest', 'head.guest', 104, 408, 'furniture'),
  place('head.picture', 'head.picture', 100, wallY('head') + 6, 'wall'),
  place('door.head', 'head.door', 192, wallY('head'), 'wall'),
  // reviewer's room
  place('reviewer.plantTall', 'reviewer.plantTall', 432, 308, 'furniture'),
  place('reviewer.chair', 'reviewer.chair', 344, 324, 'furniture'),
  place('reviewer.desk', 'reviewer.desk', 334, 352, 'furniture'),
  place('reviewer.tray', 'reviewer.tray', 338, 356, 'onTop', 'reviewer.desk'),
  place('reviewer.stamp', 'reviewer.stamp', 360, 362, 'onTop', 'reviewer.desk'),
  place('reviewer.table', 'reviewer.table', 256, 404, 'furniture'),
  place('reviewer.plantSmall', 'reviewer.plantSmall', 440, 424, 'furniture'),
  place('door.reviewer', 'reviewer.door', 264, wallY('reviewer'), 'wall'),
  // break room
  place('break.table', 'break.table', 220, 540, 'furniture'),
  place('break.chair.0', 'break.chair', 200, 542, 'furniture'),
  place('break.chair.1', 'break.chair', 264, 542, 'furniture'),
  place('break.lamp', 'break.lamp', 440, 544, 'furniture'),
  place('door.break', 'break.door', 228, wallY('break'), 'wall'),
]

export const PLACED_BY_ID: Map<string, Placed> = new Map(PLACED.map(p => [p.id, p]))
/** Everything a walker must go around. */
export const BLOCKERS: Placed[] = PLACED.filter(p => p.layer === 'furniture')

// ---------------------------------------------------------------- stations

export type StationKind = 'desk' | 'head' | 'visitor' | 'reviewer' | 'inbox' | 'break' | 'coffee' | 'whiteboard' | 'terminal' | 'door'
/** (x, y) is where the person's feet go. `seat` names the placed chair they sit on, if any. */
export type Station = { id: string; kind: StationKind; room: RoomId; x: number; y: number; seat?: string }

function station(id: string, kind: StationKind, room: RoomId, x: number, y: number, seat?: string): Station {
  const s: Station = { id, kind, room, x, y }
  if (seat !== undefined) s.seat = seat
  return s
}

const deskStations: Station[] = []
CUBE_ROWS.forEach((cy, r) =>
  CUBE_COLS.forEach((cx, c) => {
    const i = r * CUBE_COLS.length + c
    deskStations.push(station(`desk.${i}`, 'desk', 'work', cx + 40, cy + SEAT_DY, `chair.${i}`))
  }),
)

/** first walkable row inside a room, just under its back-wall door */
const doorY = (id: RoomId): number => roomOf(id).y + WALL_H + 4

export const STATIONS: Station[] = [
  ...deskStations,
  station('whiteboard', 'whiteboard', 'work', 348, 120),
  // where a worker stands to take their note: beside the manager, never on him
  station('board.take', 'whiteboard', 'work', 316, 120),
  station('terminal', 'terminal', 'work', 340, CUBE_AISLES[1] as number),
  station('head', 'head', 'head', 112, 340, 'head.chair'),
  station('visitor', 'visitor', 'head', 112, 422, 'head.guest'),
  // where a worker stands to present a plan: in front of the head's desk
  // beside the head's desk (not in front of it, where a standing sprite would sink into the desk)
  station('head.present', 'visitor', 'head', 168, 400),
  station('reviewer', 'reviewer', 'reviewer', 356, 336, 'reviewer.chair'),
  station('inbox', 'inbox', 'reviewer', 356, 400),
  station('break.0', 'break', 'break', 208, 556, 'break.chair.0'),
  station('break.1', 'break', 'break', 272, 556, 'break.chair.1'),
  // where the Manager stands to watch the table
  station('break.watch', 'break', 'break', 320, 556),
  // in front of the coffee corner
  station('coffee.0', 'coffee', 'work', 416, 196),
  station('coffee.1', 'coffee', 'work', 436, 196),
  station('door.work', 'door', 'work', WORK_LANE_X, doorY('work')),
  station('door.head', 'door', 'head', 204, doorY('head')),
  station('door.reviewer', 'door', 'reviewer', 276, doorY('reviewer')),
  station('door.break', 'door', 'break', SPINE_X, doorY('break')),
]

export const STATION_BY_ID: Map<string, Station> = new Map(STATIONS.map(s => [s.id, s]))

/** The desk station for worker slot i (0..5). */
export function deskStation(i: number): Station {
  const s = STATION_BY_ID.get(`desk.${i}`)
  if (!s) throw new Error(`no desk ${i}; the floor seats ${MAX_WORKERS}`)
  return s
}

// ---------------------------------------------------------------- walking graph

/** A lane: horizontal or vertical segment [x1, y1, x2, y2]. */
export type Lane = [number, number, number, number]

function cubicleLanes(): Lane[] {
  const out: Lane[] = []
  CUBE_ROWS.forEach((cy, r) => {
    const aisle = CUBE_AISLES[r] as number
    for (const cx of CUBE_COLS) out.push([cx + 12, cy + SEAT_DY, cx + 12, aisle], [cx + 12, cy + SEAT_DY, cx + 40, cy + SEAT_DY])
  })
  return out
}

/** the break room aisle, between the back wall and the table */
const BREAK_AISLE_Y = 524

export const LANES: Lane[] = [
  // work floor: row aisles, lanes between cubicle columns, the east lane by the whiteboard and terminal
  [24, 143, WORK_LANE_X, 143],
  [24, 239, 340, 239],
  [24, 143, 24, 239],
  [104, 143, 104, 239],
  [184, 143, 184, 239],
  [WORK_LANE_X, doorY('work'), WORK_LANE_X, HALL_Y],
  // east along the front aisle, up to the coffee corner
  [340, 239, 416, 239],
  [416, 239, 416, 196],
  [416, 196, 436, 196],
  [WORK_LANE_X, 120, 316, 120],
  [316, 120, 348, 120],
  ...cubicleLanes(),
  // upper hallway, and the spine down the middle corridor to the break room door
  [204, HALL_Y, WORK_LANE_X, HALL_Y],
  [SPINE_X, HALL_Y, SPINE_X, doorY('break')],
  // head's office: in through the door, then across to the head's chair and the visitor's chair
  [204, HALL_Y, 204, doorY('head')],
  [204, doorY('head'), 204, 422],
  [112, 340, 204, 340],
  [112, 422, 204, 422],
  [168, 400, 204, 400],
  // reviewer's room: in through the door, across to the reviewer's chair and the inbox
  [276, HALL_Y, 276, doorY('reviewer')],
  [276, doorY('reviewer'), 276, 400],
  [276, 336, 356, 336],
  [276, 400, 356, 400],
  // break room: in through the door, along the aisle above the table, down into either chair
  [SPINE_X, doorY('break'), SPINE_X, BREAK_AISLE_Y],
  [208, BREAK_AISLE_Y, 272, BREAK_AISLE_Y],
  [208, BREAK_AISLE_Y, 208, 556],
  [272, BREAK_AISLE_Y, 272, 556],
  // on east along the aisle, down to the standing spot beside the table
  [272, BREAK_AISLE_Y, 320, BREAK_AISLE_Y],
  [320, BREAK_AISLE_Y, 320, 556],
]

const key = (p: Point): string => `${p.x},${p.y}`
const onLane = (p: Point, [x1, y1, x2, y2]: Lane): boolean =>
  p.x >= Math.min(x1, x2) && p.x <= Math.max(x1, x2) && p.y >= Math.min(y1, y2) && p.y <= Math.max(y1, y2)

export type Graph = { nodes: Point[]; edges: [number, number][]; adj: number[][] }

/** Nodes at every lane end and crossing; edges join neighbouring nodes along each lane. */
function buildGraph(lanes: Lane[]): Graph {
  const pts = new Map<string, Point>()
  const add = (p: Point) => pts.set(key(p), p)
  for (const [x1, y1, x2, y2] of lanes) {
    add({ x: x1, y: y1 })
    add({ x: x2, y: y2 })
  }
  for (const a of lanes)
    for (const b of lanes) {
      if (a[1] !== a[3] || b[0] !== b[2]) continue // a horizontal, b vertical
      const p = { x: b[0], y: a[1] }
      if (onLane(p, a) && onLane(p, b)) add(p)
    }
  const nodes = [...pts.values()]
  const index = new Map(nodes.map((p, i) => [key(p), i]))
  const seen = new Set<string>()
  const edges: [number, number][] = []
  for (const l of lanes) {
    const horiz = l[1] === l[3]
    const on = nodes.filter(p => onLane(p, l)).sort((p, q) => (horiz ? p.x - q.x : p.y - q.y))
    for (let i = 1; i < on.length; i++) {
      const a = index.get(key(on[i - 1] as Point)) as number
      const b = index.get(key(on[i] as Point)) as number
      const k = a < b ? `${a}-${b}` : `${b}-${a}`
      if (seen.has(k)) continue
      seen.add(k)
      edges.push([a, b])
    }
  }
  const adj: number[][] = nodes.map(() => [])
  for (const [a, b] of edges) {
    ;(adj[a] as number[]).push(b)
    ;(adj[b] as number[]).push(a)
  }
  return { nodes, edges, adj }
}

export const GRAPH: Graph = buildGraph(LANES)
const NODE_INDEX = new Map(GRAPH.nodes.map((p, i) => [key(p), i]))

const dist = (a: Point, b: Point): number => Math.abs(a.x - b.x) + Math.abs(a.y - b.y)

/** Shortest walk between two graph nodes as a list of corner points (collinear points dropped),
 *  or null when either point is off the graph or they are not connected. */
export function routePoints(from: Point, to: Point): Point[] | null {
  const s = NODE_INDEX.get(key(from))
  const t = NODE_INDEX.get(key(to))
  if (s === undefined || t === undefined) return null
  const n = GRAPH.nodes.length
  const d = new Array<number>(n).fill(Infinity)
  const prev = new Array<number>(n).fill(-1)
  const done = new Array<boolean>(n).fill(false)
  d[s] = 0
  for (;;) {
    let u = -1
    for (let i = 0; i < n; i++) if (!done[i] && (d[i] as number) < Infinity && (u < 0 || (d[i] as number) < (d[u] as number))) u = i
    if (u < 0 || u === t) break
    done[u] = true
    for (const v of GRAPH.adj[u] as number[]) {
      const nd = (d[u] as number) + dist(GRAPH.nodes[u] as Point, GRAPH.nodes[v] as Point)
      if (nd < (d[v] as number)) {
        d[v] = nd
        prev[v] = u
      }
    }
  }
  if (d[t] === Infinity) return null
  const path: Point[] = []
  for (let v = t; v >= 0; v = prev[v] as number) path.unshift(GRAPH.nodes[v] as Point)
  return simplify(path)
}

function simplify(path: Point[]): Point[] {
  const out: Point[] = []
  for (const p of path) {
    const a = out[out.length - 2]
    const b = out[out.length - 1]
    if (a && b && ((a.x === b.x && b.x === p.x) || (a.y === b.y && b.y === p.y))) out[out.length - 1] = p
    else out.push(p)
  }
  return out
}

/** Shortest walk between two stations by id, as corner points from start to end. */
export function route(fromId: string, toId: string): Point[] | null {
  const a = STATION_BY_ID.get(fromId)
  const b = STATION_BY_ID.get(toId)
  if (!a || !b) return null
  return routePoints(a, b)
}

/** Total walk length of a route in pixels. */
export const routeLength = (pts: Point[]): number => pts.slice(1).reduce((s, p, i) => s + dist(pts[i] as Point, p), 0)
