// Floor map (L1): the four rooms side by side with corridors between them (the camera-mock layout),
// every station a person can stand or sit at, the props placed on the floor, and a walking graph of
// axis-aligned corridor lanes with a shortest-route finder. Pure: no state, no `$`, integer coordinates.
import { ALL_PROPS, WALL_H } from './props/index'
import type { RoomId } from './props/index'

export type Point = { x: number; y: number }
export type Rect = { x: number; y: number; w: number; h: number }

export const FLOOR_W = 896
export const FLOOR_H = 376
/** top of every room (the back wall strip starts here) */
export const ROOM_TOP = 16
/** first walkable row, just under the back wall */
export const FLOOR_TOP = ROOM_TOP + WALL_H
export const ROOM_BOTTOM = 360
/** the front hallway: the only lane that crosses from one room to the next, through the doorway gaps */
export const HALL_Y = 340

export type Room = { id: RoomId; x: number; w: number }
export const ROOMS: Room[] = [
  { id: 'work', x: 16, w: 384 },
  { id: 'head', x: 416, w: 160 },
  { id: 'reviewer', x: 592, w: 144 },
  { id: 'break', x: 752, w: 128 },
]

/** Whole room, back wall included. */
export const roomRect = (m: Room): Rect => ({ x: m.x, y: ROOM_TOP, w: m.w, h: ROOM_BOTTOM - ROOM_TOP })
/** Walkable floor of a room, under the back wall. */
export const floorRect = (m: Room): Rect => ({ x: m.x, y: FLOOR_TOP, w: m.w, h: ROOM_BOTTOM - FLOOR_TOP })
/** Corridor strips between neighbouring rooms. */
export const CORRIDORS: Rect[] = ROOMS.slice(1).map((m, i) => {
  const prev = ROOMS[i] as Room
  return { x: prev.x + prev.w, y: ROOM_TOP, w: m.x - prev.x - prev.w, h: ROOM_BOTTOM - ROOM_TOP }
})
/** Doorway gaps in the side walls, where the hallway crosses each corridor. */
export const DOORWAYS: Point[] = CORRIDORS.map(c => ({ x: c.x + c.w / 2, y: HALL_Y }))

