import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Budget, LaterItem, Reading } from './budget'
import { KIND, pace, resumable, spent, unpark } from './budget'
import { ROLES as ROLE_SPECS } from './roles'
import { pollInbox, writeState, type BridgeFs, type Command } from './bridge'
import { checksResult, finishEvent, reviewPhase } from './shipfinish'
import { nextPhase } from './ship'
import { spentSince } from './usage'
import type { BudgetView } from './ui/usage'
import type { Advice, AgentRow, Rules, Board, BoardView, BrowserEvent, LedgerTask, Now, OfficeCall, ShipRun, BreakerState, OfficeFloor, OfficeSel, Shared, SkillRow, Tab, TierName, Todo } from '../types'
import { MAX_PARALLEL_WORKERS, orchText, REWORK_CAP, applyAgentDone, canStart, escalate, nextRunnable, normalizeItems, parseProjectConfig, planTable, replayEvents, validatePlan } from './board'
import { drawBand } from './ui/band'
import { drawLine } from './ui/parts'
import { drawBoard } from './ui/board'
import { drawLedger } from './ui/ledger'
import { drawSkills } from './ui/skills'
import { drawUsage } from './ui/usage'
import type { UsagePeriod } from './ui/contract'
import { byChat, byDay, byProject, lastDays, scanFiles, sumTotal } from './usage'
import type { UsageRow } from './usage'
import { drawWork } from './ui/work'
import { drawBoardTab, drawOffice, nextStep, selectedPerson } from './office/office'
import { formatSpike, runSpike } from './agentspike'
import { STEER_TEXT, report as breakerReport } from './breaker'
import { isStaleWake, withoutPastes } from './paste'
import { autoApprove, dispatchDenied, estimateUsd, shipReport, shipSkillText, stopShip, typedShip, type ShipPhase } from './ship'
import { C } from './theme'
import { BIG_AT, BROWSE_TEXT, FIND_SKILLS_TEXT, HEAVY_TEXT, PLAN_FIRST_PREFIX, PLAN_TEXT, RESEARCH_TEXT, addUsage, detectIntent, findOneText, fmtTokens, fmtUsd, isBrowserTool, labelFor, ledgerMarkdown, migrateHistory, newTask, parseFrontmatter, recommend, scoreBigness, summarizeBrowserCall } from './lib'
import { approvePlan, askReviewer, fileUsageSink, budgetAllowsAuto, budgetProtocolLine, dispatchWithBudget, onMeasure, runBudgetCommand, recordTurnUsage, closeOutBoard, endOrchestration, maybeWake, registerOrchestration, rejectPlan, removeItem, resetWake, scheduleAutoApprove, setItem, steerAgent, type OrchHost } from './orch'
import { SAID_FIELDS, officeData, officeEnabled, playDemo, refreshFloor, stopDemo } from './pane'
import { PANE, addSharedItem, ensureProjectConfig, finishCurrentTask, handoffShared, homeOf, joinBoard, leaveBoard, openPane, pollShared, postEvent, publishPlan, setGit, setOrchestrate, sharedStatus, startShared } from './shared'

const nowAtom = atom({ plugin: 'mission-control', key: 'now' } as const, null as Now | null)
const todosAtom = atom({ plugin: 'mission-control', key: 'todos' } as const, [] as Todo[])
const agentsAtom = atom({ plugin: 'mission-control', key: 'agents' } as const, [] as AgentRow[])
const agentModelsAtom = atom({ plugin: 'mission-control', key: 'agentModels' } as const, {} as Record<string, string>)
const skillsAtom = atom({ plugin: 'mission-control', key: 'skills' } as const, [] as SkillRow[])
const recsAtom = atom({ plugin: 'mission-control', key: 'recs' } as const, [] as string[])
const browserAtom = atom({ plugin: 'mission-control', key: 'browser' } as const, [] as BrowserEvent[])
const planOnAtom = atom({ plugin: 'mission-control', key: 'planOn' } as const, false)
const showAllAtom = atom({ plugin: 'mission-control', key: 'showAll' } as const, false)
const tabAtom = atom({ plugin: 'mission-control', key: 'tab' } as const, 'work' as Tab)
const adviceAtom = atom({ plugin: 'mission-control', key: 'advice' } as const, null as Advice | null)
const taskAtom = atom({ plugin: 'mission-control', key: 'task' } as const, null as LedgerTask | null)
const historyAtom = atom({ plugin: 'mission-control', key: 'history' } as const, [] as LedgerTask[])
const sessionUsdAtom = atom({ plugin: 'mission-control', key: 'sessionUsd' } as const, null as number | null)
const contextPctAtom = atom({ plugin: 'mission-control', key: 'contextPct' } as const, null as number | null)
const orchestrateAtom = atom({ plugin: 'mission-control', key: 'orchestrate' } as const, false)
const boardAtom = atom({ plugin: 'mission-control', key: 'board' } as const, null as Board | null)
const boardViewAtom = atom({ plugin: 'mission-control', key: 'boardView' } as const, 'plan' as BoardView)
const sharedAtom = atom(
  { plugin: 'mission-control', key: 'shared' } as const,
  { name: null, events: [], chats: [], me: '' } as Shared,
)
const officeSelAtom = atom({ plugin: 'mission-control', key: 'officeSel' } as const, null as OfficeSel)
const officeFloorAtom = atom({ plugin: 'mission-control', key: 'officeFloor' } as const, null as OfficeFloor | null)
const officeDemoAtom = atom({ plugin: 'mission-control', key: 'officeDemo' } as const, null as number | null)
const officeImageAtom = atom({ plugin: 'mission-control', key: 'officeImage' } as const, true as boolean)
const officeStepAtom = atom({ plugin: 'mission-control', key: 'officeStep' } as const, 0 as number)
const officeCallsAtom = atom({ plugin: 'mission-control', key: 'officeCalls' } as const, {} as Record<string, OfficeCall>)
const shipAtom = atom({ plugin: 'mission-control', key: 'ship' } as const, null as ShipRun | null)
const breakerAtom = atom({ plugin: 'mission-control', key: 'breaker' } as const, { calls: [], acted: {}, budgets: {} } as BreakerState)

const budgetAtom = atom({ plugin: 'mission-control', key: 'budget' } as const, null as Budget | null)
const rateLimitsAtom = atom({ plugin: 'mission-control', key: 'rateLimits' } as const, [] as Reading)
const laterAtom = atom({ plugin: 'mission-control', key: 'later' } as const, [] as LaterItem[])
const budgetForAtom = atom({ plugin: 'mission-control', key: 'budgetFor' } as const, '')

const rulesAtom = atom({ plugin: 'mission-control', key: 'rules' } as const, { git: 'leave' } as Rules)

const MINE = 'Made by you'
const MAX_PARALLEL = 4
const HEAVY_AT_TOOLS = 25
const PINNED = ['project-memory', 'commit'] as const
const AGENT_TYPES = ['Explore', 'general-purpose', 'Plan'] as const

// usage state lives here, not in atoms: the atom key list is in types/index.d.ts, which this item does not own
let usageRows: UsageRow[] | null = null
let usagePeriod: UsagePeriod = '7d'
// the chat picked in Usage; the ledger shows it until another is picked
let ledgerPick: string | null = null
// the Tab union lives in types/index.d.ts, which this item does not own
const USAGE_TAB = 'usage' as string as Tab

/** desktop pane: rough CSS pixels per text column, to size Svg frames */
const PX_PER_COLUMN = 7.5

let lastSnapshot = ''

const sameList = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((x, i) => x === b[i])

/** The skill the pinned name stands for: exact name, else the first whose name contains it. */
const resolvePinned = (name: string, list: readonly SkillRow[]): SkillRow | undefined =>
  list.find(s => s.name === name) ?? list.find(s => s.name.toLowerCase().includes(name))

/** The chat folder the skills were last scanned for. */
let skillsFor = ''

