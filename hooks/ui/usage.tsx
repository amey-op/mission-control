import { C } from '../theme'
import { fmtTokens } from '../lib'
import type { Drawn, Kit, UsageActs, UsageData, UsagePeriod } from './contract'
import { drawRule } from './parts'

// Usage tab: one total, tokens per day, tokens per project. Bars are Boxes with whole-number percent widths.

const PERIODS: { id: UsagePeriod; label: string }[] = [
  { id: 'today', label: 'Today' },
  { id: '7d', label: '7 days' },
  { id: '30d', label: '30 days' },
  { id: 'all', label: 'All' },
]

/** Days drawn at most; older days still count in the total. */
const MAX_DAYS = 14
const MAX_PROJECTS = 8

/** Whole-number percent of the largest value; a non-zero value never rounds to nothing. */
export const pctOf = (n: number, max: number): number =>
  max <= 0 || n <= 0 ? 0 : Math.min(100, Math.max(1, Math.round((n / max) * 100)))

/** chat is the biggest chat of a project; chats are biggest first. Both are optional so older callers still draw. */
export type UsageView = Omit<UsageData, 'projects'> & {
  projects: { name: string; tokens: number; chat?: string }[]
  chats?: { id: string; tokens: number }[]
  budget?: BudgetView
}
export type UsagePickActs = UsageActs & { open?: (chat: string) => unknown; resume?: (id: string) => unknown }

/** Budget as drawn: points are plan-window points, never dollars. Callers precompute it from hooks/budget. */
export type BudgetView = {
  windows: { key: string; label: string; used: number; cap: number; percentUsed?: number; resetsAt?: string }[]
  pace: 'ok' | 'slow' | 'stop'
  /** tokens spent since the budget was set */
  tokens: number
  later: { id: string; label: string; reason: string; ready: boolean }[]
}

const MAX_CHATS = 8