export function roomAt(p: Point): RoomId | null {
  for (const m of ROOMS) if (p.x >= m.x && p.x <= m.x + m.w && p.y >= ROOM_TOP && p.y <= ROOM_BOTTOM) return m.id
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

/** Cubicle grid on the work floor: 3 columns by 3 rows, one cell per worker. */
export const CUBE_COLS = [24, 104, 184]
export const CUBE_ROWS = [56, 152, 248]
/** aisle under each cubicle row (the last one is the hallway) */
export const CUBE_AISLES = [143, 239, HALL_Y]
/** a seated worker's feet, below the cubicle origin: on the front edge of the chair */
const SEAT_DY = 80
export const MAX_WORKERS = CUBE_COLS.length * CUBE_ROWS.length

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

const WALL_Y = ROOM_TOP - 2

export const PLACED: Placed[] = [
  // work floor
  ...cubicles(),
  place('whiteboard', 'work.whiteboard', 292, 60, 'furniture'),
  place('terminal', 'work.terminal', 304, 180, 'furniture'),
  place('cabinet', 'work.cabinet', 372, 290, 'furniture'),
  place('bin', 'work.bin', 356, 308, 'furniture'),
  place('clock', 'work.clock', 136, 24, 'wall'),
  place('door.work', 'work.door', 264, WALL_Y, 'wall'),
  // head's office
  place('head.shelf', 'head.shelf', 424, 52, 'furniture'),
  place('head.chair', 'head.chair', 483, 80, 'furniture'),
  place('head.desk', 'head.desk', 460, 112, 'furniture'),
  place('head.lamp', 'head.lamp', 466, 114, 'onTop', 'head.desk'),
  place('head.nameplate', 'head.nameplate', 500, 142, 'onTop', 'head.desk'),
  place('head.rug', 'head.rug', 456, 158, 'floor'),
  place('head.guest', 'head.guest', 488, 166, 'furniture'),
  place('head.picture', 'head.picture', 500, 22, 'wall'),
  place('door.head', 'head.door', 540, WALL_Y, 'wall'),
  // reviewer's room
  place('reviewer.plantTall', 'reviewer.plantTall', 604, 52, 'furniture'),
  place('reviewer.chair', 'reviewer.chair', 642, 92, 'furniture'),
  place('reviewer.desk', 'reviewer.desk', 632, 120, 'furniture'),
  place('reviewer.tray', 'reviewer.tray', 636, 124, 'onTop', 'reviewer.desk'),
  place('reviewer.stamp', 'reviewer.stamp', 658, 130, 'onTop', 'reviewer.desk'),
  place('reviewer.table', 'reviewer.table', 604, 230, 'furniture'),
  place('reviewer.plantSmall', 'reviewer.plantSmall', 604, 300, 'furniture'),
  place('door.reviewer', 'reviewer.door', 696, WALL_Y, 'wall'),
  // break room
  place('break.table', 'break.table', 796, 150, 'furniture'),
  place('break.chair.0', 'break.chair', 776, 152, 'furniture'),
  place('break.chair.1', 'break.chair', 840, 152, 'furniture'),
  place('break.lamp', 'break.lamp', 864, 290, 'furniture'),
  place('door.break', 'break.door', 840, WALL_Y, 'wall'),
]

export const PLACED_BY_ID: Map<string, Placed> = new Map(PLACED.map(p => [p.id, p]))
/** Everything a walker must go around. */
export const BLOCKERS: Placed[] = PLACED.filter(p => p.layer === 'furniture')

// ---------------------------------------------------------------- stations

export type StationKind = 'desk' | 'head' | 'visitor' | 'reviewer' | 'inbox' | 'break' | 'whiteboard' | 'terminal' | 'door'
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

export const STATIONS: Station[] = [
  ...deskStations,
  station('whiteboard', 'whiteboard', 'work', 340, 120),
  station('terminal', 'terminal', 'work', 332, CUBE_AISLES[1] as number),
  station('head', 'head', 'head', 496, 96, 'head.chair'),
  station('visitor', 'visitor', 'head', 496, 180, 'head.guest'),
  station('reviewer', 'reviewer', 'reviewer', 654, 104, 'reviewer.chair'),
  station('inbox', 'inbox', 'reviewer', 654, 168),
  station('break.0', 'break', 'break', 784, 166, 'break.chair.0'),
  station('break.1', 'break', 'break', 848, 166, 'break.chair.1'),
  station('door.work', 'door', 'work', 276, FLOOR_TOP + 4),
  station('door.head', 'door', 'head', 552, FLOOR_TOP + 4),
  station('door.reviewer', 'door', 'reviewer', 708, FLOOR_TOP + 4),
  station('door.break', 'door', 'break', 852, FLOOR_TOP + 4),
]

export const STATION_BY_ID: Map<string, Station> = new Map(STATIONS.map(s => [s.id, s]))

/** The desk station for worker slot i (0..8). */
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

export const LANES: Lane[] = [
  // hallway across the whole floor
  [24, HALL_Y, 848, HALL_Y],
  // work floor: row aisles, lanes between cubicle columns, the spine by the whiteboard
  [24, 143, 276, 143],
  [24, 239, 332, 239],
  [24, 143, 24, HALL_Y],
  [104, 143, 104, HALL_Y],
  [184, 143, 184, HALL_Y],
  [276, FLOOR_TOP + 4, 276, HALL_Y],
  [276, 120, 340, 120],
  ...cubicleLanes(),
  // head's office
  [552, FLOOR_TOP + 4, 552, HALL_Y],
  [496, 96, 552, 96],
  [496, 180, 496, HALL_Y],
  // reviewer's room
  [708, FLOOR_TOP + 4, 708, HALL_Y],
  [654, 104, 708, 104],
  [654, 168, 654, HALL_Y],
  // break room
  [852, FLOOR_TOP + 4, 852, 120],
  [764, 120, 852, 120],
  [764, 120, 764, HALL_Y],
  [784, 166, 784, HALL_Y],
  [848, 166, 848, HALL_Y],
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
