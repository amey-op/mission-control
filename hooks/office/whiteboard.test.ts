import { expect, test } from 'claude-code/testing'

import { measureText } from './pixeltext'
import { COLUMNS, MAX_ROWS, NOTE_FILL, SVG_BUDGET, TEXT_W, layout, whiteboardSvg, wrapTitle } from './whiteboard'
import type { Item, Status } from '../../types'

const item = (id: string, status: Status, title = `Task ${id}`, extra: Partial<Item> = {}): Item => ({
  id,
  title,
  goal: '',
  files: [],
  deps: [],
  tier: 'sonnet',
  size: 'S',
  check: '',
  status,
  rework: 0,
  notes: '',
  ...extra,
})

const LONG = 'Rewrite the authentication middleware so session tokens rotate and the legacy cookie path is retired for good'
const plan: Item[] = [
  item('A1', 'todo', LONG),
  item('A2', 'todo', 'Short'),
  item('B1', 'doing', 'Supercalifragilisticexpialidocious_identifier_that_is_far_too_long'),
  item('C1', 'review'),
  item('D1', 'done'),
  item('D2', 'done', 'Another finished note', { rework: 2 }),
]

test('columns are To do, Doing, Review, Done', () => {
  expect(COLUMNS.map(c => c.label)).toEqual(['TO DO', 'DOING', 'REVIEW', 'DONE'])
})

test('one note per item, in the column for its status, none overlapping', () => {
  const L = layout(plan)
  expect(L.notes.length).toBe(plan.length)
  for (const n of L.notes) expect(n.status).toBe(plan.find(i => i.id === n.id)!.status)
  for (const a of L.notes)
    for (const b of L.notes)
      if (a !== b) expect(a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h).toBe(false)
  for (const n of L.notes) expect(n.x >= 0 && n.y >= 0 && n.x + n.w <= L.width && n.y + n.h <= L.height).toBe(true)
})

test('titles wrap to at most two lines that fit the note', () => {
  for (const title of [LONG, 'x', '', 'a b c d e f g h i j k l m n o p q r s t u v w x y z', 'Supercalifragilisticexpialidocious_identifier_that_is_far_too_long']) {
    const lines = wrapTitle(title)
    expect(lines.length >= 1 && lines.length <= 2).toBe(true)
    for (const l of lines) expect(measureText(l, 'jost', 7).width <= TEXT_W).toBe(true)
  }
  expect(wrapTitle(LONG)[1]!.endsWith('...')).toBe(true)
  expect(wrapTitle('Short')).toEqual(['Short'])
})

test('a crowded column stays inside the board and says how many are hidden', () => {
  const many = Array.from({ length: MAX_ROWS + 5 }, (_, i) => item(`T${i}`, 'todo'))
  const L = layout(many)
  expect(L.notes.length).toBe(MAX_ROWS - 1)
  expect(L.more).toEqual([expect.objectContaining({ status: 'todo', n: 6 })])
  expect(L.notes.every(n => n.y + n.h <= L.height)).toBe(true)
  expect(whiteboardSvg(many).includes('<rect')).toBe(true)
})

test('the svg is one well-formed, integer-coordinate Svg under the budget', () => {
  const svg = whiteboardSvg(plan)
  expect(svg.startsWith('<svg ')).toBe(true)
  expect(svg.endsWith('</svg>')).toBe(true)
  expect(svg.length < SVG_BUDGET).toBe(true)
  expect(/NaN|undefined|<script/.test(svg)).toBe(false)
  expect(svg.includes('crispEdges')).toBe(true)
  for (const m of svg.matchAll(/<rect x="([^"]+)" y="([^"]+)" width="([^"]+)" height="([^"]+)"/g))
    for (const v of [m[1], m[2], m[3], m[4]]) expect(/^-?\d+$/.test(v as string)).toBe(true)
  for (const s of ['todo', 'doing', 'review', 'done'] as const) expect(svg.includes(NOTE_FILL[s])).toBe(true)
})

test('a still board has no animation, and an empty plan still draws', () => {
  expect(whiteboardSvg(plan).includes('<animate')).toBe(false)
  expect(whiteboardSvg([]).startsWith('<svg ')).toBe(true)
})

test('stick, slide, stamp and rework appear for the changes between two boards', () => {
  const prev = [item('A', 'todo'), item('B', 'review'), item('C', 'doing', 'Redo', { rework: 0 })]
  const next = [item('A', 'doing'), item('B', 'done'), item('C', 'doing', 'Redo', { rework: 1 }), item('N', 'todo')]
  const svg = whiteboardSvg(next, { prev, at: 10, clock: 4 })
  expect(svg.includes('type="translate" values="0 -6;0 0"')).toBe(true) // stick
  expect(svg.includes('type="translate" values="-96')).toBe(true) // slide from the To do column
  expect(svg.includes('type="scale" values="3;1"')).toBe(true) // stamp
  expect(svg.includes('type="rotate"')).toBe(true) // rework wiggle
  expect(svg.includes('begin="6s"')).toBe(true)
  expect(svg.length < SVG_BUDGET).toBe(true)
  expect(svg).toBe(whiteboardSvg(next, { prev, at: 10, clock: 4 }))
})

test('a redraw at a later clock starts the animations earlier, not over', () => {
  const prev = [item('A', 'todo')]
  const next = [item('A', 'doing')]
  const a = whiteboardSvg(next, { prev, at: 10, clock: 10 })
  const b = whiteboardSvg(next, { prev, at: 10, clock: 12 })
  expect(a.includes('begin="0s"')).toBe(true)
  expect(b.includes('begin="-2s"')).toBe(true)
})
