import type { Elements } from 'claude-code'

// Spike B: two ways to make the spike room clickable. Pure draw functions: no `$`, the kit and the picture are passed in.
// Svg is a leaf and its parts take no clicks, so a press has to live on a real Button somewhere.
//  (a) drawOverlay: the picture with an absolute Box of percent-sized Buttons laid over it. Needs the drawn size, which the
//      plugin cannot know (see docs/DESIGN.md): horizontally fair, vertically a guess.
//  (b) drawRoster: a strip of Buttons (one per spot) plus a notes list under the picture. Aligns with nothing, so it cannot drift.

export type HotspotKit = Pick<Elements['desktop'], 'Box' | 'Text' | 'Button'>

export type Spot = {
  id: string
  label: string
  /** room pixels, same space as hooks/office/spike.tsx (320x224) */
  x: number
  y: number
  w: number
  h: number
}

export const ROOM_W = 320
export const ROOM_H = 224

/** the spike room's two targets: the same rectangles spike.tsx wraps in its `hot` groups */
export const SPIKE_SPOTS: Spot[] = [
  { id: 'desk', label: 'Refinement terminal', x: 120, y: 100, w: 80, h: 52 },
  { id: 'door', label: 'Exit: not today', x: 268, y: 40, w: 36, h: 56 },
]

export type Note = { id: string; spot: string; text: string }

export type OverlayData = {
  spots: Spot[]
  /** the Svg element, drawn by the caller (drawSpike's picture) */
  picture: JSX.Element
}

export type RosterData = {
  spots: Spot[]
  notes: Note[]
  /** spot id, or null for none */
  selected: string | null
}

export type HotspotActions = {
  select: (id: string) => void
  openNote?: (id: string) => void
}

/** a room rectangle as percentages of the picture, rounded to whole percents, for Box width/height strings */
export function spotPct(s: Spot): { left: number; top: number; width: number; height: number } {
  return {
    left: Math.round((s.x / ROOM_W) * 100),
    top: Math.round((s.y / ROOM_H) * 100),
    width: Math.max(1, Math.round((s.w / ROOM_W) * 100)),
    height: Math.max(1, Math.round((s.h / ROOM_H) * 100)),
  }
}

const pct = (n: number): string => `${n}%`

/** (a) the picture with invisible Buttons over it. Spacers are percent Boxes; a spot's row is placed by top% then sized by height%. */
export function drawOverlay(kit: HotspotKit, d: OverlayData, a: HotspotActions): JSX.Element {
  const { Box, Button } = kit
  const sorted = [...d.spots].sort((p, q) => p.y - q.y || p.x - q.x)
  return (
    <Box flexDirection="column" key="hot-over">
      {d.picture}
      <Box position="absolute" top={0} left={0} width="100%" height="100%" flexDirection="column">
        {sorted.map(s => {
          const p = spotPct(s)
          return (
            <Box key={`ov-${s.id}`} position="absolute" top={0} left={0} width="100%" height="100%" flexDirection="column">
              <Box height={pct(p.top)} flexShrink={0} />
              <Box height={pct(p.height)} flexShrink={0}>
                <Box width={pct(p.left)} flexShrink={0} />
                <Box width={pct(p.width)} flexShrink={0}>
                  <Button key={`hot-${s.id}`} label=" " plain onPress={() => a.select(s.id)} />
                </Box>
              </Box>
            </Box>
          )
        })}
      </Box>
    </Box>
  )
}

/** (b) roster strip, then the notes of the selected spot (every note when none is selected), each a Button */
export function drawRoster(kit: HotspotKit, d: RosterData, a: HotspotActions): JSX.Element {
  const { Box, Button, Text } = kit
  const shown = d.selected === null ? d.notes : d.notes.filter(n => n.spot === d.selected)
  return (
    <Box flexDirection="column" key="hot-roster">
      <Box columnGap={2} flexWrap="wrap">
        {d.spots.map(s => (
          <Button
            key={`spot-${s.id}`}
            label={d.selected === s.id ? `▸ ${s.label}` : `  ${s.label}`}
            plain
            dimColor={d.selected !== s.id}
            onPress={() => a.select(s.id)}
          />
        ))}
      </Box>
      <Box flexDirection="column">
        {shown.length === 0 ? (
          <Text dimColor>No notes.</Text>
        ) : (
          shown.map(n => (
            <Button
              key={`note-${n.id}`}
              label={n.text}
              plain
              dimColor
              onPress={() => (a.openNote ? a.openNote(n.id) : a.select(n.spot))}
            />
          ))
        )}
      </Box>
    </Box>
  )
}
