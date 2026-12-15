import type { Board, BoardView, Item, ShipRun, TierName } from '../types'
import { MAX_PARALLEL_WORKERS, REWORK_CAP, canStart, escalateTier, nextRunnable, normalizeItems, parseProjectConfig, validatePlan, parseCodingOrder, tierGate, tierRefusal, type ProjectConfig } from './board'
import type { Budget, LaterItem } from './budget'
import { readCodexUsage, type CodexUsage } from './codexusage'
import { parseCritic, reworkNotes, routeReview } from './critic'
import { budgetAllowsAuto, dispatchWithBudget, fileUsageSink, maybeWake, runIdFor, resetWake, runBudgetCommand, scheduleAutoApprove, setItem, type BudgetCells, type OrchHost } from './orch'
import { homeOf, openPane, setOrchestrate, type Cell, type Host, type KeyValueStore } from './shared'
import { autoApprove, dispatchDenied, estimateUsd, nextPhase, shipReport, shipSkillText, stopShip, typedShip, type ShipPhase } from './ship'
import { checksResult, finishEvent } from './shipfinish'
import { runSummary } from './usage'

export type BudgetStoreHost = Pick<Host, 'session'> & {
  store: KeyValueStore
}

export type ShipPlanRun = ShipRun & { boardCreatedAt?: number }

export type ShipCommandHost = OrchHost & BudgetStoreHost & {
  ship: Cell<ShipPlanRun | null>
  bud: BudgetCells
  budgetState: Pick<BudgetCells, 'budget' | 'later'>
  budgetFor: Cell<string>
  fs: Host['fs'] & { exists: (path: string) => Promise<boolean> }
}

async function readChatConfig(h: ShipCommandHost, folder?: string): Promise<ProjectConfig> {
  try {
    const cwd = (folder ?? String(await h.session.cwd())).replace(/\\/g, '/').replace(/\/+$/, '')
    return parseProjectConfig(String(await h.fs.read(`${cwd}/.mission-control.json`)))
  } catch {
    return {}
  }
}

export async function effectiveCodingOrder(h: ShipCommandHost, config?: ProjectConfig) {
  const project = config ?? await readChatConfig(h)
  return parseCodingOrder(project.codingOrder ?? await h.st.codingOrder?.get())
}

/** The budget and later queue live in the store per project folder; the atoms hold the current project's copy. */
async function projectKey(h: BudgetStoreHost): Promise<string> {
  return String(await h.session.cwd()).replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()
}

export async function loadBudget(h: ShipCommandHost) {
  try {
    const key = await projectKey(h)
    if ((await h.budgetFor.get()) === key) return
    const b = (await h.store.get(`budget:${key}`)) as Budget | null | undefined
    const q = (await h.store.get(`later:${key}`)) as LaterItem[] | undefined
    await h.budgetState.budget.set(() => (b && typeof b === 'object' ? b : null))
    await h.budgetState.later.set(() => (Array.isArray(q) ? q : []))
    await h.budgetFor.set(() => key)
  } catch {
    // no budget until the store answers
  }
}

export async function saveBudget(h: BudgetStoreHost, name: 'budget' | 'later', v: unknown) {
  try {
    await h.store.set(`${name}:${await projectKey(h)}`, v)
  } catch {
    // the atom still holds it for this session
  }
}

/** /ship is a markdown prompt command (commands/ship.md), so the engine hands it to the model as a turn of its own: a
 *  prompt a plugin submits from a command, or spawns it starts there, are lost in a chat with no turn yet. This is its
 *  bookkeeping, from the prompt.submit hook: Orchestrate on and the run recorded with its limit, for auto-approve on
 *  propose_plan and the report after the last review. A limit given with the command wins over shipLimitUsd in
 *  .mission-control.json; without one the plan waits for the user. `stop` drops the run. */
