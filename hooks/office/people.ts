import type { AgentRow, Item, PlanState, Role } from '../../types'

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
  /** a sign over the head: the raised hand (the board needs the human) or the review stamp (the item was just accepted) */
  signal?: 'hand' | 'stamp'
  /** the head only: a plan waits for the human's approval, so Milchick presents it in the head's office */
  presenting?: boolean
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

/** The plugin's reviewer runs as 'mission-control:reviewer'; a bare 'reviewer' type counts too. */
const isReviewerType = (t: string): boolean => t === 'reviewer' || t === 'mission-control:reviewer'

/**
 * A worker the plugin has just spawned for `it` but not yet written onto the item: dispatch spawns the agent
 * (described as '<itemId>: <title>') before it sets the owner, and the agent list can refresh in between.
 * Seen as that item's worker from the start, the person keeps one id instead of flipping from 'agent:<id>'
 * to 'worker:<itemId>' (which walked one out of the work-room door and another in).
 */
const isDispatchOf = (a: AgentRow, it: Item): boolean =>
  a.status === 'running' && a.type.startsWith('mission-control:worker') && a.description.startsWith(`${it.id}: `) && a.id !== it.owner

export type PeopleInput = {
  items: readonly Item[]
  agents?: readonly AgentRow[]
  calls?: readonly ToolCall[]
  /** the plan's state; a proposed plan waits for the human */
  planState?: PlanState
  /** ids of items accepted just now: their worker shows the stamp for this frame */
  accepted?: readonly string[]
}

/** An item awaits the human when it is in Review with no reviewer agent on it and no agent behind it. */
export const awaitsHuman = (it: Item): boolean => it.status === 'review' && !it.reviewerAgent && it.ownerKind !== 'agent'

/**
 * The people on the floor: the harness (head) first, then in item order one worker per agent-owned item in
 * Doing or Review and the one reviewer, Ms. Casey, then running subagents not tied to any item. A worker is the
 * same person (`worker:<itemId>`) from Doing through Review and any rework, even when a fresh agent takes the
 * rework; in Review they wait in the reviewer's room. Every reviewer agent is folded into the one Ms. Casey.
 * Duplicates of a role get a number (first plain, then 2, 3, ...).
 */
/** The desk cast, in the order a spare character is handed out. */
const DESK_CAST: readonly Role[] = ['builder', 'researcher', 'marketer', 'designer', 'writer', 'analyst']

/**
 * Who plays each item: its own role's character, unless an earlier item of the plan already has that character, in
 * which case it gets the first desk character no item of the plan asks for. So three designer items show three
 * different people instead of three Burts. It depends only on the plan, so nobody changes face mid-run.
 */
export function castOf(items: readonly Item[]): Map<string, Role> {
  const out = new Map<string, Role>()
  const asked = new Set(items.map(i => i.role ?? 'builder'))
  const given = new Set<Role>()
  for (const it of items) {
    const r: Role = it.role ?? 'builder'
    let pick = r
    if (DESK_CAST.includes(r) && given.has(r)) pick = DESK_CAST.find(c => !asked.has(c) && !given.has(c)) ?? r
    given.add(pick)
    out.set(it.id, pick)
  }
  return out
}

export function buildPeople({ items, agents = [], calls = [], planState, accepted = [] }: PeopleInput): Person[] {
  const cast = castOf(items)
  const roleOf = (it: Item): Role => cast.get(it.id) ?? it.role ?? 'builder'
  const out: Person[] = [{ id: 'head', name: CHARACTERS.head, role: 'head', activity: latest(calls, new Set([undefined])) }]
  if (planState === 'proposed' || items.some(awaitsHuman)) (out[0] as Person).signal = 'hand'
  if (planState === 'proposed') (out[0] as Person).presenting = true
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
        role: roleOf(it),
        activity: it.status === 'doing' ? latest(calls, new Set([owner])) : 'idle',
        itemId: it.id,
        agentId: owner,
      }
      if (it.status === 'review') p.waiting = true
      out.push(p)
    }
    if (owner && it.status === 'done' && accepted.includes(it.id)) {
      held.add(owner)
      out.push({ id: `worker:${it.id}`, name: '', role: roleOf(it), activity: 'idle', itemId: it.id, agentId: owner, signal: 'stamp' })
    }
    if (it.status === 'todo') {
      const a = agents.find(x => !held.has(x.id) && isDispatchOf(x, it))
      if (a) {
        held.add(a.id)
        out.push({ id: `worker:${it.id}`, name: '', role: roleOf(it), activity: latest(calls, new Set([a.id])), itemId: it.id, agentId: a.id })
      }
    }
    if (it.reviewerAgent && it.status === 'review') addCasey(it.reviewerAgent, it.id)
  }
  for (const a of agents) {
    if (a.status !== 'running' || held.has(a.id)) continue
    if (isReviewerType(a.type)) {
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
