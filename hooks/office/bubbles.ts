// Bubbles (N2): the small pixel signs drawn over a person. A tool bubble while they work (search, web, bash,
// edit, read), the folder over someone carrying one on a hand-off, a raised hand when the board needs the
// human, and a review stamp. Pure: each function returns SVG rects, no state, no script. Style as the props
// (hooks/office/props/kit.ts): 1px ink outline with the corners cut, a lit top edge, a shaded bottom edge.
// A bubble is 13x13 with its tail at the bottom; the 9x7 icon sits inside the 11x9 face.
import { SPRITE_H } from './sprites/index'
import { INK, box, lighten, r, C } from './props/kit'
import type { Activity } from './people'

export type BubbleKind = 'search' | 'web' | 'bash' | 'edit' | 'read' | 'folder' | 'hand' | 'stamp'

export const BUBBLE_KINDS: readonly BubbleKind[] = ['search', 'web', 'bash', 'edit', 'read', 'folder', 'hand', 'stamp']
export const BUBBLE_W = 13
export const BUBBLE_H = 13

const PAPER = '#f4f1e4'
const AMBER = '#e3b341'
const RED = '#b8402f'
const GREEN = '#6fe0a8'
const MANILA = '#d9b36a'
const SKIN = '#e0b79c'
const PENCIL = '#e8c64a'
const PINK = '#d98c8c'
const GRAY = '#8a9aa3'

/** Icon colours by letter; '.' is the bubble face showing through. */
const INKS: Record<string, string> = {
  k: INK,
  a: C.glow,
  d: C.glass,
  g: GREEN,
  y: PENCIL,
  p: PINK,
  w: '#ffffff',
  l: GRAY,
  m: MANILA,
  M: lighten(MANILA, 0.35),
  s: SKIN,
  r: RED,
}

const ICONS: Record<BubbleKind, readonly string[]> = {
  search: ['.kkk.....', 'kaaak....', 'kaaak....', 'kaaak....', '.kkk.k...', '.....kk..', '......kk.'],
  web: ['..kkkkk..', '.kaakaak.', 'kkkkkkkkk', 'kaaakaaak', 'kkkkkkkkk', '.kaakaak.', '..kkkkk..'],
  bash: ['kkkkkkkkk', 'kdddddddk', 'kdgddddgk', 'kddgddddk', 'kdgdgggdk', 'kdddddddk', 'kkkkkkkkk'],
  edit: ['......kk.', '.....kpyk', '....kyyk.', '...kyyk..', '..kyyk...', '.kkyk....', '.kk......'],
  read: ['.kkk.kkk.', 'kwwwkwwwk', 'kllwkwllk', 'kwwwkwwwk', 'kllwkwllk', 'kwwwkwwwk', '.kkkkkkk.'],
  folder: ['.kkkk....', 'kmmmmkkkk', 'kMMMMMMMk', 'kmmmmmmmk', 'kmmmmmmmk', 'kmmmmmmmk', 'kkkkkkkkk'],
  hand: ['..k.k.k..', '.ksksksk.', '.ksssssk.', 'kssssssk.', '.ksssssk.', '..kssssk.', '..kkkkk..'],
  stamp: ['..rrrrr..', '.r.....r.', 'r....r..r', 'r.r.r...r', 'r..r....r', '.r.....r.', '..rrrrr..'],
}

/** Face colour per kind: amber for the raised hand so it reads from across the floor, paper for the rest. */
const FACE: Record<BubbleKind, string> = {
  search: PAPER,
  web: PAPER,
  bash: PAPER,
  edit: PAPER,
  read: PAPER,
  folder: PAPER,
  hand: AMBER,
  stamp: PAPER,
}

/** One icon row as rects, merging runs of the same letter. */
function iconRow(row: string, x: number, y: number): string {
  let out = ''
  for (let i = 0; i < row.length; ) {
    const ch = row.charAt(i)
    let j = i
    while (j < row.length && row.charAt(j) === ch) j++
    const fill = INKS[ch]
    if (fill) out += r(x + i, y, j - i, 1, fill)
    i = j
  }
  return out
}

/** A bubble with its top-left corner at (x, y). */
export function bubble(kind: BubbleKind, x: number, y: number): string {
  const rows = ICONS[kind]
  let s = box(x, y, 13, 11, FACE[kind])
  s += r(x + 5, y + 11, 3, 1, INK) + r(x + 6, y + 11, 1, 1, FACE[kind]) + r(x + 6, y + 12, 1, 1, INK)
  rows.forEach((row, i) => (s += iconRow(row, x + 2, y + 2 + i)))
  return s
}

/** A bubble over a person whose feet are at (x, y): centred over the head, tail pointing down. */
export function bubbleOver(kind: BubbleKind, x: number, y: number): string {
  return bubble(kind, x - 6, y - SPRITE_H - BUBBLE_H)
}

/** The bubble a tool activity shows, or undefined when idle. */
export function bubbleFor(activity: Activity): BubbleKind | undefined {
  return activity === 'idle' ? undefined : activity
}
