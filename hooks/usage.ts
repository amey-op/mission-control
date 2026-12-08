// Pure usage maths. One number per bucket: total tokens. No input/output split, no dollars.

export type UsageRow = { day: string; project: string; chat: string; tokens: number }
export type Bucket = { key: string; tokens: number }

export const sumTotal = (rows: readonly UsageRow[]): number => rows.reduce((n, r) => n + r.tokens, 0)

function group(rows: readonly UsageRow[], keyOf: (r: UsageRow) => string): Bucket[] {
  const m = new Map<string, number>()
  for (const r of rows) m.set(keyOf(r), (m.get(keyOf(r)) ?? 0) + r.tokens)
  return [...m].map(([key, tokens]) => ({ key, tokens }))
}

const byKey = (a: Bucket, b: Bucket): number => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0)

/** Oldest day first. */
export const byDay = (rows: readonly UsageRow[]): Bucket[] => group(rows, r => r.day).sort(byKey)

/** Biggest first. */
export const byProject = (rows: readonly UsageRow[]): Bucket[] =>
  group(rows, r => r.project).sort((a, b) => b.tokens - a.tokens || byKey(a, b))

export const byChat = (rows: readonly UsageRow[]): Bucket[] =>
  group(rows, r => r.chat).sort((a, b) => b.tokens - a.tokens || byKey(a, b))

/** Rows from the last `days` days up to and including `today` (YYYY-MM-DD). */
export function lastDays(rows: readonly UsageRow[], today: string, days: number): UsageRow[] {
  const d = new Date(today + 'T00:00:00Z')
  d.setUTCDate(d.getUTCDate() - (days - 1))
  const from = d.toISOString().slice(0, 10)
  return rows.filter(r => r.day >= from && r.day <= today)
}

type Usage = {
  input_tokens?: number
  output_tokens?: number
  cache_read_input_tokens?: number
  cache_creation_input_tokens?: number
}

/** Last part of a folder path, either slash style. */
export const folderName = (p: string): string => p.replace(/[\\/]+$/, '').split(/[\\/]/).pop() ?? p

/** Project folder name as the user knows it: from the cwd recorded in its transcripts; else the directory name minus a drive prefix. */
function projectNames(files: Readonly<Record<string, string>>): Map<string, string> {
  const out = new Map<string, string>()
  for (const path of Object.keys(files).sort()) {
    const dir = path.split(/[\\/]/)[0]
    if (!dir || out.has(dir)) continue
    const m = /"cwd"\s*:\s*"((?:[^"\\]|\\.)*)"/.exec(files[path]!)
    let cwd = ''
    try {
      cwd = m ? String(JSON.parse(`"${m[1]}"`)) : ''
    } catch {
      cwd = ''
    }
    const n = cwd ? folderName(cwd) : ''
    if (n) out.set(dir, n)
  }
  for (const path of Object.keys(files)) {
    const dir = path.split(/[\\/]/)[0]
    if (dir && !out.has(dir)) out.set(dir, dir.replace(/^[A-Za-z]--/, ''))
  }
  return out
}

/**
 * Pure twin of scripts/scan-usage.js. `files` maps a path relative to the projects root
 * ("proj/chat.jsonl" or "proj/chat/subagents/agent-x.jsonl") to its text.
 * One row per project, chat and day; lines of one API message (same id) count once.
 */
export function scanFiles(files: Readonly<Record<string, string>>): UsageRow[] {
  const acc = new Map<string, UsageRow>()
  const seen = new Set<string>()
  const names = projectNames(files)
  for (const path of Object.keys(files).sort()) {
    const parts = path.split(/[\\/]/)
    const dir = parts[0]
    const project = dir ? (names.get(dir) ?? dir) : dir
    const chat = parts.length === 2 ? parts[1]!.replace(/\.jsonl$/, '') : parts[1]
    if (!project || !chat || !path.endsWith('.jsonl')) continue
    if (parts.length !== 2 && !(parts.length === 4 && parts[2] === 'subagents')) continue
    for (const text of [files[path]!]) {
      for (const ln of text.split('\n')) {
        if (!ln.trim()) continue
        let o: any
        try {
          o = JSON.parse(ln)
        } catch {
          continue
        }
        const m = o?.type === 'assistant' ? o.message : undefined
        if (!m?.usage || typeof o.timestamp !== 'string') continue
        if (m.id) {
          if (seen.has(m.id)) continue
          seen.add(m.id)
        }
        const u: Usage = m.usage
        const tokens =
          (u.input_tokens ?? 0) + (u.output_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0)
        if (!tokens) continue
        const day = o.timestamp.slice(0, 10)
        const key = `${day}\n${project}\n${chat}`
        const row = acc.get(key) ?? { day, project, chat, tokens: 0 }
        row.tokens += tokens
        acc.set(key, row)
      }
    }
  }
  return [...acc.values()].sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : a.chat < b.chat ? -1 : a.chat > b.chat ? 1 : 0))
}

// ---------- per agent and /ship phase, from turn.complete rows ----------

export const USAGE_PHASES = ['scout', 'plan', 'build', 'review', 'polish', 'integrate', 'report'] as const
export type UsagePhase = (typeof USAGE_PHASES)[number]

/** Who ran the turn: the lead (main loop), a worker or reviewer (a subagent), with its board item and role if known. */
export type AgentTag = { kind: 'lead' | 'worker' | 'reviewer' | 'role' | 'other'; id: string; role?: string }

