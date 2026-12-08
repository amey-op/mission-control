import { expect, test } from 'claude-code/testing'

import { BUBBLE_H, BUBBLE_KINDS, BUBBLE_W, PLATE_H, SAY_H, bubble, bubbleFor, bubbleOver, namePlate, plateWidth, sayBox, sayBubble, sayWidth } from './bubbles'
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

const LINES = ['< reading SPEC.md', '$ running tests', '> editing scene.ts', '? finding x', '@ github.com', '! needs you', 'awaiting review', 'done ✓', 'plain words']

test('a say bubble is integer filled rects inside its box, tail included', () => {
  for (const line of LINES) {
    const svg = sayBubble(line, 10, 20)
    const w = sayWidth(line)
    expect(w > 10 && w < 120).toBe(true)
    expect((svg.match(/<rect /g) ?? []).length).toBe([...svg.matchAll(RECT)].length)
    expect(/NaN|undefined|\d\.\d/.test(svg)).toBe(false)
    for (const m of svg.matchAll(RECT)) {
      const [x, y, rw, h] = [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4])]
      expect(x >= 10 && y >= 20 && x + rw <= 10 + w && y + h <= 20 + SAY_H).toBe(true)
    }
  }
})

test('the sign and the state icons are drawn in their own colours, not as text', () => {
  const plain = sayBubble('reading x', 0, 0)
  expect(sayBubble('< reading x', 0, 0) === plain).toBe(false)
  expect(sayBubble('< reading x', 0, 0).includes('fill="#9fd8ff"')).toBe(true)
  expect(sayBubble('done ✓', 0, 0).includes('fill="#6fe0a8"')).toBe(true)
  expect(sayBubble('awaiting review', 0, 0).includes('fill="#e3b341"')).toBe(true)
  // a longer line makes a wider bubble
  expect(sayWidth('> editing scene.ts') > sayWidth('> editing')).toBe(true)
})

test('a bubble sits centred over the head and lifts; a plate sits centred under the feet', () => {
  const b = sayBox('$ running tests', 100, 200)
  expect(b.x + Math.floor(b.w / 2)).toBe(100)
  expect(b.y + b.h <= 200 - 32 + 1).toBe(true)
  expect(sayBox('$ running tests', 100, 200, 13).y).toBe(b.y - 13)
  const plate = namePlate('Builder 1', 100, 200)
  const w = plateWidth('Builder 1')
  for (const m of plate.matchAll(RECT)) {
    const [x, y, rw, h] = [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4])]
    expect(x >= 100 - Math.floor(w / 2) && x + rw <= 100 - Math.floor(w / 2) + w && y >= 201 && y + h <= 201 + PLATE_H).toBe(true)
  }
})
