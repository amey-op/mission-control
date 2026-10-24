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
export type Tab = 'work' | 'board' | 'skills' | 'ledger' | 'spike' | 'camera' | 'floor'
export type BoardView = 'plan' | 'shared'
/** what the Office has picked: a person (Person.id) or a plan item's note (Item.id) */
export type OfficeSel = { kind: 'person' | 'note'; id: string } | null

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
    }
  }
}