async function beginShip(h: ShipCommandHost, args: string) {
  if (args.trim() === 'stop') {
    const run = await h.ship.get()
    if (run === null) return
    const items = (await h.st.board.get())?.items ?? []
    const out = await stopShip({ goal: run.goal, phase: run.phase as ShipPhase }, items, { send: h.send })
    await h.ship.set(r => (r === null ? r : { ...r, phase: out.state.phase }))
    if (out.notified.length > 0) h.ui.toast(`/ship stopped; told ${out.notified.length} worker(s) to stop.`)
    return
  }
  const m = /^\s*\$(\d+(?:\.\d+)?)\s+/.exec(args)
  const goal = (m ? args.slice(m[0].length) : args).trim()
  if (goal === '') return
  let limitUsd = m ? Number(m[1]) : undefined
  if (limitUsd === undefined) {
    try {
      const cwd = String(await h.session.cwd()).replace(/\\/g, '/').replace(/\/+$/, '')
      limitUsd = parseProjectConfig(String(await h.fs.read(`${cwd}/.mission-control.json`))).shipLimitUsd
    } catch {
      // no project config
    }
  }
  await setOrchestrate(h, true)
  const startedAt = await h.clock.now()
  await h.ship.set(() => ({ goal, phase: 'scout', startedAt, scouts: {}, ...(limitUsd !== undefined ? { limitUsd } : {}) }))
  h.ui.toast(limitUsd === undefined ? 'Shipping: the plan will wait for your approval.' : `Shipping: a plan estimated under $${limitUsd} starts by itself.`)
}

/** The ship_start tool: /ship's first step, so a run is recorded even when the prompt hook did not see the command
 *  (a chat the app starts with a prompt runs it before the hook is ready). A run already recorded is kept. */
export async function shipStartCommand(h: ShipCommandHost, e: unknown) {
  const args = String((e as { args?: unknown }).args ?? '').trim()
  if (args === '' || args === 'stop') return { result: 'Nothing to start.' }
  const run = await h.ship.get()
  if (run !== null && run.phase !== 'done' && run.phase !== 'stopped') {
    if (run.toolStarted === true)
      return { result: `This /ship run already started (phase ${run.phase}). Do NOT start the scout again and do not repeat any step; carry on from where the run is.` }
    await h.ship.set(r => (r === null ? r : { ...r, toolStarted: true }))
    return { result: `A /ship run is already recorded (phase ${run.phase}); carry on with its first step.` }
  }
  await beginShip(h, args)
  await h.ship.set(r => (r === null ? r : { ...r, toolStarted: true }))
  const now = await h.ship.get()
  const root = (h as { pluginRoot?: string }).pluginRoot ?? '.'
  return { result: `Recorded the /ship run and turned Orchestrate on${now?.limitUsd !== undefined ? ` (auto-approve under $${now.limitUsd})` : ' (no limit: the user approves the plan)'}. Codex usage check for the plan: node "${root}/scripts/codex.js" usage` }
}

export async function shipBudgetPrompt(h: ShipCommandHost, e: {
  command?: { name: string; args: string }
  origin: { kind: string }
  text: string
}) {
  await loadBudget(h)
  // a typed /budget: handled here, no model turn
  const typedBudget = e.command === undefined && e.origin.kind !== 'plugin' ? /^\s*\/budget(?:\s+([\s\S]*))?$/.exec(e.text) : null
  if (typedBudget) {
    const msg = await runBudgetCommand(h, (typedBudget[1] ?? '').trim())
    h.ui.toast(msg)
    return { drop: msg }
  }
  // /ship (commands/ship.md) reaching the model: record the run
  if (e.command !== undefined && /(^|:)(mc-)?ship$/.test(e.command.name)) await beginShip(h, e.command.args)
  // a typed /ship the engine did not resolve (it knows the command only as /mission-control:ship)
  const typed = e.command === undefined && e.origin.kind !== 'plugin' ? typedShip(e.text) : undefined
  if (typed !== undefined) {
    await beginShip(h, typed)
    return { text: shipSkillText(typed) }
  }
}

async function codingUsagePct(h: ShipCommandHost, tier: 'codex' | 'agy', now: number): Promise<number | undefined> {
  try {
    const home = await homeOf(h)
    if (!home) return undefined
    const usage = tier === 'codex' ? await readCodexUsage(h.fs, home, now) :
      (JSON.parse(String(await h.fs.read(`${home}/.claude/boards/office/agy-usage.json`))) as { value?: Partial<CodexUsage> }).value
    const percentages = [usage?.fiveHour, usage?.week].flatMap(window => {
      if (!window || !Number.isFinite(window.usedPct)) return []
      return [window.resetsAt && Date.parse(window.resetsAt) <= now ? 0 : window.usedPct]
    })
    return percentages.length > 0 ? Math.max(...percentages) : undefined
  } catch {
    return undefined
  }
}

