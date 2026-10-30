// Doors (L2): each of the four doors has a closed leaf (the resting state, a wall prop) and open-door art drawn
// over it by the scene. A door opens just before a walker reaches it and closes shortly after they leave.
// Pure: the open times come from the tracks, so the scene can say them in SMIL with no script.
import { PLACED_BY_ID, STATION_BY_ID } from './map'
import type { Track } from './anim'
import { breakDoorOpen, headDoorOpen, reviewerDoorOpen, workDoorOpen } from './props/index'

/** How far ahead of a walker the door swings open, and how long it stays open after they pass (seconds). */
export const OPEN_LEAD = 0.35
export const OPEN_LAG = 0.6
/** A walker counts as at the door within this many pixels of its station, each way. */
export const DOOR_REACH = 14

export type Door = { id: string; x: number; y: number; cx: number; cy: number; open: (x: number, y: number) => string }
export type Opening = { door: string; t0: number; t1: number }

const OPEN_ART: Record<string, Door['open']> = {
  'door.work': workDoorOpen,
  'door.head': headDoorOpen,
  'door.reviewer': reviewerDoorOpen,
  'door.break': breakDoorOpen,
}

export const DOORS: Door[] = Object.entries(OPEN_ART).map(([id, open]) => {
  const p = PLACED_BY_ID.get(id)
  const st = STATION_BY_ID.get(id)
  if (!p || !st) throw new Error(`no door ${id}`)
  return { id, x: p.x, y: p.y, cx: st.x, cy: st.y, open }
})

/** Times (seconds into the track's own clock) when the straight walk a -> b is inside [lo, hi] on one axis. */
function within(a: number, b: number, lo: number, hi: number): [number, number] | null {
  if (a === b) return a >= lo && a <= hi ? [0, 1] : null
  const u = (lo - a) / (b - a)
  const v = (hi - a) / (b - a)
  const f0 = Math.max(0, Math.min(u, v))
  const f1 = Math.min(1, Math.max(u, v))
  return f0 <= f1 ? [f0, f1] : null
}

/** When each door stands open for these tracks: from OPEN_LEAD before a walker comes within reach of the door to
 *  OPEN_LAG after they leave, overlapping stretches merged, in clock order. */
export function openings(tracks: readonly Track[]): Opening[] {
  const out: Opening[] = []
  for (const d of DOORS) {
    const raw: [number, number][] = []
    for (const t of tracks)
      for (const s of t.spans) {
        const fx = within(s.a.x, s.b.x, d.cx - DOOR_REACH, d.cx + DOOR_REACH)
        const fy = within(s.a.y, s.b.y, d.cy - DOOR_REACH, d.cy + DOOR_REACH)
        if (!fx || !fy) continue
        const f0 = Math.max(fx[0], fy[0])
        const f1 = Math.min(fx[1], fy[1])
        if (f0 > f1) continue
        raw.push([t.start + s.t0 + (s.t1 - s.t0) * f0 - OPEN_LEAD, t.start + s.t0 + (s.t1 - s.t0) * f1 + OPEN_LAG])
      }
    raw.sort((p, q) => p[0] - q[0])
    let cur: [number, number] | undefined
    for (const w of raw) {
      if (cur && w[0] <= cur[1]) cur[1] = Math.max(cur[1], w[1])
      else {
        if (cur) out.push({ door: d.id, t0: cur[0], t1: cur[1] })
        cur = [w[0], w[1]]
      }
    }
    if (cur) out.push({ door: d.id, t0: cur[0], t1: cur[1] })
  }
  return out
}

const sec = (n: number): string => `${Math.round(n * 1000) / 1000}s`

/** Open-door art per door, hidden until its times: a `set` per opening (begin relative to the scene's start at
 *  `clock`, a negative begin when already open). Nothing is drawn for a door no walker passes. */
export function doorsSvg(tracks: readonly Track[], clock: number, band?: readonly [number, number]): string {
  const all = openings(tracks).filter(o => o.t1 > clock)
  let s = ''
  for (const d of DOORS) {
    // a frame draws only the doors that fall inside it (art is about 34 px tall)
    if (band && !(d.y < band[1] && d.y + 34 > band[0])) continue
    const mine = all.filter(o => o.door === d.id)
    if (!mine.length) continue
    s += `<g opacity="0">${d.open(d.x, d.y)}`
    for (const o of mine) s += `<animate attributeName="opacity" values="1;1" keyTimes="0;1" calcMode="discrete" begin="${sec(o.t0 - clock)}" dur="${sec(o.t1 - o.t0)}"/>`
    s += '</g>'
  }
  return s
}
