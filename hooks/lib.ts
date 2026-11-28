import type { Advice, LedgerTask, Level, SkillRow, Tokens } from '../types'

export type { Advice, LedgerTask, Level, SkillRow, Tokens }

const STOP = new Set(
  'a an the and or of to in on for with is are be this that it my me i you do can how what please want need use using make get give about from into your our so just then also'.split(
    ' ',
  ),
)

export function parseFrontmatter(text: string): { name?: string; description?: string; origin?: string } {
  const match = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text)
  if (match === null) return {}
  const lines = (match[1] ?? '').split(/\r?\n/)
  const out: { name?: string; description?: string; origin?: string } = {}

  for (let i = 0; i < lines.length; i++) {
    const kv = /^(name|description|origin):\s*(.*)$/.exec(lines[i] ?? '')
    if (kv === null) continue
    let value = (kv[2] ?? '').trim()
    if (value === '|' || value === '>' || value === '|-' || value === '>-') {
      const parts: string[] = []
      while (i + 1 < lines.length && /^\s+\S/.test(lines[i + 1] ?? '')) {
        parts.push((lines[++i] ?? '').trim())
      }
      value = parts.join(' ')
    }
    value = value.replace(/^["']|["']$/g, '')
    out[kv[1] as 'name' | 'description' | 'origin'] = value
  }

  return out
}

export function words(text: string): string[] {
  return (text.toLowerCase().match(/[a-z][a-z0-9+#.-]{2,}/g) ?? []).filter(w => !STOP.has(w))
}

/** Keyword match of a prompt against skill names and descriptions. */
export function recommend(text: string, skills: readonly SkillRow[], limit = 4): string[] {
  const query = new Set(words(text))
  if (query.size === 0) return []

  return skills
    .map(skill => {
      const nameWords = words(skill.name.replace(/[:_-]/g, ' '))
      const descWords = new Set(words(skill.description))
      let score = 0
      for (const w of query) {
        if (nameWords.includes(w)) score += 3
        else if (descWords.has(w)) score += 1
      }
      return { name: skill.name, score }
    })
    .filter(s => s.score >= 2)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map(s => s.name)
}

const URLISH = /(https?:\/\/\S+|\b[a-z0-9-]+\.(com|org|io|net|in|dev|ai|app|co|edu|gov)\b)/i

const NOT_A_FEATURE = '(?!\\s+(panel|section|mode|tab|button|feature|directive|detector))'
const RESEARCH_ASKS = [
  new RegExp(
    `(^|[.!?\\n]\\s*)(please\\s+|now\\s+|firstly\\s+|first\\s+)?(research|investigate|look\\s+up|find\\s+out\\s+about|deep[- ]dive\\s+(on|into))${NOT_A_FEATURE}\\b`,
    'i',
  ),
  /\b(can|could|would|will)\s+you\s+(please\s+)?(research|investigate|look\s+up)\b/i,
  /\b(want|need|like|asked)\s+(you\s+)?to\s+(research|investigate|look\s+up)\b/i,
  /\bdo\s+(some|a bit of|a little)\s+(research|digging)\b/i,
]

export function detectIntent(text: string): { isResearch: boolean; isBrowse: boolean } {
  if (text.startsWith('/')) return { isResearch: false, isBrowse: false }
  const isAboutTheMod = /\b(mission control|this mod|the mod|plugin|hooks? module)\b/i.test(text)
  const isResearch = !isAboutTheMod && RESEARCH_ASKS.some(re => re.test(text))
  const isBrowse =
    URLISH.test(text) &&
    /\b(go\s+to|visit|open|browse|navigate|click|fill|log\s?in|sign\s?up|sign\s?in|book|order|search\s+on|check\s+out)\b/i.test(
      text,
    )

  return { isResearch, isBrowse }
}

export function isBrowserTool(tool: string): boolean {
  return tool.startsWith('mcp__Claude_Browser__') || tool.startsWith('mcp__claude-in-chrome__')
}

const short = (s: unknown, n = 60): string => {
  const t = typeof s === 'string' ? s : ''
  return t.length > n ? t.slice(0, n - 1) + '…' : t
}

export function summarizeBrowserCall(tool: string, input: Record<string, unknown>): string {
  const name = tool.split('__').pop() ?? tool
  const tab = input.tabId !== undefined ? ` [tab ${String(input.tabId).slice(-4)}]` : ''
  const bits =
    typeof input.url === 'string'
      ? input.url
      : typeof input.action === 'string'
        ? `${input.action}${typeof input.text === 'string' ? ' "' + short(input.text, 30) + '"' : ''}`
        : typeof input.query === 'string'
          ? input.query
          : ''

  return `${name}${bits ? ': ' + short(bits, 50) : ''}${tab}`
}

export function labelFor(tool: string, input: Record<string, unknown>): string {
  const pick = (k: string) => short(input[k])
  switch (tool) {
    case 'Bash':
    case 'PowerShell':
      return `Running ${pick('command')}`
    case 'Read':
      return `Reading ${pick('file_path')}`
    case 'Edit':
    case 'Write':
      return `Editing ${pick('file_path')}`
    case 'Grep':
    case 'Glob':
      return `Searching ${pick('pattern')}`
    case 'WebSearch':
      return `Searching the web: ${pick('query')}`
    case 'WebFetch':
      return `Fetching ${pick('url')}`
    case 'Agent':
      return `Delegating: ${pick('description')}`
    case 'Skill':
      return `Using skill ${pick('skill')}`
    case 'TodoWrite':
      return 'Updating the plan'
    default:
      if (tool.startsWith('mcp__mission-control__')) {
        const names: Record<string, string> = { propose_plan: 'Proposing a plan', dispatch: 'Dispatching workers', review: 'Reviewing handoffs', board_status: 'Reading the board' }
        return names[tool.slice(22)] ?? tool
      }
      return isBrowserTool(tool) ? `Browser ${summarizeBrowserCall(tool, input)}` : tool
  }
}

// ---------- advisor: is this draft big enough that planning first might pay? ----------

export const BIG_AT = 5

export function scoreBigness(
  text: string,
  stats: { toolCalls?: number; contextPercent?: number } = {},
): { score: number; level: Level; parts: number; reasons: string[] } {
  const t = text.trim()
  if (t === '' || t.startsWith('/')) return { score: 0, level: 'small', parts: 1, reasons: [] }

  const reasons: string[] = []
  let score = 0

  const items = t.split(/\r?\n/).filter(l => /^\s*([-*•]|\d+[.)])\s+\S/.test(l)).length
  if (items >= 2) {
    score += Math.min(3, Math.floor(items / 2) + 1)
    reasons.push(`${items} listed asks`)
  }

  if (t.length > 1200) {
    score += 2
    reasons.push('long request')
  } else if (t.length > 500) {
    score += 1
    reasons.push('detailed request')
  }

  const scope = new Set(
    (
      t.match(
        /\b(all|every|each|entire|whole|across|codebase|repo(sitory)?|everywhere|migrate|refactor|rewrite|overhaul|audit|port)\b/gi,
      ) ?? []
    ).map(s => s.toLowerCase()),
  )
  if (scope.size > 0) {
    score += Math.min(3, scope.size)
    reasons.push('wide scope')
  }

  const refs = new Set(
    t.match(/https?:\/\/\S+|[\w./\\-]+\.(ts|tsx|js|jsx|py|go|rs|java|md|json|css|html|cs|cpp)\b/gi) ?? [],
  ).size
  if (refs >= 3) {
    score += refs >= 6 ? 2 : 1
    reasons.push(`${refs} files or links`)
  }

  if (/\b(in parallel|at the same time|compare|several|multiple|many|dozens?)\b/i.test(t)) {
    score += 1
    reasons.push('parallel-friendly')
  }
  if (/\b(research|search|scan|find all|crawl|investigate)\b/i.test(t)) {
    score += 1
    reasons.push('tool-heavy')
  }
  if (/\b(typo|rename|one[- ]line|tiny|small (fix|change|tweak)|quick fix)\b/i.test(t)) {
    score -= 2
    reasons.push('looks small')
  }
  if (items < 2 && /\b(step by step|after that|once that|first .{3,60} then)\b/i.test(t)) {
    score -= 1
    reasons.push('sequential')
  }
  if ((stats.toolCalls ?? 0) >= 25) {
    score += 2
    reasons.push(`${stats.toolCalls} tool calls so far`)
  }
  if ((stats.contextPercent ?? 0) >= 60) {
    score += 1
    reasons.push(`context ${Math.round(stats.contextPercent ?? 0)}% full`)
  }

  score = Math.max(0, Math.min(10, score))
  const level: Level = score >= BIG_AT ? 'big' : score >= 3 ? 'medium' : 'small'
  const parts = Math.max(1, items, Math.min(refs, 8))

  return { score, level, parts, reasons }
}

// ---------- ledger ----------

export const emptyTokens = (): Tokens => ({ input: 0, output: 0, cacheRead: 0, cacheWrite: 0 })

export type UsageLike = {
  input_tokens: number
  output_tokens: number
  cache_read_input_tokens: number
  cache_creation_input_tokens: number
  model: string
}

export const LEGACY_CHAT = 'old'
export const LEGACY_CHAT_TITLE = 'Earlier chats'

/** Old saved history has no chat fields: put those tasks in one 'Earlier chats' group. */
export function migrateHistory(saved: readonly unknown[]): LedgerTask[] {
  return saved
    .filter((t): t is LedgerTask => typeof t === 'object' && t !== null)
    .map(t => ({
      ...t,
      chat: typeof t.chat === 'string' && t.chat !== '' ? t.chat : LEGACY_CHAT,
      chatTitle: typeof t.chatTitle === 'string' && t.chatTitle !== '' ? t.chatTitle : LEGACY_CHAT_TITLE,
    }))
}

export type ChatGroup = { chat: string; chatTitle: string; tasks: LedgerTask[] }

/** Group history by chat, keeping first-seen order (history is newest first, so newest chat first). */
export function groupByChat(tasks: readonly LedgerTask[]): ChatGroup[] {
  const groups = new Map<string, ChatGroup>()
  for (const t of tasks) {
    const g = groups.get(t.chat ?? LEGACY_CHAT)
    if (g) g.tasks.push(t)
    else groups.set(t.chat ?? LEGACY_CHAT, { chat: t.chat ?? LEGACY_CHAT, chatTitle: t.chatTitle ?? LEGACY_CHAT_TITLE, tasks: [t] })
  }
  return [...groups.values()]
}

export function newTask(
  id: string,
  title: string,
  startedAt: number,
  startUsd: number | undefined,
  advice: { score: number; level: Level },
  chat: { id: string; title: string } = { id: LEGACY_CHAT, title: LEGACY_CHAT_TITLE },
): LedgerTask {
  return {
    id,
    chat: chat.id,
    chatTitle: chat.title.replace(/\s+/g, ' ').slice(0, 50) || chat.id,
    title: title.replace(/\s+/g, ' ').slice(0, 50),
    level: advice.level,
    score: advice.score,
    startedAt,
    startUsd,
    toolCalls: 0,
    subToolCalls: 0,
    main: emptyTokens(),
    sub: emptyTokens(),
    agents: 0,
    models: [],
  }
}

export function addUsage(task: LedgerTask, isSub: boolean, u: UsageLike): LedgerTask {
  const add = (t: Tokens): Tokens => ({
    input: t.input + u.input_tokens,
    output: t.output + u.output_tokens,
    cacheRead: t.cacheRead + u.cache_read_input_tokens,
    cacheWrite: t.cacheWrite + u.cache_creation_input_tokens,
  })
  return {
    ...task,
    main: isSub ? task.main : add(task.main),
    sub: isSub ? add(task.sub) : task.sub,
    agents: task.agents + (isSub ? 1 : 0),
    models: task.models.includes(u.model) ? task.models : [...task.models, u.model],
  }
}

export const totalTokens = (t: Tokens): number => t.input + t.output + t.cacheRead + t.cacheWrite

export function finishTask(
  task: LedgerTask,
  endedAt: number,
  endUsd: number | undefined,
  contextPercent: number | undefined,
): LedgerTask {
  const { startUsd, ...rest } = task
  return {
    ...rest,
    endedAt,
    contextPercent,
    usd: startUsd !== undefined && endUsd !== undefined ? Math.max(0, endUsd - startUsd) : undefined,
  }
}

export type LevelSummary = { level: Level; count: number; avgUsd: number; avgTools: number; avgTokens: number }

/** Size by what actually happened (tool calls), not by the advisor's guess from the prompt. */
export function levelOfTask(t: LedgerTask): Level {
  const tools = t.toolCalls + t.subToolCalls
  return tools < 15 ? 'small' : tools < 60 ? 'medium' : 'big'
}

export function summarizeByLevel(tasks: readonly LedgerTask[]): LevelSummary[] {
  return (['small', 'medium', 'big'] as const)
    .map(level => {
      const rows = tasks.filter(t => levelOfTask(t) === level && t.usd !== undefined)
      const n = rows.length
      const avg = (f: (t: LedgerTask) => number) => (n === 0 ? 0 : rows.reduce((s, t) => s + f(t), 0) / n)
      return {
        level,
        count: n,
        avgUsd: avg(t => t.usd ?? 0),
        avgTools: avg(t => t.toolCalls + t.subToolCalls),
        avgTokens: avg(t => totalTokens(t.main) + totalTokens(t.sub)),
      }
    })
    .filter(s => s.count > 0)
}

export function ledgerMarkdown(tasks: readonly LedgerTask[], chat: string): string {
  const rows = tasks.filter(t => (t.chat ?? LEGACY_CHAT) === chat).map(
    t =>
      `| ${t.title.replace(/\|/g, '/')} | ${t.level} (${t.score}) | ${t.usd === undefined ? '?' : fmtUsd(t.usd)} | ${fmtTokens(totalTokens(t.main))} | ${fmtTokens(totalTokens(t.sub))} | ${t.toolCalls}+${t.subToolCalls} | ${t.agents} | ${t.endedAt ? fmtDuration(t.endedAt - t.startedAt) : '…'} |`,
  )
  return [
    '| Task | Size | Cost | Main tokens | Sub tokens | Tools (main+sub) | Subagent turns | Time |',
    '|---|---|---|---|---|---|---|---|',
    ...rows,
  ].join('\n')
}

// ---------- formatting ----------

export const fmtTokens = (n: number): string =>
  n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(n >= 1e4 ? 0 : 1)}k` : String(Math.round(n))

export const fmtUsd = (n: number): string => (n < 0.01 ? '<$0.01' : `$${n.toFixed(2)}`)

export const fmtDuration = (ms: number): string => {
  const s = Math.max(0, Math.round(ms / 1000))
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m${String(s % 60).padStart(2, '0')}s`
}

export const bar = (done: number, total: number, width = 10): string => {
  const n = total <= 0 ? 0 : Math.round((Math.min(done, total) / total) * width)
  return '▰'.repeat(n) + '▱'.repeat(width - n)
}

export const tierOf = (model: string): 'haiku' | 'sonnet' | 'opus' | 'other' =>
  /haiku/i.test(model) ? 'haiku' : /sonnet/i.test(model) ? 'sonnet' : /opus|fable|mythos/i.test(model) ? 'opus' : 'other'

// ---------- prompt texts ----------

export const PLAN_TEXT =
  'Mission Control plan mode is ON. For any task with more than two steps, write the full step list with TodoWrite before starting, keep exactly one item in_progress, and mark items completed as you finish them.'

export const RESEARCH_TEXT =
  '[Mission Control: research mode] Split the topic into 3-6 independent sub-questions. Launch one subagent per sub-question in parallel (at most 4 at a time), each doing web search and reading sources. Then combine their findings into one answer with sources, noting disagreements and what is uncertain.'

export const BROWSE_TEXT =
  '[Mission Control: browse mode] Use the built-in browser unless I asked for Chrome. Work like a person: open the page, read it, then click, scroll and fill fields one step at a time, checking the result of each step. Open a separate tab for each independent site, using one subagent per site if there are several (at most 4 at a time), and close tabs when done. Ask me before submitting forms, purchasing, downloading, or entering any credentials.'

export const FIND_SKILLS_TEXT =
  'Find skills for this project from skills.sh using the skills-sh skill. Look at the project here (README, package.json or equivalent, folder layout, languages, frameworks) and choose up to 5 search topics. Run `npx -y skills find <topic>` for each. For the 3 most relevant results, run `npx -y skills add <owner/repo> --list` and read the skill’s SKILL.md, then show me a short list: name, owner/repo, what it does, and anything that runs commands or uses the network. After I confirm, install only the ones I approve with `npx -y skills add <owner/repo> -s <skill> -g -a claude-code -y` and tell me they appear from the next new session.'

export const findOneText = (topic: string): string =>
  `Use the skills-sh skill to find a ${topic} skill on skills.sh. Show me the top matches with a summary of what each does, and install one only after I confirm it.`

export const PLAN_FIRST_PREFIX =
  'Plan first, do not start the work yet. Break the task below into parts. For each part give: goal, files touched, whether it is independent (could run as a parallel subagent) or must run in order, a suggested model tier (haiku for lookups and mechanical edits, sonnet for normal coding, opus for hard design or debugging) and a rough size. Then say honestly whether delegating is worth it or doing it inline in this chat is cheaper, and wait for my approval.\n\nTask:\n'

export const HEAVY_TEXT =
  'This turn is getting heavy. Pause and post a short plan of the remaining work: which parts are independent and could go to parallel subagents, a suggested model tier for each (haiku, sonnet or opus), and whether delegating is actually worth it compared with continuing here. Wait for my approval before continuing.'

// ---------- normal vs orchestrated ----------

export type ModeStats = { count: number; avgUsd: number; avgTokens: number; avgMs: number; avgTools: number; avgOutput: number }
export type Comparison = {
  normal: ModeStats
  orch: ModeStats
  /** sizes that have both kinds of task: the only fair comparison */
  likeForLike: { level: Level; normal: ModeStats; orch: ModeStats }[]
  /** all normal and orchestrated tasks of the sizes that have both; null when no size has both */
  matched: { normal: ModeStats; orch: ModeStats } | null
  /** orchestrated minus normal, summed over the like-for-like sizes, positive = saved; null when nothing is comparable */
  savedUsd: number | null
  savedMs: number | null
}

export function modeStats(rows: readonly LedgerTask[]): ModeStats {
  const done = rows.filter(t => t.usd !== undefined && t.endedAt !== undefined)
  const n = done.length
  const avg = (f: (t: LedgerTask) => number) => (n === 0 ? 0 : done.reduce((s, t) => s + f(t), 0) / n)
  return {
    count: n,
    avgUsd: avg(t => t.usd ?? 0),
    avgTokens: avg(t => totalTokens(t.main) + totalTokens(t.sub)),
    avgMs: avg(t => (t.endedAt ?? t.startedAt) - t.startedAt),
    avgTools: avg(t => t.toolCalls + t.subToolCalls),
    avgOutput: avg(t => t.main.output + t.sub.output),
  }
}

export function compareModes(tasks: readonly LedgerTask[]): Comparison {
  const normalRows = tasks.filter(t => t.orch === undefined)
  const orchRows = tasks.filter(t => t.orch !== undefined)
  const likeForLike = (['small', 'medium', 'big'] as const)
    .map(level => ({
      level,
      normal: modeStats(normalRows.filter(t => levelOfTask(t) === level)),
      orch: modeStats(orchRows.filter(t => levelOfTask(t) === level)),
    }))
    .filter(r => r.normal.count > 0 && r.orch.count > 0)
  const savedUsd = likeForLike.length === 0 ? null : likeForLike.reduce((s, r) => s + (r.normal.avgUsd - r.orch.avgUsd) * r.orch.count, 0)
  const savedMs = likeForLike.length === 0 ? null : likeForLike.reduce((s, r) => s + (r.normal.avgMs - r.orch.avgMs) * r.orch.count, 0)
  const levels = new Set(likeForLike.map(r => r.level))
  const matched =
    likeForLike.length === 0
      ? null
      : {
          normal: modeStats(normalRows.filter(t => levels.has(levelOfTask(t)))),
          orch: modeStats(orchRows.filter(t => levels.has(levelOfTask(t)))),
        }
  return { normal: modeStats(normalRows), orch: modeStats(orchRows), likeForLike, matched, savedUsd, savedMs }
}

// ---------- one orchestrated run against its own inline estimate ----------

export type RunVs = {
  actualUsd: number
  inlineUsd: number
  savedUsd: number
  actualMs: number
  inlineMs: number
  savedMs: number
}

/** Assumes the harness would have done the same work inline: worker tokens at the harness price, workers one after another. */
export function runVs(t: LedgerTask): RunVs | null {
  if (t.orch === undefined || t.usd === undefined || t.endedAt === undefined) return null
  const savedUsd = t.orch.saved
  const savedMs = Math.max(0, (t.orch.sumMs ?? 0) - (t.orch.wallMs ?? 0))
  const actualMs = t.endedAt - t.startedAt
  return { actualUsd: t.usd, inlineUsd: t.usd + savedUsd, savedUsd, actualMs, inlineMs: actualMs + savedMs, savedMs }
}
