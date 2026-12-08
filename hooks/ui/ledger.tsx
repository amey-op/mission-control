import { C } from '../theme'
import { fmtTokens, totalTokens } from '../lib'
import type { LedgerTask } from '../lib'
import type { Drawn, Kit, LedgerActs, LedgerData } from './contract'
import { drawRule } from './parts'

/** chat is the chosen chat id; pick is optional so older callers still draw */
export type LedgerView = LedgerData & { chat?: string }
export type LedgerPickActs = LedgerActs & { pick?: (chat: string) => unknown }

const taskTokens = (t: LedgerTask) => totalTokens(t.main) + totalTokens(t.sub)
const taskMs = (t: LedgerTask) => (t.endedAt ? t.endedAt - t.startedAt : 0)

function stats(list: LedgerTask[]) {
  const n = list.length
  const sum = (f: (t: LedgerTask) => number) => list.reduce((s, t) => s + f(t), 0)
  return {
    count: n,
    tokens: sum(taskTokens),
    main: sum(t => totalTokens(t.main)),
    sub: sum(t => totalTokens(t.sub)),
    tools: sum(t => t.toolCalls + t.subToolCalls),
    ms: sum(taskMs),
    avgTokens: n === 0 ? 0 : sum(taskTokens) / n,
  }
}

export function drawLedger(kit: Kit, d: LedgerView, a: LedgerPickActs): Drawn {
  const { Box, Text, Button } = kit
  const rule = (title: string) => drawRule(kit, title)
  const levelColor = (l: string) => (l === 'big' ? C.red : l === 'medium' ? C.amber : C.sage)

  // chats seen in the history, most recent first
  const chats: { id: string; title: string; count: number }[] = []
  for (const t of d.history) {
    const id = t.chat ?? ''
    const found = chats.find(c => c.id === id)
    if (found) found.count++
    else chats.push({ id, title: t.chatTitle ?? (id === '' ? 'Unknown chat' : id.slice(0, 8)), count: 1 })
  }
  const wanted = d.chat ?? (d.task ? (d.task.chat ?? '') : undefined)
  const current = chats.find(c => c.id === wanted) ?? chats[0]
  const tasks = current ? d.history.filter(t => (t.chat ?? '') === current.id) : []
  const task = d.task !== null && current && (d.task.chat ?? '') === current.id ? d.task : null
  const all = stats(tasks)

  return (
    <Box flexDirection="column" gap={1}>
      <Box flexDirection="column">
        {rule('Chat')}
        <Box flexDirection="column" paddingLeft={2}>
          {chats.length === 0 && <Text dimColor>No chats logged yet. Chat normally and entries appear here.</Text>}
          {chats.slice(0, 6).map(c => (
            <Button
              key={`chat-${c.id}`}
              plain
              dimColor={current?.id !== c.id}
              label={`${current?.id === c.id ? '● ' : '○ '}${c.title} (${c.count})`}
              onPress={() => a.pick?.(c.id)}
            />
          ))}
        </Box>
      </Box>

      {current && (
        <Box flexDirection="column">
          {rule('Totals')}
          <Box paddingLeft={2}>
            <Text wrap="truncate">
              <Text bold>{fmtTokens(all.tokens)} tokens</Text>
              <Text dimColor>
                {' '}
                · {all.count} task{all.count === 1 ? '' : 's'} · {all.tools} tool calls · context{' '}
                {d.pct === null ? 'n/a' : `${Math.round(d.pct)}%`}
              </Text>
            </Text>
          </Box>
        </Box>
      )}

      <Box flexDirection="column">
        {rule('This task')}
        <Box flexDirection="column" paddingLeft={2}>
          {task === null ? (
            <Text dimColor>Idle. The next message starts a new entry.</Text>
          ) : (
            <Box flexDirection="column">
              <Text wrap="truncate">
                <Text color={levelColor(task.level)}>● {task.level}</Text> {task.title}
              </Text>
              <Text dimColor wrap="truncate">
                tools {task.toolCalls}+{task.subToolCalls} · main {fmtTokens(totalTokens(task.main))} · subagents{' '}
                {fmtTokens(totalTokens(task.sub))}
                {task.models.length > 0 ? ` · ${task.models.join(', ')}` : ''}
              </Text>
            </Box>
          )}
        </Box>
      </Box>
    </Box>
  )
}
