// Prop kit: tiny pure helpers shared by the furniture modules. Integer coordinates only.
// Style (Munder Difflin angle): 1px ink outline with the corners cut, a lit top edge, a shaded
// bottom edge, and a soft contact shadow on the floor under anything that stands on it.
import { PROP, ROOM, FLOOR } from '../../../theme/palette'

export const INK = '#0e1412'
export const SHADOW = '#00000030'
export const SHADOW_D = '#00000050'

export const r = (x: number, y: number, w: number, h: number, fill: string): string =>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}"/>`

const channel = (hex: string, i: number): number => parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16)
const hex2 = (n: number): string => (n < 16 ? '0' : '') + n.toString(16)

/** Blend colour a toward b by t (0..1), rounded to integers. */
export function mix(a: string, b: string, t: number): string {
  let s = '#'
  for (let i = 0; i < 3; i++) s += hex2(Math.round(channel(a, i) + (channel(b, i) - channel(a, i)) * t))
  return s
}
export const lighten = (c: string, t: number): string => mix(c, '#ffffff', t)
export const darken = (c: string, t: number): string => mix(c, '#000000', t)

/** Outlined slab with cut corners, a lit top edge and a shaded bottom edge. */
export function box(x: number, y: number, w: number, h: number, fill: string, line = INK): string {
  return (
    r(x + 1, y, w - 2, 1, line) +
    r(x + 1, y + h - 1, w - 2, 1, line) +
    r(x, y + 1, 1, h - 2, line) +
    r(x + w - 1, y + 1, 1, h - 2, line) +
    r(x + 1, y + 1, w - 2, h - 2, fill) +
    r(x + 1, y + 1, w - 2, 1, lighten(fill, 0.35)) +
    r(x + 1, y + h - 2, w - 2, 1, darken(fill, 0.22))
  )
}

/** Soft contact shadow, widest in the middle. */
export function shadow(x: number, y: number, w: number, h = 3): string {
  return r(x + 1, y, w - 2, h, SHADOW) + r(x, y + 1, w, Math.max(1, h - 2), SHADOW)
}

export type RoomId = 'work' | 'head' | 'reviewer' | 'break'
export type Prop = { id: string; room: RoomId; name: string; w: number; h: number; draw: (x: number, y: number) => string }

/** Colours every prop module draws from (all derived from theme/palette.ts). */
export const C = {
  cream: PROP.crtCream,
  creamShade: PROP.crtCreamShade,
  creamDeep: darken(PROP.crtCreamShade, 0.28),
  glass: PROP.screen,
  glassLit: PROP.screenLit,
  glow: lighten(PROP.screenLit, 0.62),
  desk: ROOM.mdrDesk,
  deskShade: darken(ROOM.mdrDesk, 0.2),
  part: ROOM.mdrPartition,
  partLit: ROOM.mdrPartitionLit,
  wood: PROP.deskWood,
  woodLit: lighten(PROP.deskWood, 0.22),
  woodDeep: darken(PROP.deskWood, 0.35),
  veneer: PROP.woodVeneer,
  veneerLit: lighten(PROP.woodVeneer, 0.18),
  leather: ROOM.headChair,
  green: ROOM.wellChair,
  leaf: mix(ROOM.wellChair, '#7fc3bd', 0.15),
  leafLit: mix(ROOM.wellChair, '#b8d2cd', 0.45),
  pot: '#8d5a40',
  carpet: FLOOR.carpet,
  carpetMid: FLOOR.carpetMid,
  carpetDeep: FLOOR.carpetShadow,
  lino: FLOOR.linoleum,
  linoShade: FLOOR.linoleumShade,
} as const

/** The same door standing open, hinged on the left: frame around a dark doorway, the leaf edge-on at the hinge, a
 *  slice of floor light on the sill. Fills the same 24x34 as `door`, so it can be shown over it. */
export function doorOpen(x: number, y: number, leaf: string, frame: string): string {
  return (
    box(x, y, 24, 34, frame) +
    r(x + 2, y + 2, 20, 32, darken(frame, 0.6)) +
    r(x + 8, y + 2, 14, 30, darken(frame, 0.75)) +
    r(x + 9, y + 3, 12, 1, darken(leaf, 0.5)) +
    r(x + 2, y + 2, 6, 32, leaf) +
    r(x + 2, y + 2, 1, 32, lighten(leaf, 0.2)) +
    r(x + 7, y + 2, 1, 32, darken(leaf, 0.35)) +
    r(x + 3, y + 6, 3, 10, darken(leaf, 0.15)) +
    r(x + 3, y + 20, 3, 10, darken(leaf, 0.15)) +
    r(x + 2, y + 32, 20, 2, SHADOW_D) +
    r(x + 8, y + 30, 14, 2, lighten(frame, 0.3))
  )
}

/** Panelled door seen from the front: frame, leaf, inset panels, handle. 24x34. */
export function door(x: number, y: number, leaf: string, frame: string): string {
  return (
    box(x, y, 24, 34, frame) +
    box(x + 2, y + 2, 20, 32, leaf) +
    r(x + 5, y + 5, 14, 11, darken(leaf, 0.15)) +
    r(x + 6, y + 6, 12, 1, lighten(leaf, 0.2)) +
    r(x + 5, y + 19, 14, 11, darken(leaf, 0.15)) +
    r(x + 6, y + 20, 12, 1, lighten(leaf, 0.2)) +
    r(x + 18, y + 17, 2, 3, '#d9cf9a') +
    r(x + 18, y + 17, 2, 1, '#fff6c8') +
    r(x + 2, y + 32, 20, 2, SHADOW_D)
  )
}
