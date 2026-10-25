// Scripted demo run (D4): a 60-second timeline of fake board states for a 4-item plan, for the Office tab when
// nothing real is running. Pure: no board, no model calls, no clock; the caller passes the seconds.
// Stages in order: proposed, approved, dispatched, working, handoff, rework, accepted, complete.
import { buildPeople } from './people'
import type { Person, ToolCall } from './people'
import { planMoves } from './anim'
import type { Board as FloorBoard, Plan } from './anim'
import type { Moves } from './whiteboard'
import type { Item, PlanState, Role, Status } from '../../types'

export const DEMO_SECONDS = 60

export type DemoStage = 'proposed' | 'approved' | 'dispatched' | 'working' | 'handoff' | 'rework' | 'accepted' | 'complete'

/** When each stage begins, in seconds. */
export const STAGE_STARTS: readonly { stage: DemoStage; from: number }[] = [
  { stage: 'proposed', from: 0 },
  { stage: 'approved', from: 6 },
  { stage: 'dispatched', from: 12 },
  { stage: 'working', from: 16 },
  { stage: 'handoff', from: 24 },
  { stage: 'rework', from: 32 },
  { stage: 'accepted', from: 40 },
  { stage: 'complete', from: 56 },
]

export const DEMO_GOAL = 'Ship the quarterly report'

type Phase = { from: number; status: Status; rework?: number; worker?: string; reviewer?: string; notes?: string }
type Def = { id: string; title: string; role: Role; phases: Phase[] }

const DEFS: readonly Def[] = [
  {
    id: 'A',
    title: 'Pull the quarterly numbers',
    role: 'analyst',
    phases: [
      { from: 0, status: 'todo' },
      { from: 12, status: 'doing', worker: 'wa' },
      { from: 36, status: 'review', worker: 'wa', reviewer: 'ra' },
      { from: 46, status: 'done', reviewer: 'ra', notes: 'Checked against the ledger.' },
    ],
  },
  {
    id: 'B',
    title: 'Write the summary page',
    role: 'writer',
    phases: [
      { from: 0, status: 'todo' },
      { from: 12, status: 'doing', worker: 'wb' },
      { from: 24, status: 'review', worker: 'wb', reviewer: 'rb' },
      { from: 32, status: 'doing', rework: 1, worker: 'wb2', notes: 'Numbers do not match page 2.' },
      { from: 40, status: 'review', rework: 1, worker: 'wb2', reviewer: 'rb' },
      { from: 48, status: 'done', rework: 1, reviewer: 'rb', notes: 'Fixed and checked.' },
    ],
  },
  {
    id: 'C',
    title: 'Draw the revenue chart',
    role: 'designer',
    phases: [
      { from: 0, status: 'todo' },
      { from: 20, status: 'doing', worker: 'wc' },
      { from: 44, status: 'review', worker: 'wc', reviewer: 'rc' },
      { from: 52, status: 'done', reviewer: 'rc', notes: 'Clear and on brand.' },
    ],
  },
  {
    id: 'D',
    title: 'Check every source link',
    role: 'researcher',
    phases: [
      { from: 0, status: 'todo' },
      { from: 28, status: 'doing', worker: 'wd' },
      { from: 50, status: 'review', worker: 'wd', reviewer: 'rd' },
      { from: 55, status: 'done', reviewer: 'rd', notes: 'All links live.' },
    ],
  },
]

const TOOLS = ['Read', 'Grep', 'Edit', 'Bash', 'WebFetch', 'Edit'] as const
const REVIEW_TOOLS = ['Read', 'Grep'] as const

const clamp = (t: number): number => (Number.isFinite(t) ? Math.min(DEMO_SECONDS, Math.max(0, t)) : 0)

export const stageAt = (t: number): DemoStage => {
  const c = clamp(t)
  let out: DemoStage = 'proposed'
  for (const s of STAGE_STARTS) if (c >= s.from) out = s.stage
  return out
}

const phaseAt = (d: Def, t: number): Phase => {
  let out = d.phases[0] as Phase
  for (const p of d.phases) if (t >= p.from) out = p
  return out
}

const itemsAt = (t: number): Item[] =>
  DEFS.map(d => {
    const p = phaseAt(d, t)
    const it: Item = {
      id: d.id,
      title: d.title,
      goal: `Demo item ${d.id}`,
      files: [],
      deps: [],
      tier: 'sonnet',
      size: 'S',
      role: d.role,
      check: '',
      status: p.status,
      rework: p.rework ?? 0,
      notes: p.notes ?? '',
    }
    if (p.worker && p.status === 'doing') {
      it.owner = p.worker
      it.ownerKind = 'agent'
    }
    if (p.reviewer && (p.status === 'review' || p.status === 'done')) it.reviewerAgent = p.reviewer
    if (p.notes && p.status === 'done') it.reviewNotes = p.notes
    return it
  })

/** One tool call per busy agent, changing every two seconds, so workers type with different tools in turn. */
const callsAt = (t: number, items: readonly Item[]): ToolCall[] => {
  const tick = Math.floor(t / 2)
  const out: ToolCall[] = []
  items.forEach((it, i) => {
    if (it.owner && it.status === 'doing' && t >= 16) out.push({ tool: TOOLS[(tick + i) % TOOLS.length] as string, agentId: it.owner })
    if (it.reviewerAgent && it.status === 'review') out.push({ tool: REVIEW_TOOLS[(tick + i) % 2] as string, agentId: it.reviewerAgent })
  })
  return out
}

function peopleAt(t: number, items: readonly Item[]): Person[] {
  const people = buildPeople({ items, calls: callsAt(t, items) })
  // the manager is at the whiteboard from the proposal until the run is accepted
  const manager: Person = { id: 'manager', name: 'Seth Milchick', role: 'manager', activity: 'idle' }
  return t < 56 ? [...people.slice(0, 1), manager, ...people.slice(1)] : people
}

/** Times at which the floor changes shape: every phase start plus the stage starts. */
export const CHANGES: readonly number[] = [
  ...new Set([...STAGE_STARTS.map(s => s.from), ...DEFS.flatMap(d => d.phases.map(p => p.from))]),
].sort((a, b) => a - b)

export type DemoState = {
  t: number
  stage: DemoStage
  goal: string
  planState: PlanState
  items: Item[]
  people: Person[]
  /** the floor as it was just before the latest change, and the walks from it to now (for anim.ts) */
  prev: FloorBoard
  at: number
  moves: Plan
  /** the whiteboard's own arguments (for whiteboard.ts) */
  whiteboard: Moves
  percent: number
}

const planStateAt = (t: number): PlanState => (t < 6 ? 'proposed' : t >= 56 ? 'done' : 'approved')

/** The demo floor at `tSeconds` (clamped to 0..60). Same input, same output. */
export function demoState(tSeconds: number): DemoState {
  const t = clamp(tSeconds)
  const items = itemsAt(t)
  const people = peopleAt(t, items)
  let at = 0
  for (const c of CHANGES) if (c <= t) at = c
  const before = Math.max(0, at - 0.01)
  const pItems = itemsAt(before)
  const prev: FloorBoard = { items: pItems, people: peopleAt(before, pItems) }
  const moves = planMoves(prev, { items, people }, at)
  const done = items.filter(i => i.status === 'done').length
  return {
    t,
    stage: stageAt(t),
    goal: DEMO_GOAL,
    planState: planStateAt(t),
    items,
    people,
    prev,
    at,
    moves,
    whiteboard: { prev: pItems, at, clock: t },
    percent: Math.round((done / items.length) * 100),
  }
}
