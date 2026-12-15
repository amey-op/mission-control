// Body: draws one frame of one character into an indexed 24x32 map, for the three-quarter top-down camera.
// Layers, back to front: legs, torso (outfit), arms, head, hair, face extras, props, raised arm; then the
// automatic outline. Light comes from the top left, so shades sit on the right and underneath.
// Every pose is a small table entry (POSES), so frames stay consistent across the nine characters.

import type { Look } from '../../../theme/cast'
import { Grid } from './engine'
import { HAIR } from './hair'

export type View = 'front' | 'side' | 'back'
type Arm = 'down' | 'fwd' | 'bwd' | 'type' | 'typeUp' | 'point' | 'up' | 'carry' | 'tuck'
type Legs = 'stand' | 'liftL' | 'liftR' | 'seat' | 'strideA' | 'strideB' | 'passA' | 'passB'
type Pose = { view: View; dy: number; armL: Arm; armR: Arm; legs: Legs; folder?: boolean }

const walkF = (folder: boolean, b: boolean): Pose[] => [
  { view: b ? 'back' : 'front', dy: 0, armL: folder ? (b ? 'tuck' : 'carry') : 'bwd', armR: folder ? (b ? 'tuck' : 'carry') : 'fwd', legs: 'liftR', folder },
  { view: b ? 'back' : 'front', dy: 0, armL: folder ? (b ? 'tuck' : 'carry') : 'down', armR: folder ? (b ? 'tuck' : 'carry') : 'down', legs: 'stand', folder },
  { view: b ? 'back' : 'front', dy: 0, armL: folder ? (b ? 'tuck' : 'carry') : 'fwd', armR: folder ? (b ? 'tuck' : 'carry') : 'bwd', legs: 'liftL', folder },
  { view: b ? 'back' : 'front', dy: 0, armL: folder ? (b ? 'tuck' : 'carry') : 'down', armR: folder ? (b ? 'tuck' : 'carry') : 'down', legs: 'stand', folder },
]
const walkS = (folder: boolean): Pose[] => [
  { view: 'side', dy: 0, armL: 'down', armR: folder ? 'carry' : 'bwd', legs: 'strideA', folder },
  { view: 'side', dy: 0, armL: 'down', armR: folder ? 'carry' : 'down', legs: 'passA', folder },
  { view: 'side', dy: 0, armL: 'down', armR: folder ? 'carry' : 'fwd', legs: 'strideB', folder },
  { view: 'side', dy: 0, armL: 'down', armR: folder ? 'carry' : 'down', legs: 'passB', folder },
]
const [wf0, wf1, wf2, wf3] = walkF(false, false) as [Pose, Pose, Pose, Pose]
const [wb0, wb1, wb2, wb3] = walkF(false, true) as [Pose, Pose, Pose, Pose]
const [ws0, ws1, ws2, ws3] = walkS(false) as [Pose, Pose, Pose, Pose]
const [cf0, cf1, cf2, cf3] = walkF(true, false) as [Pose, Pose, Pose, Pose]
const [cs0, cs1, cs2, cs3] = walkS(true) as [Pose, Pose, Pose, Pose]
const [cb0, cb1, cb2, cb3] = walkF(true, true) as [Pose, Pose, Pose, Pose]

/** Every frame, in sheet order. Side frames face right; mirror with use(..., flip) for left. */
export const POSES = {
  front: { view: 'front', dy: 0, armL: 'down', armR: 'down', legs: 'stand' },
  side: { view: 'side', dy: 0, armL: 'down', armR: 'down', legs: 'stand' },
  back: { view: 'back', dy: 0, armL: 'down', armR: 'down', legs: 'stand' },
  walkF0: wf0, walkF1: wf1, walkF2: wf2, walkF3: wf3,
  walkS0: ws0, walkS1: ws1, walkS2: ws2, walkS3: ws3,
  walkB0: wb0, walkB1: wb1, walkB2: wb2, walkB3: wb3,
  type0: { view: 'front', dy: 2, armL: 'typeUp', armR: 'type', legs: 'seat' },
  type1: { view: 'front', dy: 2, armL: 'type', armR: 'typeUp', legs: 'seat' },
  point: { view: 'front', dy: 0, armL: 'down', armR: 'point', legs: 'stand' },
  carryF0: cf0, carryF1: cf1, carryF2: cf2, carryF3: cf3,
  carryS0: cs0, carryS1: cs1, carryS2: cs2, carryS3: cs3,
  carryB0: cb0, carryB1: cb1, carryB2: cb2, carryB3: cb3,
  alert: { view: 'front', dy: 0, armL: 'down', armR: 'up', legs: 'stand' },
} satisfies Record<string, Pose>

