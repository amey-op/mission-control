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

export type BridgeItem = {
  id: string; title: string; status: string; tier?: string; role?: string; owner?: string
  seatRole?: string; handoff?: { summary: string }; handoffAt?: number
}
export type BridgeWorker = { id: string; item: string; status: string }
export type BridgeMemo = { from: string; to: string; text: string; at: number }
export type BridgeDirection = { name: string; concept: string; palette: string; type: string; layout: string }
export type BridgePlanItem = { id: string; title: string; tier: string; size: string }
export type BridgePlan = { goal: string; items: BridgePlanItem[]; estimateUsd: number }
export type BridgeUsageRow = { name: string; input?: number; output?: number; usd: number }
export type BridgeUsage = { byAgent: BridgeUsageRow[]; byPhase: BridgeUsageRow[] }
export type BridgeLedgerRun = { goal: string; usd: number; tokens: number; when: number }
export type BridgeRoleHandoffs = {
  directions?: BridgeDirection[]
  critic?: { score: number; defects: string[] }
  lead?: string
}
export const USAGE_AGENTS = 12
export type BridgeInput = {
  at: number
  board: BridgeItem[]
  phase?: string
  budget?: string
  runSpentUsd?: number
  workers?: BridgeWorker[]
  memos?: BridgeMemo[]
  notes?: string[]
  log?: string[]
  directions?: BridgeDirection[]
  plan?: BridgePlan
  usage?: BridgeUsage
  ledger?: BridgeLedgerRun[]
  roleHandoffs?: BridgeRoleHandoffs
}
export type BridgeState = Required<Omit<BridgeInput, 'directions' | 'plan' | 'usage' | 'ledger' | 'runSpentUsd' | 'roleHandoffs'>> & {
  seq: number
  handoffs?: Record<string, string>
} & Pick<BridgeInput, 'directions' | 'plan' | 'usage' | 'ledger' | 'runSpentUsd'>

const join = (dir: string, name: string) => `${dir.replace(/[\\/]+$/, '')}/${name}`
const bytes = (s: string) => new TextEncoder().encode(s).length
const summary = (s: string) => s.replace(/\s+/g, ' ').trim().slice(0, 2400).replace(/[\uD800-\uDBFF]$/, '')

/** Match hand-offs to stable floor keys, including seats that stand in after a person leaves. */
export function personHandoffs(input: BridgeInput): Record<string, string> {
  const result = new Map<string, string>()
  const put = (key: string, value: string) => {
    const text = summary(value)
    if (text && !result.has(key)) result.set(key, text)
  }
  const workers = new Map(input.workers?.map(w => [w.item, w.id]))
  const latest = [...input.board].reverse().sort((a, b) => (b.handoffAt ?? 0) - (a.handoffAt ?? 0))
  for (const i of latest) {
    const owner = i.owner || workers.get(i.id)
    if (!i.handoff || !owner) continue
    put(`agent:${owner}`, i.handoff.summary)
    put(`idle:${i.seatRole ?? i.role ?? 'builder'}`, i.handoff.summary)
  }
  for (const i of latest) {
    const owner = i.owner || workers.get(i.id)
    const handoff = owner && result.get(`agent:${owner}`)
    if (handoff) put(`worker:${i.id}`, handoff)
  }
  const roles = input.roleHandoffs
  const directions = roles?.directions?.length ? roles.directions : input.directions
  if (directions?.length) put('idle:researcher', directions.map(d => `${d.name} — ${d.concept}`).join(' · '))
  if (roles?.critic) {
    const { score, defects } = roles.critic
    const review = `Score ${score}/10. ${defects.length ? `Defects: ${defects.join(' · ')}` : 'No defects reported.'}`
    put('reviewer', review)
    put('idle:reviewer', review)
  }
  if (roles?.lead) put('head', roles.lead)
  return Object.fromEntries(result)
}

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
  const handoffs = personHandoffs(input)
  if (Object.keys(handoffs).length) extra.handoffs = handoffs
  if (input.directions) extra.directions = input.directions.map(d => ({ name: d.name, concept: d.concept, palette: d.palette, type: d.type, layout: d.layout }))
  if (input.plan) {
    extra.plan = {
      goal: input.plan.goal,
      items: input.plan.items.map(i => ({ id: i.id, title: i.title, tier: i.tier, size: i.size })),
      estimateUsd: num(input.plan.estimateUsd),
    }
  }
  if (input.usage) extra.usage = trimUsage(input.usage)
  if (input.runSpentUsd !== undefined) extra.runSpentUsd = num(input.runSpentUsd)
  if (input.ledger) extra.ledger = [...input.ledger]
  return {
    ...extra,
    seq,
    at: input.at,
    board: input.board.map(item),
    phase: input.phase === 'scout' && extra.directions?.length ? 'pick' : input.phase ?? '',
    budget: input.budget ?? '',
    workers: (input.workers ?? []).map(w => ({ id: w.id, item: w.item, status: w.status })),
    memos: (input.memos ?? []).slice(-MEMO_LIMIT),
    notes: [...(input.notes ?? [])],
    log: [...(input.log ?? [])],
  }
}

