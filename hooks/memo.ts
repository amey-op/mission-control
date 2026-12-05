/** Memos between roles and the lead. Pure: the caller owns the list. */
export type Memo = { from: string; to: string; text: string; at: number }

export const MEMO_CAP = 200

/** Append a memo, keeping only the last MEMO_CAP. Empty text is ignored. */
export function addMemo(memos: readonly Memo[], memo: Memo): Memo[] {
  const text = memo.text.trim()
  if (!text) return [...memos]
  return [...memos, { ...memo, text }].slice(-MEMO_CAP)
}

const LINE = /^\s*MEMO\s+to\s+([A-Za-z][\w-]*)\s*:\s*(.+?)\s*$/i

/** Fallback: pull 'MEMO to <role>: ...' lines out of agent output. */
export function parseMemoLines(text: string, from = '', at = 0): Memo[] {
  const out: Memo[] = []
  for (const line of text.split(/\r?\n/)) {
    const m = LINE.exec(line)
    if (m) out.push({ from, to: m[1]!.toLowerCase(), text: m[2]!, at })
  }
  return out
}

/** Memos addressed to a role, oldest first. */
export const memosFor = (memos: readonly Memo[], role: string): Memo[] => {
  const r = role.toLowerCase()
  return memos.filter(m => m.to.toLowerCase() === r)
}