export type Frame = keyof typeof POSES
export const FRAMES = Object.keys(POSES) as Frame[]

// ---------- head ----------
const FRONT_HEAD: [number, number, number][] = [
  [3, 8, 15], [4, 7, 16], [5, 6, 17], [6, 6, 17], [7, 6, 17], [8, 6, 17], [9, 6, 17], [10, 6, 17], [11, 6, 17], [12, 7, 16], [13, 8, 15],
]
const SIDE_HEAD: [number, number, number][] = [
  [3, 9, 14], [4, 8, 15], [5, 7, 16], [6, 7, 16], [7, 7, 16], [8, 7, 16], [9, 7, 16], [10, 7, 16], [11, 7, 16], [12, 8, 16], [13, 9, 15],
]
const inHead = (rows: [number, number, number][], x: number, y: number) => rows.some(([ry, a, b]) => ry === y && x >= a && x <= b)

function headFront(g: Grid, dy: number, back: boolean) {
  for (const [y, a, b] of FRONT_HEAD) g.run(y + dy, a, b, 's')
  g.px(5, 9 + dy, 's').px(5, 10 + dy, 'S').px(18, 9 + dy, 's').px(18, 10 + dy, 'S')
  g.run(13 + dy, 8, 15, 'S')
  if (back) return
  for (let y = 6; y <= 11; y++) g.px(17, y + dy, 'S')
  g.px(16, 12 + dy, 'S')
  g.rect(9, 9 + dy, 1, 2, 'e').rect(14, 9 + dy, 1, 2, 'e')
  g.px(8, 11 + dy, 'm').px(15, 11 + dy, 'm')
  g.run(12 + dy, 11, 12, 'm')
}

function headSide(g: Grid, dy: number) {
  for (const [y, a, b] of SIDE_HEAD) g.run(y + dy, a, b, 's')
  g.px(17, 10 + dy, 's').px(17, 11 + dy, 'S')
  g.run(13 + dy, 9, 15, 'S')
  g.rect(14, 9 + dy, 1, 2, 'e')
  g.px(13, 11 + dy, 'm').px(16, 12 + dy, 'm')
}

function earSide(g: Grid, dy: number) {
  g.px(10, 9 + dy, 'S').px(10, 10 + dy, 'S').px(11, 10 + dy, 's').px(11, 9 + dy, 's')
}

// ---------- hair ----------
function hairFront(g: Grid, look: Look, dy: number) {
  g.stamp(HAIR[look.hair].front, 0, dy)
}

function hairBack(g: Grid, look: Look, dy: number) {
  // silhouette: the front template (parting included) plus the skull down to the style's length;
  // long hair falls over the upper back, narrowing toward the ends
  const h = HAIR[look.hair]
  const t = new Grid().stamp(h.front)
  const set = new Set<string>()
  for (let y = 0; y < 32; y++)
    for (let x = 0; x < 24; x++) if (t.get(x, y) !== '.' || (inHead(FRONT_HEAD, x, y) && y <= h.len)) set.add(`${x},${y}`)
  if (h.long) for (let y = 13; y <= h.len; y++) for (let x = 6 + (y === h.len ? 1 : 0); x <= 17 - (y === h.len ? 1 : 0); x++) set.add(`${x},${y}`)
  let top = 32
  for (const p of set) top = Math.min(top, Number(p.split(',')[1]))
  for (const p of set) {
    const [x, y] = p.split(',').map(Number) as [number, number]
    const n = (x * 3 + y * 5) % 7
    let k = 'h'
    if (!set.has(`${x + 1},${y}`) || !set.has(`${x},${y + 1}`)) k = 'j'
    else if ((y === top + 1 && x >= 8 && x <= 12) || (y === top + 2 && x >= 7 && x <= 9)) k = 'H'
    else if (h.curly) k = n === 0 ? 'j' : n === 3 && y < 9 ? 'H' : 'h'
    else if (h.long && y > 7 && (x === 8 || x === 12 || x === 15) && y < h.len) k = 'j'
    else if (!h.long && y > 5 && y < 10 && (x === 9 || x === 14)) k = 'j'
    g.px(x, y + dy, k)
  }
  if (!h.long) g.px(5, 9 + dy, 's').px(5, 10 + dy, 'S').px(18, 9 + dy, 's').px(18, 10 + dy, 'S')
}