export function drawUsage(kit: Kit, d: UsageView, a: UsagePickActs): Drawn {
  const { Box, Text, Button } = kit
  const rule = (title: string, right = '') => drawRule(kit, title, right)

  const days = d.days.slice(-MAX_DAYS)
  const projects = d.projects.slice(0, MAX_PROJECTS)
  const maxDay = Math.max(0, ...days.map(x => x.tokens))
  const maxProject = Math.max(0, ...projects.map(x => x.tokens))
  const chats = (d.chats ?? []).slice(0, MAX_CHATS)
  const maxChat = Math.max(0, ...chats.map(x => x.tokens))
  const empty = d.isLoaded ? 'No usage in this period.' : 'Reading transcripts…'

  const bar = (
    key: string,
    label: string,
    tokens: number,
    max: number,
    labelWidth: number,
    right: string,
    open?: string,
  ) => (
    <Box key={key} columnGap={1}>
      <Box width={labelWidth} flexShrink={0} overflow="hidden">
        {open !== undefined && a.open ? (
          <Button key={`open-${key}`} plain dimColor label={label} onPress={() => a.open?.(open)} />
        ) : (
          <Text dimColor wrap="truncate">
            {label}
          </Text>
        )}
      </Box>
      <Box flexGrow={1} flexShrink={1} overflow="hidden">
        <Box width={`${pctOf(tokens, max)}%`} overflow="hidden">
          <Text color={C.amber} wrap="truncate">
            {'█'.repeat(300)}
          </Text>
        </Box>
      </Box>
      <Box width={12} flexShrink={0} justifyContent="flex-end">
        <Text dimColor wrap="truncate">
          {right}
        </Text>
      </Box>
    </Box>
  )

  const bg = d.budget
  const paceColor = bg?.pace === 'stop' ? C.red : bg?.pace === 'slow' ? C.amber : undefined

  return (
    <Box flexDirection="column" gap={1}>
      {bg && (
        <Box key="budget" flexDirection="column">
          {rule('Budget', bg.pace)}
          <Box flexDirection="column" paddingLeft={2}>
            {bg.windows.map(w => (
              <Box key={`bw-${w.key}`} flexDirection="column">
                {bar(
                  `bwb-${w.key}`,
                  w.label,
                  w.used,
                  w.cap,
                  6,
                  `${Math.round(w.used)}/${Math.round(w.cap)} pts`,
                )}
                <Text dimColor wrap="truncate">
                  {[w.percentUsed !== undefined ? `plan ${Math.round(w.percentUsed)}% used` : '', w.resetsAt ? `resets ${w.resetsAt}` : '']
                    .filter(Boolean)
                    .join(' · ')}
                </Text>
              </Box>
            ))}
            <Box columnGap={1}>
              <Text dimColor>pace</Text>
              <Text bold color={paceColor}>
                {bg.pace}
              </Text>
              <Text dimColor>· since set</Text>
              <Text color={C.amber}>{fmtTokens(bg.tokens)}</Text>
              <Text dimColor>tokens</Text>
            </Box>
            {bg.later.length > 0 && (
              <Box flexDirection="column">
                <Text dimColor>Later ({bg.later.length})</Text>
                {bg.later.map(q => (
                  <Box key={`later-${q.id}`} columnGap={1}>
                    <Box flexGrow={1} flexShrink={1} overflow="hidden">
                      <Text wrap="truncate">{`${q.label} · ${q.reason}`}</Text>
                    </Box>
                    {q.ready && a.resume ? (
                      <Button key={`resume-${q.id}`} plain label="Resume" onPress={() => a.resume?.(q.id)} />
                    ) : (
                      <Text dimColor>after reset</Text>
                    )}
                  </Box>
                ))}
              </Box>
            )}
          </Box>
        </Box>
      )}

      <Box flexDirection="column">
        {rule('Usage', PERIODS.find(p => p.id === d.period)?.label ?? '')}
        <Box flexDirection="column" paddingLeft={2}>
          <Box columnGap={1}>
            <Text bold color={C.amber}>
              {d.isLoaded ? fmtTokens(d.total) : '…'}
            </Text>
            <Text dimColor>tokens</Text>
          </Box>
          <Box columnGap={2} flexWrap="wrap">
            {PERIODS.map(p => (
              <Button
                key={`period-${p.id}`}
                plain
                dimColor={d.period !== p.id}
                label={d.period === p.id ? `▸ ${p.label}` : `  ${p.label}`}
                onPress={() => a.setPeriod(p.id)}
              />
            ))}
            <Button key="refresh" plain dimColor label="refresh" onPress={a.refresh} />
          </Box>
        </Box>
      </Box>

      <Box flexDirection="column">
        {rule('Per day', d.days.length > MAX_DAYS ? `last ${MAX_DAYS} of ${d.days.length}` : '')}
        <Box flexDirection="column" paddingLeft={2}>
          {days.length === 0 && <Text dimColor>{empty}</Text>}
          {days.map(x => bar(`day-${x.day}`, x.day.slice(5), x.tokens, maxDay, 6, fmtTokens(x.tokens)))}
        </Box>
      </Box>

      <Box flexDirection="column">
        {rule('Per project', d.projects.length > MAX_PROJECTS ? `top ${MAX_PROJECTS} of ${d.projects.length}` : '')}
        <Box flexDirection="column" paddingLeft={2}>
          {projects.length === 0 && <Text dimColor>{empty}</Text>}
          {projects.map(x =>
            bar(
              `proj-${x.name}`,
              x.name.replace(/^[A-Za-z]--/, ''),
              x.tokens,
              maxProject,
              18,
              `${fmtTokens(x.tokens)} · ${d.total > 0 ? Math.round((x.tokens / d.total) * 100) : 0}%`,
              x.chat,
            ),
          )}
        </Box>
      </Box>

      {chats.length > 0 && (
        <Box flexDirection="column">
          {rule('Per chat', d.chats && d.chats.length > MAX_CHATS ? `top ${MAX_CHATS} of ${d.chats.length}` : '')}
          <Box flexDirection="column" paddingLeft={2}>
            {chats.map(x =>
              bar(
                `chat-${x.id}`,
                x.id.slice(0, 8),
                x.tokens,
                maxChat,
                18,
                `${fmtTokens(x.tokens)} · ${d.total > 0 ? Math.round((x.tokens / d.total) * 100) : 0}%`,
                x.id,
              ),
            )}
          </Box>
        </Box>
      )}
    </Box>
  )
}
