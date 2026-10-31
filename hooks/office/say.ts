// Say (R3): the short line in the dark bubble over a person, and the name on the plate under them, so the floor
// shows at a glance who works and on what. Pure: text in, text out. A line starts with a one-character sign the
// bubble draws as its icon ('<' reading, '>' editing, '$' a command, '?' searching, '@' the web, '!' the human is
// needed), or is a state ('awaiting review', 'done ✓').
import { CHARACTERS, activityOf } from './people'
import type { Person } from './people'

/** One tool call with what it was aimed at (the tool's input, when the session has it). */
export type SaidCall = { tool: string; agentId?: string; input?: unknown }

/** Longest target kept in a line, in characters; longer ones are cut with '..'. */
export const TARGET_MAX = 14

export const AWAITING = 'awaiting review'
export const DONE = 'done ✓'
export const NEEDS_YOU = '! needs you'

/** The signs a line can start with, by the activity they stand for. */
export const SIGNS = { read: '<', edit: '>', bash: '$', search: '?', web: '@', hand: '!' } as const

/** A target cut to `max` characters, keeping its start. */
export function clip(text: string, max = TARGET_MAX): string {
  const t = text.trim().replace(/\s+/g, ' ')
  return t.length <= max ? t : t.slice(0, Math.max(1, max - 2)) + '..'
}

/** The last part of a path, either slash. */
const base = (p: string): string => p.replace(/[\\/]+$/, '').split(/[\\/]/).pop() ?? p

const field = (input: unknown, ...keys: string[]): string | undefined => {
  if (!input || typeof input !== 'object') return undefined
  for (const k of keys) {
    const v = (input as Record<string, unknown>)[k]
    if (typeof v === 'string' && v.trim()) return v
  }
  return undefined
}

/** A shell command said in a few words: tests and builds by name, else its first word or two. */
export function commandWords(cmd: string): string {
  const c = cmd.trim().replace(/^(cd [^&;]+(&&|;)\s*)+/, '')
  if (/\b(test|jest|vitest|pytest|mocha)\b/.test(c)) return 'running tests'
  if (/\btsc\b/.test(c)) return 'type checking'
  if (/\b(build|webpack|vite build)\b/.test(c)) return 'building'
  if (/^git\b/.test(c)) return clip(c.split(/\s+/).slice(0, 2).join(' '))
  return clip(c.split(/\s+/)[0] ?? c)
}

/** The host of a url, or the text as it is. */
const host = (u: string): string => {
  const m = /^[a-z]+:\/\/([^/?#]+)/i.exec(u.trim())
  return (m ? (m[1] as string) : u).replace(/^www\./, '')
}

/** The line for one tool call, or undefined for a tool the floor does not show. */
export function sayOfCall(call: SaidCall): string | undefined {
  const a = activityOf(call.tool)
  const i = call.input
  if (a === 'read') {
    const f = field(i, 'file_path', 'path', 'notebook_path')
    return f ? `${SIGNS.read} reading ${clip(base(f))}` : `${SIGNS.read} reading`
  }
  if (a === 'edit') {
    const f = field(i, 'file_path', 'path', 'notebook_path')
    return f ? `${SIGNS.edit} editing ${clip(base(f))}` : `${SIGNS.edit} editing`
  }
  if (a === 'bash') {
    const c = field(i, 'command')
    return `${SIGNS.bash} ${c ? commandWords(c) : 'running'}`
  }
  if (a === 'search') {
    const q = field(i, 'pattern', 'query', 'keywords')
    return q ? `${SIGNS.search} finding ${clip(q, 10)}` : `${SIGNS.search} searching`
  }
  if (a === 'web') {
    const u = field(i, 'url', 'query')
    return u ? `${SIGNS.web} ${clip(host(u))}` : `${SIGNS.web} browsing`
  }
  return undefined
}

/** The latest call made by `agent` (undefined: the main chat). */
function latestOf(calls: readonly SaidCall[], agent: string | undefined): SaidCall | undefined {
  for (let k = calls.length - 1; k >= 0; k--) {
    const c = calls[k]
    if (c && c.agentId === agent) return c
  }
  return undefined
}

/** What one person says: a state wins over a tool, and a person at rest says nothing. */
export function sayOf(p: Person, calls: readonly SaidCall[] = []): string | undefined {
  if (p.signal === 'stamp') return DONE
  if (p.waiting) return AWAITING
  if (p.signal === 'hand') return NEEDS_YOU
  if (p.activity === 'idle') return undefined
  const c = latestOf(calls, p.id === 'head' ? undefined : p.agentId)
  return (c && sayOfCall(c)) ?? sayOfCall({ tool: p.activity === 'search' ? 'grep' : p.activity === 'web' ? 'webfetch' : p.activity })
}

/** Person id to line, for SceneOpts.say; people with nothing to say are left out. */
export function sayMap(people: readonly Person[], calls: readonly SaidCall[] = []): Map<string, string> {
  const m = new Map<string, string>()
  for (const p of people) {
    const s = sayOf(p, calls)
    if (s) m.set(p.id, s)
  }
  return m
}

/** Person id to the name on their plate, for SceneOpts.names: their own name, else their role's character. */
export function nameMap(people: readonly Person[]): Map<string, string> {
  return new Map(people.map(p => [p.id, p.name || CHARACTERS[p.role]]))
}