function hairSide(g: Grid, look: Look, dy: number) {
  const h = HAIR[look.hair]
  const top = h.front.findIndex((r) => r !== null)
  const set = new Set<string>()
  const add = (x: number, y: number) => set.add(`${x},${y}`)
  for (const [y, a, b] of SIDE_HEAD)
    for (let x = a; x <= b; x++) {
      if (y < top + 1) continue
      if (y <= h.fringe || (x <= 10 && y <= h.len)) add(x, y)
    }
  if (h.temples) for (let y = h.fringe + 1; y <= 8; y++) add(11, y)
  if (h.long) for (let y = 12; y <= h.len; y++) for (let x = 6; x <= 11; x++) add(x, y)
  if (h.bangs) for (let y = h.fringe - 2; y <= h.fringe; y++) add(17, y)
  if (h.volume || h.curly) {
    for (const p of [...set]) {
      const [x, y] = p.split(',').map(Number) as [number, number]
      const up = !inHead(SIDE_HEAD, x, y - 1) && !set.has(`${x},${y - 1}`)
      const left = !inHead(SIDE_HEAD, x - 1, y) && !set.has(`${x - 1},${y}`)
      if (up && x < 16) add(x, y - 1)
      if (left && y <= h.len) add(x - 1, y)
    }
  }
  let minY = 32
  for (const p of set) minY = Math.min(minY, Number(p.split(',')[1]))
  for (const p of set) {
    const [x, y] = p.split(',').map(Number) as [number, number]
    let k = 'h'
    if (!set.has(`${x},${y + 1}`) && !inHead(SIDE_HEAD, x, y + 1)) k = 'j'
    else if (!set.has(`${x - 1},${y}`) && y > minY + 2) k = 'j'
    else if (h.curly && (x * 3 + y * 5) % 7 === 0) k = 'j'
    else if (h.curly && (x * 3 + y * 5) % 7 === 3 && y < 9) k = 'H'
    else if (y === minY + 1 && x >= 9 && x <= 14) k = 'H'
    if (h.temples && x === 11 && y > h.fringe && y <= 7) k = 'i'
    g.px(x, y + dy, k)
  }
}

// ---------- face extras ----------
function extrasFront(g: Grid, look: Look, dy: number) {
  if (look.beard) {
    for (let y = 8; y <= 10; y++) g.px(6, y + dy, 'd').px(17, y + dy, 'd')
    g.run(11 + dy, 6, 8, 'd').run(11 + dy, 15, 17, 'd').run(11 + dy, 10, 13, 'd')
    g.run(12 + dy, 7, 16, 'd').run(12 + dy, 11, 12, 'm')
    g.run(13 + dy, 8, 15, 'd').run(14 + dy, 9, 14, 'd')
    g.px(16, 12 + dy, 'D').px(15, 13 + dy, 'D')
  }
  if (look.mustache) g.run(11 + dy, 10, 13, 'd').px(13, 11 + dy, 'D')
  if (look.glasses) {
    for (const x0 of [8, 13]) {
      g.run(8 + dy, x0, x0 + 2, 'l').run(11 + dy, x0, x0 + 2, 'l')
      g.px(x0, 9 + dy, 'l').px(x0, 10 + dy, 'l').px(x0 + 2, 9 + dy, 'l').px(x0 + 2, 10 + dy, 'l')
      g.px(x0 + 2, 9 + dy, 'w')
    }
    g.run(9 + dy, 11, 12, 'l')
  }
}

function extrasSide(g: Grid, look: Look, dy: number) {
  if (look.beard) {
    for (let y = 8; y <= 10; y++) g.px(12, y + dy, 'd')
    g.run(11 + dy, 12, 13, 'd').run(11 + dy, 15, 16, 'd').run(12 + dy, 11, 16, 'd').run(13 + dy, 10, 15, 'd').run(14 + dy, 11, 14, 'd')
    g.px(16, 12 + dy, 'm').px(13, 13 + dy, 'D')
  }
  if (look.mustache) g.run(11 + dy, 16, 17, 'd')
  if (look.glasses) {
    g.run(8 + dy, 13, 15, 'l').run(11 + dy, 13, 15, 'l')
    g.px(13, 9 + dy, 'l').px(13, 10 + dy, 'l').px(15, 9 + dy, 'l').px(15, 10 + dy, 'w')
    g.run(9 + dy, 11, 12, 'l')
  }
}

