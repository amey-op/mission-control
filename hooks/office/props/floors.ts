// Floors and back walls for the four rooms. Tile based (16x16) so a whole room stays cheap in markup.
import { ROOM } from '../../../theme/palette'
import { C, INK, SHADOW, darken, lighten, mix, r } from './kit'

export const TILE = 16
export const WALL_H = 32

/** Deterministic 0..n-1 from a tile position, so redraws never shimmer. */
const hash = (a: number, b: number, n: number): number => Math.abs((a * 73 + b * 151 + a * b * 7) % n)

/** Checker floor: base fill, alternate tiles darker, plus a two-pixel fleck in each tile. */
function checker(x: number, y: number, w: number, h: number, base: string, alt: string, fleck: string, flip: string): string {
  let s = r(x, y, w, h, base)
  for (let ty = 0; ty < h / TILE; ty++)
    for (let tx = 0; tx < w / TILE; tx++) {
      const px = x + tx * TILE
      const py = y + ty * TILE
      if ((tx + ty) % 2 === 0) s += r(px, py, TILE, TILE, alt)
      const k = hash(tx, ty, 12)
      s += r(px + 2 + k, py + 3 + (k % 5) * 2, 2, 1, (tx + ty) % 2 === 0 ? fleck : flip)
    }
  return s
}

/** Green office carpet. */
export const carpetFloor = (x: number, y: number, w: number, h: number): string =>
  checker(x, y, w, h, C.carpet, C.carpetMid, darken(C.carpetMid, 0.18), lighten(C.carpet, 0.2))

/** Head's office: dark wood planks, one board run per 8px with staggered joints. */
export function plankFloor(x: number, y: number, w: number, h: number): string {
  const base = mix(C.wood, '#000000', 0.12)
  let s = r(x, y, w, h, base)
  for (let row = 0; row < h / 8; row++) {
    const py = y + row * 8
    s += r(x, py, w, 1, darken(base, 0.35))
    if (row % 2 === 0) s += r(x, py + 1, w, 1, lighten(base, 0.1))
    for (let jx = (row * 21) % 40; jx < w; jx += 40) s += r(x + jx, py + 1, 1, 7, darken(base, 0.35))
  }
  return s
}

/** Reviewer's room: pale sage carpet, quieter than the work floor. */
export const sageFloor = (x: number, y: number, w: number, h: number): string => {
  const base = mix(C.carpet, '#dfedee', 0.45)
  return checker(x, y, w, h, base, darken(base, 0.06), darken(base, 0.16), lighten(base, 0.25))
}

/** Break room: bare glossy linoleum. */
export const linoFloor = (x: number, y: number, w: number, h: number): string => {
  let s = checker(x, y, w, h, C.lino, mix(C.lino, C.linoShade, 0.3), C.linoShade, C.linoShade)
  for (let ty = 0; ty < h / TILE; ty++) s += r(x, y + ty * TILE, w, 1, mix(C.lino, C.linoShade, 0.5))
  return s
}

/** Shared wall base: skirting, lit top edge, floor shade. */
function wallBase(x: number, y: number, w: number, fill: string, skirt: string): string {
  return (
    r(x, y, w, WALL_H, fill) +
    r(x, y, w, 2, lighten(fill, 0.5)) +
    r(x, y + WALL_H - 6, w, 6, skirt) +
    r(x, y + WALL_H - 6, w, 1, lighten(skirt, 0.25)) +
    r(x, y + WALL_H - 1, w, 1, INK) +
    r(x, y + WALL_H, w, 3, SHADOW)
  )
}

/** Work floor wall: pale mint panel above a louvred dark strip at the foot, with a mint ceiling band. */
export function workWall(x: number, y: number, w: number): string {
  let s = wallBase(x, y, w, ROOM.mdrWall, ROOM.mdrLouver)
  s += r(x, y, w, 4, ROOM.mdrCeiling) + r(x, y + 4, w, 1, darken(ROOM.mdrCeiling, 0.2))
  for (let lx = 0; lx < w; lx += 3) s += r(x + lx, y + WALL_H - 5, 1, 4, darken(ROOM.mdrLouver, 0.3))
  for (let px = 32; px < w; px += 64) s += r(x + px, y + 5, 1, WALL_H - 11, darken(ROOM.mdrWall, 0.12))
  return s
}

/** Head's office wall: plaster over a fluted dark wood panel with a lit slat every other flute. */
export function headWall(x: number, y: number, w: number): string {
  let s = wallBase(x, y, w, ROOM.headWall, C.veneer)
  s += r(x, y + 10, w, WALL_H - 16, ROOM.headPanel) + r(x, y + 10, w, 1, lighten(ROOM.headPanel, 0.35))
  for (let fx = 0; fx < w; fx += 4) {
    s += r(x + fx, y + 11, 1, WALL_H - 17, ROOM.headPanelDeep)
    s += r(x + fx + 2, y + 11, 1, WALL_H - 17, C.veneerLit)
  }
  return s + r(x, y + WALL_H - 7, w, 1, INK)
}

/** Reviewer's room wall: pale plaster, soft skylight glow strip near the top. */
export function reviewerWall(x: number, y: number, w: number): string {
  let s = wallBase(x, y, w, mix(ROOM.mdrWall, '#ffffff', 0.4), mix(C.green, '#ffffff', 0.15))
  s += r(x + 4, y + 3, w - 8, 3, ROOM.wellSkylight) + r(x + 4, y + 6, w - 8, 1, darken(ROOM.mdrWall, 0.1))
  s += r(x, y + WALL_H - 11, w, 1, lighten(C.green, 0.35))
  return s
}

/** Break room wall: near-black with a bright light strip at each edge and a faint text rail. */
export function breakWall(x: number, y: number, w: number): string {
  let s = wallBase(x, y, w, ROOM.breakWall, darken(ROOM.breakWall, 0.4))
  s += r(x, y, 3, WALL_H, ROOM.breakStrip) + r(x + w - 3, y, 3, WALL_H, ROOM.breakStrip)
  s += r(x + 3, y, 1, WALL_H, darken(ROOM.breakStrip, 0.5)) + r(x + w - 4, y, 1, WALL_H, darken(ROOM.breakStrip, 0.5))
  for (let tx = 10; tx < w - 10; tx += 6) s += r(x + tx, y + 12, 4, 1, ROOM.breakText)
  return s
}
