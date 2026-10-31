// Break room: deliberately bare. One table, two hard chairs, a coffee machine, a door and a floor lamp.
import { C, INK, box, darken, door, doorOpen, lighten, r, shadow } from './kit'
import type { Prop } from './kit'

/** Plain laminate table, top and front. 40x26. */
export function breakTable(x: number, y: number): string {
  let s = shadow(x + 2, y + 23, 36)
  s += box(x, y, 40, 12, C.cream) + r(x + 3, y + 3, 34, 1, lighten(C.cream, 0.5))
  s += r(x + 2, y + 11, 36, 2, C.creamShade)
  s += r(x + 3, y + 13, 3, 10, C.creamDeep) + r(x + 34, y + 13, 3, 10, C.creamDeep)
  s += r(x + 3, y + 13, 1, 10, C.creamShade) + r(x + 34, y + 13, 1, 10, C.creamShade) + r(x + 3, y + 22, 3, 1, INK) + r(x + 34, y + 22, 3, 1, INK)
  return s
}

/** Hard moulded chair. 16x20. */
export function breakChair(x: number, y: number): string {
  const S = darken(C.creamShade, 0.18)
  let s = shadow(x + 1, y + 17, 14, 3)
  s += box(x + 1, y, 14, 9, S) + r(x + 3, y + 2, 10, 1, lighten(S, 0.3))
  s += box(x, y + 9, 16, 5, S)
  s += r(x + 2, y + 14, 2, 5, INK) + r(x + 12, y + 14, 2, 5, INK)
  return s
}

/** Floor lamp, a plain white tube on a stand. 8x34. */
export function floorLamp(x: number, y: number): string {
  return shadow(x, y + 31, 8, 3) + box(x + 2, y, 4, 24, '#f4f8f7') + r(x + 3, y + 1, 1, 20, '#ffffff') + r(x + 3, y + 24, 2, 7, '#566268') + box(x, y + 30, 8, 2, '#566268')
}

/** Break room door. 24x34. */
export const breakDoor = (x: number, y: number): string => door(x, y, C.creamShade, C.creamDeep)
/** The same door standing open. 24x34. */
export const breakDoorOpen = (x: number, y: number): string => doorOpen(x, y, C.creamShade, C.creamDeep)

/** Water and coffee machine, a plain cabinet with a tap and a lit panel. 24x40. */
export function coffeeMachine(x: number, y: number): string {
  let s = shadow(x + 1, y + 37, 22, 3)
  s += box(x, y, 24, 36, C.creamShade) + r(x + 3, y + 3, 18, 8, '#566268') + r(x + 4, y + 4, 16, 6, '#9fd8cf')
  s += r(x + 5, y + 14, 4, 2, '#d85a4a') + r(x + 11, y + 14, 4, 2, '#4a8fd8')
  s += r(x + 8, y + 19, 8, 3, INK) + r(x + 6, y + 24, 12, 8, C.creamDeep) + r(x + 8, y + 26, 8, 5, lighten(C.cream, 0.5))
  return s
}

export const BREAK_PROPS: Prop[] = [
  { id: 'break.table', room: 'break', name: 'Table', w: 40, h: 26, draw: breakTable },
  { id: 'break.chair', room: 'break', name: 'Hard chair', w: 16, h: 20, draw: breakChair },
  { id: 'break.lamp', room: 'break', name: 'Floor lamp', w: 8, h: 34, draw: floorLamp },
  { id: 'break.machine', room: 'break', name: 'Coffee machine', w: 24, h: 40, draw: coffeeMachine },
  { id: 'break.door', room: 'break', name: 'Door', w: 24, h: 34, draw: breakDoor },
]