function extrasBack(g: Grid, look: Look, dy: number) {
  if (look.beard) g.px(6, 11 + dy, 'd').px(17, 11 + dy, 'd').px(7, 12 + dy, 'd').px(16, 12 + dy, 'd')
  if (look.glasses) g.px(6, 9 + dy, 'l').px(17, 9 + dy, 'l')
}

// ---------- torso ----------
const sleeveKey = (look: Look) => (look.outfit === 'suspenders' ? 'b' : 'a')
const sleeveShade = (look: Look) => (look.outfit === 'suspenders' ? 'B' : 'A')
const cuffed = (look: Look) => look.outfit === 'suit' || look.outfit === 'coat'

function torsoFront(g: Grid, look: Look, dy: number, back: boolean) {
  const st = look.stocky ? 1 : 0
  const L = 7 - st
  const R = 16 + st
  const bottom = look.outfit === 'coat' ? 26 : look.skirt ? 21 : 23
  const main = look.outfit === 'suspenders' ? 'b' : 'a'
  const shade = look.outfit === 'suspenders' ? 'B' : 'A'
  g.run(14 + dy, 10, 13, 'S')
  g.rect(L, 15 + dy, R - L + 1, bottom - 14, main)
  for (let y = 16; y <= bottom; y++) g.px(R, y + dy, shade)
  for (let y = 17; y <= bottom; y++) g.px(L, y + dy, shade)
  if (look.skirt) {
    g.run(22 + dy, L, R, 'r').run(23 + dy, L, R, 'r').run(24 + dy, L - 1, R + 1, 'r').run(25 + dy, L - 1, R + 1, 'R')
    for (let y = 22; y <= 24; y++) g.px(R + (y >= 24 ? 1 : 0), y + dy, 'R')
    g.run(21 + dy, L, R, shade)
  }
  const o = look.outfit
  if (back) {
    if (o === 'suit' || o === 'coat') {
      g.run(15 + dy, 10, 13, 'b')
      for (let y = bottom - 2; y <= bottom; y++) g.px(11, y + dy, 'q')
      g.run(bottom + dy, L, R, shade)
      g.px(9, 15 + dy, 'G').px(14, 15 + dy, 'G')
    } else if (o === 'suspenders') {
      for (let y = 15; y <= 18; y++) g.px(10, y + dy, 'a').px(13, y + dy, 'a')
      for (let y = 19; y <= 23; y++) g.run(y + dy, 11, 12, 'a')
      g.run(23 + dy, L, R, 'p')
      g.px(9, 15 + dy, 'G').px(14, 15 + dy, 'G')
    } else if (o === 'turtleneck' || o === 'highneck') {
      g.run(14 + dy, 9, 14, o === 'highneck' ? 'b' : 'a')
      g.px(9, 15 + dy, 'G').px(14, 15 + dy, 'G')
    } else if (o === 'dress') {
      g.run(15 + dy, 9, 14, 'b')
    }
    return
  }
  if (o === 'suit' || o === 'coat') {
    g.run(15 + dy, 9, 14, 'b').run(16 + dy, 10, 13, 'b').run(17 + dy, 10, 13, 'b')
    g.px(14, 15 + dy, 'B').px(13, 16 + dy, 'B').px(13, 17 + dy, 'B')
    g.px(9, 16 + dy, 'L').px(9, 17 + dy, 'L').px(10, 18 + dy, 'L')
    g.px(14, 16 + dy, 'q').px(14, 17 + dy, 'q').px(13, 18 + dy, 'q')
    tie(g, look, dy, 15)
    if (o === 'coat') {
      for (let y = 21; y <= 26; y++) g.px(11, y + dy, 'q').px(12, y + dy, 'L')
      g.run(24 + dy, 8, 9, 'A').run(24 + dy, 14, 15, 'A')
      g.run(26 + dy, L, R, 'A')
    } else {
      g.px(12, 22 + dy, 'q')
      g.run(23 + dy, L + 1, R, 'A')
    }
    badge(g, dy, 14, 19)
  } else if (o === 'suspenders') {
    g.run(15 + dy, 9, 14, 'b').px(10, 15 + dy, 'B').px(13, 15 + dy, 'B')
    for (let y = 15; y <= 22; y++) g.px(9, y + dy, 'a').px(14, y + dy, 'a')
    tie(g, look, dy, 15)
    g.run(23 + dy, L, R, 'p').px(R, 23 + dy, 'P')
    for (let y = 16; y <= 18; y++) g.px(8, y + dy, 'G')
    g.rect(7, 19 + dy, 2, 2, 'g').px(7, 19 + dy, 'w')
  } else if (o === 'turtleneck') {
    g.run(14 + dy, 9, 14, 'a').run(14 + dy, 10, 12, 'L').run(15 + dy, 9, 14, 'A')
    badge(g, dy, 14, 18)
  } else if (o === 'highneck') {
    g.run(14 + dy, 9, 14, 'b').run(15 + dy, 10, 13, 'b')
    g.px(L - 1, 15 + dy, 'a').px(R + 1, 15 + dy, 'a')
    for (let y = 16; y <= 20; y++) g.px(11, y + dy, 'q')
    g.px(12, 17 + dy, 't').px(12, 19 + dy, 't')
    g.px(9, 16 + dy, 'L').px(9, 17 + dy, 'L')
  } else if (o === 'dress') {
    g.run(15 + dy, 8, 15, 'b').run(16 + dy, 8, 10, 'b').run(16 + dy, 13, 15, 'b')
    g.px(15, 15 + dy, 'B').px(15, 16 + dy, 'B').px(10, 16 + dy, 'B')
    g.run(16 + dy, 11, 12, 'q')
    g.px(9, 18 + dy, 'L').px(9, 19 + dy, 'L')
  }
}