export async function proposePlanCommand(h: ShipCommandHost, e: unknown) {
  // calling propose_plan is the ask for a delegated plan: turn Orchestrate on rather than refuse
  if (!(await h.st.orchestrate.get())) await h.st.orchestrate.set(() => true)
  const input = e as unknown as { goal?: unknown; items?: unknown; workdir?: unknown }
  const at = await h.clock.now()
  const items = normalizeItems(input.items, at)
  const { errors, warnings } = validatePlan(items)
  if (errors.length > 0) return { deny: `Plan checks failed: ${errors.join(' ')} Fix it and call propose_plan again.` }
  const workdir = typeof input.workdir === 'string' ? input.workdir.trim().replace(/[\\/]+$/, '') : ''
  if (!/^([A-Za-z]:[\\/]|\/)/.test(workdir)) {
    return { deny: 'Pass workdir as an absolute path to the project folder (run git rev-parse --show-toplevel there). Fix it and call propose_plan again.' }
  }
  if (!(await h.fs.exists(workdir))) return { deny: `workdir ${workdir} does not exist. Check the path and call propose_plan again.` }
  const chatFolder = String(await h.session.cwd()).replace(/\\/g, '/')
  // same project when either folder holds the other (the chat's shell may have cd'd into a subfolder)
  const wd = workdir.replace(/\\/g, '/').toLowerCase()
  const cf = chatFolder.toLowerCase()
  const isElsewhere = !wd.startsWith(cf) && !cf.startsWith(wd)
  const ship = await h.ship.get()
  const config = await readChatConfig(h, chatFolder)
  const order = await effectiveCodingOrder(h, config)
  const projectAutoApprove = ship === null && !isElsewhere && config.autoApprove === true
  const tier = order[0]
  const usagePct = projectAutoApprove && (tier === 'codex' || tier === 'agy') ? await codingUsagePct(h, tier, at) : undefined
  const gate = tierGate(items, order, usagePct)
  if (!gate.ok) return { deny: gate.msg }
  const goal = typeof input.goal === 'string' ? input.goal.slice(0, 300) : 'Delegated job'
  await h.st.board.set(() => ({ goal, state: 'proposed' as const, items, createdAt: at, workdir }))
  await h.st.boardView.set(() => 'plan' as BoardView)
  await openPane(h, 'board')
  h.ui.toast(isElsewhere ? 'Plan ready. Its folder differs from this chat\'s folder, check it before approving.' : 'Plan ready: approve it in Mission Control')
  // a /ship run: approve by itself when the estimate is under the limit the user set
  let shipNote = ''
  if (ship !== null && (ship.phase === 'scout' || ship.phase === 'plan')) {
    const estimate = estimateUsd(items)
    const underUsd = autoApprove(ship.limitUsd, estimate)
    const budgetOk = await budgetAllowsAuto(h, estimate, ship.limitUsd)
    const go = !isElsewhere && underUsd && budgetOk
    await h.ship.set(r => (r === null ? r : { ...r, phase: go ? 'build' : 'approve', estimate, boardCreatedAt: at }))
    if (go) scheduleAutoApprove(h)
    shipNote = go
      ? ` /ship: estimated $${estimate.toFixed(2)}, under the $${ship.limitUsd} limit, so it is approved automatically; wait for the go message.`
      : ` /ship: estimated $${estimate.toFixed(2)}${isElsewhere ? ', the plan is for another folder' : ship.limitUsd === undefined ? ', no limit set' : !underUsd ? `, over the $${ship.limitUsd} limit` : !budgetOk ? ', the /budget points left do not cover it' : ''}, so the user approves it.`
  }
  if (projectAutoApprove) {
    scheduleAutoApprove(h)
    return { result: `Plan recorded (${items.length} items), folder ${workdir}. This project approves plans automatically: wait for the approval message, then dispatch every runnable item.` }
  }
  return {
    result: `Plan shown to the user (${items.length} items), folder ${workdir}.${isElsewhere ? ' Note: that is not this chat\'s own folder; the user will confirm it.' : ''}${warnings.length > 0 ? ' Notes: ' + warnings.join(' ') : ''} STOP now. Do not start any work. The user will reply when they approve or reject.${shipNote}`,
  }
}

async function dispatchInCodingOrder(h: ShipCommandHost, ids: string[]): Promise<{ deny: string } | { lines: string[]; refused: string[] }> {
  const order = await effectiveCodingOrder(h)
  const board = await h.st.board.get()
  const refused: string[] = []
  const allowed = ids.filter(id => {
    const item = board?.items.find(i => i.id === id)
    const reason = item ? tierRefusal(item, order) : null
    if (reason) refused.push(reason)
    return reason === null
  })
  if (refused.length > 0 && allowed.length === 0) return { deny: refused.join('\n') }
  const out = await dispatchWithBudget(h, allowed, (items, id) => canStart(items, id, MAX_PARALLEL_WORKERS, order))
  if ('deny' in out) return { deny: [...refused, out.deny].join('\n') }
  return { lines: out.lines, refused }
}

