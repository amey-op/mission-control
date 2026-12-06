// Budget mode: pure budget and pacing logic. No host calls, no clock reads except
// through the optional `now` argument.

export type RateLimit = { kind: string; percentUsed: number; resetsAt?: string }
export type Reading = RateLimit[]

export type BudgetWindow = {
  cap: number // points of the plan window this project may use
  baseline: number // percentUsed when the budget was set, or 0 after a restart
  resetsAt?: number // epoch ms the window restarts, when known
  carried: number // legacy stored points, cleared on restart
  last: number // last percentUsed seen
  pending?: boolean // set with no reading yet: the first reading becomes the baseline
}
export type Budget = { fiveHour?: BudgetWindow; week?: BudgetWindow; setAt: number }
export type WindowKey = 'fiveHour' | 'week'
export type Pace = 'ok' | 'slow' | 'stop'

export const KIND: Record<WindowKey, string> = { fiveHour: 'five_hour', week: 'seven_day' }
const KEYS: WindowKey[] = ['fiveHour', 'week']
export const SLOW_AT = 0.7

export type Parsed =
  | { kind: 'set'; fiveHour?: number; week?: number }
  | { kind: 'off' }
  | { kind: 'later'; text: string }
  | { kind: 'error'; message: string }

export function parseBudget(args: string): Parsed {
  const s = args.trim()
  if (!s) return { kind: 'error', message: 'usage: /budget 5h 30% week 10% | off | later <text>' }
  if (/^off$/i.test(s)) return { kind: 'off' }
  const later = /^later(?:\s+([\s\S]*))?$/i.exec(s)
  if (later) {
    const text = (later[1] ?? '').trim()
    return text ? { kind: 'later', text } : { kind: 'error', message: 'later needs text' }
  }
  const out: { fiveHour?: number; week?: number } = {}
  const re = /(5h|week|weekly|7d)\s*[:=]?\s*(\d+(?:\.\d+)?)\s*%?/gi
  const rest = s.replace(re, (_m, w: string, n: string) => {
    out[/^5h$/i.test(w) ? 'fiveHour' : 'week'] = Number(n)
    return ' '
  })
  if (rest.trim()) return { kind: 'error', message: `cannot read "${rest.trim()}"` }
  const caps = [out.fiveHour, out.week].filter((c): c is number => c !== undefined)
  if (!caps.length) return { kind: 'error', message: 'no window given' }
  if (caps.some(c => !(c > 0 && c <= 100))) return { kind: 'error', message: 'cap must be above 0 and at most 100' }
  return { kind: 'set', ...out }
}

const find = (reading: Reading | undefined, key: WindowKey) => reading?.find(r => r.kind === KIND[key])
const ms = (iso?: string) => {
  const t = iso ? Date.parse(iso) : NaN
  return Number.isNaN(t) ? undefined : t
}

export function startBudget(caps: { fiveHour?: number; week?: number }, reading: Reading | undefined, now = Date.now()): Budget {
  const b: Budget = { setAt: now }
  for (const k of KEYS) {
    const cap = caps[k]
    if (cap === undefined) continue
    const r = find(reading, k)
    const pct = r?.percentUsed ?? 0
    b[k] = { cap, baseline: pct, resetsAt: ms(r?.resetsAt), carried: 0, last: pct, ...(r ? {} : { pending: true }) }
  }
  return b
}

const restarted = (w: BudgetWindow, now: number) => w.resetsAt !== undefined && now >= w.resetsAt

// Fold a fresh reading into the stored budget (rolls restarted windows over). Call on every reading.
export function observe(b: Budget, reading: Reading, now = Date.now()): Budget {
  const next: Budget = { ...b }
  for (const k of KEYS) {
    const w = b[k]
    if (!w) continue
    const r = find(reading, k)
    if (!r) continue
    if (w.pending) {
      next[k] = { cap: w.cap, baseline: r.percentUsed, resetsAt: ms(r.resetsAt), carried: w.carried, last: r.percentUsed }
      continue
    }
    if (restarted(w, now)) {
      next[k] = { cap: w.cap, baseline: 0, resetsAt: ms(r.resetsAt), carried: 0, last: r.percentUsed }
    } else next[k] = { ...w, last: r.percentUsed, resetsAt: w.resetsAt ?? ms(r.resetsAt) }
  }
  return next
}

