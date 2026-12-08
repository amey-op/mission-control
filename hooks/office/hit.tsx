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
  /** person id to where they are right now ('with the Reviewer', 'in the break room', "at the head's office", 'on coffee');
   *  a person not in it shows as working or idle by their activity */
  where?: ReadonlyMap<string, string>
}

export type HitActions = {
  select: (sel: NonNullable<OfficeSel>) => void
  /** unpick (the 'close' button shows only while someone or something is picked) */
  clear?: () => void
}

export const ROSTER_HEADING = 'Click someone to see what they are doing'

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

/** a short state: where they are if known, else with the Reviewer (handed in), working or idle */
export function personState(p: Person, where?: ReadonlyMap<string, string>): string {
  return where?.get(p.id) ?? (p.waiting ? 'with the Reviewer' : p.activity === 'idle' ? 'idle' : 'working')
}

export function personLabel(p: Person, on: boolean, where?: ReadonlyMap<string, string>): string {
  return `${on ? '▸' : ' '} ${ACTIVITY_ICON[p.activity]} ${p.name} · ${p.role} · ${personState(p, where)}`
}

export function noteLabel(it: Item, on: boolean): string {
  return `${on ? '▸' : ' '} ${it.id} ${it.title}`
}

export function drawHit(kit: HitKit, d: HitData, a: HitActions): JSX.Element {
  const { Box, Button, Text } = kit
  const w = cellPct(Math.min(d.people.length, 2))
  const isSel = (kind: 'person' | 'note', id: string): boolean => d.selected?.kind === kind && d.selected.id === id
  return (
    <Box flexDirection="column" key="hit">
      <Box width="100%">
        <Text bold>{ROSTER_HEADING}</Text>
        {d.selected && a.clear ? <Button key="close" label="  [close]" plain onPress={a.clear} /> : null}
      </Box>
      <Box flexWrap="wrap" width="100%">
        {d.people.map(p => (
          <Box key={`pbox-${p.id}`} width={w}>
            <Button
              key={`person-${p.id}`}
              label={personLabel(p, isSel('person', p.id), d.where)}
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
