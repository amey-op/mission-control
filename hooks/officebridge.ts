import type { Board, CodingTier, ShipRun } from '../types'
import { fitState, pollInbox, writeChatState, writeHello, writeState, type BridgeDirection, type BridgeFs, type BridgeItem, type BridgeLedgerRun, type BridgeRoleHandoffs, type BridgeState, type Command } from './bridge'
import { parseHandoff } from './board'
import { parseCritic } from './critic'
import { parseDirections } from './directions'
import { readCodexUsage } from './codexusage'
import { castOf, CHARACTERS } from './office/people'
import { projectFolder } from './office/transcript'
import { estimateUsd, stopShip, type ShipPhase } from './ship'
import { approvePlan, budgetProtocolLine, fileUsageSink, rejectPlan, runIdFor, steerAgent, type OrchHost } from './orch'
import { homeOf, setCodingOrder, type Cell, type Host, type KeyValueStore } from './shared'
import { runSummary, type UsageEntry } from './usage'

export type OfficeBridgeHost = OrchHost & {
  ship: Pick<Cell<ShipRun | null>, 'get' | 'set'>
  fs: Host['fs'] & {
    rename: BridgeFs['rename']
    remove: (path: string) => Promise<unknown>
  }
  store: Host['store'] & KeyValueStore
}

/** The Office app's file bridge: ~/.claude/boards/office/state.json out, inbox/*.json in. */
function officeFs(h: OfficeBridgeHost): BridgeFs {
  return {
    read: async p => {
      try {
        return String(await h.fs.read(p))
      } catch {
        return null
      }
    },
    write: async (p, d) => {
      await h.fs.write(p, d)
    },
    rename: (a, b) => h.fs.rename(a, b),
    list: async d => (await h.fs.list(d)).map(e => e.name),
    remove: async p => {
      await h.fs.remove(p)
    },
  }
}

/** Codex usage, read from its session log at most once a minute and kept in $.store 'codexUsage' (the Usage tab reads it there). */
async function codexUsageCached(h: OfficeBridgeHost, home: string) {
  const now = await h.clock.now()
  const cached = (await h.store.get('codexUsage')) as { at: number; value: Awaited<ReturnType<typeof readCodexUsage>> } | undefined
  const resets = [cached?.value?.fiveHour.resetsAt, cached?.value?.week.resetsAt]
  if (cached && now - cached.at < 60_000 && !resets.some(reset => reset && Date.parse(reset) <= now)) return cached.value
  const value = await readCodexUsage(h.fs, home, now).catch(() => null)
  await h.store.set('codexUsage', { at: now, value })
  return value
}

type UsageValue = Awaited<ReturnType<typeof readCodexUsage>>
/** agy usage: the last reading scripts/agy.js saved to boards/office/agy-usage.json (on usage, and at the start and end of every agy run), with its time. */
async function agyUsageCached(h: OfficeBridgeHost, home: string) {
  try {
    const raw = await h.fs.read(`${home}/.claude/boards/office/agy-usage.json`)
    const saved = JSON.parse(String(raw)) as { at?: number; value: UsageValue }
    return saved.value ? { ...saved.value, checkedAt: saved.at } : null
  } catch {
    return null
  }
}

type FinishedRun = BridgeLedgerRun & { runId: string; turns: number }

type TranscriptHandoffs = BridgeRoleHandoffs & { workers: Record<string, { owner: string; summary: string; at: number }> }
const safeId = /^[\w-]+$/

async function readChatTitle(fs: BridgeFs, root: string, cwd: string, chat: string): Promise<string | undefined> {
  const raw = await fs.read(`${root}/${projectFolder(cwd)}/${chat}.jsonl`)
  if (!raw) return
  for (let end = raw.length; end > 0;) {
    const start = raw.lastIndexOf('\n', end - 1) + 1
    const line = raw.slice(start, end)
    end = start - 1
    if (!line.includes('"custom-title"')) continue
    try {
      const row = JSON.parse(line)
      if (row?.type === 'custom-title' && row.sessionId === chat && typeof row.customTitle === 'string') return row.customTitle
    } catch {
      // The transcript may end in a partial line.
    }
  }
}

function lastAnswer(raw: string | null, since: number, marker?: RegExp) {
  const lines = (raw ?? '').trimEnd().split('\n')
  for (let i = lines.length - 1; i >= 0; i--) {
    try {
      const row = JSON.parse(lines[i]!)
      if (row?.type !== 'assistant' || row.message?.stop_reason !== 'end_turn') continue
      const at = Date.parse(row.timestamp)
      if (!(at >= since)) continue
      const text = row.message.content.filter((b: { type: string }) => b.type === 'text')
        .map((b: { text: string }) => b.text).join('\n').trim()
      if (text && (!marker || marker.test(text))) return { text, at }
    } catch {
      // The transcript may have a partial last line while the engine writes it.
    }
  }
}

