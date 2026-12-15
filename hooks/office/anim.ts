// Animation engine (N1): who sits or stands where, and who walks where when the board changes. Pure: no state,
// no `$`, no script in the output. Walks are SMIL inside the scene markup: one translate along the route, and
// one group per look (walking left, right, up, down, carrying, standing) whose opacity is switched on for the
// stretches that use it; the four walk frames inside a group cycle by opacity, never visibility.
// Every time is in seconds on the pane clock. A track keeps its absolute start, so a redraw at a later clock
// begins the animations at (start - clock), which resumes a walk where it was instead of restarting it.
import { STATION_BY_ID, deskStation, MAX_WORKERS, route } from './map'
import type { Point } from './map'
import { SPRITE_H, SPRITE_W, WALK, spriteUse } from './sprites/index'
import type { Frame } from './sprites/index'
import { BUBBLE_H, bubble, bubbleFor, bubbleOver } from './bubbles'
import type { BubbleKind } from './bubbles'
import type { Person } from './people'
import type { Item, Role } from '../../types'

/** Walking speed in floor pixels per second: a brisk walk, so a hand-off and a walk to rework fit in the
 *  time a review takes (crossing the portrait floor is about five seconds). */
export const SPEED = 96
/** Floor pixels walked per leg frame: the four walk frames advance by distance, so the legs keep pace with SPEED. */
export const STEP_PX = 12
/** How long each of the four walk frames shows: the time to walk STEP_PX. */
export const STEP_SECONDS = STEP_PX / SPEED
/** Standing up before a walk, and turning to sit after it. */
export const STAND_SECONDS = 0.4
/** Stop at the whiteboard, the inbox or the break room. */
export const PAUSE_SECONDS = 1.2
/** Time the Manager spends with a worker reading review notes. */
export const NOTES_SECONDS = 3
/** Seconds an accepted worker spends over a coffee before going back to the desk. */
export const COFFEE_SECONDS = 8
/** Seconds a worker sent to a stronger tier stands in the head's office. */
export const SUMMON_SECONDS = 2

/** Idle loops: a 1px shuffle in the chair, typing, or glancing aside while standing. */
export type Loop = 'bob' | 'type' | 'look'

/** One person at rest. `id` is the person id, or `idle:<role>` for a stand-in when nobody of that role is active.
 *  `desk` is the desk a worker keeps while they wait for review or do rework. */
export type Seat = { id: string; role: Role; station: string; frame: Frame; loop?: Loop; itemId?: string; bubble?: BubbleKind; desk?: string }

/** Who is at which station when nothing is happening: six workers at desks, the head, the reviewer, and the manager by the whiteboard. */
export const IDLE_SEATS: Seat[] = [
  { id: 'idle:builder', role: 'builder', station: 'desk.0', frame: 'back', loop: 'bob' },
  { id: 'idle:researcher', role: 'researcher', station: 'desk.1', frame: 'back', loop: 'bob' },
  { id: 'idle:marketer', role: 'marketer', station: 'desk.2', frame: 'back', loop: 'bob' },
  { id: 'idle:designer', role: 'designer', station: 'desk.3', frame: 'back', loop: 'bob' },
  { id: 'idle:writer', role: 'writer', station: 'desk.4', frame: 'back', loop: 'bob' },
  { id: 'idle:analyst', role: 'analyst', station: 'desk.5', frame: 'back', loop: 'bob' },
  { id: 'idle:head', role: 'head', station: 'head', frame: 'type0', loop: 'bob' },
  { id: 'idle:reviewer', role: 'reviewer', station: 'reviewer', frame: 'type0', loop: 'bob' },
  { id: 'idle:manager', role: 'manager', station: 'whiteboard', frame: 'front', loop: 'look' },
]

const HOME = new Map(IDLE_SEATS.map(s => [s.role, s.station]))
const SPARE: string[] = ['visitor', 'terminal', 'inbox']
const BREAK_WATCH = 'break.watch'
// Saved floors can reference removed stations such as break.2. Give these chairs their own station IDs.
const BREAK_OVERFLOW = ['break.rework.0', 'break.rework.1']
const BREAK_SEATS = ['break.0', 'break.1', ...BREAK_OVERFLOW]
// Extra chairs for the third and fourth parallel workers, along the floor east of the Manager's spot.
for (const [i, id] of BREAK_OVERFLOW.entries()) {
  STATION_BY_ID.set(id, { id, kind: 'break', room: 'break', x: 350 + 70 * i, y: 556, seat: id })
}
/** Where workers wait in the reviewer's room while their item is reviewed, in turn; anyone past these waits at their desk. */
export const WAIT_SPOTS: readonly string[] = ['inbox', 'door.reviewer']
const isDesk = (st: string | undefined): boolean => st !== undefined && STATION_BY_ID.get(st)?.kind === 'desk'

