import type { Elements } from 'claude-code'

// Spike A: a 320x224 pixel room as ONE interactive SVG for the desktop pane.
// Pure: no `$`, no state. register.tsx (wired by the lead later) resolves the kit and calls drawSpike.
// Everything moves by SMIL inside the markup (the interactive frame has no script), so the pane never has to redraw to animate.

export type SpikeKit = Pick<Elements['desktop'], 'Box' | 'Text' | 'Svg'>
export type SpikeData = {
  /** pixels the pane can give the picture across; the scale is the largest whole number of 320s that fits (1 to 4) */
  width: number
  /** where the loop is, in ms: a redraw passes the same clock so the walk resumes instead of restarting */
  phaseMs: number
}

export const ROOM_W = 320
export const ROOM_H = 224
export const LOOP_MS = 16000
export const SVG_BUDGET = 131072

const INK = '#1b1a17'
const WALL = '#c9bfa4'
const WALL_D = '#b3a98e'
const FLOOR_A = '#8a9a8c'
const FLOOR_B = '#7d8d80'
const WOOD = '#8b5a2b'
const WOOD_D = '#6b4220'
const CREAM = '#e8dfc4'
const SKIN = '#e3b88f'
const SUIT = '#2f4a63'
const SUIT_D = '#223548'
const TIE = '#a8342b'
const SCREEN = '#9fd8b0'

const px = (n: number): number => Math.round(n)
const r = (x: number, y: number, w: number, h: number, fill: string): string =>
  `<rect x="${px(x)}" y="${px(y)}" width="${px(w)}" height="${px(h)}" fill="${fill}"/>`

export function spikeScale(width: number): number {
  return Math.max(1, Math.min(4, Math.floor(width / ROOM_W)))
}

function sprite(): { stand: string; legsA: string; legsB: string } {
  // 8 wide, 16 tall, origin top-left of the figure
  const body =
    r(2, 0, 4, 2, INK) +
    r(2, 2, 4, 4, SKIN) +
    r(3, 3, 1, 1, INK) +
    r(5, 3, 1, 1, INK) +
    r(1, 6, 6, 6, SUIT) +
    r(0, 6, 1, 5, SUIT_D) +
    r(7, 6, 1, 5, SUIT_D) +
    r(3, 6, 2, 1, CREAM) +
    r(4, 7, 1, 4, TIE)
  const legsA = r(1, 12, 3, 4, SUIT_D) + r(4, 12, 3, 2, SUIT_D) + r(1, 15, 3, 1, INK)
  const legsB = r(1, 12, 3, 2, SUIT_D) + r(4, 12, 3, 4, SUIT_D) + r(4, 15, 3, 1, INK)
  return { stand: body, legsA, legsB }
}

function furniture(): string {
  let s = ''
  // back wall, skirting, floor bands
  s += r(0, 0, 320, 96, WALL) + r(0, 88, 320, 8, WALL_D)
  for (let y = 96; y < 224; y += 16) s += r(0, y, 320, 16, (y / 16) % 2 === 0 ? FLOOR_A : FLOOR_B)
  for (let x = 0; x < 320; x += 32) s += r(x, 96, 1, 128, FLOOR_B)
  // window
  s += r(40, 16, 64, 40, INK) + r(42, 18, 28, 36, '#8fb6d4') + r(74, 18, 28, 36, '#8fb6d4') + r(70, 18, 4, 36, INK)
  // wall clock
  s += r(252, 16, 16, 16, INK) + r(254, 18, 12, 12, CREAM) + r(259, 20, 2, 6, INK) + r(259, 25, 5, 2, INK)
  // desk with cream CRT
  s += r(120, 120, 80, 8, WOOD) + r(120, 128, 80, 2, WOOD_D) + r(124, 130, 6, 22, WOOD_D) + r(190, 130, 6, 22, WOOD_D)
  s += r(144, 100, 28, 20, CREAM) + r(147, 103, 22, 14, INK) + r(149, 105, 18, 10, SCREEN) + r(152, 120, 12, 2, CREAM)
  // door
  s += r(268, 40, 36, 56, WOOD_D) + r(270, 42, 32, 52, WOOD) + r(296, 68, 3, 3, CREAM)
  // plant
  s += r(20, 172, 14, 14, WOOD_D) + r(22, 156, 10, 16, '#4f7a4a') + r(18, 160, 4, 8, '#4f7a4a') + r(32, 162, 4, 8, '#4f7a4a')
  // filing cabinet
  s += r(224, 128, 24, 40, '#6e7479') + r(226, 132, 20, 14, '#8a9096') + r(226, 150, 20, 14, '#8a9096') + r(234, 138, 4, 2, INK) + r(234, 156, 4, 2, INK)
  return s
}

