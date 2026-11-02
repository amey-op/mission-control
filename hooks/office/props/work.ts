// Work floor: cubicles, desks, cream CRTs, chairs, whiteboard and the progress terminal.
import { C, INK, SHADOW, SHADOW_D, box, darken, door, doorOpen, lighten, r, shadow } from './kit'
import type { Prop } from './kit'
import { plantSmall } from './reviewer'

/** Cream CRT facing the camera. 18x19. */
export function crt(x: number, y: number, on = true): string {
  const g = on ? C.glassLit : C.glass
  let s = box(x, y, 18, 14, C.cream)
  s += r(x + 15, y + 2, 2, 11, C.creamShade) + r(x + 1, y + 12, 15, 1, C.creamShade)
  s += r(x + 2, y + 2, 13, 9, C.creamDeep) + r(x + 3, y + 3, 11, 7, g)
  if (on) {
    s += r(x + 4, y + 4, 6, 1, C.glow) + r(x + 4, y + 6, 8, 1, C.glow) + r(x + 4, y + 8, 4, 1, C.glow)
    s += r(x + 12, y + 8, 1, 1, '#b8e6a8')
  } else s += r(x + 4, y + 4, 3, 1, lighten(g, 0.25)) + r(x + 4, y + 5, 1, 2, lighten(g, 0.15))
  s += r(x + 13, y + 11, 2, 1, on ? '#7fd08a' : C.creamDeep)
  s += r(x + 6, y + 14, 6, 2, C.creamShade) + r(x + 5, y + 14, 1, 2, INK) + r(x + 12, y + 14, 1, 2, INK)
  s += box(x + 3, y + 16, 12, 3, C.cream)
  return s
}

/** Length of the lit screen's loop in seconds. */
export const CRT_RUN_SECONDS = 2
const RUN_WIDTHS = [6, 9, 4, 8, 5, 10, 7]
const RUN_FRAMES = 4

/** The working screen: lines of text scrolling up the glass of `crt(x, y, true)` one line at a time, a cursor
 *  blinking at the end of the newest, looping by SMIL (discrete opacity, no script). `begin` phases the loop. */
export function crtRun(x: number, y: number, begin = '0s'): string {
  const step = CRT_RUN_SECONDS / RUN_FRAMES
  let s = ''
  for (let k = 0; k < RUN_FRAMES; k++) {
    const keys = Array.from({ length: RUN_FRAMES }, (_, j) => (j === k ? '1' : '0'))
    const times = Array.from({ length: RUN_FRAMES }, (_, j) => String(Math.round((j * step * 1000) / CRT_RUN_SECONDS) / 1000))
    let g = r(x + 3, y + 3, 11, 7, C.glassLit)
    for (let l = 0; l < 3; l++) g += r(x + 4, y + 4 + l * 2, RUN_WIDTHS[(k + l) % RUN_WIDTHS.length] as number, 1, C.glow)
    const last = RUN_WIDTHS[(k + 2) % RUN_WIDTHS.length] as number
    if (k % 2 === 0 && last < 9) g += r(x + 5 + last, y + 8, 1, 1, '#b8e6a8')
    s += `<g opacity="${k === 0 ? 1 : 0}"><animate attributeName="opacity" values="${keys.join(';')}" keyTimes="${times.join(';')}" calcMode="discrete" dur="${CRT_RUN_SECONDS}s" begin="${begin}" repeatCount="indefinite"/>${g}</g>`
  }
  return s
}

/** Keyboard seen from above-front. 14x5. */
export function keyboard(x: number, y: number): string {
  let s = box(x, y, 14, 5, C.creamShade)
  for (let kx = 2; kx < 12; kx += 2) s += r(x + kx, y + 1, 1, 1, C.cream) + r(x + kx, y + 3, 1, 1, C.cream)
  return s + r(x + 3, y + 2, 8, 1, C.creamDeep)
}

