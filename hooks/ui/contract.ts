import type { Elements } from 'claude-code'

import type {
  CodingTier,
  Advice,
  AgentRow,
  Board,
  BrowserEvent,
  Item,
  LedgerTask,
  Now,
  GitMode,
  Rules,
  Shared,
  SkillRow,
  TierName,
  Todo,
} from '../../types'

// Every draw function is pure: (kit, data, acts) -> element. No `$`, no state, no side effects.
// register.tsx reads state, builds `data`, binds `acts` to the engine, and calls the draw function.

/** The elements every surface has. Destructure in the draw function: const { Box, Text, Button } = kit */
export type Kit = Pick<Elements['terminal'], 'Box' | 'Text' | 'Button'>

/** A button handler, already bound to the engine. */
export type Act = () => unknown

// ---------- band (the row above the prompt) ----------

export type BandData = {
  now: Now | null
  /** running subagents */
  running: number
  board: Board | null
  /** items done on the board */
  doneCount: number
  /** shared-board items assigned to this chat and still to do */
  inbox: number
  advice: Advice | null
  isOrch: boolean
  isPlan: boolean
  /** pinned skills; isFound false means the skill is not installed and the button searches skills.sh */
  pinned: { name: string; label: string; isFound: boolean }[]
}

export type BandActs = {
  openInbox: Act
  planFirst: Act
  orchestrateNow: Act
  dismissAdvice: Act
  pin: (name: string) => unknown
  findSkills: Act
  toggleOrch: Act
  togglePlan: Act
  openPane: Act
}

// ---------- work tab ----------

export type WorkData = {
  /** columns available for rules and tables */
  width: number
  advice: Advice | null
  plan: Todo[]
  isPlanOn: boolean
  subs: AgentRow[]
  /** agent id -> model id, filled as agents finish */
  models: Record<string, string>
  events: BrowserEvent[]
  agentTypes: readonly string[]
}

export type WorkActs = {
  planFirst: Act
  orchestrate: Act
  dismiss: Act
  togglePlan: Act
  deploy: (type: string) => unknown
}

// ---------- board tab ----------

export type BoardData = {
  width: number
  isShared: boolean
  /** plan is proposed and tiers can still be edited */
  isEditable: boolean
  board: Board | null
  /** items to show: the plan's, or the shared board's */
  items: Item[]
  shared: Shared
  isOrch: boolean
  /** the folder and git rules the user set for orchestrated work */
  rules: Rules
  /** ms epoch, for elapsed times and the timeline */
  now: number
  /** coding tiers in the user's order (codex, agy, claude) */
  codingOrder?: CodingTier[]
}

export type BoardActs = {
  setCodingOrder?: (order: CodingTier[]) => unknown
  setGit: (git: GitMode) => unknown
  viewPlan: Act
  viewShared: Act
  toggleOrch: Act
  approve: Act
  reject: Act
  publish: Act
  end: Act
  leave: Act
  setTier: (id: string, tier: TierName) => unknown
  remove: (id: string) => unknown
  askReviewer: (id: string) => unknown
  claim: (id: string) => unknown
  assign: (id: string, chat: string) => unknown
  start: (id: string) => unknown
  toReview: (id: string) => unknown
  accept: (id: string) => unknown
  rework: (id: string) => unknown
}

// ---------- skills tab ----------

export type SkillsData = {
  suggested: string[]
  all: SkillRow[]
  isAll: boolean
}

export type SkillsActs = {
  find: Act
  insert: (name: string) => unknown
  toggleAll: Act
}

// ---------- ledger tab ----------

export type LedgerData = {
  width: number
  usd: number | null
  pct: number | null
  task: LedgerTask | null
  history: LedgerTask[]
}

export type LedgerActs = {
  /** receives the press surface, as onPress={press => acts.copy(press.surface)} */
  copy: (surface: string) => unknown
  clear: Act
}

export type Drawn = JSX.Element

// ---------- usage tab ----------

export type UsagePeriod = 'today' | '7d' | '30d' | 'all'

export type UsageData = {
  width: number
  period: UsagePeriod
  /** false until the transcripts have been read once */
  isLoaded: boolean
  /** all tokens in the period: one number, no split, no dollars */
  total: number
  /** oldest first; day is YYYY-MM-DD */
  days: { day: string; tokens: number }[]
  /** biggest first */
  projects: { name: string; tokens: number }[]
}

export type UsageActs = {
  setPeriod: (p: UsagePeriod) => unknown
  refresh: Act
}
