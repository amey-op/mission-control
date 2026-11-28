import { C } from '../theme'
import { fmtDuration, fmtTokens, totalTokens } from '../lib'
import type { LedgerTask } from '../lib'
import type { Drawn, Kit, LedgerActs, LedgerData } from './contract'
import { drawRow, drawRule } from './parts'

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
  const rule = (title: string, right = '') => drawRule(kit, title, right)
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
  const recent = tasks.slice(0, 8)
  const orch = stats(tasks.filter(t => t.orch !== undefined))
  const inline = stats(tasks.filter(t => t.orch === undefined))
  const all = stats(tasks)

  const modeRows: { label: string; i: string; o: string }[] = [
    { label: 'tasks', i: String(inline.count), o: String(orch.count) },
    { label: 'total tokens', i: fmtTokens(inline.tokens), o: fmtTokens(orch.tokens) },
    { label: 'avg tokens', i: fmtTokens(inline.avgTokens), o: fmtTokens(orch.avgTokens) },
    { label: 'main tokens', i: fmtTokens(inline.main), o: fmtTokens(orch.main) },
    { label: 'subagent tokens', i: fmtTokens(inline.sub), o: fmtTokens(orch.sub) },
    { label: 'tool calls', i: String(inline.tools), o: String(orch.tools) },
    { label: 'time', i: fmtDuration(inline.ms), o: fmtDuration(orch.ms) },
  ]

  return (
    <Box flexDirection="column" gap={1}>
      <Box flexDirection="column">
        {rule('Chat', chats.length > 0 ? `${chats.length} logged` : '')}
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
          {rule('Totals', current.title)}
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

      <Box flexDirection="column">
        {rule('Tasks in this chat', tasks.length > 0 ? `${recent.length}/${tasks.length}` : '')}
        <Box flexDirection="column" paddingLeft={2}>
          {recent.length === 0 && <Text dimColor>Nothing logged for this chat yet.</Text>}
          {recent.length > 0 &&
            drawRow(kit, [
              { text: '', width: 1 },
              { text: 'task', dim: true },
              { text: 'tokens', width: 7, align: 'right', dim: true },
              { text: 'tools', width: 5, align: 'right', dim: true },
              { text: 'time', width: 7, align: 'right', dim: true },
            ])}
          {recent.map(t =>
            drawRow(
              kit,
              [
                { text: t.orch ? '◆' : '●', width: 1, color: t.orch ? C.amber : levelColor(t.level) },
                { text: t.title },
                { text: fmtTokens(taskTokens(t)), width: 7, align: 'right', bold: true },
                { text: String(t.toolCalls + t.subToolCalls), width: 5, align: 'right', dim: true },
                { text: t.endedAt ? fmtDuration(taskMs(t)) : '', width: 7, align: 'right', dim: true },
              ],
              t.id,
            ),
          )}
          {recent.some(t => t.orch) && (
            <Text dimColor>
              <Text color={C.amber}>◆</Text> orchestrated
            </Text>
          )}
        </Box>
      </Box>

      <Box flexDirection="column">
        {rule('Orchestrated vs inline')}
        <Box flexDirection="column" paddingLeft={2}>
          {orch.count === 0 || inline.count === 0 ? (
            <Text dimColor>
              Needs both kinds of task in this chat to compare ({inline.count} inline, {orch.count} orchestrated).
            </Text>
          ) : (
            <Box flexDirection="column">
              {drawRow(kit, [
                { text: '', width: 16 },
                { text: 'inline', width: 9, align: 'right', dim: true },
                { text: 'orch.', width: 9, align: 'right', dim: true },
              ])}
              {modeRows.map(r =>
                drawRow(
                  kit,
                  [
                    { text: r.label, width: 16, dim: true },
                    { text: r.i, width: 9, align: 'right' },
                    { text: r.o, width: 9, align: 'right' },
                  ],
                  r.label,
                ),
              )}
              <Text dimColor>Measured in tokens, tasks of this chat only. Small samples mislead.</Text>
            </Box>
          )}
        </Box>
      </Box>

      <Box columnGap={2}>
        <Button key="copy" variant="primary" label="Copy as table" onPress={press => a.copy(press.surface)} />
        <Button key="clear" plain dimColor label="Clear ledger" onPress={a.clear} />
      </Box>
    </Box>
  )
}