// ---------------------------------------------------------------- where people rest

function seatAt(p: Person, station: string): Seat {
  const kind = STATION_BY_ID.get(station)?.kind
  const busy = p.activity !== 'idle'
  const s: Seat =
    kind === 'desk'
      ? { id: p.id, role: p.role, station, frame: 'back', loop: 'bob' }
      : kind === 'head' || kind === 'reviewer' || kind === 'break'
        ? { id: p.id, role: p.role, station, frame: 'type0', loop: busy || kind === 'break' ? 'type' : 'bob' }
        : { id: p.id, role: p.role, station, frame: 'front', loop: 'look' }
  if (p.itemId !== undefined) s.itemId = p.itemId
  const b: BubbleKind | undefined = p.signal ?? bubbleFor(p.activity)
  if (b) s.bubble = b
  return s
}

/**
 * Where everyone rests: the harness at the head's desk, the first manager at the whiteboard, the first reviewer
 * at the reviewer's desk, workers at desks (a desk they already had, else their role's home desk, else a spare
 * one), and an idle stand-in for every role nobody holds. A waiting worker (item in review) keeps their desk
 * but stands in the reviewer's room (WAIT_SPOTS). Reworking workers keep their desks and take break-room chairs.
 */
export function stage(
  people: readonly Person[],
  prev: ReadonlyMap<string, string> = new Map(),
  prevBreaks: ReadonlyMap<string, string> = new Map(),
): Seat[] {
  const out = new Map<string, Seat>()
  const used = new Set<string>()
  const lead = new Map<Role, string>()
  for (const p of people) if (!lead.has(p.role)) lead.set(p.role, p.id)
  // The Manager's place: the whiteboard, or the head's office while a plan waits for the human's approval
  const managerStation = people.some(p => p.presenting) ? 'head.present' : 'whiteboard'
  // stand-ins keep their home stations: an idle person sits at a dark desk (the break room is only for work sent back)
  const idle = IDLE_SEATS.filter(s => !lead.has(s.role)).map(s => (s.role === 'manager' && managerStation !== s.station ? { ...s, station: managerStation } : s))
  for (const s of idle) used.add(s.station)
  const free = (st: string | undefined): st is string => st !== undefined && !used.has(st)
  // the reviewer's room spots go to waiting workers in order
  const wait = new Map<string, string>()
  for (const p of people) {
    const spot = p.waiting && p.id !== 'head' ? WAIT_SPOTS[wait.size] : undefined
    if (spot) {
      wait.set(p.id, spot)
      used.add(spot)
    }
  }
  const breaks = new Map<string, string>()
  const reworkers = people.filter(p => p.reworking)
  // Keep chairs already held before assigning the free ones to arriving workers.
  for (const p of reworkers) {
    const had = prevBreaks.get(p.id)
    if (free(had) && BREAK_SEATS.includes(had)) {
      breaks.set(p.id, had)
      used.add(had)
    }
  }
  for (const p of reworkers) {
    if (breaks.has(p.id)) continue
    const chair = BREAK_SEATS.find(free)
    if (chair !== undefined) {
      breaks.set(p.id, chair)
      used.add(chair)
    }
  }
  const put = (p: Person, station: string) => {
    used.add(station)
    const spot = wait.get(p.id) ?? breaks.get(p.id)
    const s = seatAt(p, spot ?? station)
    if (spot !== undefined && isDesk(station)) s.desk = station
    out.set(p.id, s)
  }
  const isLead = (p: Person) => lead.get(p.role) === p.id
  const rest: Person[] = []
  for (const p of people) {
    if (p.id === 'head') put(p, 'head')
    else if (isLead(p) && p.role === 'manager') put(p, managerStation)
    else if (isLead(p) && p.role === 'reviewer') put(p, 'reviewer')
    else rest.push(p)
  }
  const desks = Array.from({ length: MAX_WORKERS }, (_, i) => deskStation(i).id)
  const later: Person[] = []
  for (const p of rest) {
    const had = prev.get(p.id)
    if (free(had) && STATION_BY_ID.has(had) && !BREAK_SEATS.includes(had) && (isDesk(had) || !wait.has(p.id))) put(p, had)
    else later.push(p)
  }
  const last: Person[] = []
  for (const p of later) {
    const home = HOME.get(p.role)
    if (isLead(p) && free(home) && home.startsWith('desk.')) put(p, home)
    else last.push(p)
  }
  for (const p of last) {
    // non-desk roles (extra reviewers) prefer the inbox; everyone else a spare desk, back desks first
    const order = p.role === 'reviewer' ? ['inbox', 'visitor', ...desks] : [...[...desks].reverse(), ...SPARE]
    put(p, order.find(free) ?? 'terminal')
  }
  return [...people.map(p => out.get(p.id) as Seat), ...idle]
}

