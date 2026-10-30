// Head's office: wood veneer desk, tufted leather chair, shelves, rug, lamp and a framed picture.
import { C, INK, SHADOW_D, box, darken, door, doorOpen, lighten, mix, r, shadow } from './kit'
import type { Prop } from './kit'

/** The head's desk: veneer top with a blotter, a panelled front with a kneehole and drawers. 72x40. */
export function headDesk(x: number, y: number): string {
  let s = shadow(x + 2, y + 37, 68)
  s += box(x, y, 72, 16, C.wood)
  s += r(x + 2, y + 2, 68, 1, C.woodLit)
  for (let gx = 6; gx < 66; gx += 11) s += r(x + gx, y + 5 + (gx % 3), 7, 1, darken(C.wood, 0.14))
  s += box(x + 22, y + 4, 28, 9, '#1c2a24') + r(x + 24, y + 5, 24, 1, lighten('#1c2a24', 0.3))
  s += box(x, y + 15, 72, 22, C.woodDeep)
  s += r(x + 1, y + 16, 70, 1, C.wood)
  s += r(x + 24, y + 18, 24, 18, darken(C.woodDeep, 0.5)) + r(x + 24, y + 18, 24, 1, INK)
  for (const dx of [4, 52]) {
    s += r(x + dx, y + 18, 16, 8, C.wood) + r(x + dx, y + 18, 16, 1, C.woodLit) + r(x + dx + 6, y + 21, 4, 1, '#d9cf9a')
    s += r(x + dx, y + 27, 16, 8, C.wood) + r(x + dx, y + 27, 16, 1, C.woodLit) + r(x + dx + 6, y + 30, 4, 1, '#d9cf9a')
  }
  return s
}

/** Brass desk lamp with a green shade. 12x16. */
export function deskLamp(x: number, y: number): string {
  return (
    shadow(x + 2, y + 14, 9, 2) +
    r(x + 3, y + 13, 7, 2, '#8a7a3a') +
    r(x + 6, y + 6, 1, 7, '#8a7a3a') +
    box(x + 1, y, 11, 7, '#2f6a4e') +
    r(x + 3, y + 2, 5, 1, '#6fa88a') +
    r(x + 2, y + 7, 9, 1, '#f4e6a6')
  )
}

/** Brass nameplate. 14x4. */
export const nameplate = (x: number, y: number): string =>
  box(x, y, 14, 4, '#b79c4a') + r(x + 3, y + 1, 8, 1, '#5b4a1c') + r(x + 1, y + 1, 12, 1, '#e3cf84')

/** Tufted black leather executive chair, high back. 24x30. */
export function leatherChair(x: number, y: number): string {
  const L = C.leather
  const hi = lighten(L, 0.28)
  let s = shadow(x + 2, y + 27, 20, 3)
  s += box(x + 1, y, 22, 17, L) + r(x + 3, y + 2, 18, 1, hi)
  for (let ty = 0; ty < 2; ty++)
    for (let tx = 0; tx < 4; tx++) {
      const bx = x + 5 + tx * 5
      const by = y + 5 + ty * 5
      s += r(bx, by, 1, 1, INK) + r(bx + 1, by + 1, 2, 1, hi)
    }
  s += box(x, y + 16, 24, 7, L) + r(x + 2, y + 18, 20, 1, hi)
  s += box(x - 1, y + 10, 4, 11, darken(L, 0.15)) + box(x + 21, y + 10, 4, 11, darken(L, 0.15))
  s += r(x + 11, y + 23, 2, 3, '#3b4448') + r(x + 4, y + 26, 16, 1, INK)
  s += r(x + 3, y + 26, 3, 2, INK) + r(x + 10, y + 27, 4, 2, INK) + r(x + 18, y + 26, 3, 2, INK)
  return s
}

/** Visitor chair, no arms. 16x18. */
export function guestChair(x: number, y: number): string {
  const L = mix(C.leather, C.woodDeep, 0.5)
  return shadow(x + 1, y + 15, 14, 3) + box(x + 1, y, 14, 8, L) + box(x, y + 8, 16, 6, L) + r(x + 3, y + 10, 10, 1, lighten(L, 0.25)) + r(x + 1, y + 14, 2, 3, INK) + r(x + 13, y + 14, 2, 3, INK)
}

