/** File bridge between the mod and the Office app: state.json out, inbox/*.json in. No engine handle; the caller passes a structural fs. */

export type BridgeFs = {
  read(path: string): Promise<string | null>
  write(path: string, data: string): Promise<void>
  rename(from: string, to: string): Promise<void>
  list(dir: string): Promise<string[]>
  remove(path: string): Promise<void>
}

export const STATE_CAP = 64 * 1024
export const MEMO_LIMIT = 20

export type BridgeItem = { id: string; title: string; status: string; tier?: string; role?: string; owner?: string }
export type BridgeWorker = { id: string; item: string; status: string }
export type BridgeMemo = { from: string; to: string; text: string; at: number }
export type BridgeDirection = { name: string; concept: string; palette: string; type: string; layout: string }
export type BridgePlanItem = { id: string; title: string; tier: string; size: string }
export type BridgePlan = { goal: string; items: BridgePlanItem[]; estimateUsd: number }
export type BridgeUsageRow = { name: string; input?: number; output?: number; usd: number }
export type BridgeUsage = { byAgent: BridgeUsageRow[]; byPhase: BridgeUsageRow[] }
export const USAGE_AGENTS = 12
export type BridgeInput = {
  at: number
  board: BridgeItem[]
  phase?: string
  budget?: string
  workers?: BridgeWorker[]
  memos?: BridgeMemo[]
  notes?: string[]
  log?: string[]
  directions?: BridgeDirection[]
  plan?: BridgePlan
  usage?: BridgeUsage
}
export type BridgeState = Required<Omit<BridgeInput, 'phase' | 'budget' | 'directions' | 'plan' | 'usage'>> & {
  seq: number
  phase: string
  budget: string
  directions?: BridgeDirection[]
  plan?: BridgePlan
  usage?: BridgeUsage
}

const join = (dir: string, name: string) => `${dir.replace(/[\\/]+$/, '')}/${name}`
const bytes = (s: string) => new TextEncoder().encode(s).length

const item = (i: BridgeItem): BridgeItem => ({
  id: i.id,
  title: i.title,
  status: i.status,
  tier: i.tier ?? '',
  role: i.role ?? '',
  owner: i.owner ?? '',
})

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0)
const usageRow = (r: BridgeUsageRow): BridgeUsageRow => ({ name: String(r.name), input: num(r.input), output: num(r.output), usd: num(r.usd) })
const trimUsage = (u: BridgeUsage): BridgeUsage => ({
  byAgent: [...u.byAgent].sort((a, b) => num(b.usd) - num(a.usd)).slice(0, USAGE_AGENTS).map(usageRow),
  byPhase: u.byPhase.map(usageRow),
})

/** Build the state object (memos trimmed to the last 20). */
export function buildState(seq: number, input: BridgeInput): BridgeState {
  const extra: Partial<BridgeState> = {}
  if (input.directions) extra.directions = input.directions.map(d => ({ name: d.name, concept: d.concept, palette: d.palette, type: d.type, layout: d.layout }))
  if (input.plan) {
    extra.plan = {
      goal: input.plan.goal,
      items: input.plan.items.map(i => ({ id: i.id, title: i.title, tier: i.tier, size: i.size })),
      estimateUsd: num(input.plan.estimateUsd),
    }
  }
  if (input.usage) extra.usage = trimUsage(input.usage)
  return {
    ...extra,
    seq,
    at: input.at,
    board: input.board.map(item),
    phase: input.phase ?? '',
    budget: input.budget ?? '',
    workers: (input.workers ?? []).map(w => ({ id: w.id, item: w.item, status: w.status })),
    memos: (input.memos ?? []).slice(-MEMO_LIMIT),
    notes: [...(input.notes ?? [])],
    log: [...(input.log ?? [])],
  }
}

/** Serialize under the cap: drop oldest log lines, then oldest notes, then oldest memos, then trailing board items. */
export function fitState(state: BridgeState, cap = STATE_CAP): string {
  const s: BridgeState = { ...state, notes: [...state.notes], log: [...state.log], memos: [...state.memos], board: [...state.board] }
  if (s.usage) s.usage = { byAgent: [...s.usage.byAgent], byPhase: [...s.usage.byPhase] }
  let out = JSON.stringify(s)
  while (bytes(out) > cap) {
    if (s.log.length) s.log.shift()
    else if (s.notes.length) s.notes.shift()
    else if (s.memos.length) s.memos.shift()
    else if (s.usage && s.usage.byAgent.length) s.usage = { ...s.usage, byAgent: s.usage.byAgent.slice(0, -1) }
    else if (s.board.length) s.board.pop()
    else break
    out = JSON.stringify(s)
  }
  return out
}

/** Write state.json atomically (state.json.tmp then rename) with seq = previous + 1. Returns the state written. */
export async function writeState(fs: BridgeFs, dir: string, input: BridgeInput, cap = STATE_CAP): Promise<BridgeState> {
  return writeStateFile(fs, join(dir, 'state.json'), input, cap)
}

async function writeStateFile(fs: BridgeFs, file: string, input: BridgeInput, cap: number): Promise<BridgeState> {
  let prev = 0
  try {
    const raw = await fs.read(file)
    const n = raw ? (JSON.parse(raw) as { seq?: unknown }).seq : 0
    if (typeof n === 'number' && Number.isFinite(n) && n > 0) prev = Math.floor(n)
  } catch {
    prev = 0
  }
  const state = buildState(prev + 1, input)
  const tmp = `${file}.tmp`
  await fs.write(tmp, fitState(state, cap))
  await fs.rename(tmp, file)
  return state
}