// ---------------------------------------------------------------- tracks

export type Dir = 'L' | 'R' | 'U' | 'D'
/** A stretch of a track: from a to b between times t0 and t1 (seconds after the track's start). `look` is a
 *  walk direction (with `c` when carrying, e.g. `cR`) or `p:<frame>` for a still pose. */
export type Span = { t0: number; t1: number; a: Point; b: Point; look: string }
/** One walk. `end` is the pose held on arrival, or null when the person leaves through a door. */
export type Track = { id: string; role: Role; start: number; dur: number; spans: Span[]; end: Frame | null; from: string; to: string; hold?: string }

/** Which way a straight stretch faces: side frames for left and right, back frames going up, front frames coming down. */
export function facing(a: Point, b: Point): Dir {
  if (b.x > a.x) return 'R'
  if (b.x < a.x) return 'L'
  return b.y < a.y ? 'U' : 'D'
}

/** A stop on a walk. A stop that is not the last pauses for `pause` seconds (PAUSE_SECONDS) in pose `look`. */
export type Stop = { station: string; carry?: boolean; pause?: number; look?: string }

const at = (id: string): Point => {
  const s = STATION_BY_ID.get(id)
  if (!s) throw new Error(`no station ${id}`)
  return { x: s.x, y: s.y }
}
const d = (a: Point, b: Point) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y)

function walkRoute(from: string, to: string): Point[] | null {
  const extraFrom = BREAK_OVERFLOW.includes(from)
  const extraTo = BREAK_OVERFLOW.includes(to)
  if (extraFrom && extraTo) return [at(from), at(to)]
  const path = route(extraFrom ? BREAK_WATCH : from, extraTo ? BREAK_WATCH : to)
  if (path && extraFrom) path.unshift(at(from))
  if (path && extraTo) path.push(at(to))
  return path
}

/** A track from `from` through each stop (pausing there) to the last stop, which is the destination. */
export function buildTrack(id: string, role: Role, start: number, from: string, stops: Stop[], end: Frame | null): Track {
  const spans: Span[] = []
  let t = 0
  let cur = from
  const push = (a: Point, b: Point, dt: number, look: string) => {
    spans.push({ t0: t, t1: t + dt, a, b, look })
    t += dt
  }
  push(at(from), at(from), STAND_SECONDS, 'p:front')
  stops.forEach((s, i) => {
    const pts = walkRoute(cur, s.station)
    if (!pts) throw new Error(`no route ${cur} -> ${s.station}`)
    for (let k = 1; k < pts.length; k++) {
      const a = pts[k - 1] as Point
      const b = pts[k] as Point
      if (d(a, b) > 0) push(a, b, d(a, b) / SPEED, (s.carry ? 'c' : '') + facing(a, b))
    }
    cur = s.station
    if (i < stops.length - 1) push(at(cur), at(cur), s.pause ?? PAUSE_SECONDS, s.look ?? (s.carry ? 'p:carryF1' : 'p:front'))
  })
  if (end) push(at(cur), at(cur), STAND_SECONDS, 'p:front')
  return { id, role, start, dur: t, spans, end, from, to: cur }
}

export const trackEnd = (t: Track): number => t.start + t.dur

/** The coffee spot for an item: by its id, so two workers finishing together stand side by side, not on one spot. */
const coffeeSpot = (itemId: string): string => ([...itemId].reduce((n, c) => n + c.charCodeAt(0), 0) % 2 ? 'coffee.1' : 'coffee.0')

