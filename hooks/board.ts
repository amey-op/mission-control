import type { BoardEvent, CodingTier, GitMode, Handoff, Item, Presence, Role, Rules, Status, TierName, Tokens } from '../types'
import { fmtDuration, fmtUsd } from './lib'

export type { BoardEvent, GitMode, Handoff, Item, Presence, Role, Rules, Status, TierName, Tokens }

export const TIERS = ['haiku', 'sonnet', 'opus', 'codex', 'agy', 'inline'] as const
export const ROLES = ['head', 'manager', 'researcher', 'marketer', 'designer', 'builder', 'analyst', 'writer', 'reviewer'] as const

const PERSONA: Record<Role, string> = {
  head: 'head of the floor: set direction, decide trade-offs and keep the work coherent',
  manager: 'manager: coordinate the steps, keep scope tight and flag blockers early',
  researcher: 'researcher: find and check facts, cite where they came from, and do not guess',
  marketer: 'marketer: write for the audience and the outcome, clear and persuasive without hype',
  designer: 'designer: care about layout, clarity and consistency, and keep to the existing look',
  builder: 'builder: implement exactly what is asked, small and working, with tests where they fit',
  analyst: 'analyst: measure and compare, show the numbers, and say how sure you are',
  writer: 'writer: plain, accurate, well-organised prose, no filler',
  reviewer: 'reviewer: check the work against the goal by evidence and report what is wrong, not what is fine',
}

/** Pull an optional '[role]' prefix off a goal; other tags in it (old '[role · WO]' items) are dropped with it. */
export function parseGoalPrefix(goal: string): { role?: Role; goal: string } {
  const m = /^\s*\[([^\]]{1,40})\]\s*/.exec(goal)
  if (!m) return { goal }
  let role: Role | undefined
  for (const part of (m[1] ?? '').split(/[·|,/]/).map(s => s.trim())) role ??= ROLES.find(r => r === part.toLowerCase())
  if (!role) return { goal }
  return { role, goal: goal.slice(m[0].length) }
}
/** Said to every worker and reviewer, and in the lead's protocol: no AI credit anywhere in the project. */
export const NO_AI_CREDIT =
  'Never add AI attribution anywhere: no Co-Authored-By trailer, no "Generated with" footer, no author or credit line naming an AI, in code, docs, commit messages, pull request text or comments.'
export const MAX_ITEMS = 12
export const MAX_PARALLEL_WORKERS = 4
/** The one rework cap. commands/ship.md refers to this by name instead of repeating the number. */
export const REWORK_CAP = 1
/** /ship auto-approves a plan estimated under this many USD, unless the command or the project config sets another limit. */
export const SHIP_LIMIT_USD = 20

/** An item's goal is the worker's whole brief, so it may be long; past this it is cut (700 cut real briefs mid-sentence). */
export const GOAL_CAP = 2400

const str = (v: unknown, max: number): string => (typeof v === 'string' ? v.trim().slice(0, max) : '')
const strs = (v: unknown, max: number, each: number): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').map(x => x.trim().slice(0, each)).slice(0, max) : []

