// Refinement terminal (W2): the plan as a CRT with five bins (To do, Doing, Review, Rework, Done) that fill per
// item status, and a file progress bar named after the plan goal. Same phosphor look as the T5 terminal prop.
// Pure: no state, no `$`, no script in the output. Integer coordinates, pixel text for every label.
import { PROP } from '../../theme/palette'
import { lighten, darken } from './props/kit'
import { measureText, pixelText } from './pixeltext'
import type { Item } from '../../types'

export const WIDTH = 200
export const HEIGHT = 116
export const SVG_BUDGET = 131072

export type BinId = 'todo' | 'doing' | 'review' | 'rework' | 'done'
export const BINS: readonly { id: BinId; label: string }[] = [
  { id: 'todo', label: 'TO DO' },
  { id: 'doing', label: 'DOING' },
  { id: 'review', label: 'REVIEW' },
  { id: 'rework', label: 'REWORK' },
  { id: 'done', label: 'DONE' },
]

const CASE = PROP.crtCream
const CASE_SHADE = PROP.crtCreamShade
const CASE_DEEP = darken(PROP.crtCreamShade, 0.28)
const GLASS = PROP.screenLit
const SLOT = '#0b2442'
const GLOW = lighten(PROP.screenLit, 0.62)
const DIM = lighten(PROP.screenLit, 0.3)
const FRAME = '#0E1412'
/** Phosphor fill of each bin; Rework is the one warm colour. */
export const BIN_FILL: Record<BinId, string> = { todo: '#7FA8D8', doing: '#8EC8E8', review: '#F0A868', rework: '#E0675A', done: '#8FD19E' }

const FONT = { font: 'silkscreen', size: 8 } as const
const SCREEN = { x: 6, y: 6, w: WIDTH - 12, h: HEIGHT - 12 }
const BIN_W = 32
const BIN_GAP = 4
const BIN_X0 = Math.floor((WIDTH - (5 * BIN_W + 4 * BIN_GAP)) / 2)
const BIN_TOP = 34
export const BIN_H = 44
const BAR = { x: 12, y: 102, w: WIDTH - 24, h: 6 }

const rect = (x: number, y: number, w: number, h: number, fill: string): string =>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}"/>`
const textW = (s: string): number => measureText(s, FONT.font, FONT.size).width
const text = (s: string, x: number, y: number, fill: string, align: 'start' | 'middle' | 'end' = 'start'): string =>
  pixelText(s, { ...FONT, x, y, fill, align })

/** Which bin an item sits in: a note sent back and not yet handed on again is in Rework. */
export function binOf(it: Pick<Item, 'status' | 'rework'>): BinId {
  if (it.rework > 0 && (it.status === 'todo' || it.status === 'doing')) return 'rework'
  return it.status
}

export function counts(items: readonly Pick<Item, 'status' | 'rework'>[]): Record<BinId, number> {
  const c: Record<BinId, number> = { todo: 0, doing: 0, review: 0, rework: 0, done: 0 }
  for (const it of items) c[binOf(it)]++
  return c
}

/** Whole percent of items done. An empty plan is 0. */
export function percent(items: readonly Pick<Item, 'status'>[]): number {
  return items.length ? Math.floor((100 * items.filter(i => i.status === 'done').length) / items.length) : 0
}

/** Pixel rows a bin fills: proportional to its share of the items, at least 1 when it holds any. */
export function fillRows(count: number, total: number, rows: number = BIN_H - 2): number {
  if (count <= 0 || total <= 0) return 0
  return Math.min(rows, Math.max(1, Math.round((rows * count) / total)))
}

/** File name for the plan goal: upper case, words joined by "_", only A-Z 0-9, cut to fit `maxW` with ".MDR" on. */
export function fileName(goal: string, maxW: number = BAR.w - 40): string {
  const slug = goal.toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'PLAN'
  let s = slug
  while (s.length > 1 && textW(s + '.MDR') > maxW) s = s.slice(0, -1)
  return s.replace(/_+$/, '') + '.MDR'
}

export function mdrSvg(goal: string, items: readonly Item[]): string {
  const c = counts(items)
  const total = items.length
  const pct = percent(items)
  let out = ''
  // cream case, screen glass, bezel
  out += rect(0, 0, WIDTH, HEIGHT, FRAME)
  out += rect(1, 1, WIDTH - 2, HEIGHT - 2, CASE)
  out += rect(WIDTH - 5, 2, 4, HEIGHT - 4, CASE_SHADE) + rect(2, HEIGHT - 4, WIDTH - 6, 2, CASE_SHADE)
  out += rect(SCREEN.x - 2, SCREEN.y - 2, SCREEN.w + 4, SCREEN.h + 4, CASE_DEEP)
  out += rect(SCREEN.x, SCREEN.y, SCREEN.w, SCREEN.h, GLASS)
  // header: terminal title and the item count
  out += text('MACRODATA REFINEMENT', SCREEN.x + 6, SCREEN.y + 4, GLOW)
  out += text(`${total} ITEMS`, SCREEN.x + SCREEN.w - 6, SCREEN.y + 4, DIM, 'end')
  out += rect(SCREEN.x + 6, SCREEN.y + 15, SCREEN.w - 12, 1, GLOW)
  // five bins
  BINS.forEach((b, i) => {
    const x = BIN_X0 + i * (BIN_W + BIN_GAP)
    const n = c[b.id]
    out += text(String(n), x + BIN_W / 2, BIN_TOP - 11, n > 0 ? BIN_FILL[b.id] : DIM, 'middle')
    out += rect(x, BIN_TOP, BIN_W, BIN_H, GLOW) + rect(x + 1, BIN_TOP + 1, BIN_W - 2, BIN_H - 2, SLOT)
    const rows = fillRows(n, total)
    if (rows) {
      out += rect(x + 1, BIN_TOP + BIN_H - 1 - rows, BIN_W - 2, rows, BIN_FILL[b.id])
      out += rect(x + 1, BIN_TOP + BIN_H - 1 - rows, BIN_W - 2, 1, '#EFF3F5')
    }
    out += text(b.label, x + BIN_W / 2, BIN_TOP + BIN_H + 3, GLOW, 'middle')
  })
  // file progress bar named after the goal
  out += text(fileName(goal), BAR.x, BAR.y - 9, GLOW)
  out += text(`${pct}%`, BAR.x + BAR.w, BAR.y - 9, GLOW, 'end')
  out += rect(BAR.x, BAR.y, BAR.w, BAR.h, GLOW) + rect(BAR.x + 1, BAR.y + 1, BAR.w - 2, BAR.h - 2, SLOT)
  const fill = Math.floor(((BAR.w - 2) * pct) / 100)
  if (fill) out += rect(BAR.x + 1, BAR.y + 1, fill, BAR.h - 2, BIN_FILL.done)
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${WIDTH} ${HEIGHT}" width="${WIDTH}" height="${HEIGHT}" shape-rendering="crispEdges">${out}</svg>`
}
