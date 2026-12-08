import type { Elements } from 'claude-code'

import type { Item, OfficeFloor, OfficeSel } from '../../types'
import { planMoves } from './anim'
import type { Seat, Track } from './anim'
import { drawApprove } from './approve'
import { drawCrt } from './crt'
import { drawHit } from './hit'
import { errandSay, idleErrands } from './idle'
import { FLOOR_W, STATION_BY_ID } from './map'
import type { LedgerInfo } from './ledgerwall'
import { terminalSvg, HEIGHT as TERMINAL_H, WIDTH as TERMINAL_W } from './terminal'
import { CHARACTERS } from './people'
import type { Person } from './people'
import { quipFor } from './quips'
import { nameMap, sayMap } from './say'
import type { SaidCall } from './say'
import { FRAME_REGIONS, floorFrames } from './scene'
import type { TranscriptMessage } from './transcript'
import { layout, whiteboardSvg } from './whiteboard'
import type { Moves } from './whiteboard'

// The Office tab (X1): the floor with its people, the whiteboard and the plan terminal side by side, Approve and
// Reject while a plan is proposed, the roster and notes for picking, and the CRT panel for whatever is picked.
// Pure draw module: register.tsx passes the kit, the live board data and the actions.

export type OfficeKit = Pick<Elements['desktop'], 'Box' | 'Text' | 'Button' | 'Svg' | 'Input'>

export type OfficeData = {
  /** pane width in CSS pixels */
  px: number
  /** seconds on the scene clock */
  clock: number
  goal: string
  /** the plan state, null when there is no plan */
  state: string | null
  items: readonly Item[]
  people: readonly Person[]
  seats: readonly Seat[]
  tracks: readonly Track[]
  /** the whiteboard's animation arguments */
  moves: Moves
  selected: OfficeSel
  /** the CRT for the selection, null when nothing is picked */
  crt: { name: string; messages: readonly TranscriptMessage[] | null } | null
  /** the latest tool call of the main chat and of each agent, for the say bubbles */
  calls?: readonly SaidCall[]
  /** the run's cost and progress for the head's office wall display */
  ledger?: LedgerInfo
}

/** Where a person is, said in words for the roster, by the station they rest at (none: at their desk). */
export function whereOf(seats: readonly Seat[]): Map<string, string> {
  const out = new Map<string, string>()
  for (const s of seats) {
    const st = STATION_BY_ID.get(s.station)
    if (!st || s.id === 'head' || s.id === 'reviewer' || s.role === 'manager') continue
    if (st.room === 'reviewer') out.set(s.id, 'with the Reviewer')
    else if (st.room === 'break') out.set(s.id, 'in the break room')
    else if (st.room === 'head') out.set(s.id, "at the head's office")
    else if (s.station.startsWith('coffee.')) out.set(s.id, 'on coffee')
  }
  return out
}

/** Seconds a break-room quip stays before the next one (it changes when the picture is next drawn). */
export const QUIP_SECONDS = 30

/** What the floor says and the names on the plates: each person's latest action or state, a quip for anyone on a
 *  break in the break room, and a name for everyone (stand-ins go by their role's character). */
export function floorTalk(d: Pick<OfficeData, 'people' | 'seats' | 'clock' | 'calls'>): { say: Map<string, string>; names: Map<string, string> } {
  const say = sayMap(d.people, d.calls ?? [])
  // The Reviewer says which item is under review
  const reviewer = d.people.find(p => p.id === 'reviewer')
  if (reviewer?.itemId !== undefined) say.set(reviewer.id, `? reviewing ${reviewer.itemId}`)
  const names = nameMap(d.people)
  for (const s of d.seats) {
    if (!names.has(s.id)) names.set(s.id, CHARACTERS[s.role])
    if (s.id.startsWith('idle:') && STATION_BY_ID.get(s.station)?.kind === 'break') say.set(s.id, quipFor(s.id, Math.floor(d.clock / QUIP_SECONDS)))
  }
  return { say, names }
}

