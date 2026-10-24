import { C, clip, meter, tierColor } from '../theme'
import { tierOf } from '../lib'
import { drawRule } from './parts'
import type { Drawn, Kit, WorkActs, WorkData } from './contract'

export function drawWork(kit: Kit, d: WorkData, a: WorkActs): Drawn {
  const { Box, Text, Button } = kit

  const rule = (title: string, right = '') => drawRule(kit, title, right)

  const adv = d.advice
  const doneCount = d.plan.filter(t => t.status === 'completed').length
  const m = meter(doneCount, d.plan.length)
  const glyph = (s: string) => (s === 'completed' ? '✓' : s === 'in_progress' ? '●' : '○')
  const subGlyph = (s: string) => (s === 'running' ? '●' : s === 'completed' ? '✓' : '○')
  const subColor = (s: string) => (s === 'running' ? C.amber : s === 'completed' ? C.sage : C.red)

  return (
    <Box flexDirection="column" gap={1}>
      <Box flexDirection="column">
        {rule('Advisor')}
        <Box flexDirection="column" paddingLeft={2}>
          {adv === null ? (
            <Text dimColor wrap="truncate">
              Watching your draft. Speaks up only if it looks big enough to plan first.
            </Text>
          ) : (
            <Box flexDirection="column">
              <Text wrap="truncate">
                {adv.kind === 'heavy' ? 'This turn is getting heavy' : 'This draft looks big'} ·{' '}
                <Text bold color={C.amber}>
                  {adv.score}/10
                </Text>{' '}
                · about {adv.parts} part{adv.parts === 1 ? '' : 's'}
              </Text>
              <Text dimColor wrap="truncate">
                {adv.reasons.join(' · ')}
              </Text>
              <Text dimColor wrap="truncate">
                Delegating pays only if parts are independent and large.
              </Text>
              <Box columnGap={1} flexWrap="wrap">
                <Button key="pf" label="Plan first" variant="primary" onPress={a.planFirst} />
                <Button key="oc" label="Orchestrate" plain dimColor onPress={a.orchestrate} />
                <Button key="nt" label="Not now" plain dimColor onPress={a.dismiss} />
              </Box>
            </Box>
          )}
        </Box>
      </Box>

      <Box flexDirection="column">
        {rule('Plan', d.plan.length > 0 ? `${doneCount}/${d.plan.length}` : '')}
        <Box flexDirection="column" paddingLeft={2}>
          <Box columnGap={1}>
            {d.plan.length > 0 && (
              <Text>
                <Text color={C.amber}>{m.on}</Text>
                <Text dimColor>{m.off}</Text>
              </Text>
            )}
            <Button
              key="plan2"
              label={d.isPlanOn ? 'always plan ●' : 'always plan ○'}
              plain
              dimColor={!d.isPlanOn}
              onPress={a.togglePlan}
            />
          </Box>
          {d.plan.length === 0 && <Text dimColor>No plan yet.</Text>}
          {d.plan.map((t, i) => (
            <Text
              key={`t${i}`}
              dimColor={t.status === 'completed'}
              bold={t.status === 'in_progress'}
              color={t.status === 'in_progress' ? C.amber : undefined}
              wrap="truncate"
            >
              {glyph(t.status)} {t.content}
            </Text>
          ))}
        </Box>
      </Box>

      <Box flexDirection="column">
        {rule('Subagents', d.subs.length > 0 ? String(d.subs.length) : '')}
        <Box flexDirection="column" paddingLeft={2}>
          <Box columnGap={1} flexWrap="wrap">
            {d.agentTypes.map(type => (
              <Button key={`spawn-${type}`} label={`+ ${type}`} plain dimColor onPress={() => a.deploy(type)} />
            ))}
          </Box>
          {d.subs.length === 0 && <Text dimColor>None running.</Text>}
          {d.subs.slice(-8).map(s => {
            const model = d.models[s.id]
            const tier = model ? tierOf(model) : null
            return (
              <Box key={s.id} columnGap={1}>
                <Text color={subColor(s.status)}>
                  {s.parentId ? '↳ ' : ''}
                  {subGlyph(s.status)}
                </Text>
                {tier !== null && <Text color={tierColor(tier)}>{tier}</Text>}
                <Text wrap="truncate">
                  {s.type} · {clip(s.description, Math.max(10, d.width - 20))}
                </Text>
              </Box>
            )
          })}
        </Box>
      </Box>

      <Box flexDirection="column">
        {rule('Browser', d.events.length > 0 ? String(d.events.length) : '')}
        <Box flexDirection="column" paddingLeft={2}>
          {d.events.length === 0 && <Text dimColor>No browser activity.</Text>}
          {d.events.map(ev => (
            <Text key={ev.id} dimColor wrap="truncate">
              {ev.agentId ? `[${ev.agentId.slice(0, 4)}] ` : ''}
              {ev.text}
            </Text>
          ))}
        </Box>
      </Box>
    </Box>
  )
}
