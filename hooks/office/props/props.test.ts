import { expect, test } from 'claude-code/testing'

import { ALL_PROPS, ROOM_ORDER, ROOM_SURFACES } from './index'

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