export async function dispatchCommand(h: ShipCommandHost, e: unknown) {
  const shipRun = await h.ship.get()
  const denied = dispatchDenied(shipRun === null ? null : { goal: shipRun.goal, phase: shipRun.phase as ShipPhase })
  if (denied !== undefined) return { deny: denied }
  if (shipRun !== null && (shipRun.phase === 'plan' || shipRun.phase === 'approve' || shipRun.phase === 'scout')) {
    // approved by the user (or auto): the run is building now, so usage books under build/review, not plan
    await h.ship.set(r => (r === null ? r : { ...r, phase: 'build' }))
  }
  const board = await h.st.board.get()
  if (!(await h.st.orchestrate.get()) || board === null || board.state !== 'approved') {
    return { deny: 'Nothing to dispatch: orchestrate mode is off or the plan is not approved yet.' }
  }
  const input = e as unknown as { ids?: unknown }
  const ids = Array.isArray(input.ids) ? input.ids.filter((x): x is string => typeof x === 'string') : []
  await loadBudget(h)
  const out = await dispatchInCodingOrder(h, ids.slice(0, MAX_PARALLEL_WORKERS))
  if ('deny' in out) return out
  const lines = [...out.refused, ...out.lines]
  return { result: `${lines.join('\n')}\nNow stop and wait: the plugin will message you when workers finish.` }
}

const CRITIC_PENDING = 'Ship critic reviewing…'
const isVisible = (item: Item) => routeReview(item) === 'critic'

function isShipBuild(run: ShipPlanRun | null, board: Board | null): boolean {
  return run?.phase === 'build' && board?.state === 'approved' && board.createdAt === run.boardCreatedAt
}

function shipReviewText(item: Item, result: string): string {
  const handoff = item.handoff
  return [
    `Mission Control /ship: ${item.id} — ${result}`,
    `${(handoff?.summary ?? '').slice(0, 300)} | files: ${handoff?.files ?? ''}`,
  ].join('\n')
}

const MAX_DEFECT_LINES = 3

/** One compact line group per item: its score and up to three defects. Used for the single end-of-build wake. */
export function shipScoreLines(items: Item[]): string {
  return items.map(i => {
    const [head = 'accepted', ...defects] = (i.reviewNotes ?? '').split('\n').filter(Boolean)
    const score = head.replace(/^Critic scored /, '').replace(/\.$/, '')
    return [`${i.id}: ${score}`, ...defects.slice(0, MAX_DEFECT_LINES).map(d => `  ${d.slice(0, 160)}`)].join('\n')
  }).join('\n')
}

export async function shipWorkerReview(h: ShipCommandHost, workerId: string) {
  const run = await h.ship.get()
  const board = await h.st.board.get()
  if (board === null || !isShipBuild(run, board)) return maybeWake(h)

  const item = board.items.find(i => i.owner === workerId && i.status === 'review' && isVisible(i))
  if (!item) return maybeWake(h, i => !isVisible(i))
  let claimed = false
  await h.st.board.set(b => b?.createdAt !== board.createdAt || b.state !== 'approved' ? b : {
    ...b, items: b.items.map(i => {
      if (i.id !== item.id || i.owner !== workerId || i.status !== 'review' || i.reviewNotes) return i
      claimed = true
      return { ...i, reviewerAgent: undefined, reviewNotes: CRITIC_PENDING }
    }),
  })
  if (claimed) {
    let agentId: string | undefined
    let failure: string | undefined
    try {
      const out = await h.agent.spawn({
        prompt: [
          `Review only ${item.id}: ${item.title}. Project folder: ${board.workdir ?? '.'}.`,
          `Goal, chosen direction, and how to open: ${item.goal}`,
          `Files: ${item.files.join(', ')}. Acceptance check: ${item.check}`,
          shipReviewText(item, 'Worker evidence'),
          'Check the result in a browser at 390 px and 1280 px. Score below 8 if you cannot verify it in the browser or find console errors.',
          item.rework > 0 ? 'This is the updated result after rework. Follow the score-only review format.' : '',
        ].filter(Boolean).join('\n'),
        description: `critic ${item.id}`,
        subagentType: 'mission-control:critic',
        cwd: board.workdir,
      })
      agentId = out.agentId
      failure = out.deny
    } catch (err) {
      failure = String(err)
    }
    const result = `Critic could not start (${(failure ?? 'no agent ID').slice(0, 200)}).`
    let recorded = false
    await setItem(h, item.id, i => {
      if (i.owner !== workerId || i.status !== 'review' || i.reviewNotes !== CRITIC_PENDING) return i
      recorded = true
      return agentId ? { ...i, reviewerAgent: agentId } : { ...i, reviewNotes: result }
    })
    if (recorded && !agentId) h.submitSoon(shipReviewText(item, `${result} Run the critic and review this item manually.`))
  }
}