function tie(g: Grid, look: Look, dy: number, y0: number) {
  if (look.tie === 'none') return
  g.run(y0 + dy, 11, 12, 't')
  for (let y = y0 + 1; y <= y0 + 5; y++) g.run(y + dy, 11, 12, 't')
  g.px(11, y0 + 6 + dy, 't')
  if (look.tie === 'striped') g.px(11, y0 + 2 + dy, 'T').px(12, y0 + 3 + dy, 'T').px(11, y0 + 4 + dy, 'T').px(12, y0 + 5 + dy, 'T')
  else if (look.tie === 'diamond') g.px(12, y0 + 2 + dy, 'T').px(11, y0 + 4 + dy, 'T')
  else g.px(12, y0 + 2 + dy, 'T').px(12, y0 + 4 + dy, 'T')
}

function badge(g: Grid, dy: number, x: number, y: number) {
  for (let j = 16; j < y; j++) g.px(x, j + dy, 'G')
  g.rect(x - 1, y + dy, 2, 3, 'g').px(x - 1, y + dy, 'w')
}

function torsoSide(g: Grid, look: Look, dy: number) {
  const st = look.stocky ? 1 : 0
  const o = look.outfit
  const bottom = o === 'coat' ? 26 : look.skirt ? 21 : 23
  const main = o === 'suspenders' ? 'b' : 'a'
  const shade = o === 'suspenders' ? 'B' : 'A'
  g.run(14 + dy, 10, 12, 'S')
  g.rect(8 - st, 15 + dy, 7 + st, bottom - 14, main)
  for (let y = 15; y <= bottom; y++) g.px(8 - st, y + dy, shade)
  if (look.skirt) {
    g.run(21 + dy, 8 - st, 14, shade)
    g.run(22 + dy, 8, 14, 'r').run(23 + dy, 8, 15, 'r').run(24 + dy, 7, 15, 'r').run(25 + dy, 7, 16, 'R')
    g.px(8, 22 + dy, 'R').px(8, 23 + dy, 'R').px(7, 24 + dy, 'R')
  }
  if (o === 'suit' || o === 'coat') {
    g.px(14, 15 + dy, 'b').px(14, 16 + dy, 'b').px(13, 15 + dy, 'b')
    for (let y = 17; y <= 20; y++) g.px(14, y + dy, 't')
    if (look.tie === 'striped') g.px(14, 18 + dy, 'T')
    if (look.tie === 'diamond') g.px(14, 19 + dy, 'T')
    g.px(13, 16 + dy, 'q').px(13, 17 + dy, 'q')
    g.rect(12, 19 + dy, 1, 2, 'g')
    if (o === 'coat') g.run(26 + dy, 8 - st, 14, 'A').px(14, 23 + dy, 'q').px(14, 24 + dy, 'q')
    else g.run(23 + dy, 8 - st, 14, 'A')
  } else if (o === 'suspenders') {
    for (let y = 15; y <= 22; y++) g.px(12, y + dy, 'a')
    for (let y = 16; y <= 20; y++) g.px(14, y + dy, 't')
    g.run(23 + dy, 8 - st, 14, 'p')
  } else if (o === 'turtleneck') {
    g.run(14 + dy, 10, 13, 'a').px(13, 14 + dy, 'L')
    g.rect(13, 18 + dy, 1, 2, 'g')
  } else if (o === 'highneck') {
    g.run(14 + dy, 10, 13, 'b')
    g.px(14, 17 + dy, 't').px(14, 19 + dy, 't')
  } else if (o === 'dress') {
    g.run(15 + dy, 11, 14, 'b').px(14, 16 + dy, 'b')
  }
}