async function scanSkills($: EngineInterface) {
  const home = ((await $.env.get('USERPROFILE')) ?? '').replace(/\\/g, '/')
  const appData = ((await $.env.get('APPDATA')) ?? '').replace(/\\/g, '/')
  const found: SkillRow[] = []
  const seen = new Set<string>()

  const addDir = async (dir: string, source: string, prefix: string) => {
    let entries
    try {
      entries = await $.fs.list(dir)
    } catch {
      return
    }
    for (const ent of entries) {
      try {
        const text = String(await $.fs.read(`${dir}/${ent.name}/SKILL.md`))
        const fm = parseFrontmatter(text)
        const name = prefix + (fm.name ?? ent.name)
        if (seen.has(name)) continue
        seen.add(name)
        found.push({ name, description: fm.description ?? '', source: fm.origin === 'mine' ? MINE : source })
      } catch {
        // not a skill folder
      }
    }
  }

  const list = async (dir: string) => {
    try {
      return await $.fs.list(dir)
    } catch {
      return []
    }
  }

  if (home) {
    await addDir(`${home}/.claude/skills`, 'Yours', '')
    await addDir(`${home}/.agents/skills`, 'Yours', '')
  }
  // the chat's own folder, by absolute path (a relative one resolves against wherever the app was started)
  const cwd = String(await $.session.cwd()).replace(/\\/g, '/').replace(/\/+$/, '')
  if (cwd !== '') {
    await addDir(`${cwd}/.claude/skills`, 'Project', '')
    await addDir(`${cwd}/.agents/skills`, 'Project', '')
  }

  if (appData) {
    const root = `${appData}/Claude/local-agent-mode-sessions`
    for (const a of await list(root)) {
      for (const b of await list(`${root}/${a.name}`)) {
        const rpm = `${root}/${a.name}/${b.name}/rpm`
        for (const p of await list(rpm)) {
          if (!p.name.startsWith('plugin_')) continue
          let plugin = p.name
          try {
            const manifest = JSON.parse(String(await $.fs.read(`${rpm}/${p.name}/.claude-plugin/plugin.json`)))
            if (typeof manifest.name === 'string') plugin = manifest.name
          } catch {
            // keep the folder name
          }
          await addDir(`${rpm}/${p.name}/skills`, `Plugin: ${plugin}`, `${plugin}:`)
        }
      }
    }
  }

  // skills you made first, then the rest in the order found
  found.sort((a, b) => Number(b.source === MINE) - Number(a.source === MINE))
  await update($, skillsAtom, () => found)
}

async function refreshAgents($: EngineInterface) {
  const rows: AgentRow[] = (await $.agent.list()).map(a => ({
    id: a.id,
    type: a.type,
    description: a.description,
    status: a.status,
    parentId: a.parentId,
  }))
  const usage = await $.session.usage()
  const usd = usage.cost?.usd ?? null
  const pct = usage.context.percent ?? null
  const snapshot = JSON.stringify([rows, usd, pct === null ? null : Math.round(pct)])
  if (snapshot === lastSnapshot) return
  lastSnapshot = snapshot
  await update($, agentsAtom, () => rows)
  await update($, sessionUsdAtom, () => usd)
  await update($, contextPctAtom, () => pct)
}

function insertSkill($: EngineInterface, name: string) {
  return $.prompt.fill({ text: `/${name} `, mode: 'insert' })
}

async function pressPinned($: EngineInterface, name: string) {
  const skill = resolvePinned(name, await read($, skillsAtom))
  if (skill !== undefined) return insertSkill($, skill.name)
  return $.prompt.submit({ text: findOneText(name === 'commit' ? 'git commit' : name), asUser: true })
}

/** Usage rows for the chosen period, read once on first use. */
async function periodRows($: EngineInterface): Promise<UsageRow[]> {
  let all: UsageRow[] = usageRows ?? []
  if (usageRows === null) {
    usageRows = [] // started: a slow read is not begun twice
    all = await loadUsage($).catch(() => [] as UsageRow[])
  }
  const today = new Date(await $.clock.now()).toISOString().slice(0, 10)
  const p = usagePeriod
  return p === 'all' ? all : lastDays(all, today, p === 'today' ? 1 : p === '7d' ? 7 : 30)
}

/** Reads every transcript under ~/.claude/projects once; rows are one per project, chat and day. */
async function loadUsage($: EngineInterface) {
  const root = `${await homeOf(host($))}/.claude/projects`
  const list = async (dir: string) => {
    try {
      return (await $.fs.list(dir)).map(e => e.name)
    } catch {
      return [] as string[]
    }
  }
  const files: Record<string, string> = {}
  const take = async (rel: string) => {
    try {
      files[rel] = String(await $.fs.read(`${root}/${rel}`))
    } catch {
      // unreadable transcript: skip
    }
  }
  for (const proj of await list(root)) {
    for (const name of await list(`${root}/${proj}`)) {
      if (name.endsWith('.jsonl')) await take(`${proj}/${name}`)
      else
        for (const f of await list(`${root}/${proj}/${name}/subagents`))
          if (f.endsWith('.jsonl')) await take(`${proj}/${name}/subagents/${f}`)
    }
  }
  const rows = scanFiles(files)
  usageRows = rows
  $.ui.invalidate('ui.render')
  return rows
}


async function deploy($: EngineInterface, type: string) {
  const text = (await $.prompt.read()).text.trim()
  if (text === '') {
    $.ui.toast('Type the task in the prompt box first.')
    return
  }
  const running = (await $.agent.list()).filter(a => a.status === 'running').length
  if (running >= MAX_PARALLEL) {
    $.ui.toast(`${MAX_PARALLEL} subagents already running.`)
    return
  }
  const out = await $.agent.spawn({ prompt: text, description: text.slice(0, 40), subagentType: type })
  if (out.deny !== undefined) $.ui.toast(out.deny)
  else await $.prompt.fill({ text: '', mode: 'replace' })
}

async function planFirst($: EngineInterface, advice: Advice) {
  await update($, adviceAtom, () => null)
  if (advice.kind === 'heavy') {
    void $.prompt.submit({ text: HEAVY_TEXT, asUser: true })
    return
  }
  const draft = (await $.prompt.read()).text
  await $.prompt.fill({ text: PLAN_FIRST_PREFIX + draft, mode: 'replace' })
}

/** A prompt for the lead once whatever hook is running has returned. A prompt submitted from inside a command or a
 *  tool call waits for the session to go idle, and is lost when that hook's frame ends first; a timer runs later in a
 *  fresh frame (the review wakes work this way). */
function submitSoon($: EngineInterface, text: string) {
  $.clock.after(300, () => void $.prompt.submit({ text, asUser: true }))
}

/** /ship is a markdown prompt command (commands/ship.md), so the engine hands it to the model as a turn of its own: a
 *  prompt a plugin submits from a command, or spawns it starts there, are lost in a chat with no turn yet. This is its
 *  bookkeeping, from the prompt.submit hook: Orchestrate on and the run recorded with its limit, for auto-approve on
 *  propose_plan and the report after the last review. A limit given with the command wins over shipLimitUsd in
 *  .mission-control.json; without one the plan waits for the user. `stop` drops the run. */
async function beginShip($: EngineInterface, args: string) {
  if (args.trim() === 'stop') {
    const run = await read($, shipAtom)
    if (run === null) return
    const items = (await read($, boardAtom))?.items ?? []
    const out = await stopShip({ goal: run.goal, phase: run.phase as ShipPhase }, items, { send: req => $.session.send(req) })
    await update($, shipAtom, r => (r === null ? r : { ...r, phase: out.state.phase }))
    if (out.notified.length > 0) $.ui.toast(`/ship stopped; told ${out.notified.length} worker(s) to stop.`)
    return
  }
  const m = /^\s*\$(\d+(?:\.\d+)?)\s+/.exec(args)
  const goal = (m ? args.slice(m[0].length) : args).trim()
  if (goal === '') return
  let limitUsd = m ? Number(m[1]) : undefined
  if (limitUsd === undefined) {
    try {
      const cwd = String(await $.session.cwd()).replace(/\\/g, '/').replace(/\/+$/, '')
      limitUsd = parseProjectConfig(String(await $.fs.read(`${cwd}/.mission-control.json`))).shipLimitUsd
    } catch {
      // no project config
    }
  }
  await setOrchestrate(host($), true)
  const startedAt = await $.clock.now()
  await update($, shipAtom, () => ({ goal, phase: 'scout', startedAt, scouts: {}, ...(limitUsd !== undefined ? { limitUsd } : {}) }))
  $.ui.toast(limitUsd === undefined ? 'Shipping: the plan will wait for your approval.' : `Shipping: a plan estimated under $${limitUsd} starts by itself.`)
}

