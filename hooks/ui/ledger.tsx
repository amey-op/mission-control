import { C } from '../theme'
import { compareModes, fmtDuration, fmtTokens, fmtUsd, runVs, summarizeByLevel, totalTokens } from '../lib'
import type { Drawn, Kit, LedgerActs, LedgerData } from './contract'
import { drawRow, drawRule } from './parts'

export function drawLedger(kit: Kit, d: LedgerData, a: LedgerActs): Drawn {
  const { Box, Text, Button } = kit
  const rule = (title: string, right = '') => drawRule(kit, title, right)

  const levelColor = (l: string) => (l === 'big' ? C.red : l === 'medium' ? C.amber : C.sage)
  const cmp = compareModes(d.history)
  const lastOrch = d.history.find(t => t.orch !== undefined)
  const run = lastOrch === undefined ? null : runVs(lastOrch)
  const sums = summarizeByLevel(d.history)
  const big = sums.find(s => s.level === 'big')
  const small = sums.find(s => s.level === 'small')
  const orchRuns = d.history.filter(t => t.orch !== undefined)
  const task = d.task
  const recent = d.history.slice(0, 8)
  const signed = (n: number, f: (x: number) => string) => (n === 0 ? f(0) : (n > 0 ? '+' : '-') + f(Math.abs(n)))

  const m = cmp.matched ?? { normal: cmp.normal, orch: cmp.orch }
  const vs: { label: string; n: string; o: string; diff: string; better?: boolean }[] = [
    { label: 'tasks', n: String(m.normal.count), o: String(m.orch.count), diff: '' },
    {
      label: 'avg cost',
      n: fmtUsd(m.normal.avgUsd),
      o: fmtUsd(m.orch.avgUsd),
      diff: signed(m.orch.avgUsd - m.normal.avgUsd, fmtUsd),
      better: m.orch.avgUsd <= m.normal.avgUsd,
    },
    {
      label: 'avg time',
      n: fmtDuration(m.normal.avgMs),
      o: fmtDuration(m.orch.avgMs),
      diff: signed(m.orch.avgMs - m.normal.avgMs, fmtDuration),
      better: m.orch.avgMs <= m.normal.avgMs,
    },
    {
      label: 'avg tokens',
      n: fmtTokens(m.normal.avgTokens),
      o: fmtTokens(m.orch.avgTokens),
      diff: signed(m.orch.avgTokens - m.normal.avgTokens, fmtTokens),
      better: m.orch.avgTokens <= m.normal.avgTokens,
    },
    {
      label: 'avg output tok',
      n: fmtTokens(m.normal.avgOutput),
      o: fmtTokens(m.orch.avgOutput),
      diff: signed(m.orch.avgOutput - m.normal.avgOutput, fmtTokens),
      better: m.orch.avgOutput <= m.normal.avgOutput,
    },
    {
      label: 'avg tool calls',
      n: String(Math.round(m.normal.avgTools)),
      o: String(Math.round(m.orch.avgTools)),
      diff: signed(Math.round(m.orch.avgTools - m.normal.avgTools), String),
      better: m.orch.avgTools <= m.normal.avgTools,
    },
  ]

  return (
    <Box flexDirection="column" gap={1}>
      <Box flexDirection="column">
        {rule('Session')}
        <Box paddingLeft={2}>
          <Text wrap="truncate">
            <Text bold>{d.usd === null ? 'cost n/a' : fmtUsd(d.usd)}</Text>
            <Text dimColor>
              {' '}
              · context {d.pct === null ? 'n/a' : `${Math.round(d.pct)}%`} · {d.history.length} task
              {d.history.length === 1 ? '' : 's'} logged
            </Text>
          </Text>
        </Box>
      </Box>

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
        {rule('Recent tasks', d.history.length > 0 ? `${recent.length}/${d.history.length}` : '')}
        <Box flexDirection="column" paddingLeft={2}>
          {recent.length === 0 && <Text dimColor>Nothing logged yet. Chat normally and entries appear here.</Text>}
          {recent.length > 0 &&
            drawRow(kit, [
              { text: '', width: 1 },
              { text: 'task', dim: true },
              { text: 'cost', width: 7, align: 'right', dim: true },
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
                { text: t.usd === undefined ? '?' : fmtUsd(t.usd), width: 7, align: 'right', bold: true },
                { text: fmtTokens(totalTokens(t.main) + totalTokens(t.sub)), width: 7, align: 'right', dim: true },
                { text: String(t.toolCalls + t.subToolCalls), width: 5, align: 'right', dim: true },
                { text: t.endedAt ? fmtDuration(t.endedAt - t.startedAt) : '', width: 7, align: 'right', dim: true },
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

      {run !== null && lastOrch !== undefined && (
        <Box flexDirection="column">
          {rule('This run vs inline')}
          <Box flexDirection="column" paddingLeft={2}>
            <Text dimColor wrap="truncate">
              {lastOrch.title}
            </Text>
            {drawRow(kit, [
              { text: '', width: 8 },
              { text: 'inline est.', width: 11, align: 'right', dim: true },
              { text: 'actual', width: 10, align: 'right', dim: true },
              { text: 'diff', width: 10, align: 'right', dim: true },
            ])}
            {drawRow(kit, [
              { text: 'cost', width: 8, dim: true },
              { text: fmtUsd(run.inlineUsd), width: 11, align: 'right' },
              { text: fmtUsd(run.actualUsd), width: 10, align: 'right' },
              {
                text: `${run.savedUsd >= 0 ? '-' : '+'}${fmtUsd(Math.abs(run.savedUsd))}`,
                width: 10,
                align: 'right',
                bold: true,
                color: run.savedUsd >= 0 ? C.sage : C.red,
              },
            ])}
            {drawRow(kit, [
              { text: 'time', width: 8, dim: true },
              { text: fmtDuration(run.inlineMs), width: 11, align: 'right' },
              { text: fmtDuration(run.actualMs), width: 10, align: 'right' },
              {
                text: `-${fmtDuration(run.savedMs)}`,
                width: 10,
                align: 'right',
                bold: true,
                color: run.savedMs > 0 ? C.sage : undefined,
              },
            ])}
            <Box paddingTop={1}>
              <Text>
                <Text bold color={run.savedUsd >= 0 ? C.sage : C.red}>
                  {run.savedUsd >= 0 ? 'Saved' : 'Extra'} about {fmtUsd(Math.abs(run.savedUsd))}
                </Text>
                <Text> and </Text>
                <Text bold color={run.savedMs > 0 ? C.sage : undefined}>
                  {fmtDuration(run.savedMs)}
                </Text>
                <Text dimColor> by orchestrating (estimate)</Text>
              </Text>
            </Box>
            <Text dimColor>
              Assumes Claude would have done the same work itself: worker tokens at its own price, workers one after another. Planning, reviews and
              rework are already inside the actual figures.
            </Text>
          </Box>
        </Box>
      )}

      {lastOrch !== undefined && lastOrch.orch !== undefined && (
        <Box flexDirection="column">
          {rule('Last orchestrated run')}
          <Box flexDirection="column" paddingLeft={2}>
            <Text dimColor wrap="truncate">
              {lastOrch.title}
            </Text>
            {drawRow(kit, [
              { text: 'workers', width: 15, dim: true },
              {
                text:
                  lastOrch.orch.workerUsd === undefined
                    ? 'n/a for runs before this was tracked'
                    : `${fmtUsd(lastOrch.orch.workerUsd)}  (start-up ${fmtUsd(lastOrch.orch.startupUsd ?? 0)})`,
              },
            ])}
            {drawRow(kit, [
              { text: 'tiering saved', width: 15, dim: true },
              { text: fmtUsd(lastOrch.orch.saved), color: lastOrch.orch.saved > 0 ? C.sage : undefined },
            ])}
            {drawRow(kit, [
              { text: 'harness', width: 15, dim: true },
              { text: fmtUsd(lastOrch.orch.coord) },
            ])}
            {lastOrch.orch.sumMs !== undefined &&
              lastOrch.orch.wallMs !== undefined &&
              drawRow(kit, [
                { text: 'parallel', width: 15, dim: true },
                {
                  text: `${fmtDuration(lastOrch.orch.sumMs)} of work in ${fmtDuration(lastOrch.orch.wallMs)}, saved ${fmtDuration(Math.max(0, lastOrch.orch.sumMs - lastOrch.orch.wallMs))}`,
                },
              ])}
          </Box>
        </Box>
      )}

      <Box flexDirection="column">
        {rule('Past tasks, same size')}
        <Box flexDirection="column" paddingLeft={2}>
          {cmp.matched === null ? (
            <Text dimColor>
              No normal task of the same size to compare with yet ({cmp.normal.count} normal, {cmp.orch.count} orchestrated). Size is by tool calls: under 15 small, under
              60 medium, else big.
            </Text>
          ) : (
            <Box flexDirection="column">
              {drawRow(kit, [
                { text: '', width: 15 },
                { text: 'normal', width: 8, align: 'right', dim: true },
                { text: 'orch.', width: 8, align: 'right', dim: true },
                { text: 'diff', width: 9, align: 'right', dim: true },
              ])}
              {vs.map(row =>
                drawRow(
                  kit,
                  [
                    { text: row.label, width: 15, dim: true },
                    { text: row.n, width: 8, align: 'right' },
                    { text: row.o, width: 8, align: 'right' },
                    {
                      text: row.diff,
                      width: 9,
                      align: 'right',
                      bold: row.diff !== '',
                      color: row.better === undefined || row.diff === '' ? undefined : row.better ? C.sage : C.red,
                    },
                  ],
                  row.label,
                ),
              )}
              <Text dimColor>Measured, tasks of matching size only. Small samples mislead.</Text>
            </Box>
          )}
        </Box>
      </Box>

      <Box flexDirection="column">
        {rule('Cost by size')}
        <Box flexDirection="column" paddingLeft={2}>
          {sums.length === 0 && <Text dimColor>Needs a few finished tasks.</Text>}
          {sums.length > 0 &&
            drawRow(kit, [
              { text: 'size', width: 8, dim: true },
              { text: 'tasks', width: 5, align: 'right', dim: true },
              { text: 'avg cost', width: 8, align: 'right', dim: true },
              { text: 'tools', width: 5, align: 'right', dim: true },
              { text: 'tokens', width: 7, align: 'right', dim: true },
            ])}
          {sums.map(s =>
            drawRow(
              kit,
              [
                { text: s.level, width: 8, color: levelColor(s.level) },
                { text: String(s.count), width: 5, align: 'right' },
                { text: fmtUsd(s.avgUsd), width: 8, align: 'right', bold: true },
                { text: String(Math.round(s.avgTools)), width: 5, align: 'right', dim: true },
                { text: fmtTokens(s.avgTokens), width: 7, align: 'right', dim: true },
              ],
              s.level,
            ),
          )}
          {big !== undefined && small !== undefined && small.avgUsd > 0 && (
            <Text dimColor>
              Big tasks cost about {(big.avgUsd / small.avgUsd).toFixed(1)}x small ones. Needs about 10 tasks to mean much.
            </Text>
          )}
          {orchRuns.length > 0 && (
            <Text>
              <Text color={C.amber}>◆</Text> {orchRuns.length} orchestrated run{orchRuns.length === 1 ? '' : 's'}: tiering saved{' '}
              {fmtUsd(orchRuns.reduce((s, t) => s + (t.orch?.saved ?? 0), 0))}, harness spent{' '}
              {fmtUsd(orchRuns.reduce((s, t) => s + (t.orch?.coord ?? 0), 0))} (estimates)
            </Text>
          )}
          <Text dimColor>Cost is this session's /cost change per task and includes subagents.</Text>
        </Box>
      </Box>

      <Box columnGap={2}>
        <Button key="copy" variant="primary" label="Copy as table" onPress={press => a.copy(press.surface)} />
        <Button key="clear" plain dimColor label="Clear ledger" onPress={a.clear} />
      </Box>
    </Box>
  )
}