// ---------- arms ----------
function armFront(g: Grid, look: Look, dy: number, side: 'L' | 'R', mode: Arm, back: boolean) {
  const st = look.stocky ? 1 : 0
  const k = sleeveKey(look)
  const ks = sleeveShade(look)
  const x = side === 'L' ? 5 - st : 17 + st
  const outer = side === 'L' ? x : x + 1
  const lit = side === 'L' ? (back ? ks : 'L') : back ? 'L' : ks
  g.px(side === 'L' ? x + 1 : x, 15 + dy, k)
  if (mode === 'down' || mode === 'fwd' || mode === 'bwd') {
    const end = 21 + (mode === 'fwd' ? 1 : mode === 'bwd' ? -1 : 0)
    g.rect(x, 16 + dy, 2, end - 15, k)
    for (let y = 16; y <= end; y++) g.px(outer, y + dy, lit)
    if (cuffed(look)) g.run(end + dy, x, x + 1, 'b')
    g.rect(x, end + 1 + dy, 2, 2, 's').px(x + 1, end + 2 + dy, 'S')
    return
  }
  if (mode === 'tuck') {
    g.rect(x, 16 + dy, 2, 5, k)
    for (let y = 16; y <= 20; y++) g.px(outer, y + dy, lit)
    g.px(side === 'L' ? x + 1 : x, 21 + dy, ks)
    return
  }
  if (mode === 'type' || mode === 'typeUp') {
    // upper arm at the side, forearm foreshortened toward the desk, hands meeting over the keyboard
    const up = mode === 'typeUp' ? 1 : 0
    const L = side === 'L'
    g.rect(x, 16 + dy, 2, 4, k)
    for (let y = 16; y <= 19; y++) g.px(outer, y + dy, lit)
    const fy = 20 - up
    const fx = L ? x + 1 : x - 1
    g.rect(fx, fy + dy, 3, 2, k).run(fy + 1 + dy, fx, fx + 2, ks)
    if (cuffed(look)) g.rect(L ? fx + 2 : fx, fy + dy, 1, 2, 'b')
    const hx = L ? fx + 3 : fx - 2
    g.rect(hx, fy + dy, 2, 2, 's').run(fy + 1 + dy, hx, hx + 1, 'S')
    return
  }
  if (mode === 'carry') {
    g.rect(x, 16 + dy, 2, 4, k)
    for (let y = 16; y <= 19; y++) g.px(outer, y + dy, lit)
    g.rect(x, 20 + dy, 2, 2, k)
    return
  }
  if (mode === 'point') {
    g.rect(x, 16 + dy, 4, 2, k).run(17 + dy, x, x + 3, ks)
    if (cuffed(look)) g.rect(x + 3, 16 + dy, 1, 2, 'b')
    g.rect(x + 4, 16 + dy, 1, 2, 's').px(x + 5, 16 + dy, 's').px(x + 4, 17 + dy, 'S')
    return
  }
  if (mode === 'up') {
    const ax = x + 1
    g.px(x, 15 + dy, k).px(x, 16 + dy, k)
    g.rect(ax, 4 + dy, 2, 12, k)
    for (let y = 4; y <= 15; y++) g.px(ax + 1, y + dy, ks)
    if (cuffed(look)) g.run(4 + dy, ax, ax + 1, 'b')
    g.rect(ax, 1 + dy, 2, 3, 's').px(ax - 1, 3 + dy, 's').px(ax + 1, 3 + dy, 'S')
  }
}

