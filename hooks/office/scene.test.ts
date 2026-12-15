import { expect, test } from 'claude-code/testing'

import { FLOOR_H, FLOOR_W, ROOMS, PLACED, STATIONS } from './map'
import { measureText } from './pixeltext'
import { ROOM_TITLES } from './props/index'
import { FLICKER_SECONDS, IDLE_SEATS, SIGN_FONT, compactRects, floorFrames, floorSvg, litScreens, shareBodies, wallNotes } from './scene'
import { sayWidth } from './bubbles'
import { spriteDefs, spriteMap } from './sprites/index'
import { STEP_PX, STEP_SECONDS, SPEED, buildTrack, clipTrack, cycleDef, framesOfCycle, planMoves, positionAt, settle, spansIn, trackEnd } from './anim'
import type { Span } from './anim'
import type { Person } from './people'
import type { Item, Status } from '../../types'
import { NOTE_FILL } from './whiteboard'
import { idleErrands } from './idle'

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
  // the seated builder is in the picture too, hidden until the walk ends, so they sit behind the desk and the chair back; the walker leaves then
  expect(solo.includes('#sp-builder-back"')).toBe(true)
  expect(solo.includes('<g opacity="0"><animate attributeName="opacity" values="0;1"')).toBe(true)
  expect(solo.includes('<animate attributeName="opacity" values="1;0" keyTimes="0;1" calcMode="discrete" dur="0.01s"')).toBe(true)
  // the app's frame runs animate and animateTransform; a set element did not show up there, so none is used
  expect(solo.includes('<set ')).toBe(false)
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

const SIX = ['builder', 'researcher', 'marketer', 'designer', 'writer', 'analyst'] as const
const sixWalk = () => {
  const plan = planMoves({ items: [], people: [] }, { items: [], people: [] }, 0)
  const tracks = SIX.map((role, i) => buildTrack(`idle:${role}`, role, 0, `desk.${i}`, [{ station: 'inbox', carry: true }, { station: 'break.0', pause: 3 }, { station: `desk.${i}` }], 'back'))
  return { seats: plan.seats, tracks }
}


const strip = (svg: string) => svg.replace(/ begin="[^"]*"/g, '')
test('six simultaneous walks fit the image budget at the start, during motion and at rest', () => {
  const floor = sixWalk()
  const end = Math.max(...floor.tracks.map(trackEnd))
  for (const clock of [0, 1, end]) {
    const images = floorFrames({ ...floor, clock })
    expect(images.some(svg => svg.includes('id="wc-builder-'))).toBe(clock < end)
    for (const svg of images) {
      expect(svg.length).toBeLessThan(131072)
      expect(/NaN|undefined|visibility/.test(svg)).toBe(false)
    }
  }
})

test('the leg frame advances by distance walked: one frame per STEP_PX at SPEED', () => {
  expect(Math.abs(STEP_SECONDS * SPEED - STEP_PX) < 1e-9).toBe(true)
  const cycle = cycleDef('builder', 'S', 0)
  expect(cycle.includes(`dur="${STEP_SECONDS * 4}s"`)).toBe(true)
  expect((cycle.match(/<use /g) ?? []).length).toBe(4)
  expect(cycle.includes('keyTimes="0;0.25;0.5"')).toBe(true)
  // a walk of N pixels shows N / STEP_PX frames, whatever the speed of the pane
  const t = buildTrack('x', 'builder', 0, 'desk.0', [{ station: 'inbox' }], 'back')
  for (const s of t.spans) {
    if (s.look.startsWith('p:')) continue
    const px = Math.abs(s.b.x - s.a.x) + Math.abs(s.b.y - s.a.y)
    expect(Math.abs((s.t1 - s.t0) / STEP_SECONDS - px / STEP_PX) < 1e-9).toBe(true)
  }
})

test('a redraw at the same clock is the same markup, and at a later clock only the animation phases move', () => {
  const { seats, tracks } = sixWalk()
  expect(floorSvg({ clock: 2.5, seats, tracks })).toBe(floorSvg({ clock: 2.5, seats, tracks }))
  const one = planMoves({ items: [], people: [] }, { items: [], people: [] }, 0)
  const solo = [tracks[0] as (typeof tracks)[number]]
  const a = floorSvg({ clock: 1, seats: one.seats, tracks: solo })
  const b = floorSvg({ clock: 1.5, seats: one.seats, tracks: solo })
  expect(a).not.toBe(b)
  // one walker is drawn whole, so nothing but begin times differ between redraws
  expect(strip(a)).toBe(strip(b))
  // the walk keeps its place on the pane clock: its begin moves back by exactly what the clock moved on
  const begin = (svg: string) => Number(/<animateTransform[^>]* begin="(-?[\d.]+)s"/.exec(svg)?.[1])
  expect(Math.abs(begin(a) - begin(b) - 0.5) < 1e-9).toBe(true)
})

