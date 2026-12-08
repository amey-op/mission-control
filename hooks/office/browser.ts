import type { Item } from '../../types'
import { planMoves, stage, trackEnd } from './anim'
import type { Plan, Seat, Track } from './anim'
import { STATION_BY_ID } from './map'
import { buildPeople, CHARACTERS } from './people'
import type { PeopleInput, Person } from './people'
import { nameMap, sayMap } from './say'
import { floorFrames } from './scene'
import { SPRITE_H, SPRITE_W } from './sprites/index'

type RenderInput = Pick<PeopleInput, 'items' | 'agents' | 'planState'> & {
  clock: number
  prev?: { items: readonly Item[]; people: readonly Person[]; seats: readonly Seat[]; tracks?: readonly Track[] }
}

type Hit = { id: string; name: string; itemId?: string; x: number; y: number; w: number; h: number }

export function render({ items, agents, planState, clock, prev }: RenderInput) {
  const people = buildPeople({ items, agents, planState })
  const { seats, tracks }: Plan = prev
    ? planMoves(prev, { items, people }, clock, prev.tracks?.filter(track => trackEnd(track) > clock))
    : { seats: stage(people), tracks: [] }
  const names = nameMap(people)
  const say = sayMap(people)
  const reviewer = people.find(p => p.id === 'reviewer')
  if (reviewer?.itemId !== undefined) say.set(reviewer.id, `? reviewing ${reviewer.itemId}`)

  const hits: Hit[] = []
  for (const seat of seats) {
    const station = STATION_BY_ID.get(seat.station)
    if (!station) continue
    const name = names.get(seat.id) ?? CHARACTERS[seat.role]
    names.set(seat.id, name)
    hits.push({
      id: seat.id,
      name,
      ...(seat.itemId === undefined ? {} : { itemId: seat.itemId }),
      x: station.x - SPRITE_W / 2,
      y: station.y - SPRITE_H,
      w: SPRITE_W,
      h: SPRITE_H,
    })
  }

  const ledger = { done: items.filter(item => item.status === 'done').length, total: items.length }
  const frames = floorFrames({ clock, seats, tracks, names, say, notes: items, ledger })
  return { frames, people, seats, tracks, hits }
}
