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

/**
 * Pure twin of scripts/scan-usage.js. `files` maps a path relative to the projects root
 * ("proj/chat.jsonl" or "proj/chat/subagents/agent-x.jsonl") to its text.
 * One row per project, chat and day; lines of one API message (same id) count once.
 */
export function scanFiles(files: Readonly<Record<string, string>>): UsageRow[] {
  const acc = new Map<string, UsageRow>()
  const seen = new Set<string>()
  for (const path of Object.keys(files).sort()) {
    const parts = path.split(/[\\/]/)
    const project = parts[0]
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