/** Recover summaries that the board and direction picker no longer retain. */
export async function readOfficeHandoffs(fs: BridgeFs, root: string, cwd: string, chat: string, board: readonly BridgeItem[], since = 0): Promise<TranscriptHandoffs> {
  const result: TranscriptHandoffs = { workers: Object.create(null) }
  if (!safeId.test(chat)) return result
  const first = projectFolder(cwd.replace(/\\/g, '/'))
  const folders = await fs.list(root).catch(() => [])
  for (const folder of new Set([first, ...folders])) {
    const path = `${root}/${folder}/${chat}`
    const main = await fs.read(`${path}.jsonl`)
    if (!main) continue
    result.lead = lastAnswer(main, since)?.text
    const agents = `${path}/subagents`
    const readAgent = (id: string) => fs.read(`${agents}/agent-${id}.jsonl`)
    for (const i of board) {
      if (i.handoff?.summary || (i.status !== 'review' && i.status !== 'done') || !i.owner || !safeId.test(i.owner)) continue
      const answer = lastAnswer(await readAgent(i.owner), since, /(?:^|\n)\s*HANDOFF\b/)
      if (answer) result.workers[i.id] = { owner: i.owner, summary: parseHandoff(answer.text).summary, at: answer.at }
    }
    let scoutAt = 0
    let criticAt = 0
    for (const name of await fs.list(agents).catch(() => [])) {
      const id = /^agent-([\w-]+)\.meta\.json$/.exec(name)?.[1]
      if (!id) continue
      let meta: { agentType?: string }
      try { meta = JSON.parse((await fs.read(`${agents}/${name}`)) ?? '{}') ?? {} } catch { continue }
      if (meta.agentType === 'mission-control:scout') {
        const answer = lastAnswer(await readAgent(id), Math.max(since, scoutAt), /^\s*DIRECTION\s+\d/im)
        if (!answer) continue
        const parsed = parseDirections(answer.text)
        if (parsed.ok) { result.directions = parsed.directions; scoutAt = answer.at }
      } else if (meta.agentType === 'mission-control:critic') {
        const answer = lastAnswer(await readAgent(id), Math.max(since, criticAt), /^\s*SCORE\s*[:=]?\s*\d/im)
        if (answer) { result.critic = parseCritic(answer.text); criticAt = answer.at }
      }
    }
    break
  }
  return result
}

const usageRows = (entries: Record<string, UsageEntry>) =>
  Object.entries(entries).map(([name, entry]) => ({ name, input: entry.tokens, output: 0, usd: entry.usd }))

async function officeRun(h: OfficeBridgeHost, sessionId: string, board: Board | null, ship: ShipRun | null, at: number) {
  const goal = ship?.goal ?? board?.goal ?? ''
  const phase = ship?.phase ?? board?.state
  const active = phase !== 'done' && phase !== 'stopped' && phase !== 'rejected'
  const runId = runIdFor(board, ship)
  const summary = runSummary(await (await fileUsageSink(h)).read(), runId)
  const usage = { byAgent: usageRows(summary.byAgent), byPhase: usageRows(summary.byPhase) }
  const ledgerKey = 'officeLedger:' + sessionId
  let finished = ((await h.store.get(ledgerKey)) as FinishedRun[] | undefined) ?? []
  if (!active) {
    const { usd, tokens, turns } = summary
    const saved = finished.find(run => run.runId === runId)
    // Include turns booked after completion while keeping totals if old rows rotate out.
    if (!saved || turns > saved.turns) {
      const run = { runId, goal, usd, tokens, turns, when: saved?.when ?? at }
      finished = saved ? finished.map(row => row.runId === runId ? run : row) : [run, ...finished].slice(0, 50)
      await h.store.set(ledgerKey, finished)
    }
  }
  const ledger = finished.map(({ goal, usd, tokens, when }) => ({ goal, usd, tokens, when }))
  const runSpentUsd = active ? summary.usd : finished.find(run => run.runId === runId)?.usd ?? summary.usd
  return { runId, goal, active, usage, ledger, runSpentUsd }
}

