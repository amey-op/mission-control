import { expect, test } from 'claude-code/testing'

import { IDLE_SEATS, buildTrack, positionAt, trackEnd } from './anim'
import type { Track } from './anim'
import { IDLE_SLOT, errandSay, idleErrands } from './idle'
import { CHAT_LINES } from './quips'
import { sayWidth } from './bubbles'
import { FLOOR_W } from './map'
import { STATION_BY_ID } from './map'

const atSpot = (t: Track, c: number, spot: string): boolean => {
  const p = positionAt(t, c)
  const s = STATION_BY_ID.get(spot) as { x: number; y: number }
  return p.x === s.x && p.y === s.y
}

test('idle stand-ins go for coffee now and then, alone or two to chat, the same on every redraw', () => {
  let pairs = 0
  let quiet = 0
  for (let c = 0; c < IDLE_SLOT * 40; c += IDLE_SLOT) {
    const now = idleErrands(IDLE_SEATS, [], c + 5)
    expect(idleErrands(IDLE_SEATS, [], c + 5)).toEqual(now)
    // only desk stand-ins, never the head, Reviewer or the Manager, and each goes from their desk back to it
    for (const t of now) {
      expect(STATION_BY_ID.get(t.from)?.kind).toBe('desk')
      expect(t.to).toBe(t.from)
    }
    const starts = new Set(now.filter(t => Math.floor(t.start / IDLE_SLOT) === c / IDLE_SLOT).map(t => t.id))
    if (starts.size === 2) pairs++
    if (now.length === 0) quiet++
  }
  expect(pairs).toBeGreaterThan(20)
  expect(quiet).toBeLessThan(40)
})

test('two people never stand on one coffee spot, and nobody is sent who is already walking', () => {
  for (let c = 0; c < IDLE_SLOT * 20; c += 1) {
    const now = idleErrands(IDLE_SEATS, [], c)
    expect(now.filter(t => t.start <= c && c < trackEnd(t)).length).toBeLessThanOrEqual(2)
    for (const spot of ['coffee.0', 'coffee.1']) expect(now.filter(t => atSpot(t, c, spot)).length).toBeLessThanOrEqual(1)
  }
  const busy = buildTrack('idle:builder', 'builder', 0, 'desk.0', [{ station: 'whiteboard' }, { station: 'desk.0' }], 'back')
  const long = { ...busy, dur: IDLE_SLOT * 20 }
  for (let c = 0; c < IDLE_SLOT * 18; c += IDLE_SLOT) expect(idleErrands(IDLE_SEATS, [long], c).some(t => t.id === 'idle:builder')).toBe(false)
  // the corner in use by a planned coffee keeps the stand-ins at their desks
  const cup = buildTrack('worker:A', 'designer', 0, 'desk.3', [{ station: 'coffee.0', pause: IDLE_SLOT * 20 }, { station: 'desk.3' }], 'back')
  for (let c = 0; c < IDLE_SLOT * 18; c += IDLE_SLOT) expect(idleErrands(IDLE_SEATS, [cup], c).length).toBe(0)
  expect(trackEnd(cup)).toBeGreaterThan(0)
})

test('a pair at the corner shares one line, and every line fits by the right wall', () => {
  for (let c = 0; c < IDLE_SLOT * 40; c += IDLE_SLOT) {
    const now = idleErrands(IDLE_SEATS, [], c + 5)
    const said = errandSay(now)
    // the walks drawn now (each person's first) have at most one speaker per slot
    const drawn = now.filter((t, i) => now.findIndex(u => u.id === t.id) === i)
    for (const k of new Set(drawn.map(t => Math.floor(t.start / IDLE_SLOT))))
      expect(drawn.filter(t => Math.floor(t.start / IDLE_SLOT) === k && said.has(t.id)).length).toBeLessThanOrEqual(1)
    if (now.length > 0) expect(said.size).toBeGreaterThan(0)
  }
  const right = Math.max(...['coffee.0', 'coffee.1'].map(id => (STATION_BY_ID.get(id) as { x: number }).x))
  for (const line of CHAT_LINES) expect(right + Math.ceil(sayWidth(line) / 2)).toBeLessThanOrEqual(FLOOR_W)
})