/** Where the person's feet are at clock time `clock`. */
export function positionAt(t: Track, clock: number): Point {
  const x = clock - t.start
  const first = t.spans[0] as Span
  if (x <= 0) return first.a
  for (const s of t.spans) {
    if (x < s.t1) {
      const f = (x - s.t0) / (s.t1 - s.t0)
      return { x: s.a.x + (s.b.x - s.a.x) * f, y: s.a.y + (s.b.y - s.a.y) * f }
    }
  }
  return (t.spans[t.spans.length - 1] as Span).b
}

/** The look in use at clock time `clock` (the end pose once arrived). */
export function lookAt(t: Track, clock: number): string {
  const x = clock - t.start
  for (const s of t.spans) if (x < s.t1) return s.look
  return t.end ? `p:${t.end}` : ''
}

// ---------------------------------------------------------------- planning

export type Board = { items: readonly Item[]; people: readonly Person[]; seats?: readonly Seat[] }
export type Plan = { seats: Seat[]; tracks: Track[] }

/**
 * Who moves where when the board goes from `old` to `next` at clock `now`. People keep their identity across
 * the change; a new person takes over the idle stand-in of their role (and walks from there), anyone else
 * comes in through the work-room door, and people who go away walk back to their stand-in's seat or out of
 * the door. On the way: a hand-off carries the folder into the reviewer's room (the worker drops it in the
 * inbox and waits there while it is reviewed), a reworker works from a break-room chair, an accepted item
 * sends the worker back to the desk, and a new note is picked up at the
 * whiteboard. A walk that is still under way when the board changes again is finished first, so nobody
 * jumps. `active` is the previous plan's tracks.
 */
export function planMoves(old: Board, next: Board, now: number, active: readonly Track[] = []): Plan {
  const oldSeats = old.seats ? [...old.seats] : stage(old.people)
  const seats = stage(next.people, new Map(oldSeats.map(s => [s.id, s.desk ?? s.station])), new Map(oldSeats.map(s => [s.id, s.station])))
  const oldItem = new Map(old.items.map(i => [i.id, i]))
  const newItem = new Map(next.items.map(i => [i.id, i]))
  const live = active.filter(t => trackEnd(t) > now)
  const tracks: Track[] = []

  // pair old seats with new seats
  const before = new Map(oldSeats.map(s => [s.id, s]))
  const pairs: [Seat | undefined, Seat | undefined][] = []
  const taken = new Set<string>()
  const waiting: Seat[] = []
  for (const n of seats) {
    const o = before.get(n.id)
    if (o) {
      taken.add(o.id)
      pairs.push([o, n])
    } else waiting.push(n)
  }
  // the same agent under a new person id (say 'agent:<id>' then 'worker:<item>') is the same person: pair by
  // agent first, so they walk on instead of one leaving by the work-room door and another coming in
  const oldByAgent = new Map<string, string>()
  for (const p of old.people) if (p.agentId !== undefined && !oldByAgent.has(p.agentId)) oldByAgent.set(p.agentId, p.id)
  const agentOf = new Map(next.people.map(p => [p.id, p.agentId]))
  const unpaired: Seat[] = []
  for (const n of waiting) {
    const ag = agentOf.get(n.id)
    const oid = ag === undefined ? undefined : oldByAgent.get(ag)
    const o = oid === undefined || taken.has(oid) || seats.some(s => s.id === oid) ? undefined : before.get(oid)
    if (o) {
      taken.add(o.id)
      pairs.push([o, n])
    } else unpaired.push(n)
  }
  for (const n of unpaired) {
    const cands = oldSeats.filter(o => !taken.has(o.id) && o.role === n.role && !seats.some(s => s.id === o.id))
    const o = cands.find(c => c.id.startsWith('idle:')) ?? cands[0]
    if (o) taken.add(o.id)
    pairs.push([o, n])
  }
  for (const o of oldSeats) if (!taken.has(o.id)) pairs.push([o, undefined])

  for (const [o, n] of pairs) {
    const stops: Stop[] = []
    const held = o?.itemId
    const was = held === undefined ? undefined : oldItem.get(held)
    const is = held === undefined ? undefined : newItem.get(held)
    // hand-off: the item just left Doing, so its folder goes to the reviewer's inbox
    // the coffee, the head's office and the notes are for workers only (the Reviewer stays with the item under review)
    const who = n ?? o
    const worker = who !== undefined && who.role !== 'reviewer' && who.role !== 'manager' && who.role !== 'head'
    const handed = is !== undefined && ['review', 'done'].includes(is.status) && (was === undefined ? held !== n?.itemId : was.status === 'doing')
    if (handed) stops.push({ station: 'inbox', carry: true })
    // accepted just now: a coffee at the corner on the work floor before going back
    if (worker && is?.status === 'done' && was !== undefined && was.status !== 'done') stops.push({ station: coffeeSpot(held as string), pause: COFFEE_SECONDS })
    // sent to a stronger tier: called into the head's office first
    const stayingInBreak = n !== undefined && o?.station === n.station && BREAK_SEATS.includes(n.station)
    if (worker && is !== undefined && was !== undefined && is.tier !== was.tier && !stayingInBreak) stops.push({ station: 'head.present', pause: SUMMON_SECONDS })
    const fresh = n?.itemId !== undefined && n.itemId !== held
    if (fresh && STATION_BY_ID.get(n.station)?.kind === 'desk') stops.push({ station: 'board.take' })
    const from = o?.station ?? 'door.work'
    const to = n?.station ?? 'door.work'
    const id = n?.id ?? (o as Seat).id
    // finish a walk already under way first, and let it carry the new id so the scene draws one person (also when
    // nothing else moves: a worker whose stamp ran out mid-coffee turns back into the stand-in at that desk)
    let start = now
    if (o) {
      for (let i = 0; i < live.length; i++) {
        const t = live[i] as Track
        if (t.id !== o.id) continue
        start = Math.max(start, trackEnd(t))
        live[i] = { ...t, id }
      }
    }
    if (!stops.length && from === to) continue
    if (stops[stops.length - 1]?.station !== to) stops.push({ station: to })
    tracks.push(buildTrack(id, (n ?? (o as Seat)).role, start, from, stops, n ? n.frame : null))
  }
  // The Manager visits as workers settle in to read their review notes.
  const readEnd = tracks.filter(t => t.from !== t.to && BREAK_SEATS.includes(t.to)).map(t => trackEnd(t) + NOTES_SECONDS)
  const boss = seats.find(s => s.role === 'manager')
  if (readEnd.length > 0 && boss && !tracks.some(t => t.id === boss.id)) {
    const from = oldSeats.find(s => s.id === boss.id)?.station ?? boss.station
    let start = now
    for (const t of live) if (t.id === boss.id) start = Math.max(start, trackEnd(t))
    const there = start + buildTrack(boss.id, boss.role, 0, from, [{ station: BREAK_WATCH }], null).dur
    const wait = Math.max(PAUSE_SECONDS, Math.max(...readEnd) - there)
    tracks.push(buildTrack(boss.id, boss.role, start, from, [{ station: BREAK_WATCH, pause: wait, look: 'p:front' }, { station: boss.station }], boss.frame))
  }
  return { seats, tracks: [...live, ...tracks].sort((a, b) => a.start - b.start) }
}

