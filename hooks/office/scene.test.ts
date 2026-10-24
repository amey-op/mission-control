import { expect, test } from 'claude-code/testing'

import { ROOMS, PLACED, ROOM_TOP, STATIONS } from './map'
import { measureText } from './pixeltext'
import { ROOM_TITLES } from './props/index'
import { FLICKER_SECONDS, IDLE_SEATS, SIGN_FONT, floorSvg } from './scene'

test('the floor svg is under the 131072 character budget', () => {
  expect(floorSvg().length < 131072).toBe(true)
})

test('the floor svg is one well-formed, integer-coordinate Svg drawn at 2x so the engine scales it down to the pane, not up', () => {
  const svg = floorSvg()
  expect(svg.startsWith('<svg ')).toBe(true)
  expect(svg.endsWith('</svg>')).toBe(true)
  const head = svg.slice(0, svg.indexOf('>'))
  expect(head.includes(' width="1792" height="752"')).toBe(true)
  expect(head.includes('viewBox="0 0 896 376"')).toBe(true)
  expect(head.includes('crispEdges')).toBe(true)
  expect(/NaN|undefined/.test(svg)).toBe(false)
  for (const m of svg.matchAll(/<rect x="([^"]+)" y="([^"]+)" width="([^"]+)" height="([^"]+)"/g)) {
    for (const v of [m[1], m[2], m[3], m[4]]) expect(/^-?\d+$/.test(v as string)).toBe(true)
  }
})

test('floors are patterns, one per room', () => {
  const svg = floorSvg()
  expect((svg.match(/<pattern /g) ?? []).length).toBe(ROOMS.length)
  expect((svg.match(/fill="url\(#fl-/g) ?? []).length).toBe(ROOMS.length)
})

test('all nine people are seated, each with only the one frame in use', () => {
  const svg = floorSvg()
  expect(new Set(IDLE_SEATS.map(s => s.role)).size).toBe(9)
  expect((svg.match(/<symbol /g) ?? []).length).toBe(9)
  expect((svg.match(/<use href="#sp-/g) ?? []).length).toBe(9)
  for (const s of IDLE_SEATS) expect(STATIONS.some(t => t.id === s.station)).toBe(true)
})

test('flicker loops by SMIL and a redraw resumes from the clock', () => {
  expect(floorSvg().includes(`dur="${FLICKER_SECONDS}s"`)).toBe(true)
  expect(floorSvg().includes('repeatCount="indefinite"')).toBe(true)
  expect(floorSvg({ clock: 4 }).includes('begin="-4s"')).toBe(true)
  expect(floorSvg({ clock: 4 + FLICKER_SECONDS }).includes('begin="-4s"')).toBe(true)
  expect(floorSvg()).toBe(floorSvg())
})

test('room signs fit the wall and clear the wall hangings and doors', () => {
  const svg = floorSvg()
  expect(svg.includes('shape-rendering="crispEdges"')).toBe(true)
  const signs: Record<string, number> = { work: 28, head: 426, reviewer: 598, break: 758 }
  for (const m of ROOMS) {
    const x = signs[m.id] as number
    const w = measureText(ROOM_TITLES[m.id].toUpperCase(), SIGN_FONT.font, SIGN_FONT.size).width
    expect(x + w <= m.x + m.w).toBe(true)
    for (const p of PLACED) {
      if (p.room !== m.id || p.layer !== 'wall') continue
      const hit = x < p.x + p.w && p.x < x + w && ROOM_TOP + 8 < p.y + p.h && p.y < ROOM_TOP + 8 + 10
      expect(hit).toBe(false)
    }
  }
})
