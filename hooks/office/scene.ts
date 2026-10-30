// Scene renderer (L2): the whole floor as one SVG string, drawn from the floor map. Pure: no state, no `$`,
// integer coordinates, crispEdges, no width/height (the pane sizes the Svg). Floors are SVG patterns so
// the markup stays far under the 131072 character budget. Idle people sit at their stations, and a soft
// fluorescent flicker loops by SMIL (no script), resuming from `clock` seconds when the scene is redrawn.
// People come from anim.ts: seats with idle loops, and walk tracks drawn over the furniture.
import { FLOOR_H, FLOOR_W, CORRIDORS, HALL_Y, PASSAGES, PLACED, PLACED_BY_ID, ROOMS, ROOM_BOTTOM, ROOM_TOP, SPINE_X, STATION_BY_ID, floorRect } from './map'
import type { Placed } from './map'
import { pixelText } from './pixeltext'
import { ALL_PROPS, ROOM_SURFACES, ROOM_TITLES } from './props/index'
import type { RoomId } from './props/index'
import { INK, darken, r } from './props/kit'
import { spriteDefs } from './sprites/index'
import type { Frame } from './sprites/index'
import { IDLE_SEATS, cycleDef, cyclesOfTrack, framesOfSeat, framesOfTrack, seatSvg, trackEnd, trackFor, trackSvg } from './anim'
import type { Detail, Seat, Track } from './anim'
import type { Role } from '../../types'

/** Length of the flicker loop in seconds. */
export const FLICKER_SECONDS = 9

export type SceneOpts = {
  /** seconds into the flicker loop, so a redraw resumes instead of restarting */
  clock?: number
  /** who rests where (default: the idle floor) */
  seats?: readonly Seat[]
  /** walks from the animation engine; a person on an unfinished walk is drawn by the walk, not the seat */
  tracks?: readonly Track[]
}

/** A resting person in the scene (see anim.ts). */
export type SceneSeat = Seat
export { IDLE_SEATS }

/** Where each room's sign goes (top-left of the text), clear of doors and wall hangings. */
const SIGNS: Record<RoomId, { x: number; y: number }> = {
  work: { x: 28, y: ROOM_TOP + 8 },
  head: { x: 24, y: 368 + 8 },
  reviewer: { x: 296, y: 368 + 8 },
  break: { x: 24, y: 568 + 8 },
}
export const SIGN_FONT = { font: 'silkscreen', size: 8 } as const
/** dark letters on the light walls, light letters on the dark ones, so every sign reads */
const SIGN_INK: Record<RoomId, string> = { work: '#1f3a33', head: '#e8f3ee', reviewer: '#1f3a33', break: '#e8f3ee' }

/** Pattern tile (w x h) that repeats each room's floor; the tile is drawn by the room's own floor function. */
const TILES: Record<RoomId, { w: number; h: number }> = {
  work: { w: 32, h: 32 },
  head: { w: 40, h: 16 },
  reviewer: { w: 32, h: 32 },
  break: { w: 32, h: 32 },
}

const rect = (x: number, y: number, w: number, h: number, extra: string): string =>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" ${extra}/>`

function floors(): string {
  let defs = ''
  let body = ''
  for (const m of ROOMS) {
    const t = TILES[m.id]
    const f = floorRect(m)
    defs += `<pattern id="fl-${m.id}" x="${f.x}" y="${f.y}" width="${t.w}" height="${t.h}" patternUnits="userSpaceOnUse">${ROOM_SURFACES[m.id].floor(0, 0, t.w, t.h)}</pattern>`
    body += rect(f.x, f.y, f.w, f.h, `fill="url(#fl-${m.id})"`)
  }
  return `<defs>${defs}</defs>${body}`
}