// ---------------------------------------------------------------- markup

const num = (n: number): string => {
  const v = Math.round(n * 1000) / 1000
  return String(Object.is(v, -0) ? 0 : v)
}
const sec = (n: number) => `${num(n)}s`

/** Walk cycles by group: side (right, and mirrored for left), back (going up), front (coming down), and carrying. */
const CYCLES: Record<string, readonly Frame[]> = {
  S: WALK.side,
  B: WALK.back,
  F: WALK.front,
  cS: WALK.carrySide,
  cB: WALK.carryBack,
  cF: WALK.carryFront,
}
const GROUP: Record<Dir, string> = { R: 'S', L: 'S', U: 'B', D: 'F' }

/** How many of the four walk frames a cycle draws when the scene is short of room under the size budget:
 *  all four, the two strides, one mid-step frame, or (0) the plain standing view for that way, which the
 *  scene mostly has already, so a crowd glides facing the right way but nobody jumps. */
export type Detail = 4 | 2 | 1 | 0
const STILL: Record<string, Frame> = { S: 'side', B: 'back', F: 'front' }

/** The walk-cycle group a look uses (null for a still pose). */
export const cycleOf = (look: string): string | null =>
  look.startsWith('p:') ? null : (look.startsWith('c') ? 'c' : '') + GROUP[look.slice(-1) as Dir]

const pick = (cycle: string, detail: Detail): readonly Frame[] => {
  const frames = CYCLES[cycle] as readonly Frame[]
  if (detail === 4) return frames
  if (detail === 2) return [frames[0] as Frame, frames[2] as Frame]
  return detail === 1 ? [frames[1] as Frame] : [STILL[cycle.slice(-1)] as Frame]
}

