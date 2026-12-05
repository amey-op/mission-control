import type { AgentRow } from '../types'
import { ROLES } from './roles'
import type { Cell, Host, KeyValueStore } from './shared'

export type RoleSetupHost = Pick<Host, 'agent' | 'fs' | 'session' | 'ui'> & {
  pluginRoot: string
  store: KeyValueStore
}

export async function ensureRoles(h: RoleSetupHost) {
  if ((await h.store.get('rolesFor')) !== (await h.session.id())) await registerRoles(h)
}

/** The seven role agent types (mission-control:planner, scout, critic, ...), prompts from hooks/roles/*.md in the plugin.
 *  Runs at session.start and again on the first prompt of a session if it did not succeed then (a mod reload fires no
 *  session.start, and a toast at session start has no surface). Errors are kept in the store under 'roleErrors'. */
export async function registerRoles(h: RoleSetupHost) {
  const errors: string[] = []
  for (const r of ROLES) {
    try {
      const prompt = String(await h.fs.read(`${h.pluginRoot}/${r.promptFile}`))
      await h.agent.register({ name: r.name, description: r.description, prompt, model: r.model, maxTurns: r.maxTurns, tools: r.tools, omitClaudeMd: true })
    } catch (err) {
      errors.push(`${r.name}: ${String(err).slice(0, 120)}`)
    }
  }
  await h.store.set('roleErrors', errors)
  if (errors.length === 0) await h.store.set('rolesFor', await h.session.id())
  else {
    try {
      h.ui.toast(`Mission Control: roles not registered: ${errors.join('; ').slice(0, 300)}`)
    } catch {
      // no surface yet
    }
  }
}

export type AgentRefreshHost = Pick<Host, 'session' | 'st'> & {
  agent: { list: () => Promise<AgentRow[]> }
  contextPct: Cell<number | null>
}

let lastSnapshot = ''

export async function refreshAgents(h: AgentRefreshHost) {
  const rows: AgentRow[] = (await h.agent.list()).map(a => ({
    id: a.id,
    type: a.type,
    description: a.description,
    status: a.status,
    parentId: a.parentId,
  }))
  const usage = await h.session.usage()
  const usd = usage.cost?.usd ?? null
  const pct = usage.context.percent ?? null
  const snapshot = JSON.stringify([rows, usd, pct === null ? null : Math.round(pct)])
  if (snapshot === lastSnapshot) return
  lastSnapshot = snapshot
  await h.st.agents.set(() => rows)
  await h.st.sessionUsd.set(() => usd)
  await h.contextPct.set(() => pct)
}
