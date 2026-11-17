// Agent spike (A0): tries each engine agent feature once and records what worked.
// Pure: the engine is injected (register.tsx passes thin wrappers over the host API).

export type SpikeStepName =
  | 'model.fork'
  | 'model.classify'
  | 'spawn.fork'
  | 'spawn.teammate'
  | 'send.agent'
  | 'send.session'
  | 'session.messages'
  | 'agent.list'

export const SPIKE_STEPS: readonly SpikeStepName[] = [
  'model.fork',
  'model.classify',
  'spawn.fork',
  'spawn.teammate',
  'send.agent',
  'send.session',
  'session.messages',
  'agent.list',
]

export const SPIKE_LABELS = ['social', 'changes', 'suggestions', 'planning'] as const
export const SPIKE_TEAMMATE = 'mc-spike-mate'

export type SpikeResult = { step: SpikeStepName; ok: boolean; detail: string; ms: number }

export type SpikeSpawn = { agentId?: string; teammateId?: string; model?: string; deny?: string }

export type SpikeEngine = {
  fork: (req: { prompt: string }) => Promise<{ isAnswered: boolean; text?: string; reason?: string }>
  classify: (text: string, labels: readonly string[]) => Promise<string | undefined>
  spawn: (args: {
    prompt: string
    description?: string
    subagentType?: string
    name?: string
  }) => Promise<SpikeSpawn>
  send: (args: { to: string | { sessionId: string } | { agentId: string }; text: string }) => Promise<unknown>
  messages: (args?: { agentId?: string }) => Promise<unknown>
  listAgents: () => Promise<Array<{ id: string; teammateId?: string }>>
  /** another running chat to message, when the user has one; the step is recorded not-ok without it */
  otherSessionId?: () => Promise<string | undefined>
  now?: () => number
}

const msg = (e: unknown): string => (e instanceof Error ? e.message : String(e))
const short = (s: string, n = 80): string => (s.length > n ? s.slice(0, n) + '...' : s)
const denyOf = (v: unknown): string | undefined =>
  v && typeof v === 'object' && 'deny' in v && typeof (v as { deny: unknown }).deny === 'string'
    ? (v as { deny: string }).deny
    : undefined

export async function runSpike(engine: SpikeEngine): Promise<SpikeResult[]> {
  const now = engine.now ?? Date.now
  const out: SpikeResult[] = []
  let forkId: string | undefined
  let mateId: string | undefined

  const run = async (step: SpikeStepName, fn: () => Promise<{ ok: boolean; detail: string }>) => {
    const t0 = now()
    let r: { ok: boolean; detail: string }
    try {
      r = await fn()
    } catch (e) {
      r = { ok: false, detail: 'threw: ' + msg(e) }
    }
    out.push({ step, ok: r.ok, detail: r.detail, ms: Math.max(0, now() - t0) })
  }

  await run('model.fork', async () => {
    const r = await engine.fork({ prompt: 'Answer in one short line: what is this session about?' })
    return r.isAnswered && r.text
      ? { ok: true, detail: short(r.text) }
      : { ok: false, detail: 'no reply: ' + (r.reason ?? 'unknown') }
  })

  await run('model.classify', async () => {
    const r = await engine.classify('Please add a dark mode toggle', SPIKE_LABELS)
    return r !== undefined && (SPIKE_LABELS as readonly string[]).includes(r)
      ? { ok: true, detail: r }
      : { ok: false, detail: r === undefined ? 'no label' : 'not a label: ' + r }
  })

  await run('spawn.fork', async () => {
    const r = await engine.spawn({
      prompt: "Reply with the single word 'ready'.",
      description: 'mc spike fork',
      subagentType: 'fork',
    })
    if (r.deny) return { ok: false, detail: 'denied: ' + r.deny }
    if (!r.agentId) return { ok: false, detail: 'no agentId' }
    forkId = r.agentId
    return { ok: true, detail: 'agentId ' + r.agentId }
  })

  await run('spawn.teammate', async () => {
    const r = await engine.spawn({
      prompt: "Reply with the single word 'ready', then wait for messages.",
      description: 'mc spike teammate',
      name: SPIKE_TEAMMATE,
    })
    if (r.deny) return { ok: false, detail: 'denied: ' + r.deny }
    if (!r.agentId) return { ok: false, detail: 'no agentId' }
    mateId = r.agentId
    return { ok: true, detail: 'agentId ' + r.agentId + (r.teammateId ? ', ' + r.teammateId : '') }
  })

  await run('send.agent', async () => {
    const to = mateId ?? forkId
    if (!to) return { ok: false, detail: 'skipped: no agent was spawned' }
    const r = await engine.send({ to: { agentId: to }, text: 'ping from mc spike' })
    const d = denyOf(r)
    return d ? { ok: false, detail: 'denied: ' + d } : { ok: true, detail: 'queued to ' + to }
  })

  await run('send.session', async () => {
    const sid = engine.otherSessionId ? await engine.otherSessionId() : undefined
    if (!sid) return { ok: false, detail: 'skipped: no other running chat to message' }
    const r = await engine.send({ to: { sessionId: sid }, text: 'ping from mc spike' })
    const d = denyOf(r)
    return d ? { ok: false, detail: 'denied: ' + d } : { ok: true, detail: 'queued to ' + sid }
  })

  await run('session.messages', async () => {
    const id = forkId ?? mateId
    if (!id) return { ok: false, detail: 'skipped: no agent was spawned' }
    const r = await engine.messages({ agentId: id })
    const d = denyOf(r)
    if (d) return { ok: false, detail: 'denied: ' + d }
    return Array.isArray(r)
      ? { ok: true, detail: r.length + ' messages for ' + id }
      : { ok: false, detail: 'unexpected shape' }
  })

  await run('agent.list', async () => {
    const list = await engine.listAgents()
    const ids = [forkId, mateId].filter((x): x is string => !!x)
    const found = ids.filter((id) => list.some((a) => a.id === id))
    return {
      ok: ids.length > 0 && found.length === ids.length,
      detail: list.length + ' agents, ' + found.length + '/' + ids.length + ' spawned seen',
    }
  })

  return out
}

export function formatSpike(rows: SpikeResult[]): string {
  return rows.map((r) => (r.ok ? 'ok   ' : 'FAIL ') + r.step + ' (' + r.ms + 'ms) ' + r.detail).join('\n')
}