function armSide(g: Grid, look: Look, dy: number, mode: Arm) {
  const k = sleeveKey(look)
  const ks = sleeveShade(look)
  const cuff = cuffed(look) ? 'b' : k
  const seg = (pts: [number, number, number][]) => {
    for (const [y, a, b] of pts) g.run(y + dy, a, b, k).px(a, y + dy, ks)
  }
  if (mode === 'carry') {
    seg([[16, 10, 12], [17, 10, 12], [18, 10, 12], [19, 11, 13], [20, 12, 14]])
    g.rect(15, 19 + dy, 2, 2, 's').px(15, 20 + dy, 'S')
    g.run(20 + dy, 14, 14, cuff)
    return
  }
  if (mode === 'fwd') {
    seg([[16, 10, 12], [17, 10, 12], [18, 11, 13], [19, 11, 13], [20, 12, 14]])
    g.run(20 + dy, 12, 14, cuff)
    g.rect(13, 21 + dy, 2, 2, 's').px(14, 22 + dy, 'S')
    return
  }
  if (mode === 'bwd') {
    seg([[16, 10, 12], [17, 10, 12], [18, 9, 11], [19, 9, 11], [20, 8, 10]])
    g.run(20 + dy, 8, 10, cuff)
    g.rect(8, 21 + dy, 2, 2, 's').px(9, 22 + dy, 'S')
    return
  }
  seg([[16, 10, 12], [17, 10, 12], [18, 10, 12], [19, 10, 12], [20, 10, 12], [21, 10, 12]])
  g.run(21 + dy, 10, 12, cuff)
  g.rect(10, 22 + dy, 2, 2, 's').px(11, 23 + dy, 'S')
}

// ---------- legs ----------
function legsFront(g: Grid, look: Look, dy: number, mode: Legs, back: boolean) {
  const skirt = look.skirt
  const hip = 24 + dy
  if (mode === 'seat') {
    const lap = skirt ? 'r' : 'p'
    g.rect(7, hip, 10, 2, lap).run(hip + 1, 7, 16, skirt ? 'R' : 'P')
    for (const x0 of [8, 13]) {
      g.rect(x0, hip + 2, 3, 30 - hip - 2, 'p').px(x0 + 2, hip + 2, 'P').px(x0 + 2, hip + 3, 'P')
      g.run(30, x0 - (skirt ? 0 : 1), x0 + 2, 'k')
    }
    return
  }
  const liftL = mode === 'liftL' ? 1 : 0
  const liftR = mode === 'liftR' ? 1 : 0
  // trousers: hips, a crotch row, then two legs three pixels wide with a gap; skirts show tights only
  const leg = (left: boolean, lift: number) => {
    const lx = left ? 8 : 13
    const top = skirt ? 26 + dy : hip + 2
    const kk = lift ? 'P' : 'p'
    g.rect(lx, top, 3, 29 - lift - top, kk)
    if (!lift) g.rect(lx + 2, top, 1, 29 - lift - top, 'P')
    const sx = skirt ? lx : left ? 7 : 13
    const sw = skirt ? 3 : 4
    g.rect(sx, 29 - lift, sw, 2, 'k')
    if (!back) g.px(left ? sx + 1 : sx + 1, 29 - lift, 'K')
  }
  if (!skirt) g.run(hip, 8, 15, 'p').run(hip + 1, 8, 15, 'p').px(15, hip, 'P').px(15, hip + 1, 'P').run(hip + 1, 11, 12, 'P')
  leg(true, liftL)
  leg(false, liftR)
}

