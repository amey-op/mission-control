import { memoToolSpec } from './memo'

import type { Board, Item, ShipRun, TierName } from '../types'
import { HANDOFF_CAP, NO_AI_CREDIT, ROLES, TIERS, agyLevel, approvedText, briefFor, reviewBriefFor, tierModel, estimateSavings, parallelism, validatePlan, reviewWake } from './board'
import { emptyTokens, fmtDuration, fmtUsd } from './lib'
import { type Cell, type Host, finishCurrentTask, homeOf, projectKeepsOrchestrate } from './shared'
import { type Budget, type LaterItem, type Reading, budgetLine, dueItems, fits, observe, pace, park, parseBudget, remainingPoints, startBudget, tierFor, unpark } from './budget'
import { type AgentTag, type TurnUsageIn, type UsageLog, type UsageSink, emptyUsageLog, phaseOf, recordTurn } from './usage'

export const TOOL = 'mcp__mission-control__'
export const WORKER_PROMPT =
  'You are a focused worker for Mission Control. Do exactly the item in your brief, nothing more. Keep tool output short, avoid re-reading files you do not need, and never spawn other agents. ' +
  NO_AI_CREDIT +
  ' Finish with the HANDOFF block the brief asks for, kept under 120 words.'
const runnerPrompt = (Name: string): string =>
  'You are a Mission Control runner. You do not write code yourself. ' +
  `1) Use the paths command below the '${Name} runner:' line, then write everything above that line to the returned briefFile. ` +
  `2) Follow the detached launch and wait instructions below the '${Name} runner:' line. ` +
  '3) Delete the brief file after the run reaches done or failed. ' +
  "4) On done, run `git diff --stat` (read-only) and the item's check if it is a quick command. Preserve any browser evidence in checks. " +
  'Never run git write commands, never edit files yourself.'
export const CODEX_RUNNER_PROMPT = runnerPrompt('Codex')
export const AGY_RUNNER_PROMPT = runnerPrompt('Agy')
export const REVIEWER_PROMPT =
  'You are a clean-context reviewer. You get an item goal, its acceptance check and the worker handoff. Verify by evidence: read the changed files or diff, run the acceptance check if it is cheap. Reply with "VERDICT: accept" or "VERDICT: rework" and at most 80 words of reasons. Do not fix anything yourself. ' + NO_AI_CREDIT
/** What orch.ts needs beyond Host: a prompt that waits for a fresh frame (submitSoon), the wake ack kept in $.store so it
 *  survives a reload (no wake lost or doubled), and a direct send to an agent. register.tsx builds it from $. */
export type OrchHost = Host & {
  submitSoon: (text: string) => void
  wakeAck: { get: () => Promise<string>; set: (sig: string) => Promise<unknown> }
  send: (req: { to: { agentId: string }; text: string }) => Promise<unknown>
  /** budget mode (budget.ts): the project's budget, the latest rate-limit reading and the later queue */
  bud?: BudgetCells
}
export type BudgetCells = { budget: Cell<Budget | null>; reading: Cell<Reading>; later: Cell<LaterItem[]> }

export const AUTO_APPROVE_MS = 800

export const resetWake = (h: OrchHost) => h.wakeAck.set('')

/** /ship auto-approve: approve after a short timeout so the propose_plan result reaches the lead first. approvePlan
 *  re-checks that the plan is still proposed, so a user's reject or approve in the gap wins. */
export function scheduleAutoApprove(h: OrchHost) {
  h.clock.after(AUTO_APPROVE_MS, () => void approvePlan(h))
}

/** A steering note goes straight to the agent when the person has one; the lead (or no agent) gets a prompt. */
export async function steerAgent(h: OrchHost, p: { id: string; name: string; agentId?: string } | undefined, note: string) {
  if (p !== undefined && p.agentId !== undefined) {
    await h.send({ to: { agentId: p.agentId }, text: `Steering note from the user: ${note}` })
    return
  }
  h.submitSoon(p === undefined || p.id === 'head' ? note : `Steering note for ${p.name}: ${note}`)
}

// ---------- orchestrator: board helpers ----------

