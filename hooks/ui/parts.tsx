import { C } from '../theme'
import type { Drawn, Kit } from './contract'

// Layout pieces that hold up on every surface, including the desktop's proportional font:
// widths are real layout (Box), never padding with spaces.

/** "── TITLE ────────────  right": the dashes fill the room that is left and clip themselves, so nothing wraps. */
export function drawRule(kit: Kit, title: string, right = ''): Drawn {
  const { Box, Text } = kit
  return (
    <Box>
      <Text dimColor>── </Text>
      <Text bold color={C.amber}>
        {title.toUpperCase()}
      </Text>
      <Text dimColor> </Text>
      <Box flexGrow={1} overflow="hidden">
        <Text dimColor wrap="truncate">
          {'─'.repeat(300)}
        </Text>
      </Box>
      {right === '' ? null : <Text> {right}</Text>}
    </Box>
  )
}

/** A full-width thin line. */
export function drawLine(kit: Kit): Drawn {
  const { Box, Text } = kit
  return (
    <Box overflow="hidden">
      <Text dimColor wrap="truncate">
        {'─'.repeat(300)}
      </Text>
    </Box>
  )
}

export type Cell = {
  text: string
  /** fixed width in cells; leave out for the one cell that takes the rest of the row */
  width?: number
  align?: 'left' | 'right'
  color?: string
  dim?: boolean
  bold?: boolean
}

/** One table row of fixed-width cells; the cell without a width stretches. */
export function drawRow(kit: Kit, cells: Cell[], key?: string): Drawn {
  const { Box, Text } = kit
  return (
    <Box key={key} columnGap={1}>
      {cells.map((c, i) => (
        <Box
          key={`c${i}`}
          width={c.width}
          flexGrow={c.width === undefined ? 1 : 0}
          flexShrink={c.width === undefined ? 1 : 0}
          justifyContent={c.align === 'right' ? 'flex-end' : 'flex-start'}
          overflow="hidden"
        >
          <Text wrap="truncate" dimColor={c.dim} color={c.color} bold={c.bold}>
            {c.text}
          </Text>
        </Box>
      ))}
    </Box>
  )
}