/** Every 2 s: write state.json when something changed, then run the app's inbox commands. Never throws. */
export async function officeTick(h: OfficeBridgeHost) {
  try {
    const home = await homeOf(h)
    const dir = `${home}/.claude/boards/office`
    const fs = officeFs(h)
    const board = await h.st.board.get()
    const ship = await h.ship.get()
    const sessionId = await h.session.id()
    const chat = sessionId.replace(/[^A-Za-z0-9_-]/g, '')
    const items = board?.items ?? []
    const cast = castOf(items)
    const at = await h.clock.now()
    const cwd = await h.session.cwd()
    const publishedItems: BridgeItem[] = items.map(i => ({
      id: i.id, title: i.title, status: i.status, tier: i.tier, role: i.role, owner: i.owner,
      seatRole: cast.get(i.id), handoff: i.handoff, handoffAt: i.reviewAt ?? i.endedAt,
    }))
    const directions = ((await h.store.get(`directions:${sessionId}`)) as BridgeDirection[] | undefined)?.slice(0, 3) ?? []
    const since = ship?.startedAt ?? board?.createdAt ?? 0
    const handoffKey = `officeHandoffs:${sessionId}`
    let saved = (await h.store.get(handoffKey)) as { at: number; since: number; value: TranscriptHandoffs } | undefined
    if ((board || ship) && (!saved || saved.since !== since || at - saved.at >= 15_000)) {
      const value = await readOfficeHandoffs(fs, `${home}/.claude/projects`, cwd, chat, publishedItems, since)
      saved = { at, since, value }
      await h.store.set(handoffKey, saved)
    }
    const recent = saved?.value
    // a person is named by their own role; a second person of a role seated at another role's desk gets a number
    const perRole = new Map<string, number>()
    const workers = items.flatMap(i => {
      if (!i.owner || (i.status !== 'doing' && i.status !== 'review' && i.status !== 'done')) return []
      const role = i.role ?? 'builder'
      const n = (perRole.get(role) ?? 0) + 1
      perRole.set(role, n)
      const seat = cast.get(i.id) ?? role
      const name = seat === role ? CHARACTERS[seat] : `${role.charAt(0).toUpperCase()}${role.slice(1)} ${n}`
      return [{ id: i.owner, label: `${name} (${role})`, item: i.id, status: i.status }]
    })
    const input = {
      board: publishedItems.map(i => {
        const recovered = recent?.workers[i.id]
        return i.handoff?.summary || !recovered || recovered.owner !== i.owner ? i : { ...i, handoff: recovered, handoffAt: recovered.at }
      }),
      roleHandoffs: { directions: directions.length ? directions : recent?.directions, critic: recent?.critic, lead: recent?.lead || board?.report },
      phase: ship?.phase ?? board?.state ?? 'idle',
      budget: (await budgetProtocolLine(h)) ?? '',
      codex: await codexUsageCached(h, home),
      agy: await agyUsageCached(h, home),
      codingOrder: (await h.st.codingOrder?.get()) ?? ['codex', 'agy', 'claude'],
      workers,
      ...(board !== null && board.state === 'proposed'
        ? { plan: { goal: board.goal, items: items.map(i => ({ id: i.id, title: i.title, tier: i.tier, size: i.size ?? 'M' })), estimateUsd: estimateUsd(items) } }
        : {}),
      directions,
      memos: (((await h.store.get('memos')) as { from: string; to: string; text: string; at: number }[] | undefined) ?? []).slice(-20),
    }
    const run = board !== null || ship !== null ? await officeRun(h, sessionId, board, ship, at) : null
    const title = run && chat ? await readChatTitle(fs, `${home}/.claude/projects`, cwd, chat) : undefined
    const key = JSON.stringify({ input, run, title })
    const officeKey = 'officeKey:' + sessionId
    // only a chat with a board or a /ship run writes, so idle chats do not blank the app
    if (run && (await h.store.get(officeKey)) !== key) {
      // Preserve Office-specific fields before the bridge renames its temp file.
      const stateFs: BridgeFs = {
        ...fs,
        write: (path, data) => {
          if (!/\/state(?:-[\w-]+)?\.json\.tmp$/.test(path)) return fs.write(path, data)
          const state = { ...(JSON.parse(data) as BridgeState), codex: input.codex, agy: input.agy, codingOrder: input.codingOrder, workers }
          return fs.write(path, fitState(state))
        },
      }
      await writeState(stateFs, dir, { at, ...input, ...run })
      try {
        await writeChatState(stateFs, dir, chat, cwd, { at, ...input, ...run, title })
        await h.store.set(officeKey, key)
      } catch (err) {
        // per-chat file is extra; state.json above is the fallback. Keep the reason where it can be read.
        await fs.write(`${dir}/chat-state-error.txt`, String(err).slice(0, 500)).catch(() => undefined)
      }
    }
    const seenList = ((await h.store.get('officeSeen')) as string[] | undefined) ?? []
    const seen = new Set(seenList)
    // one hello nonce per machine, shared by every chat: the first chat writes it, the app copies it into each command
    let hello = ''
    try {
      hello = String((JSON.parse((await fs.read(`${dir}/hello.json`)) ?? '{}') as { nonce?: unknown }).nonce ?? '')
    } catch {
      hello = ''
    }
    if (hello === '') {
      hello = `${await h.clock.now()}-${Math.random().toString(36).slice(2, 12)}`
      await writeHello(fs, dir, hello)
    }
    const { commands } = await pollInbox(fs, dir, seen, hello, chat)
    if (commands.length === 0) return
    await h.store.set('officeSeen', [...seen].slice(-500))
    for (const c of commands) await officeCommand(h, c)
  } catch (err) {
    // the app is optional; a missing folder or a bad file never breaks the mod. Keep the reason where it can be read.
    try {
      const sid = (await h.session.id()).replace(/[^A-Za-z0-9_-]/g, '')
      await h.fs.write(`${await homeOf(h)}/.claude/boards/office/tick-error-${sid}.txt`, String((err as Error)?.stack ?? err).slice(0, 1500))
    } catch {
      // nothing more to do
    }
  }
}