function legsSide(g: Grid, look: Look, dy: number, mode: Legs) {
  const skirt = look.skirt
  const hip = 24 + dy
  const top = skirt ? 26 + dy : hip
  type Seg3 = [number, number, number]
  const draw = (pts: Seg3[], k: string, shoe: Seg3[]) => {
    for (const [y, a, b] of pts) if (y >= top) g.run(y, skirt ? a : a, skirt ? Math.max(a, b - 1) : b, k)
    for (const [y, a, b] of shoe) g.run(y, a, b, 'k')
  }
  if (mode === 'strideA' || mode === 'strideB') {
    const gap: Seg3[] = hip < 24 ? [[25, 11, 13]] : []
    const gapB: Seg3[] = hip < 24 ? [[25, 9, 11]] : []
    const fwd: Seg3[] = [[hip, 11, 13], [hip + 1, 11, 13], ...gap, [26, 12, 14], [27, 12, 14], [28, 13, 15]]
    const bwd: Seg3[] = [[hip, 9, 11], [hip + 1, 9, 11], ...gapB, [26, 8, 10], [27, 8, 10], [28, 7, 9]]
    const fwdFar: Seg3[] = [[hip, 11, 13], [hip + 1, 11, 13], ...gap, [26, 12, 14], [27, 13, 15]]
    const bwdFar: Seg3[] = [[hip, 9, 11], [hip + 1, 9, 11], ...gapB, [26, 8, 10], [27, 7, 9]]
    const fShoe: Seg3[] = [[29, 13, 16], [30, 13, 17]]
    const bShoe: Seg3[] = [[29, 6, 9], [30, 6, 8]]
    const fShoeFar: Seg3[] = [[28, 13, 16], [29, 13, 17]]
    const bShoeFar: Seg3[] = [[28, 6, 9], [29, 6, 8]]
    if (mode === 'strideA') {
      draw(bwdFar, 'P', bShoeFar)
      draw(fwd, 'p', fShoe)
      g.px(14, 29, 'K')
    } else {
      draw(fwdFar, 'P', fShoeFar)
      draw(bwd, 'p', bShoe)
      g.px(7, 29, 'K')
    }
    return
  }
  const stand: Seg3[] = []
  for (let y = hip; y <= 28; y++) stand.push([y, 10, 13])
  const standShoe: Seg3[] = [[29, 10, 14], [30, 10, 15]]
  if (mode === 'passA' || mode === 'passB') {
    if (mode === 'passA') {
      const liftedFar: Seg3[] = []
      for (let y = hip; y <= 25; y++) liftedFar.push([y, 11, 13])
      liftedFar.push([26, 12, 14])
      draw(liftedFar, 'P', [[27, 12, 15], [28, 12, 16]])
      draw(stand, 'p', standShoe)
      g.px(13, 29, 'K')
    } else {
      const standFar: Seg3[] = []
      for (let y = hip; y <= 27; y++) standFar.push([y, 10, 13])
      const lifted: Seg3[] = []
      for (let y = hip; y <= 26; y++) lifted.push([y, 11, 13])
      lifted.push([27, 12, 14])
      draw(standFar, 'P', [[28, 10, 14], [29, 10, 15]])
      draw(lifted, 'p', [[28, 12, 15], [29, 12, 16]])
      g.px(13, 28, 'K')
    }
    return
  }
  draw(stand, 'p', standShoe)
  for (let y = Math.max(top, hip); y <= 28; y++) g.px(10, y, 'P')
  g.px(13, 29, 'K')
}

// ---------- folder ----------
function folderFront(g: Grid, dy: number) {
  g.rect(8, 18 + dy, 8, 6, 'f').run(23 + dy, 8, 15, 'F')
  for (let y = 18; y <= 23; y++) g.px(15, y + dy, 'F')
  g.run(17 + dy, 9, 11, 'f').run(18 + dy, 9, 14, 'w')
  g.rect(7, 20 + dy, 1, 2, 's').rect(16, 20 + dy, 1, 2, 's').px(16, 21 + dy, 'S')
}

function folderSide(g: Grid, dy: number) {
  g.rect(16, 17 + dy, 2, 7, 'f').rect(17, 17 + dy, 1, 7, 'F').px(16, 17 + dy, 'w')
}

/** Draw one frame of one character as indexed rows (24 strings of 24 keys... 32 rows). */
export function drawFrame(look: Look, frame: Frame): string[] {
  const p: Pose = POSES[frame]
  const g = new Grid()
  const dy = p.dy - (look.tall ? 1 : 0)
  if (p.view === 'side') {
    legsSide(g, look, dy, p.legs)
    if (p.folder) folderSide(g, dy)
    torsoSide(g, look, dy)
    headSide(g, dy)
    hairSide(g, look, dy)
    if (!HAIR[look.hair].long) earSide(g, dy)
    extrasSide(g, look, dy)
    armSide(g, look, dy, p.armR)
    if (p.folder) g.rect(16, 19 + dy, 1, 2, 's')
  } else {
    const back = p.view === 'back'
    legsFront(g, look, dy, p.legs, back)
    torsoFront(g, look, dy, back)
    if (p.armL !== 'up') armFront(g, look, dy, 'L', p.armL, back)
    if (p.armR !== 'up') armFront(g, look, dy, 'R', p.armR, back)
    headFront(g, dy, back)
    if (back) {
      hairBack(g, look, dy)
      extrasBack(g, look, dy)
    } else {
      hairFront(g, look, dy)
      extrasFront(g, look, dy)
      if (p.folder) folderFront(g, dy)
    }
    if (p.armL === 'up') armFront(g, look, dy, 'L', 'up', back)
    if (p.armR === 'up') armFront(g, look, dy, 'R', 'up', back)
  }
  return g.outline().rows()
}