export async function setItem(h: Host, id: string, fn: (it: Item) => Item) {
  await h.st.board.set(b => (b === null ? b : { ...b, items: b.items.map(i => (i.id === id ? fn(i) : i)) }))
}

export async function removeItem(h: Host, id: string) {
  await h.st.board.set(b =>
    b === null
      ? b
      : { ...b, items: b.items.filter(i => i.id !== id).map(i => ({ ...i, deps: i.deps.filter(d => d !== id) })) },
  )
}

export async function approvePlan(h: OrchHost) {
  const b = await h.st.board.get()
  if (b === null || b.state !== 'proposed') return
  const check = validatePlan(b.items)
  if (check.errors.length > 0) {
    h.ui.toast(check.errors[0] ?? 'Plan has problems.')
    return
  }
  await h.st.board.set(x => (x === null ? x : { ...x, state: 'approved' as const }))
  // a pane press or the auto-approve timer: both already run in a fresh frame, so this submits at once
  void h.prompt.submit({ text: approvedText(b.goal, b.items), asUser: true })
}

export async function rejectPlan(h: OrchHost) {
  const b = await h.st.board.get()
  if (b === null) return
  await h.st.board.set(x => (x === null ? x : { ...x, state: 'rejected' as const }))
  await h.st.orchestrate.set(() => false)
  void h.prompt.submit({ text: 'I rejected the plan. Do not start any work. Ask me what to change.', asUser: true })
}

export async function endOrchestration(h: OrchHost) {
  await h.st.board.set(() => null)
  await h.st.orchestrate.set(() => false)
  await resetWake(h)
  await finishCurrentTask(h)
}

export async function startWorker(h: Host, id: string, tierOverride?: TierName): Promise<string> {
  const b = await h.st.board.get()
  const found = b?.items.find(i => i.id === id)
  if (!b || !found) return `${id}: no such item.`
  const it = tierOverride ? { ...found, tier: tierOverride } : found
  const longNotes = it.notes.length > HANDOFF_CAP
  let prompt = briefFor(b.goal, longNotes ? { ...it, notes: '' } : it, b.workdir, b.items.filter(d => it.deps.includes(d.id)))
  if (longNotes) prompt += `\n\nEarlier review notes to address: ${it.notes}`
  prompt += '\n\nFor visible work, open the page in a browser at viewport widths of 390 px and 1280 px. In HANDOFF checks, report the measured scrollWidth vs innerWidth and what you saw at each width. A visual check claim without this evidence counts as unchecked.'
  if (it.tier === 'codex' || it.tier === 'agy') {
    const pluginRoot = (h as { pluginRoot?: string }).pluginRoot ?? '.'
    const name = it.tier
    const Name = name === 'agy' ? 'Agy' : 'Codex'
    const script = `"${pluginRoot}/scripts/${name}.js"`
    const workdir = b.workdir ?? '.'
    const level = name === 'agy' ? ` --level ${agyLevel(it)}` : ''
    prompt += `

${Name} runner: node ${script} paths "${workdir}" "${it.id}"
` +
      `Write the brief to the returned briefFile under the OS temp directory. Then call node ${script} run "${workdir}" "<briefFile>"${level} --detach using that absolute path. ` +
      `Call node ${script} wait "<statusFile>" 540 using the absolute statusFile path printed by the launch. Set the Bash timeout to 600000 ms. ` +
      'Call wait repeatedly until the status is done or failed. Never hand off while the status is running. ' +
      `Then give the HANDOFF with ${Name}'s lastReport and exitCode. On failed, include '${name} unavailable' with the error in issues so the lead can redispatch on the next tier. ` +
      `If the launch fails before returning a statusFile, give the HANDOFF with '${name} unavailable' and the launch error.`
  }
  const out = await h.agent.spawn({
    prompt,
    description: `${it.id}: ${it.title}`.slice(0, 60),
    subagentType: `mission-control:worker-${it.tier}`,
    // the exact model of the tier, so a session-wide default cannot put a haiku item on opus
    ...(tierModel(it.tier) ? { model: tierModel(it.tier) } : {}),
    cwd: b.workdir,
  })
  if (out.deny !== undefined) return `${id}: could not start (${out.deny}).`
  const at = await h.clock.now()
  const agentId = out.agentId
  await setItem(h, id, x => ({
    ...x,
    status: 'doing',
    owner: agentId,
    ownerKind: 'agent',
    model: out.model,
    startedAt: x.startedAt ?? at,
    endedAt: undefined,
  }))
  return `${id}: started on ${it.tier}.`
}

