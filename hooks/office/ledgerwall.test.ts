import { expect, test } from 'claude-code/testing'

import { LEDGER_WALL, ledgerLines, ledgerWall } from './ledgerwall'
import { PLACED, ROOMS } from './map'
import { measureText } from './pixeltext'
import { WALL_H } from './props/index'

test('shows cost, tokens, progress and minutes', () => {
  expect(ledgerLines({ usd: 1.236, tokens: 412345, done: 3, total: 5, minutes: 12 })).toEqual(['$1.24', '412k tok', '3/5 done', '12 min'])
})

test('missing values show as --', () => {
  expect(ledgerLines({ done: 0, total: 0 }).filter(l => l === "--").length).toBe(3)
  expect(ledgerLines({ done: 1, total: 2 })).toEqual(['--', '--', '1/2 done', '--'])
})

test('is pure, small, and every drawn pixel stays on the glass', () => {
  const info = { usd: 12.5, tokens: 1234567, done: 10, total: 12, minutes: 120 }
  const svg = ledgerWall(0, 0, info)
  expect(svg).toBe(ledgerWall(0, 0, info))
  expect(svg.length).toBeLessThan(9000)
  const { w, h } = LEDGER_WALL
  for (const m of svg.matchAll(/<rect x="(\d+)" y="(\d+)" width="(\d+)" height="(\d+)" fill="#8fe3b0"/g)) {
    const [x, y, rw, rh] = [1, 2, 3, 4].map(i => Number(m[i]))
    expect(x! >= 1 && y! >= 1 && x! + rw! <= w - 1 && y! + rh! <= h - 1).toBe(true)
  }
  expect(svg).toContain('fill="#8fe3b0"')
})

test('sits on the head back wall clear of props and the sign', () => {
  const room = ROOMS.find(r => r.id === 'head')!
  const b = LEDGER_WALL
  expect(b.x >= room.x && b.x + b.w <= room.x + room.w && b.y >= room.y && b.y + b.h <= room.y + WALL_H).toBe(true)
  for (const p of PLACED) {
    if (p.room !== 'head') continue
    const overlap = p.x < b.x + b.w && p.x + p.w > b.x && p.y < b.y + b.h && p.y + p.h > b.y
    expect(`${p.id}:${overlap && p.layer !== 'onTop'}`).toBe(`${p.id}:false`)
  }
  const sign = measureText("HEAD'S OFFICE", 'silkscreen', 8)
  expect(24 + sign.width <= b.x).toBe(true)
})
