import { expect, test } from 'claude-code/testing'
import { buildTrack } from './anim'
import { DOORS, OPEN_LAG, OPEN_LEAD, doorsSvg, openings } from './doors'
import { floorSvg, SVG_BUDGET } from './scene'

const inbox = (start = 0) => buildTrack('a', 'builder', start, 'desk.0', [{ station: 'inbox' }], 'back')

test('a door opens for a track that passes it, before it arrives and until shortly after it leaves', () => {
  const t = buildTrack('a', 'builder', 5, 'door.work', [{ station: 'door.break' }], 'back')
  const ops = openings([t])
  const work = ops.filter(o => o.door === 'door.work')
  expect(work.length).toBe(1)
  expect(Math.abs((work[0] as { t0: number }).t0 - (5 - OPEN_LEAD))).toBeLessThan(1e-6)
  expect((work[0] as { t1: number }).t1).toBeGreaterThan(5)
  expect(ops.some(o => o.door === 'door.break')).toBe(true)
  expect(Math.abs((ops.filter(o => o.door === 'door.break')[0] as { t1: number }).t1 - (t.start + t.dur + OPEN_LAG))).toBeLessThan(1e-6)
})

test('a door nobody passes stays closed, and with no walkers no door is open', () => {
  expect(openings([])).toEqual([])
  expect(doorsSvg([], 0)).toBe('')
  const t = buildTrack('a', 'builder', 0, 'desk.0', [{ station: 'whiteboard' }], 'back')
  expect(openings([t]).filter(o => o.door === 'door.head' || o.door === 'door.reviewer' || o.door === 'door.break')).toEqual([])
})

test('doors stay closed at rest: the open art is hidden until its begin time', () => {
  const t = inbox(2)
  const svg = doorsSvg([t], 0)
  expect(svg).toContain('<g opacity="0">')
  expect(svg).toMatch(/<animate attributeName="opacity" values="1;1" keyTimes="0;1" calcMode="discrete" begin="[\d.]+s" dur="[\d.]+s"\/>/)
  expect(svg).not.toContain('<set ')
  expect(svg).not.toMatch(/<script|onbegin|href=/)
  const scene = floorSvg({ tracks: [t] })
  expect(scene).toContain('<animate attributeName="opacity" values="1;1"')
  expect(floorSvg()).not.toContain('<animate attributeName="opacity" values="1;1"')
  expect(scene.length).toBeLessThan(SVG_BUDGET)
})

test('openings that are over by the redraw clock are left out; an open door starts with a negative begin', () => {
  const t = inbox(0)
  const end = t.start + t.dur + OPEN_LAG
  expect(doorsSvg([t], end + 1)).toBe('')
  const during = openings([t])[0] as { t0: number; t1: number }
  const mid = (during.t0 + during.t1) / 2
  expect(doorsSvg([t], mid)).toMatch(/begin="-[\d.]+s"/)
})

test('every door has its own open art on the closed door footprint', () => {
  expect(DOORS.length).toBe(4)
  for (const d of DOORS) {
    expect(d.open(d.x, d.y)).toContain(`<rect x="${d.x + 1}" y="${d.y}" width="22" height="1"`)
    expect(d.open(d.x, d.y)).not.toBe('')
  }
  expect(new Set(DOORS.map(d => d.open(0, 0))).size).toBe(4)
})
