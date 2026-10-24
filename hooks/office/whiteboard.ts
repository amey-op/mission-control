// Whiteboard (W1): the plan as a pixel whiteboard with four columns and one sticky note per plan item. Pure: no
// state, no `$`, no script in the output. Notes are coloured by status, titles are pixel text, and the moves
// between two boards are SMIL: stick (a new note drops on), slide (a note changes column or row), stamp (an
// accepted note gets its stamp) and rework (a note that went back wiggles and shows a red count).
// Every time is in seconds on the pane clock. A change that began at `at` starts at (at - clock), so a redraw at
// a later clock finds the move finished or part way, never restarted.
import { measureText, pixelText } from './pixeltext'
import type { Item, Status } from '../../types'

/** Board width in SVG units; the picture is drawn at 2x, like the floor, so the engine scales it down. */
export const BOARD_W = 400
export const SCALE = 2
export const SVG_BUDGET = 131072

export const COLUMNS: readonly { status: Status; label: string }[] = [
  { status: 'todo', label: 'TO DO' },
  { status: 'doing', label: 'DOING' },
  { status: 'review', label: 'REVIEW' },
  { status: 'done', label: 'DONE' },
]

/** Sticky note colours by status, and the ink on them. */
export const NOTE_FILL: Record<Status, string> = { todo: '#F2D86B', doing: '#8EC8E8', review: '#F0A868', done: '#8FD19E' }
export const NOTE_EDGE: Record<Status, string> = { todo: '#B89B2E', doing: '#4F8FB5', review: '#B86E2E', done: '#4E9A62' }
const INK = '#1B2420'
const FRAME = '#0E1412'
const SURFACE = '#EAF2F2'
const HEADER = '#184538'
const RED = '#C0392B'

const FONT = { font: 'silkscreen', size: 8 } as const
const MARGIN = 10
const COL_W = 90
const COL_GAP = 6
const NOTE_PAD = 3
export const NOTE_W = COL_W - 2 * NOTE_PAD
const TEXT_PAD = 4
export const TEXT_W = NOTE_W - 2 * TEXT_PAD
const HEAD_Y = 12
const HEAD_H = 14
const TOP = HEAD_Y + HEAD_H + 6
const NOTE_GAP = 4
/** Most notes a column shows; further ones collapse into a "+N more" line. */
export const MAX_ROWS = 10
const LINE_H = measureText('A', FONT.font, FONT.size).height
/** bottom strip of a note, holding the stamp or rework tag: one text line plus a border */
const STRIP_H = LINE_H + 4
export const NOTE_H = 2 * LINE_H + 4 + STRIP_H
const PITCH = NOTE_H + NOTE_GAP
const TRAY_H = 14

export type NoteBox = { id: string; status: Status; x: number; y: number; w: number; h: number; lines: string[]; rework: number }
export type Layout = { width: number; height: number; notes: NoteBox[]; more: { status: Status; n: number; x: number; y: number }[] }

const colX = (i: number): number => MARGIN + i * (COL_W + COL_GAP)
const width = (s: string): number => measureText(s, FONT.font, FONT.size).width

/** Split a title into at most two lines that each fit TEXT_W; a title that runs on ends in "..." and a word longer than a line breaks. */
export function wrapTitle(title: string, maxW: number = TEXT_W): string[] {
  const words = title.trim().split(/\s+/).filter(Boolean)
  const lines: string[] = []
  let cur = ''
  const push = (): void => {
    if (cur) lines.push(cur)
    cur = ''
  }
  for (const word of words) {
    let w = word
    while (width(w) > maxW) {
      let k = w.length - 1
      while (k > 1 && width(w.slice(0, k)) > maxW) k--
      if (cur) push()
      cur = w.slice(0, k)
      push()
      w = w.slice(k)
    }
    if (!cur) cur = w
    else if (width(cur + ' ' + w) <= maxW) cur += ' ' + w
    else {
      push()
      cur = w
    }
  }
  push()
  if (lines.length <= 2) return lines.length ? lines : ['']
  let last = lines[1] as string
  while (last && width(last + '...') > maxW) last = last.slice(0, -1).trimEnd()
  return [lines[0] as string, last + '...']
}