export type TurnUsageIn = {
  input_tokens: number
  output_tokens: number
  cache_read_input_tokens: number
  cache_creation_input_tokens: number
  model: string
}

export type UsageEntry = { turns: number; tokens: number; usd: number }
/** One booked turn: when, which run (board plan or /ship goal+start), who, and the budget's setAt so spend since the budget sums. */
export type UsageRowOut = { at: number; runId: string; agent: string; phase?: string; tokens: number; usd: number; budgetSetAt?: number }
export type UsageLog = { byAgent: Record<string, UsageEntry>; byPhase: Record<string, UsageEntry>; rows?: UsageRowOut[] }
export type TurnMeta = { at: number; runId: string; budgetSetAt?: number }
export const MAX_LOG_ROWS = 2000

/** Tokens and dollars booked since a budget was set. */
export function spentSince(log: UsageLog, setAt: number): { tokens: number; usd: number } {
  const rows = (log.rows ?? []).filter(r => r.budgetSetAt === setAt)
  return { tokens: rows.reduce((n, r) => n + r.tokens, 0), usd: rows.reduce((n, r) => n + r.usd, 0) }
}

export type RunSummary = { byAgent: Record<string, UsageEntry>; byPhase: Record<string, UsageEntry>; usd: number; tokens: number; turns: number }

/** Totals for one run, from the rows that carry its runId. */
export function runSummary(log: UsageLog, runId: string): RunSummary {
  const out: RunSummary = { byAgent: {}, byPhase: {}, usd: 0, tokens: 0, turns: 0 }
  const add = (m: Record<string, UsageEntry>, k: string, r: UsageRowOut) => {
    const e = m[k] ?? { turns: 0, tokens: 0, usd: 0 }
    m[k] = { turns: e.turns + 1, tokens: e.tokens + r.tokens, usd: e.usd + r.usd }
  }
  for (const r of log.rows ?? []) {
    if (r.runId !== runId) continue
    add(out.byAgent, r.agent, r)
    if (r.phase) add(out.byPhase, r.phase, r)
    out.usd += r.usd
    out.tokens += r.tokens
    out.turns += 1
  }
  return out
}

export const emptyUsageLog = (): UsageLog => ({ byAgent: {}, byPhase: {} })

/** /ship phase to usage phase. approve is still planning; done and stopped take no usage. */
export function phaseOf(ship: string | undefined, role?: string): UsagePhase | undefined {
  const p = ship === 'approve' ? 'plan' : ship
  const found = USAGE_PHASES.find(x => x === p)
  if (found === 'build' && role === 'polish') return 'polish'
  return found
}

// USD per million tokens: input, output. Cache read is 0.1x input, cache write 1.25x. An estimate; unknown models cost 0.
const PRICE: readonly (readonly [string, number, number])[] = [
  ['opus', 15, 75],
  ['sonnet', 3, 15],
  ['haiku', 1, 5],
]

export function turnUsd(u: TurnUsageIn): number {
  const m = u.model.toLowerCase()
  const p = PRICE.find(x => m.includes(x[0]))
  if (!p) return 0
  const [, inp, out] = p
  return (u.input_tokens * inp + u.output_tokens * out + u.cache_read_input_tokens * inp * 0.1 + u.cache_creation_input_tokens * inp * 1.25) / 1e6
}

export const agentKey = (a: AgentTag): string => (a.kind === 'lead' ? 'lead' : `${a.kind}:${a.id}${a.role ? `/${a.role}` : ''}`)

const bump = (m: Record<string, UsageEntry>, key: string, tokens: number, usd: number): Record<string, UsageEntry> => {
  const e = m[key] ?? { turns: 0, tokens: 0, usd: 0 }
  return { ...m, [key]: { turns: e.turns + 1, tokens: e.tokens + tokens, usd: e.usd + usd } }
}

/** Add one turn.complete row to the log under its agent and phase. */
export function recordTurn(log: UsageLog, agent: AgentTag, phase: UsagePhase | undefined, u: TurnUsageIn, meta?: TurnMeta): UsageLog {
  const tokens = u.input_tokens + u.output_tokens + u.cache_read_input_tokens + u.cache_creation_input_tokens
  const usd = turnUsd(u)
  const out: UsageLog = {
    byAgent: bump(log.byAgent, agentKey(agent), tokens, usd),
    byPhase: phase ? bump(log.byPhase, phase, tokens, usd) : log.byPhase,
  }
  if (meta) {
    const row: UsageRowOut = { at: meta.at, runId: meta.runId, agent: agentKey(agent), ...(phase ? { phase } : {}), tokens, usd, ...(meta.budgetSetAt !== undefined ? { budgetSetAt: meta.budgetSetAt } : {}) }
    out.rows = [...(log.rows ?? []), row].slice(-MAX_LOG_ROWS)
  } else if (log.rows) out.rows = log.rows
  return out
}

export function formatUsageLog(log: UsageLog): string {
  const lines = (m: Record<string, UsageEntry>) =>
    Object.keys(m)
      .sort()
      .map(k => `  ${k}: ${m[k]!.tokens} tokens, $${m[k]!.usd.toFixed(2)}, ${m[k]!.turns} turns`)
  return ['By agent', ...lines(log.byAgent), 'By phase', ...lines(log.byPhase)].join('\n')
}

/** What orch.ts needs from the host to keep the log; register.tsx builds it from `$`. */
export type UsageSink = {
  read: () => Promise<UsageLog>
  write: (log: UsageLog) => Promise<unknown>
}
