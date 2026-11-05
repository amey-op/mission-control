// Break room one-liners, Severance-flavoured. Picked deterministically so a person keeps their line.
export const QUIPS: string[] = [
  'waffle party when?',
  'the work is mysterious and important',
  'praise Kier',
  'my outie owes me',
  'a finger trap for the soul',
  'is it a melon bar day?',
  'refine, refine, refine',
  'the numbers feel scary',
  'just a little more coffee',
  'I was told to smile',
  'what is in the other room?',
  'Kier would approve',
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
  'more coffee?',
  'praise Kier',
  'melon bar day?',
  'waffle party!',
  'how is MDR?',
  'nice tie',
  'the numbers...',
  'seen Milchick?',
  'just one cup',
  'Kier be with us',
]

/** The coffee-corner line for this person; `n` steps on to the next ones. */
export function chatFor(personId: string, n = 0): string {
  return CHAT_LINES[(hash(personId) + Math.max(0, Math.floor(n))) % CHAT_LINES.length] as string
}