/** The circuit breaker on a worker's tool call: record it, and act once per new verdict. steer messages the worker,
 *  limit tells the lead, stop (only with allowStop) makes every later call of that worker refused. */
async function breakerCheck($: EngineInterface, agentId: string, tool: string, input: Record<string, unknown>, ok: boolean, text: string) {
  const at = await $.clock.now()
  const inputKey = JSON.stringify(input).slice(0, 300)
  // context the call added, in rough tokens: what was sent plus what came back
  const tokens = Math.ceil((inputKey.length + text.length) / 4)
  await update($, breakerAtom, x => ({ ...x, calls: [...x.calls, { agentId, tool, inputKey, ok, tokens, at }].slice(-400) }))
  const st = await read($, breakerAtom)
  const d = breakerReport(st.calls, st.budgets)[agentId]
  if (d === undefined || d.verdict === 'none' || st.acted[agentId] === d.verdict) return
  await update($, breakerAtom, x => ({ ...x, acted: { ...x.acted, [agentId]: d.verdict } }))
  const item = (await read($, boardAtom))?.items.find(i => i.owner === agentId)
  const who = item ? `the worker on ${item.id}` : `agent ${agentId}`
  if (d.verdict === 'steer') {
    await $.session.send({ to: { agentId }, text: `Mission Control: you look stuck (${d.reason}). ${d.steer ?? STEER_TEXT} (If you are re-running a check on purpose after a fix, carry on.)` })
  } else if (d.verdict === 'limit') {
    submitSoon($, `Mission Control breaker: ${who} is still stuck (${d.reason}) after a warning. Give it no new work; when it hands off, rework it with clear notes or escalate it.`)
  } else {
    $.ui.toast(`Mission Control stopped ${who} (${d.reason}).`)
    submitSoon($, `Mission Control breaker stopped ${who} (${d.reason}): its tool calls are refused from now on. Review or escalate the item.`)
  }
}

/** Wave A gate GA: try each engine agent feature once (agentspike.ts) and hand the report to the chat, which records it
 *  in memory/spike-agents.md. Another chat to message is not looked up yet, so that step reports skipped. */
async function spikeAgents($: EngineInterface) {
  const rows = await runSpike({
    fork: req => $.model.fork(req),
    classify: (text, labels) => $.model.classify(text, labels),
    spawn: args => $.agent.spawn(args),
    send: args => $.session.send(args),
    messages: args => (args?.agentId === undefined ? $.session.messages() : $.session.messages({ agentId: args.agentId })),
    listAgents: () => $.agent.list(),
  })
  const ok = rows.filter(r => r.ok).length
  await $.prompt.submit({ text: `Mission Control agent spike: ${ok}/${rows.length} steps worked.

${formatSpike(rows)}

Record these results under Results in memory/spike-agents.md.`, asUser: true })
}

/** The engine parts the other modules use; only this file touches `$`. */
/** The budget and later queue live in $.store per project folder; the atoms hold the current project's copy. */
async function projectKey($: EngineInterface): Promise<string> {
  return String(await $.session.cwd()).replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()
}

async function loadBudget($: EngineInterface) {
  try {
    const key = await projectKey($)
    if ((await read($, budgetForAtom)) === key) return
    const b = (await $.store.get(`budget:${key}`)) as Budget | null | undefined
    const q = (await $.store.get(`later:${key}`)) as LaterItem[] | undefined
    await update($, budgetAtom, () => (b && typeof b === 'object' ? b : null))
    await update($, laterAtom, () => (Array.isArray(q) ? q : []))
    await update($, budgetForAtom, () => key)
  } catch {
    // no budget until the store answers
  }
}

async function saveBudget($: EngineInterface, name: 'budget' | 'later', v: unknown) {
  try {
    await $.store.set(`${name}:${await projectKey($)}`, v)
  } catch {
    // the atom still holds it for this session
  }
}

/** the wake ack when the store cannot be reached (it is the store's copy that survives a reload) */
let wakeAckMem = ''

