import { restorePersisted, savePersisted, type PersistHost } from './persist'
import { parseDirections } from './directions'
import { routeMemo, type Memo } from './memo'
import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Budget, LaterItem, Reading } from './budget'
import { reviewPhase } from './shipfinish'
import { officeTick, type OfficeBridgeHost } from './officebridge'
import { ensureRoles, refreshAgents, registerRoles, type AgentRefreshHost, type RoleSetupHost } from './rolesetup'
import { dispatchCommand, effectiveCodingOrder, finishShipCritic, loadBudget, proposePlanCommand, reviewCommand, saveBudget, shipBudgetPrompt, shipChecksCommand, shipStartCommand, shipWorkerReview, type ShipCommandHost, type ShipPlanRun } from './shipcmd'
import { ledgerUsage, renderUsageTab, type UsageTabHost } from './usagetab'
import type { Advice, CodingTier, AgentRow, Rules, Board, BoardView, BrowserEvent, LedgerTask, Now, OfficeCall, BreakerState, OfficeFloor, OfficeSel, Shared, SkillRow, Tab, Todo } from '../types'
import { orchText, applyAgentDone, codexFallback, planTable, replayEvents, DEFAULT_CODING_ORDER, parseCodingOrder, codingOrderLine } from './board'
import { drawBand } from './ui/band'
import { drawLine } from './ui/parts'
import { drawBoard } from './ui/board'
import { drawLedger } from './ui/ledger'
import { drawSkills } from './ui/skills'
import { drawWork } from './ui/work'
import { drawBoardTab, drawOffice, selectedPerson } from './office/office'
import { STEER_TEXT, report as breakerReport } from './breaker'
import { isStaleWake, withoutPastes } from './paste'
import { C } from './theme'
import { BIG_AT, BROWSE_TEXT, FIND_SKILLS_TEXT, HEAVY_TEXT, PLAN_FIRST_PREFIX, PLAN_TEXT, RESEARCH_TEXT, addUsage, detectIntent, findOneText, fmtTokens, fmtUsd, isBrowserTool, labelFor, ledgerMarkdown, migrateHistory, newTask, recommend, scoreBigness, summarizeBrowserCall } from './lib'
import { approvePlan, askReviewer, runBudgetCommand, budgetProtocolLine, onMeasure, recordTurnUsage, closeOutBoard, endOrchestration, registerOrchestration, rejectPlan, removeItem, setItem, startWorker, steerAgent } from './orch'
import { SAID_FIELDS, officeData } from './pane'
import { appDataFrom, homeFrom } from './platform'
import { PANE, boardCommand, ensureProjectConfig, finishCurrentTask, handoffShared, joinBoard, leaveBoard, openPane, pollShared, postEvent, publishPlan, refreshProjectSkills, scanSkills, setGit, setCodingOrder, setOrchestrate, sharedStatus, startShared, type SkillScanHost } from './shared'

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
const officeCallsAtom = atom({ plugin: 'mission-control', key: 'officeCalls' } as const, {} as Record<string, OfficeCall>)
const shipAtom = atom({ plugin: 'mission-control', key: 'ship' } as const, null as ShipPlanRun | null)
const breakerAtom = atom({ plugin: 'mission-control', key: 'breaker' } as const, { calls: [], acted: {}, budgets: {} } as BreakerState)

const budgetAtom = atom({ plugin: 'mission-control', key: 'budget' } as const, null as Budget | null)
const rateLimitsAtom = atom({ plugin: 'mission-control', key: 'rateLimits' } as const, [] as Reading)
const laterAtom = atom({ plugin: 'mission-control', key: 'later' } as const, [] as LaterItem[])
const budgetForAtom = atom({ plugin: 'mission-control', key: 'budgetFor' } as const, '')

const codingOrderAtom = atom({ plugin: 'mission-control', key: 'codingOrder' } as const, DEFAULT_CODING_ORDER as CodingTier[])
const rulesAtom = atom({ plugin: 'mission-control', key: 'rules' } as const, { git: 'leave' } as Rules)

const MAX_PARALLEL = 4
const HEAVY_AT_TOOLS = 25
const FILE_EDIT_TOOLS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit'])
const PINNED = ['project-memory', 'commit'] as const
const AGENT_TYPES = ['Explore', 'general-purpose', 'Plan'] as const


/** desktop pane: rough CSS pixels per text column, to size Svg frames */
const PX_PER_COLUMN = 7.5

const sameList = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((x, i) => x === b[i])

/** The skill the pinned name stands for: exact name, else the first whose name contains it. */
const resolvePinned = (name: string, list: readonly SkillRow[]): SkillRow | undefined =>
  list.find(s => s.name === name) ?? list.find(s => s.name.toLowerCase().includes(name))

function insertSkill($: EngineInterface, name: string) {
  return $.prompt.fill({ text: `/${name} `, mode: 'insert' })
}

