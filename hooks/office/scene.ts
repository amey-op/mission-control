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
import { doorsSvg } from './doors'
import { spriteDefs } from './sprites/index'
import type { Frame } from './sprites/index'
import { FOLDER_ID, IDLE_SEATS, clipTrack, cycleDef, folderDef, folderUse, cyclesOfTrack, framesOfSeat, framesOfTrack, seatSvg, trackEnd, trackFor, trackSvg } from './anim'
import type { Detail, Seat, Track, Window } from './anim'
import type { Item as PlanItem, Role } from '../../types'
import { NOTE_EDGE, NOTE_FILL } from './whiteboard'
import { LEDGER_WALL, ledgerWall } from './ledgerwall'
import type { LedgerInfo } from './ledgerwall'
import { BUBBLE_H, PLATE_H, SAY_H, namePlate, sayBox, sayBubble } from './bubbles'
import { CRT_RUN_SECONDS, crtRun } from './props/work'
import { SPRITE_H, SPRITE_W } from './sprites/index'

/** A horizontal slice of the floor drawn as one Svg of its own: each frame has its own size budget, which is what
 *  lets six people walk at once with all four leg frames. The frames are stacked in the pane with no gap. */
export type Region = { y0: number; y1: number }
const FULL: Region = { y0: 0, y1: FLOOR_H }
/** The work floor with the hallway under it, the head's and reviewer's rooms with the lower hall, then the break room. */
export const FRAME_SPLIT = 272
/** The break room gets a frame of its own (people go there on their breaks); the split runs just under the lower hall. */
export const BREAK_SPLIT = 464
export const FRAME_REGIONS: readonly Region[] = [
  { y0: 0, y1: FRAME_SPLIT },
  { y0: FRAME_SPLIT, y1: BREAK_SPLIT },
  { y0: BREAK_SPLIT, y1: FLOOR_H },
]
const hits = (y0: number, y1: number, g: Region): boolean => y0 < g.y1 && y1 > g.y0
const roomsIn = (g: Region): Set<RoomId> => new Set(ROOMS.filter(m => hits(m.y, m.y + m.h, g)).map(m => m.id))

/** Length of the flicker loop in seconds. */
export const FLICKER_SECONDS = 9

export type SceneOpts = {
  /** seconds into the flicker loop, so a redraw resumes instead of restarting */
  clock?: number
  /** who rests where (default: the idle floor) */
  seats?: readonly Seat[]
  /** walks from the animation engine; a person on an unfinished walk is drawn by the walk, not the seat */
  tracks?: readonly Track[]
  /** walk in whole steps of this many pixels, and leave out the light flicker: for a picture drawn as a plain image,
   *  which is redrawn whole at every change */
  stepPx?: number
  /** the plan's items, drawn as tiny sticky notes on the work room's whiteboard (none when absent) */
  notes?: readonly PlanItem[]
  /** the run's cost and progress, shown on the head's office wall display (none when absent) */
  ledger?: LedgerInfo
  /** what people say: person id (a seat's or a walk's) to a short line ('< reading SPEC.md', 'done ✓'), drawn in a
   *  dark bubble over a seated person and carried along over a walker; it stands in for the seat's icon bubble */
  say?: ReadonlyMap<string, string>
  /** person id to name, drawn on a brass plate under each seated person */
  names?: ReadonlyMap<string, string>
  /** a person id (a seat's or a walk's): a bright pixel arrow is drawn over them, riding along when they walk */
  selected?: string
}

/** The pick arrow (tip down, 9 px tall, centred on x=0.5), drawn once in <defs> and used over the picked person. */
const PICK_ID = 'pick'
const PICK_H = 9
const PICK_D = 'M-1 0h3v4h2v1h-1v1h-1v1h-1v1h-1v-1h-1v-1h-1v-1h-1v-1h2z'
const pickDef = `<g id="${PICK_ID}"><path d="${PICK_D}" fill="#ffd400" stroke="#111" stroke-width="2" stroke-linejoin="miter"/><path d="${PICK_D}" fill="#ffd400"/></g>`
const pickUse = (x: number, tipY: number): string => `<use href="#${PICK_ID}" x="${x - 0.5}" y="${tipY - PICK_H}"/>`