function host($: EngineInterface): OrchHost {
  return {
    st: {
      advice: { get: () => read($, adviceAtom), set: c => update($, adviceAtom, c) },
      agents: { get: () => read($, agentsAtom), set: c => update($, agentsAtom, c) },
      board: { get: () => read($, boardAtom), set: c => update($, boardAtom, c) },
      boardView: { get: () => read($, boardViewAtom), set: c => update($, boardViewAtom, c) },
      breaker: { get: () => read($, breakerAtom), set: c => update($, breakerAtom, c) },
      history: { get: () => read($, historyAtom), set: c => update($, historyAtom, c) },
      now: { get: () => read($, nowAtom), set: c => update($, nowAtom, c) },
      officeCalls: { get: () => read($, officeCallsAtom), set: c => update($, officeCallsAtom, c) },
      officeDemo: { get: () => read($, officeDemoAtom), set: c => update($, officeDemoAtom, c) },
      officeFloor: { get: () => read($, officeFloorAtom), set: c => update($, officeFloorAtom, c) },
      officeImage: { get: () => read($, officeImageAtom), set: c => update($, officeImageAtom, c) },
      officeSel: { get: () => read($, officeSelAtom), set: c => update($, officeSelAtom, c) },
      officeStep: { get: () => read($, officeStepAtom), set: c => update($, officeStepAtom, c) },
      orchestrate: { get: () => read($, orchestrateAtom), set: c => update($, orchestrateAtom, c) },
      rules: { get: () => read($, rulesAtom), set: c => update($, rulesAtom, c) },
      sessionUsd: { get: () => read($, sessionUsdAtom), set: c => update($, sessionUsdAtom, c) },
      shared: { get: () => read($, sharedAtom), set: c => update($, sharedAtom, c) },
      tab: { get: () => read($, tabAtom), set: c => update($, tabAtom, c) },
      task: { get: () => read($, taskAtom), set: c => update($, taskAtom, c) },
    },
    agent: { register: a => $.agent.register(a), spawn: a => $.agent.spawn(a) },
    clock: { after: (ms, fn) => $.clock.after(ms, fn), now: () => $.clock.now() },
    env: { profile: () => $.env.get('USERPROFILE') },
    fs: { list: p => $.fs.list(p), read: p => $.fs.read(p), write: (p, d) => $.fs.write(p, d) },
    prompt: { submit: a => $.prompt.submit(a) },
    submitSoon: text => submitSoon($, text),
    wakeAck: {
      get: async () => {
        try {
          const v = await $.store.get('wakeAck')
          if (typeof v === 'string') return v
        } catch {}
        return wakeAckMem
      },
      set: async sig => {
        wakeAckMem = sig
        try {
          await $.store.set('wakeAck', sig)
        } catch {}
      },
    },
    send: req => $.session.send(req),
    bud: {
      budget: {
        get: () => read($, budgetAtom),
        set: async c => {
          const v = await update($, budgetAtom, c)
          await saveBudget($, 'budget', v)
          return v
        },
      },
      reading: { get: () => read($, rateLimitsAtom), set: c => update($, rateLimitsAtom, c) },
      later: {
        get: () => read($, laterAtom),
        set: async c => {
          const v = await update($, laterAtom, c)
          await saveBudget($, 'later', v)
          return v
        },
      },
    },
    session: { cwd: () => $.session.cwd(), id: () => $.session.id(), model: () => $.session.model(), usage: () => $.session.usage() },
    settings: { office: () => $.settings.read({ key: 'office' }) },
    store: { setRules: v => $.store.set('rules', v), setHistory: v => $.store.set('history', v) },
    tool: { register: a => $.tool.register(a) },
    ui: { invalidate: k => $.ui.invalidate(k), open: a => $.ui.open(a), toast: m => $.ui.toast(m) },
  }
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({ name: 'mc', description: 'Open the Mission Control pane' })
    await $.command.register({ name: 'ledger', description: 'Open the Mission Control ledger' })
    await $.command.register({
      name: 'board',
      description: 'Shared board: join <name> | leave | add <title> | publish',
      argumentHint: 'join <name>',
    })
    await $.command.register({
      name: 'mc-project',
      description: "Apply this folder's .mission-control.json (board, Orchestrate, git rule)",
    })
    await $.command.register({
      name: 'research',
      description: 'Research a topic with parallel subagents',
      argumentHint: '<topic>',
    })
    await $.command.register({
      name: 'browse',
      description: 'Browse a site like a person, one tab per site',
      argumentHint: '<site and goal>',
    })
    await $.command.register({
      name: 'mc-spawn',
      description: 'Launch a subagent: [Explore|general-purpose|Plan] <task>',
      argumentHint: '[type] <task>',
    })
    await $.command.register({
      name: 'mc-spike-agents',
      description: "Try the engine's agent features once (forks, teammates, messages) and report what works",
    })

    try {
      await registerOrchestration(host($))
    } catch (err) {
      $.ui.toast(`Mission Control: orchestrator setup failed (${String(err).slice(0, 90)}). Everything else still works.`)
    }
    await registerRoles($)

    const savedRules = (await $.store.get('rules')) as Rules | undefined
    if (savedRules && typeof savedRules.git === 'string') await update($, rulesAtom, () => savedRules)

    await loadBudget($)
    const saved = await $.store.get('history')
    if (Array.isArray(saved)) await update($, historyAtom, () => migrateHistory(saved))

    const forced = (await $.env.get('CLAUDE_CODE_SUBAGENT_MODEL')) ?? (await $.env.get('CLAUDE_CODE_SUBAGENT_MODEL_FORCE'))
    if (forced) $.ui.toast('Mission Control: a subagent model override is set in your environment.')

    void scanSkills($)
    $.clock.every(2000, () => void refreshAgents($))
    $.clock.every(1000, () => void refreshFloor(host($)))
    $.clock.every(3000, () => void pollShared(host($)))
    $.clock.every(2000, () => void officeTick($))
    void openPane(host($))
    try {
      await ensureProjectConfig(host($))
    } catch {
      // a prompt will try again
    }

    return next(e)
  })

  on('agent.offer', { agent: 'mission-control:worker-haiku' }, () => ({ isOffered: false }))
  on('agent.offer', { agent: 'mission-control:worker-sonnet' }, () => ({ isOffered: false }))
  on('agent.offer', { agent: 'mission-control:worker-opus' }, () => ({ isOffered: false }))
  on('agent.offer', { agent: 'mission-control:reviewer' }, () => ({ isOffered: false }))

  on('command.run', { command: 'mc' }, async $ => {
    await openPane(host($))
    return { text: 'Mission Control opened.' }
  })

  on('command.run', { command: 'ledger' }, async $ => {
    await openPane(host($), 'ledger')
    return { text: 'Ledger opened.' }
  })

  on('command.run', { command: 'board' }, async ($, e) => {
    const [verb = '', ...rest] = e.args.trim().split(/\s+/)
    const arg = rest.join(' ').trim()
    if (verb === 'join') {
      if (arg === '') return { text: 'Usage: /board join <name>' }
      await joinBoard(host($), arg)
      return { text: `Joined shared board "${arg}".` }
    }
    if (verb === 'leave') {
      await leaveBoard(host($))
      return { text: 'Left the shared board.' }
    }
    if (verb === 'add') {
      if (arg === '') return { text: 'Usage: /board add <title>' }
      await addSharedItem(host($), arg)
      return { text: 'Added to the shared board.' }
    }
    if (verb === 'publish') {
      await publishPlan(host($))
      return { text: 'Published.' }
    }
    await openPane(host($), 'board')
    return { text: 'Board opened.' }
  })

  on('command.run', { command: 'mc-project' }, async $ => {
    const did = await ensureProjectConfig(host($), true)
    return { text: did === '' ? 'No .mission-control.json in this chat\'s folder.' : `Applied: ${did}.` }
  })

  on('command.run', { command: 'research' }, async ($, e) => {
    const topic = e.args.trim()
    if (topic === '') return { text: 'Usage: /research <topic>' }
    submitSoon($, `${RESEARCH_TEXT}\n\nTopic: ${topic}`)
    return { text: `Researching: ${topic}` }
  })

  on('command.run', { command: 'browse' }, async ($, e) => {
    const goal = e.args.trim()
    if (goal === '') return { text: 'Usage: /browse <site and goal>' }
    submitSoon($, `${BROWSE_TEXT}\n\nTask: ${goal}`)
    return { text: `Browsing: ${goal}` }
  })

  on('command.run', { command: 'mc-spike-agents' }, async $ => {
    void spikeAgents($)
    return { text: 'Agent spike started: forks, a teammate, messages. The report follows when it is done.' }
  })

  on('command.run', { command: 'mc-spawn' }, async ($, e) => {
    const [first = '', ...rest] = e.args.trim().split(/\s+/)
    const isType = (AGENT_TYPES as readonly string[]).includes(first)
    const task = (isType ? rest : [first, ...rest]).join(' ').trim()
    if (task === '') return { text: 'Usage: /mc-spawn [Explore|general-purpose|Plan] <task>' }
    const running = (await $.agent.list()).filter(a => a.status === 'running').length
    if (running >= MAX_PARALLEL) return { text: `${MAX_PARALLEL} subagents are already running.` }
    const out = await $.agent.spawn({
      prompt: task,
      description: task.slice(0, 40),
      subagentType: isType ? first : 'general-purpose',
    })
    return { text: out.deny ?? `Started ${isType ? first : 'general-purpose'} subagent.` }
  })

  // ----- the orchestrator's tools, served here -----

  on('tool.call', { tool: 'mcp__mission-control__propose_plan' }, async ($: EngineInterface, e: unknown) => {
    if (!(await read($, orchestrateAtom))) {
      return { deny: 'Orchestrate mode is off. Tell the user to press Orchestrate if they want a delegated plan.' }
    }
    const input = e as unknown as { goal?: unknown; items?: unknown; workdir?: unknown }
    const at = await $.clock.now()
    const items = normalizeItems(input.items, at)
    const { errors, warnings } = validatePlan(items)
    if (errors.length > 0) return { deny: `Plan checks failed: ${errors.join(' ')} Fix it and call propose_plan again.` }
    const workdir = typeof input.workdir === 'string' ? input.workdir.trim().replace(/[\\/]+$/, '') : ''
    if (!/^([A-Za-z]:[\\/]|\/)/.test(workdir)) {
      return { deny: 'Pass workdir as an absolute path to the project folder (run git rev-parse --show-toplevel there). Fix it and call propose_plan again.' }
    }
    if (!(await $.fs.exists(workdir))) return { deny: `workdir ${workdir} does not exist. Check the path and call propose_plan again.` }
    const chatFolder = String(await $.session.cwd()).replace(/\\/g, '/')
    const isElsewhere = !workdir.replace(/\\/g, '/').toLowerCase().startsWith(chatFolder.toLowerCase())
    const goal = typeof input.goal === 'string' ? input.goal.slice(0, 300) : 'Delegated job'
    await update($, boardAtom, () => ({ goal, state: 'proposed' as const, items, createdAt: at, workdir }))
    await update($, boardViewAtom, () => 'plan' as BoardView)
    await openPane(host($), 'board')
    $.ui.toast(isElsewhere ? 'Plan ready. Its folder differs from this chat\'s folder, check it before approving.' : 'Plan ready: approve it in Mission Control')
    // a /ship run: approve by itself when the estimate is under the limit the user set
    const ship = await read($, shipAtom)
    let shipNote = ''
    if (ship !== null && (ship.phase === 'scout' || ship.phase === 'plan')) {
      const estimate = estimateUsd(items)
      const underUsd = autoApprove(ship.limitUsd, estimate)
      const budgetOk = await budgetAllowsAuto(host($), estimate, ship.limitUsd)
      const go = !isElsewhere && underUsd && budgetOk
      await update($, shipAtom, r => (r === null ? r : { ...r, phase: go ? 'build' : 'approve', estimate }))
      if (go) scheduleAutoApprove(host($))
      shipNote = go
        ? ` /ship: estimated $${estimate.toFixed(2)}, under the $${ship.limitUsd} limit, so it is approved automatically; wait for the go message.`
        : ` /ship: estimated $${estimate.toFixed(2)}${isElsewhere ? ', the plan is for another folder' : ship.limitUsd === undefined ? ', no limit set' : !underUsd ? `, over the $${ship.limitUsd} limit` : !budgetOk ? ', the /budget points left do not cover it' : ''}, so the user approves it.`
    }
    return {
      result: `Plan shown to the user (${items.length} items), folder ${workdir}.${isElsewhere ? ' Note: that is not this chat\'s own folder; the user will confirm it.' : ''}${warnings.length > 0 ? ' Notes: ' + warnings.join(' ') : ''} STOP now. Do not start any work. The user will reply when they approve or reject.${shipNote}`,
    }
  })

  on('tool.call', { tool: 'mcp__mission-control__dispatch' }, async ($, e) => {
    const shipRun = await read($, shipAtom)
    const denied = dispatchDenied(shipRun === null ? null : { goal: shipRun.goal, phase: shipRun.phase as ShipPhase })
    if (denied !== undefined) return { deny: denied }
    if (shipRun !== null && (shipRun.phase === 'plan' || shipRun.phase === 'approve' || shipRun.phase === 'scout')) {
      // approved by the user (or auto): the run is building now, so usage books under build/review, not plan
      await update($, shipAtom, r => (r === null ? r : { ...r, phase: 'build' }))
    }
    const board = await read($, boardAtom)
    if (!(await read($, orchestrateAtom)) || board === null || board.state !== 'approved') {
      return { deny: 'Nothing to dispatch: orchestrate mode is off or the plan is not approved yet.' }
    }
    const input = e as unknown as { ids?: unknown }
    const ids = Array.isArray(input.ids) ? input.ids.filter((x): x is string => typeof x === 'string') : []
    await loadBudget($)
    const out = await dispatchWithBudget(host($), ids.slice(0, MAX_PARALLEL_WORKERS), (items, id) => canStart(items, id))
    if ('deny' in out) return out
    const lines = out.lines
    return { result: `${lines.join('\n')}\nNow stop and wait: the plugin will message you when workers finish.` }
  })

  on('tool.call', { tool: 'mcp__mission-control__review' }, async ($, e) => {
    const board = await read($, boardAtom)
    if (board === null || board.state !== 'approved') return { deny: 'No approved plan to review against.' }
    const input = e as unknown as { reviews?: unknown }
    const reviews = (Array.isArray(input.reviews) ? input.reviews : []) as {
      id?: unknown
      verdict?: unknown
      notes?: unknown
    }[]
    const lines: string[] = []
    const at = await $.clock.now()
    for (const r of reviews) {
      const id = typeof r.id === 'string' ? r.id : ''
      const notes = typeof r.notes === 'string' ? r.notes.slice(0, 300) : ''
      const cur = (await read($, boardAtom))?.items.find(i => i.id === id)
      if (!cur) {
        lines.push(`${id}: no such item.`)
        continue
      }
      if (r.verdict === 'accept') {
        const ok = cur.status === 'review' || (cur.tier === 'inline' && (cur.status === 'todo' || cur.status === 'doing'))
        if (!ok) {
          lines.push(`${id}: is ${cur.status}; nothing to accept.`)
          continue
        }
        await setItem(host($), id, x => ({ ...x, status: 'done', endedAt: at, startedAt: x.startedAt ?? at, notes }))
        lines.push(`${id}: accepted.`)
      } else if (r.verdict === 'rework' || r.verdict === 'escalate') {
        if (cur.status !== 'review') {
          lines.push(`${id}: is ${cur.status}; only items in review can be sent back.`)
          continue
        }
        if (cur.rework >= REWORK_CAP) {
          lines.push(`${id}: rework cap (${REWORK_CAP}) reached. Accept it, or do it yourself and accept.`)
          continue
        }
        const tier: TierName = r.verdict === 'escalate' ? escalate(cur.tier) : cur.tier
        await setItem(host($), id, x => ({ ...x, status: 'todo', tier, rework: x.rework + 1, notes, reviewAt: undefined, endedAt: undefined }))
        lines.push(`${id}: back to todo${r.verdict === 'escalate' ? ` on ${tier}` : ''}.`)
      } else {
        lines.push(`${id}: unknown verdict.`)
      }
    }
    const after = (await read($, boardAtom))?.items ?? []
    if (after.length > 0 && after.every(i => i.status === 'done')) {
      await update($, boardAtom, b => (b === null ? b : { ...b, state: 'done' as const }))
      const ship = await read($, shipAtom)
      if (ship !== null && ship.phase !== 'done' && ship.phase !== 'stopped' && ship.phase !== 'integrate') {
        await update($, shipAtom, r => (r === null ? r : { ...r, phase: 'integrate' }))
        lines.push(`This was a /ship run. Run the project's checks once on the merged result, then give the user this report with what the checks said:\n${shipReport(ship.goal, after, ship.estimate !== undefined ? { estimate: ship.estimate } : {})}`)
      } else lines.push('All items are done. Give the user a short final report.')
    } else {
      const next = nextRunnable(after)
      lines.push(next.length > 0 ? `Runnable now: ${next.join(', ')}. Dispatch them in one call.` : 'Nothing runnable right now.')
    }
    await resetWake(host($))
    return { result: lines.join('\n') }
  })

  on('tool.call', { tool: 'mcp__mission-control__ship_checks' as never }, async ($: EngineInterface, e: unknown) => {
    const input = e as { ok?: unknown; summary?: unknown }
    const run = await read($, shipAtom)
    if (run === null) return { result: 'No /ship run.' }
    const c = typeof input.ok === 'boolean' ? { ok: input.ok, summary: String(input.summary ?? '') } : checksResult(String(input.summary ?? ''))
    let st = nextPhase({ goal: run.goal, phase: run.phase as ShipPhase }, finishEvent(c.ok))
    if (c.ok) st = nextPhase(st, 'reported')
    await update($, shipAtom, r => (r === null ? r : { ...r, phase: st.phase }))
    return { result: c.ok ? `Checks passed; /ship run is ${st.phase}. Give the user the report.` : `Checks failed (${c.summary}); phase ${st.phase}. Fix and call ship_checks again, or report the failure.` }
  })

  on('tool.call', { tool: 'mcp__mission-control__board_status' }, async $ => {
    const b = await read($, boardAtom)
    return { result: b === null ? 'No board.' : `State: ${b.state}\n${planTable(b.items)}` }
  })

  on('tool.call', async ($, e, next) => {
    const tool = String(e.tool)
    const input = e as unknown as Record<string, unknown>
    const isMain = e.agentId === undefined

    if (tool === 'TodoWrite' && isMain && Array.isArray(input.todos)) {
      const list = (input.todos as { content: string; status: Todo['status'] }[]).map(t => ({
        content: t.content,
        status: t.status,
      }))
      await update($, todosAtom, () => list)
    }

    // what each agent (and the main chat) did last, for the Office's say bubbles: the tool and the few fields it is about
    const said: Record<string, string> = {}
    for (const k of SAID_FIELDS) if (typeof input[k] === 'string') said[k] = String(input[k]).slice(0, 200)
    await update($, officeCallsAtom, m => ({ ...m, [e.agentId ?? 'main']: { tool, input: said } }))

    if (isBrowserTool(tool)) {
      const item: BrowserEvent = {
        id: e.tool_use_id ?? String(Math.random()),
        tool,
        text: summarizeBrowserCall(tool, input),
        agentId: e.agentId,
      }
      await update($, browserAtom, list => [...list, item].slice(-12))
    }

    await update($, taskAtom, t =>
      t === null
        ? t
        : { ...t, toolCalls: t.toolCalls + (isMain ? 1 : 0), subToolCalls: t.subToolCalls + (isMain ? 0 : 1) },
    )

    if (isMain) {
      const label = labelFor(tool, input)
      await update($, nowAtom, cur => ({ tool, label, isDone: false, count: (cur?.count ?? 0) + 1 }))
      const t = await read($, taskAtom)
      const isOrch = (await read($, orchestrateAtom)) || (await read($, boardAtom)) !== null
      if (t !== null && t.toolCalls === HEAVY_AT_TOOLS && !isOrch) {
        await update($, adviceAtom, () => ({
          kind: 'heavy' as const,
          score: 7,
          level: 'big' as const,
          parts: 1,
          reasons: [`${HEAVY_AT_TOOLS} tool calls this task`],
        }))
      }
    }

    // a worker the breaker stopped gets no more tool calls
    if (!isMain && e.agentId !== undefined && (await read($, breakerAtom)).acted[e.agentId] === 'stop') {
      return { deny: 'Mission Control stopped this worker (circuit breaker). Stop and reply with a HANDOFF block saying what you tried.' }
    }

    const ran = await next(e)

    if (isMain) {
      await update($, nowAtom, cur => (cur === null ? cur : { ...cur, isDone: true }))
    } else if (e.agentId !== undefined) {
      await breakerCheck($, e.agentId, tool, said, !('deny' in ran && ran.deny) && !('isError' in ran && ran.isError), ran.text ?? '')
    }

    return ran
  })

  on('session.measure', async ($, e, next) => {
    try {
      await loadBudget($)
      await onMeasure(host($), e.rateLimits)
    } catch {
      // a reading is a nicety; never block the session
    }
    return next(e)
  })

  on('turn.complete', async ($, e, next) => {
    const r = await next(e)
    const isMain = e.agentId === undefined
    const usage = r.usage

    if (usage) {
      const shipNow = await read($, shipAtom)
      await recordTurnUsage(host($), { agentId: e.agentId, usage }, shipNow?.phase === 'build' ? reviewPhase((await read($, boardAtom))?.items ?? []) : shipNow?.phase, undefined, shipNow)
      await update($, taskAtom, t => (t === null ? t : addUsage(t, !isMain, usage)))
      if (e.agentId !== undefined) {
        const id = e.agentId
        await update($, agentModelsAtom, m => ({ ...m, [id]: usage.model }))
      }
    }

    if (!isMain && e.agentId !== undefined) {
      const agentId = e.agentId
      const at = await $.clock.now()
      let kind = 'none'
      await update($, boardAtom, b => {
        if (b === null) return b
        const done = applyAgentDone(b.items, agentId, e.answer, usage, at)
        kind = done.kind
        return done.kind === 'none' ? b : { ...b, items: done.items }
      })
      if (kind === 'worker') $.clock.after(1500, () => void maybeWake(host($)))
    }

    if (isMain) {
      await handoffShared(host($), e.answer)
      const b = await read($, boardAtom)
      if (b !== null && b.state === 'done' && b.report === undefined) await closeOutBoard(host($), b)
      const isActive = b !== null && (b.state === 'proposed' || b.state === 'approved')
      if (!isActive) await finishCurrentTask(host($))
    }

    return r
  })

  on('prompt.submit', async ($, e, next) => {
    try {
      if ((await $.store.get('rolesFor')) !== $.session.id()) await registerRoles($)
    } catch {
      // never block a prompt
    }
    try {
      await ensureProjectConfig(host($))
    } catch {
      // never block a prompt
    }
    try {
      const here = String(await $.session.cwd())
      if (here !== skillsFor) {
        skillsFor = here
        await scanSkills($)
      }
    } catch {
      // the next prompt tries again
    }
    await loadBudget($)
    // a typed /budget: handled here, no model turn
    const typedBudget = e.command === undefined && e.origin.kind !== 'plugin' ? /^\s*\/budget(?:\s+([\s\S]*))?$/.exec(e.text) : null
    if (typedBudget) {
      const msg = await runBudgetCommand(host($), (typedBudget[1] ?? '').trim())
      $.ui.toast(msg)
      return { drop: msg }
    }
    // /ship (commands/ship.md) reaching the model: record the run
    if (e.command !== undefined && /(^|:)ship$/.test(e.command.name)) await beginShip($, e.command.args)
    // a typed /ship the engine did not resolve (it knows the command only as /mission-control:ship)
    const typed = e.command === undefined && e.origin.kind !== 'plugin' ? typedShip(e.text) : undefined
    if (typed !== undefined) {
      await beginShip($, typed)
      return next({ ...e, text: shipSkillText(typed) })
    }
    if (e.origin.kind === 'plugin') {
      // a review wake queued behind a turn that already reviewed its items
      const b = await read($, boardAtom)
      if (b !== null && isStaleWake(e.text, b.items)) return { drop: 'Mission Control: those hand-offs are already reviewed.' }
      return next(e)
    }
    await update($, adviceAtom, () => null)

    const usage = await $.session.usage()
    const sized = scoreBigness(e.text, { contextPercent: usage.context.percent })
    if ((await read($, taskAtom)) === null) {
      const startedAt = await $.clock.now()
      const chatId = await $.session.id()
      const chatTitle = String(await $.session.cwd()).split(/[\\/]/).filter(Boolean).pop() ?? ''
      await update($, taskAtom, () => newTask(`t${startedAt}`, e.text, startedAt, usage.cost?.usd, sized, {
          id: chatId,
          title: chatTitle,
        }),
      )
    }

    const { isResearch, isBrowse } = detectIntent(withoutPastes(e.text))
    const extra = [isResearch ? RESEARCH_TEXT : '', isBrowse ? BROWSE_TEXT : ''].filter(Boolean).join('\n\n')
    if (extra === '') return next(e)
    $.ui.toast(`Mission Control: ${isResearch ? 'research' : 'browse'} mode`)
    return next({ ...e, text: `${e.text}\n\n${extra}` })
  })

  on('prompt.edit', async ($, e, next) => {
    const suggested = recommend(e.text, await read($, skillsAtom))
    if (!sameList(await read($, recsAtom), suggested)) await update($, recsAtom, () => suggested)

    const sized = scoreBigness(e.text)
    const want: Advice | null =
      sized.score >= BIG_AT && !e.text.startsWith(PLAN_FIRST_PREFIX.slice(0, 40)) && !(await read($, orchestrateAtom))
        ? { kind: 'draft', ...sized }
        : null
    const cur = await read($, adviceAtom)
    if (cur?.kind !== 'heavy' && JSON.stringify(cur) !== JSON.stringify(want)) {
      await update($, adviceAtom, () => want)
    }

    return next(e)
  })

  on('prompt.compose', async ($, e, next) => {
    const r = await next(e)
    const extra: { id: string; text: string; scope: 'session' }[] = []
    if (await read($, planOnAtom)) extra.push({ id: 'mission-control:plan', text: PLAN_TEXT, scope: 'session' })
    if (await read($, orchestrateAtom)) {
      const budgetLine = await budgetProtocolLine(host($))
      extra.push({ id: 'mission-control:orchestrate', text: orchText(await read($, rulesAtom)) + (budgetLine ? `
${budgetLine}` : ''), scope: 'session' })
    }
    return extra.length === 0 ? r : { ...r, sections: [...r.sections, ...extra] }
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey) return next(e)
    const kit = $.ui.resolve(e)
    // other mods may draw in the band too (the usage button, for one): they get the right-hand side
    let inner: unknown
    try {
      inner = await next(e)
    } catch {
      inner = undefined
    }
    const list = await read($, skillsAtom)
    const board = await read($, boardAtom)
    const shared = await read($, sharedAtom)
    const advice = await read($, adviceAtom)
    const inbox =
      shared.name === null ? 0 : replayEvents(shared.events).filter(i => i.assignedTo === shared.me && i.status === 'todo').length

    const band = drawBand(
      kit,
      {
        now: await read($, nowAtom),
        running: (await read($, agentsAtom)).filter(a => a.status === 'running').length,
        board,
        doneCount: board?.items.filter(i => i.status === 'done').length ?? 0,
        inbox,
        advice,
        isOrch: await read($, orchestrateAtom),
        isPlan: await read($, planOnAtom),
        pinned: PINNED.map(name => {
          const skill = resolvePinned(name, list)
          return { name, label: skill?.name ?? name, isFound: skill !== undefined }
        }),
      },
      {
        openInbox: () => openPane(host($), 'board'),
        planFirst: () => (advice === null ? undefined : planFirst($, advice)),
        orchestrateNow: () => setOrchestrate(host($), true),
        dismissAdvice: () => update($, adviceAtom, () => null),
        pin: name => pressPinned($, name),
        findSkills: () => $.prompt.submit({ text: FIND_SKILLS_TEXT, asUser: true }),
        toggleOrch: async () => setOrchestrate(host($), !(await read($, orchestrateAtom))),
        togglePlan: () => update($, planOnAtom, v => !v),
        openPane: () => openPane(host($)),
      },
    )
    const { Box } = kit
    const hasInner = typeof inner === 'object' && inner !== null && 'type' in inner
    return hasInner ? (
      <Box columnGap={2}>
        <Box flexGrow={1} flexShrink={1}>
          {band}
        </Box>
        <Box flexShrink={0}>{inner as never}</Box>
      </Box>
    ) : (
      band
    )
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const kit = $.ui.resolve(e)
    const { Box, Button, Text } = kit
    const stored = await read($, tabAtom)
    // the Office is desktop only and can be switched off; the old groundwork tabs (floor, spike, camera) open it too
    const isOffice = e.surface === 'desktop' && (await officeEnabled(host($)))
    const wantsOffice = stored === 'office' || stored === 'floor' || stored === 'spike' || stored === 'camera'
    const tab: Tab = stored === 'whiteboard' ? (isOffice ? 'whiteboard' : 'work') : wantsOffice ? (isOffice ? 'office' : 'work') : stored
    const width = Math.max(32, e.props.bodyColumns - 2)
    // an interactive Svg is a frame that needs BOTH width and height (absent, it keeps the browser's small default).
    // The pane only reports columns, so estimate its pixel width from them.
    const px = Math.round(width * PX_PER_COLUMN)
    const usd = await read($, sessionUsdAtom)
    const pct = await read($, contextPctAtom)

    const header = (
      <Box justifyContent="space-between">
        <Text bold color={C.amber}>
          ◆ MISSION CONTROL
        </Text>
        <Text dimColor>
          {usd === null ? '' : fmtUsd(usd)}
          {pct === null ? '' : `${usd === null ? '' : ' · '}ctx ${Math.round(pct)}%`}
        </Text>
      </Box>
    )

    const tabs = (
      <Box flexDirection="column">
        <Box columnGap={2}>
          {(
            [
              ...(isOffice ? ([['office', 'Office'], ['whiteboard', 'Whiteboard']] as const) : []),
              ['work', 'Work'],
              ['board', 'Board'],
              ['skills', 'Skills'],
              ['ledger', 'Ledger'],
              [USAGE_TAB, 'Usage'],
            ] as const
          ).map(([id, label]) => (
            <Button
              key={`tab-${id}`}
              label={tab === id ? `▸ ${label}` : `  ${label}`}
              plain
              dimColor={tab !== id}
              onPress={() => {
                if (id === 'skills') void scanSkills($).catch(() => undefined)
                return update($, tabAtom, () => id)
              }}
            />
          ))}
        </Box>
        {drawLine(kit)}
      </Box>
    )

    const classicBoard = async () => {
      const view = await read($, boardViewAtom)
      const board = await read($, boardAtom)
      const shared = await read($, sharedAtom)
      const isShared = view === 'shared' && shared.name !== null
      return drawBoard(
        kit,
        {
          width,
          isShared,
          isEditable: !isShared && board?.state === 'proposed',
          board,
          items: isShared ? replayEvents(shared.events) : (board?.items ?? []),
          shared,
          isOrch: await read($, orchestrateAtom),
          rules: await read($, rulesAtom),
          now: await $.clock.now(),
        },
        {
          setGit: git => setGit(host($), git),
          viewPlan: () => update($, boardViewAtom, () => 'plan' as BoardView),
          viewShared: () =>
            shared.name !== null ? update($, boardViewAtom, () => 'shared' as BoardView) : joinBoard(host($), 'main'),
          toggleOrch: async () => setOrchestrate(host($), !(await read($, orchestrateAtom))),
          approve: () => approvePlan(host($)),
          reject: () => rejectPlan(host($)),
          publish: () => publishPlan(host($)),
          end: () => endOrchestration(host($)),
          leave: () => leaveBoard(host($)),
          setTier: (id, tier) => setItem(host($), id, x => ({ ...x, tier })),
          remove: id => removeItem(host($), id),
          askReviewer: id => askReviewer(host($), id),
          claim: id => postEvent(host($), { type: 'claim', id, chat: shared.me }),
          assign: (id, chat) => postEvent(host($), { type: 'assign', id, chat }),
          start: id => startShared(host($), id),
          toReview: id => sharedStatus(host($), id, 'review'),
          accept: id => sharedStatus(host($), id, 'done'),
          rework: id => sharedStatus(host($), id, 'todo', 'Needs rework, see handoff issues.'),
        },
      )
    }

    let body
    if (tab === 'office' && e.surface === 'desktop') {
      // the Office; if any part of it throws, the classic Board stands in
      try {
        const d = await officeData(host($), px)
        body = drawOffice($.ui.resolve(e), d, {
          select: sel => update($, officeSelAtom, () => sel),
          clear: () => update($, officeSelAtom, () => null),
          approve: () => approvePlan(host($)),
          reject: () => rejectPlan(host($)),
          steer: note => steerAgent(host($), selectedPerson(d.selected, d.people), note),
          playDemo: () => playDemo(host($)),
          stopDemo: () => stopDemo(host($)),
          toggleImage: () => update($, officeImageAtom, v => !v),
          cycleStep: () => update($, officeStepAtom, v => nextStep(v)),
        })
      } catch (err) {
        body = (
          <Box flexDirection="column" gap={1}>
            <Text dimColor>{`The Office could not draw (${err instanceof Error ? err.message : String(err)}); showing the Board.`}</Text>
            {await classicBoard()}
          </Box>
        )
      }
    } else if (tab === 'whiteboard' && e.surface === 'desktop') {
      // the plan's whiteboard and the refinement terminal, on their own tab so the floor can use the whole pane
      try {
        const d = await officeData(host($), px)
        body = drawBoardTab($.ui.resolve(e), d, {
          select: sel => update($, officeSelAtom, () => sel),
          clear: () => update($, officeSelAtom, () => null),
          approve: () => approvePlan(host($)),
          reject: () => rejectPlan(host($)),
          steer: note => steerAgent(host($), selectedPerson(d.selected, d.people), note),
          playDemo: () => playDemo(host($)),
          stopDemo: () => stopDemo(host($)),
          toggleImage: () => update($, officeImageAtom, v => !v),
          cycleStep: () => update($, officeStepAtom, v => nextStep(v)),
        })
      } catch (err) {
        body = <Text dimColor>{`The whiteboard could not draw (${err instanceof Error ? err.message : String(err)}).`}</Text>
      }
    } else if (tab === 'work') {
      const advice = await read($, adviceAtom)
      body = drawWork(
        kit,
        {
          width,
          advice,
          plan: await read($, todosAtom),
          isPlanOn: await read($, planOnAtom),
          subs: await read($, agentsAtom),
          models: await read($, agentModelsAtom),
          events: await read($, browserAtom),
          agentTypes: AGENT_TYPES,
        },
        {
          planFirst: () => (advice === null ? undefined : planFirst($, advice)),
          orchestrate: () => setOrchestrate(host($), true),
          dismiss: () => update($, adviceAtom, () => null),
          togglePlan: () => update($, planOnAtom, v => !v),
          deploy: type => deploy($, type),
        },
      )
    } else if (tab === 'board') {
      body = await classicBoard()
    } else if (tab === 'skills') {
      body = drawSkills(
        kit,
        { suggested: await read($, recsAtom), all: await read($, skillsAtom), isAll: await read($, showAllAtom) },
        {
          find: () => $.prompt.submit({ text: FIND_SKILLS_TEXT, asUser: true }),
          insert: name => insertSkill($, name),
          toggleAll: () => update($, showAllAtom, v => !v),
        },
      )
    } else if (tab === USAGE_TAB) {
      const period = usagePeriod
      const rows = await periodRows($)
      const budget = await budgetView($)
      body = drawUsage(
        kit,
        {
          width,
          period,
          isLoaded: true,
          total: sumTotal(rows),
          days: byDay(rows).map(b => ({ day: b.key, tokens: b.tokens })),
          projects: byProject(rows).map(b => ({
            name: b.key,
            tokens: b.tokens,
            chat: byChat(rows.filter(r => r.project === b.key))[0]?.key,
          })),
          chats: byChat(rows).map(b => ({ id: b.key, tokens: b.tokens })),
          ...(budget ? { budget } : {}),
        },
        {
          resume: async id => {
            await update($, laterAtom, q => unpark(q, [id]))
            await saveBudget($, 'later', await read($, laterAtom))
            $.ui.toast(`${id} is runnable again; the lead can dispatch it.`)
          },
          open: chat => {
            ledgerPick = chat
            return update($, tabAtom, () => 'ledger' as Tab)
          },
          setPeriod: p => {
            usagePeriod = p
            $.ui.invalidate('ui.render')
          },
          refresh: async () => void (await loadUsage($).catch(() => null)),
        },
      )
    } else {
      const history = await read($, historyAtom)
      const ledgerChat = ledgerPick ?? (await Promise.resolve($.session.id()).catch(() => ''))
      const usageAll = await periodRows($)
      const total = sumTotal(usageAll)
      const mine = sumTotal(usageAll.filter(r => r.chat === ledgerChat))
      const share = (
        <Box columnGap={1}>
          <Text dimColor>This chat</Text>
          <Text bold color={C.amber}>
            {fmtTokens(mine)}
          </Text>
          <Text dimColor>
            tokens · {total > 0 ? Math.round((mine / total) * 100) : 0}% of {fmtTokens(total)} total
          </Text>
        </Box>
      )
      const ledger = drawLedger(
        kit,
        { width, usd, pct, task: await read($, taskAtom), history, chat: ledgerChat },
        {
          copy: surface => $.ui.copy({ text: ledgerMarkdown(history, ledgerChat), surface: surface as never }),
          clear: async () => {
            await update($, historyAtom, () => [])
            await $.store.set('history', [])
          },
        },
      )
      body = (
        <Box flexDirection="column" gap={1}>
          {share}
          {ledger}
        </Box>
      )
    }

    return (
      <Box flexDirection="column" gap={1}>
        {header}
        {tabs}
        {body}
      </Box>
    )
  })
}