// ---------- budget mode ----------

const LATER_NOTE = 'later: budget'

/** Dispatch under a budget. stop: nothing starts, the asked items go to the later queue (board status stays todo, note
 *  'later: budget') and the deny text carries the budget line. slow: opus items start on sonnet and it says so. */
export async function dispatchWithBudget(h: OrchHost, ids: string[], canStartFn: (items: Item[], id: string) => string | null): Promise<{ deny: string } | { lines: string[] }> {
  const bud = h.bud
  const b = bud ? await bud.budget.get() : null
  const reading = bud ? await bud.reading.get() : []
  const now = await h.clock.now()
  const p = b ? pace(b, reading, now) : 'ok'
  if (b && bud && p === 'stop') {
    const board = await h.st.board.get()
    const asked = ids.filter(id => board?.items.find(i => i.id === id)?.status === 'todo')
    let queue = await bud.later.get()
    for (const id of asked) queue = park(queue, id, 'budget', b, now)
    await bud.later.set(() => queue)
    for (const id of asked) await setItem(h, id, x => x.notes ? x : { ...x, notes: LATER_NOTE })
    return { deny: `Budget reached (${budgetLine(b, reading, undefined, undefined, now)}), so nothing is started now.${asked.length > 0 ? ` Parked for later: ${asked.join(', ')}; they stay todo and run when the windows reset.` : ''} Stop and wait.` }
  }
  const lines: string[] = []
  for (const id of ids) {
    const fresh = await h.st.board.get()
    const it = fresh?.items.find(i => i.id === id)
    const why = fresh === null ? 'no board.' : canStartFn(fresh.items, id)
    if (why !== null || !it) {
      lines.push(why ?? `${id}: no such item.`)
      continue
    }
    const tier = b ? ((tierFor(it.tier, p) ?? it.tier) as TierName) : it.tier
    const line = await startWorker(h, id, tier === it.tier ? undefined : tier)
    lines.push(tier === it.tier ? line : `${line} Budget is running slow: ${it.tier} item started on ${tier}.`)
  }
  return { lines }
}

/** A fresh rate-limit reading: keep it, roll the budget forward, and when every window an item waited on has reset
 *  wake the lead once with what can run again. */
export async function onMeasure(h: OrchHost, reading: Reading) {
  const bud = h.bud
  if (!bud) return
  await bud.reading.set(() => reading)
  const now = await h.clock.now()
  const cur = await bud.budget.get()
  if (!cur) return
  const b = observe(cur, reading, now)
  await bud.budget.set(() => b)
  const due = dueItems(await bud.later.get(), now)
  if (due.length === 0 || pace(b, reading, now) === 'stop') return
  await bud.later.set(q => unpark(q, due.map(d => d.id)))
  const names = due.map(d => (d.id.startsWith('later:') ? d.reason : d.id))
  for (const d of due) if (!d.id.startsWith('later:')) await setItem(h, d.id, x => (x.notes === LATER_NOTE ? { ...x, notes: '' } : x))
  const text = `Budget windows reset; later items runnable: ${names.join(', ')}`
  h.ui.toast(text)
  h.submitSoon(text)
}

