import type { AgentRow, Item, Role } from '../../types'

export type Activity = 'search' | 'web' | 'bash' | 'edit' | 'read' | 'idle'

export type Person = {
  /** stable: 'head', 'worker:<itemId>', 'reviewer' (the one Ms. Casey) or 'agent:<agentId>' */
  id: string
  name: string
  role: Role
  activity: Activity
  /** id of the board item this person holds */
  itemId?: string
  /** the subagent behind this person (absent for the harness) */
  agentId?: string
  /** the item is with the reviewer: the worker has handed in the folder and waits in the reviewer's room */
  waiting?: boolean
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

/** The activity of the latest call made by any of `agents` (undefined stands for the main chat). */
function latest(calls: readonly ToolCall[], agents: ReadonlySet<string | undefined>): Activity {
  for (let i = calls.length - 1; i >= 0; i--) {
    const c = calls[i]
    if (c && agents.has(c.agentId)) return activityOf(c.tool)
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
 * The people on the floor: the harness (head) first, then in item order one worker per agent-owned item in
 * Doing or Review and the one reviewer, Ms. Casey, then running subagents not tied to any item. A worker is the
 * same person (`worker:<itemId>`) from Doing through Review and any rework, even when a fresh agent takes the
 * rework; in Review they wait in the reviewer's room. Every reviewer agent is folded into the one Ms. Casey.
 * Duplicates of a role get a number (first plain, then 2, 3, ...).
 */
export function buildPeople({ items, agents = [], calls = [] }: PeopleInput): Person[] {
  const out: Person[] = [{ id: 'head', name: CHARACTERS.head, role: 'head', activity: latest(calls, new Set([undefined])) }]
  const held = new Set<string>()
  const reviewers = new Set<string | undefined>()
  let casey: Person | undefined
  const addCasey = (agentId: string, itemId?: string) => {
    reviewers.add(agentId)
    held.add(agentId)
    if (casey) return
    casey = { id: 'reviewer', name: '', role: 'reviewer', activity: 'idle', agentId }
    if (itemId !== undefined) casey.itemId = itemId
    out.push(casey)
  }
  for (const it of items) {
    const owner = it.ownerKind === 'agent' ? it.owner : undefined
    if (owner && (it.status === 'doing' || it.status === 'review')) {
      held.add(owner)
      const p: Person = {
        id: `worker:${it.id}`,
        name: '',
        role: it.role ?? 'builder',
        activity: it.status === 'doing' ? latest(calls, new Set([owner])) : 'idle',
        itemId: it.id,
        agentId: owner,
      }
      if (it.status === 'review') p.waiting = true
      out.push(p)
    }
    if (it.reviewerAgent && it.status === 'review') addCasey(it.reviewerAgent, it.id)
  }
  for (const a of agents) {
    if (a.status !== 'running' || held.has(a.id)) continue
    if (a.type === 'reviewer') {
      addCasey(a.id)
      continue
    }
    held.add(a.id)
    out.push({
      id: `agent:${a.id}`,
      name: '',
      role: isRole(a.type) ? a.type : 'builder',
      activity: latest(calls, new Set([a.id])),
      agentId: a.id,
    })
  }
  const c = casey as Person | undefined
  if (c) c.activity = latest(calls, reviewers)
  const total: Partial<Record<Role, number>> = {}
  for (const p of out) total[p.role] = (total[p.role] ?? 0) + 1
  const seen: Partial<Record<Role, number>> = {}
  return out.map(p => {
    const n = (seen[p.role] = (seen[p.role] ?? 0) + 1)
    const base = CHARACTERS[p.role]
    return { ...p, name: (total[p.role] ?? 1) > 1 && n > 1 ? `${base} ${n}` : base }
  })
}