export type OfficeActions = {
  select: (sel: NonNullable<OfficeSel>) => void
  /** unpick whoever or whatever is picked */
  clear?: () => void
  approve: () => void
  reject: () => void
  steer: (note: string) => void
}

/** gap between the whiteboard and the terminal, CSS pixels */
export const GAP_PX = 16

/** Width and height in CSS pixels for an SVG of markup size w × h drawn `px` wide. */
export function svgSize(px: number, w: number, h: number): { width: number; height: number } {
  const width = Math.max(1, Math.round(px))
  return { width, height: Math.max(1, Math.round((width * h) / w)) }
}

/** The whiteboard gets 60% of the row and the terminal the rest, less the gap. */
export function splitRow(px: number): { board: number; terminal: number } {
  const usable = Math.max(2, Math.round(px) - GAP_PX)
  const board = Math.round(usable * 0.6)
  return { board, terminal: usable - board }
}

/** What changes the floor: each item's status, rework and owner, and each person's role, item and activity. */
export function floorSig(items: readonly Item[], people: readonly Person[]): string {
  return JSON.stringify([
    items.map(i => [i.id, i.status, i.rework, i.owner ?? '']),
    people.map(p => [p.id, p.role, p.itemId ?? '', p.activity]),
  ])
}

/** The floor after the board moved to `items`/`people` at clock `now`: the same floor when nothing changed, else new seats
 *  and the walks from the old floor (unfinished walks are finished first, see anim.ts planMoves). */
/** Whether a saved floor only names stations the map still has (a floor saved before a map change may not). */
export function floorFits(f: OfficeFloor): boolean {
  const has = (id: string | undefined) => id === undefined || STATION_BY_ID.has(id)
  return (f.seats as Seat[]).every(s => has(s.station) && has(s.desk)) && (f.tracks as Track[]).every(t => has(t.from) && has(t.to) && has(t.hold))
}

export function nextFloor(saved: OfficeFloor | null, items: readonly Item[], people: readonly Person[], now: number): OfficeFloor {
  // a floor from an older map starts over rather than failing to draw
  const prev = saved !== null && floorFits(saved) ? saved : null
  const sig = floorSig(items, people)
  if (prev !== null && prev.sig === sig) return prev
  const old = prev === null ? { items: [], people: [] } : { items: prev.items, people: prev.people as Person[], seats: prev.seats as Seat[] }
  const plan = planMoves(old, { items, people }, now, prev === null ? [] : (prev.tracks as Track[]))
  return { sig, items: [...items], people: [...people], seats: plan.seats, tracks: plan.tracks, prevItems: prev?.items ?? [], at: now }
}

/** The name the CRT shows for the selection; null when it points at nobody that exists. */
export function selectionName(sel: OfficeSel, people: readonly Person[], items: readonly Item[]): string | null {
  if (sel === null) return null
  if (sel.kind === 'person') return people.find(p => p.id === sel.id)?.name ?? null
  const it = items.find(i => i.id === sel.id)
  return it === undefined ? null : `${it.id} ${it.title}`
}

/** The person behind the selection: the person picked, or the owner of the note picked. */
export function selectedPerson(sel: OfficeSel, people: readonly Person[]): Person | undefined {
  if (sel === null) return undefined
  return sel.kind === 'person' ? people.find(p => p.id === sel.id) : people.find(p => p.itemId === sel.id)
}

/** Whose chat the CRT shows for the selection: the main chat for the head, the worker's own chat (a subagent) for a
 *  person working or a note whose item an agent took, finished or not; null for someone running nothing (a stand-in,
 *  the Manager) or a note nobody has taken. */