const spentIn = (w: BudgetWindow, r: RateLimit | undefined, now: number) => {
  if (w.pending) return 0
  // carried is legacy (old windows' use): a cap counts only the current window, so it is ignored
  if (!restarted(w, now)) return r ? Math.max(0, r.percentUsed - w.baseline) : Math.max(0, w.last - w.baseline)
  return r?.percentUsed ?? 0
}

// Points used in each current capped window since the budget was set or the window restarted.
export function spent(b: Budget, reading: Reading, now = Date.now()): { fiveHour?: number; week?: number } {
  const out: { fiveHour?: number; week?: number } = {}
  for (const k of KEYS) {
    const w = b[k]
    if (w) out[k] = round(spentIn(w, find(reading, k), now))
  }
  return out
}

const round = (n: number) => Math.round(n * 10) / 10

export function pace(b: Budget, reading: Reading, now = Date.now()): Pace {
  const s = spent(b, reading, now)
  let p: Pace = 'ok'
  for (const k of KEYS) {
    const w = b[k]
    if (!w) continue
    const ratio = (s[k] ?? 0) / w.cap
    if (ratio >= 1) return 'stop'
    if (ratio >= SLOW_AT) p = 'slow'
  }
  return p
}

// Points left in the tightest capped window; Infinity when nothing is capped.
export function remainingPoints(b: Budget, reading: Reading, now = Date.now()): number {
  const s = spent(b, reading, now)
  let left = Infinity
  for (const k of KEYS) {
    const w = b[k]
    if (w) left = Math.min(left, Math.max(0, w.cap - (s[k] ?? 0)))
  }
  return left
}

// slow: opus drops to sonnet, others stay. stop: null = no dispatch.
export function tierFor(tier: string, p: Pace): string | null {
  if (p === 'stop') return null
  if (p === 'slow' && tier === 'opus') return 'sonnet'
  return tier
}

export type Amount = { usd?: number; points?: number }

// Auto-approve only when a known estimate fits every limit we can compare it with.
export function fits(est: Amount, remaining: Amount): boolean {
  const checks: boolean[] = []
  if (est.usd !== undefined && remaining.usd !== undefined) checks.push(est.usd <= remaining.usd)
  if (est.points !== undefined && remaining.points !== undefined) checks.push(est.points <= remaining.points)
  return checks.length > 0 && checks.every(Boolean)
}

// ---- later queue ----

export type LaterItem = { id: string; reason: string; parkedAt: number; waitFor: number[] }

export function park(queue: LaterItem[], id: string, reason: string, b: Budget | undefined, now = Date.now()): LaterItem[] {
  const waitFor: number[] = []
  for (const k of KEYS) {
    const t = b?.[k]?.resetsAt
    if (t !== undefined) waitFor.push(t)
  }
  return [...queue.filter(q => q.id !== id), { id, reason, parkedAt: now, waitFor }]
}

// Resumable once every capped window it waited on has reset.
export const resumable = (item: LaterItem, now = Date.now()) => item.waitFor.every(t => now >= t)
export const dueItems = (queue: LaterItem[], now = Date.now()) => queue.filter(q => resumable(q, now))
export const unpark = (queue: LaterItem[], ids: string[]) => queue.filter(q => !ids.includes(q.id))

// ---- display ----

export function fmtTokens(n: number): string {
  if (n >= 1e6) return `${round(n / 1e6)}M`
  if (n >= 1e3) return `${Math.round(n / 1e3)}k`
  return String(Math.round(n))
}

export function budgetLine(b: Budget, reading: Reading, usd?: number, tokens?: number, now = Date.now()): string {
  const s = spent(b, reading, now)
  const parts: string[] = []
  if (b.fiveHour) parts.push(`5h ${s.fiveHour}/${b.fiveHour.cap} pts`)
  if (b.week) parts.push(`week ${s.week}/${b.week.cap} pts`)
  if (usd !== undefined) parts.push(`$${usd.toFixed(2)}`)
  if (tokens !== undefined) parts.push(`${fmtTokens(tokens)} tok`)
  return parts.join(', ')
}
