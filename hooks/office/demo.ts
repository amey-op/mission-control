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
  { stage: 'handoff', from: 22 },
  { stage: 'rework', from: 30 },
  { stage: 'accepted', from: 46 },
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
      { from: 22, status: 'review', worker: 'wb', reviewer: 'rb' },
      { from: 30, status: 'doing', rework: 1, worker: 'wb', notes: 'Numbers do not match page 2.' },
      { from: 46, status: 'review', rework: 1, worker: 'wb', reviewer: 'rb' },
      { from: 54, status: 'done', rework: 1, reviewer: 'rb', notes: 'Fixed and checked.' },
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
      { from: 52, status: 'review', worker: 'wd', reviewer: 'rd' },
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
    if (p.worker && (p.status === 'doing' || p.status === 'review')) {
      it.owner = p.worker
      it.ownerKind = 'agent'
    }
    if (p.status === 'done') {
      // an accepted item keeps the worker that did it, as on a real board, so the stamp has someone to show on
      const w = [...d.phases].reverse().find(q => q.from <= t && q.worker)?.worker
      if (w) {
        it.owner = w
        it.ownerKind = 'agent'
      }
    }
    if (p.reviewer && (p.status === 'review' || p.status === 'done')) it.reviewerAgent = p.reviewer
    if (p.notes && p.status === 'done') it.reviewNotes = p.notes
    return it
  })

/** One tool call per busy agent, changing every eight seconds: a tool change redraws the picture, so it is kept rare. */
const callsAt = (t: number, items: readonly Item[]): ToolCall[] => {
  const tick = Math.floor(t / 8)
  const out: ToolCall[] = []
  items.forEach((it, i) => {
    if (it.owner && it.status === 'doing' && t >= 16) out.push({ tool: TOOLS[(tick + i) % TOOLS.length] as string, agentId: it.owner })
    if (it.reviewerAgent && it.status === 'review') out.push({ tool: REVIEW_TOOLS[(tick + i) % 2] as string, agentId: it.reviewerAgent })
  })
  return out
}

function peopleAt(t: number, items: readonly Item[]): Person[] {
  // the stamp shows from the moment an item is accepted until the next change of the floor
  let last = 0
  for (const c of CHANGES) if (c <= t) last = c
  const accepted = DEFS.filter(d => phaseAt(d, t).status === 'done' && phaseAt(d, t).from === last).map(d => d.id)
  const people = buildPeople({ items, calls: callsAt(t, items), planState: planStateAt(t), accepted })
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

type Step = { board: FloorBoard; plan: Plan }
/** The floor after each change in turn, chained so a walk still under way at the next change is finished
 *  first (a hand-off walk runs on into the rework). Filled lazily; every entry depends only on the script. */
const CHAIN: Step[] = []
const startBoard = (): FloorBoard => {
  const items = itemsAt(0)
  return { items, people: peopleAt(0, items) }
}
function stepAt(i: number): Step {
  while (CHAIN.length <= i) {
    const k = CHAIN.length
    const c = CHANGES[k] as number
    const items = itemsAt(c)
    const people = peopleAt(c, items)
    const last = CHAIN[k - 1]
    const plan = planMoves(last?.board ?? startBoard(), { items, people }, c, last?.plan.tracks ?? [])
    CHAIN.push({ board: { items, people, seats: plan.seats }, plan })
  }
  return CHAIN[i] as Step
}

/** The demo floor at `tSeconds` (clamped to 0..60). Same input, same output. */
export function demoState(tSeconds: number): DemoState {
  const t = clamp(tSeconds)
  const items = itemsAt(t)
  const people = peopleAt(t, items)
  let at = 0
  let i = 0
  CHANGES.forEach((c, k) => {
    if (c <= t) {
      at = c
      i = k
    }
  })
  const pItems = itemsAt(Math.max(0, at - 0.01))
  const last = i > 0 ? stepAt(i - 1) : undefined
  const prev: FloorBoard = last?.board ?? startBoard()
  const moves = planMoves(prev, { items, people }, at, last?.plan.tracks ?? [])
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
