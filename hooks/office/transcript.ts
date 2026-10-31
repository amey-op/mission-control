// Transcript tail: a port of scripts/tail-transcript.js parsing, with file access injected so it stays pure and testable.

export type TranscriptTool = { name: string; input: string }
export type TranscriptMessage = {
  role: 'user' | 'assistant'
  time?: string
  text?: string
  thinking?: number
  tools?: TranscriptTool[]
  results?: { ok: boolean; size: number }[]
  usage?: { in?: number; out?: number; cacheRead?: number; cacheWrite?: number }
}
export type Tail = {
  file: string
  kind: 'main' | 'subagent'
  total: number
  shown: number
  messages: TranscriptMessage[]
}

/** File access, injected: find resolves a session or agent id to a path (or null), read returns the file text (or null). */
export type TranscriptReader = {
  find: (id: string) => string | null
  read: (file: string) => string | null
}

export const clip = (s: unknown, n: number): string => {
  const t = String(s).replace(/\s+/g, ' ').trim()
  return t.length > n ? `${t.slice(0, n)}...(+${t.length - n})` : t
}

function summarizeInput(inp: unknown): string {
  if (inp == null) return ''
  if (typeof inp !== 'object') return clip(inp, 80)
  const o = inp as Record<string, unknown>
  const key = ['command', 'file_path', 'path', 'pattern', 'url', 'query', 'description', 'prompt', 'skill'].find(k => o[k] != null)
  if (key) return clip(`${key}=${o[key]}`, 100)
  return clip(JSON.stringify(inp), 100)
}

function sizeOf(c: unknown): number {
  if (typeof c === 'string') return c.length
  if (Array.isArray(c)) return c.reduce((n: number, b: { text?: unknown }) => n + (b && typeof b.text === 'string' ? b.text.length : 0), 0)
  return c == null ? 0 : JSON.stringify(c).length
}

/** Parse transcript JSONL into messages: consecutive lines of one assistant API message merge; empty ones drop. */
export function parseTranscript(raw: string, maxlen = 300): TranscriptMessage[] {
  const msgs: TranscriptMessage[] = []
  let lastKey: string | null = null
  for (const line of raw.split('\n')) {
    if (!line.trim()) continue
    let o: any
    try {
      o = JSON.parse(line)
    } catch {
      continue
    }
    if (!o || (o.type !== 'user' && o.type !== 'assistant') || !o.message) continue
    const m = o.message
    const blocks: any[] = typeof m.content === 'string' ? [{ type: 'text', text: m.content }] : m.content || []
    const key: string | null = o.type === 'assistant' && m.id ? m.id : null
    let cur: TranscriptMessage
    if (key && key === lastKey) cur = msgs[msgs.length - 1] as TranscriptMessage
    else {
      cur = { role: o.type, time: o.timestamp }
      msgs.push(cur)
    }
    lastKey = key
    for (const b of blocks) {
      if (!b) continue
      if (b.type === 'text' && b.text) cur.text = (cur.text ? `${cur.text} ` : '') + b.text
      else if (b.type === 'thinking') cur.thinking = (cur.thinking || 0) + 1
      else if (b.type === 'tool_use') (cur.tools = cur.tools || []).push({ name: b.name, input: summarizeInput(b.input) })
      else if (b.type === 'tool_result') (cur.results = cur.results || []).push({ ok: !b.is_error, size: sizeOf(b.content) })
    }
    if (m.usage) {
      const u = m.usage
      cur.usage = { in: u.input_tokens, out: u.output_tokens, cacheRead: u.cache_read_input_tokens, cacheWrite: u.cache_creation_input_tokens }
    }
  }
  return msgs
    .filter(m => m.text || m.tools || m.results || m.thinking)
    .map(m => {
      if (m.text) m.text = clip(m.text, maxlen)
      return m
    })
}

/** The last n messages of the transcript for an id or path, in the JSON shape of tail-transcript.js; null when unreadable. */
export function tailTranscript(reader: TranscriptReader, target: string, n = 10, maxlen = 300): Tail | null {
  const file = reader.find(target)
  if (!file) return null
  const raw = reader.read(file)
  if (raw == null) return null
  const all = parseTranscript(raw, maxlen)
  const shown = all.slice(-Math.max(1, n))
  return { file, kind: /subagents/.test(file) ? 'subagent' : 'main', total: all.length, shown: shown.length, messages: shown }
}

/** Dollars per million tokens. */
export type Rates = { in: number; out: number; cacheRead: number; cacheWrite: number }
export const DEFAULT_RATES: Rates = { in: 3, out: 15, cacheRead: 0.3, cacheWrite: 3.75 }

export type Totals = { in: number; out: number; cacheRead: number; cacheWrite: number; tokens: number; cost: number }

/** Sum usage over messages (the tail only) and price it. */
export function totals(messages: readonly TranscriptMessage[], rates: Rates = DEFAULT_RATES): Totals {
  const t = { in: 0, out: 0, cacheRead: 0, cacheWrite: 0 }
  for (const m of messages) {
    if (!m.usage) continue
    t.in += m.usage.in ?? 0
    t.out += m.usage.out ?? 0
    t.cacheRead += m.usage.cacheRead ?? 0
    t.cacheWrite += m.usage.cacheWrite ?? 0
  }
  const cost = (t.in * rates.in + t.out * rates.out + t.cacheRead * rates.cacheRead + t.cacheWrite * rates.cacheWrite) / 1e6
  return { ...t, tokens: t.in + t.out + t.cacheRead + t.cacheWrite, cost }
}

/** The hand-off: the text from the last "HANDOFF" marker in an assistant message, or null. */
export function handoff(messages: readonly TranscriptMessage[]): string | null {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i] as TranscriptMessage
    if (m.role !== 'assistant' || !m.text) continue
    const at = m.text.lastIndexOf('HANDOFF')
    if (at >= 0) return m.text.slice(at).trim()
  }
  return null
}

/** The folder name Claude Code gives a working directory under ~/.claude/projects. */
export const projectFolder = (cwd: string): string => cwd.replace(/[^a-zA-Z0-9]/g, '-')

/**
 * Where a chat's transcript may live, best guess first. A chat keeps its files in the project folder where it STARTED, which can
 * differ from the current cwd, so the cwd's folder comes first and every other folder follows. Pure: the caller lists the folders
 * and tries each path until one reads. An agent id picks the subagent file instead of the main chat.
 */
export function transcriptCandidates(root: string, cwd: string, folders: readonly string[], sessionId: string, agentId?: string): string[] {
  const own = projectFolder(cwd)
  const order = [own, ...folders.filter(f => f !== own)]
  const rel = agentId === undefined ? `${sessionId}.jsonl` : `${sessionId}/subagents/agent-${agentId}.jsonl`
  return order.map(f => `${root}/${f}/${rel}`)
}
