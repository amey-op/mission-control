// Role registry and teammate lifecycle. Pure functions over a structural engine; no host
// imports, no clock reads except through the `now` argument.

export type Model = 'haiku' | 'sonnet' | 'opus'

export type RoleSpec = {
  name: string
  description: string
  model: Model
  maxTurns: number
  tools: string[]
  promptFile: string // relative to the project root
}

export type RoleRegistration = {
  name: string
  description: string
  prompt: string
  model: Model
  maxTurns: number
  tools: string[]
  offer: false // only the mod spawns roles
}

export type AgentInfo = { agentId: string; name?: string; type?: string }

export type RoleEngine = {
  register(spec: RoleRegistration): void | Promise<void>
  spawn(a: { type: string; name: string; prompt: string }): { agentId: string } | Promise<{ agentId: string }>
  send(a: { to: { agentId: string }; text: string }): void | Promise<void>
  list(): AgentInfo[] | Promise<AgentInfo[]>
}

export type RoleRecord = { agentId: string; spawnedAt: number; lastUsed: number; wakes: number; contextTokens?: number }
export type RoleStore = {
  get(key: string): RoleRecord | undefined | null
  set(key: string, value: RoleRecord | null): void
}

export const TYPE_PREFIX = 'mission-control:'
export const roleType = (name: string) => TYPE_PREFIX + name
export const storeKey = (name: string) => 'role:' + name

const M = 60_000
export const IDLE_RETIRE_MS = 30 * M
export const CONTEXT_CAP = 80_000
export const WAKE_CAP = 25

export const ROLES: RoleSpec[] = [
  { name: 'planner', description: 'Turns the chosen direction into items: shape, files, clashes, tiers, deps, checks.', model: 'sonnet', maxTurns: 12, tools: ['Read', 'Glob', 'Grep'], promptFile: 'hooks/roles/planner.md' },
  { name: 'scout', description: 'Proposes three distinct directions with palette, type pair, signature idea and a named reference.', model: 'sonnet', maxTurns: 15, tools: ['Read', 'WebSearch', 'WebFetch'], promptFile: 'hooks/roles/scout.md' },
  { name: 'researcher', description: 'Finds facts for a goal and returns short findings with sources.', model: 'haiku', maxTurns: 20, tools: ['WebSearch', 'WebFetch', 'Read'], promptFile: 'hooks/roles/researcher.md' },
  { name: 'critic', description: 'Independent check of a visible hand-off: scores it and lists numbered, checkable defects.', model: 'sonnet', maxTurns: 20, tools: ['Read', 'Bash', 'Glob', 'Grep'], promptFile: 'hooks/roles/critic.md' },
  { name: 'writer', description: 'Writes README, docs and report prose in a plain style.', model: 'haiku', maxTurns: 10, tools: ['Read', 'Write'], promptFile: 'hooks/roles/writer.md' },
  { name: 'social', description: 'Drafts posts from what shipped. Drafts only, never posts.', model: 'haiku', maxTurns: 8, tools: ['Read'], promptFile: 'hooks/roles/social.md' },
  { name: 'thinker', description: 'Weighs options and trade-offs and gives a second opinion.', model: 'opus', maxTurns: 10, tools: ['Read', 'Glob', 'Grep'], promptFile: 'hooks/roles/thinker.md' },
]

export function roleSpec(name: string): RoleSpec | undefined {
  return ROLES.find((r) => r.name === name)
}

// Returns a list of problems; empty means valid.
export function validateSpec(s: RoleSpec): string[] {
  const p: string[] = []
  if (!/^[a-z][a-z0-9-]*$/.test(s.name)) p.push('name must be lowercase kebab-case')
  if (!s.description.trim()) p.push('description is empty')
  if (!['haiku', 'sonnet', 'opus'].includes(s.model)) p.push('model must be haiku, sonnet or opus')
  if (!Number.isInteger(s.maxTurns) || s.maxTurns < 1) p.push('maxTurns must be a positive integer')
  if (!s.tools.length || s.tools.some((t) => !t.trim())) p.push('tools must be a non-empty list of names')
  if (new Set(s.tools).size !== s.tools.length) p.push('tools has duplicates')
  if (s.promptFile !== `hooks/roles/${s.name}.md`) p.push('promptFile must be hooks/roles/<name>.md')
  return p
}

