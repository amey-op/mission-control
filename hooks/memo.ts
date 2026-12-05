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

/** Result of routing one memo: the new list, plus a send when the target role has a live agent. */
export type MemoRoute = { memos: Memo[]; send?: { to: { agentId: string }; text: string } }

/** Store a memo and, when its target role has a live agent id, build the send for it. */
export function routeMemo(memos: readonly Memo[], memo: Memo, ids: Readonly<Record<string, string>>): MemoRoute {
  const next = addMemo(memos, memo)
  const text = memo.text.trim()
  if (!text) return { memos: next }
  const to = memo.to.toLowerCase()
  const agentId = Object.entries(ids).find(([role]) => role.toLowerCase() === to)?.[1]
  if (!agentId) return { memos: next }
  return { memos: next, send: { to: { agentId }, text: `Memo from ${memo.from || 'a teammate'}: ${text}` } }
}

/** Tool spec for the deferred `memo` tool; the lead registers it. */
export const memoToolSpec = {
  name: 'memo',
  description: 'Leave a short memo for a teammate role (for example reviewer or builder) or for the lead. It is stored and delivered if that role has a live agent.',
  inputSchema: {
    type: 'object',
    properties: {
      to: { type: 'string', description: 'Role name, or "lead"' },
      text: { type: 'string', description: 'The memo, one or two sentences' },
    },
    required: ['to', 'text'],
  },
} as const
