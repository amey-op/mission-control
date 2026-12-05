// structural copies of hooks/budget.ts types (the contract may not import)
export type BudgetWindow = { cap: number; baseline: number; resetsAt?: number; carried: number; last: number; pending?: boolean }
export type Budget = { fiveHour?: BudgetWindow; week?: BudgetWindow; setAt: number }
export type RateReading = { kind: string; percentUsed: number; resetsAt?: string }[]
export type LaterItem = { id: string; reason: string; parkedAt: number; waitFor: number[] }

export type Todo = { content: string; status: 'pending' | 'in_progress' | 'completed' }
export type Now = { tool: string; label: string; isDone: boolean; count: number }
export type AgentRow = { id: string; type: string; description: string; status: string; parentId?: string }
export type SkillRow = { name: string; description: string; source: string }
export type BrowserEvent = { id: string; tool: string; text: string; agentId?: string }
export type Level = 'small' | 'medium' | 'big'
export type Tokens = { input: number; output: number; cacheRead: number; cacheWrite: number }
export type Advice = { kind: 'draft' | 'heavy'; score: number; level: Level; parts: number; reasons: string[] }

export type Status = 'todo' | 'doing' | 'review' | 'done'
export type TierName = 'haiku' | 'sonnet' | 'opus' | 'inline'
export type Role = 'head' | 'manager' | 'researcher' | 'marketer' | 'designer' | 'builder' | 'analyst' | 'writer' | 'reviewer'
export type Handoff ={ summary: string; files: string; checks: string; issues: string }
export type Item = {
  id: string
  title: string
  goal: string
  files: string[]
  deps: string[]
  tier: TierName
  size: 'S' | 'M' | 'L'
  role?: Role
  check: string
  status: Status
  rework: number
  notes: string
  owner?: string
  ownerKind?: 'agent' | 'chat'
  assignedTo?: string
  model?: string
  usage?: Tokens
  handoff?: Handoff
  reviewerAgent?: string
  reviewNotes?: string
  addedAt?: number
  startedAt?: number
  /** worker handed off, waiting for review */
  reviewAt?: number
  endedAt?: number
}
export type PlanState = 'proposed' | 'approved' | 'done' | 'rejected'
export type GitMode = 'leave' | 'commit' | 'branch' | 'pr' | 'items'
export type Rules = { git: GitMode }
export type Board = {
  goal: string
  state: PlanState
  items: Item[]
  createdAt: number
  report?: string
  /** absolute project folder every worker and the harness uses */
  workdir?: string
}

export type Presence = { id: string; label: string; busy: boolean; updatedAt: number }
export type BoardEvent = {
  t: number
  by: string
  type: 'add' | 'claim' | 'assign' | 'status' | 'handoff' | 'note'
  id: string
  item?: Item
  chat?: string
  status?: Status
  handoff?: Handoff
  text?: string
}
export type Shared = { name: string | null; events: BoardEvent[]; chats: Presence[]; me: string }

export type LedgerTask = {
  id: string
  title: string
  chat?: string
  chatTitle?: string
  level: Level
  score: number
  startedAt: number
  endedAt?: number
  startUsd?: number
  usd?: number
  contextPercent?: number
  toolCalls: number
  subToolCalls: number
  main: Tokens
  sub: Tokens
  agents: number
  models: string[]
  orch?: {
    items: number
    saved: number
    coord: number
    verdict: string
    workerUsd?: number
    startupUsd?: number
    sumMs?: number
    wallMs?: number
  }
}
/** One tool call as the Office's say bubbles take it: the tool and the input fields it is about. */
export type OfficeCall = { tool: string; input: Record<string, string> }
/** A /ship run: the goal, its phase (ship.ts ShipPhase), each scout's answer by agent id (null while it runs), the
 *  auto-approve limit and the plan's estimate. */
export type ShipRun = { goal: string; phase: string; startedAt?: number; scouts: Record<string, string | null>; limitUsd?: number; estimate?: number }
/** The circuit breaker (breaker.ts): recent worker calls, the verdict already acted on per agent, and the budgets. */
export type BreakerState = {
  calls: { agentId: string; tool: string; inputKey: string; ok: boolean; tokens: number; at: number }[]
  acted: Record<string, string>
  budgets: { agentTokens?: number; runTokens?: number; allowStop?: boolean }
}
export type Tab = 'office' | 'work' | 'board' | 'skills' | 'ledger' | 'spike' | 'camera' | 'floor' | 'whiteboard'
export type BoardView = 'plan' | 'shared'
/** what the Office has picked: a person (Person.id) or a plan item's note (Item.id) */
export type OfficeSel = { kind: 'person' | 'note'; id: string } | null
/** the live floor the Office last drew: who sat where, the walks under way, and the plan just before the latest change.
 *  seats, tracks and people hold hooks/office anim.ts Seat, Track and people.ts Person values (kept loose here). */
export type OfficeFloor = {
  sig: string
  items: Item[]
  people: unknown[]
  seats: unknown[]
  tracks: unknown[]
  prevItems: Item[]
  /** clock seconds of the latest change */
  at: number
}

declare module 'claude-code' {
  interface PluginState {
    'mission-control': {
      now: Now | null
      todos: Todo[]
      agents: AgentRow[]
      agentModels: Record<string, string>
      skills: SkillRow[]
      recs: string[]
      browser: BrowserEvent[]
      planOn: boolean
      showAll: boolean
      tab: Tab
      advice: Advice | null
      task: LedgerTask | null
      history: LedgerTask[]
      sessionUsd: number | null
      contextPct: number | null
      orchestrate: boolean
      board: Board | null
      boardView: BoardView
      shared: Shared
      rules: Rules
      officeSel: OfficeSel
      officeFloor: OfficeFloor | null
      /** clock ms when the scripted demo started, null when it is not playing */
      officeDemo: number | null
      /** draw the Office pictures as plain images instead of frames (an experiment: a frame blinks when swapped) */
      officeImage: boolean
      /** image mode: pixels per walking step (0 = glide every display frame) */
      officeStep: number
      /** the latest tool call of the main chat ('main') and of each agent, for the Office's say bubbles */
      officeCalls: Record<string, OfficeCall>
      /** a /ship run (hooks/ship.ts), null when none is under way */
      ship: ShipRun | null
      /** the circuit breaker's recent worker calls, what it did per agent, and the budgets */
      breaker: BreakerState
      /** budget mode (hooks/budget.ts): this project's budget, null when none */
      budget: Budget | null
      /** the latest rate-limit reading from session.measure */
      rateLimits: RateReading
      /** items and notes parked until the budget windows reset */
      later: LaterItem[]
      /** the project folder the budget above was loaded for */
      budgetFor: string
    }
  }
}