export function validateAll(specs: RoleSpec[] = ROLES): string[] {
  const out: string[] = []
  const seen = new Set<string>()
  for (const s of specs) {
    if (seen.has(s.name)) out.push(`${s.name}: duplicate name`)
    seen.add(s.name)
    for (const m of validateSpec(s)) out.push(`${s.name}: ${m}`)
  }
  return out
}

export function registration(s: RoleSpec, prompt: string): RoleRegistration {
  return { name: roleType(s.name), description: s.description, prompt, model: s.model, maxTurns: s.maxTurns, tools: [...s.tools], offer: false }
}

export type LoadPrompt = (file: string) => string | Promise<string>

export async function registerRole(engine: RoleEngine, s: RoleSpec, load: LoadPrompt): Promise<void> {
  await engine.register(registration(s, await load(s.promptFile)))
}

// At session start. Returns names that failed to register (others still register).
export async function registerAll(engine: RoleEngine, load: LoadPrompt, specs: RoleSpec[] = ROLES): Promise<string[]> {
  const failed: string[] = []
  for (const s of specs) {
    try { await registerRole(engine, s, load) } catch { failed.push(s.name) }
  }
  return failed
}

// Retire when idle too long, context over the cap, or woken too often.
export function shouldRetire(
  rec: RoleRecord,
  now: number,
  o: { idleMs?: number; contextCap?: number; wakeCap?: number } = {},
): boolean {
  if (now - rec.lastUsed > (o.idleMs ?? IDLE_RETIRE_MS)) return true
  if ((rec.contextTokens ?? 0) > (o.contextCap ?? CONTEXT_CAP)) return true
  if (rec.wakes >= (o.wakeCap ?? WAKE_CAP)) return true
  return false
}

export type UseResult = { mode: 'spawn' | 'send'; agentId: string; retired?: string }
export type UseOpts = { now: number; contextTokens?: number; idleMs?: number; contextCap?: number; wakeCap?: number }

async function spawnFresh(engine: RoleEngine, s: RoleSpec, prompt: string, load: LoadPrompt) {
  const a = { type: roleType(s.name), name: s.name, prompt }
  try {
    return await engine.spawn(a)
  } catch {
    // The type may be missing (after /clear): register again, then retry once.
    await registerRole(engine, s, load)
    return await engine.spawn(a)
  }
}

// Use a role: spawn it once by name, wake it later by send, retire it by the rule.
// `contextTokens` is the caller's latest reading for this role, saved on the record.
export async function useRole(
  engine: RoleEngine,
  store: RoleStore,
  name: string,
  text: string,
  load: LoadPrompt,
  o: UseOpts,
): Promise<UseResult> {
  const s = roleSpec(name)
  if (!s) throw new Error(`unknown role: ${name}`)
  const key = storeKey(name)
  let rec = store.get(key) ?? undefined
  let retired: string | undefined
  if (rec && shouldRetire(rec, o.now, o)) {
    retired = rec.agentId
    store.set(key, null)
    rec = undefined
  }
  if (rec) {
    await engine.send({ to: { agentId: rec.agentId }, text })
    store.set(key, { ...rec, lastUsed: o.now, wakes: rec.wakes + 1, contextTokens: o.contextTokens ?? rec.contextTokens })
    return { mode: 'send', agentId: rec.agentId }
  }
  const { agentId } = await spawnFresh(engine, s, text, load)
  store.set(key, { agentId, spawnedAt: o.now, lastUsed: o.now, wakes: 0, contextTokens: o.contextTokens })
  return retired ? { mode: 'spawn', agentId, retired } : { mode: 'spawn', agentId }
}

// Record a context reading after a turn completes, so the next use can retire on it.
export function noteContext(store: RoleStore, name: string, contextTokens: number): void {
  const rec = store.get(storeKey(name))
  if (rec) store.set(storeKey(name), { ...rec, contextTokens })
}

export function retireRole(store: RoleStore, name: string): boolean {
  const had = !!store.get(storeKey(name))
  store.set(storeKey(name), null)
  return had
}
