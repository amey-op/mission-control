// Bubbles (N2): the small pixel signs drawn over a person. A tool bubble while they work (search, web, bash,
// edit, read), the folder over someone carrying one on a hand-off, a raised hand when the board needs the
// human, and a review stamp. Pure: each function returns SVG rects, no state, no script. Style as the props
// (hooks/office/props/kit.ts): 1px ink outline with the corners cut, a lit top edge, a shaded bottom edge.
// A bubble is 13x13 with its tail at the bottom; the 9x7 icon sits inside the 11x9 face.
import { SPRITE_H } from './sprites/index'
import { measureText, pixelText } from './pixeltext'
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

// ---------------------------------------------------------------- say bubbles and name plates (R3)
// A dark bubble over a working person with a coloured sign and a short line ('< reading SPEC.md'), and a brass
// plate with their name under a seated one. Text is the silkscreen pixel font (pixeltext.ts), written as filled
// rects so the scene compacts it like the props.

export const SAY_FONT = { font: 'silkscreen', size: 8 } as const
/** Bubble face and outline: the dark CRT glass, so a talking person reads as a lit screen over the head. */
export const SAY_FACE = C.glass
export const SAY_TEXT = C.glow
/** The bubble's body is 11 tall; the tail adds 2. */
export const SAY_H = 13
const PLATE_FACE = '#b79c4a'
const PLATE_TEXT = '#2a210c'
export const PLATE_H = 9

/** Sign colours by the line's first character. */
const SIGN_INK: Record<string, string> = { '<': '#9fd8ff', '>': PENCIL, $: GREEN, '?': AMBER, '@': '#8fc9e8', '!': AMBER }
/** Little pictures for the two states, 5x5, drawn in place of a sign. */
const STATE_ICONS: Record<'done' | 'wait', { ink: string; rows: readonly string[] }> = {
  done: { ink: GREEN, rows: ['....k', '...kk', 'k.kk.', 'kkk..', '.k...'] },
  wait: { ink: AMBER, rows: ['kkkkk', '.k.k.', '..k..', '.k.k.', 'kkkkk'] },
}

/** Pixel text as rects that each carry their fill. */
function ink(text: string, x: number, y: number, fill: string): string {
  return pixelText(text, { ...SAY_FONT, x, y }).replace(/^<g[^>]*>|<\/g>$/g, '').replace(/"\/>/g, `" fill="${fill}"/>`)
}

/** A one-colour icon: each 'k' is a pixel of `fill`. */
function iconRects(rows: readonly string[], x: number, y: number, fill: string): string {
  let s = ''
  rows.forEach((row, j) => {
    for (const m of row.matchAll(/k+/g)) s += r(x + (m.index ?? 0), y + j, m[0].length, 1, fill)
  })
  return s
}

type Parts = { sign?: string; icon?: 'done' | 'wait'; text: string }
/** A line split into its sign or state icon and the words. */
function parts(line: string): Parts {
  const t = line.trim()
  if (/✓$/.test(t)) return { icon: 'done', text: t.replace(/\s*✓$/, '') }
  if (/^awaiting\b/.test(t)) return { icon: 'wait', text: t }
  const c = t.charAt(0)
  if (SIGN_INK[c] && t.charAt(1) === ' ') return { sign: c, text: t.slice(2) }
  return { text: t }
}

const textW = (s: string): number => (s ? measureText(s, SAY_FONT.font, SAY_FONT.size).width : 0)
/** Pixels from the bubble's left edge to its words. */
const lead = (p: Parts): number => (p.sign ? 3 + textW(p.sign) + 1 : p.icon === 'wait' ? 10 : 3)

/** Width of the bubble a line draws. */
export function sayWidth(line: string): number {
  const p = parts(line)
  return lead(p) + textW(p.text) + (p.icon === 'done' ? 7 : 1) + 2
}

/** The bubble for a line with its top-left corner at (x, y), tail under the middle. */
export function sayBubble(line: string, x: number, y: number): string {
  const p = parts(line)
  const w = sayWidth(line)
  const mid = x + Math.floor(w / 2)
  let s = box(x, y, w, 11, SAY_FACE)
  s += r(mid - 1, y + 10, 3, 1, INK) + r(mid, y + 10, 1, 1, SAY_FACE) + r(mid - 1, y + 11, 3, 1, INK) + r(mid, y + 11, 1, 1, SAY_FACE) + r(mid, y + 12, 1, 1, INK)
  if (p.sign) s += ink(p.sign, x + 2, y, SIGN_INK[p.sign] as string)
  if (p.icon === 'wait') s += iconRects(STATE_ICONS.wait.rows, x + 3, y + 3, STATE_ICONS.wait.ink)
  s += ink(p.text, x + lead(p) - 1, y, SAY_TEXT)
  if (p.icon === 'done') s += iconRects(STATE_ICONS.done.rows, x + lead(p) + textW(p.text) + 1, y + 3, STATE_ICONS.done.ink)
  return s
}

/** Where a bubble goes over a person whose feet are at (x, y): centred over the head, lifted by `lift` px. */
export function sayBox(line: string, x: number, y: number, lift = 0): { x: number; y: number; w: number; h: number } {
  const w = sayWidth(line)
  return { x: x - Math.floor(w / 2), y: y - SPRITE_H - SAY_H + 1 - lift, w, h: SAY_H }
}

/** A brass plate with a name, centred under feet at (x, y). */
export function namePlate(name: string, x: number, y: number): string {
  const w = textW(name) + 4
  const px = x - Math.floor(w / 2)
  const py = y + 1
  return box(px, py, w, PLATE_H, PLATE_FACE) + ink(name, px + 2, py - 1, PLATE_TEXT)
}

/** Width of the plate a name draws. */
export const plateWidth = (name: string): number => textW(name) + 4
