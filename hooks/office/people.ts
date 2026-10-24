import type { AgentRow, Item, Role } from '../../types'

export type Activity = 'search' | 'web' | 'bash' | 'edit' | 'read' | 'idle'

export type Person = {
  /** stable: 'head', 'agent:<agentId>' or 'review:<agentId>' */
  id: string
  name: string
  role: Role
  activity: Activity
  /** id of the board item this person holds */
  itemId?: string
  /** the subagent behind this person (absent for the harness) */
  agentId?: string
}

/** One tool call seen in the session; calls without agentId come from the main chat. */
export type ToolCall = { tool: string; agentId?: string }

export const CHARACTERS: Record<Role, string> = {
  head: 'Harmony Cobel',
  manager: 'Seth Milchick',
  builder: 'Mark S.',
  researcher: 'Irving B.',
  marketer: 'Dylan G.',
  designer: 'Burt G.',
  writer: 'Helly R.',
  analyst: 'Petey K.',
  reviewer: 'Ms. Casey',
}

const SEARCH = new Set(['grep', 'glob', 'toolsearch', 'searchplugins'])
const EDIT = new Set(['edit', 'write', 'notebookedit', 'multiedit'])
const BASH = new Set(['bash', 'powershell'])

export function activityOf(tool: string | undefined): Activity {
  if (!tool) return 'idle'
  const t = tool.toLowerCase()
  if (BASH.has(t)) return 'bash'
  if (EDIT.has(t)) return 'edit'
  if (t === 'read') return 'read'
  if (SEARCH.has(t)) return 'search'
  if (t === 'webfetch' || t === 'websearch' || t.includes('browser') || t.includes('chrome') || t.includes('navigate')) return 'web'
  return 'idle'
}

function latest(calls: readonly ToolCall[], agentId: string | undefined): Activity {
  for (let i = calls.length - 1; i >= 0; i--) {
    const c = calls[i]
    if (c && c.agentId === agentId) return activityOf(c.tool)
  }
  return 'idle'
}

const isRole = (r: string): r is Role => r in CHARACTERS

export type PeopleInput = {
  items: readonly Item[]
  agents?: readonly AgentRow[]
  calls?: readonly ToolCall[]
}

/**
 * The people on the floor: the harness (head) first, then workers and
 * reviewers in item order, then running subagents not tied to any item.
 * Duplicates of a role get a number (first plain, then 2, 3, ...).
 */
export function buildPeople({ items, agents = [], calls = [] }: PeopleInput): Person[] {
  const out: Person[] = [{ id: 'head', name: CHARACTERS.head, role: 'head', activity: latest(calls, undefined) }]
  const known = new Set<string>()
  for (const it of items) {
    if (it.ownerKind === 'agent' && it.owner && it.status === 'doing' && !known.has(`agent:${it.owner}`)) {
      known.add(`agent:${it.owner}`)
      out.push({
        id: `agent:${it.owner}`,
        name: '',
        role: it.role ?? 'builder',
        activity: latest(calls, it.owner),
        itemId: it.id,
        agentId: it.owner,
      })
    }
    if (it.reviewerAgent && it.status === 'review' && !known.has(`review:${it.reviewerAgent}`)) {
      known.add(`review:${it.reviewerAgent}`)
      out.push({
        id: `review:${it.reviewerAgent}`,
        name: '',
        role: 'reviewer',
        activity: latest(calls, it.reviewerAgent),
        itemId: it.id,
        agentId: it.reviewerAgent,
      })
    }
  }
  const held = new Set(out.map(p => p.agentId).filter((x): x is string => !!x))
  for (const a of agents) {
    if (a.status !== 'running' || held.has(a.id)) continue
    held.add(a.id)
    out.push({
      id: `agent:${a.id}`,
      name: '',
      role: isRole(a.type) ? a.type : 'builder',
      activity: latest(calls, a.id),
      agentId: a.id,
    })
  }
  const total: Partial<Record<Role, number>> = {}
  for (const p of out) total[p.role] = (total[p.role] ?? 0) + 1
  const seen: Partial<Record<Role, number>> = {}
  return out.map(p => {
    const n = (seen[p.role] = (seen[p.role] ?? 0) + 1)
    const base = CHARACTERS[p.role]
    return { ...p, name: (total[p.role] ?? 1) > 1 && n > 1 ? `${base} ${n}` : base }
  })
}
