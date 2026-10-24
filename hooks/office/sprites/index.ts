// Sprites for the Office: every frame of the nine characters as reusable SVG <symbol>s.
// A scene puts spriteDefs(only the frames it uses) in its <defs> once, then places people with spriteUse.
// Symbol ids are `sp-<role>-<frame>`, e.g. `sp-builder-walkS2`. Frames are cached per character.

import { LOOKS, spritePalette } from '../../../theme/cast'
import type { Role } from '../../../types'
import { drawFrame, FRAMES } from './body'
import type { Frame } from './body'
import { symbol, use } from './engine'

export { FRAMES, POSES } from './body'
export type { Frame } from './body'
export { SPRITE_H, SPRITE_W, compile, use } from './engine'

/** The four walk frames per direction, and the carrying walk. */
export const WALK = {
  front: ['walkF0', 'walkF1', 'walkF2', 'walkF3'],
  side: ['walkS0', 'walkS1', 'walkS2', 'walkS3'],
  back: ['walkB0', 'walkB1', 'walkB2', 'walkB3'],
  carryFront: ['carryF0', 'carryF1', 'carryF2', 'carryF3'],
  carrySide: ['carryS0', 'carryS1', 'carryS2', 'carryS3'],
  carryBack: ['carryB0', 'carryB1', 'carryB2', 'carryB3'],
} as const satisfies Record<string, readonly Frame[]>

export const spriteId = (role: Role, frame: Frame) => `sp-${role}-${frame}`

const mapCache = new Map<string, string[]>()
/** Indexed rows of one frame (32 strings of 24 keys). */
export function spriteMap(role: Role, frame: Frame): string[] {
  const id = spriteId(role, frame)
  let m = mapCache.get(id)
  if (!m) mapCache.set(id, (m = drawFrame(LOOKS[role], frame)))
  return m
}

const symCache = new Map<string, string>()
/** One frame as a <symbol>. */
export function spriteSymbol(role: Role, frame: Frame): string {
  const id = spriteId(role, frame)
  let s = symCache.get(id)
  if (!s) symCache.set(id, (s = symbol(id, spriteMap(role, frame), spritePalette(LOOKS[role]))))
  return s
}

/** <symbol>s for the given roles and frames (all frames by default), to go inside <defs>. */
export function spriteDefs(roles: readonly Role[], frames: readonly Frame[] = FRAMES): string {
  let s = ''
  for (const r of roles) for (const f of frames) s += spriteSymbol(r, f)
  return s
}

/** Place one frame of a character with its top-left at (x, y); `flip` mirrors side frames to face left. */
export function spriteUse(role: Role, frame: Frame, x: number, y: number, flip = false): string {
  return use(spriteId(role, frame), x, y, flip)
}
