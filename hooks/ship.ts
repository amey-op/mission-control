import type { Item, TierName } from './board'
import { fmtUsd } from './lib'
import type { RunSummary } from './usage'

/** /ship <goal>: one command that drives the existing orchestrate flow (propose_plan, dispatch, per-hand-off review). */
export type ShipPhase = 'scout' | 'plan' | 'approve' | 'build' | 'review' | 'integrate' | 'integrate-failed' | 'report' | 'done' | 'stopped'

export type ShipEvent =
  | 'scouted' // the scout briefs are back
  | 'planned' // the lead called propose_plan
  | 'approved' // the user (or the auto-approve limit) accepted the plan
  | 'rejected' // the user sent the plan back
  | 'built' // every item has handed off
  | 'accepted' // review passed on every item
  | 'rework' // review sent something back to a worker
  | 'integrated' // work merged and the checks pass
  | 'integrate-failed' // the integrate check failed
  | 'reported' // the report has been shown
  | 'stop' // the user stopped it, or the circuit breaker tripped

export type ShipState = { goal: string; phase: ShipPhase }

const NEXT: Record<ShipPhase, Partial<Record<ShipEvent, ShipPhase>>> = {
  scout: { scouted: 'plan' },
  plan: { planned: 'approve' },
  approve: { approved: 'build', rejected: 'plan' },
  build: { built: 'review' },
  review: { accepted: 'integrate', rework: 'build' },
  integrate: { integrated: 'report', 'integrate-failed': 'integrate-failed' },
  'integrate-failed': { accepted: 'integrate', rework: 'build' },
  report: { reported: 'done' },
  done: {},
  stopped: {},
}

/** The phase after an event. 'stop' ends any live phase; an event that does not fit the phase changes nothing. */
export function nextPhase(state: ShipState, event: ShipEvent): ShipState {
  if (state.phase === 'done' || state.phase === 'stopped') return state
  const phase = event === 'stop' ? 'stopped' : NEXT[state.phase][event]
  return phase ? { ...state, phase } : state
}

/** The integrate check's verdict as an event: only a pass lets the run reach report and done. */
export const integrateEvent = (ok: boolean): ShipEvent => (ok ? 'integrated' : 'integrate-failed')

/** Dispatch is refused once the run is stopped. */
export const dispatchDenied = (state: ShipState | null | undefined): string | undefined =>
  state?.phase === 'stopped' ? 'Mission Control /ship was stopped: no new work may be dispatched.' : undefined

/** The part of the engine /ship stop needs: message one agent. */
export type ShipStopEngine = { send: (req: { to: { agentId: string }; text: string }) => Promise<unknown> }

export const STOP_TEXT = 'Mission Control: /ship was stopped by the user. Stop now, make no more changes, and reply with a HANDOFF block saying what is done and what is not.'

/** /ship stop: the stopped state, plus a stop message to every running worker (a failed send does not block the rest). */
export async function stopShip(
  state: ShipState,
  workers: readonly Pick<Item, 'status' | 'owner' | 'ownerKind'>[],
  engine: ShipStopEngine,
): Promise<{ state: ShipState; notified: string[] }> {
  const ids = [...new Set(workers.filter(w => w.status === 'doing' && w.ownerKind === 'agent' && w.owner).map(w => w.owner as string))]
  const notified: string[] = []
  for (const id of ids) {
    try {
      await engine.send({ to: { agentId: id }, text: STOP_TEXT })
      notified.push(id)
    } catch {
      // keep going: the dispatch denial still holds
    }
  }
  return { state: nextPhase(state, 'stop'), notified }
}

export const startShip = (goal: string): ShipState => ({ goal: goal.trim(), phase: 'scout' })

/** A typed '/ship ...' the engine did not resolve: a plugin's markdown command answers only to its full name
 *  (/mission-control:ship), so a bare /ship reaches prompt.submit as plain text. Returns the arguments, '' for none. */
export const typedShip = (text: string): string | undefined => {
  const m = /^\s*\/(?:mission-control:)?ship(?:\s+([\s\S]*))?$/.exec(text)
  return m ? (m[1] ?? '').trim() : undefined
}

/** What the model gets instead of an unresolved /ship: run the command's own steps through the Skill tool. */
export const shipSkillText = (args: string): string =>
  `Run Mission Control /ship now: call the Skill tool with skill "mission-control:ship" and args ${JSON.stringify(args)}, then follow its steps.`

/**
 * Rough USD per item by tier and size S/M/L. Assumes a worker run of about 60K, 150K and 400K tokens
 * on a typical mix; these are planning numbers, not prices. Inline work is done by the lead and costs nothing extra.
 */
export const USD_PER_ITEM: Record<TierName, Record<'S' | 'M' | 'L', number>> = {
  // measured at G1 (2026-12-05): a sonnet M build $1.65, a sonnet S polish with one rework $1.46
  haiku: { S: 0.1, M: 0.25, L: 0.5 },
  sonnet: { S: 0.8, M: 1.6, L: 3 },
  opus: { S: 1.5, M: 3, L: 6 },
  inline: { S: 0, M: 0, L: 0 },
}

export const estimateUsd = (items: readonly Pick<Item, 'tier' | 'size'>[]): number =>
  items.reduce((sum, i) => sum + (USD_PER_ITEM[i.tier]?.[i.size] ?? USD_PER_ITEM.sonnet.M), 0)

/** True only when the user set a limit and the estimate is under it. */
export const autoApprove = (limitUsd: number | undefined, estimate: number): boolean =>
  limitUsd !== undefined && Number.isFinite(limitUsd) && limitUsd > 0 && estimate < limitUsd

/** The closing report: what shipped, what it cost against the estimate, and what is left. */
export function shipReport(goal: string, items: readonly Item[], opts: { estimate?: number; actualUsd?: number; actual?: RunSummary } = {}): string {
  const done = items.filter(i => i.status === 'done')
  const open = items.filter(i => i.status !== 'done')
  const lines = [`Shipped: ${goal}`, `${done.length} of ${items.length} items done.`]
  for (const i of done) lines.push(`- ${i.id} (${i.tier}): ${i.handoff?.summary ?? i.title}`)
  if (open.length) lines.push(`Left open: ${open.map(i => `${i.id} (${i.status})`).join(', ')}`)
  if (opts.actual) {
    lines.push(`Cost: ${opts.estimate !== undefined ? `estimated ${fmtUsd(opts.estimate)}, ` : ''}actual ${fmtUsd(opts.actual.usd)}.`)
    const top = Object.entries(opts.actual.byAgent)
      .sort((a, b) => b[1].usd - a[1].usd || (a[0] < b[0] ? -1 : 1))
      .slice(0, 3)
    if (top.length) lines.push(`Top agents by cost: ${top.map(([k, e]) => `${k} ${fmtUsd(e.usd)}`).join(', ')}.`)
    return lines.join('\n')
  }
  const cost = [
    opts.actualUsd !== undefined ? `spent ${fmtUsd(opts.actualUsd)}` : '',
    opts.estimate !== undefined ? `estimated ${fmtUsd(opts.estimate)}` : '',
  ].filter(Boolean)
  if (cost.length) lines.push(`Cost: ${cost.join(', ')}.`)
  return lines.join('\n')
}