/** White cubicle desk: lit top face over a closed front with a drawer stack. 48x28. */
export function cubicleDesk(x: number, y: number): string {
  let s = shadow(x + 1, y + 25, 46)
  s += box(x, y, 48, 13, C.desk)
  s += r(x + 3, y + 3, 42, 1, lighten(C.desk, 0.5))
  s += r(x + 1, y + 11, 46, 1, C.deskShade)
  s += box(x, y + 13, 48, 12, C.deskShade, INK)
  s += r(x + 3, y + 15, 26, 8, darken(C.deskShade, 0.1)) + r(x + 3, y + 15, 26, 1, lighten(C.deskShade, 0.3))
  s += r(x + 33, y + 15, 12, 3, darken(C.deskShade, 0.1)) + r(x + 33, y + 19, 12, 4, darken(C.deskShade, 0.1))
  s += r(x + 37, y + 16, 4, 1, INK) + r(x + 37, y + 20, 4, 1, INK)
  return s
}

/** Cubicle partition: lit top cap over a fabric face with vertical weave, trim and kick plate. 64x26. */
export function cubicleWall(x: number, y: number, w = 64): string {
  let s = box(x, y, w, 7, C.partLit)
  s += box(x, y + 6, w, 17, C.part)
  for (let fx = 2; fx < w - 2; fx += 3) s += r(x + fx, y + 8, 1, 13, darken(C.part, 0.2))
  s += r(x + 1, y + 8, w - 2, 1, lighten(C.part, 0.2)) + r(x, y + 22, w, 3, INK) + r(x + 1, y + 22, w - 2, 1, darken(C.part, 0.5))
  return s + shadow(x, y + 25, w, 3)
}

/** Cubicle side divider, seen end-on: a narrow lit cap and a tall dark face. 6 wide, h tall. */
export function cubicleDivider(x: number, y: number, h = 40): string {
  let s = shadow(x, y + h, 6, 2)
  s += box(x, y, 6, 5, C.partLit) + box(x, y + 4, 6, h - 4, C.part)
  for (let fy = 7; fy < h - 3; fy += 3) s += r(x + 2, y + fy, 2, 1, darken(C.part, 0.25))
  return s
}

/** Swivel chair, back and seat as the camera sees them. 16x22. */
export function officeChair(x: number, y: number): string {
  const seat = C.carpetDeep
  let s = shadow(x + 1, y + 19, 14, 3)
  s += box(x + 1, y, 14, 9, seat) + r(x + 3, y + 2, 10, 4, lighten(seat, 0.12))
  s += box(x, y + 9, 16, 5, seat) + r(x + 2, y + 11, 12, 1, lighten(seat, 0.18))
  s += r(x + 7, y + 14, 2, 4, '#3b4448') + r(x + 3, y + 18, 10, 1, INK)
  s += r(x + 2, y + 18, 2, 2, INK) + r(x + 7, y + 19, 2, 2, INK) + r(x + 12, y + 18, 2, 2, INK)
  return s
}

/** Wall whiteboard with three faint columns for the plan's sticky notes. 96x46. */
export function whiteboard(x: number, y: number): string {
  let s = box(x, y, 96, 40, '#cfd9dc')
  s += r(x + 3, y + 3, 90, 33, '#f4f8f7') + r(x + 3, y + 3, 90, 1, '#ffffff') + r(x + 3, y + 35, 90, 1, '#c8d4d6')
  s += r(x + 33, y + 6, 1, 28, '#d5dfe0') + r(x + 63, y + 6, 1, 28, '#d5dfe0')
  s += r(x + 6, y + 6, 24, 2, '#9fb3b8') + r(x + 36, y + 6, 24, 2, '#9fb3b8') + r(x + 66, y + 6, 24, 2, '#9fb3b8')
  s += r(x + 6, y + 9, 24, 1, '#d5dfe0') + r(x + 36, y + 9, 24, 1, '#d5dfe0') + r(x + 66, y + 9, 24, 1, '#d5dfe0')
  s += r(x + 6, y + 4, 8, 1, '#ffffff') + r(x + 88, y + 30, 3, 4, '#ffffff')
  s += box(x + 8, y + 40, 80, 4, '#aebbbe')
  s += r(x + 14, y + 41, 6, 2, '#3b6a9a') + r(x + 22, y + 41, 6, 2, '#a33a3a') + r(x + 30, y + 41, 6, 2, '#2c2f31')
  s += r(x + 66, y + 41, 8, 2, '#e6eded')
  return s + r(x + 2, y + 44, 92, 2, SHADOW)
}

