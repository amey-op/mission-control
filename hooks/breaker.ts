// Circuit breaker: pure maths over a stream of tool calls and results per agent.
// Detects loops, error storms and runaway spend, and escalates none -> steer -> limit -> stop.

export type Call = { agentId: string; tool: string; inputKey: string; ok: boolean; tokens: number; at: number }
export type Budgets = { agentTokens?: number; runTokens?: number; allowStop?: boolean }
export type Verdict = 'none' | 'steer' | 'limit' | 'stop'
export type Reason = 'loop' | 'errors' | 'spend'
export type Detail = { verdict: Verdict; reason?: Reason; steer?: string }

export const LOOP_COUNT = 4
export const LOOP_WINDOW_MS = 10 * 60_000
export const ERROR_STREAK = 5
export const MUTE_MS = 10 * 60_000

export const STEER_TEXT = 'Summarize what you tried and change approach.'

const LEVELS: Verdict[] = ['none', 'steer', 'limit', 'stop']

/** The first detector that trips for this agent at time `at`, given its calls so far (oldest first). */
export function detect(mine: readonly Call[], runTokens: number, budgets: Budgets, at: number): Reason | undefined {
  if (!mine.length) return undefined
  const last = mine[mine.length - 1]
  if (!last) return undefined
  const same = mine.filter(c => c.tool === last.tool && c.inputKey === last.inputKey && c.at > at - LOOP_WINDOW_MS && c.at <= at)
  if (same.length >= LOOP_COUNT) return 'loop'
  if (mine.length >= ERROR_STREAK && mine.slice(-ERROR_STREAK).every(c => !c.ok)) return 'errors'
  const own = mine.reduce((n, c) => n + c.tokens, 0)
  if ((budgets.agentTokens !== undefined && own > budgets.agentTokens) || (budgets.runTokens !== undefined && runTokens > budgets.runTokens))
    return 'spend'
  return undefined
}

/** Replay the history; each unmuted trip escalates its agent one step. Same agent and reason is muted for 10 minutes. */
export function report(history: readonly Call[], budgets: Budgets = {}): Record<string, Detail> {
  const calls = [...history].sort((a, b) => a.at - b.at)
  const seen: Call[] = []
  const per = new Map<string, Call[]>()
  const level = new Map<string, number>()
  const lastWarn = new Map<string, number>() // agent|reason -> at
  const out: Record<string, Detail> = {}
  let run = 0
  const maxLevel = budgets.allowStop !== false ? 3 : 2

  const check = (agent: string, at: number) => {
    const reason = detect(per.get(agent) ?? [], run, budgets, at)
    if (!reason) return
    const key = agent + '|' + reason
    const prev = lastWarn.get(key)
    if (prev !== undefined && at - prev < MUTE_MS) return
    lastWarn.set(key, at)
    const lv = Math.min(maxLevel, (level.get(agent) ?? 0) + 1)
    level.set(agent, lv)
    out[agent] = { verdict: LEVELS[lv] ?? 'none', reason, ...(lv === 1 ? { steer: STEER_TEXT } : {}) }
  }

  for (const c of calls) {
    seen.push(c)
    run += c.tokens
    if (!per.has(c.agentId)) per.set(c.agentId, [])
    per.get(c.agentId)!.push(c)
    check(c.agentId, c.at)
    if (budgets.runTokens !== undefined && run > budgets.runTokens) for (const a of per.keys()) if (a !== c.agentId) check(a, c.at)
  }
  for (const a of per.keys()) out[a] ??= { verdict: 'none' }
  return out
}

/** One verdict per agent seen in the history. */
export function verdict(history: readonly Call[], budgets: Budgets = {}): Record<string, Verdict> {
  const r = report(history, budgets)
  return Object.fromEntries(Object.entries(r).map(([a, d]) => [a, d.verdict]))
}
