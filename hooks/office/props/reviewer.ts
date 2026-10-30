// Reviewer's room: plants, mid-century chairs, a small table, the inbox tray and the accept stamp.
import { C, INK, box, darken, door, doorOpen, lighten, mix, r, shadow } from './kit'
import type { Prop } from './kit'

/** Tall leafy plant in a terracotta pot. 22x38. */
export function plantTall(x: number, y: number): string {
  let s = shadow(x + 3, y + 35, 16)
  // leaf clusters, dark behind, lit in front
  s += r(x + 8, y, 6, 4, C.leaf) + r(x + 5, y + 3, 12, 6, C.leaf) + r(x + 2, y + 8, 18, 8, C.leaf)
  s += r(x + 1, y + 12, 20, 6, darken(C.leaf, 0.15)) + r(x + 4, y + 17, 14, 3, darken(C.leaf, 0.25))
  s += r(x + 9, y + 2, 4, 3, C.leafLit) + r(x + 6, y + 6, 4, 2, C.leafLit) + r(x + 13, y + 8, 4, 2, C.leafLit) + r(x + 3, y + 11, 3, 2, C.leafLit)
  s += r(x + 10, y + 5, 1, 12, darken(C.leaf, 0.35)) + r(x + 6, y + 10, 4, 1, darken(C.leaf, 0.3)) + r(x + 12, y + 12, 5, 1, darken(C.leaf, 0.3))
  s += r(x + 10, y + 20, 2, 4, '#4a3a22')
  s += box(x + 4, y + 23, 14, 12, C.pot) + r(x + 3, y + 23, 16, 3, lighten(C.pot, 0.2)) + r(x + 3, y + 25, 16, 1, INK)
  s += r(x + 6, y + 27, 2, 6, lighten(C.pot, 0.3)) + r(x + 14, y + 28, 3, 6, darken(C.pot, 0.25))
  return s
}

/** Small desk plant. 14x16. */
export function plantSmall(x: number, y: number): string {
  let s = shadow(x + 2, y + 14, 10, 2)
  s += r(x + 5, y, 4, 3, C.leaf) + r(x + 2, y + 2, 10, 5, C.leaf) + r(x + 1, y + 5, 12, 3, darken(C.leaf, 0.15))
  s += r(x + 6, y + 1, 3, 2, C.leafLit) + r(x + 3, y + 4, 3, 1, C.leafLit)
  s += box(x + 3, y + 8, 8, 7, C.pot) + r(x + 2, y + 8, 10, 2, lighten(C.pot, 0.2)) + r(x + 2, y + 10, 10, 1, INK)
  return s
}

/** Green mid-century lounge chair, curved back, wooden legs. 22x24. */
export function loungeChair(x: number, y: number): string {
  const G = C.green
  let s = shadow(x + 2, y + 21, 18, 3)
  s += box(x + 2, y, 18, 12, G) + r(x + 5, y + 2, 12, 5, lighten(G, 0.12)) + r(x + 4, y + 1, 14, 1, lighten(G, 0.4))
  s += box(x - 1, y + 7, 5, 11, darken(G, 0.12)) + box(x + 18, y + 7, 5, 11, darken(G, 0.12))
  s += box(x + 2, y + 11, 18, 8, G) + r(x + 4, y + 13, 14, 1, lighten(G, 0.3))
  s += r(x + 3, y + 19, 2, 4, C.woodLit) + r(x + 17, y + 19, 2, 4, C.woodLit) + r(x + 3, y + 22, 2, 1, INK) + r(x + 17, y + 22, 2, 1, INK)
  return s
}

/** Round side table with a tea cup. 22x20. */
export function sideTable(x: number, y: number): string {
  let s = shadow(x + 3, y + 17, 16)
  s += r(x + 2, y + 1, 18, 1, INK) + box(x + 1, y + 2, 20, 6, C.woodLit) + r(x + 4, y + 4, 8, 1, lighten(C.woodLit, 0.3))
  s += r(x + 10, y + 8, 2, 8, C.wood) + r(x + 6, y + 15, 10, 2, C.wood) + r(x + 6, y + 15, 10, 1, C.woodLit)
  s += box(x + 14, y - 3, 5, 4, '#e9efee') + r(x + 19, y - 2, 1, 2, '#cfd9dc')
  return s
}

/** Incoming tray with folders waiting for review. 18x12. */
export function inboxTray(x: number, y: number): string {
  let s = shadow(x + 1, y + 10, 16, 2)
  s += box(x, y + 4, 18, 6, '#3b4448')
  s += box(x + 1, y + 1, 15, 5, '#d8c690') + r(x + 3, y + 1, 5, 1, '#efe2b0')
  s += box(x + 3, y + 3, 14, 4, '#e9d9a0')
  return s + r(x + 1, y + 8, 16, 1, '#566268')
}

/** Accept stamp and ink pad. 16x10. */
export function stamp(x: number, y: number): string {
  let s = shadow(x + 1, y + 8, 14, 2)
  s += box(x, y + 4, 9, 5, '#2c2f31') + r(x + 1, y + 5, 7, 1, '#5b6468') + r(x + 2, y + 6, 5, 1, '#a33a3a')
  s += r(x + 11, y + 6, 4, 3, INK) + r(x + 11, y + 6, 4, 1, '#566268')
  s += box(x + 11, y, 5, 4, C.woodLit) + r(x + 12, y + 1, 3, 1, lighten(C.woodLit, 0.3))
  return s
}

/** Reviewer's desk: pale wood, tidy front. 44x28. */
export function reviewDesk(x: number, y: number): string {
  const W = mix(C.woodLit, '#ffffff', 0.25)
  let s = shadow(x + 1, y + 25, 42)
  s += box(x, y, 44, 12, W) + r(x + 3, y + 3, 38, 1, lighten(W, 0.4))
  s += box(x, y + 12, 44, 12, darken(W, 0.15)) + r(x + 3, y + 14, 14, 8, darken(W, 0.25)) + r(x + 6, y + 17, 8, 1, INK)
  s += r(x + 3, y + 22, 3, 3, C.wood) + r(x + 38, y + 22, 3, 3, C.wood)
  return s
}

/** Reviewer's room door. 24x34. */
export const reviewerDoor = (x: number, y: number): string => door(x, y, mix(C.green, '#ffffff', 0.3), C.green)
/** The same door standing open. 24x34. */
export const reviewerDoorOpen = (x: number, y: number): string => doorOpen(x, y, mix(C.green, '#ffffff', 0.3), C.green)

export const REVIEWER_PROPS: Prop[] = [
  { id: 'reviewer.plantTall', room: 'reviewer', name: 'Tall plant', w: 22, h: 38, draw: plantTall },
  { id: 'reviewer.plantSmall', room: 'reviewer', name: 'Small plant', w: 14, h: 16, draw: plantSmall },
  { id: 'reviewer.chair', room: 'reviewer', name: 'Lounge chair', w: 24, h: 24, draw: loungeChair },
  { id: 'reviewer.table', room: 'reviewer', name: 'Side table', w: 22, h: 20, draw: sideTable },
  { id: 'reviewer.desk', room: 'reviewer', name: 'Review desk', w: 44, h: 28, draw: reviewDesk },
  { id: 'reviewer.tray', room: 'reviewer', name: 'Inbox tray', w: 18, h: 12, draw: inboxTray },
  { id: 'reviewer.stamp', room: 'reviewer', name: 'Accept stamp', w: 16, h: 10, draw: stamp },
  { id: 'reviewer.door', room: 'reviewer', name: 'Door', w: 24, h: 34, draw: reviewerDoor },
]
