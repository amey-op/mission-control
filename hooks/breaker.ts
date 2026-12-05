export type WorkerTier = 'opus' | 'sonnet' | 'haiku'
export type Call = { agentId: string; tool: string; inputKey: string; ok: boolean; tokens: number; at: number }
export type Budgets = {
  agentTokens?: number
  runTokens?: number
  allowStop?: boolean
  tiers?: Readonly<Record<string, WorkerTier>>
}
export type Verdict = 'none' | 'steer' | 'limit' | 'tierDown' | 'stop'
export type Reason = 'loop' | 'errors' | 'spend'
export type Detail = { verdict: Verdict; reason?: Reason; steer?: string; at?: number; tier?: WorkerTier }
export type Action =
  | { kind: 'none'; agentId: undefined; reason: undefined }
  | { kind: 'steer' | 'limit' | 'stop'; agentId: string; reason: Reason }
  | { kind: 'tierDown'; agentId: string; reason: Reason; tier: WorkerTier }

export const AGENT_HISTORY_LIMIT = 120
export const HISTORY_LIMIT = 400
export const LOOP_COUNT = 4
export const LOOP_WINDOW_MS = 10 * 60_000
export const ERROR_STREAK = 5
export const WARNING_TTL_MS = 10 * 60_000
export const MUTE_MS = 60_000
export const STEER_TEXT = 'Summarize what you tried and change approach.'

const CHEAPER = { opus: 'sonnet', sonnet: 'haiku', haiku: undefined } as const
const PRIORITY: Record<Verdict, number> = { none: 0, steer: 1, limit: 2, tierDown: 3, stop: 4 }

/** Keep the newest calls per agent and across the chat. Also used when appending to the state atom. */
export function capHistory(history: readonly Call[]): Call[] {
  const newest = [...history].sort((a, b) => a.at - b.at).reverse()
  const counts = new Map<string, number>()
  const kept: Call[] = []
  for (const call of newest) {
    const count = counts.get(call.agentId) ?? 0
    if (count >= AGENT_HISTORY_LIMIT) continue
    counts.set(call.agentId, count + 1)
    kept.push(call)
    if (kept.length === HISTORY_LIMIT) break
  }
  return kept.reverse()
}

function isCheck(call: Call): boolean {
  if (call.tool.toLowerCase() !== 'bash') return false
  // The engine adapter serializes the tool input as JSON and may truncate a long command.
  const command = /^\s*\{/.test(call.inputKey) ? /"command"\s*:\s*"([^"]*)/.exec(call.inputKey)?.[1] ?? '' : call.inputKey
  return command.split(/&&|\|\||[;\n]/).some(part => {
    const [program = '', ...args] = part.trim().split(/\s+/)
    const name = program.split(/[/\\]/).at(-1)?.replace(/\.exe$/i, '').toLowerCase()
    if (name === 'python' || name === 'python3') return args[0] === '-m' && /^(?:pytest|unittest)$/.test(args[1] ?? '')
    if (/^(?:pytest|vitest|jest|tsc|eslint|ruff|mypy|ctest)$/.test(name ?? '')) return true
    if (/^(?:npx|uv)$/.test(name ?? '')) return args.some(arg => /^(?:pytest|vitest|jest|tsc|eslint|ruff|mypy)$/.test(arg))
    if (!/^(?:npm|pnpm|yarn|bun|deno|node|go|cargo|dotnet|mvn|gradle|make|claude)$/.test(name ?? '')) return false
    const task = /^(?:run|plugin)$/.test(args[0] ?? '') ? args[1] : args[0]
    return /^(?:--)?(?:tests?|check|validate|typecheck|lint|verify)(?::[\w-]+)?$/.test(task ?? '')
  })
}

const isEdit = (call: Call): boolean => call.ok && /^(?:Edit|Write|MultiEdit|NotebookEdit)$/i.test(call.tool)