/** The sprite frames a look draws. */
export const framesOfLook = (look: string, detail: Detail = 4): readonly Frame[] => {
  const c = cycleOf(look)
  return c ? pick(c, detail) : [look.slice(2) as Frame]
}

/** The frames of a walk cycle at the given detail. */
export const framesOfCycle = (cycle: string, detail: Detail = 4): readonly Frame[] =>
  framesOfLook(cycle.replace(/[SBF]$/, m => ({ S: 'R', B: 'U', F: 'D' })[m] as string), detail)

/** A <use> with an opacity base value and an animation inside. */
const animUse = (role: Role, frame: Frame, flip: boolean, opacity: number, anim: string): string =>
  spriteUse(role, frame, 0, 0, flip).replace(' x="0" y="0"', '').slice(0, -2) + ` opacity="${opacity}">${anim}</use>`

/** Discrete opacity steps: values switch at each keyTime. */
function steps(keys: [number, number][], dur: number, begin: string, extra: string): string {
  const out: [number, number][] = []
  for (const k of keys) if (!out.length || (out[out.length - 1] as [number, number])[1] !== k[1]) out.push(k)
  return `<animate attributeName="opacity" values="${out.map(k => k[1]).join(';')}" keyTimes="${out.map(k => num(k[0] / dur)).join(';')}" calcMode="discrete" dur="${sec(dur)}" begin="${begin}"${extra}/>`
}

/** The folder a carrier holds up, drawn once in <defs> (id wc-folder) and reused by every carrying walker. */
export const FOLDER_ID = 'wc-folder'
export const folderDef = (): string => `<g id="${FOLDER_ID}">${bubble('folder', 0, 0)}</g>`
/** The folder as trackSvg draws it over a walker's head, and the same thing as a reference to folderDef. */
const folderAt = (): string => bubble('folder', SPRITE_W / 2 - 6, -BUBBLE_H)
export const folderUse = (svg: string): string => svg.split(folderAt()).join(`<use href="#${FOLDER_ID}" x="${SPRITE_W / 2 - 6}" y="${-BUBBLE_H}"/>`)

export const cycleId = (role: Role, cycle: string): string => `wc-${role}-${cycle}`

/** One walk cycle as a reusable group for <defs>: its frames take turns by opacity, looping forever, with the
 *  phase taken from the clock so a redraw does not restart the step. Every walker of that role and way uses it. */
export function cycleDef(role: Role, cycle: string, clock: number, detail: Detail = 4): string {
  const frames = framesOfCycle(cycle, detail)
  if (frames.length === 1) return `<g id="${cycleId(role, cycle)}">${spriteUse(role, frames[0] as Frame, 0, 0).replace(' x="0" y="0"', '')}</g>`
  const step = (STEP_SECONDS * 4) / frames.length
  const dur = step * frames.length
  const begin = sec(-(Math.max(0, clock) % dur))
  const uses = frames.map((f, i) => {
    const keys = frames.map((_, j) => [j * step, j === i ? 1 : 0] as [number, number])
    return animUse(role, f, false, i === 0 ? 1 : 0, steps(keys, dur, begin, ' repeatCount="indefinite"'))
  })
  return `<g id="${cycleId(role, cycle)}">${uses.join('')}</g>`
}

/** SMIL for one track as drawn at clock `clock`: the sprite's top-left follows the route; looks switch by opacity.
 *  Walking looks use the role's cycle groups from cycleDef, mirrored for walking left. */
