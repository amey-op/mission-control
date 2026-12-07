// Break room one-liners. Picked deterministically so a person keeps their line.
export const QUIPS: string[] = [
  'my mug needs a mug',
  'the stapler has seniority',
  'put it on the sideways list',
  'this chair has opinions',
  'the kettle outranks us',
  'no news from the fern',
  'I filed the filing tray',
  'somebody alphabetized the tea',
  'the good pen is on leave',
  'the clock is taking its time',
  'the desk lamp looks busy',
  'this drawer opens on Tuesdays',
]

function hash(s: string): number {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619)
  return h >>> 0
}

/** The quip for this person; `n` steps on to the next ones. */
export function quipFor(personId: string, n = 0): string {
  return QUIPS[(hash(personId) + Math.max(0, Math.floor(n))) % QUIPS.length] as string
}

/** Short lines for the coffee corner, short enough for a bubble by the right wall. */
export const CHAT_LINES: string[] = [
  'mug audit?',
  'the good mug?',
  'bean forecast?',
  'kettle quorum',
  'spoon missing',
  'cup of quiet?',
  'decaf alibi',
  'tiny refill?',
  'mug on loan',
  'first sip wins',
]

/** The coffee-corner line for this person; `n` steps on to the next ones. */
export function chatFor(personId: string, n = 0): string {
  return CHAT_LINES[(hash(personId) + Math.max(0, Math.floor(n))) % CHAT_LINES.length] as string
}