// Hover: a <title> gives the native tooltip, and CSS :hover (the interactive frame allows it) shows a drawn bubble.
function hotspot(cls: string, tip: string, x: number, y: number, w: number, h: number, bx: number, by: number): string {
  const bw = tip.length * 4 + 6
  const bubble =
    `<g class="tip">${r(bx, by, bw, 11, INK)}${r(bx + 1, by + 1, bw - 2, 9, CREAM)}` +
    `<text x="${px(bx + 3)}" y="${px(by + 8)}" font-size="6" font-family="monospace" fill="${INK}">${tip}</text></g>`
  return `<g class="hot ${cls}"><title>${tip}</title><rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#000" fill-opacity="0"/>${bubble}</g>`
}

function walker(phaseMs: number): string {
  const sp = sprite()
  const begin = `-${(((phaseMs % LOOP_MS) + LOOP_MS) % LOOP_MS) / 1000}s`
  const steps = 64 // 4px each, 8 per second: 8s out, 8s back
  const xs: number[] = []
  for (let i = 0; i < steps; i++) xs.push(24 + i * 4)
  const out = xs.map(x => `${x} 150`)
  const back = xs.slice().reverse().map(x => `${x} 150`)
  const all = out.concat(back)
  const keyTimes = all.map((_, i) => (i / all.length).toFixed(4)).join(';')
  const motion = `<animateTransform attributeName="transform" type="translate" calcMode="discrete" dur="16s" begin="${begin}" repeatCount="indefinite" keyTimes="${keyTimes}" values="${all.join(';')}"/>`
  const legs =
    `<g>${sp.legsA}<animate attributeName="visibility" calcMode="discrete" values="visible;hidden" keyTimes="0;0.5" dur="0.25s" begin="${begin}" repeatCount="indefinite"/></g>` +
    `<g visibility="hidden">${sp.legsB}<animate attributeName="visibility" calcMode="discrete" values="hidden;visible" keyTimes="0;0.5" dur="0.25s" begin="${begin}" repeatCount="indefinite"/></g>`
  // facing: right on the way out, mirrored on the way back
  const face = (flip: boolean): string =>
    `<g${flip ? ' transform="translate(8 0) scale(-1 1)"' : ''} visibility="${flip ? 'hidden' : 'visible'}">${sp.stand}${legs}` +
    `<animate attributeName="visibility" calcMode="discrete" values="${flip ? 'hidden;visible' : 'visible;hidden'}" keyTimes="0;0.5" dur="16s" begin="${begin}" repeatCount="indefinite"/></g>`
  return (
    `<g class="hot walker" transform="translate(24 150)"><title>Mark S., Macrodata Refinement. Walking the floor.</title>` +
    `${motion}${face(false)}${face(true)}</g>`
  )
}

export function spikeSource(d: SpikeData): string {
  const s = spikeScale(d.width)
  const style = '<style>.tip{visibility:hidden}.hot:hover .tip{visibility:visible}</style>'
  const body =
    furniture() +
    hotspot('desk', 'Refinement terminal', 120, 100, 80, 52, 112, 84) +
    hotspot('door', 'Exit: not today', 268, 40, 36, 56, 232, 26) +
    walker(d.phaseMs)
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${ROOM_W * s}" height="${ROOM_H * s}" viewBox="0 0 ${ROOM_W} ${ROOM_H}" ` +
    `shape-rendering="crispEdges" style="image-rendering:pixelated">${style}${body}</svg>`
  )
}

export function drawSpike(kit: SpikeKit, d: SpikeData): JSX.Element {
  const { Box, Svg } = kit
  // an interactive Svg is a frame: without a width it stays at the browser's 300px default, so pass the markup's width and let the pane clamp it
  return (
    <Box flexDirection="column">
      <Svg
        source={spikeSource(d)}
        alt="A small pixel office room with a desk, a door and one worker walking back and forth"
        width={d.width}
        height={Math.round((d.width * ROOM_H) / ROOM_W)}
        isInteractive
      />
    </Box>
  )
}
