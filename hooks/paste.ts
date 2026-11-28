import type { Item } from './board'

/** The prompt without its <pasted_content> blocks: what the person wrote themself. Intent checks run on this, so a
 *  pasted report that mentions a URL and a click does not turn browse mode on. */
export const withoutPastes = (text: string): string =>
  text.replace(/<pasted_content\b[^>]*>[\s\S]*?<\/pasted_content\b[^>]*>/g, '').trim()

const WAKE_HEAD = 'Mission Control: new handoffs to review:'

/** A review wake that arrives after the lead already reviewed every item it names (the wake waits in the queue while
 *  the lead's turn runs, and that turn often reviews the hand-off itself). Such a prompt is dropped. */
export function isStaleWake(text: string, items: readonly Pick<Item, 'id' | 'status'>[]): boolean {
  if (!text.startsWith(WAKE_HEAD)) return false
  const ids = text
    .split('\n')
    .slice(1)
    .map(l => /^(\S+) \((?:haiku|sonnet|opus|inline)\):/.exec(l)?.[1])
    .filter((id): id is string => id !== undefined)
  return ids.length > 0 && ids.every(id => items.find(i => i.id === id)?.status !== 'review')
}