/** Where every note goes: columns by status, rows in plan order (earliest added first). Pure and deterministic. */
export function layout(items: readonly Item[]): Layout {
  const notes: NoteBox[] = []
  const more: Layout['more'] = []
  let rows = 4
  COLUMNS.forEach((c, i) => {
    const mine = items
      .map((it, n) => ({ it, n }))
      .filter(e => e.it.status === c.status)
      .sort((a, b) => (a.it.addedAt ?? 0) - (b.it.addedAt ?? 0) || a.n - b.n)
      .map(e => e.it)
    const over = mine.length > MAX_ROWS
    const shown = over ? mine.slice(0, MAX_ROWS - 1) : mine
    shown.forEach((it, r) =>
      notes.push({ id: it.id, status: c.status, x: colX(i) + NOTE_PAD, y: TOP + r * PITCH, w: NOTE_W, h: NOTE_H, lines: wrapTitle(it.title), rework: it.rework }),
    )
    if (over) more.push({ status: c.status, n: mine.length - shown.length, x: colX(i) + NOTE_PAD, y: TOP + shown.length * PITCH })
    rows = Math.max(rows, shown.length + (over ? 1 : 0))
  })
  return { width: BOARD_W, height: TOP + rows * PITCH + TRAY_H, notes, more }
}

export type Moves = {
  /** the plan as it was drawn last time; notes that differ from it animate */
  prev?: readonly Item[]
  /** when the change happened, on the pane clock */
  at?: number
  /** the pane clock now */
  clock?: number
}

const t = (n: number): string => String(Math.round(n * 100) / 100)

function pin(x: number, y: number): string {
  return `<rect x="${x}" y="${y}" width="3" height="3" fill="${RED}"/><rect x="${x}" y="${y}" width="1" height="1" fill="#F2A59B"/>`
}

function stampMark(n: NoteBox, begin: number | null): string {
  const label = 'OK'
  const w = width(label) + 4
  const x = n.x + n.w - w - 2
  const y = n.y + n.h - STRIP_H + 1
  const box =
    `<rect x="${x}" y="${y}" width="${w}" height="${STRIP_H - 2}" fill="none" stroke="${RED}" stroke-width="1"/>` +
    pixelText(label, { ...FONT, x: x + 2, y: y + 1, fill: RED })
  if (begin === null) return box
  const cx = x + Math.round(w / 2)
  const cy = y + Math.round((STRIP_H - 2) / 2)
  return (
    `<g opacity="0"><animate attributeName="opacity" values="0;1" keyTimes="0;1" dur="0.01s" begin="${t(begin)}s" fill="freeze"/>` +
    `<g transform="translate(${cx} ${cy})"><g><animateTransform attributeName="transform" type="scale" values="3;1" keyTimes="0;1" dur="0.25s" begin="${t(begin)}s" fill="freeze"/>` +
    `<g transform="translate(${-cx} ${-cy})">${box}</g></g></g></g>`
  )
}

function reworkMark(n: NoteBox): string {
  const label = `R${n.rework}`
  const w = width(label) + 4
  const x = n.x + 2
  const y = n.y + n.h - STRIP_H + 1
  return `<rect x="${x}" y="${y}" width="${w}" height="${STRIP_H - 2}" fill="${RED}"/>` + pixelText(label, { ...FONT, x: x + 2, y: y + 1, fill: '#FFFFFF' })
}

function noteSvg(n: NoteBox, from: NoteBox | undefined, kind: 'stick' | 'slide' | 'none', stamp: boolean, rework: boolean, begin: number): string {
  const fill = NOTE_FILL[n.status]
  const edge = rework ? RED : NOTE_EDGE[n.status]
  const body =
    `<rect x="${n.x}" y="${n.y + 1}" width="${n.w}" height="${n.h}" fill="#000" opacity="0.2"/>` +
    `<rect x="${n.x}" y="${n.y}" width="${n.w}" height="${n.h}" fill="${edge}"/>` +
    `<rect x="${n.x + 1}" y="${n.y + 1}" width="${n.w - 2}" height="${n.h - 2}" fill="${fill}"/>` +
    pin(n.x + Math.floor(n.w / 2) - 1, n.y - 1) +
    n.lines.map((l, i) => pixelText(l, { ...FONT, x: n.x + TEXT_PAD, y: n.y + 3 + i * LINE_H, fill: INK })).join('') +
    (n.rework > 0 ? reworkMark(n) : '') +
    (n.status === 'done' ? stampMark(n, stamp ? begin + 0.8 : null) : '')
  let inner = body
  if (rework) {
    const cx = n.x + Math.floor(n.w / 2)
    const cy = n.y + Math.floor(n.h / 2)
    const v = [0, -4, 4, -3, 0].map(a => `${a} ${cx} ${cy}`).join(';')
    inner = `<g>${body}<animateTransform attributeName="transform" type="rotate" values="${v}" keyTimes="0;0.25;0.5;0.75;1" dur="0.6s" begin="${t(begin + 0.8)}s" fill="freeze"/></g>`
  }
  if (kind === 'slide' && from)
    return `<g>${inner}<animateTransform attributeName="transform" type="translate" values="${from.x - n.x} ${from.y - n.y};0 0" keyTimes="0;1" dur="0.8s" begin="${t(begin)}s" fill="freeze"/></g>`
  if (kind === 'stick')
    return (
      `<g opacity="0">${inner}` +
      `<animate attributeName="opacity" values="0;1;1" keyTimes="0;0.2;1" dur="0.4s" begin="${t(begin)}s" fill="freeze"/>` +
      `<animateTransform attributeName="transform" type="translate" values="0 -6;0 0" keyTimes="0;1" dur="0.3s" begin="${t(begin)}s" fill="freeze"/></g>`
    )
  return `<g>${inner}</g>`
}

