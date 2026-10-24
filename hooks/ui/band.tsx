import { C } from '../theme'
import type { BandActs, BandData, Drawn, Kit } from './contract'

// Band: the row above the prompt. Status on the left, board and inbox counts, advice, pinned skills, then toggles.
export function drawBand(kit: Kit, d: BandData, a: BandActs): Drawn {
  const { Box, Text, Button } = kit
  const running = d.running
  const doneCount = d.doneCount
  const total = d.board?.items.length ?? 0

  return (
    <Box flexWrap="wrap" columnGap={2}>
      <Text wrap="truncate">
        <Text color={d.now === null || d.now.isDone ? C.sage : C.amber} bold>
          {d.now === null ? '○ ready' : `${d.now.isDone ? '✓' : '▸'} ${d.now.label}`}
        </Text>
        {running > 0 && <Text dimColor>{`  ● ${running} running`}</Text>}
      </Text>

      {d.board !== null && (
        <Text wrap="truncate" color={C.violet}>
          {d.board.state === 'proposed' ? 'plan awaiting approval' : `board ${doneCount}/${total} done`}
        </Text>
      )}

      {d.inbox > 0 && (
        <Button key="inbox" label={`inbox ${d.inbox} for this chat`} variant="primary" onPress={a.openInbox} />
      )}

      {d.advice !== null && (
        <Box columnGap={1}>
          <Text color={C.amber} bold wrap="truncate">
            {d.advice.kind === 'heavy' ? '◆ heavy turn' : `◆ big task ${d.advice.score}/10`}
          </Text>
          <Button key="plan-first" label="Plan first" variant="primary" onPress={a.planFirst} />
          <Button key="orch-now" label="Orchestrate" onPress={a.orchestrateNow} />
          <Button key="adv-x" label="×" plain dimColor onPress={a.dismissAdvice} />
        </Box>
      )}

      {d.pinned.map(p =>
        p.isFound ? (
          <Button key={`pin-${p.name}`} label={p.label} onPress={() => a.pin(p.name)} />
        ) : (
          <Button key={`pin-${p.name}`} label={`${p.label} (find)`} plain dimColor onPress={() => a.pin(p.name)} />
        ),
      )}

      <Button key="find" label="find skills" plain dimColor onPress={a.findSkills} />
      {d.isOrch ? (
        <Button key="orch" label="orchestrate ●" onPress={a.toggleOrch} />
      ) : (
        <Button key="orch" label="orchestrate ○" plain dimColor onPress={a.toggleOrch} />
      )}
      {d.isPlan ? (
        <Button key="plan" label="plan ●" onPress={a.togglePlan} />
      ) : (
        <Button key="plan" label="plan ○" plain dimColor onPress={a.togglePlan} />
      )}
      <Button key="pane" label="pane" plain dimColor onPress={a.openPane} />
    </Box>
  )
}