/** A typed '/budget ...': returns the line to toast. */
export async function runBudgetCommand(h: OrchHost, args: string): Promise<string> {
  const bud = h.bud
  if (!bud) return 'Budget mode is not available here.'
  const now = await h.clock.now()
  const reading = await bud.reading.get()
  const cur = await bud.budget.get()
  if (args.trim() === '') {
    if (!cur) return 'No budget set. Try /budget 5h 30% week 10%.'
    return `Budget ${budgetLine(cur, reading, undefined, undefined, now)} (${pace(cur, reading, now)}).`
  }
  const p = parseBudget(args)
  if (p.kind === 'error') return `Budget: ${p.message}`
  if (p.kind === 'off') {
    await bud.budget.set(() => null)
    const queue = await bud.later.get()
    await bud.later.set(() => [])
    const board = await h.st.board.get()
    for (const q of queue) if (board?.items.some(i => i.id === q.id)) await setItem(h, q.id, x => (x.notes === LATER_NOTE ? { ...x, notes: '' } : x))
    return 'Budget off: no limit, the later queue is cleared.'
  }
  if (p.kind === 'later') {
    await bud.later.set(q => park(q, `later:${now}`, p.text, cur ?? undefined, now))
    return `Parked for later: ${p.text}`
  }
  const b = startBudget({ ...(p.fiveHour !== undefined ? { fiveHour: p.fiveHour } : {}), ...(p.week !== undefined ? { week: p.week } : {}) }, reading, now)
  await bud.budget.set(() => b)
  return `Budget set: ${budgetLine(b, reading, undefined, undefined, now)}.${reading.length === 0 ? ' No usage reading yet; counting from the first one.' : ''}`
}

/** The one line the lead gets about the budget, '' when none is set. */
export async function budgetProtocolLine(h: OrchHost): Promise<string> {
  const bud = h.bud
  const b = bud ? await bud.budget.get() : null
  if (!bud || !b) return ''
  const reading = await bud.reading.get()
  const now = await h.clock.now()
  const left = remainingPoints(b, reading, now)
  return `Budget: ${budgetLine(b, reading, undefined, undefined, now)}; ${Number.isFinite(left) ? left : 0} points left (pace ${pace(b, reading, now)}). Dispatch only what fits; the plugin parks the rest for later.`
}

/** /ship auto-approve under a budget: the pace must be ok and the estimate must fit the limit. No budget: as before. */
export async function budgetAllowsAuto(h: OrchHost, estimate: number, limitUsd: number | undefined): Promise<boolean> {
  const bud = h.bud
  const b = bud ? await bud.budget.get() : null
  if (!bud || !b) return true
  const now = await h.clock.now()
  if (pace(b, await bud.reading.get(), now) !== 'ok') return false
  return fits({ usd: estimate }, { usd: limitUsd })
}

/** Which run a turn belongs to: a /ship run by goal and start, else the board's plan by its creation time. */
export function runIdFor(b: Board | null, ship: (Pick<ShipRun, 'goal'> & { startedAt?: number }) | null | undefined): string {
  if (ship) return `ship:${ship.goal}@${ship.startedAt ?? 0}`
  return b ? `plan:${b.createdAt}` : ''
}


export async function maybeWake(h: OrchHost, include: (item: Item) => boolean = () => true) {
  const b = await h.st.board.get()
  if (b === null || b.state !== 'approved') return
  // each hand-off is reviewed as soon as it lands, while the other workers keep going
  const wake = reviewWake(b.items.filter(i => i.status !== 'review' || include(i)), await h.wakeAck.get())
  if (wake === null) return
  await h.wakeAck.set(wake.sig)
  h.submitSoon(wake.text)
}

export async function askReviewer(h: Host, id: string) {
  const b = await h.st.board.get()
  const it = b?.items.find(i => i.id === id)
  if (!b || !it) return
  const out = await h.agent.spawn({
    // the item, its hand-off and the diff of its files only, not the whole tree
    prompt: reviewBriefFor(it, b.workdir),
    description: `review ${it.id}`,
    subagentType: 'mission-control:reviewer',
    cwd: b.workdir,
  })
  if (out.deny !== undefined) {
    h.ui.toast(out.deny)
    return
  }
  const agentId = out.agentId
  await setItem(h, id, x => ({ ...x, reviewerAgent: agentId, reviewNotes: 'reviewing…' }))
}