export function trackSvg(t: Track, clock: number): string {
  const begin = sec(t.start - clock)
  const dur = t.dur
  const off = (p: Point) => `${num(p.x - SPRITE_W / 2)} ${num(p.y - SPRITE_H)}`
  const first = t.spans[0] as Span
  const times = [0, ...t.spans.map(s => s.t1)]
  const pts = [first.a, ...t.spans.map(s => s.b)]
  let s = `<g transform="translate(${off(first.a)})"><animateTransform attributeName="transform" type="translate" values="${pts.map(off).join(';')}" keyTimes="${times.map(x => num(x / dur)).join(';')}" dur="${sec(dur)}" begin="${begin}" fill="freeze"/>` +
    // the walker leaves the picture when the walk is over: whoever sits at the end is drawn by the scene at the right depth, behind the desk and the chair
    `<animate attributeName="opacity" values="1;0" keyTimes="0;1" calcMode="discrete" dur="0.01s" begin="${sec(t.start + t.dur - clock)}" fill="freeze"/>`
  // a walk that has not begun yet (an idle errand drawn ahead) shows nobody until it starts: the seat is still drawn
  if (t.start > clock) s = s.replace('<g transform=', '<g opacity="0" transform=') + `<animate attributeName="opacity" values="0;1" keyTimes="0;1" calcMode="discrete" dur="0.01s" begin="${begin}" fill="freeze"/>`
  const endLook = t.end ? `p:${t.end}` : (t.hold ?? '')
  const looks = [...new Set([...t.spans.map(x => x.look), ...(endLook ? [endLook] : [])])]
  for (const look of looks) {
    const keys: [number, number][] = t.spans.map(x => [x.t0, x.look === look ? 1 : 0])
    keys.push([dur, look === endLook ? 1 : 0])
    const base = (keys[0] as [number, number])[1]
    const c = cycleOf(look)
    const inner = c
      ? `<use href="#${cycleId(t.role, c)}"${look.endsWith('L') ? ` transform="translate(${SPRITE_W} 0) scale(-1 1)"` : ''}/>`
      : spriteUse(t.role, look.slice(2) as Frame, 0, 0).replace(' x="0" y="0"', '')
    s += `<g opacity="${base}">${steps(keys, dur, begin, ' fill="freeze"')}${inner}</g>`
  }
  const carry = t.spans.some(x => x.look.startsWith('c') || x.look === 'p:carryF1')
  if (carry) {
    const keys: [number, number][] = t.spans.map(x => [x.t0, x.look.startsWith('c') || x.look === 'p:carryF1' ? 1 : 0])
    keys.push([dur, t.hold !== undefined && (t.hold.startsWith('c') || t.hold === 'p:carryF1') ? 1 : 0])
    s += `<g opacity="${(keys[0] as [number, number])[1]}">${steps(keys, dur, begin, ' fill="freeze"')}${folderAt()}</g>`
  }
  return s + '</g>'
}

const LOOP_SECONDS: Record<Loop, number> = { bob: 5, type: 0.5, look: 7 }

/** A resting person with their idle loop, feet at (x, y); `phase` staggers loops so the floor does not move in step. */
export function seatSvg(seat: Seat, x: number, y: number, clock: number, phase = 0): string {
  const sign = seat.bubble ? bubbleOver(seat.bubble, x, y) : ''
  return seatBody(seat, x, y, clock, phase) + sign
}

function seatBody(seat: Seat, x: number, y: number, clock: number, phase: number): string {
  const px = x - SPRITE_W / 2
  const py = y - SPRITE_H
  const loop = seat.loop
  if (!loop) return spriteUse(seat.role, seat.frame, px, py)
  const p = LOOP_SECONDS[loop]
  const begin = sec(-((Math.max(0, clock) + Math.max(0, phase)) % p))
  if (loop === 'bob')
    return `<g transform="translate(${px} ${py})"><animateTransform attributeName="transform" type="translate" values="${px} ${py};${px} ${py - 1};${px} ${py}" keyTimes="0;0.86;0.92" calcMode="discrete" dur="${sec(p)}" begin="${begin}" repeatCount="indefinite"/>${spriteUse(seat.role, seat.frame, 0, 0).replace(' x="0" y="0"', '')}</g>`
  const [a, b]: [Frame, Frame] = loop === 'type' ? [seat.frame, seat.frame === 'type1' ? 'type0' : 'type1'] : [seat.frame, 'side']
  const split = loop === 'type' ? 0.5 : 0.8
  const on = (first: boolean) =>
    `<animate attributeName="opacity" values="${first ? '1;0' : '0;1'}" keyTimes="0;${split}" calcMode="discrete" dur="${sec(p)}" begin="${begin}" repeatCount="indefinite"/>`
  return `<g transform="translate(${px} ${py})">${animUse(seat.role, a, false, 1, on(true))}${animUse(seat.role, b, false, 0, on(false))}</g>`
}

/** Every frame a seat draws. */
export function framesOfSeat(seat: Seat): Frame[] {
  if (seat.loop === 'type') return [seat.frame, seat.frame === 'type1' ? 'type0' : 'type1']
  if (seat.loop === 'look') return [seat.frame, 'side']
  return [seat.frame]
}

