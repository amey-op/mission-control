import { expect, test } from 'claude-code/testing'

import { FLOOR_H, FLOOR_W, ROOMS, PLACED, STATIONS } from './map'
import { measureText } from './pixeltext'
import { ROOM_TITLES } from './props/index'
import { FLICKER_SECONDS, IDLE_SEATS, SIGN_FONT, compactRects, floorSvg } from './scene'
import { planMoves } from './anim'
import type { Person } from './people'
import type { Item } from '../../types'

test('the floor svg is under the 131072 character budget', () => {
  expect(floorSvg().length < 131072).toBe(true)
})

test('the floor svg is one well-formed, integer-coordinate Svg drawn at 2x so the engine scales it down to the pane, not up', () => {
  const svg = floorSvg()
  expect(svg.startsWith('<svg ')).toBe(true)
  expect(svg.endsWith('</svg>')).toBe(true)
  const head = svg.slice(0, svg.indexOf('>'))
  expect(head.includes(` width="${FLOOR_W * 2}" height="${FLOOR_H * 2}"`)).toBe(true)
  expect(head.includes(`viewBox="0 0 ${FLOOR_W} ${FLOOR_H}"`)).toBe(true)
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

test('all nine people are at rest with an idle loop, defining only the frames in use', () => {
  const svg = floorSvg()
  expect(new Set(IDLE_SEATS.map(s => s.role)).size).toBe(9)
  // one frame each, plus the manager glancing aside
  expect((svg.match(/<symbol /g) ?? []).length).toBe(10)
  expect((svg.match(/<use href="#sp-/g) ?? []).length).toBe(10)
  expect((svg.match(/<animate(Transform)? /g) ?? []).length).toBe(1 + 8 + 2)
  for (const s of IDLE_SEATS) expect(STATIONS.some(t => t.id === s.station)).toBe(true)
})

test('walkers replace their seat while walking, the floor stays under budget with everyone on the move, and settle after', () => {
  const people: Person[] = [{ id: 'head', name: '', role: 'head', activity: 'idle' }]
  const roles = ['builder', 'researcher', 'marketer', 'designer', 'writer', 'analyst', 'manager'] as const
  const items = roles.map((role, i) => ({ id: `I${i}`, title: '', goal: '', files: [], deps: [], tier: 'sonnet', size: 'S', check: '', status: 'doing', rework: 0, notes: '', role, owner: `a${i}`, ownerKind: 'agent' }) as Item)
  roles.forEach((role, i) => people.push({ id: `agent:a${i}`, name: '', role, activity: 'edit', itemId: `I${i}`, agentId: `a${i}` }))
  people.push({ id: 'agent:x', name: '', role: 'builder', activity: 'bash', itemId: 'I0', agentId: 'x' })
  const plan = planMoves({ items: [], people: [] }, { items, people }, 0)
  // and a hand-off with the folder for the carrying frames
  const hand = planMoves({ items, people, seats: plan.seats }, { items: items.map(i => (i.id === 'I1' ? { ...i, status: 'review' as const } : i)), people: people.filter(p => p.id !== 'agent:a1') }, 0)
  const tracks = [...plan.tracks, ...hand.tracks.filter(t => t.id === 'idle:researcher')]
  expect(tracks.length >= 8).toBe(true)
  const moving = floorSvg({ clock: 1, seats: plan.seats, tracks })
  expect(moving.length < 131072).toBe(true)
  expect(/NaN|undefined|visibility/.test(moving)).toBe(false)
  expect(moving.includes('<g id="wc-builder-S">')).toBe(true)
  const done = floorSvg({ clock: 1000, seats: plan.seats, tracks })
  expect(done.includes('wc-')).toBe(false)
  expect(done.length < 131072).toBe(true)
  // a single walker keeps the full four-frame cycle
  const one = planMoves({ items: [], people: [] }, { items: items.slice(0, 1), people: people.slice(0, 2) }, 0)
  const solo = floorSvg({ clock: 1, seats: one.seats, tracks: one.tracks })
  expect(solo.length < 131072).toBe(true)
  for (const f of ['walkS0', 'walkS1', 'walkS2', 'walkS3']) expect(solo.includes(`id="sp-builder-${f}"`)).toBe(true)
  // the walker is drawn instead of the seated builder, not as well
  expect(solo.includes('#sp-builder-back"')).toBe(true)
  expect((solo.match(/#sp-builder-back"/g) ?? []).length).toBe(1)
  expect((done.match(/<use href="#sp-/g) ?? []).length >= plan.seats.length).toBe(true)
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
  const signs: Record<string, number> = { work: 28, head: 24, reviewer: 296, break: 24 }
  for (const m of ROOMS) {
    const x = signs[m.id] as number
    const w = measureText(ROOM_TITLES[m.id].toUpperCase(), SIGN_FONT.font, SIGN_FONT.size).width
    expect(x + w <= m.x + m.w).toBe(true)
    for (const p of PLACED) {
      if (p.room !== m.id || p.layer !== 'wall') continue
      const hit = x < p.x + p.w && p.x < x + w && m.y + 8 < p.y + p.h && p.y < m.y + 8 + 10
      expect(hit).toBe(false)
    }
  }
})

test('plain rects compact into one path per colour run, keeping paint order', () => {
  const a = '<rect x="1" y="2" width="3" height="4" fill="#111"/>'
  const b = '<rect x="5" y="6" width="7" height="8" fill="#111"/>'
  const c = '<rect x="0" y="0" width="1" height="1" fill="#222"/>'
  expect(compactRects(a + b + c + '<g/>' + a)).toBe(
    '<path fill="#111" d="M1 2h3v4h-3zM5 6h7v8h-7z"/><path fill="#222" d="M0 0h1v1h-1z"/><g/><path fill="#111" d="M1 2h3v4h-3z"/>',
  )
  expect(compactRects('<rect x="1" y="2" width="3" height="4" fill="#111" opacity="0"/>')).toBe('<rect x="1" y="2" width="3" height="4" fill="#111" opacity="0"/>')
})
