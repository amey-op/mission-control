// Furniture and props for the four rooms (T5). Every export is a pure function returning SVG markup
// (no state, no `$`, integer coordinates). Origin is the top-left of the prop's bounding box.
import { BREAK_PROPS } from './breakroom'
import { carpetFloor, linoFloor, plankFloor, sageFloor, breakWall, headWall, reviewerWall, workWall } from './floors'
import { HEAD_PROPS } from './head'
import type { Prop, RoomId } from './kit'
import { REVIEWER_PROPS } from './reviewer'
import { WORK_PROPS } from './work'

export * from './floors'
export * from './work'
export * from './head'
export * from './reviewer'
export * from './breakroom'
export type { Prop, RoomId } from './kit'

export const ALL_PROPS: Prop[] = [...WORK_PROPS, ...HEAD_PROPS, ...REVIEWER_PROPS, ...BREAK_PROPS]

export const ROOM_ORDER: RoomId[] = ['work', 'head', 'reviewer', 'break']

export const ROOM_TITLES: Record<RoomId, string> = {
  work: 'Work floor',
  head: "Head's office",
  reviewer: "Reviewer's room",
  break: 'Break room',
}

/** Floor and back wall per room, for the sheet and for the floor renderer. */
export const ROOM_SURFACES: Record<
  RoomId,
  { floor: (x: number, y: number, w: number, h: number) => string; wall: (x: number, y: number, w: number) => string }
> = {
  work: { floor: carpetFloor, wall: workWall },
  head: { floor: plankFloor, wall: headWall },
  reviewer: { floor: sageFloor, wall: reviewerWall },
  break: { floor: linoFloor, wall: breakWall },
}
