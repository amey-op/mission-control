import { PROP } from '../../theme/palette'
import { pixelText } from './pixeltext'

/** What the run has cost and how far it is. Missing numbers show as '--'. */
export type LedgerInfo = { usd?: number; tokens?: number; done: number; total: number; minutes?: number }

/** On the head's office back wall (y 272..304), between the picture (ends x 120) and the door (starts x 192). */
export const LEDGER_WALL = { x: 126, y: 274, w: 60, h: 28 } as const

const GLASS = '#06130d'
const INK = '#8fe3b0'
const DIM = '#3f7a5a'
/** Two lines on the glass, short to fit: the money ('$1.24 412k') and the progress ('3/5 12m'). */
const LINE_PITCH = 12

const ok = (n: number | undefined): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 0

export function ledgerLines(info: LedgerInfo): string[] {
  const usd = ok(info.usd) ? `$${info.usd.toFixed(2)}` : '--'
  const tok = ok(info.tokens)
    ? info.tokens >= 1e6
      ? `${(info.tokens / 1e6).toFixed(1)}M tok`
      : info.tokens >= 1000
        ? `${Math.round(info.tokens / 1000)}k tok`
        : `${Math.round(info.tokens)} tok`
    : '--'
  const done = ok(info.total) && ok(info.done) ? `${info.done}/${info.total} done` : '--'
  const min = ok(info.minutes) ? `${Math.round(info.minutes)} min` : '--'
  return [usd, tok, done, min]
}

/** A small green-on-dark CRT on the wall: cost, tokens, items done and minutes elapsed. */
export function ledgerWall(x: number, y: number, info: LedgerInfo): string {
  const { w, h } = LEDGER_WALL
  const [usd, tok, done, min] = ledgerLines(info).map(t => t.replace(/ (tok|done)$/, '').replace(/ min$/, 'm'))
  const lines = [`${usd} ${tok}`, `${done} ${min}`]
  let s = `<g shape-rendering="crispEdges">`
  s += `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${PROP.crtCreamShade}"/>`
  s += `<rect x="${x + 1}" y="${y + 1}" width="${w - 2}" height="${h - 2}" fill="${GLASS}"/>`
  lines.forEach((t, i) => {
    s += pixelText(t, { font: 'silkscreen', size: 8, x: x + 4, y: y + 2 + i * LINE_PITCH, fill: t.includes('--') ? DIM : INK })
  })
  return s + `</g>`
}