test('the flicker and the idle loops resume from a fractional clock, not only whole seconds', () => {
  expect(floorSvg({ clock: 4.5 }).includes('begin="-4.5s"')).toBe(true)
  expect(floorSvg({ clock: 4.5 + FLICKER_SECONDS }).includes('begin="-4.5s"')).toBe(true)
})

test('a crowded scene clips each walk to what is coming up, and the clip starts where the walker is', () => {
  const { tracks } = sixWalk()
  const t = tracks[2] as (typeof tracks)[number]
  const win = [1, 1.75] as const
  const c = clipTrack(t, win)
  expect(c.spans.length < t.spans.length).toBe(true)
  expect(c.start).toBe(1)
  expect(c.dur > 0.75).toBe(true)
  const at = positionAt(t, 1)
  expect(Math.abs((c.spans[0] as Span).a.x - at.x) < 1e-9 && Math.abs((c.spans[0] as Span).a.y - at.y) < 1e-9).toBe(true)
  // clipped or not, the person is in the same place a moment later
  const later = positionAt(c, 1.5)
  const was = positionAt(t, 1.5)
  expect(Math.abs(later.x - was.x) + Math.abs(later.y - was.y) < 1e-6).toBe(true)
  // a walk that reaches its end inside the window is whole
  expect(clipTrack(t, [0, 1000])).toBe(t)
  // brief stretches take the look of the walk around them, and times and places never change
  const s = settle(t.spans)
  expect(s.length).toBe(t.spans.length)
  expect(s.every((x, i) => x.t0 === (t.spans[i] as Span).t0 && x.t1 === (t.spans[i] as Span).t1)).toBe(true)
  expect(spansIn(t).length).toBe(t.spans.length)
})

/** The pixels a symbol paints, in paint order, with `<use>` of another symbol drawn first as it is in the markup. */
const raster = (defs: string, id: string): string[] => {
  const grid = Array<string>(24 * 32).fill('')
  const paint = (sym: string) => {
    const body = new RegExp(`<symbol id="${id0(sym)}"[^>]*>(.*?)</symbol>`).exec(defs)?.[1] ?? ''
    for (const m of body.matchAll(/<use href="#([^"]+)"\/>|<path fill="([^"]*)" d="([^"]*)"\/>/g)) {
      if (m[1]) paint(m[1])
      else
        for (const sub of (m[3] as string).match(/M[^M]*/g) ?? []) {
          const q = /^M(\d+) (\d+)h(\d+)v(\d+)/.exec(sub) as RegExpExecArray
          const [x, y, w, h] = [Number(q[1]), Number(q[2]), Number(q[3]), Number(q[4])]
          for (let j = y; j < y + h; j++) for (let k = x; k < x + w; k++) grid[j * 24 + k] = m[2] as string
        }
    }
  }
  const id0 = (x: string) => x
  paint(id)
  return grid
}

test('sharing the body of a walk draws every frame pixel for pixel as before, and smaller', () => {
  let before = 0
  let after = 0
  for (const role of ['builder', 'researcher', 'marketer', 'designer', 'writer', 'analyst'] as const)
    for (const kind of ['walk', 'carry'])
      for (const d of 'FSB') {
        const frames = [0, 1, 2, 3].map(n => `${kind}${d}${n}`) as never[]
        const plain = spriteDefs([role], frames)
        const shared = shareBodies(plain)
        before += plain.length
        after += shared.length
        for (const f of frames) expect(raster(shared, `sp-${role}-${f}`)).toEqual(raster(plain, `sp-${role}-${f}`))
        for (const f of frames) expect(raster(shared, `sp-${role}-${f}`)).toEqual(raster(plain, `sp-${role}-${f}`))
      }
  expect(after < before * 0.8).toBe(true)
})

test('walking sprites glide and the light flickers', () => {
  const t = buildTrack('x', 'builder', 0, 'desk.0', [{ station: 'inbox' }], 'back')
  const svg = floorSvg({ clock: 0, seats: IDLE_SEATS, tracks: [t] })
  expect(svg).toContain('type="translate" values=')
  expect(svg).toContain(`dur="${FLICKER_SECONDS}s"`)
})

