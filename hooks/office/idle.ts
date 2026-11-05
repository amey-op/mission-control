// Idle life on the floor: stand-ins with nothing to do get up now and then for a coffee, alone or two at a time
// for a chat at the corner. Pure and drawn from the clock alone (no stored state), so every redraw agrees and a
// picture drawn now already holds the errands that begin before the next redraw.
import { buildTrack, trackEnd } from './anim'
import type { Seat, Track } from './anim'
import { STATION_BY_ID } from './map'
import type { Point } from './map'
import { chatFor } from './quips'

/** Seconds per errand slot: each slot sends nobody, one person or a pair to the coffee corner. */
export const IDLE_SLOT = 30
/** Seconds at the corner, before walking back (a little more or less per slot). */
export const CHAT_SECONDS = 9
/** A slot is skipped while this many planned walks overlap it, so a busy floor is not crowded further. */
const BUSY_WALKS = 3
const SPOTS = ['coffee.0', 'coffee.1'] as const

function hash(s: string): number {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619)
  return h >>> 0
}

const near = (a: Point, id: string): boolean => {
  const s = STATION_BY_ID.get(id)
  return !!s && s.x === a.x && s.y === a.y
}
const overlaps = (t: Track, t0: number, t1: number): boolean => t.start < t1 && trackEnd(t) > t0

/** The errands that are under way at `clock` or begin within the next slot, for idle stand-ins at desks. `planned`
 *  are the board's walks: nobody is sent who has one in the slot, and nobody goes while the corner is in use. */
export function idleErrands(seats: readonly Seat[], planned: readonly Track[], clock: number): Track[] {
  const idle = seats.filter(s => s.id.startsWith('idle:') && STATION_BY_ID.get(s.station)?.kind === 'desk')
  if (idle.length === 0) return []
  const out: Track[] = []
  const k0 = Math.floor(clock / IDLE_SLOT)
  for (let k = k0 - 1; k <= k0 + 1; k++) {
    const h = hash(`slot${k}`)
    // a quarter of the slots are quiet; the rest send one person, or two to chat
    const count = h % 4 === 0 ? 0 : h % 4 === 1 ? 1 : 2
    if (count === 0) continue
    const s0 = k * IDLE_SLOT + (h % 7)
    const s1 = (k + 1) * IDLE_SLOT
    if (planned.filter(t => overlaps(t, s0, s1)).length >= BUSY_WALKS) continue
    const corner = planned.some(t => overlaps(t, s0, s1) && t.spans.some(sp => SPOTS.some(c => near(sp.a, c))))
    if (corner) continue
    const pick = [...idle]
      .filter(s => !planned.some(t => t.id === s.id && overlaps(t, s0, s1)))
      .sort((a, b) => hash(`${k}${a.id}`) - hash(`${k}${b.id}`))
      .slice(0, count)
    const stay = CHAT_SECONDS + ((h >>> 3) % 5) - 2
    pick.forEach((s, i) => {
      const spot = SPOTS[i] as string
      // a pair faces each other: the one on the left turns side-on toward the other
      const look = pick.length === 2 && i === 0 ? 'p:side' : 'p:front'
      const t = buildTrack(s.id, s.role, s0 + i * 0.8, s.station, [{ station: spot, pause: stay, look }, { station: s.station }], s.frame)
      if (trackEnd(t) > clock && t.start < clock + IDLE_SLOT) out.push(t)
    })
  }
  // one errand per person at a time (slots do not overlap, but a long walk could run into the next one)
  const ends = new Map<string, number>()
  return out
    .sort((a, b) => a.start - b.start)
    .filter(t => {
      const ok = (ends.get(t.id) ?? -Infinity) <= t.start
      if (ok) ends.set(t.id, trackEnd(t))
      return ok
    })
}

/** Who says what at the corner: one line per slot, from the first to arrive (a pair shares one bubble, not two
 *  stacked on the same spot). Only each person's first errand counts: it is the one the scene draws now. */
export function errandSay(errands: readonly Track[]): Map<string, string> {
  const out = new Map<string, string>()
  const slots = new Set<number>()
  const seen = new Set<string>()
  for (const t of [...errands].sort((a, b) => a.start - b.start)) {
    if (seen.has(t.id)) continue
    seen.add(t.id)
    const k = Math.floor(t.start / IDLE_SLOT)
    if (slots.has(k)) continue
    slots.add(k)
    out.set(t.id, chatFor(t.id, k))
  }
  return out
}