/** Serialize under the cap by trimming logs, notes, memos, usage agents, past runs, then board items. */
export function fitState(state: BridgeState, cap = STATE_CAP): string {
  const s: BridgeState = { ...state, notes: [...state.notes], log: [...state.log], memos: [...state.memos], board: [...state.board] }
  const handoffs = Object.entries(s.handoffs ?? {}).reverse()
  if (s.handoffs) s.handoffs = { ...s.handoffs }
  if (s.usage) s.usage = { byAgent: [...s.usage.byAgent], byPhase: [...s.usage.byPhase] }
  if (s.ledger) s.ledger = [...s.ledger]
  let out = JSON.stringify(s)
  while (bytes(out) > cap) {
    if (s.log.length) s.log.shift()
    else if (s.notes.length) s.notes.shift()
    else if (s.memos.length) s.memos.shift()
    else if (s.usage && s.usage.byAgent.length) s.usage = { ...s.usage, byAgent: s.usage.byAgent.slice(0, -1) }
    else if (s.ledger?.length) s.ledger.pop()
    else if (handoffs.length) delete s.handoffs![handoffs.shift()![0]]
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

export type ChatIndexEntry = { sessionId: string; cwd: string; updatedAt: number; goal?: string; title?: string; active?: boolean }
export const CHAT_LIMIT = 50
const SESSION_ID = /^[A-Za-z0-9_-]{1,100}$/

/** Write state-<sessionId>.json (same shape and cap as state.json) and refresh index.json, newest first. Both writes go through tmp+rename. */
export async function writeChatState(fs: BridgeFs, dir: string, sessionId: string, cwd: string, input: BridgeInput & Pick<ChatIndexEntry, 'goal' | 'title' | 'active'>, cap = STATE_CAP): Promise<BridgeState> {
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
  const title = input.title?.trim().slice(0, 60).replace(/[\uD800-\uDBFF]$/, '')
  const entry: ChatIndexEntry = {
    sessionId, cwd, updatedAt: input.at,
    ...(input.goal !== undefined ? { goal: input.goal.slice(0, 60).replace(/[\uD800-\uDBFF]$/, '') } : {}),
    ...(title ? { title } : {}),
    ...(input.active !== undefined ? { active: input.active } : {}),
  }
  list = [entry, ...list.filter(e => e.sessionId !== sessionId)].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, CHAT_LIMIT)
  const tmp = `${file}.tmp`
  await fs.write(tmp, JSON.stringify(list))
  await fs.rename(tmp, file)
  return state
}

export const COMMAND_TYPES = ['open-chat', 'send', 'branch', 'pick-direction', 'approve', 'reject', 'deny', 'steer', 'pause', 'resume', 'stop', 'ship-stop', 'coding-order'] as const
export type CommandType = (typeof COMMAND_TYPES)[number]
export type Command = { type: Exclude<CommandType, 'deny'>; nonce: string; item?: string; text?: string; to?: string; choice?: number | string; reason?: string }
export type Ack = { file: string; nonce: string; ok: boolean; reason?: string }

const COMMAND_ID = /^[A-Za-z0-9_-]{1,64}$/
const TEXT_LIMIT = 2000
const str = (v: unknown, max: number): v is string => typeof v === 'string' && v.length <= max && v.trim().length > 0
const commandId = (v: unknown): v is string => typeof v === 'string' && COMMAND_ID.test(v)
const suffix = () => `${Date.now()}-${Math.random().toString(36).slice(2)}`

/** Publish the app handshake challenge atomically. The command's own nonce remains its replay ID. */
export async function writeHello(fs: BridgeFs, dir: string, nonce: string): Promise<void> {
  if (!str(nonce, 128)) throw new Error('bad hello nonce')
  const tmp = join(dir, `.hello-${suffix()}.tmp`)
  await fs.write(tmp, JSON.stringify({ nonce, at: Date.now() }))
  await fs.rename(tmp, join(dir, 'hello.json'))
}

/** Schema check for one parsed inbox object. Returns the clean command or an error string. */
export function checkCommand(raw: unknown, expectedNonce?: string): Command | string {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return 'not an object'
  const o = raw as Record<string, unknown>
  if (typeof o.type !== 'string' || !(COMMAND_TYPES as readonly string[]).includes(o.type)) return 'type not allowed'
  const type = o.type === 'deny' ? 'reject' : o.type as Command['type']
  if (!str(o.nonce, 128)) return 'bad nonce'
  if (expectedNonce !== undefined && (!str(expectedNonce, 128) || o.hello !== expectedNonce)) return 'bad hello'
  const c: Command = { type, nonce: o.nonce }
  if (o.to !== undefined) {
    if (!commandId(o.to)) return 'bad to'
    c.to = o.to
  }
  if (o.item !== undefined && !(type === 'open-chat' && o.item === null)) {
    if (!commandId(o.item)) return 'bad item'
    c.item = o.item
  }
  if (o.text !== undefined) {
    if (typeof o.text !== 'string') return 'bad text'
    // Avoid leaving half of a surrogate pair at the clipping boundary.
    c.text = o.text.slice(0, TEXT_LIMIT).replace(/[\uD800-\uDBFF]$/, '')
  }
  if (o.reason !== undefined) {
    if (typeof o.reason !== 'string' || o.reason.length > 4000) return 'bad reason'
    c.reason = o.reason
  }
  if (type === 'send' || type === 'steer') {
    if (!c.text?.trim()) return 'bad text'
  } else if (type === 'coding-order') {
    if (!c.text || !/^(codex|agy|claude)(,(codex|agy|claude)){0,2}$/.test(c.text) || new Set(c.text.split(',')).size !== c.text.split(',').length) return 'bad order'
  } else if (type === 'pick-direction') {
    const ch = o.choice
    if (!((typeof ch === 'number' && Number.isInteger(ch) && ch >= 0 && ch <= 9) || str(ch, 100))) return 'bad choice'
    c.choice = ch as number | string
  } else if (type === 'branch' && c.item === undefined) return 'bad item'
  else if ((type === 'open-chat' || type === 'pause' || type === 'resume' || type === 'stop') && c.to === undefined && c.item === undefined)
    return 'missing target'
  return c
}

/**
 * Read inbox/*.json, validate, and move every handled file to inbox/done/.
 * Files not ending in .json (e.g. .tmp) are left alone. The caller keeps `seen` between polls and passes the hello nonce once configured.
 */
export async function pollInbox(fs: BridgeFs, dir: string, seen: Set<string> = new Set(), expectedNonce?: string, chat?: string): Promise<{ commands: Command[]; acks: Ack[] }> {
  const inbox = join(dir, 'inbox')
  const done = join(inbox, 'done')
  const commands: Command[] = []
  const acks: Ack[] = []
  let names: string[] = []
  try {
    names = await fs.list(inbox)
  } catch {
    return { commands, acks }
  }
  let archiveReady = false
  let lastReceipt: { lastId: string; at: number } | undefined
  for (const name of names.filter(n => /^[A-Za-z0-9_-][A-Za-z0-9_.-]*\.json$/.test(n) && !n.includes('..')).sort()) {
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
      res = checkCommand(parsed, expectedNonce)
    } catch {
      res = 'bad json'
    }
    // every chat polls the same inbox: a command addressed to another chat stays for that chat
    const target = (parsed as { chat?: unknown } | null | undefined)?.chat
    if (chat !== undefined && typeof target === 'string' && target !== chat) continue
    const candidate = (parsed as { nonce?: unknown } | null | undefined)?.nonce
    const nonce = str(candidate, 128) ? candidate : ''
    const receipt = { lastId: nonce || name.slice(0, -5), at: Date.now() }
    try {
      if (!archiveReady) {
        const marker = join(done, '.archive-ready')
        if (await fs.read(marker) === null) await fs.write(marker, '')
        archiveReady = true
      }
      const archive = join(done, name)
      const dest = await fs.read(archive) === null ? archive : join(done, `${name.slice(0, -5)}-${suffix()}.json`)
      await fs.rename(path, dest)
    } catch {
      // A failed move leaves the file for another poll. Another poll may already have claimed it.
      continue
    }
    lastReceipt = receipt
    if (typeof res === 'string') acks.push({ file: name, nonce, ok: false, reason: res })
    else if (seen.has(res.nonce)) acks.push({ file: name, nonce: res.nonce, ok: false, reason: 'replayed nonce' })
    else {
      seen.add(res.nonce)
      commands.push(res)
      acks.push({ file: name, nonce: res.nonce, ok: true })
    }
  }
  if (lastReceipt !== undefined) {
    const ackTmp = join(dir, `.ack-${suffix()}.tmp`)
    try {
      await fs.write(ackTmp, JSON.stringify(lastReceipt))
      await fs.rename(ackTmp, join(dir, 'ack.json'))
    } catch {
      // Receipt publication does not invalidate commands already moved into done/.
    }
  }
  return { commands, acks }
}