/** A resting person in the scene (see anim.ts). */
export type SceneSeat = Seat
export { IDLE_SEATS }

/** Where each room's sign goes (top-left of the text), clear of doors and wall hangings. */
const SIGNS: Record<RoomId, { x: number; y: number }> = {
  work: { x: 28, y: ROOM_TOP + 8 },
  head: { x: 24, y: 272 + 8 },
  reviewer: { x: 296, y: 272 + 8 },
  break: { x: 24, y: 472 + 8 },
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

function floors(rooms: Set<RoomId>): string {
  let defs = ''
  let body = ''
  for (const m of ROOMS) {
    if (!rooms.has(m.id)) continue
    const t = TILES[m.id]
    const f = floorRect(m)
    defs += `<pattern id="fl-${m.id}" x="${f.x}" y="${f.y}" width="${t.w}" height="${t.h}" patternUnits="userSpaceOnUse">${ROOM_SURFACES[m.id].floor(0, 0, t.w, t.h)}</pattern>`
    body += rect(f.x, f.y, f.w, f.h, `fill="url(#fl-${m.id})"`)
  }
  return `<defs>${defs}</defs>${body}`
}

function shell(rooms: Set<RoomId>): string {
  const hall = darken('#DFEDEE', 0.35)
  let s = r(0, 0, FLOOR_W, FLOOR_H, '#0a0f0d')
  for (const c of CORRIDORS) s += r(c.x, c.y, c.w, c.h, darken(hall, 0.25))
  // the lit strip where the hallways cross the doorways
  s += r(16, HALL_Y - 12, 448, 24, hall) + r(SPINE_X - 8, 248, 16, 224, hall)
  // outer walls: ink lines down each room edge and along its foot, with gaps where a lane walks through
  for (const m of ROOMS) {
    if (!rooms.has(m.id)) continue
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

function walls(rooms: Set<RoomId>): string {
  let s = ''
  for (const m of ROOMS) if (rooms.has(m.id)) s += ROOM_SURFACES[m.id].wall(m.x, m.y, m.w)
  return s
}

function signs(rooms: Set<RoomId>): string {
  let s = ''
  for (const m of ROOMS) {
    if (!rooms.has(m.id)) continue
    const p = SIGNS[m.id]
    s += pixelText(ROOM_TITLES[m.id].toUpperCase(), { ...SIGN_FONT, x: p.x, y: p.y, fill: SIGN_INK[m.id] })
  }
  return s
}

const DRAW = new Map(ALL_PROPS.map(p => [p.id, p]))

/** Bottom edge of a placed prop, used for back-to-front order. */
const bottomOf = (p: Placed): number => p.y + p.h

type Item = { key: number; order: number; markup: string }

/** Props placed more than once are drawn once in <defs> and reused, which keeps six cubicles cheap. */
const REPEATED: Set<string> = (() => {
  const count = new Map<string, number>()
  for (const p of PLACED) count.set(p.prop, (count.get(p.prop) ?? 0) + 1)
  return new Set([...count].filter(([, n]) => n > 1).map(([id]) => id))
})()

/** A desk's CRT is lit only while its owner works, so the dark screen is drawn once in <defs> as well. */
const CRT = 'work.crt'
const CRT_OFF = 'work.crtOff'
const propDefs = (rooms: Set<RoomId>): string =>
  [...REPEATED, ...(REPEATED.has(CRT) ? [CRT_OFF] : [])]
    .filter(id => PLACED.some(p => (p.prop === id || (id === CRT_OFF && p.prop === CRT)) && rooms.has(p.room)))
    .map(id => `<g id="pr-${id}">${(DRAW.get(id) as (typeof ALL_PROPS)[number]).draw(0, 0)}</g>`)
    .join('')
/** The lit screen's moving lines, drawn once in <defs> and used on every working desk's CRT. */
const CRT_RUN_ID = 'crt-run'

/** The CRTs whose desk's owner is at work: a seat at desk i with the 'type' loop lights crt.i. */
export function litScreens(seats: readonly Seat[]): Set<string> {
  return new Set(seats.filter(s => s.loop === 'type' && STATION_BY_ID.get(s.station)?.kind === 'desk').map(s => s.station.replace(/^desk\./, 'crt.')))
}

/** Columns of the wall whiteboard's notes, left to right. */
const WALL_COLUMNS = ['todo', 'doing', 'review', 'done'] as const
/** Notes per row and rows per column on the wall whiteboard; further notes are left out (the Whiteboard tab has them all). */
const WALL_PER_ROW = 3
const WALL_ROWS = 4

/** The plan on the wall whiteboard (the board prop is 96x40 at x, y): four columns with a coloured header stripe and
 *  one 6x5 sticky note per item, a red corner on a note that was sent back. */
export function wallNotes(items: readonly PlanItem[], x: number, y: number): string {
  // cover the prop's three printed columns with plain board
  let s = r(x + 3, y + 4, 90, 31, '#f4f8f7')
  WALL_COLUMNS.forEach((status, c) => {
    const cx = x + 4 + c * 22
    if (c > 0) s += r(cx - 1, y + 5, 1, 29, '#d5dfe0')
    s += r(cx + 1, y + 5, 19, 2, NOTE_EDGE[status])
    items
      .filter(i => i.status === status)
      .slice(0, WALL_PER_ROW * WALL_ROWS)
      .forEach((it, k) => {
        const nx = cx + 1 + (k % WALL_PER_ROW) * 7
        const ny = y + 9 + Math.floor(k / WALL_PER_ROW) * 6
        s += r(nx, ny, 6, 4, NOTE_FILL[status]) + r(nx, ny + 4, 6, 1, NOTE_EDGE[status])
        if (it.rework > 0) s += r(nx + 4, ny, 2, 2, '#C0392B')
      })
  })
  return s
}

function sceneItems(seats: readonly Seat[], tracks: readonly Track[], clock: number, rooms: Set<RoomId>, reg: Region, opts: SceneOpts): Item[] {
  const items: Item[] = []
  let order = 0
  const notes = opts.notes
  const lit = litScreens(seats)
  const add = (key: number, markup: string) => items.push({ key, order: order++, markup })
  const use = (id: string, p: Placed) => `<use href="#pr-${id}" x="${p.x}" y="${p.y}"/>`
  const draw = (p: Placed) =>
    p.prop === CRT && REPEATED.has(CRT)
      ? lit.has(p.id)
        ? use(CRT, p) + (opts.stepPx ? '' : `<use href="#${CRT_RUN_ID}" x="${p.x}" y="${p.y}"/>`)
        : use(CRT_OFF, p)
      : REPEATED.has(p.prop)
        ? use(p.prop, p)
        : (DRAW.get(p.prop) as (typeof ALL_PROPS)[number]).draw(p.x, p.y)
  // the head's office wall display: the run's money and progress, on the wall with the other hangings
  if (opts.ledger && rooms.has('head')) add(-0.5, ledgerWall(LEDGER_WALL.x, LEDGER_WALL.y, opts.ledger))
  for (const p of PLACED) {
    if (!rooms.has(p.room)) continue
    if (p.layer === 'floor') add(-2, draw(p))
    else if (p.layer === 'wall') add(-1, draw(p))
    else if (p.layer === 'furniture') add(bottomOf(p), draw(p) + (p.id === 'whiteboard' && notes?.length ? wallNotes(notes, p.x, p.y) : ''))
    else {
      const base = PLACED_BY_ID.get(p.on as string) as Placed
      add(bottomOf(base) + 0.5, draw(p))
    }
  }
  // seated people go in right after the chair they sit on (before the desk in front); standing ones sort by their feet
  seats.forEach((seat, i) => {
    const st = STATION_BY_ID.get(seat.station)
    if (!st) throw new Error(`no station ${seat.station}`)
    if (!seatIn(seat, reg)) return
    // a line to say replaces the icon bubble (the line's sign is the icon)
    const quiet: Seat = { ...seat }
    if (opts.say?.has(seat.id)) delete quiet.bubble
    let markup = seatSvg(quiet, st.x, st.y, clock, i * 1.7)
    // someone still walking appears here, at the right depth (behind the desk, in front of the chair back), once their walk ends
    markup = afterWalk(seat.id, tracks, clock, markup)
    const chair = st.seat ? PLACED_BY_ID.get(st.seat) : undefined
    // at a cubicle the worker faces the screen, back to us, so the chair back is drawn over them
    add(chair ? bottomOf(chair) + (seat.frame === 'back' ? -0.25 : 0.25) : st.y, markup)
  })
  return items
}

/** Someone still walking appears at their seat (and their plate and bubble with them) the moment their last walk ends. */
function afterWalk(id: string, tracks: readonly Track[], clock: number, markup: string): string {
  const first = trackFor(id, tracks, clock)
  if (!markup || !first) return markup
  const end = tracks.filter(t => t.id === id).reduce((m, t) => Math.max(m, trackEnd(t)), 0)
  // a walk that starts later: seated until then, gone while walking, back when it ends
  if (first.start > clock) {
    const at = (x: number) => `${Math.round((x - clock) * 1000) / 1000}s`
    return `<g><animate attributeName="opacity" values="1;0" keyTimes="0;1" calcMode="discrete" dur="0.01s" begin="${at(first.start)}" fill="freeze"/><animate attributeName="opacity" values="0;1" keyTimes="0;1" calcMode="discrete" dur="0.01s" begin="${at(end)}" fill="freeze"/>${markup}</g>`
  }
  // (animate, not set: the app's frame runs animate and animateTransform; set did not show up there)
  return `<g opacity="0"><animate attributeName="opacity" values="0;1" keyTimes="0;1" calcMode="discrete" dur="0.01s" begin="${Math.round((end - clock) * 1000) / 1000}s" fill="freeze"/>${markup}</g>`
}

type Box = { x: number; y: number; w: number; h: number }
const overlaps = (a: Box, b: Box): boolean => a.x < b.x + b.w + 1 && b.x < a.x + a.w + 1 && a.y < b.y + b.h && b.y < a.y + a.h
/** Times a bubble may be lifted clear of the ones placed before it; past that it is drawn where it is. */
const MAX_LIFTS = 3

/** Name plates under the seated people and say bubbles over everyone at rest, over all furniture and people.
 *  A bubble that would cover one placed before it is lifted a bubble's height, so neighbours stay readable. */
function labels(seats: readonly Seat[], tracks: readonly Track[], clock: number, reg: Region, opts: SceneOpts): string {
  let plates = ''
  let talk = ''
  let pick = ''
  const placed: Box[] = []
  for (const seat of seats) {
    const st = STATION_BY_ID.get(seat.station)
    if (!st || !seatIn(seat, reg)) continue
    const name = opts.names?.get(seat.id)
    if (name && st.seat) plates += afterWalk(seat.id, tracks, clock, namePlate(name, st.x, st.y))
    const line = opts.say?.get(seat.id)
    if (opts.selected === seat.id) {
      const lift = line ? SAY_H : seat.bubble ? BUBBLE_H : 0
      pick += afterWalk(seat.id, tracks, clock, pickUse(st.x, st.y - 33 - lift))
    }
    if (!line) continue
    let b: Box = sayBox(line, st.x, st.y)
    b = { ...b, x: Math.max(1, Math.min(FLOOR_W - 1 - b.w, b.x)) }
    for (let k = 0; k < MAX_LIFTS && placed.some(o => overlaps(o, b)); k++) b = { ...b, y: b.y - b.h }
    placed.push(b)
    talk += afterWalk(seat.id, tracks, clock, sayBubble(line, b.x, b.y))
  }
  return compactRects(plates + talk) + pick
}

/** A walker's line, carried in their walk group (whose origin is the sprite's top-left), over the folder if they carry one. */
function walkerSays(svg: string, t: Track, say?: ReadonlyMap<string, string>, selected?: string): string {
  const line = say?.get(t.id)
  const carry = t.spans.some(x => x.look.startsWith('c') || x.look === 'p:carryF1')
  const mark = selected === t.id ? pickUse(SPRITE_W / 2, -1 - (line ? SAY_H : carry ? BUBBLE_H : 0)) : ''
  if (!line) return mark ? svg.slice(0, -'</g>'.length) + mark + '</g>' : svg
  const b = sayBox(line, SPRITE_W / 2, SPRITE_H, carry ? BUBBLE_H : 0)
  return svg.slice(0, -'</g>'.length) + compactRects(sayBubble(line, b.x, b.y)) + mark + '</g>'
}

/** Room a person takes above the sprite (a say bubble, lifted clear of an icon bubble) and below the feet (the name
 *  plate): someone whose bubble or plate crosses a seam is drawn in both frames, so neither is cut off. */
const ABOVE = SAY_H + BUBBLE_H
const BELOW = PLATE_H + 2

/** A resting person belongs to a frame when their sprite (32 px tall, feet at the station) overlaps it. */
const seatIn = (seat: Seat, reg: Region): boolean => {
  const st = STATION_BY_ID.get(seat.station)
  return !!st && hits(st.y - 32 - ABOVE, st.y + 2 + BELOW, reg)
}
/** A walk belongs to a frame when any stretch of it (sprite included) overlaps it; one that crosses the seam is in both. */
const trackIn = (t: Track, reg: Region): boolean => t.spans.some(sp => hits(Math.min(sp.a.y, sp.b.y) - 32 - ABOVE, Math.max(sp.a.y, sp.b.y) + 2, reg))

/** The walks to draw now: per person, the earliest unfinished one; walkers go over the furniture. */
function walkers(seats: readonly Seat[], tracks: readonly Track[], clock: number): Track[] {
  const ids = new Set([...seats.map(s => s.id), ...tracks.filter(t => trackEnd(t) > clock).map(t => t.id)])
  return [...ids].map(id => trackFor(id, tracks, clock)).filter((t): t is Track => !!t)
}

/** Soft fluorescent flicker: a faint white wash over the rooms that pulses irregularly. */
function flicker(clock: number, reg: Region): string {
  const begin = `-${Math.round((Math.max(0, clock) % FLICKER_SECONDS) * 1000) / 1000}s`
  const values = '0;0.04;0;0;0.07;0.02;0;0.05;0;0'
  const times = '0;0.08;0.12;0.4;0.43;0.47;0.6;0.82;0.86;1'
  return (
    `<rect x="16" y="${Math.max(ROOM_TOP, reg.y0)}" width="${FLOOR_W - 32}" height="${Math.min(ROOM_BOTTOM, reg.y1) - Math.max(ROOM_TOP, reg.y0)}" fill="#f4fff8" opacity="0" pointer-events="none">` +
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

/** Every plain rectangle subpath (`M9 1h6v1h-6z`) written shorter: the way back along the top is an absolute
 *  `H`, and the fill closes the shape itself (`M9 1h6v1H9`), about a fifth off the path data, which is most of
 *  the scene. */
export function tightPaths(svg: string): string {
  // a symbol inherits crisp edges from the root svg, so it need not say so again
  svg = svg.replace(/(<symbol [^>]*?) shape-rendering="crispEdges"/g, '$1')
  return svg.replace(/ d="([^"]*)"/g, (_, d: string) => ` d="${d.replace(/M(\d+) (\d+)h(\d+)v(\d+)h-\3z/g, 'M$1 $2h$3v$4H$1')}"`)
}

/** The frames of a walk come in two pairs (0 with 2, 1 with 3) that differ only in the legs. The pixels a pair has in
 *  common are written once as a symbol of their own; each frame draws it first (`<use>`) and then only the pixels
 *  that differ, so the walk keeps all four frames at about two thirds of the size, drawn exactly as before. */
export function shareBodies(defs: string): string {
  const W = 24
  type Sym = { id: string; head: string; px: (string | undefined)[]; text: string }
  const groups = new Map<string, Sym[]>()
  const out = defs.replace(/<symbol id="sp-[a-z]+-(?:walk|carry)[FSB][0-3]"[^>]*>(?:<path [^>]*\/>)*<\/symbol>/g, text => {
    const m = /^<symbol id="(sp-[a-z]+-(?:walk|carry)[FSB])([0-3])"([^>]*)>/.exec(text) as RegExpExecArray
    const px: (string | undefined)[] = Array(W * 32).fill(undefined)
    let ok = true
    for (const p of text.matchAll(/<path fill="([^"]*)" d="([^"]*)"\/>/g))
      for (const sub of (p[2] as string).match(/M[^M]*/g) ?? []) {
        const q = /^M(\d+) (\d+)h(\d+)v(\d+)(?:h-\3z|H\1|z)$/.exec(sub)
        if (!q) ok = false
        else for (let y = +(q[2] as string); y < +(q[2] as string) + +(q[4] as string); y++) for (let x = +(q[1] as string); x < +(q[1] as string) + +(q[3] as string); x++) px[y * W + x] = p[1]
      }
    if (!ok) return text
    // all four frames of a walk share one body (no bob, so only arms and legs differ)
    const key = String(m[1])
    const g = groups.get(key) ?? []
    g.push({ id: String(m[1]) + String(m[2]), head: m[3] as string, px, text })
    groups.set(key, g)
    return `\u0001${m[1]}${m[2]}\u0001`
  })
  /** The given pixels as one path per colour, runs merged down into rectangles. */
  const paths = (px: readonly (string | undefined)[]): string => {
    const by = new Map<string, string>()
    const open = new Map<string, { x: number; y: number; w: number; h: number }>()
    const done: { c: string; x: number; y: number; w: number; h: number }[] = []
    for (let y = 0; y <= 32; y++) {
      const seen = new Set<string>()
      for (let x = 0; x < W && y < 32; ) {
        const c = px[y * W + x]
        if (!c) { x++; continue }
        let w = 1
        while (x + w < W && px[y * W + x + w] === c) w++
        const k = `${c}|${x}|${w}`
        seen.add(k)
        const o = open.get(k)
        if (o) o.h++
        else open.set(k, { x, y, w, h: 1 })
        x += w
      }
      for (const [k, o] of open) if (!seen.has(k)) { done.push({ c: k.split('|')[0] as string, ...o }); open.delete(k) }
    }
    for (const d of done) by.set(d.c, (by.get(d.c) ?? '') + `M${d.x} ${d.y}h${d.w}v${d.h}H${d.x}`)
    return [...by].map(([c, d]) => `<path fill="${c}" d="${d}"/>`).join('')
  }
  const done = new Map<string, string>()
  let shared = ''
  for (const [key, g] of groups) {
    const first = g[0] as Sym
    const same = first.px.map((c, i) => (c && g.every(x => x.px[i] === c) ? c : undefined))
    const body = paths(same)
    const worth = g.length > 1 && body.length > 120 * (g.length - 1)
    for (const x of g)
      done.set(x.id, worth ? `<symbol id="${x.id}"${x.head}><use href="#${key}"/>${paths(x.px.map((c, i) => (same[i] ? undefined : c)))}</symbol>` : x.text)
    if (worth) shared += `<symbol id="${key}"${first.head}>${body}</symbol>`
  }
  return shared + out.replace(/\u0001([^\u0001]+)\u0001/g, (_, id: string) => done.get(id) as string)
}

const STATIC = new Map<string, { defs: string; body: string }>()
/** The parts of a frame that never change, compacted once. */
function staticParts(reg: Region): { defs: string; body: string } {
  const key = `${reg.y0}-${reg.y1}`
  let v = STATIC.get(key)
  if (!v) {
    const rooms = roomsIn(reg)
    STATIC.set(key, (v = { defs: compactRects(propDefs(rooms)), body: compactRects(shell(rooms) + floors(rooms) + walls(rooms) + signs(rooms)) }))
  }
  return v
}

/** What a crowded scene gives up, in turn, until it fits the budget: walk frames only. Walks are never cut short:
 *  the picture is redrawn only at changes, so a walk clipped to "the next half second" would leave people standing
 *  still mid-route until the next change. */
const FITS: { look: number; detail: Detail }[] = [
  { look: Infinity, detail: 4 },
  { look: Infinity, detail: 2 },
  { look: Infinity, detail: 1 },
  { look: Infinity, detail: 0 },
]
/** The Svg character budget per scene. */
export const SVG_BUDGET = 131072

/** The floor: rooms, corridors, props, signs, the people at rest with their idle loops, and anyone walking,
 *  as one Svg source string. When many walk at once, walk cycles drop frames rather than break the budget. */
function buildFrame(opts: SceneOpts, reg: Region): string {
  const clock = opts.clock ?? 0
  const seats = opts.seats ?? IDLE_SEATS
  const tracks = opts.tracks ?? []
  const rooms = roomsIn(reg)
  const st = staticParts(reg)
  const items = sceneItems(seats, tracks, clock, rooms, reg, opts).sort((a, b) => a.key - b.key || a.order - b.order)
  const people = compactRects(items.map(i => i.markup).join(''))
  const walking = walkers(seats, tracks, clock).filter(t => trackIn(t, reg))
  const tags = labels(seats, tracks, clock, reg, opts)
  const lit = [...litScreens(seats)].some(id => {
    const p = PLACED_BY_ID.get(id)
    return !!p && hits(p.y, p.y + p.h, reg)
  })
  const run = lit && !opts.stepPx ? `<g id="${CRT_RUN_ID}">${compactRects(crtRun(0, 0, `-${Math.round((Math.max(0, clock) % CRT_RUN_SECONDS) * 1000) / 1000}s`))}</g>` : ''
  let svg = ''
  for (const { look, detail } of FITS) {
    const win: Window | undefined = look === Infinity ? undefined : [clock, clock + look]
    const walks = walking.map(t => walkerSays(folderUse(trackSvg(win ? clipTrack(t, win) : t, clock, opts.stepPx)), t, opts.say, opts.selected)).join('')
    const frames = new Map<Role, Set<Frame>>()
    const need = (role: Role, fs: readonly Frame[]) => {
      const set = frames.get(role) ?? new Set<Frame>()
      for (const f of fs) set.add(f)
      frames.set(role, set)
    }
    for (const s of seats) {
      // seated now, or seated until a walk that starts later
      const tr = trackFor(s.id, tracks, clock)
      if ((!tr || tr.start > clock) && seatIn(s, reg)) need(s.role, framesOfSeat(s))
    }
    for (const t of walking) need(t.role, framesOfTrack(t, detail, win))
    const cycles = new Set<string>()
    let cycleDefs = ''
    for (const t of walking)
      for (const c of cyclesOfTrack(t, win)) {
        if (cycles.has(t.role + c)) continue
        cycles.add(t.role + c)
        cycleDefs += cycleDef(t.role, c, clock, detail)
      }
    if (walks.includes(`#${FOLDER_ID}"`)) cycleDefs += compactRects(folderDef())
    const defs = '<defs>' + st.defs + run + (opts.selected ? pickDef : '') + shareBodies([...frames].map(([role, fs]) => spriteDefs([role], [...fs])).join('')) + cycleDefs + '</defs>'
    svg = tightPaths(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 ${reg.y0} ${FLOOR_W} ${reg.y1 - reg.y0}" width="${FLOOR_W * 2}" height="${(reg.y1 - reg.y0) * 2}" shape-rendering="crispEdges" style="image-rendering:pixelated">` +
      defs +
      st.body +
      people +
      // over the closed doors (which are wall props among the people layer), under anyone walking through
      doorsSvg(tracks, clock, [reg.y0, reg.y1]) +
      tags +
      walks +
      (opts.stepPx ? '' : flicker(clock, reg)) +
      '</svg>',
    )
    if (svg.length < SVG_BUDGET) break
  }
  return svg
}

/** The whole floor as one Svg (tests and measuring; with many walkers it sheds walk frames to fit). */
export function floorSvg(opts: SceneOpts = {}): string {
  return buildFrame(opts, FULL)
}

/** The floor as the stacked frames the Office draws: each has its own size budget. */
export function floorFrames(opts: SceneOpts = {}): string[] {
  return FRAME_REGIONS.map(reg => buildFrame(opts, reg))
}
