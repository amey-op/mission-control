/** Pure helpers for closing a /ship run. */
import type { ShipEvent } from './ship'

export type Checks = { ok: boolean; summary: string }

/** Parse the lead's 'CHECKS pass|fail: ...' report. The last such line wins; none counts as a fail. */
export function checksResult(text: string): Checks {
  let found: Checks | null = null
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*CHECKS\s+(pass|fail)\b\s*:?\s*(.*?)\s*$/i.exec(line)
    if (m) found = { ok: m[1]!.toLowerCase() === 'pass', summary: m[2]! }
  }
  return found ?? { ok: false, summary: 'no CHECKS line in the report' }
}

export const finishEvent = (ok: boolean): ShipEvent => (ok ? 'integrated' : 'integrate-failed')

/** 'review' when any item is in review, else 'build'. */
export const reviewPhase = (items: readonly { status: string }[]): 'review' | 'build' =>
  items.some(i => i.status === 'review') ? 'review' : 'build'

/** Auto-approve only when the estimate fits the dollar limit and, if a budget is set, the points left. */
export function pointsAutoApprove(
  estimateUsd: number,
  usdLimit: number,
  remainingPoints: number | null | undefined,
  estPoints: number,
): boolean {
  if (!(estimateUsd <= usdLimit)) return false
  if (remainingPoints == null) return true
  return estPoints <= remainingPoints
}
