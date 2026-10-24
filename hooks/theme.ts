import type { Status, TierName } from '../types'

// One accent (amber, the console lamp), three muted tier hues, two signal colours.
// Mid-luminance on purpose so they read on both dark and light terminals.
export const C = {
  amber: '#D9A441',
  sage: '#6FBF9A',
  blue: '#6C9BD2',
  violet: '#B08FDC',
  red: '#D9695F',
} as const

export const tierColor = (t: TierName | 'other'): string =>
  t === 'haiku' ? C.sage : t === 'sonnet' ? C.blue : t === 'opus' ? C.violet : C.amber

export const STATUS_GLYPH: Record<Status, string> = { todo: '○', doing: '●', review: '◆', done: '✓' }

export const statusColor = (s: Status): string | undefined =>
  s === 'doing' ? C.amber : s === 'review' ? C.violet : s === 'done' ? C.sage : undefined

export const STATUS_LABEL: Record<Status, string> = {
  todo: 'To do',
  doing: 'In progress',
  review: 'In review',
  done: 'Done',
}

/** Pieces of a section rule such as "── PLAN ───────── 3/5", split so each can take its own style. */
export function ruleParts(title: string, width: number, right = ''): { lead: string; title: string; fill: string; right: string } {
  const lead = '── '
  const t = title.toUpperCase()
  const tail = right === '' ? '' : ` ${right}`
  const fillLen = Math.max(2, width - lead.length - t.length - 1 - tail.length)
  return { lead, title: t, fill: ' ' + '─'.repeat(fillLen), right: tail }
}

/** A slim progress meter: heavy line for done, light dashes for the rest. */
export function meter(done: number, total: number, width = 18): { on: string; off: string } {
  const n = total <= 0 ? 0 : Math.round((Math.min(done, total) / total) * width)
  return { on: '━'.repeat(n), off: '╌'.repeat(width - n) }
}

export const clip = (s: string, n: number): string => (s.length > n ? s.slice(0, Math.max(0, n - 1)) + '…' : s)

export const pad = (s: string, n: number): string => clip(s, n).padEnd(n)
export const padLeft = (s: string, n: number): string => clip(s, n).padStart(n)