export async function finishShipCritic(h: ShipCommandHost, agentId: string, answer: string): Promise<boolean> {
  const run = await h.ship.get()
  const board = await h.st.board.get()
  const item = board?.items.find(i => i.reviewerAgent === agentId && i.reviewNotes === CRITIC_PENDING)
  if (!item) return false
  if (!isShipBuild(run, board) || item.status !== 'review') return true

  const scoreLine = /^\s*SCORE\s*[:=]?\s*(\d+(?:\.\d+)?)\s*\/\s*10[ \t]*\r?$/im.exec(answer)
  const score = scoreLine ? Number(scoreLine[1]) : NaN
  const valid = Number.isFinite(score) && score <= 10
  const result = valid ? `Critic scored ${score}/10.` : 'Critic returned no valid score.'
  // The shared parser expects list markers. The ship critic puts severity first.
  const critic = parseCritic(answer.replace(/^[ \t]*(?=\[(?:blocking|minor)\])/gim, '- '))
  const isBlocking = (defect: string) => /^\[blocking\]/i.test(defect)
  const blocking = critic.defects.filter(isBlocking)
  const accepted = valid && score >= 8 && blocking.length === 0
  const rework = valid && !accepted && item.rework < REWORK_CAP
  const at = await h.clock.now()
  let settled = false
  await setItem(h, item.id, i => {
    if (i.status !== 'review' || i.reviewerAgent !== agentId || i.reviewNotes !== CRITIC_PENDING) return i
    settled = true
    if (accepted) return { ...i, status: 'done', endedAt: at, reviewerAgent: undefined, reviewNotes: [result, ...critic.defects.slice(0, MAX_DEFECT_LINES)].join('\n') }
    if (rework) return {
      ...i, status: 'todo', rework: i.rework + 1, owner: undefined, reviewAt: undefined, endedAt: undefined,
      reviewerAgent: undefined, reviewNotes: undefined,
      notes: reworkNotes({ score, verdict: 'rework', defects: [...blocking, ...critic.defects.filter(d => !isBlocking(d))] }),
    }
    return { ...i, reviewerAgent: undefined, reviewNotes: result }
  })
  if (!settled) return true
  if (rework) {
    let failure: string
    try {
      const out = await dispatchInCodingOrder(h, [item.id])
      if (!('deny' in out) && (await h.st.board.get())?.items.some(i => i.id === item.id && i.status !== 'todo')) return true
      failure = 'deny' in out ? out.deny : out.lines.join(' ')
    } catch (err) {
      failure = String(err)
    }
    h.submitSoon(shipReviewText(item, `${result} Rework is queued. ${failure}`))
  } else if (accepted) {
    const progress = await reviewProgress(h)
    const after = await h.st.board.get()
    if (after?.state === 'done') {
      h.submitSoon(`/ship: all items accepted.\n${shipScoreLines(after.items)}\n${progress}`)
    } else {
      // keep building: start whatever became runnable without waking the lead
      const next = nextRunnable(after?.items ?? [])
      if (next.length > 0) {
        let failure = ''
        try {
          const out = await dispatchInCodingOrder(h, next.slice(0, MAX_PARALLEL_WORKERS))
          failure = 'deny' in out ? out.deny : out.refused.join(' ')
        } catch (err) {
          failure = String(err)
        }
        if (failure) h.submitSoon(`/ship: ${item.id} accepted. Could not start ${next.join(', ')}: ${failure.slice(0, 200)}`)
      }
    }
  } else {
    const next = valid ? 'Rework used. Review this final result and decide whether to accept or fix it inline.' : 'Run the critic again and review this item manually.'
    h.submitSoon(shipReviewText(item, `${result} ${next}`))
  }
  return true
}