function shell(): string {
  const hall = darken('#DFEDEE', 0.35)
  let s = r(0, 0, FLOOR_W, FLOOR_H, '#0a0f0d')
  for (const c of CORRIDORS) s += r(c.x, c.y, c.w, c.h, darken(hall, 0.25))
  // the lit strip where the hallways cross the doorways
  s += r(16, HALL_Y - 12, 448, 24, hall) + r(SPINE_X - 8, 344, 16, 224, hall)
  // outer walls: ink lines down each room edge and along its foot, with gaps where a lane walks through
  for (const m of ROOMS) {
    const foot = m.y + m.h
    for (const ex of [m.x - 1, m.x + m.w]) s += r(ex, m.y, 1, m.h, INK)
    let x = m.x - 1
    for (const g of PASSAGES.filter(p => p.y + p.h > foot - 8 && p.y < foot + 1 && p.x >= m.x && p.x < m.x + m.w).sort((a, b) => a.x - b.x)) {
      s += r(x, foot, g.x - x, 1, INK)
      x = g.x + g.w
    }
    s += r(x, foot, m.x + m.w + 1 - x, 1, INK)
  }
  return s
}

function walls(): string {
  let s = ''
  for (const m of ROOMS) s += ROOM_SURFACES[m.id].wall(m.x, m.y, m.w)
  return s
}

function signs(): string {
  let s = ''
  for (const m of ROOMS) {
    const p = SIGNS[m.id]
    s += pixelText(ROOM_TITLES[m.id].toUpperCase(), { ...SIGN_FONT, x: p.x, y: p.y, fill: SIGN_INK[m.id] })
  }
  return s
}

const DRAW = new Map(ALL_PROPS.map(p => [p.id, p]))

/** Bottom edge of a placed prop, used for back-to-front order. */
const bottomOf = (p: Placed): number => p.y + p.h

type Item = { key: number; order: number; markup: string }

/** Props placed more than once are drawn once in <defs> and reused, which keeps nine cubicles cheap. */
const REPEATED: Set<string> = (() => {
  const count = new Map<string, number>()
  for (const p of PLACED) count.set(p.prop, (count.get(p.prop) ?? 0) + 1)
  return new Set([...count].filter(([, n]) => n > 1).map(([id]) => id))
})()

const propDefs = (): string =>
  [...REPEATED].map(id => `<g id="pr-${id}">${(DRAW.get(id) as (typeof ALL_PROPS)[number]).draw(0, 0)}</g>`).join('')

function sceneItems(seats: readonly Seat[], tracks: readonly Track[], clock: number): Item[] {
  const items: Item[] = []
  let order = 0
  const add = (key: number, markup: string) => items.push({ key, order: order++, markup })
  const draw = (p: Placed) =>
    REPEATED.has(p.prop)
      ? `<use href="#pr-${p.prop}" x="${p.x}" y="${p.y}"/>`
      : (DRAW.get(p.prop) as (typeof ALL_PROPS)[number]).draw(p.x, p.y)
  for (const p of PLACED) {
    if (p.layer === 'floor') add(-2, draw(p))
    else if (p.layer === 'wall') add(-1, draw(p))
    else if (p.layer === 'furniture') add(bottomOf(p), draw(p))
    else {
      const base = PLACED_BY_ID.get(p.on as string) as Placed
      add(bottomOf(base) + 0.5, draw(p))
    }
  }
  // seated people go in right after the chair they sit on (before the desk in front); standing ones sort by their feet
  seats.forEach((seat, i) => {
    const st = STATION_BY_ID.get(seat.station)
    if (!st) throw new Error(`no station ${seat.station}`)
    if (trackFor(seat.id, tracks, clock)) return
    const markup = seatSvg(seat, st.x, st.y, clock, i * 1.7)
    const chair = st.seat ? PLACED_BY_ID.get(st.seat) : undefined
    // at a cubicle the worker faces the screen, back to us, so the chair back is drawn over them
    add(chair ? bottomOf(chair) + (seat.frame === 'back' ? -0.25 : 0.25) : st.y, markup)
  })
  return items
}

/** The walks to draw now: per person, the earliest unfinished one; walkers go over the furniture. */
function walkers(seats: readonly Seat[], tracks: readonly Track[], clock: number): Track[] {
  const ids = new Set([...seats.map(s => s.id), ...tracks.filter(t => trackEnd(t) > clock).map(t => t.id)])
  return [...ids].map(id => trackFor(id, tracks, clock)).filter((t): t is Track => !!t)
}