/** Progress terminal: cream cabinet, a screen with five empty bin slots, keypad and floppy slot. 56x46. */
export function progressTerminal(x: number, y: number): string {
  let s = shadow(x + 2, y + 43, 52, 3)
  s += box(x, y, 56, 24, C.cream)
  s += r(x + 51, y + 2, 4, 21, C.creamShade) + r(x + 1, y + 22, 50, 1, C.creamShade)
  s += box(x + 4, y + 3, 44, 17, C.creamDeep) + r(x + 6, y + 5, 40, 13, C.glassLit)
  for (let b = 0; b < 5; b++) {
    const bx = x + 8 + b * 8
    s += r(bx, y + 8, 6, 8, '#0b2442') + r(bx, y + 8, 6, 1, C.glow) + r(bx, y + 15, 6, 1, C.glow)
    s += r(bx, y + 8, 1, 8, C.glow) + r(bx + 5, y + 8, 1, 8, C.glow)
  }
  s += r(x + 8, y + 6, 14, 1, C.glow)
  s += box(x + 2, y + 24, 52, 14, C.cream)
  s += r(x + 51, y + 26, 2, 11, C.creamShade)
  for (let ky = 0; ky < 3; ky++)
    for (let kx = 0; kx < 5; kx++) s += r(x + 6 + kx * 5, y + 27 + ky * 4, 4, 3, C.creamShade) + r(x + 6 + kx * 5, y + 27 + ky * 4, 4, 1, C.cream)
  s += r(x + 33, y + 28, 14, 2, INK) + r(x + 33, y + 28, 14, 1, C.creamDeep) + r(x + 34, y + 33, 3, 1, '#7fd08a')
  s += r(x + 5, y + 38, 6, 5, INK) + r(x + 45, y + 38, 6, 5, INK) + r(x + 5, y + 38, 6, 1, C.creamDeep) + r(x + 45, y + 38, 6, 1, C.creamDeep)
  return s
}

/** Round wall clock. 12x13. */
export function wallClock(x: number, y: number): string {
  let s = box(x, y, 12, 12, C.cream)
  s += r(x + 3, y + 3, 6, 6, '#f6faf8')
  s += r(x + 6, y + 3, 1, 4, INK) + r(x + 6, y + 6, 3, 1, INK) + r(x + 6, y + 6, 1, 1, '#a33a3a')
  return s + r(x + 2, y + 12, 8, 1, SHADOW)
}

/** Grey filing cabinet, three drawers. 20x30. */
export function filingCabinet(x: number, y: number): string {
  let s = shadow(x + 1, y + 27, 18, 3)
  s += box(x, y, 20, 8, C.creamShade)
  s += box(x, y + 7, 20, 20, C.creamShade) + r(x + 17, y + 9, 2, 17, C.creamDeep)
  for (let d = 0; d < 3; d++) {
    const dy = y + 9 + d * 6
    s += r(x + 2, dy, 15, 5, darken(C.creamShade, 0.08)) + r(x + 2, dy, 15, 1, lighten(C.creamShade, 0.3))
    s += r(x + 7, dy + 2, 5, 1, INK)
  }
  return s
}

/** A loose stack of paper. 10x6. */
export function paperStack(x: number, y: number): string {
  return (
    r(x + 1, y + 5, 9, 1, SHADOW_D) +
    box(x, y + 2, 9, 3, '#e9efee') +
    box(x + 1, y, 9, 3, '#f6faf8') +
    r(x + 3, y + 1, 5, 1, '#9fb3b8')
  )
}

/** Wastepaper bin. 10x12. */
export function wasteBin(x: number, y: number): string {
  return shadow(x, y + 10, 10, 2) + box(x, y, 10, 11, C.creamDeep) + r(x + 2, y + 3, 1, 6, lighten(C.creamDeep, 0.25)) + r(x + 1, y + 1, 8, 1, INK)
}

/** Work floor door in the mint wall. 24x34. */
export const workDoor = (x: number, y: number): string => door(x, y, '#9fb3b8', C.part)
/** The same door standing open. 24x34. */
export const workDoorOpen = (x: number, y: number): string => doorOpen(x, y, '#9fb3b8', C.part)