/** The first detector that trips for this agent, given its calls in chronological order. */
export function detect(mine: readonly Call[], runTokens: number, budgets: Budgets, at: number): Reason | undefined {
  const last = mine.at(-1)
  if (last === undefined) return undefined
  const resetsLoop = isCheck(last) ? isEdit : isEdit(last) ? isCheck : undefined
  let same = 0
  for (let i = mine.length - 1; i >= 0; i--) {
    const call = mine[i]!
    if (call.at <= at - LOOP_WINDOW_MS) break
    if (call.at > at) continue
    if (i < mine.length - 1 && resetsLoop?.(call)) break
    if (call.tool === last.tool && call.inputKey === last.inputKey && ++same >= LOOP_COUNT) return 'loop'
  }
  if (mine.length >= ERROR_STREAK && mine.slice(-ERROR_STREAK).every(c => !c.ok && c.at > at - LOOP_WINDOW_MS)) return 'errors'
  const own = mine.reduce((n, c) => n + c.tokens, 0)
  if ((budgets.agentTokens !== undefined && own > budgets.agentTokens) || (budgets.runTokens !== undefined && runTokens > budgets.runTokens))
    return 'spend'
  return undefined
}

/** Replay unmuted trips. A gap of ten minutes between warnings resets the ladder. */
export function report(history: readonly Call[], budgets: Budgets = {}): Record<string, Detail> {
  const per = new Map<string, Call[]>()
  const details = new Map<string, Detail>()
  const warnings = new Map<string, Map<Reason, number>>()
  let run = 0
  const check = (agent: string, at: number) => {
    let prev = details.get(agent)
    if (prev?.at !== undefined && at - prev.at >= WARNING_TTL_MS) {
      prev = undefined
      details.set(agent, { verdict: 'none' })
      warnings.delete(agent)
    }
    const reason = detect(per.get(agent) ?? [], run, budgets, at)
    if (!reason) return
    const times = warnings.get(agent) ?? new Map<Reason, number>()
    const last = times.get(reason)
    if (last !== undefined && at - last < MUTE_MS) return
    times.set(reason, at)
    warnings.set(agent, times)
    const workerTier = budgets.tiers?.[agent]
    const tier = workerTier === undefined ? undefined : CHEAPER[workerTier]
    if (!prev || prev.verdict === 'none') details.set(agent, { verdict: 'steer', reason, at, steer: STEER_TEXT })
    else if (prev.verdict === 'steer') details.set(agent, { verdict: 'limit', reason, at })
    else if (prev.verdict === 'limit' && tier !== undefined) details.set(agent, { verdict: 'tierDown', reason, at, tier })
    else if (workerTier !== undefined && budgets.allowStop !== false) details.set(agent, { verdict: 'stop', reason, at })
    else details.set(agent, { ...prev, reason, at })
  }

  for (const call of capHistory(history)) {
    run += call.tokens
    const mine = per.get(call.agentId) ?? []
    mine.push(call)
    per.set(call.agentId, mine)
    check(call.agentId, call.at)
    if (budgets.runTokens !== undefined && run > budgets.runTokens) {
      for (const agent of per.keys()) if (agent !== call.agentId) check(agent, call.at)
    }
  }
  for (const agent of per.keys()) if (!details.has(agent)) details.set(agent, { verdict: 'none' })
  return Object.fromEntries(details)
}

/** Select the most severe live action. Ties are resolved by warning time and agent ID. */
export function nextAction(details: Readonly<Record<string, Detail>>, budgets: Budgets, now: number): Action {
  const live = Object.entries(details)
    .filter(([, detail]) => detail.at !== undefined && detail.at <= now && now - detail.at < WARNING_TTL_MS)
    .sort(([a, x], [b, y]) => PRIORITY[y.verdict] - PRIORITY[x.verdict] || (x.at ?? 0) - (y.at ?? 0) || a.localeCompare(b))
  for (const [agentId, detail] of live) {
    if (!detail.reason) continue
    if (detail.verdict === 'tierDown' && detail.tier !== undefined) return { kind: 'tierDown', agentId, reason: detail.reason, tier: detail.tier }
    if (detail.verdict === 'stop' && budgets.allowStop === false) continue
    if (detail.verdict === 'steer' || detail.verdict === 'limit' || detail.verdict === 'stop')
      return { kind: detail.verdict, agentId, reason: detail.reason }
  }
  return { kind: 'none', agentId: undefined, reason: undefined }
}

export function verdict(history: readonly Call[], budgets: Budgets = {}): Record<string, Verdict> {
  return Object.fromEntries(Object.entries(report(history, budgets)).map(([agent, detail]) => [agent, detail.verdict]))
}
