
import type { Board, Item } from '../types'
import { NO_AI_CREDIT, ROLES, TIERS, approvedText, briefFor, reviewBriefFor, tierModel, estimateSavings, parallelism, validatePlan, reviewWake } from './board'
import { emptyTokens, fmtDuration, fmtUsd } from './lib'
import { type Host, finishCurrentTask, homeOf } from './shared'
import { type AgentTag, type TurnUsageIn, type UsageLog, type UsageSink, emptyUsageLog, phaseOf, recordTurn } from './usage'

export const TOOL = 'mcp__mission-control__'
export const WORKER_PROMPT =
  'You are a focused worker for Mission Control. Do exactly the item in your brief, nothing more. Keep tool output short, avoid re-reading files you do not need, and never spawn other agents. ' +
  NO_AI_CREDIT +
  ' Finish with the HANDOFF block the brief asks for, kept under 120 words.'
export const REVIEWER_PROMPT =
  'You are a clean-context reviewer. You get an item goal, its acceptance check and the worker handoff. Verify by evidence: read the changed files or diff, run the acceptance check if it is cheap. Reply with "VERDICT: accept" or "VERDICT: rework" and at most 80 words of reasons. Do not fix anything yourself. ' + NO_AI_CREDIT
/** What orch.ts needs beyond Host: a prompt that waits for a fresh frame (submitSoon), the wake ack kept in $.store so it
 *  survives a reload (no wake lost or doubled), and a direct send to an agent. register.tsx builds it from $. */
export type OrchHost = Host & {
  submitSoon: (text: string) => void
  wakeAck: { get: () => Promise<string>; set: (sig: string) => Promise<unknown> }
  send: (req: { to: { agentId: string }; text: string }) => Promise<unknown>
}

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

export async function startWorker(h: Host, id: string): Promise<string> {
  const b = await h.st.board.get()
  const it = b?.items.find(i => i.id === id)
  if (!b || !it) return `${id}: no such item.`
  const out = await h.agent.spawn({
    prompt: briefFor(b.goal, it, b.workdir, b.items.filter(d => it.deps.includes(d.id))),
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

export async function maybeWake(h: OrchHost) {
  const b = await h.st.board.get()
  if (b === null || b.state !== 'approved') return
  // each hand-off is reviewed as soon as it lands, while the other workers keep going
  const wake = reviewWake(b.items, await h.wakeAck.get())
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
  await h.st.orchestrate.set(() => false)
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
      'Mission Control orchestrate mode only. Record a delegation plan for the user to approve. Items have id, title, goal, files, deps, tier (haiku, sonnet, opus or inline), a check, and optionally a role. Does not start any work.',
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
      'Mission Control orchestrate mode only. Give a verdict for one or more items: accept, rework (with notes) or escalate (to a stronger tier). Accept also closes inline items you did yourself.',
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
export function agentTagFor(b: Board | null, agentId: string | undefined): AgentTag {
  if (agentId === undefined) return { kind: 'lead', id: '' }
  const w = b?.items.find(i => i.owner === agentId)
  if (w) return { kind: 'worker', id: w.id, ...(w.role ? { role: w.role } : {}) }
  const r = b?.items.find(i => i.reviewerAgent === agentId)
  if (r) return { kind: 'reviewer', id: r.id }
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
export async function recordTurnUsage(h: Host, e: { agentId?: string; usage?: TurnUsageIn }, shipPhase?: string, sink?: UsageSink) {
  if (!e.usage) return
  try {
    const b = await h.st.board.get()
    const tag = agentTagFor(b, e.agentId)
    const role = b?.items.find(i => i.owner === e.agentId)?.role
    const s = sink ?? (await fileUsageSink(h))
    await s.write(recordTurn(await s.read(), tag, phaseOf(shipPhase, role), e.usage))
  } catch {
    // the log is a nicety; never block a turn
  }
}