/** Bookshelf, three shelves of coloured spines. 40x36. */
export function bookshelf(x: number, y: number): string {
  const spines = ['#7a3b32', '#2f4a63', '#b79c4a', '#3f6a52', '#d6cdb6', '#5b3f66', '#a36a3a']
  let s = shadow(x + 1, y + 33, 38)
  s += box(x, y, 40, 34, C.wood) + r(x + 3, y + 3, 34, 28, darken(C.woodDeep, 0.45))
  for (let row = 0; row < 3; row++) {
    const sy = y + 3 + row * 10
    let bx = x + 4
    let i = row * 3
    while (bx < x + 35) {
      const w = 2 + (i % 3)
      const h = 5 + ((i * 5) % 4)
      const c = spines[i % spines.length]!
      s += r(bx, sy + 8 - h, w, h, c) + r(bx, sy + 8 - h, 1, h, lighten(c, 0.25))
      bx += w + 1
      i++
    }
    s += r(x + 3, sy + 8, 34, 2, C.wood) + r(x + 3, sy + 8, 34, 1, C.woodLit)
  }
  return s
}

/** Rug with a woven border and a diamond field. 80x40. */
export function rug(x: number, y: number): string {
  const base = '#6e2f2f'
  let s = box(x, y, 80, 40, base) + r(x + 4, y + 4, 72, 32, darken(base, 0.18)) + r(x + 6, y + 6, 68, 28, mix(base, '#d6cdb6', 0.08))
  s += r(x + 4, y + 4, 72, 1, '#c9a85c') + r(x + 4, y + 35, 72, 1, '#c9a85c') + r(x + 4, y + 4, 1, 32, '#c9a85c') + r(x + 75, y + 4, 1, 32, '#c9a85c')
  for (let d = 0; d < 6; d++) {
    s += r(x + 40 - d * 2, y + 20 - d, d * 4 + 2, 1, '#c9a85c')
    s += r(x + 40 - d * 2, y + 19 + d, d * 4 + 2, 1, '#c9a85c')
  }
  s += r(x + 33, y + 20, 14, 1, darken(base, 0.18))
  for (let f = 6; f < 74; f += 4) s += r(x + f, y - 1, 1, 1, '#d6cdb6') + r(x + f, y + 40, 1, 1, '#d6cdb6')
  return s
}

/** Framed picture for the wall. 20x16. */
export function pictureFrame(x: number, y: number): string {
  return (
    box(x, y, 20, 16, '#b79c4a') +
    r(x + 2, y + 2, 16, 12, '#a9c4c0') +
    r(x + 2, y + 9, 16, 5, '#5b7f6a') +
    r(x + 10, y + 6, 6, 3, '#d6cdb6') +
    r(x + 2, y + 2, 16, 1, '#d6e8e4') +
    r(x + 1, y + 16, 18, 1, SHADOW_D)
  )
}

/** Head's office door, dark veneer. 24x34. */
export const headDoor = (x: number, y: number): string => door(x, y, C.veneerLit, C.wood)
/** The same door standing open. 24x34. */
export const headDoorOpen = (x: number, y: number): string => doorOpen(x, y, C.veneerLit, C.wood)

export const HEAD_PROPS: Prop[] = [
  { id: 'head.desk', room: 'head', name: 'Head desk', w: 72, h: 40, draw: headDesk },
  { id: 'head.lamp', room: 'head', name: 'Desk lamp', w: 12, h: 16, draw: deskLamp },
  { id: 'head.nameplate', room: 'head', name: 'Nameplate', w: 14, h: 4, draw: nameplate },
  { id: 'head.chair', room: 'head', name: 'Leather chair', w: 26, h: 30, draw: leatherChair },
  { id: 'head.guest', room: 'head', name: 'Visitor chair', w: 16, h: 18, draw: guestChair },
  { id: 'head.shelf', room: 'head', name: 'Bookshelf', w: 40, h: 36, draw: bookshelf },
  { id: 'head.rug', room: 'head', name: 'Rug', w: 80, h: 42, draw: rug },
  { id: 'head.picture', room: 'head', name: 'Framed picture', w: 20, h: 17, draw: pictureFrame },
  { id: 'head.door', room: 'head', name: 'Door', w: 24, h: 34, draw: headDoor },
]
