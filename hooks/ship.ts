import type { Item, TierName } from './board'
import { fmtUsd } from './lib'
import type { RunSummary } from './usage'

/** /ship <goal>: one command that drives the existing orchestrate flow (propose_plan, dispatch, per-hand-off review). */
export type ShipPhase = 'scout' | 'pick' | 'plan' | 'approve' | 'build' | 'review' | 'integrate' | 'integrate-failed' | 'report' | 'done' | 'stopped'

export type ShipEvent =
  | 'scouted' // the scout briefs are back
  | 'picked' // the user chose a direction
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

type ShipState = { goal: string; phase: ShipPhase }

const NEXT: Record<ShipPhase, Partial<Record<ShipEvent, ShipPhase>>> = {
  scout: { scouted: 'pick' },
  pick: { picked: 'plan' },
  plan: { approved: 'build' },
  // Compatibility for in-flight runs whose approval is already recorded as a phase.
  approve: { approved: 'build', rejected: 'plan' },
  build: { built: 'review' },
  review: { accepted: 'integrate', rework: 'build' },
  integrate: { integrated: 'report', 'integrate-failed': 'integrate-failed' },
  'integrate-failed': { integrated: 'report', accepted: 'integrate', rework: 'build' },
  report: { reported: 'done' },
  done: {},
  stopped: {},
}

/** Advance the phase. The object overload supports existing callers while they move to the phase-only API. */
export function nextPhase(phase: ShipPhase, event: ShipEvent): ShipPhase
export function nextPhase(state: ShipState, event: ShipEvent): ShipState
export function nextPhase(state: ShipPhase | ShipState, event: ShipEvent): ShipPhase | ShipState {
  const current = typeof state === 'string' ? state : state.phase
  const phase = event === 'stop' ? 'stopped' : NEXT[current]?.[event] ?? current
  if (typeof state === 'string') return phase
  return phase === current ? state : { ...state, phase }
}

/** Dispatch is refused once the run is stopped. */
export const dispatchDenied = (state: ShipState | null | undefined): string | undefined =>
  state?.phase === 'stopped' ? 'Mission Control /ship was stopped: no new work may be dispatched.' : undefined

/** The part of the engine /ship stop needs: message one agent. */
type ShipStopEngine = { send: (req: { to: { agentId: string }; text: string }) => Promise<unknown> }

const STOP_TEXT = 'Mission Control: /ship was stopped by the user. Stop now, make no more changes, and reply with a HANDOFF block saying what is done and what is not.'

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
const USD_PER_ITEM: Record<TierName, Record<'S' | 'M' | 'L', number>> = {
  // measured at G1 (2026-12-05): a sonnet M build $1.65, a sonnet S polish with one rework $1.46
  haiku: { S: 0.1, M: 0.25, L: 0.5 },
  sonnet: { S: 0.8, M: 1.6, L: 3 },
  opus: { S: 1.5, M: 3, L: 6 },
  codex: { S: 0.05, M: 0.1, L: 0.2 }, // Claude runner only
  agy: { S: 0.05, M: 0.1, L: 0.2 }, // Claude runner only
  inline: { S: 0, M: 0, L: 0 },
}

/** The lead chat's own share of a run: planning, waking for each hand-off, reviews, scout and critic.
 *  Measured 2026-12-07 on /mc-ship habits (2 items, codex build + sonnet polish, both reworked once):
 *  $9.51 total, of which the lead $7.81 and scout/critic/explore $0.25; the workers alone were $1.45. */
export const LEAD_BASE_USD = 4
export const LEAD_PER_ITEM_USD = 1.75

/** A run's estimate: the workers by tier and size, plus the lead's share unless `lead` is false. */
export const estimateUsd = (items: readonly Pick<Item, 'tier' | 'size'>[], opts: { lead?: boolean } = {}): number => {
  const workers = items.reduce((sum, i) => sum + (USD_PER_ITEM[i.tier]?.[i.size] ?? USD_PER_ITEM.sonnet.M), 0)
  if (opts.lead === false || items.length === 0) return workers
  return workers + LEAD_BASE_USD + LEAD_PER_ITEM_USD * items.length
}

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
