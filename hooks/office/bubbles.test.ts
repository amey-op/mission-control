import { expect, test } from 'claude-code/testing'

import { BUBBLE_H, BUBBLE_KINDS, BUBBLE_W, bubble, bubbleFor, bubbleOver } from './bubbles'
import { IDLE_SEATS, buildTrack, seatSvg, stage, trackSvg } from './anim'
import type { Person } from './people'

const RECT = /<rect x="(-?\d+)" y="(-?\d+)" width="(\d+)" height="(\d+)" fill="(#[0-9a-fA-F]{6,8})"\/>/g

test('every bubble is integer rects inside its 13x13 box', () => {
  for (const k of BUBBLE_KINDS) {
    const svg = bubble(k, 10, 20)
    expect((svg.match(/<rect /g) ?? []).length).toBe([...svg.matchAll(RECT)].length)
    expect(/NaN|undefined|\d\.\d/.test(svg)).toBe(false)
    for (const m of svg.matchAll(RECT)) {
      const [x, y, w, h] = [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4])]
      expect(x >= 10 && y >= 20 && x + w <= 10 + BUBBLE_W && y + h <= 20 + BUBBLE_H).toBe(true)
    }
  }
})

test('the kinds look different from each other', () => {
  expect(new Set(BUBBLE_KINDS.map(k => bubble(k, 0, 0))).size).toBe(BUBBLE_KINDS.length)
})

test('a bubble sits centred over the head with its tail down', () => {
  expect(bubbleOver('edit', 100, 80)).toBe(bubble('edit', 94, 80 - 32 - BUBBLE_H))
})

test('tool activity maps to a bubble, idle to none', () => {
  expect(bubbleFor('idle')).toBe(undefined)
  expect(bubbleFor('bash')).toBe('bash')
})

test('a working person is staged with a bubble and a seat draws it', () => {
  const p: Person = { id: 'agent:a', name: 'A', role: 'builder', activity: 'web' }
  const s = stage([p])[0]
  expect(s?.bubble).toBe('web')
  if (s) {
    expect(seatSvg(s, 50, 60, 0)).toContain(bubbleOver('web', 50, 60))
    expect(seatSvg({ ...s, bubble: undefined }, 50, 60, 0)).not.toContain(bubbleOver('web', 50, 60))
  }
  expect(IDLE_SEATS.some(x => x.bubble)).toBe(false)
})

test('a hand-off carries the folder bubble only while carrying', () => {
  const t = buildTrack('x', 'builder', 0, 'desk.0', [{ station: 'inbox', carry: true }, { station: 'desk.0' }], 'back')
  expect(trackSvg(t, 0)).toContain(bubble('folder', 6, -BUBBLE_H))
  const plain = buildTrack('x', 'builder', 0, 'desk.0', [{ station: 'whiteboard' }], 'back')
  expect(trackSvg(plain, 0)).not.toContain(bubble('folder', 6, -BUBBLE_H))
})