async function pressPinned($: EngineInterface, name: string) {
  const skill = resolvePinned(name, await read($, skillsAtom))
  if (skill !== undefined) return insertSkill($, skill.name)
  return $.prompt.submit({ text: findOneText(name === 'commit' ? 'git commit' : name), asUser: true })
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

/** The circuit breaker on a worker's tool call: record it, and act once per new verdict. steer messages the worker,
 *  limit tells the lead, tierDown asks the lead to redo the item a tier cheaper, stop (only with allowStop) makes every later call of that worker refused. */
async function breakerCheck($: EngineInterface, agentId: string, tool: string, input: Record<string, unknown>, ok: boolean, text: string) {
  const at = await $.clock.now()
  const inputKey = JSON.stringify(input).slice(0, 300)
  // context the call added, in rough tokens: what was sent plus what came back
  const tokens = Math.ceil((inputKey.length + text.length) / 4)
  await update($, breakerAtom, x => ({ ...x, calls: [...x.calls, { agentId, tool, inputKey, ok, tokens, at }].slice(-400) }))
  const st = await read($, breakerAtom)
  // the worker's tier lets the ladder drop it a tier before stopping it; stop stays opt-in (allowStop: true)
  const board = await read($, boardAtom)
  const tiers = Object.fromEntries((board?.items ?? []).filter(i => i.owner && (i.tier === 'opus' || i.tier === 'sonnet' || i.tier === 'haiku')).map(i => [i.owner as string, i.tier as 'opus' | 'sonnet' | 'haiku']))
  const d = breakerReport(st.calls, { ...st.budgets, tiers, allowStop: st.budgets.allowStop === true })[agentId]
  if (d === undefined || d.verdict === 'none' || st.acted[agentId] === d.verdict) return
  await update($, breakerAtom, x => ({ ...x, acted: { ...x.acted, [agentId]: d.verdict } }))
  const item = board?.items.find(i => i.owner === agentId)
  const who = item ? `the worker on ${item.id}` : `agent ${agentId}`
  if (d.verdict === 'steer') {
    await $.session.send({ to: { agentId }, text: `Mission Control: you look stuck (${d.reason}). ${d.steer ?? STEER_TEXT} (If you are re-running a check on purpose after a fix, carry on.)` })
  } else if (d.verdict === 'limit') {
    submitSoon($, `Mission Control breaker: ${who} is still stuck (${d.reason}) after a warning. Give it no new work; when it hands off, rework it with clear notes or escalate it.`)
  } else if (d.verdict === 'tierDown') {
    $.ui.toast(`Mission Control: ${who} is stuck; drop it to ${d.tier}.`)
    submitSoon($, `Mission Control breaker: ${who} is still stuck (${d.reason}) after a limit. Let it hand off, then rework ${item ? item.id : 'its item'} on the cheaper tier ${d.tier} with clear notes instead of spending more on it.`)
  } else {
    $.ui.toast(`Mission Control stopped ${who} (${d.reason}).`)
    submitSoon($, `Mission Control breaker stopped ${who} (${d.reason}): its tool calls are refused from now on. Review or escalate the item.`)
  }
}

/** the wake ack when the store cannot be reached (it is the store's copy that survives a reload) */
let wakeAckMem = ''

type RuntimeHost = ShipCommandHost & OfficeBridgeHost & RoleSetupHost & AgentRefreshHost & SkillScanHost & UsageTabHost

/** The home folder: USERPROFILE on Windows, HOME on macOS. */
async function homeDir($: EngineInterface) {
  return homeFrom({ USERPROFILE: await $.env.get('USERPROFILE'), HOME: await $.env.get('HOME') })
}

/** Where Claude's desktop app keeps its data. */
async function appDataDir($: EngineInterface) {
  let platform = 'unknown'
  try {
    platform = (await $.session.info()).platform ?? 'unknown'
  } catch {
    // treated as unknown
  }
  return appDataFrom(platform, {
    APPDATA: await $.env.get('APPDATA'), USERPROFILE: await $.env.get('USERPROFILE'), HOME: await $.env.get('HOME'),
  })
}

/** The engine parts the other modules use. */
function host($: EngineInterface): RuntimeHost {
  const budgetState = {
    budget: { get: () => read($, budgetAtom), set: (c: (b: Budget | null) => Budget | null) => update($, budgetAtom, c) },
    later: { get: () => read($, laterAtom), set: (c: (q: LaterItem[]) => LaterItem[]) => update($, laterAtom, c) },
  }
  const session: RuntimeHost['session'] = {
    cwd: () => $.session.cwd(), id: () => $.session.id(), model: () => $.session.model(), usage: () => $.session.usage(),
  }
  const store: RuntimeHost['store'] = {
    get: k => $.store.get(k), set: (k, v) => $.store.set(k, v),
    setRules: v => $.store.set('rules', v), setCodingOrder: v => $.store.set('codingOrder', v), setHistory: v => $.store.set('history', v),
  }
  return {
    budgetState,
    budgetFor: { get: () => read($, budgetForAtom), set: c => update($, budgetForAtom, c) },
    ship: { get: () => read($, shipAtom), set: c => update($, shipAtom, c) },
    skills: { get: () => read($, skillsAtom), set: c => update($, skillsAtom, c) },
    contextPct: { get: () => read($, contextPctAtom), set: c => update($, contextPctAtom, c) },
    appData: () => appDataDir($),
    pluginRoot: $.plugin.root,
    st: {
      advice: { get: () => read($, adviceAtom), set: c => update($, adviceAtom, c) },
      agents: { get: () => read($, agentsAtom), set: c => update($, agentsAtom, c) },
      board: { get: () => read($, boardAtom), set: c => update($, boardAtom, c) },
      boardView: { get: () => read($, boardViewAtom), set: c => update($, boardViewAtom, c) },
      breaker: { get: () => read($, breakerAtom), set: c => update($, breakerAtom, c) },
      history: { get: () => read($, historyAtom), set: c => update($, historyAtom, c) },
      now: { get: () => read($, nowAtom), set: c => update($, nowAtom, c) },
      officeCalls: { get: () => read($, officeCallsAtom), set: c => update($, officeCallsAtom, c) },
      officeFloor: { get: () => read($, officeFloorAtom), set: c => update($, officeFloorAtom, c) },
      officeSel: { get: () => read($, officeSelAtom), set: c => update($, officeSelAtom, c) },
      orchestrate: { get: () => read($, orchestrateAtom), set: c => update($, orchestrateAtom, c) },
      codingOrder: { get: () => read($, codingOrderAtom), set: c => update($, codingOrderAtom, c) },
      rules: { get: () => read($, rulesAtom), set: c => update($, rulesAtom, c) },
      sessionUsd: { get: () => read($, sessionUsdAtom), set: c => update($, sessionUsdAtom, c) },
      shared: { get: () => read($, sharedAtom), set: c => update($, sharedAtom, c) },
      tab: { get: () => read($, tabAtom), set: c => update($, tabAtom, c) },
      task: { get: () => read($, taskAtom), set: c => update($, taskAtom, c) },
    },
    agent: { register: a => $.agent.register(a), spawn: a => $.agent.spawn(a), list: () => $.agent.list() },
    clock: { after: (ms, fn) => $.clock.after(ms, fn), now: () => $.clock.now() },
    env: { profile: () => homeDir($) },
    fs: {
      list: p => $.fs.list(p), read: p => $.fs.read(p), write: (p, d) => $.fs.write(p, d),
      exists: p => $.fs.exists(p), rename: (a, b) => $.fs.rename(a, b), remove: p => $.fs.remove(p),
    },
    prompt: { submit: a => $.prompt.submit(a) },
    submitSoon: text => submitSoon($, text),
    wakeAck: {
      // keyed by chat, and tied to the current plan's goal, so another chat's or an older plan's ack never hides a hand-off
      get: async () => {
        try {
          const goal = (await read($, boardAtom))?.goal ?? ''
          const v = (await $.store.get(`wakeAck:${await $.session.id()}`)) as { goal?: string; sig?: string } | undefined
          if (v && typeof v.sig === 'string') return v.goal === goal ? v.sig : ''
        } catch {}
        return wakeAckMem
      },
      set: async sig => {
        wakeAckMem = sig
        try {
          const goal = (await read($, boardAtom))?.goal ?? ''
          await $.store.set(`wakeAck:${await $.session.id()}`, { goal, sig })
        } catch {}
      },
    },
    send: req => $.session.send(req),
    bud: {
      budget: {
        get: budgetState.budget.get,
        set: async c => {
          const v = await budgetState.budget.set(c)
          await saveBudget({ session, store }, 'budget', v)
          return v
        },
      },
      reading: { get: () => read($, rateLimitsAtom), set: c => update($, rateLimitsAtom, c) },
      later: {
        get: budgetState.later.get,
        set: async c => {
          const v = await budgetState.later.set(c)
          await saveBudget({ session, store }, 'later', v)
          return v
        },
      },
    },
    session,
    settings: { office: () => $.settings.read({ key: 'office' }) },
    store,
    tool: { register: a => $.tool.register(a) },
    // with no window attached (a chat's first moments) the engine would print a no-surface notice, so skip quietly
    ui: { invalidate: k => $.ui.invalidate(k), open: async a => {
      if ((await $.session.surfaces()).length === 0) throw new Error('no window attached')
      return $.ui.open(a)
    }, toast: m => $.ui.toast(m) },
  }
}

export const register: Register = on => {
  on('session.start', async (engine, e, next) => {
    await engine.command.register({ name: 'mc', description: 'Open the Mission Control pane' })
    await engine.command.register({ name: 'ledger', description: 'Open the Mission Control ledger' })
    await engine.command.register({
      name: 'board',
      description: 'Shared board: join <name> | leave | add <title> | publish',
      argumentHint: 'join <name>',
    })
    await engine.command.register({
      name: 'mc-budget',
      description: 'Budget mode: 5h X% week Y% | off | later <text> (same as /budget)',
      argumentHint: '5h 30% week 10%',
    })
    await engine.command.register({
      name: 'mc-project',
      description: "Apply this folder's .mission-control.json (board, Orchestrate, git rule)",
    })
    await engine.command.register({
      name: 'research',
      description: 'Research a topic with parallel subagents',
      argumentHint: '<topic>',
    })
    await engine.command.register({
      name: 'browse',
      description: 'Browse a site like a person, one tab per site',
      argumentHint: '<site and goal>',
    })
    await engine.command.register({
      name: 'mc-spawn',
      description: 'Launch a subagent: [Explore|general-purpose|Plan] <task>',
      argumentHint: '[type] <task>',
    })

    try {
      await registerOrchestration(host(engine))
    } catch (err) {
      engine.ui.toast(`Mission Control: orchestrator setup failed (${String(err).slice(0, 90)}). Everything else still works.`)
    }
    await registerRoles(host(engine))

    const savedRules = (await engine.store.get('rules')) as Rules | undefined
    if (savedRules && typeof savedRules.git === 'string') await update(engine, rulesAtom, () => savedRules)
    const savedOrder = await engine.store.get('codingOrder')
    if (savedOrder !== undefined) await update(engine, codingOrderAtom, () => parseCodingOrder(savedOrder))

    await loadBudget(host(engine))
    const saved = await engine.store.get('history')
    if (Array.isArray(saved)) await update(engine, historyAtom, () => migrateHistory(saved))

    const forced = (await engine.env.get('CLAUDE_CODE_SUBAGENT_MODEL')) ?? (await engine.env.get('CLAUDE_CODE_SUBAGENT_MODEL_FORCE'))
    if (forced) engine.ui.toast('Mission Control: a subagent model override is set in your environment.')

    void scanSkills(host(engine))
    engine.clock.every(2000, () => void refreshAgents(host(engine)))
    // the pane Office floor tick is off since round 14 (refreshFloor kept for safekeeping)
    engine.clock.every(3000, () => void pollShared(host(engine)))
    engine.clock.every(2000, () => void officeTick(host(engine)))
    // a chat that restarts (usage-limit cut-off, app restart) gets its board and /ship run back
    await restorePersisted(persistHost(engine))
    engine.clock.every(2000, () => void savePersisted(persistHost(engine)))
    void openPane(host(engine))
    try {
      await ensureProjectConfig(host(engine))
    } catch {
      // a prompt will try again
    }

    return next(e)
  })

  on('agent.offer', { agent: 'mission-control:worker-haiku' }, () => ({ isOffered: false }))
  on('agent.offer', { agent: 'mission-control:worker-sonnet' }, () => ({ isOffered: false }))
  on('agent.offer', { agent: 'mission-control:worker-opus' }, () => ({ isOffered: false }))
  on('agent.offer', { agent: 'mission-control:reviewer' }, () => ({ isOffered: false }))

  on('command.run', { command: 'mc' }, async engine => {
    await openPane(host(engine))
    return { text: 'Mission Control opened.' }
  })

  on('command.run', { command: 'ledger' }, async engine => {
    await openPane(host(engine), 'ledger')
    return { text: 'Ledger opened.' }
  })

  on('command.run', { command: 'board' }, async (engine, e) => boardCommand(host(engine), e.args))

  on('command.run', { command: 'mc-budget' }, async (engine, e) => {
    const h = host(engine)
    await loadBudget(h)
    const msg = await runBudgetCommand(h, e.args.trim())
    return { text: msg }
  })

  on('command.run', { command: 'mc-project' }, async engine => {
    const did = await ensureProjectConfig(host(engine), true)
    return { text: did === '' ? 'No .mission-control.json in this chat\'s folder.' : `Applied: ${did}.` }
  })

  on('command.run', { command: 'research' }, async (engine, e) => {
    const topic = e.args.trim()
    if (topic === '') return { text: 'Usage: /research <topic>' }
    submitSoon(engine, `${RESEARCH_TEXT}\n\nTopic: ${topic}`)
    return { text: `Researching: ${topic}` }
  })

  on('command.run', { command: 'browse' }, async (engine, e) => {
    const goal = e.args.trim()
    if (goal === '') return { text: 'Usage: /browse <site and goal>' }
    submitSoon(engine, `${BROWSE_TEXT}\n\nTask: ${goal}`)
    return { text: `Browsing: ${goal}` }
  })

  on('command.run', { command: 'mc-spawn' }, async (engine, e) => {
    const [first = '', ...rest] = e.args.trim().split(/\s+/)
    const isType = (AGENT_TYPES as readonly string[]).includes(first)
    const task = (isType ? rest : [first, ...rest]).join(' ').trim()
    if (task === '') return { text: 'Usage: /mc-spawn [Explore|general-purpose|Plan] <task>' }
    const running = (await engine.agent.list()).filter(a => a.status === 'running').length
    if (running >= MAX_PARALLEL) return { text: `${MAX_PARALLEL} subagents are already running.` }
    const out = await engine.agent.spawn({
      prompt: task,
      description: task.slice(0, 40),
      subagentType: isType ? first : 'general-purpose',
    })
    return { text: out.deny ?? `Started ${isType ? first : 'general-purpose'} subagent.` }
  })

  // ----- the orchestrator's tools, served here -----

  on('tool.call', { tool: 'mcp__mission-control__propose_plan' }, async (engine: EngineInterface, e: unknown) => proposePlanCommand(host(engine), e))

  on('tool.call', { tool: 'mcp__mission-control__dispatch' }, async (engine, e) => dispatchCommand(host(engine), e))

  on('tool.call', { tool: 'mcp__mission-control__review' }, async (engine, e) => reviewCommand(host(engine), e))

  on('tool.call', { tool: 'mcp__mission-control__memo' as never }, async (engine: EngineInterface, e: unknown) => memoCommand(engine, e))
  on('tool.call', { tool: 'mcp__mission-control__ship_start' as never }, async (engine: EngineInterface, e: unknown) => shipStartCommand(host(engine), e))
  on('tool.call', { tool: 'mcp__mission-control__ship_checks' as never }, async (engine: EngineInterface, e: unknown) => shipChecksCommand(host(engine), e))

  on('tool.call', { tool: 'mcp__mission-control__board_status' }, async engine => {
    const b = await read(engine, boardAtom)
    return { result: b === null ? 'No board.' : `State: ${b.state}\n${planTable(b.items)}` }
  })

  on('tool.call', async (engine, e, next) => {
    const tool = String(e.tool)
    const input = e as unknown as Record<string, unknown>
    const isMain = e.agentId === undefined

    if (tool === 'TodoWrite' && isMain && Array.isArray(input.todos)) {
      const list = (input.todos as { content: string; status: Todo['status'] }[]).map(t => ({
        content: t.content,
        status: t.status,
      }))
      await update(engine, todosAtom, () => list)
    }

    // what each agent (and the main chat) did last, for the Office's say bubbles: the tool and the few fields it is about
    const said: Record<string, string> = {}
    for (const k of SAID_FIELDS) if (typeof input[k] === 'string') said[k] = String(input[k]).slice(0, 200)
    await update(engine, officeCallsAtom, m => ({ ...m, [e.agentId ?? 'main']: { tool, input: said } }))

    if (isBrowserTool(tool)) {
      const item: BrowserEvent = {
        id: e.tool_use_id ?? String(Math.random()),
        tool,
        text: summarizeBrowserCall(tool, input),
        agentId: e.agentId,
      }
      await update(engine, browserAtom, list => [...list, item].slice(-12))
    }

    await update(engine, taskAtom, t =>
      t === null
        ? t
        : { ...t, toolCalls: t.toolCalls + (isMain ? 1 : 0), subToolCalls: t.subToolCalls + (isMain ? 0 : 1) },
    )

    if (isMain) {
      const label = labelFor(tool, input)
      await update(engine, nowAtom, cur => ({ tool, label, isDone: false, count: (cur?.count ?? 0) + 1 }))
      const t = await read(engine, taskAtom)
      const isOrch = (await read(engine, orchestrateAtom)) || (await read(engine, boardAtom)) !== null
      if (t !== null && t.toolCalls === HEAVY_AT_TOOLS && !isOrch) {
        await update(engine, adviceAtom, () => ({
          kind: 'heavy' as const,
          score: 7,
          level: 'big' as const,
          parts: 1,
          reasons: [`${HEAVY_AT_TOOLS} tool calls this task`],
        }))
      }
    }

    // Orchestrate is binding: the lead plans, dispatches and reviews; only workers edit files.
    if (isMain && FILE_EDIT_TOOLS.has(tool) && (await read(engine, orchestrateAtom))) {
      return { deny: 'Mission Control orchestrate mode is on: the lead does not edit files. Put this change in a plan item (mcp__mission-control__propose_plan) and dispatch it to a worker. Turn Orchestrate off to edit directly.' }
    }

    // a worker the breaker stopped gets no more tool calls
    if (!isMain && e.agentId !== undefined && (await read(engine, breakerAtom)).acted[e.agentId] === 'stop') {
      return { deny: 'Mission Control stopped this worker (circuit breaker). Stop and reply with a HANDOFF block saying what you tried.' }
    }

    const ran = await next(e)

    if (isMain) {
      await update(engine, nowAtom, cur => (cur === null ? cur : { ...cur, isDone: true }))
    } else if (e.agentId !== undefined) {
      await breakerCheck(engine, e.agentId, tool, said, !('deny' in ran && ran.deny) && !('isError' in ran && ran.isError), ran.text ?? '')
    }

    return ran
  })

  on('session.measure', async (engine, e, next) => {
    try {
      await loadBudget(host(engine))
      await onMeasure(host(engine), e.rateLimits)
    } catch {
      // a reading is a nicety; never block the session
    }
    return next(e)
  })

  on('turn.complete', async (engine, e, next) => {
    const r = await next(e)
    const isMain = e.agentId === undefined
    const usage = r.usage

    if (usage) {
      const shipNow = await read(engine, shipAtom)
      await recordTurnUsage(host(engine), { agentId: e.agentId, usage }, shipNow?.phase === 'build' ? reviewPhase((await read(engine, boardAtom))?.items ?? []) : shipNow?.phase, undefined, shipNow)
      await update(engine, taskAtom, t => (t === null ? t : addUsage(t, !isMain, usage)))
      if (e.agentId !== undefined) {
        const id = e.agentId
        await update(engine, agentModelsAtom, m => ({ ...m, [id]: usage.model }))
      }
    }

    if (!isMain && e.agentId !== undefined && typeof e.answer === 'string' && e.answer.includes('DIRECTION')) {
      // a scout's three directions: kept per chat for the Office app's pick buttons
      const parsed = parseDirections(e.answer)
      if (parsed.ok) await engine.store.set(`directions:${await engine.session.id()}`, parsed.directions)
    }

    if (!isMain && e.agentId !== undefined) {
      const agentId = e.agentId
      if (await finishShipCritic(host(engine), agentId, e.answer)) return r
      const at = await engine.clock.now()
      let kind = 'none'
      await update(engine, boardAtom, b => {
        if (b === null) return b
        const done = applyAgentDone(b.items, agentId, e.answer, usage, at)
        kind = done.kind
        return done.kind === 'none' ? b : { ...b, items: done.items }
      })
      // a codex item whose Codex run was over the limit or failed goes straight to sonnet, without waiting for the lead
      const back = kind === 'worker' ? (await read(engine, boardAtom))?.items.find(i => i.owner === agentId && codexFallback(i)) : undefined
      if (back !== undefined) {
        await setItem(host(engine), back.id, x => ({ ...x, tier: 'sonnet', status: 'todo', owner: undefined }))
        const started = await startWorker(host(engine), back.id)
        engine.ui.toast(`Codex was unavailable for ${back.id}; restarted it on sonnet.`)
        submitSoon(engine, `Mission Control: Codex was unavailable for ${back.id} (${back.handoff?.issues ?? 'blocked'}), so it was moved to sonnet and restarted (${started}). Wait for its hand-off.`)
      } else if (kind === 'worker') engine.clock.after(1500, () => void shipWorkerReview(host(engine), agentId))
    }

    if (isMain) {
      await handoffShared(host(engine), e.answer)
      const b = await read(engine, boardAtom)
      if (b !== null && b.state === 'done' && b.report === undefined) await closeOutBoard(host(engine), b)
      const isActive = b !== null && (b.state === 'proposed' || b.state === 'approved')
      if (!isActive) await finishCurrentTask(host(engine))
    }

    return r
  })

  on('prompt.submit', async (engine, e, next) => {
    try {
      await ensureRoles(host(engine))
    } catch {
      // never block a prompt
    }
    try {
      await ensureProjectConfig(host(engine))
    } catch {
      // never block a prompt
    }
    try {
      await refreshProjectSkills(host(engine))
    } catch {
      // the next prompt tries again
    }
    const command = await shipBudgetPrompt(host(engine), e)
    if (command?.drop !== undefined) return { drop: command.drop }
    if (command?.text !== undefined) return next({ ...e, text: command.text })
    if (e.origin.kind === 'plugin') {
      // a review wake queued behind a turn that already reviewed its items
      const b = await read(engine, boardAtom)
      if (b !== null && isStaleWake(e.text, b.items)) return { drop: 'Mission Control: those hand-offs are already reviewed.' }
      return next(e)
    }
    await update(engine, adviceAtom, () => null)

    const usage = await engine.session.usage()
    const sized = scoreBigness(e.text, { contextPercent: usage.context.percent })
    if ((await read(engine, taskAtom)) === null) {
      const startedAt = await engine.clock.now()
      const chatId = await engine.session.id()
      const chatTitle = String(await engine.session.cwd()).split(/[\\/]/).filter(Boolean).pop() ?? ''
      await update(engine, taskAtom, () => newTask(`t${startedAt}`, e.text, startedAt, usage.cost?.usd, sized, {
          id: chatId,
          title: chatTitle,
        }),
      )
    }

    const { isResearch, isBrowse } = detectIntent(withoutPastes(e.text))
    const extra = [isResearch ? RESEARCH_TEXT : '', isBrowse ? BROWSE_TEXT : ''].filter(Boolean).join('\n\n')
    if (extra === '') return next(e)
    engine.ui.toast(`Mission Control: ${isResearch ? 'research' : 'browse'} mode`)
    return next({ ...e, text: `${e.text}\n\n${extra}` })
  })

  on('prompt.edit', async (engine, e, next) => {
    const suggested = recommend(e.text, await read(engine, skillsAtom))
    if (!sameList(await read(engine, recsAtom), suggested)) await update(engine, recsAtom, () => suggested)

    const sized = scoreBigness(e.text)
    const want: Advice | null =
      sized.score >= BIG_AT && !e.text.startsWith(PLAN_FIRST_PREFIX.slice(0, 40)) && !(await read(engine, orchestrateAtom))
        ? { kind: 'draft', ...sized }
        : null
    const cur = await read(engine, adviceAtom)
    if (cur?.kind !== 'heavy' && JSON.stringify(cur) !== JSON.stringify(want)) {
      await update(engine, adviceAtom, () => want)
    }

    return next(e)
  })

  on('prompt.compose', async (engine, e, next) => {
    const r = await next(e)
    const extra: { id: string; text: string; scope: 'session' }[] = []
    if (await read(engine, planOnAtom)) extra.push({ id: 'mission-control:plan', text: PLAN_TEXT, scope: 'session' })
    if (await read(engine, orchestrateAtom)) {
      const h = host(engine)
      const budgetLine = await budgetProtocolLine(h)
      extra.push({ id: 'mission-control:orchestrate', text: orchText(await read(engine, rulesAtom)) + `
${codingOrderLine(await effectiveCodingOrder(h), engine.plugin.root)}` + (budgetLine ? `
${budgetLine}` : ''), scope: 'session' })
    }
    return extra.length === 0 ? r : { ...r, sections: [...r.sections, ...extra] }
  })

  on('ui.render', { component: 'AbovePrompt' }, async (engine, e, next) => {
    if (e.props.hasSurvey) return next(e)
    const kit = engine.ui.resolve(e)
    // other mods may draw in the band too (the usage button, for one): they get the right-hand side
    let inner: unknown
    try {
      inner = await next(e)
    } catch {
      inner = undefined
    }
    const list = await read(engine, skillsAtom)
    const board = await read(engine, boardAtom)
    const shared = await read(engine, sharedAtom)
    const advice = await read(engine, adviceAtom)
    const inbox =
      shared.name === null ? 0 : replayEvents(shared.events).filter(i => i.assignedTo === shared.me && i.status === 'todo').length

    const band = drawBand(
      kit,
      {
        now: await read(engine, nowAtom),
        running: (await read(engine, agentsAtom)).filter(a => a.status === 'running').length,
        board,
        doneCount: board?.items.filter(i => i.status === 'done').length ?? 0,
        inbox,
        advice,
        isOrch: await read(engine, orchestrateAtom),
        isPlan: await read(engine, planOnAtom),
        pinned: PINNED.map(name => {
          const skill = resolvePinned(name, list)
          return { name, label: skill?.name ?? name, isFound: skill !== undefined }
        }),
      },
      {
        openInbox: () => openPane(host(engine), 'board'),
        planFirst: () => (advice === null ? undefined : planFirst(engine, advice)),
        orchestrateNow: () => setOrchestrate(host(engine), true),
        dismissAdvice: () => update(engine, adviceAtom, () => null),
        pin: name => pressPinned(engine, name),
        findSkills: () => engine.prompt.submit({ text: FIND_SKILLS_TEXT, asUser: true }),
        toggleOrch: async () => setOrchestrate(host(engine), !(await read(engine, orchestrateAtom))),
        togglePlan: () => update(engine, planOnAtom, v => !v),
        openPane: () => openPane(host(engine)),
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

  on('ui.render', { component: 'Pane', requestId: PANE }, async (engine, e) => {
    const kit = engine.ui.resolve(e)
    const { Box, Button, Text } = kit
    const stored: string = await read(engine, tabAtom)
    // The terminal and Office-disabled views only offer the classic tabs.
    const availableTabs = [
      // Office and Whiteboard left the pane in round 14 (the Office app has them); drawOffice/drawBoardTab are kept below.
      ['work', 'Work'],
      ['board', 'Board'],
      ['skills', 'Skills'],
      ['ledger', 'Ledger'],
      ['usage', 'Usage'],
    ] as const
    const requested = stored === 'floor' ? 'office' : stored
    const tab = availableTabs.find(([id]) => id === requested)?.[0] ?? 'work'
    const width = Math.max(32, e.props.bodyColumns - 2)
    // The pane reports columns, so estimate the image width in pixels.
    const px = Math.round(width * PX_PER_COLUMN)
    const usd = await read(engine, sessionUsdAtom)
    const pct = await read(engine, contextPctAtom)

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
          {availableTabs.map(([id, label]) => (
            <Button
              key={`tab-${id}`}
              label={tab === id ? `▸ ${label}` : `  ${label}`}
              plain
              dimColor={tab !== id}
              onPress={() => {
                if (id === 'skills') void scanSkills(host(engine)).catch(() => undefined)
                return update(engine, tabAtom, () => id)
              }}
            />
          ))}
        </Box>
        {drawLine(kit)}
      </Box>
    )

    const classicBoard = async () => {
      const view = await read(engine, boardViewAtom)
      const board = await read(engine, boardAtom)
      const shared = await read(engine, sharedAtom)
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
          isOrch: await read(engine, orchestrateAtom),
          rules: await read(engine, rulesAtom),
          now: await engine.clock.now(),
          codingOrder: await read(engine, codingOrderAtom),
        },
        {
          setCodingOrder: (order: CodingTier[]) => setCodingOrder(host(engine), order),
          setGit: git => setGit(host(engine), git),
          viewPlan: () => update(engine, boardViewAtom, () => 'plan' as BoardView),
          viewShared: () =>
            shared.name !== null ? update(engine, boardViewAtom, () => 'shared' as BoardView) : joinBoard(host(engine), 'main'),
          toggleOrch: async () => setOrchestrate(host(engine), !(await read(engine, orchestrateAtom))),
          approve: () => approvePlan(host(engine)),
          reject: () => rejectPlan(host(engine)),
          publish: () => publishPlan(host(engine)),
          end: () => endOrchestration(host(engine)),
          leave: () => leaveBoard(host(engine)),
          setTier: (id, tier) => setItem(host(engine), id, x => ({ ...x, tier })),
          remove: id => removeItem(host(engine), id),
          askReviewer: id => askReviewer(host(engine), id),
          claim: id => postEvent(host(engine), { type: 'claim', id, chat: shared.me }),
          assign: (id, chat) => postEvent(host(engine), { type: 'assign', id, chat }),
          start: id => startShared(host(engine), id),
          toReview: id => sharedStatus(host(engine), id, 'review'),
          accept: id => sharedStatus(host(engine), id, 'done'),
          rework: id => sharedStatus(host(engine), id, 'todo', 'Needs rework, see handoff issues.'),
        },
      )
    }

    let body
    if ((tab as string) === 'office' && e.surface === 'desktop') {
      // the Office; if any part of it throws, the classic Board stands in
      try {
        const d = await officeData(host(engine), px)
        body = drawOffice(engine.ui.resolve(e), d, {
          select: sel => update(engine, officeSelAtom, () => sel),
          clear: () => update(engine, officeSelAtom, () => null),
          approve: () => approvePlan(host(engine)),
          reject: () => rejectPlan(host(engine)),
          steer: note => steerAgent(host(engine), selectedPerson(d.selected, d.people), note),
        })
      } catch (err) {
        body = (
          <Box flexDirection="column" gap={1}>
            <Text dimColor>{`The Office could not draw (${err instanceof Error ? err.message : String(err)}); showing the Board.`}</Text>
            {await classicBoard()}
          </Box>
        )
      }
    } else if ((tab as string) === 'whiteboard' && e.surface === 'desktop') {
      // the plan's whiteboard and the refinement terminal, on their own tab so the floor can use the whole pane
      try {
        const d = await officeData(host(engine), px)
        body = drawBoardTab(engine.ui.resolve(e), d, {
          approve: () => approvePlan(host(engine)),
          reject: () => rejectPlan(host(engine)),
        })
      } catch (err) {
        body = <Text dimColor>{`The whiteboard could not draw (${err instanceof Error ? err.message : String(err)}).`}</Text>
      }
    } else if (tab === 'work') {
      const advice = await read(engine, adviceAtom)
      body = drawWork(
        kit,
        {
          width,
          advice,
          plan: await read(engine, todosAtom),
          isPlanOn: await read(engine, planOnAtom),
          subs: await read(engine, agentsAtom),
          models: await read(engine, agentModelsAtom),
          events: await read(engine, browserAtom),
          agentTypes: AGENT_TYPES,
        },
        {
          planFirst: () => (advice === null ? undefined : planFirst(engine, advice)),
          orchestrate: () => setOrchestrate(host(engine), true),
          dismiss: () => update(engine, adviceAtom, () => null),
          togglePlan: () => update(engine, planOnAtom, v => !v),
          deploy: type => deploy(engine, type),
        },
      )
    } else if (tab === 'board') {
      body = await classicBoard()
    } else if (tab === 'skills') {
      body = drawSkills(
        kit,
        { suggested: await read(engine, recsAtom), all: await read(engine, skillsAtom), isAll: await read(engine, showAllAtom) },
        {
          find: () => engine.prompt.submit({ text: FIND_SKILLS_TEXT, asUser: true }),
          insert: name => insertSkill(engine, name),
          toggleAll: () => update(engine, showAllAtom, v => !v),
        },
      )
    } else if (tab === 'usage') {
      body = await renderUsageTab(host(engine), kit, width)
    } else {
      const history = await read(engine, historyAtom)
      const { chat: ledgerChat, total, mine } = await ledgerUsage(host(engine))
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
        { width, usd, pct, task: await read(engine, taskAtom), history, chat: ledgerChat },
        {
          copy: surface => engine.ui.copy({ text: ledgerMarkdown(history, ledgerChat), surface: surface as never }),
          clear: async () => {
            await update(engine, historyAtom, () => [])
            await engine.store.set('history', [])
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


/** The memo tool: keep the memo (last 200 in $.store 'memos') and send it to the role's live agent when one is known. */
async function memoCommand($: EngineInterface, e: unknown) {
  const input = e as { to?: unknown; text?: unknown }
  const to = String(input.to ?? 'lead').trim() || 'lead'
  const text = String(input.text ?? '').trim()
  if (text === '') return { result: 'Empty memo; nothing stored.' }
  const memos = ((await $.store.get('memos')) as Memo[] | undefined) ?? []
  const ids = ((await $.store.get('roleIds')) as Record<string, string> | undefined) ?? {}
  const out = routeMemo(memos, { from: 'lead', to, text, at: await $.clock.now() }, ids)
  await $.store.set('memos', out.memos)
  if (out.send) {
    try {
      await $.session.send(out.send)
      return { result: `Memo delivered to ${to}.` }
    } catch {
      return { result: `Memo stored for ${to}; delivery failed.` }
    }
  }
  return { result: `Memo stored for ${to} (no live agent for that role yet).` }
}

/** The board and /ship run cells plus the store, for hooks/persist.ts. */
function persistHost($: EngineInterface): PersistHost {
  const h = host($)
  return { session: h.session, store: h.store, board: h.st.board, ship: h.ship, orchestrate: h.st.orchestrate }
}