export type ChatIndexEntry = { sessionId: string; cwd: string; updatedAt: number }
export const CHAT_LIMIT = 50
const SESSION_ID = /^[A-Za-z0-9_-]{1,100}$/

/** Write state-<sessionId>.json (same shape and cap as state.json) and refresh index.json, newest first. Both writes go through tmp+rename. */
export async function writeChatState(fs: BridgeFs, dir: string, sessionId: string, cwd: string, input: BridgeInput, cap = STATE_CAP): Promise<BridgeState> {
  if (!SESSION_ID.test(sessionId)) throw new Error('bad sessionId')
  const state = await writeStateFile(fs, join(dir, `state-${sessionId}.json`), input, cap)
  const file = join(dir, 'index.json')
  let list: ChatIndexEntry[] = []
  try {
    const raw = await fs.read(file)
    const parsed: unknown = raw ? JSON.parse(raw) : []
    if (Array.isArray(parsed)) {
      list = parsed.filter(
        (e): e is ChatIndexEntry => !!e && typeof e.sessionId === 'string' && SESSION_ID.test(e.sessionId) && typeof e.cwd === 'string' && typeof e.updatedAt === 'number',
      )
    }
  } catch {
    list = []
  }
  list = [{ sessionId, cwd, updatedAt: input.at }, ...list.filter(e => e.sessionId !== sessionId)].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, CHAT_LIMIT)
  const tmp = `${file}.tmp`
  await fs.write(tmp, JSON.stringify(list))
  await fs.rename(tmp, file)
  return state
}

export const COMMAND_TYPES = ['open-chat', 'send', 'branch', 'pick-direction', 'approve', 'reject', 'steer'] as const
export type CommandType = (typeof COMMAND_TYPES)[number]
export type Command = { type: CommandType; nonce: string; item?: string; text?: string; to?: string; choice?: number | string; reason?: string }
export type Ack = { file: string; nonce: string; ok: boolean; reason?: string }

const str = (v: unknown, max = 4000): v is string => typeof v === 'string' && v.trim().length > 0 && v.length <= max

/** Schema check for one parsed inbox object. Returns the clean command or an error string. */
export function checkCommand(raw: unknown): Command | string {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return 'not an object'
  const o = raw as Record<string, unknown>
  if (typeof o.type !== 'string' || !(COMMAND_TYPES as readonly string[]).includes(o.type)) return 'type not allowed'
  const type = o.type as CommandType
  if (!str(o.nonce, 128)) return 'bad nonce'
  const c: Command = { type, nonce: o.nonce }
  if (o.to !== undefined) {
    if (!str(o.to, 100)) return 'bad to'
    c.to = o.to
  }
  if (o.reason !== undefined) {
    if (typeof o.reason !== 'string' || o.reason.length > 4000) return 'bad reason'
    c.reason = o.reason
  }
  if (type === 'send' || type === 'steer') {
    if (!str(o.text)) return 'bad text'
    c.text = o.text
  } else if (type === 'pick-direction') {
    const ch = o.choice
    if (!((typeof ch === 'number' && Number.isInteger(ch) && ch >= 0 && ch <= 9) || str(ch, 100))) return 'bad choice'
    c.choice = ch as number | string
  } else {
    if (!str(o.item, 200)) return 'bad item'
    c.item = o.item
  }
  return c
}

/**
 * Read inbox/*.json, validate, and move every handled file to inbox/done/.
 * Files not ending in .json (e.g. .tmp) are left alone. `seen` holds nonces already accepted; the caller keeps it between polls.
 */
export async function pollInbox(fs: BridgeFs, dir: string, seen: Set<string> = new Set()): Promise<{ commands: Command[]; acks: Ack[] }> {
  const inbox = join(dir, 'inbox')
  const commands: Command[] = []
  const acks: Ack[] = []
  let names: string[] = []
  try {
    names = await fs.list(inbox)
  } catch {
    return { commands, acks }
  }
  for (const name of names.filter(n => n.endsWith('.json') && !/[\\/]/.test(n) && !n.includes('..')).sort()) {
    const path = join(inbox, name)
    let raw: string | null = null
    try {
      raw = await fs.read(path)
    } catch {
      raw = null
    }
    if (raw === null) continue
    let parsed: unknown
    let res: Command | string
    try {
      parsed = JSON.parse(raw)
      res = checkCommand(parsed)
    } catch {
      res = 'bad json'
    }
    const nonce = typeof (parsed as { nonce?: unknown } | undefined)?.nonce === 'string' ? (parsed as { nonce: string }).nonce : ''
    if (typeof res === 'string') acks.push({ file: name, nonce, ok: false, reason: res })
    else if (seen.has(res.nonce)) acks.push({ file: name, nonce: res.nonce, ok: false, reason: 'replayed nonce' })
    else {
      seen.add(res.nonce)
      commands.push(res)
      acks.push({ file: name, nonce: res.nonce, ok: true })
    }
    try {
      await fs.rename(path, join(join(inbox, 'done'), name))
    } catch {
      try {
        await fs.remove(path)
      } catch {
        // leave it; the nonce check stops a replay
      }
    }
  }
  return { commands, acks }
}
