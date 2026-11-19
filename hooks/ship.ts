import type { Item, TierName } from './board'
import { fmtUsd } from './lib'

/** /ship <goal>: one command that drives the existing orchestrate flow (propose_plan, dispatch, per-hand-off review). */
export type ShipPhase = 'scout' | 'plan' | 'approve' | 'build' | 'review' | 'integrate' | 'report' | 'done' | 'stopped'

export type ShipEvent =
  | 'scouted' // the scout briefs are back
  | 'planned' // the lead called propose_plan
  | 'approved' // the user (or the auto-approve limit) accepted the plan
  | 'rejected' // the user sent the plan back
  | 'built' // every item has handed off
  | 'accepted' // review passed on every item
  | 'rework' // review sent something back to a worker
  | 'integrated' // work merged and the checks pass
  | 'reported' // the report has been shown
  | 'stop' // the user stopped it, or the circuit breaker tripped

export type ShipState = { goal: string; phase: ShipPhase }

export const SHIP_ORDER: readonly ShipPhase[] = ['scout', 'plan', 'approve', 'build', 'review', 'integrate', 'report']

const NEXT: Record<ShipPhase, Partial<Record<ShipEvent, ShipPhase>>> = {
  scout: { scouted: 'plan' },
  plan: { planned: 'approve' },
  approve: { approved: 'build', rejected: 'plan' },
  build: { built: 'review' },
  review: { accepted: 'integrate', rework: 'build' },
  integrate: { integrated: 'report' },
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

export const startShip = (goal: string): ShipState => ({ goal: goal.trim(), phase: 'scout' })

/** Pull the goal out of '/ship <goal>'. */
export const parseShip = (text: string): string | undefined => {
  const m = /^\s*\/ship\b\s*([\s\S]*)$/.exec(text)
  const goal = m?.[1]?.trim()
  return goal ? goal : undefined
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

/** 2-3 short haiku research briefs. Each answers in 150 words or fewer. */
export function scoutBriefs(goal: string): { id: string; tier: TierName; brief: string }[] {
  const tail = 'Answer in 150 words or fewer. Read only, change nothing.'
  return [
    { id: 'scout-options', tier: 'haiku', brief: `Goal: ${goal}\nList the 2-3 realistic ways to do this in this project and which fits best. ${tail}` },
    { id: 'scout-risks', tier: 'haiku', brief: `Goal: ${goal}\nName the main risks, edge cases and things that could break. ${tail}` },
    { id: 'scout-files', tier: 'haiku', brief: `Goal: ${goal}\nList the files and folders likely to be touched, one line each on why. ${tail}` },
  ]
}

/** The text that asks the lead to plan from the scout notes. */
export function planPrompt(goal: string, scoutNotes: readonly string[]): string {
  const notes = scoutNotes.map(n => n.trim()).filter(Boolean)
  return [
    `Goal: ${goal}`,
    notes.length ? `Scout notes:\n${notes.map((n, i) => `${i + 1}. ${n}`).join('\n')}` : 'No scout notes came back; read the code yourself where needed.',
    'Now call mcp__mission-control__propose_plan with a goal and items. Use few, larger, independent items with exact files so they do not clash. Pick the cheapest tier that fits each (haiku for reading and mechanical edits, sonnet for normal work, opus only for hard design or debugging), and a size S, M or L. Then stop and wait for approval.',
  ].join('\n\n')
}

/**
 * Rough USD per item by tier and size S/M/L. Assumes a worker run of about 60K, 150K and 400K tokens
 * on a typical mix; these are planning numbers, not prices. Inline work is done by the lead and costs nothing extra.
 */
export const USD_PER_ITEM: Record<TierName, Record<'S' | 'M' | 'L', number>> = {
  haiku: { S: 0.02, M: 0.05, L: 0.12 },
  sonnet: { S: 0.15, M: 0.4, L: 1 },
  opus: { S: 0.4, M: 1, L: 2.5 },
  inline: { S: 0, M: 0, L: 0 },
}

export const estimateUsd = (items: readonly Pick<Item, 'tier' | 'size'>[]): number =>
  items.reduce((sum, i) => sum + (USD_PER_ITEM[i.tier]?.[i.size] ?? USD_PER_ITEM.sonnet.M), 0)

/** True only when the user set a limit and the estimate is under it. */
export const autoApprove = (limitUsd: number | undefined, estimate: number): boolean =>
  limitUsd !== undefined && Number.isFinite(limitUsd) && limitUsd > 0 && estimate < limitUsd

/** The closing report: what shipped, what it cost against the estimate, and what is left. */
export function shipReport(goal: string, items: readonly Item[], opts: { estimate?: number; actualUsd?: number } = {}): string {
  const done = items.filter(i => i.status === 'done')
  const open = items.filter(i => i.status !== 'done')
  const lines = [`Shipped: ${goal}`, `${done.length} of ${items.length} items done.`]
  for (const i of done) lines.push(`- ${i.id} (${i.tier}): ${i.handoff?.summary ?? i.title}`)
  if (open.length) lines.push(`Left open: ${open.map(i => `${i.id} (${i.status})`).join(', ')}`)
  const cost = [
    opts.actualUsd !== undefined ? `spent ${fmtUsd(opts.actualUsd)}` : '',
    opts.estimate !== undefined ? `estimated ${fmtUsd(opts.estimate)}` : '',
  ].filter(Boolean)
  if (cost.length) lines.push(`Cost: ${cost.join(', ')}.`)
  return lines.join('\n')
}