/** The Usage tab's Budget section, from the stored budget, the latest rate-limit reading and the usage log. */
async function budgetView($: EngineInterface): Promise<BudgetView | undefined> {
  const b = await read($, budgetAtom)
  if (b === null) return undefined
  const reading = await read($, rateLimitsAtom)
  const used = spent(b, reading)
  const windows: BudgetView['windows'] = []
  for (const [key, label] of [['fiveHour', '5-hour'], ['week', 'Weekly']] as const) {
    const w = b[key]
    if (!w) continue
    const r = reading.find(x => x.kind === KIND[key])
    windows.push({ key, label, used: used[key] ?? 0, cap: w.cap, ...(r ? { percentUsed: r.percentUsed } : {}), ...(r?.resetsAt ? { resetsAt: r.resetsAt } : {}) })
  }
  let tokens = 0
  try {
    tokens = spentSince(await (await fileUsageSink(host($))).read(), b.setAt).tokens
  } catch {
    // no log yet
  }
  const later = (await read($, laterAtom)).map(q => ({ id: q.id, label: q.id, reason: q.reason, ready: resumable(q) }))
  return { windows, pace: pace(b, reading), tokens, later }
}


/** The seven role agent types (mission-control:planner, scout, critic, ...), prompts from hooks/roles/*.md in the plugin.
 *  Runs at session.start and again on the first prompt of a session if it did not succeed then (a mod reload fires no
 *  session.start, and a toast at session start has no surface). Errors are kept in $.store 'roleErrors'. */
