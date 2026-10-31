import { expect, test } from 'claude-code/testing'

import { ALL_PROPS, ROOM_ORDER, ROOM_SURFACES } from './index'
import { CRT_RUN_SECONDS, crtRun } from './work'

const RECT = /<rect x="(-?[\d.]+)" y="(-?[\d.]+)" width="([\d.]+)" height="([\d.]+)" fill="(#[0-9a-fA-F]{6,8})"\/>/g

function rects(svg: string): [number, number, number, number][] {
  const out: [number, number, number, number][] = []
  for (const m of svg.matchAll(RECT)) out.push([Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4])])
  return out
}

test('every prop draws only integer, well-formed rects', () => {
  for (const p of ALL_PROPS) {
    const svg = p.draw(100, 100)
    expect(svg.length > 0).toBe(true)
    const n = (svg.match(/<rect /g) ?? []).length
    expect(rects(svg).length).toBe(n)
    expect(/\d\.\d/.test(svg)).toBe(false)
    expect(/NaN|undefined/.test(svg)).toBe(false)
  }
})

test('every prop stays inside its declared box', () => {
  for (const p of ALL_PROPS) {
    for (const [x, y, w, h] of rects(p.draw(100, 100))) {
      const ok = x >= 99 && y >= 96 && x + w <= 100 + p.w + 1 && y + h <= 100 + p.h + 1
      if (!ok) throw new Error(`${p.id} rect ${x},${y},${w},${h} leaves its ${p.w}x${p.h} box`)
    }
  }
})

test('draw is pure: same input gives the same markup, origin moves it', () => {
  for (const p of ALL_PROPS) {
    expect(p.draw(8, 8)).toBe(p.draw(8, 8))
    expect(p.draw(8, 8) === p.draw(16, 8)).toBe(false)
  }
})

test('ids are unique and each of the four rooms has props, a floor and a wall', () => {
  expect(new Set(ALL_PROPS.map((p) => p.id)).size).toBe(ALL_PROPS.length)
  for (const room of ROOM_ORDER) {
    expect(ALL_PROPS.some((p) => p.room === room)).toBe(true)
    const s = ROOM_SURFACES[room]
    expect(rects(s.floor(0, 0, 64, 64)).length > 0).toBe(true)
    expect(rects(s.wall(0, 0, 64)).length > 0).toBe(true)
  }
})

test('the lit screen loops its lines on the CRT glass by SMIL, phased by begin', () => {
  const svg = crtRun(10, 20, '-0.5s')
  expect((svg.match(/<animate /g) ?? []).length).toBe(4)
  expect(svg.includes(`dur="${CRT_RUN_SECONDS}s"`)).toBe(true)
  expect(svg.includes('begin="-0.5s"')).toBe(true)
  expect(svg.includes('repeatCount="indefinite"')).toBe(true)
  expect(svg.includes('<script')).toBe(false)
  // every pixel stays on the glass (11x7 at +3,+3)
  for (const [x, y, w, h] of rects(svg)) expect(x >= 13 && y >= 23 && x + w <= 24 && y + h <= 30).toBe(true)
})
