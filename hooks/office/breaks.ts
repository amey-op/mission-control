// Break stations: who sits or stands where when they are not working. Pure and deterministic.
import { STATIONS } from './map'

/** Break station ids in preference order: the two chairs beside the table, then the standing spot break.watch. */
export const BREAK_IDS: string[] = STATIONS.filter(s => s.kind === 'break').map(s => s.id)

function hash(s: string): number {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619)
  return h >>> 0
}

/** A free break station for this person (their hash picks where the search starts, so it is stable),
 *  or null when every station is taken. `taken` holds station ids. */
export function breakSeatFor(personId: string, taken: Iterable<string> = []): string | null {
  const used = new Set(taken)
  const n = BREAK_IDS.length
  const start = hash(personId) % n
  for (let i = 0; i < n; i++) {
    const id = BREAK_IDS[(start + i) % n] as string
    if (!used.has(id)) return id
  }
  return null
}