async function registerRoles($: EngineInterface) {
  const errors: string[] = []
  for (const r of ROLE_SPECS) {
    try {
      const prompt = String(await $.fs.read(`${$.plugin.root}/${r.promptFile}`))
      await $.agent.register({ name: r.name, description: r.description, prompt, model: r.model, maxTurns: r.maxTurns, tools: r.tools, omitClaudeMd: true })
    } catch (err) {
      errors.push(`${r.name}: ${String(err).slice(0, 120)}`)
    }
  }
  await $.store.set('roleErrors', errors)
  if (errors.length === 0) await $.store.set('rolesFor', $.session.id())
  else {
    try {
      $.ui.toast(`Mission Control: roles not registered: ${errors.join('; ').slice(0, 300)}`)
    } catch {
      // no surface yet
    }
  }
}


/** The Office app's file bridge: ~/.claude/boards/office/state.json out, inbox/*.json in. */
function officeFs($: EngineInterface): BridgeFs {
  return {
    read: async p => {
      try {
        return String(await $.fs.read(p))
      } catch {
        return null
      }
    },
    write: async (p, d) => {
      await $.fs.write(p, d)
    },
    rename: (a, b) => $.fs.rename(a, b),
    list: async d => (await $.fs.list(d)).map(e => e.name),
    remove: async p => {
      await $.fs.remove(p)
    },
  }
}