export async function reviewCommand(h: ShipCommandHost, e: unknown) {
  const board = await h.st.board.get()
  if (board === null || board.state !== 'approved') return { deny: 'No approved plan to review against.' }
  const shipBuild = isShipBuild(await h.ship.get(), board)
  const input = e as unknown as { reviews?: unknown }
  const reviews = (Array.isArray(input.reviews) ? input.reviews : []) as {
    id?: unknown
    verdict?: unknown
    notes?: unknown
  }[]
  const lines: string[] = []
  const at = await h.clock.now()
  for (const r of reviews) {
    const id = typeof r.id === 'string' ? r.id : ''
    const notes = typeof r.notes === 'string' ? r.notes.slice(0, 300) : ''
    const cur = (await h.st.board.get())?.items.find(i => i.id === id)
    if (!cur) {
      lines.push(`${id}: no such item.`)
      continue
    }
    if (shipBuild && cur.status === 'review' && cur.reviewNotes === CRITIC_PENDING) {
      lines.push(`${id}: wait for the automatic critic result.`)
      continue
    }
    if (r.verdict === 'accept') {
      const ok = cur.status === 'review' || (cur.tier === 'inline' && (cur.status === 'todo' || cur.status === 'doing'))
      if (!ok) {
        lines.push(`${id}: is ${cur.status}; nothing to accept.`)
        continue
      }
      await setItem(h, id, x => ({ ...x, status: 'done', endedAt: at, startedAt: x.startedAt ?? at, notes }))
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
      const tier: TierName = r.verdict === 'escalate' ? escalateTier(cur, await effectiveCodingOrder(h)) : cur.tier
      await setItem(h, id, x => ({
        ...x, status: 'todo', tier, rework: x.rework + 1, notes, reviewAt: undefined, endedAt: undefined,
        ...(shipBuild && isVisible(x) ? { reviewerAgent: undefined, reviewNotes: undefined } : {}),
      }))
      lines.push(`${id}: back to todo${r.verdict === 'escalate' ? ` on ${tier}` : ''}.`)
    } else {
      lines.push(`${id}: unknown verdict.`)
    }
  }
  lines.push(await reviewProgress(h))
  await resetWake(h)
  return { result: lines.join('\n') }
}

async function reviewProgress(h: ShipCommandHost): Promise<string> {
  let finished: Board | undefined
  await h.st.board.set(b => {
    if (b?.state !== 'approved' || b.items.length === 0 || !b.items.every(i => i.status === 'done')) return b
    finished = b
    return { ...b, state: 'done' }
  })
  if (finished) {
    const ship = await h.ship.get()
    if (ship !== null && ship.phase !== 'done' && ship.phase !== 'stopped' && ship.phase !== 'integrate' &&
        (ship.boardCreatedAt === undefined || ship.boardCreatedAt === finished.createdAt)) {
      await h.ship.set(r => (r === null ? r : { ...r, phase: 'integrate' }))
      let actual
      try {
        actual = runSummary(await (await fileUsageSink(h)).read(), runIdFor(await h.st.board.get(), ship))
      } catch {
        actual = undefined
      }
      const opts = { ...(ship.estimate !== undefined ? { estimate: ship.estimate } : {}), ...(actual && actual.turns > 0 ? { actual } : {}) }
      return `This was a /ship run. Run the project's checks once on the merged result, call ship_checks, then give the user this report with what the checks said:\n${shipReport(ship.goal, finished.items, opts)}`
    }
    return 'All items are done. Give the user a short final report.'
  }
  const next = nextRunnable((await h.st.board.get())?.items ?? [])
  return next.length > 0 ? `Runnable now: ${next.join(', ')}. Dispatch them in one call.` : 'Nothing runnable right now.'
}

export async function shipChecksCommand(h: ShipCommandHost, e: unknown) {
  const input = e as { ok?: unknown; summary?: unknown }
  const run = await h.ship.get()
  if (run === null) return { result: 'No /ship run.' }
  const c = typeof input.ok === 'boolean' ? { ok: input.ok, summary: String(input.summary ?? '') } : checksResult(String(input.summary ?? ''))
  let st = nextPhase({ goal: run.goal, phase: run.phase as ShipPhase }, finishEvent(c.ok))
  if (c.ok) st = nextPhase(st, 'reported')
  await h.ship.set(r => (r === null ? r : { ...r, phase: st.phase }))
  return { result: c.ok ? `Checks passed; /ship run is ${st.phase}. Give the user the report.` : `Checks failed (${c.summary}); phase ${st.phase}. Fix and call ship_checks again, or report the failure.` }
}