export async function closeOutBoard(h: Host, b: Board) {
  const model = await h.session.model()
  const cur = await h.st.task.get()
  const s = estimateSavings(b.items, model, cur?.main ?? emptyTokens())
  const p = parallelism(b.items)
  const report = `Workers ${fmtUsd(s.workerActual)} (start-up ${fmtUsd(s.startup)}); the same tokens on ${model} would be ${fmtUsd(s.workerAtHarness)}, so tiering saved ${fmtUsd(Math.max(0, s.saved))}. Parallel: ${fmtDuration(p.sumMs)} of worker time ran in ${fmtDuration(p.wallMs)}, saved ${fmtDuration(p.savedMs)}. Harness ${fmtUsd(s.coord)} (planning, reviews and rework included). ${s.verdict} (estimates)`
  await h.st.board.set(x => (x === null ? x : { ...x, report }))
  await h.st.task.set(t =>
    t === null
      ? t
      : {
          ...t,
          orch: {
            items: b.items.length,
            saved: s.saved,
            coord: s.coord,
            verdict: s.verdict,
            workerUsd: s.workerActual,
            startupUsd: s.startup,
            sumMs: p.sumMs,
            wallMs: p.wallMs,
          },
        },
  )
  // a project that asks for Orchestrate (.mission-control.json) keeps it on for its next plan
  if (!(await projectKeepsOrchestrate(h))) await h.st.orchestrate.set(() => false)
}

export async function registerOrchestration(h: Host) {
  const guard = ['Agent', `${TOOL}propose_plan`, `${TOOL}dispatch`, `${TOOL}review`, `${TOOL}board_status`]
  const itemSchema = {
    type: 'object',
    properties: {
      id: { type: 'string' },
      title: { type: 'string' },
      goal: { type: 'string' },
      files: { type: 'array', items: { type: 'string' } },
      deps: { type: 'array', items: { type: 'string' } },
      tier: { type: 'string', enum: [...TIERS] },
      size: { type: 'string', enum: ['S', 'M', 'L'] },
      role: { type: 'string', enum: [...ROLES] },
      check: { type: 'string' },
    },
    required: ['id', 'title', 'goal', 'tier'],
  }
  await h.tool.register({
    name: 'propose_plan',
    description:
      `Mission Control: record a delegation plan for the user to approve (turns Orchestrate on). Items have id, title, goal, files, deps, tier (haiku, sonnet, opus, codex, agy or inline), a check, and optionally a role. Codex and agy (Antigravity CLI) are for raw coding. Use the first tier in the user's coding order (default codex, agy, claude) whose usage is ok; claude means sonnet. First run node "${(h as { pluginRoot?: string }).pluginRoot ?? '.'}/scripts/codex.js" usage and node "${(h as { pluginRoot?: string }).pluginRoot ?? '.'}/scripts/agy.js" usage (both work from any folder). Does not start any work.`,
    inputSchema: {
      type: 'object',
      properties: {
        goal: { type: 'string' },
        workdir: { type: 'string', description: 'Absolute path of the project folder every worker uses' },
        items: { type: 'array', items: itemSchema },
      },
      required: ['goal', 'workdir', 'items'],
    },
    isDeferred: true,
  })
  await h.tool.register({
    name: 'dispatch',
    description:
      'Mission Control orchestrate mode only, after the user approved the plan. Start workers for the given item ids in parallel (max 4). Returns at once; the plugin messages you when workers finish.',
    inputSchema: { type: 'object', properties: { ids: { type: 'array', items: { type: 'string' } } }, required: ['ids'] },
    isDeferred: true,
  })
  await h.tool.register({
    name: 'review',
    description:
      'Mission Control orchestrate mode only. Give a verdict for one or more items: accept, rework (with notes) or escalate (to a stronger tier). For a codex unavailable or agy unavailable handoff, escalate to the next tier in the coding order (ending at sonnet) and dispatch again. Accept also closes inline items you did yourself.',
    inputSchema: {
      type: 'object',
      properties: {
        reviews: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              id: { type: 'string' },
              verdict: { type: 'string', enum: ['accept', 'rework', 'escalate'] },
              notes: { type: 'string' },
            },
            required: ['id', 'verdict'],
          },
        },
      },
      required: ['reviews'],
    },
    isDeferred: true,
  })
  await h.tool.register({ ...memoToolSpec, isDeferred: true } as never)
  await h.tool.register({
    name: 'ship_checks',
    description: 'Mission Control /ship only. After the last item is accepted, run the project checks once on the merged result and report them here: ok true/false and a one-line summary. Moves the run from integrate to done (or integrate-failed).',
    inputSchema: { type: 'object', properties: { ok: { type: 'boolean' }, summary: { type: 'string' } }, required: ['ok', 'summary'] },
    isDeferred: true,
  })
  await h.tool.register({
    name: 'ship_start',
    description: 'Mission Control /ship only. Call it first, with the /ship arguments exactly as given (for example "$3 a landing page"). Records the run and turns Orchestrate on if that has not happened yet; a run already recorded is kept.',
    inputSchema: { type: 'object', properties: { args: { type: 'string' } }, required: ['args'] },
    isDeferred: true,
  })
  await h.tool.register({
    name: 'board_status',
    description: 'Mission Control orchestrate mode only. Show the current board: every item with its tier and status.',
    inputSchema: { type: 'object', properties: {} },
    isDeferred: true,
  })

  for (const tier of ['haiku', 'sonnet', 'opus'] as const) {
    await h.agent.register({
      name: `worker-${tier}`,
      description: `Mission Control ${tier} worker. Started only by the plugin.`,
      prompt: WORKER_PROMPT,
      model: tier,
      maxTurns: tier === 'haiku' ? 30 : 40,
      disallowedTools: guard,
      omitClaudeMd: true,
    })
  }
  for (const [name, prompt, label] of [['codex', CODEX_RUNNER_PROMPT, 'Codex'], ['agy', AGY_RUNNER_PROMPT, 'Antigravity (agy)']] as const) {
    await h.agent.register({
      name: `worker-${name}`,
      description: `Mission Control ${label} CLI runner. Started only by the plugin.`,
      prompt,
      model: 'haiku',
      maxTurns: 20,
      disallowedTools: guard,
      omitClaudeMd: true,
    })
  }
  await h.agent.register({
    name: 'reviewer',
    description: 'Mission Control clean-context reviewer. Started only by the plugin.',
    prompt: REVIEWER_PROMPT,
    model: 'sonnet',
    maxTurns: 15,
    disallowedTools: guard,
    omitClaudeMd: true,
  })
}