/** The whiteboard as one Svg. Pass the previous plan and the time of the change to animate what moved. */
export function whiteboardSvg(items: readonly Item[], moves: Moves = {}): string {
  const L = layout(items)
  const prevLay = moves.prev ? layout(moves.prev) : undefined
  const prevBy = new Map(prevLay?.notes.map(p => [p.id, p]))
  const prevItem = new Map((moves.prev ?? []).map(i => [i.id, i]))
  const begin = (moves.at ?? 0) - (moves.clock ?? 0)
  const W = L.width
  const H = L.height
  let out = ''
  // frame and board
  out += `<rect x="0" y="0" width="${W}" height="${H}" fill="${FRAME}"/>`
  out += `<rect x="3" y="3" width="${W - 6}" height="${H - 6 - TRAY_H}" fill="${SURFACE}"/>`
  out += `<rect x="3" y="${H - 3 - TRAY_H}" width="${W - 6}" height="${TRAY_H}" fill="#9FB0AF"/><rect x="3" y="${H - 3 - TRAY_H}" width="${W - 6}" height="1" fill="#C9D6D5"/>`
  // marker tray: three markers
  const my = H - TRAY_H - 1
  for (const [i, c] of ['#C0392B', '#2E6578', '#184538'].entries()) out += `<rect x="${W - 60 + i * 16}" y="${my + 4}" width="10" height="3" fill="${c}"/><rect x="${W - 60 + i * 16}" y="${my + 4}" width="2" height="3" fill="#EFF3F5"/>`
  COLUMNS.forEach((c, i) => {
    const x = colX(i)
    const count = items.filter(it => it.status === c.status).length
    out += `<rect x="${x}" y="${HEAD_Y}" width="${COL_W}" height="${HEAD_H}" fill="${HEADER}"/>`
    out += pixelText(`${c.label} ${count}`, { ...FONT, x: x + COL_W / 2, y: HEAD_Y + 3, fill: '#EFF3F5', align: 'middle' })
    if (i > 0) out += `<rect x="${x - COL_GAP / 2 - 1}" y="${TOP - 2}" width="1" height="${H - TOP - TRAY_H - 6}" fill="#B9C9C8"/>`
  })
  for (const n of L.notes) {
    const p = prevItem.get(n.id)
    const from = prevBy.get(n.id)
    let kind: 'stick' | 'slide' | 'none' = 'none'
    if (moves.prev) {
      if (!p) kind = 'stick'
      else if (from && (from.x !== n.x || from.y !== n.y)) kind = 'slide'
    }
    const stamp = !!moves.prev && n.status === 'done' && !!p && p.status !== 'done'
    const rework = !!moves.prev && !!p && n.rework > p.rework
    out += noteSvg(n, from, kind, stamp, rework, begin)
  }
  for (const m of L.more) {
    out += pixelText(`+${m.n} more`, { ...FONT, x: m.x + NOTE_W / 2, y: m.y + 2, fill: INK, align: 'middle' })
  }
  if (!items.length) out += pixelText('NO PLAN YET', { ...FONT, x: W / 2, y: TOP + 20, fill: '#6E7F7E', align: 'middle' })
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W * SCALE}" height="${H * SCALE}" shape-rendering="crispEdges" style="image-rendering:pixelated">${out}</svg>`
}