/** Coffee corner counter, a laminate top over a closed front. 40x36: 14 rows of headroom above the top for the machine and plant that stand on it. */
export function coffeeCounter(x: number, y0: number): string {
  const y = y0 + 14
  let s = shadow(x + 1, y + 20, 38)
  s += box(x, y, 40, 8, C.cream) + r(x + 3, y + 2, 34, 1, lighten(C.cream, 0.5))
  s += box(x, y + 8, 40, 12, C.creamShade) + r(x + 3, y + 11, 16, 6, C.creamDeep) + r(x + 22, y + 11, 15, 6, C.creamDeep)
  s += r(x + 11, y + 13, 3, 1, INK) + r(x + 28, y + 13, 3, 1, INK)
  return s
}

/** Drip coffee machine with a lit panel and a pot under the spout. 16x16. */
export function coffeeMaker(x: number, y: number): string {
  let s = box(x, y, 16, 14, C.creamShade) + r(x + 2, y + 2, 12, 3, '#566268') + r(x + 3, y + 3, 10, 1, '#9fd8cf')
  s += r(x + 3, y + 6, 2, 1, '#d85a4a') + r(x + 11, y + 6, 2, 1, '#7fd08a')
  s += r(x + 5, y + 8, 6, 2, INK) + r(x + 4, y + 10, 8, 4, C.glass) + r(x + 5, y + 12, 6, 2, C.wood)
  return s + r(x, y + 14, 16, 2, C.creamDeep)
}

/** Water cooler, a cream column with a blue bottle on top and two taps. 14x36. */
export function waterCooler(x: number, y: number): string {
  let s = shadow(x, y + 33, 14, 3)
  s += box(x + 2, y, 10, 11, '#9fd8cf') + r(x + 4, y + 2, 2, 6, lighten('#9fd8cf', 0.55))
  s += box(x, y + 11, 14, 21, C.cream) + r(x + 2, y + 14, 10, 1, C.creamDeep)
  s += r(x + 3, y + 17, 3, 2, '#4a8fd8') + r(x + 8, y + 17, 3, 2, '#d85a4a') + r(x + 4, y + 22, 6, 3, INK)
  return s + r(x + 1, y + 30, 12, 2, C.creamShade)
}

export const WORK_PROPS: Prop[] = [
  { id: 'work.crt', room: 'work', name: 'CRT, screen on', w: 18, h: 19, draw: (x, y) => crt(x, y, true) },
  { id: 'work.crtOff', room: 'work', name: 'CRT, screen off', w: 18, h: 19, draw: (x, y) => crt(x, y, false) },
  { id: 'work.keyboard', room: 'work', name: 'Keyboard', w: 14, h: 5, draw: keyboard },
  { id: 'work.desk', room: 'work', name: 'Cubicle desk', w: 48, h: 28, draw: cubicleDesk },
  { id: 'work.wall', room: 'work', name: 'Cubicle partition', w: 64, h: 28, draw: (x, y) => cubicleWall(x, y, 64) },
  { id: 'work.divider', room: 'work', name: 'Side divider', w: 6, h: 42, draw: (x, y) => cubicleDivider(x, y, 40) },
  { id: 'work.chair', room: 'work', name: 'Office chair', w: 16, h: 22, draw: officeChair },
  { id: 'work.whiteboard', room: 'work', name: 'Whiteboard', w: 96, h: 46, draw: whiteboard },
  { id: 'work.terminal', room: 'work', name: 'Progress terminal', w: 56, h: 46, draw: progressTerminal },
  { id: 'work.clock', room: 'work', name: 'Wall clock', w: 12, h: 13, draw: wallClock },
  { id: 'work.cabinet', room: 'work', name: 'Filing cabinet', w: 20, h: 30, draw: filingCabinet },
  { id: 'work.papers', room: 'work', name: 'Paper stack', w: 10, h: 6, draw: paperStack },
  { id: 'work.bin', room: 'work', name: 'Waste bin', w: 10, h: 12, draw: wasteBin },
  { id: 'work.coffeeCounter', room: 'work', name: 'Coffee counter', w: 40, h: 36, draw: coffeeCounter },
  { id: 'work.coffeeMaker', room: 'work', name: 'Coffee machine', w: 16, h: 16, draw: coffeeMaker },
  { id: 'work.plant', room: 'work', name: 'Small plant', w: 14, h: 16, draw: plantSmall },
  { id: 'work.waterCooler', room: 'work', name: 'Water cooler', w: 14, h: 36, draw: waterCooler },
  { id: 'work.door', room: 'work', name: 'Door', w: 24, h: 34, draw: workDoor },
]
