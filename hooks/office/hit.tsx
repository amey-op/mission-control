import type { Elements } from 'claude-code'

import type { Item, OfficeSel } from '../../types'
import type { Activity, Person } from './people'

// Picking things in the Office. Pure draw module: no `$`, the kit is passed in (like hotspots.tsx).
// A roster strip of Buttons (one per person) and a list of Buttons (one per plan item); pressing selects.
// Selection lives in the $.state atom 'officeSel'. Widths are whole percents only.

export type HitKit = Pick<Elements['desktop'], 'Box' | 'Text' | 'Button'>

export type HitData = {
  people: readonly Person[]
  items: readonly Item[]
  selected: OfficeSel
}

export type HitActions = {
  select: (sel: NonNullable<OfficeSel>) => void
}

/** the tool bubble icon as plain text, one per activity */
export const ACTIVITY_ICON: Record<Activity, string> = {
  search: '[?]',
  web: '[@]',
  bash: '[>_]',
  edit: '[/]',
  read: '[=]',
  idle: '[ ]',
}

/** whole-number percent width of one of `count` equal cells (at least 1%) */
export function cellPct(count: number): string {
  return `${Math.max(1, Math.floor(100 / Math.max(1, count)))}%`
}

export function personLabel(p: Person, on: boolean): string {
  return `${on ? '▸' : ' '} ${ACTIVITY_ICON[p.activity]} ${p.name} · ${p.role}`
}

export function noteLabel(it: Item, on: boolean): string {
  return `${on ? '▸' : ' '} ${it.id} ${it.title}`
}

export function drawHit(kit: HitKit, d: HitData, a: HitActions): JSX.Element {
  const { Box, Button, Text } = kit
  const w = cellPct(d.people.length)
  const isSel = (kind: 'person' | 'note', id: string): boolean => d.selected?.kind === kind && d.selected.id === id
  return (
    <Box flexDirection="column" key="hit">
      <Box flexWrap="wrap" width="100%">
        {d.people.map(p => (
          <Box key={`pbox-${p.id}`} width={w}>
            <Button
              key={`person-${p.id}`}
              label={personLabel(p, isSel('person', p.id))}
              plain
              dimColor={!isSel('person', p.id)}
              onPress={() => a.select({ kind: 'person', id: p.id })}
            />
          </Box>
        ))}
      </Box>
      <Box flexDirection="column" width="100%">
        {d.items.length === 0 ? (
          <Text dimColor>No notes.</Text>
        ) : (
          d.items.map(it => (
            <Button
              key={`note-${it.id}`}
              label={noteLabel(it, isSel('note', it.id))}
              plain
              dimColor={!isSel('note', it.id)}
              onPress={() => a.select({ kind: 'note', id: it.id })}
            />
          ))
        )}
      </Box>
    </Box>
  )
}
