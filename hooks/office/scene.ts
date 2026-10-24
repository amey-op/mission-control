// Scene renderer (L2): the whole floor as one SVG string, drawn from the floor map. Pure: no state, no `$`,
// integer coordinates, crispEdges, no width/height (the pane sizes the Svg). Floors are SVG patterns so
// the markup stays far under the 131072 character budget. Idle people sit at their stations, and a soft
// fluorescent flicker loops by SMIL (no script), resuming from `clock` seconds when the scene is redrawn.
import { FLOOR_H, FLOOR_W, CORRIDORS, HALL_Y, PLACED, PLACED_BY_ID, ROOMS, ROOM_BOTTOM, ROOM_TOP, STATION_BY_ID, floorRect } from './map'
import type { Placed } from './map'
import { pixelText } from './pixeltext'
import { ALL_PROPS, ROOM_SURFACES, ROOM_TITLES } from './props/index'
import type { RoomId } from './props/index'
import { INK, darken, r } from './props/kit'
import { SPRITE_H, SPRITE_W, spriteDefs, spriteUse } from './sprites/index'
import type { Frame } from './sprites/index'
import type { Role } from '../../types'

/** Length of the flicker loop in seconds. */
export const FLICKER_SECONDS = 9

export type SceneOpts = {
  /** seconds into the flicker loop, so a redraw resumes instead of restarting */
  clock?: number
}

export type SceneSeat = { role: Role; station: string; frame: Frame }

/** Who is at which station when nothing is happening: six workers at desks, the head, the reviewer, and the manager by the whiteboard. */
export const IDLE_SEATS: SceneSeat[] = [
  { role: 'builder', station: 'desk.0', frame: 'back' },
  { role: 'researcher', station: 'desk.1', frame: 'back' },
  { role: 'marketer', station: 'desk.2', frame: 'back' },
  { role: 'designer', station: 'desk.3', frame: 'back' },
  { role: 'writer', station: 'desk.4', frame: 'back' },
  { role: 'analyst', station: 'desk.5', frame: 'back' },
  { role: 'head', station: 'head', frame: 'type0' },
  { role: 'reviewer', station: 'reviewer', frame: 'type0' },
  { role: 'manager', station: 'whiteboard', frame: 'front' },
]

/** Where each room's sign goes (top-left of the text), clear of doors and wall hangings. */
const SIGNS: Record<RoomId, { x: number; y: number }> = {
  work: { x: 28, y: ROOM_TOP + 8 },
  head: { x: 426, y: ROOM_TOP + 8 },
  reviewer: { x: 598, y: ROOM_TOP + 8 },
  break: { x: 758, y: ROOM_TOP + 8 },
}
export const SIGN_FONT = { font: 'jost', size: 7 } as const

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
  for (const c of CORRIDORS) {
    s += r(c.x, c.y, c.w, c.h, darken(hall, 0.25))
    // the doorway where the hallway crosses: a lit strip through the side walls
    s += r(c.x, HALL_Y - 12, c.w, 24, hall)
  }
  // outer walls: ink lines down each room edge, with a gap at the hallway doorways
  for (const m of ROOMS) {
    for (const ex of [m.x - 1, m.x + m.w]) {
      s += r(ex, ROOM_TOP, 1, HALL_Y - 12 - ROOM_TOP, INK)
      s += r(ex, HALL_Y + 12, 1, ROOM_BOTTOM - HALL_Y - 12, INK)
    }
    s += r(m.x - 1, ROOM_BOTTOM, m.w + 2, 1, INK)
  }
  return s
}

function walls(): string {
  let s = ''
  for (const m of ROOMS) s += ROOM_SURFACES[m.id].wall(m.x, ROOM_TOP, m.w)
  return s
}

function signs(): string {
  let s = ''
  for (const m of ROOMS) {
    const p = SIGNS[m.id]
    s += pixelText(ROOM_TITLES[m.id].toUpperCase(), { ...SIGN_FONT, x: p.x, y: p.y, fill: '#e8f3ee' })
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

function sceneItems(): Item[] {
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
  for (const seat of IDLE_SEATS) {
    const st = STATION_BY_ID.get(seat.station)
    if (!st) throw new Error(`no station ${seat.station}`)
    const markup = spriteUse(seat.role, seat.frame, st.x - SPRITE_W / 2, st.y - SPRITE_H)
    const chair = st.seat ? PLACED_BY_ID.get(st.seat) : undefined
    // at a cubicle the worker faces the screen, back to us, so the chair back is drawn over them
    add(chair ? bottomOf(chair) + (seat.frame === 'back' ? -0.25 : 0.25) : st.y, markup)
  }
  return items
}

/** Soft fluorescent flicker: a faint white wash over the rooms that pulses irregularly. */
function flicker(clock: number): string {
  const begin = `-${Math.max(0, Math.floor(clock)) % FLICKER_SECONDS}s`
  const values = '0;0.04;0;0;0.07;0.02;0;0.05;0;0'
  const times = '0;0.08;0.12;0.4;0.43;0.47;0.6;0.82;0.86;1'
  return (
    `<rect x="${ROOMS[0]!.x}" y="${ROOM_TOP}" width="${ROOMS[ROOMS.length - 1]!.x + ROOMS[ROOMS.length - 1]!.w - ROOMS[0]!.x}" height="${ROOM_BOTTOM - ROOM_TOP}" fill="#f4fff8" opacity="0" pointer-events="none">` +
    `<animate attributeName="opacity" values="${values}" keyTimes="${times}" dur="${FLICKER_SECONDS}s" begin="${begin}" repeatCount="indefinite"/></rect>`
  )
}

/** The empty floor: rooms, corridors, props, signs and the idle people, as one Svg source string. */
export function floorSvg(opts: SceneOpts = {}): string {
  const items = sceneItems().sort((a, b) => a.key - b.key || a.order - b.order)
  const defs = '<defs>' + propDefs() + IDLE_SEATS.map(s => spriteDefs([s.role], [s.frame])).join('') + '</defs>'
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${FLOOR_W} ${FLOOR_H}" width="${FLOOR_W * 2}" height="${FLOOR_H * 2}" shape-rendering="crispEdges" style="image-rendering:pixelated">` +
    defs +
    shell() +
    floors() +
    walls() +
    signs() +
    items.map(i => i.markup).join('') +
    flicker(opts.clock ?? 0) +
    '</svg>'
  )
}