test('the wall whiteboard shows one sticky note per plan item, by status, with a red corner on reworked ones', () => {
  const item = (id: string, status: Status, rework = 0) => ({ id, title: id, goal: id, files: [], deps: [], tier: 'sonnet', size: 'S', check: '', status, rework, notes: '' }) as Item
  const notes = [item('A', 'todo'), item('B', 'doing', 1), item('C', 'doing'), item('D', 'done')]
  const wall = wallNotes(notes, 0, 0)
  expect(wall.split(NOTE_FILL.doing).length - 1).toBe(2)
  expect(wall.split(NOTE_FILL.todo).length - 1).toBe(1)
  expect(wall.split('#C0392B').length - 1).toBe(1)
  expect(floorSvg({ notes })).toContain(NOTE_FILL.done)
  expect(floorSvg()).not.toContain(NOTE_FILL.done)
})

const CROWD_LINES = ['< reading SPEC.md', '$ running tests', '> editing scene.ts', 'awaiting review', 'done ✓', '? finding sayOf', '@ github.com', '! needs you']

/** Everyone at work at their desks (screens lit), walking in, every one of them talking, and every one named. */
function crowd() {
  const people: Person[] = [{ id: 'head', name: '', role: 'head', activity: 'bash' }]
  const roles = ['builder', 'researcher', 'marketer', 'designer', 'writer', 'analyst', 'manager'] as const
  const items = roles.map((role, i) => ({ id: `I${i}`, title: '', goal: '', files: [], deps: [], tier: 'sonnet', size: 'S', check: '', status: 'doing', rework: 0, notes: '', role, owner: `a${i}`, ownerKind: 'agent' }) as Item)
  roles.forEach((role, i) => people.push({ id: `agent:a${i}`, name: '', role, activity: 'edit', itemId: `I${i}`, agentId: `a${i}` }))
  people.push({ id: 'agent:x', name: '', role: 'reviewer', activity: 'read', agentId: 'x' })
  const plan = planMoves({ items: [], people: [] }, { items, people }, 0)
  const seats = plan.seats.map(s => (s.station.startsWith('desk.') ? { ...s, loop: 'type' as const } : s))
  const ids = [...new Set([...seats.map(s => s.id), ...plan.tracks.map(t => t.id)])]
  const say = new Map(ids.map((id, i) => [id, CROWD_LINES[i % CROWD_LINES.length] as string]))
  const names = new Map(ids.map(id => [id, 'Builder 2']))
  return { seats, tracks: plan.tracks, say, names }
}

test('a desk screen is lit with moving lines while its owner works, dark otherwise', () => {
  const quiet = floorSvg()
  expect(quiet.includes('id="pr-work.crtOff"')).toBe(true)
  expect(quiet.includes('href="#pr-work.crt"')).toBe(false)
  expect(quiet.includes('id="crt-run"')).toBe(false)
  const seats = IDLE_SEATS.map(s => (s.station === 'desk.2' ? { ...s, loop: 'type' as const } : s))
  expect([...litScreens(seats)].join()).toBe('crt.2')
  const busy = floorSvg({ seats })
  expect((busy.match(/href="#pr-work\.crt"/g) ?? []).length).toBe(1)
  expect((busy.match(/href="#crt-run"/g) ?? []).length).toBe(1)
  expect(busy.includes('<g id="crt-run">')).toBe(true)
})

test('a seated person gets a plate and a bubble that replaces their icon bubble; neighbours lift clear', () => {
  const seats = IDLE_SEATS.map(s => (s.station === 'desk.0' ? { ...s, bubble: 'edit' as const } : s))
  const plain = floorSvg({ seats })
  const say = new Map([['idle:builder', '> editing scene.ts']])
  const talking = floorSvg({ seats, say })
  const named = floorSvg({ seats, say, names: new Map([['idle:builder', 'Builder 1']]) })
  expect(talking.length > plain.length).toBe(true)
  expect(named.length > talking.length).toBe(true)
  // a person with nothing to say and no name adds nothing
  expect(floorSvg({ seats, say: new Map([['nobody', 'x']]) })).toBe(plain)
  expect(sayWidth('> editing scene.ts') > 60).toBe(true)
})

test('a walker carries their bubble along in the walk group', () => {
  const { seats, tracks } = crowd()
  const t = tracks[0]
  if (!t) throw new Error('no walk')
  const without = floorSvg({ clock: 1, seats, tracks })
  const withLine = floorSvg({ clock: 1, seats, tracks, say: new Map([[t.id, '$ running tests']]) })
  expect(withLine.length > without.length).toBe(true)
  expect(/NaN|undefined/.test(withLine)).toBe(false)
})