/** Who ran a turn, from the board: no agentId is the lead; an item's owner is its worker, its reviewerAgent its reviewer. */
export function agentTagFor(b: Board | null, agentId: string | undefined, types?: Readonly<Record<string, string>>): AgentTag {
  if (agentId === undefined) return { kind: 'lead', id: '' }
  const w = b?.items.find(i => i.owner === agentId)
  if (w) return { kind: 'worker', id: w.id, ...(w.role ? { role: w.role } : {}) }
  const r = b?.items.find(i => i.reviewerAgent === agentId)
  if (r) return { kind: 'reviewer', id: r.id }
  const type = types?.[agentId]
  if (type) return { kind: 'role', id: type.replace(/^mission-control:/, '') }
  return { kind: 'other', id: agentId }
}

/** The usage log as a file in the home folder, outside every mod folder. */
export async function fileUsageSink(h: Host): Promise<UsageSink> {
  const path = `${await homeOf(h)}/.claude/boards/usage-log.json`
  return {
    read: async () => {
      try {
        return JSON.parse(String(await h.fs.read(path))) as UsageLog
      } catch {
        return emptyUsageLog()
      }
    },
    write: log => h.fs.write(path, JSON.stringify(log)),
  }
}

/** Call from the turn.complete hook: books the turn's tokens and cost under its agent and /ship phase. Never throws. */
export async function recordTurnUsage(h: OrchHost, e: { agentId?: string; usage?: TurnUsageIn }, shipPhase?: string, sink?: UsageSink, ship?: (Pick<ShipRun, 'goal'> & { startedAt?: number }) | null) {
  if (!e.usage) return
  try {
    const b = await h.st.board.get()
    const types = Object.fromEntries(((await h.st.agents?.get().catch(() => [])) ?? []).map(a => [a.id, a.type]))
    const tag = agentTagFor(b, e.agentId, types)
    const role = b?.items.find(i => i.owner === e.agentId)?.role
    const s = sink ?? (await fileUsageSink(h))
    const setAt = (await h.bud?.budget.get())?.setAt
    const meta = { at: await h.clock.now(), runId: runIdFor(b, ship), ...(setAt !== undefined ? { budgetSetAt: setAt } : {}) }
    await s.write(recordTurn(await s.read(), tag, phaseOf(shipPhase, role), e.usage, meta))
  } catch {
    // the log is a nicety; never block a turn
  }
}