async function officeCommand(h: OfficeBridgeHost, c: Command) {
  const lead = (text: string) => h.prompt.submit({ text: `Office app: ${text}`, asUser: true })
  switch (c.type) {
    case 'approve':
      return approvePlan(h)
    case 'reject':
      return rejectPlan(h)
    case 'steer': {
      const id = c.to ?? c.item ?? ''
      return steerAgent(h, { id, name: id, ...(c.to ? { agentId: c.to } : {}) }, c.text ?? '')
    }
    case 'pause':
    case 'resume':
    case 'stop': {
      const id = c.to ?? c.item ?? ''
      const owner = c.to ?? (await h.st.board.get())?.items.find(i => i.id === c.item)?.owner
      const text = c.type === 'pause'
        ? 'pause now: finish the current step, make no new changes, and wait for a resume message.'
        : c.type === 'resume'
          ? 'resume your work where you paused.'
          : 'stop now, make no more changes, and reply with a HANDOFF block saying what is done and what is not.'
      await steerAgent(h, { id, name: id, ...(owner ? { agentId: owner } : {}) }, text)
      if (c.type === 'stop') return lead(`the user stopped ${id}; review or rework its item when it hands off.`)
      return
    }
    case 'ship-stop': {
      const run = await h.ship.get()
      if (run === null) return lead('the user pressed Stop run, but no /ship run is active.')
      const out = await stopShip({ goal: run.goal, phase: run.phase as ShipPhase }, (await h.st.board.get())?.items ?? [], { send: h.send })
      await h.ship.set(r => (r === null ? r : { ...r, phase: out.state.phase }))
      return lead(`the user stopped the /ship run; ${out.notified.length} worker(s) were told to stop. Dispatch nothing new.`)
    }
    case 'pick-direction':
      await h.store.set(`directions:${await h.session.id()}`, [])
      return lead(`the user picked direction ${String(c.choice ?? 1)} in the Office app; continue /ship with it.`)
    case 'branch':
      return lead(`put item ${c.item ?? '?'} on its own branch and pull request${c.text ? ` (${c.text})` : ''}.`)
    case 'open-chat': {
      const items = (await h.st.board.get())?.items ?? []
      const target = c.to ?? c.item
      const item = items.find(i => i.id === c.item) ??
        items.find(i => target && (i.owner === target || i.reviewerAgent === target))
      const role = target && Object.hasOwn(CHARACTERS, target) ? target as keyof typeof CHARACTERS : undefined
      const name = item && c.to && item.reviewerAgent === c.to ? CHARACTERS.reviewer
        : item ? CHARACTERS[castOf(items).get(item.id) ?? item.role ?? 'builder']
        : role ? CHARACTERS[role] : 'a team member'
      const subject = item ? `${name} (item ${item.id})` : name
      return lead(`Note from the user about ${subject}: ${c.text?.trim() || 'they opened this person’s chat.'} Briefly acknowledge this note and continue the run without pausing for a reply.`)
    }
    case 'coding-order': {
      const order = (c.text ?? '').split(',').filter((t): t is CodingTier => t === 'codex' || t === 'agy' || t === 'claude')
      if (order.length) await setCodingOrder(h, order)
      return
    }
    case 'send':
      return lead(c.text ?? '')
  }
}