const normPath = (p: string): string => p.replace(/\\/g, '/').replace(/^\.\//, '').toLowerCase()

// ---------- plan intake and checks ----------

/** Coerce whatever the model sent as plan items into well-formed Items. */
export function normalizeItems(raw: unknown, now: number): Item[] {
  if (!Array.isArray(raw)) return []
  return raw.slice(0, MAX_ITEMS + 5).map((r, i) => {
    const o = (typeof r === 'object' && r !== null ? r : {}) as Record<string, unknown>
    const tier = TIERS.find(t => t === o.tier) ?? 'sonnet'
    const size = o.size === 'S' || o.size === 'L' ? o.size : 'M'
    const parsed = parseGoalPrefix(str(o.goal, GOAL_CAP))
    const role = ROLES.find(r => r === o.role) ?? parsed.role
    return {
      id: str(o.id, 12) || `P${i + 1}`,
      title: str(o.title, 80) || `Item ${i + 1}`,
      goal: parsed.goal,
      files: strs(o.files, 12, 160),
      deps: strs(o.deps, 12, 12),
      tier,
      size,
      ...(role ? { role } : {}),
      check: str(o.check, 240),
      status: 'todo' as const,
      rework: 0,
      notes: '',
      addedAt: now,
    }
  })
}

export function filesOverlap(a: Item, b: Item): boolean {
  const bf = new Set(b.files.map(normPath))
  return a.files.some(f => bf.has(normPath(f)))
}

export function validatePlan(items: readonly Item[]): { errors: string[]; warnings: string[] } {
  const errors: string[] = []
  const warnings: string[] = []
  if (items.length === 0) errors.push('The plan has no items.')
  if (items.length > MAX_ITEMS) errors.push(`Too many items (${items.length}); keep it to ${MAX_ITEMS} or fewer, fewer and larger is better.`)

  const ids = new Set<string>()
  for (const it of items) {
    if (ids.has(it.id)) errors.push(`Duplicate id ${it.id}.`)
    ids.add(it.id)
  }
  for (const it of items) {
    for (const d of it.deps) {
      if (d === it.id) errors.push(`${it.id} depends on itself.`)
      else if (!ids.has(d)) errors.push(`${it.id} depends on unknown item ${d}.`)
    }
  }

  // cycle check (depth-first)
  const byId = new Map(items.map(i => [i.id, i]))
  const state = new Map<string, 1 | 2>()
  const visit = (id: string): boolean => {
    if (state.get(id) === 2) return false
    if (state.get(id) === 1) return true
    state.set(id, 1)
    for (const d of byId.get(id)?.deps ?? []) if (byId.has(d) && visit(d)) return true
    state.set(id, 2)
    return false
  }
  if (items.some(i => visit(i.id))) errors.push('The dependencies contain a cycle.')

  for (let i = 0; i < items.length; i++) {
    for (let j = i + 1; j < items.length; j++) {
      const a = items[i]
      const b = items[j]
      if (a && b && filesOverlap(a, b) && !a.deps.includes(b.id) && !b.deps.includes(a.id)) {
        warnings.push(`${a.id} and ${b.id} touch the same files, so they will run one after the other.`)
      }
    }
  }
  return { errors, warnings }
}

/** Items that can start now: deps done, no file clash with running or already chosen items, room under the cap. */
export function nextRunnable(items: readonly Item[], cap = MAX_PARALLEL_WORKERS): string[] {
  const doing = items.filter(i => i.status === 'doing')
  const chosen: Item[] = []
  for (const it of items) {
    if (doing.length + chosen.length >= cap) break
    if (it.status !== 'todo' || it.tier === 'inline') continue
    if (!it.deps.every(d => items.find(x => x.id === d)?.status === 'done')) continue
    if ([...doing, ...chosen].some(o => filesOverlap(it, o))) continue
    chosen.push(it)
  }
  return chosen.map(i => i.id)
}

export function canStart(items: readonly Item[], id: string, cap = MAX_PARALLEL_WORKERS, order: readonly CodingTier[] = DEFAULT_CODING_ORDER): string | null {
  const it = items.find(i => i.id === id)
  if (!it) return `${id}: no such item.`
  const refusal = tierRefusal(it, order)
  if (refusal) return refusal
  if (it.status !== 'todo') return `${id}: is ${it.status}, not todo.`
  if (it.tier === 'inline') return `${id}: is marked inline, do it yourself and then call review accept.`
  const open = it.deps.filter(d => items.find(x => x.id === d)?.status !== 'done')
  if (open.length > 0) return `${id}: waiting for ${open.join(', ')}.`
  const doing = items.filter(i => i.status === 'doing')
  if (doing.length >= cap) return `${id}: ${cap} workers are already running.`
  const clash = doing.find(o => filesOverlap(it, o))
  if (clash) return `${id}: touches the same files as running ${clash.id}; dispatch it after ${clash.id} finishes.`
  return null
}

export const escalate = (tier: TierName): TierName =>
  tier === 'haiku' || tier === 'codex' || tier === 'agy' ? 'sonnet' : tier === 'sonnet' ? 'opus' : 'inline'

export const DEFAULT_CODING_ORDER: CodingTier[] = ['codex', 'agy', 'claude']

function describeCodingOrder(order: readonly CodingTier[]): string {
  return order.length === 1 ? `${order[0]} only` : order.join(' -> ')
}

export function tierRefusal(item: Pick<Item, 'id' | 'tier'>, order: readonly CodingTier[]): string | null {
  const { id, tier } = item
  if ((tier !== 'codex' && tier !== 'agy') || order.includes(tier)) return null
  return `Plan refused: item ${id} is on ${tier} but this project's coding order is ${describeCodingOrder(order)}. Re-propose on sonnet.`
}

export function tierGate(
  items: readonly Pick<Item, 'id' | 'tier' | 'role'>[],
  codingOrder: readonly CodingTier[] | undefined,
  usagePct: number | undefined,
): { ok: true } | { ok: false; msg: string } {
  for (const item of items) {
    const msg = tierRefusal(item, codingOrder ?? DEFAULT_CODING_ORDER)
    if (msg) return { ok: false, msg }
  }
  const tier = codingOrder?.[0]
  if ((tier !== 'codex' && tier !== 'agy') || usagePct === undefined || !Number.isFinite(usagePct) || usagePct >= 90) return { ok: true }
  const item = items.find(i => i.tier === 'sonnet' && (i.role === 'builder' || i.role === undefined))
  if (!item) return { ok: true }
  return { ok: false, msg: `Auto-approve refused: item ${item.id} is on sonnet but ${tier} usage is ${usagePct}%. Re-propose with tier ${tier}.` }
}

/** A stored coding order, checked: known tiers only, no repeats, at least one; anything else gives the default. */
export function parseCodingOrder(v: unknown): CodingTier[] {
  if (!Array.isArray(v)) return [...DEFAULT_CODING_ORDER]
  const out: CodingTier[] = []
  for (const x of v) if ((x === 'codex' || x === 'agy' || x === 'claude') && !out.includes(x)) out.push(x)
  return out.length > 0 ? out : [...DEFAULT_CODING_ORDER]
}

/** Where an item goes when its coding tier is unavailable: the next tier in the order, ending at sonnet. */
export function nextCodingTier(tier: TierName, order: readonly CodingTier[] = DEFAULT_CODING_ORDER): TierName {
  const i = order.indexOf(tier as CodingTier)
  const next = i < 0 ? undefined : order[i + 1]
  return next === 'codex' || next === 'agy' ? next : 'sonnet'
}

/** agy thinking level by item size: S and M high, L xhigh; an item already sent back once reruns at xhigh. */
export const agyLevel = (it: Pick<Item, 'size' | 'rework'>): 'high' | 'xhigh' => (it.size === 'L' || it.rework > 0 ? 'xhigh' : 'high')

/** The tier for an 'escalate' verdict. A codex or agy item that is unavailable moves to the next tier in the order. An agy item that
 *  merely did poorly reruns once at xhigh (its rework count rises) before it falls back. */
export function escalateTier(it: Pick<Item, 'tier' | 'rework' | 'handoff'>, order: readonly CodingTier[] = DEFAULT_CODING_ORDER): TierName {
  if (it.tier === 'agy' && order.includes('agy') && it.rework === 0 && !codexFallback({ tier: it.tier, handoff: it.handoff })) return 'agy'
  if (it.tier === 'codex' || it.tier === 'agy') return nextCodingTier(it.tier, order)
  return escalate(it.tier)
}

// ---------- worker briefs and handoffs ----------

/** Models for the worker spawn, kept in one place. The Agent tool takes only the aliases (sonnet, opus, haiku, fable)
 *  and refuses an exact id, so the spawn fails before the worker starts. */
export const TIER_MODELS = { haiku: 'haiku', sonnet: 'sonnet', opus: 'opus', codex: 'haiku', agy: 'haiku' } as const
/** The model id to spawn for a tier; inline work stays on the main chat, so it has none. */
export const tierModel = (tier: TierName): string | undefined => (tier === 'inline' ? undefined : TIER_MODELS[tier])

export const HANDOFF_CAP = 400
const cap = (s: string): string => (s.length > HANDOFF_CAP ? `${s.slice(0, HANDOFF_CAP - 1)}…` : s)

/** The brief carries the item only; deps' hand-off summaries are the only outside context, each capped. */
export function briefFor(goal: string, it: Item, workdir?: string, deps: readonly Item[] = []): string {
  const depLines = deps.filter(d => d.handoff?.summary).map(d => `Hand-off from ${d.id}: ${cap(d.handoff!.summary)}`)
  const codex = it.tier === 'codex' || it.tier === 'agy'
  const folderCheck = codex
    ? 'If the current folder is different, stop'
    : 'First run pwd and git rev-parse --show-toplevel; if neither is that folder, stop'
  const lines = [
    it.role ? `Role: you are the ${PERSONA[it.role]}.` : '',
    `You are a worker on item ${it.id} of a larger job: ${goal.slice(0, 200)}`,
    `Your item: ${it.title}`,
    it.goal ? `Goal: ${it.goal}` : '',
    workdir
      ? `Project folder: ${workdir}. Work ONLY inside it; every path below is relative to it. ${folderCheck} and report instead of editing anything.`
      : '',
    it.files.length > 0 ? `Files you may touch: ${it.files.join(', ')}. Do not touch other files.` : 'Touch only what this item needs.',
    codex
      ? 'Do not run git. Leave other uncommitted changes alone.'
      : 'Never run git write commands (add, commit, checkout, switch, branch, reset, stash, push, merge, rebase). Leave other uncommitted changes alone; the harness handles git.',
    NO_AI_CREDIT,
    it.check ? `Acceptance check: ${it.check}` : '',
    ...depLines,
    it.notes ? `Earlier review notes to address: ${cap(it.notes)}` : '',
    it.handoff ? `Your previous attempt said: ${cap(it.handoff.summary)}` : '',
    'Do not spawn other agents. Keep tool output short. When finished, end with exactly this block (under 120 words in total):',
    'HANDOFF',
    'summary: <what you did>',
    codex ? 'files: <files changed>' : 'files: <files changed, from git status or git diff --stat>',
    'checks: <what you ran and the result>',
    'issues: <anything unfinished or risky, or none>',
  ]
  return lines.filter(Boolean).join('\n')
}

/** Reviewer brief: item, its hand-off, files and check; read the diff of those files, not the tree. */
export function reviewBriefFor(it: Item, workdir?: string): string {
  const files = it.files.join(' ')
  const lines = [
    `Role: you are the ${PERSONA.reviewer}.`,
    `Review item ${it.id}: ${it.title}`,
    it.goal ? `Goal: ${it.goal}` : '',
    it.handoff ? `Hand-off: ${cap(it.handoff.summary)}${it.handoff.checks ? ` | checks: ${cap(it.handoff.checks)}` : ''}` : '',
    workdir ? `Project folder: ${workdir}. Work ONLY inside it.` : '',
    it.files.length > 0
      ? `Files: ${it.files.join(', ')}. Read the diff of those files only: git diff -- ${files} (read-only). Do not read the whole tree.`
      : 'Read only the diff of what changed (git diff, read-only). Do not read the whole tree.',
    it.check ? `Check: ${it.check}. Run it with the cheapest command that proves it (one test file or one type check, not the full suite).` : '',
    'Never edit files or run git write commands. Keep tool output short.',
    'Report what is wrong, not what is fine. End with a line "VERDICT: accept" or "VERDICT: rework" plus the notes.',
  ]
  return lines.filter(Boolean).join('\n')
}

type WorkerHandoff = Handoff & { status?: string }

export function codexFallback(item: { tier: TierName; handoff?: WorkerHandoff }): boolean {
  return (item.tier === 'codex' || item.tier === 'agy') &&
    (item.handoff?.status === 'blocked' || (item.handoff?.issues ?? '').trim().toLowerCase().startsWith(`${item.tier} unavailable`))
}

export function parseHandoff(answer: string): WorkerHandoff {
  const idx = answer.lastIndexOf('HANDOFF')
  const block = idx >= 0 ? answer.slice(idx + 7) : ''
  const pick = (k: string): string => {
    const m = new RegExp(`^\\s*${k}:\\s*(.*)$`, 'im').exec(block)
    return (m?.[1] ?? '').trim().slice(0, 300)
  }
  const summary = pick('summary')
  const status = pick('status').toLowerCase()
  if (!summary) {
    return {
      summary: answer.replace(/\s+/g, ' ').trim().slice(0, 400) || '(no output)',
      files: '', checks: '', issues: pick('issues') || 'worker gave no HANDOFF block',
      ...(status ? { status } : {}),
    }
  }
  return { summary, files: pick('files'), checks: pick('checks'), issues: pick('issues') || 'none', ...(status ? { status } : {}) }
}

export function planTable(items: readonly Item[]): string {
  return items
    .map(
      i =>
        `${i.id} [${i.tier} ${i.size}] ${i.title} | status: ${i.status}${i.deps.length ? ` | deps: ${i.deps.join(',')}` : ''}${i.files.length ? ` | files: ${i.files.join(', ')}` : ''}`,
    )
    .join('\n')
}

export const reviewSig = (items: readonly Item[]): string =>
  items
    .filter(i => i.status === 'review')
    .map(i => `${i.id}:${i.rework}`)
    .join(',')

/** Wake the lead as soon as a handoff is waiting that was not announced yet, even while others still run. */
export function reviewWake(items: readonly Item[], lastSig: string): { text: string; sig: string } | null {
  const sig = reviewSig(items)
  if (sig === '') return null
  const seen = new Set(lastSig.split(',').filter(Boolean))
  const fresh = items.filter(i => i.status === 'review' && !seen.has(`${i.id}:${i.rework}`))
  if (fresh.length === 0) return null
  return { text: wakeText(items, fresh.map(i => i.id)), sig }
}

export function wakeText(items: readonly Item[], only?: readonly string[]): string {
  const inReview = items.filter(i => i.status === 'review' && (only === undefined || only.includes(i.id)))
  const running = items.filter(i => i.status === 'doing').map(i => i.id)
  const lines = inReview.map(
    i =>
      `${i.id} (${i.tier}): ${i.handoff?.summary ?? ''} | files: ${i.handoff?.files ?? ''} | checks: ${i.handoff?.checks ?? ''} | issues: ${i.handoff?.issues ?? ''}`,
  )
  const next = nextRunnable(items)
  return [
    'Mission Control: new handoffs to review:',
    ...lines,
    running.length > 0 ? `Still running: ${running.join(', ')}.` : 'Nothing else is running.',
    `Review ${inReview.length === 1 ? 'this now' : 'these now'} with mcp__mission-control__review (accept, rework with notes, or escalate) without waiting for the rest. Verify by evidence (diff stat, test output), not by re-reading everything.`,
    next.length > 0 ? `Dispatch anything their acceptance unblocks (runnable now: ${next.join(', ')}) in one dispatch call.` : 'If their acceptance unblocks nothing, say whether anything is left.',
  ].join('\n')
}

export function approvedText(goal: string, items: readonly Item[]): string {
  return [
    'Plan approved (this is the plan after my edits). Proceed now.',
    `Goal: ${goal}`,
    planTable(items),
    `Dispatch every runnable item in one mcp__mission-control__dispatch call (up to ${MAX_PARALLEL_WORKERS}), then stop and wait; the plugin will message you when workers finish. Do inline items yourself.`,
  ].join('\n')
}

// ---------- price estimate (rough, labelled as such in the UI) ----------

type Price = { in: number; out: number; cr: number; cw: number }
// $ per million tokens (input, output, cache read, cache write 5m). From the pricing page read on 2026-10-19;
// estimates, verify before trusting. Versions matter: Haiku 5.5 is a tenth of Haiku 4.5.
export const PRICES: Record<
  'haiku4' | 'haiku5' | 'sonnet4' | 'sonnet5' | 'opus5' | 'opus55' | 'fable',
  Price
> = {
  haiku4: { in: 1, out: 5, cr: 0.1, cw: 1.25 },
  haiku5: { in: 0.1, out: 0.5, cr: 0.01, cw: 0.125 }, // prompts up to 100K tokens
  sonnet4: { in: 3, out: 15, cr: 0.3, cw: 3.75 },
  sonnet5: { in: 2, out: 10, cr: 0.1, cw: 2.5 },
  opus5: { in: 5, out: 25, cr: 0.5, cw: 6.25 },
  opus55: { in: 4, out: 20, cr: 0.2, cw: 5 },
  fable: { in: 10, out: 50, cr: 0.25, cw: 12.5 },
}
export type PriceKey = keyof typeof PRICES

/** Pick the rate card from the model id (an alias without a version means the newest). */
export function priceKey(model: string): PriceKey {
  const m = model.toLowerCase()
  if (/haiku/.test(m)) return /haiku-?[34]/.test(m) ? 'haiku4' : 'haiku5'
  if (/sonnet/.test(m)) return /sonnet-?[34]/.test(m) ? 'sonnet4' : 'sonnet5'
  if (/fable|mythos/.test(m)) return 'fable'
  return /opus-?5-?5/.test(m) || !/opus-?[45]/.test(m) ? 'opus55' : 'opus5'
}

export function costOf(t: Tokens, key: PriceKey): number {
  const p = PRICES[key]
  return (t.input * p.in + t.output * p.out + t.cacheRead * p.cr + t.cacheWrite * p.cw) / 1e6
}

/** One worker's cost and the part that is cache writes (mostly its start-up context). */
export function workerCost(it: Item): { usd: number; startup: number } {
  if (!it.usage) return { usd: 0, startup: 0 }
  const key = priceKey(it.model ?? 'sonnet')
  return { usd: costOf(it.usage, key), startup: (it.usage.cacheWrite * PRICES[key].cw) / 1e6 }
}

/** Worker time summed, the same time with overlaps merged, and the difference (what running in parallel saved). */
export function parallelism(items: readonly Item[]): { sumMs: number; wallMs: number; savedMs: number } {
  const spans = items
    .filter(i => i.ownerKind === 'agent' && i.startedAt !== undefined && (i.reviewAt ?? i.endedAt) !== undefined)
    .map(i => [i.startedAt ?? 0, i.reviewAt ?? i.endedAt ?? 0] as const)
    .filter(([s, e]) => e > s)
    .sort((a, c) => a[0] - c[0])
  let sum = 0
  let wall = 0
  let curEnd = -Infinity
  for (const [s, e] of spans) {
    sum += e - s
    wall += e - Math.max(s, curEnd)
    curEnd = Math.max(curEnd, e)
  }
  return { sumMs: sum, wallMs: wall, savedMs: Math.max(0, sum - wall) }
}

export type Savings = {
  saved: number
  workerActual: number
  workerAtHarness: number
  startup: number
  coord: number
  savedMs: number
  verdict: string
}

export function estimateSavings(items: readonly Item[], harnessModel: string, mainTokens: Tokens): Savings {
  const hk = priceKey(harnessModel)
  let actual = 0
  let atHarness = 0
  let startup = 0
  for (const it of items) {
    if (!it.usage) continue
    const w = workerCost(it)
    actual += w.usd
    startup += w.startup
    atHarness += costOf(it.usage, hk)
  }
  const saved = atHarness - actual
  const coord = costOf(mainTokens, hk)
  const savedMs = parallelism(items).savedMs
  const verdict =
    atHarness === 0
      ? 'No worker usage recorded, nothing to compare.'
      : saved > 0 || savedMs > 0
        ? `Estimated saving about ${fmtUsd(Math.max(0, saved))} and ${fmtDuration(savedMs)} against doing the same work inline.`
        : 'No estimated saving: the workers cost about what inline would and nothing overlapped.'
  return { saved, workerActual: actual, workerAtHarness: atHarness, startup, coord, savedMs, verdict }
}

// ---------- shared board: events in, items out ----------

/** Replay events (any order) into items; the earliest claim wins. */
export function replayEvents(events: readonly BoardEvent[]): Item[] {
  const sorted = [...events].sort((a, b) => a.t - b.t || (a.by + a.type).localeCompare(b.by + b.type))
  const items = new Map<string, Item>()
  for (const ev of sorted) {
    if (ev.type === 'add' && ev.item) {
      if (!items.has(ev.item.id)) items.set(ev.item.id, { ...ev.item, status: 'todo', addedAt: ev.t, rework: ev.item.rework ?? 0, notes: ev.item.notes ?? '' })
      continue
    }
    const it = items.get(ev.id)
    if (!it) continue
    if (ev.type === 'claim' && !it.owner) {
      items.set(it.id, { ...it, owner: ev.chat ?? ev.by, ownerKind: 'chat' })
    } else if (ev.type === 'assign' && ev.chat) {
      items.set(it.id, { ...it, assignedTo: ev.chat, owner: it.owner ?? ev.chat, ownerKind: 'chat' })
    } else if (ev.type === 'status' && ev.status) {
      items.set(it.id, {
        ...it,
        status: ev.status,
        startedAt: ev.status === 'doing' ? (it.startedAt ?? ev.t) : it.startedAt,
        reviewAt: ev.status === 'review' ? ev.t : ev.status === 'todo' ? undefined : it.reviewAt,
        endedAt: ev.status === 'done' ? ev.t : ev.status === 'todo' ? undefined : it.endedAt,
        notes: ev.status === 'todo' && ev.text ? ev.text : it.notes,
        rework: ev.status === 'todo' && ev.text ? it.rework + 1 : it.rework,
      })
    } else if (ev.type === 'handoff' && ev.handoff) {
      items.set(it.id, { ...it, handoff: ev.handoff })
    } else if (ev.type === 'note' && ev.text) {
      items.set(it.id, { ...it, notes: ev.text })
    }
  }
  return [...items.values()]
}

export const isOnline = (p: Presence, now: number): boolean => now - p.updatedAt < 20000

// ---------- timeline ----------

export function timelineRows(items: readonly Item[], now: number, width = 24): { label: string; bar: string }[] {
  const starts = items.map(i => i.addedAt ?? i.startedAt ?? now)
  const ends = items.map(i => i.endedAt ?? now)
  const min = Math.min(now, ...starts)
  const max = Math.max(now, ...ends)
  const span = Math.max(1, max - min)
  const cell = (t: number) => Math.max(0, Math.min(width - 1, Math.floor(((t - min) / span) * (width - 1))))

  return items.map(i => {
    const cells = Array.from({ length: width }, () => ' ')
    const added = cell(i.addedAt ?? i.startedAt ?? now)
    const started = i.startedAt === undefined ? undefined : cell(i.startedAt)
    const ended = cell(i.endedAt ?? now)
    for (let c = added; c <= (started ?? ended); c++) cells[c] = '·'
    if (started !== undefined) {
      for (let c = started; c <= ended; c++) cells[c] = i.status === 'review' ? '▓' : '█'
      if (i.status === 'done') cells[ended] = '✔'
    }
    return { label: `${i.id} ${i.title}`.slice(0, 18).padEnd(18), bar: cells.join('') }
  })
}

// ---------- prompts for the orchestrate protocol ----------

export function rulesText(rules: Rules): string {
  const git: Record<GitMode, string> = {
    leave: 'Git: do not create commits, branches or pull requests. Leave every change uncommitted in the working tree.',
    commit: 'Git: after every item is accepted, make one commit on the CURRENT branch. Do not switch branches, do not push, no pull request.',
    branch:
      'Git: before dispatching, create and switch to a new branch named orch/<short-goal-slug> from the current branch. After every item is accepted make one commit there. Do not push, no pull request.',
    items:
      'Git: workers share one working tree, so they never run git. After you accept an item, put ONLY that item files on their own branch: git switch -c orch/<item-id>-<slug> from the base branch (uncommitted files of other items carry over untouched), git add the item files by name, commit, push, then open a pull request against the base branch whose description lists the item, its files and the check results. Merge a pull request only after you have run the item checks yourself and they pass, and keep the branch (never delete it, locally or on the remote); then switch back to the base branch and pull. Tell the user each pull request link and merge result.',
    pr: 'Git: before dispatching, create and switch to a new branch named orch/<short-goal-slug> from the current branch. After every item is accepted make one commit, push the branch and open a pull request against the base branch with a short description. Tell the user the link.',
  }
  return [
    'Folder and git rules (set by the user in Mission Control, follow them exactly):',
    '- Before planning, find the project folder the user is working in (run git rev-parse --show-toplevel there) and pass it to propose_plan as workdir, an absolute path. All plan file paths are relative to it. Workers run in it and may only edit inside it. Do your own reading and review there too, never in another copy of the project (for example a OneDrive copy next to a local clone). If more than one copy exists, ask the user which one first.',
    '- In the plan, list uncommitted files that already exist in the working tree (git status). Never stage, commit, revert or touch changes you did not make.',
    '- Workers never run git write commands. Only you run git, as below.',
    '- ' + NO_AI_CREDIT,
    '- ' + git[rules.git],
  ].join('\n')
}

export const orchText = (rules: Rules): string => `${ORCH_TEXT}\n${rulesText(rules)}`

/** The lead's coding-tier rule for the user's order (codex, agy, claude), with both usage commands when a root is given. */
export function codingOrderLine(order: readonly CodingTier[], pluginRoot?: string): string {
  const external = order.filter(tier => tier !== 'claude')
  const off = (['codex', 'agy'] as const).filter(tier => !external.includes(tier))
  const disabled = off.length > 0 ? `, ${off.join(' and ')} ${off.length === 1 ? 'is' : 'are'} off` : ''
  const line = `Coding order: ${describeCodingOrder(order)}${disabled} ('claude' means sonnet).`
  if (external.length === 0) return line + ' For raw coding use sonnet.'
  const cmds = pluginRoot ? ` Usage: ${external.map(tier => `node "${pluginRoot}/scripts/${tier}.js" usage`).join('; ')}.` : ''
  const handoffs = external.map(tier => `'${tier} unavailable'`).join(' or ')
  return `${line} For raw coding use the first tier in that order whose usage is ok.${cmds} ` +
    `Review: a ${handoffs} hand-off escalates to the next tier in the order, ending at sonnet.`
}

export const ORCH_TEXT = [
  'Mission Control orchestrate mode is ON for this task. You are the harness: plan, delegate, review. Do not start the work yourself.',
  '0. The tools below are deferred: load them first with ToolSearch (query select:mcp__mission-control__propose_plan,mcp__mission-control__dispatch,mcp__mission-control__review,mcp__mission-control__board_status).',
  '1. Call mcp__mission-control__propose_plan with a goal and items (id, title, goal, files, deps, tier, size, check; optional role: head, manager, researcher, marketer, designer, builder, analyst, writer or reviewer, or "[role]" at the start of the goal). Item rules (tiers, sizes, exact files, deps, checks) are in hooks/roles/planner.md: when a goal has more than 3 items, ask mission-control:planner for the plan. Then STOP and wait for the user to approve.',
  '2. After approval, call mcp__mission-control__dispatch with all runnable item ids in one call (max 4 run at once), then stop and wait: the plugin messages you as soon as any worker hands off, even while others still run.',
  `3. Review each handoff as soon as it arrives, without waiting for the rest of the batch, with mcp__mission-control__review (accept, rework with notes, or escalate). Check by evidence such as diff stat or test output, not by re-reading everything. Max ${REWORK_CAP} rework${REWORK_CAP === 1 ? '' : 's'} per item. After each acceptance, dispatch any items it unblocks.`,
  '4. Do inline items yourself, then review accept them. When everything is done, give a short final report. If the plan is rejected, stop and ask what to change.',
].join('\n')

// ---------- a worker (or reviewer) turn finished ----------

export type WorkerUsage = {
  input_tokens: number
  output_tokens: number
  cache_read_input_tokens: number
  cache_creation_input_tokens: number
  model: string
}

/** Fold a finished subagent turn into the board: usage, handoff, status; or reviewer notes. */
export function applyAgentDone(
  items: readonly Item[],
  agentId: string,
  answer: string,
  usage: WorkerUsage | undefined,
  at: number,
): { items: Item[]; kind: 'worker' | 'reviewer' | 'none'; id?: string } {
  const worker = items.find(i => i.owner === agentId)
  if (worker) {
    const next = items.map(x => {
      if (x.id !== worker.id) return x
      const u = x.usage ?? { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }
      const wasDoing = x.status === 'doing'
      return {
        ...x,
        usage: usage
          ? {
              input: u.input + usage.input_tokens,
              output: u.output + usage.output_tokens,
              cacheRead: u.cacheRead + usage.cache_read_input_tokens,
              cacheWrite: u.cacheWrite + usage.cache_creation_input_tokens,
            }
          : u,
        model: usage?.model ?? x.model,
        status: wasDoing ? ('review' as const) : x.status,
        handoff: wasDoing ? parseHandoff(answer) : x.handoff,
        reviewAt: wasDoing ? at : x.reviewAt,
        endedAt: wasDoing ? at : x.endedAt,
      }
    })
    return { items: next, kind: 'worker', id: worker.id }
  }
  const reviewed = items.find(i => i.reviewerAgent === agentId)
  if (reviewed) {
    const notes = answer.replace(/\s+/g, ' ').trim().slice(0, 300)
    return { items: items.map(x => (x.id === reviewed.id ? { ...x, reviewNotes: notes } : x)), kind: 'reviewer', id: reviewed.id }
  }
  return { items: [...items], kind: 'none' }
}

// ---------- timeline as proportional segments (percent of the whole span) ----------

export type Segment = {
  id: string
  title: string
  tier: TierName
  status: Status
  pre: number
  queued: number
  work: number
  review: number
}

export function timelineSegments(items: readonly Item[], now: number): { rows: Segment[]; spanMs: number } {
  const starts = items.map(i => i.addedAt ?? i.startedAt ?? now)
  const ends = items.map(i => i.endedAt ?? now)
  const min = Math.min(now, ...starts)
  const max = Math.max(now, ...ends)
  const span = Math.max(1, max - min)
  // The surface only takes whole-number percentages, so positions are rounded and widths are differences of positions.
  const pos = (t: number) => Math.max(0, Math.min(100, Math.round(((t - min) / span) * 100)))

  const rows = items.map(i => {
    const t0 = i.addedAt ?? i.startedAt ?? min
    const tw = i.startedAt
    const tr = i.reviewAt
    const te = i.endedAt
    const p0 = pos(t0)
    let queued = 0
    let work = 0
    let review = 0
    if (tw === undefined) {
      queued = pos(now) - p0
    } else {
      const pw = pos(tw)
      queued = pw - p0
      const workEnd = tr ?? (i.status === 'done' ? (te ?? tw) : now)
      const pe = pos(workEnd)
      work = pe - pw
      if (tr !== undefined) review = pos(i.status === 'done' ? (te ?? tr) : now) - pe
      if (i.status === 'done' && work === 0 && review === 0) work = 1
    }
    queued = Math.max(0, queued)
    work = Math.max(0, work)
    review = Math.max(0, review)
    const over = p0 + queued + work + review - 100
    return { id: i.id, title: i.title, tier: i.tier, status: i.status, pre: over > 0 ? Math.max(0, p0 - over) : p0, queued, work, review }
  })
  return { rows, spanMs: span }
}

// ---------- mirror the local orchestrator plan onto the shared board ----------

export type MirrorSeen = Record<string, string>
const mirrorKey = (i: Item): string => `${i.status}|${i.rework}|${i.handoff?.summary ?? ''}`

/**
 * Events that bring the shared board up to date with the local plan. Only a change on the local side is posted, so a
 * click made on the shared board is never overwritten, and a fresh plan never wipes progress already on the board.
 */
export function mirrorEvents(
  local: readonly Item[],
  shared: readonly Item[],
  seen: MirrorSeen,
): { events: Omit<BoardEvent, 't' | 'by'>[]; seen: MirrorSeen } {
  const events: Omit<BoardEvent, 't' | 'by'>[] = []
  const next: MirrorSeen = { ...seen }
  const byId = new Map(shared.map(i => [i.id, i]))
  for (const it of local) {
    const key = mirrorKey(it)
    const s = byId.get(it.id)
    if (!s) {
      events.push({ type: 'add', id: it.id, item: { ...it, status: 'todo', owner: undefined, ownerKind: undefined } })
      if (it.handoff) events.push({ type: 'handoff', id: it.id, handoff: it.handoff })
      if (it.status !== 'todo') events.push({ type: 'status', id: it.id, status: it.status })
      next[it.id] = key
      continue
    }
    const before = seen[it.id]
    if (before === key) continue
    if (before === undefined && (it.status === 'todo' || s.status === it.status)) {
      next[it.id] = key
      continue
    }
    if (it.handoff && JSON.stringify(it.handoff) !== JSON.stringify(s.handoff)) {
      events.push({ type: 'handoff', id: it.id, handoff: it.handoff })
    }
    if (s.status !== it.status) {
      events.push({ type: 'status', id: it.id, status: it.status, text: it.status === 'todo' ? it.notes || 'rework' : undefined })
    }
    next[it.id] = key
  }
  return { events, seen: next }
}

// ---------- a project can pin its own board, git rule and orchestrate mode ----------

/** Budgets for the circuit breaker (hooks/breaker.ts): context tokens a worker or the whole run may add, and whether a
 *  worker past every warning may be stopped. */
export type Budgets = { agentTokens?: number; runTokens?: number; allowStop?: boolean }
export type ProjectConfig = { board?: string; git?: GitMode; orchestrate?: boolean; autoApprove?: boolean; codingOrder?: string[]; budgets?: Budgets; shipLimitUsd?: number }

/** Reads the text of .mission-control.json; anything malformed is ignored. */
export function parseProjectConfig(text: string): ProjectConfig {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return { budgets: { allowStop: true }, shipLimitUsd: SHIP_LIMIT_USD }
  }
  if (typeof raw !== 'object' || raw === null) return { budgets: { allowStop: true }, shipLimitUsd: SHIP_LIMIT_USD }
  const o = raw as Record<string, unknown>
  const out: ProjectConfig = {}
  if (typeof o.board === 'string' && /^[A-Za-z0-9_-]{1,40}$/.test(o.board.trim())) out.board = o.board.trim()
  if (o.git === 'leave' || o.git === 'commit' || o.git === 'branch' || o.git === 'pr' || o.git === 'items') out.git = o.git
  if (typeof o.orchestrate === 'boolean') out.orchestrate = o.orchestrate
  if (o.autoApprove === true) out.autoApprove = true
  if (Array.isArray(o.codingOrder) && o.codingOrder.every(t => typeof t === 'string')) out.codingOrder = o.codingOrder
  const pos = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : undefined)
  const budgets: Budgets = { allowStop: true }
  if (typeof o.budgets === 'object' && o.budgets !== null) {
    const bu = o.budgets as Record<string, unknown>
    const agent = pos(bu.agentTokens)
    const run = pos(bu.runTokens)
    if (agent !== undefined) budgets.agentTokens = agent
    if (run !== undefined) budgets.runTokens = run
    if (typeof bu.allowStop === 'boolean') budgets.allowStop = bu.allowStop
  }
  out.budgets = budgets
  out.shipLimitUsd = pos(o.shipLimitUsd) ?? SHIP_LIMIT_USD
  return out
}