/** Soft fluorescent flicker: a faint white wash over the rooms that pulses irregularly. */
function flicker(clock: number): string {
  const begin = `-${Math.max(0, Math.floor(clock)) % FLICKER_SECONDS}s`
  const values = '0;0.04;0;0;0.07;0.02;0;0.05;0;0'
  const times = '0;0.08;0.12;0.4;0.43;0.47;0.6;0.82;0.86;1'
  return (
    `<rect x="16" y="${ROOM_TOP}" width="${FLOOR_W - 32}" height="${ROOM_BOTTOM - ROOM_TOP}" fill="#f4fff8" opacity="0" pointer-events="none">` +
    `<animate attributeName="opacity" values="${values}" keyTimes="${times}" dur="${FLICKER_SECONDS}s" begin="${begin}" repeatCount="indefinite"/></rect>`
  )
}

/** Plain filled rects, rewritten as one path per run of the same colour (paint order kept): the props are
 *  drawn rect by rect, and this roughly halves their markup, which leaves room under the budget for walkers. */
export function compactRects(svg: string): string {
  return svg.replace(/(?:<rect x="-?[\d.]+" y="-?[\d.]+" width="[\d.]+" height="[\d.]+" fill="[^"]+"\/>)+/g, run => {
    let out = ''
    let fill = ''
    let d = ''
    for (const m of run.matchAll(/<rect x="([^"]+)" y="([^"]+)" width="([^"]+)" height="([^"]+)" fill="([^"]+)"\/>/g)) {
      if (m[5] !== fill) {
        if (d) out += `<path fill="${fill}" d="${d}"/>`
        fill = m[5] as string
        d = ''
      }
      d += `M${m[1]} ${m[2]}h${m[3]}v${m[4]}h-${m[3]}z`
    }
    return out + `<path fill="${fill}" d="${d}"/>`
  })
}

let STATIC: { defs: string; body: string } | undefined
/** The parts of the floor that never change, compacted once. */
function staticParts(): { defs: string; body: string } {
  if (!STATIC) STATIC = { defs: compactRects(propDefs()), body: compactRects(shell() + floors() + walls() + signs()) }
  return STATIC
}

/** Walk detail levels tried in turn until the scene fits the budget. */
const DETAILS: Detail[] = [4, 2, 1, 0]
/** The Svg character budget per scene. */
export const SVG_BUDGET = 131072

/** The floor: rooms, corridors, props, signs, the people at rest with their idle loops, and anyone walking,
 *  as one Svg source string. When many walk at once, walk cycles drop frames rather than break the budget. */
export function floorSvg(opts: SceneOpts = {}): string {
  const clock = opts.clock ?? 0
  const seats = opts.seats ?? IDLE_SEATS
  const tracks = opts.tracks ?? []
  const st = staticParts()
  const items = sceneItems(seats, tracks, clock).sort((a, b) => a.key - b.key || a.order - b.order)
  const people = compactRects(items.map(i => i.markup).join(''))
  const walking = walkers(seats, tracks, clock)
  const walks = walking.map(t => trackSvg(t, clock)).join('')
  let svg = ''
  for (const detail of DETAILS) {
    const frames = new Map<Role, Set<Frame>>()
    const need = (role: Role, fs: readonly Frame[]) => {
      const set = frames.get(role) ?? new Set<Frame>()
      for (const f of fs) set.add(f)
      frames.set(role, set)
    }
    for (const s of seats) if (!trackFor(s.id, tracks, clock)) need(s.role, framesOfSeat(s))
    for (const t of walking) need(t.role, framesOfTrack(t, detail))
    const cycles = new Set<string>()
    let cycleDefs = ''
    for (const t of walking)
      for (const c of cyclesOfTrack(t)) {
        if (cycles.has(t.role + c)) continue
        cycles.add(t.role + c)
        cycleDefs += cycleDef(t.role, c, clock, detail)
      }
    const defs = '<defs>' + st.defs + [...frames].map(([role, fs]) => spriteDefs([role], [...fs])).join('') + cycleDefs + '</defs>'
    svg =
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${FLOOR_W} ${FLOOR_H}" width="${FLOOR_W * 2}" height="${FLOOR_H * 2}" shape-rendering="crispEdges" style="image-rendering:pixelated">` +
      defs +
      st.body +
      people +
      walks +
      flicker(clock) +
      '</svg>'
    if (svg.length < SVG_BUDGET) break
  }
  return svg
}
