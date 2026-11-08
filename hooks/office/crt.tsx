import type { Elements } from 'claude-code'

import { handoff, totals } from './transcript'
import type { TranscriptMessage } from './transcript'

// The CRT conversation panel for the selected person. Pure draw module: no `$`, the kit and the data are passed in.
// Messages come from transcript.ts (the head shows the main chat); tool calls are collapsed to one line per message.

export type CrtKit = Pick<Elements['desktop'], 'Box' | 'Text' | 'Input'>

export type CrtData = {
  name: string
  /** the tail of their transcript; null when it could not be read */
  messages: readonly TranscriptMessage[] | null
  /** how many of the latest messages to show */
  rows?: number
}

export type CrtActions = {
  /** a steering note typed into the panel */
  steer: (note: string) => void
}

const GREEN = '#7CFC9A'
const DIM = '#3E8F5A'

/** Messages the screen shows by default. */
export const CRT_ROWS = 12
/** What the screen says when there is no chat to show. */
export const NO_SIGNAL = 'NO SIGNAL: this one is not running a chat (pick a worker, a taken note, or the head)'

export type CrtLine = { kind: 'user' | 'assistant' | 'tools' | 'handoff' | 'status'; text: string }

/** "12.3k" style token counts. */
export function fmtTokens(n: number): string {
  return n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n)
}

/** The status line: tokens and cost over the shown messages. */
export function statusLine(messages: readonly TranscriptMessage[]): string {
  const t = totals(messages)
  return `tokens ${fmtTokens(t.tokens)}  cost $${t.cost.toFixed(2)}`
}

/** The lines the screen shows: last messages (tools collapsed to a count and names), then hand-off, then status. */
export function crtLines(d: CrtData): CrtLine[] {
  if (!d.messages) return [{ kind: 'status', text: NO_SIGNAL }]
  const rows = Math.max(1, d.rows ?? CRT_ROWS)
  const out: CrtLine[] = []
  for (const m of d.messages.slice(-rows)) {
    if (m.text) out.push({ kind: m.role, text: `${m.role === 'user' ? '>' : '<'} ${m.text}` })
    if (m.tools?.length) {
      const names = [...new Set(m.tools.map(t => t.name))].join(', ')
      // and what the last one did (the command, the file, the search), so the screen reads as the worker's chat
      const last = m.tools[m.tools.length - 1]?.input ?? ''
      out.push({ kind: 'tools', text: `  [${m.tools.length} tool ${m.tools.length === 1 ? 'call' : 'calls'}: ${names}]${last ? ` ${last}` : ''}` })
    }
  }
  const h = handoff(d.messages)
  if (h) out.push({ kind: 'handoff', text: `HAND-OFF ${h.replace(/^HANDOFF\s*/, '')}` })
  out.push({ kind: 'status', text: statusLine(d.messages) })
  return out
}

/** The Input's submit handler: sends the trimmed note, ignores a blank one. */
export function steerHandler(a: CrtActions): (value: string) => void {
  return value => {
    const note = value.trim()
    if (note) a.steer(note)
  }
}

/** The CRT panel with a steering-note Input; the note is sent on Enter and ignored when blank. */
export function drawCrt(kit: CrtKit, d: CrtData, a: CrtActions): JSX.Element {
  const { Box, Text, Input } = kit
  const lines = crtLines(d)
  return (
    <Box flexDirection="column" key="office-crt">
      <Text key="crt-title" bold color={GREEN}>{`== ${d.name} ==`}</Text>
      {lines.map((l, i) => (
        <Text key={`crt-line-${i}`} color={l.kind === 'tools' || l.kind === 'status' ? DIM : GREEN}>
          {l.text}
        </Text>
      ))}
      <Input
        key="crt-steer"
        label="steer>"
        placeholder="steering note"
        submitLabel="send"
        onSubmit={steerHandler(a)}
      />
    </Box>
  )
}