/** A stretch of the pane clock, in seconds: from and to. */
export type Window = readonly [number, number]

/** A walking stretch shorter than this (a jog round a chair) is drawn facing the way the walk was already going. */
export const BRIEF_SECONDS = 0.3

/** The spans of a track with its brief walking stretches given the look of the one before (the one after, for a
 *  walk that begins with one), so a crowded scene does not carry a whole walk cycle for a fraction of a second. */
export function settle(spans: readonly Span[]): Span[] {
  const brief = (s: Span) => !s.look.startsWith('p:') && s.t1 - s.t0 < BRIEF_SECONDS
  const out = spans.map(s => ({ ...s }))
  const same = (a: Span, b: Span) => !b.look.startsWith('p:') && b.look.startsWith('c') === a.look.startsWith('c')
  out.forEach((s, i) => {
    if (!brief(s)) return
    const prev = out[i - 1]
    const next = spans.slice(i + 1).find(n => !brief(n) && same(s, n))
    const from = prev && same(s, prev) ? prev : next
    if (from) s.look = from.look
  })
  return out
}

/** The spans a track draws inside the clock window (all of them, as planned, without one): those that overlap
 *  it, and the first one for a walk that has not begun. */
export function spansIn(t: Track, win?: Window): Span[] {
  if (!win) return t.spans
  const all = settle(t.spans)
  const x0 = win[0] - t.start
  const x1 = win[1] - t.start
  const hit = all.filter(s => s.t1 > x0 && s.t0 < x1)
  return hit.length ? hit : [all[x0 < 0 ? 0 : all.length - 1] as Span]
}

/**
 * The part of a walk that is still ahead inside the clock window, as a shorter track starting at `win[0]` from
 * where the person is by then, to the end of the last span that touches the window. A clipped walk holds its last
 * look (`hold`) when it runs out, until the next redraw replaces it; one that reaches its end is returned whole.
 */
export function clipTrack(t: Track, win: Window): Track {
  const x0 = win[0] - t.start
  const spans = spansIn(t, win)
  const last = spans[spans.length - 1] as Span
  const reach = last.t1 === t.dur
  if (x0 <= 0 && reach) return t
  const cut = Math.max(0, x0)
  const shift = Math.max(cut, (spans[0] as Span).t0)
  const out = spans.map((s, i) => {
    const f = i === 0 && cut > s.t0 ? (cut - s.t0) / (s.t1 - s.t0) : 0
    const a = f ? { x: s.a.x + (s.b.x - s.a.x) * f, y: s.a.y + (s.b.y - s.a.y) * f } : s.a
    return { t0: Math.max(s.t0, cut) - shift, t1: s.t1 - shift, a, b: s.b, look: s.look }
  })
  const dur = Math.max(1e-6, (last.t1 - shift))
  const c: Track = { ...t, start: t.start + shift, dur, spans: out }
  if (!reach) {
    c.end = null
    c.hold = last.look
  }
  return c
}

/** Every frame a track draws at the given detail (within the clock window, when given). */
export function framesOfTrack(t: Track, detail: Detail = 4, win?: Window): Frame[] {
  const out = new Set<Frame>()
  for (const s of spansIn(t, win)) for (const f of framesOfLook(s.look, detail)) out.add(f)
  if (t.end && (!win || win[1] - t.start >= t.dur - 1e-9)) out.add(t.end)
  return [...out]
}

/** The still poses a track holds (within the clock window, when given), with the one it ends in. */
export function posesOfTrack(t: Track, win?: Window): Frame[] {
  const out = new Set<Frame>()
  for (const s of spansIn(t, win)) if (s.look.startsWith('p:')) out.add(s.look.slice(2) as Frame)
  if (t.end && (!win || win[1] - t.start >= t.dur - 1e-9)) out.add(t.end)
  return [...out]
}

/** The walk cycles a track uses (within the clock window, when given). */
export function cyclesOfTrack(t: Track, win?: Window): string[] {
  const out = new Set<string>()
  for (const s of spansIn(t, win)) {
    const c = cycleOf(s.look)
    if (c) out.add(c)
  }
  return [...out]
}

/** The track that draws a person at clock time `clock`, if any: the earliest one not yet finished. */
export function trackFor(id: string, tracks: readonly Track[], clock: number): Track | undefined {
  let best: Track | undefined
  for (const t of tracks) if (t.id === id && trackEnd(t) > clock && (!best || t.start < best.start)) best = t
  return best
}
