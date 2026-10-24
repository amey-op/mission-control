import { drawRule } from './parts'
import type { Drawn, Kit, SkillsActs, SkillsData } from './contract'

// Skills tab: find skills on skills.sh, the names suggested for the prompt, and every installed skill grouped by source.

export function drawSkills(kit: Kit, data: SkillsData, a: SkillsActs): Drawn {
  const { Box, Text, Button } = kit
  const sources = [...new Set(data.all.map(s => s.source))]
  const cap = data.isAll ? 1000 : 8

  const section = (title: string, right: string) => drawRule(kit, title, right)

  return (
    <Box flexDirection="column" gap={1}>
      <Box flexDirection="column">
        {section('skills.sh', '')}
        <Box flexDirection="column" paddingLeft={2}>
          <Text dimColor wrap="truncate">
            Claude scans this project, shortlists skills and installs only the ones you approve.
          </Text>
          <Box>
            <Button key="find2" label="Find skills for this project" variant="primary" onPress={a.find} />
          </Box>
        </Box>
      </Box>

      <Box flexDirection="column">
        {section('Suggested', data.suggested.length > 0 ? `${data.suggested.length}` : '')}
        <Box flexDirection="column" paddingLeft={2}>
          {data.suggested.length === 0 && <Text dimColor>Start typing a message and matches show up here.</Text>}
          {data.suggested.length > 0 && (
            <Box columnGap={1} flexWrap="wrap">
              {data.suggested.map(name => (
                <Button key={`rec-${name}`} label={name} onPress={() => a.insert(name)} />
              ))}
            </Box>
          )}
        </Box>
      </Box>

      {data.all.length === 0 && (
        <Box paddingLeft={2}>
          <Text dimColor>No skills found yet.</Text>
        </Box>
      )}

      {sources.map(src => {
        const rows = data.all.filter(s => s.source === src)
        return (
          <Box key={`src-${src}`} flexDirection="column">
            {section(src, `${rows.length}`)}
            <Box columnGap={1} flexWrap="wrap" paddingLeft={2}>
              {rows.slice(0, cap).map(s => (
                <Button key={`sk-${s.name}`} label={s.name} onPress={() => a.insert(s.name)} />
              ))}
            </Box>
          </Box>
        )
      })}

      {data.all.length > 0 && (
        <Box>
          <Button
            key="all"
            plain
            dimColor
            label={data.isAll ? 'show fewer' : 'show all skills'}
            onPress={a.toggleAll}
          />
        </Box>
      )}
    </Box>
  )
}