export function crtSource(sel: OfficeSel, people: readonly Person[], items: readonly Item[]): 'main' | { agentId: string } | null {
  if (sel === null) return null
  if (sel.kind === 'person') {
    const p = people.find(x => x.id === sel.id)
    if (p === undefined) return null
    if (p.id === 'head') return 'main'
    return p.agentId === undefined ? null : { agentId: p.agentId }
  }
  const it = items.find(i => i.id === sel.id)
  return it?.ownerKind === 'agent' && it.owner ? { agentId: it.owner } : null
}

/** The Office tab: the floor at the full width of the pane, a strip to approve or reject a waiting plan, and the
 *  roster and CRT for whoever is picked. The whiteboard and the terminal have their own tab (drawBoardTab). Throws only
 *  if a part does; the caller falls back to the classic Board then. */
export function drawOffice(kit: OfficeKit, d: OfficeData, a: OfficeActions): JSX.Element {
  const { Box, Svg, Text } = kit
  // The floor is two stacked images with separate size budgets. Idle stand-ins can wander to the coffee corner.
  const errands = idleErrands(d.seats, d.tracks, d.clock)
  const talk = floorTalk(d)
  for (const [id, line] of errandSay(errands)) talk.say.set(id, line)
  const floor = floorFrames({
    clock: d.clock,
    seats: d.seats,
    tracks: [...d.tracks, ...errands],
    notes: d.items,
    ...talk,
    ...(d.selected?.kind === 'person' ? { selected: d.selected.id } : {}),
    ...(d.ledger ? { ledger: d.ledger } : {}),
  })
  const approve = drawApprove(kit, { state: d.state, goal: d.goal, itemCount: d.items.length }, { approve: a.approve, reject: a.reject })
  return (
    <Box flexDirection="column" gap={1} key="office">
      <Text dimColor>Open the Office app</Text>
      {approve}
      {/* who to pick and their chat come first, where they are seen without scrolling past the floor */}
      {drawHit(kit, { people: d.people, items: d.items, selected: d.selected, where: whereOf(d.seats) }, { select: a.select, ...(a.clear ? { clear: a.clear } : {}) })}
      {d.crt === null ? null : drawCrt(kit, { name: d.crt.name, messages: d.crt.messages }, { steer: a.steer })}
      <Box key="office-floor" flexDirection="column">
        {FRAME_REGIONS.map((reg, i) => (
          <Svg
            key={`office-floor-${i}`}
            source={floor[i] as string}
            alt={i === 0 ? 'The office floor, upper part: the work floor with people at their desks' : 'The office floor, lower part: the head office, the reviewer room and the break room'}
            {...svgSize(d.px, FLOOR_W, reg.y1 - reg.y0)}
          />
        ))}
      </Box>
    </Box>
  )
}

/** The Whiteboard tab: the plan's sticky notes and the plan terminal side by side, with Approve and Reject. They
 *  live on their own tab so the floor can use the whole pane. */
export function drawBoardTab(kit: OfficeKit, d: OfficeData, a: Pick<OfficeActions, 'approve' | 'reject'>): JSX.Element {
  const { Box, Svg } = kit
  const row = splitRow(d.px)
  const wb = layout(d.items)
  const board = whiteboardSvg(d.items, d.moves)
  const terminal = terminalSvg(d.goal || 'NO PLAN', d.items)
  const approve = drawApprove(kit, { state: d.state, goal: d.goal, itemCount: d.items.length }, { approve: a.approve, reject: a.reject })
  return (
    <Box flexDirection="column" gap={1} key="office-boards">
      {approve}
      <Box key="office-row" columnGap={2}>
        <Svg key="office-whiteboard" source={board} alt="The whiteboard: the plan's notes in To do, Doing, Review and Done" {...svgSize(row.board, wb.width, wb.height)} />
        <Svg key="office-terminal" source={terminal} alt="The plan terminal: the plan as five bins and a progress bar" {...svgSize(row.terminal, TERMINAL_W, TERMINAL_H)} />
      </Box>
    </Box>
  )
}
