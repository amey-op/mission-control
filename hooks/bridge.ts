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
export type BridgeInput = {
  at: number
  board: BridgeItem[]
  phase?: string
  budget?: string
  workers?: BridgeWorker[]
  memos?: BridgeMemo[]
  notes?: string[]
  log?: string[]
}
export type BridgeState = Required<Omit<BridgeInput, 'phase' | 'budget'>> & { seq: number; phase: string; budget: string }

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

/** Build the state object (memos trimmed to the last 20). */
export function buildState(seq: number, input: BridgeInput): BridgeState {
  return {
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
  let out = JSON.stringify(s)
  while (bytes(out) > cap) {
    if (s.log.length) s.log.shift()
    else if (s.notes.length) s.notes.shift()
    else if (s.memos.length) s.memos.shift()
    else if (s.board.length) s.board.pop()
    else break
    out = JSON.stringify(s)
  }
  return out
}

/** Write state.json atomically (state.json.tmp then rename) with seq = previous + 1. Returns the state written. */
export async function writeState(fs: BridgeFs, dir: string, input: BridgeInput, cap = STATE_CAP): Promise<BridgeState> {
  const file = join(dir, 'state.json')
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