test('with everyone talking, named and walking in, every frame stays under budget', () => {
  const c = crowd()
  for (const clock of [0, 1, 3, 1000]) {
    const frames = floorFrames({ clock, ...c })
    const largest = Math.max(...frames.map(f => f.length))
    expect(largest < 131072).toBe(true)
    for (const f of frames) expect(/NaN|undefined/.test(f)).toBe(false)
  }
})

test('a picked person gets one reused arrow, seated or walking', () => {
  const { seats, tracks } = crowd()
  const t = tracks[0]
  if (!t) throw new Error('no walk')
  const plain = floorSvg({ clock: 1, seats, tracks })
  expect(plain.includes('id="pick"')).toBe(false)
  const walker = floorSvg({ clock: 1, seats, tracks, selected: t.id })
  // the walk carries one; the seat's own (shown when the walk ends) is the other
  expect(walker.split('href="#pick"').length).toBe(3)
  const seated = seats.find(s => !tracks.some(k => k.id === s.id))
  if (!seated) throw new Error('no seat')
  const sit = floorSvg({ clock: 1, seats, tracks, selected: seated.id })
  expect(sit.split('href="#pick"').length).toBe(2)
  expect(/NaN|undefined/.test(walker + sit)).toBe(false)
  expect(floorSvg({ seats, selected: 'nobody' }).split('href="#pick"').length).toBe(1)
})

test('a walk that starts later leaves the person seated until it begins, and idle errands fit the image budget', () => {
  const later = buildTrack('idle:builder', 'builder', 20, 'desk.0', [{ station: 'coffee.0', pause: 5 }, { station: 'desk.0' }], 'back')
  const svg = floorSvg({ clock: 10, tracks: [later] })
  // the walker is hidden until 10 s from now, and the seat is hidden then (not before)
  expect(svg.includes('<g opacity="0" transform=')).toBe(true)
  expect(svg.includes('values="1;0" keyTimes="0;1" calcMode="discrete" dur="0.01s" begin="10s"')).toBe(true)
  for (let t = 0; t <= 60; t += 2) {
    const tracks = idleErrands(IDLE_SEATS, [], t)
    for (const f of floorFrames({ clock: t, seats: IDLE_SEATS, tracks })) expect(f.length < 131072).toBe(true)
  }
})

test('walk frames 0 and 2 swap legs across every direction and role, and stay distinct at 2-frame detail and after body sharing', () => {
  const legSlice = (rows: string[]) => rows.slice(26)
  const roles = ['head', 'manager', 'researcher', 'marketer', 'designer', 'builder', 'analyst', 'writer', 'reviewer'] as const
  for (const role of roles) {
    for (const c of ['S', 'B', 'F', 'cS', 'cB', 'cF']) {
      const f4 = framesOfCycle(c, 4)
      const f2 = framesOfCycle(c, 2)
      expect(f2).toEqual([f4[0]!, f4[2]!])
      const m0 = legSlice(spriteMap(role, f2[0]!))
      const m2 = legSlice(spriteMap(role, f2[1]!))
      expect(m0).not.toEqual(m2)
      if (c.endsWith('S')) {
        // Side contact strides swap front/back ground contact (y=30 shoe pixels shift from front half to back half)
        const row30_0 = spriteMap(role, f2[0]!)[30]!
        const row30_2 = spriteMap(role, f2[1]!)[30]!
        expect(row30_0.slice(12).includes('k')).toBe(true)
        expect(row30_0.slice(0, 12).includes('k')).toBe(false)
        expect(row30_2.slice(0, 12).includes('k')).toBe(true)
        expect(row30_2.slice(12).includes('k')).toBe(false)
      } else {
        // Front/back strides lift opposite feet (left vs right at y=30)
        const row30_0 = spriteMap(role, f2[0]!)[30]!
        const row30_2 = spriteMap(role, f2[1]!)[30]!
        expect(row30_0.slice(0, 12).includes('k')).toBe(true)
        expect(row30_0.slice(12).includes('k')).toBe(false)
        expect(row30_2.slice(12).includes('k')).toBe(true)
        expect(row30_2.slice(0, 12).includes('k')).toBe(false)
      }
      // 2-frame shareBodies preserves every differing leg pixel
      const plain = spriteDefs([role], [...f2])
      const shared = shareBodies(plain)
      const r0 = raster(shared, `sp-${role}-${f2[0]}`)
      const r2 = raster(shared, `sp-${role}-${f2[1]}`)
      expect(r0).toEqual(raster(plain, `sp-${role}-${f2[0]}`))
      expect(r2).toEqual(raster(plain, `sp-${role}-${f2[1]}`))
      expect(r0.slice(26 * 24)).not.toEqual(r2.slice(26 * 24))
    }
  }
})