/** Every 2 s: write state.json when something changed, then run the app's inbox commands. Never throws. */
async function officeTick($: EngineInterface) {
  try {
    const dir = `${await homeOf(host($))}/.claude/boards/office`
    const fs = officeFs($)
    const board = await read($, boardAtom)
    const ship = await read($, shipAtom)
    const items = board?.items ?? []
    const input = {
      board: items.map(i => ({ id: i.id, title: i.title, status: i.status, tier: i.tier, ...(i.role ? { role: i.role } : {}), ...(i.owner ? { owner: i.owner } : {}) })),
      phase: ship?.phase ?? board?.state ?? 'idle',
      budget: (await budgetProtocolLine(host($))) ?? '',
      workers: items.filter(i => i.status === 'doing' && i.owner).map(i => ({ id: i.owner as string, item: i.id, status: i.status })),
    }
    const key = JSON.stringify(input)
    // only a chat with a board or a /ship run writes, so idle chats do not blank the app
    if ((board !== null || ship !== null) && (await $.store.get('officeKey')) !== key) {
      await writeState(fs, dir, { at: await $.clock.now(), ...input })
      await $.store.set('officeKey', key)
    }
    const seenList = ((await $.store.get('officeSeen')) as string[] | undefined) ?? []
    const seen = new Set(seenList)
    const { commands } = await pollInbox(fs, dir, seen)
    if (commands.length === 0) return
    await $.store.set('officeSeen', [...seen].slice(-500))
    for (const c of commands) await officeCommand($, c)
  } catch {
    // the app is optional; a missing folder or a bad file never breaks the mod
  }
}

async function officeCommand($: EngineInterface, c: Command) {
  const lead = (text: string) => $.prompt.submit({ text: `Office app: ${text}`, asUser: true })
  switch (c.type) {
    case 'approve':
      return approvePlan(host($))
    case 'reject':
      return rejectPlan(host($))
    case 'steer': {
      const id = c.to ?? c.item ?? ''
      return steerAgent(host($), { id, name: id, ...(c.to ? { agentId: c.to } : {}) }, c.text ?? '')
    }
    case 'pick-direction':
      return lead(`the user picked direction ${String(c.choice ?? 1)}.`)
    case 'branch':
      return lead(`put item ${c.item ?? '?'} on its own branch and pull request${c.text ? ` (${c.text})` : ''}.`)
    case 'open-chat':
      return lead(`the user wants to talk to ${c.to ?? c.item ?? 'a role'}${c.text ? `: ${c.text}` : ''}.`)
    case 'send':
      return lead(c.text ?? '')
  }
}
