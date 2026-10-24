// Camera mock: ONE static SVG of the four rooms seen three-quarter top-down, the Munder Difflin angle
// (angle only; the art is our own). Flat floor tiles, each room's back wall drawn as a front-facing strip
// at its top, furniture showing its top face and its front face, people front-facing at 24x32.
// Pure: no state, no `$`. Integer coordinates only. Colors come from the plan's palette table (3.1).

export const CAMERA_W = 640
export const CAMERA_H = 256
export const CAMERA_SVG_BUDGET = 131072

const INK = '#1b1a17'
const WALL = '#EEF0EC'
const WALL_D = '#C9CDC7'
const WALL_TOP = '#AEB4AE'
const LINO = '#D5DAD4'
const LINO_D = '#C4CAC3'
const CARPET = '#5F8C63'
const CARPET_D = '#46694A'
const WOOD = '#8A5A3B'
const WOOD_L = '#A06E4B'
const WOOD_D = '#6A4129'
const PANEL = '#7C8CA0'
const PANEL_L = '#97A6B8'
const PANEL_D = '#5C6B86'
const CRT = '#09191C'
const PHOS = '#7FE4D4'
const CRT_BODY = '#CFCBBE'
const CRT_BODY_D = '#A9A598'
const NAVY = '#232C44'
const SHIRT = '#ECEEEA'
const BADGE = '#3F78B8'
const TIE = '#5C6B86'
const HELLY = '#2D5A46'
const BURT = '#4F77A3'
const COBEL_HAIR = '#CDD0D3'
const CASEY_HAIR = '#18161B'
const SKIN = '#E3B88F'
const LEAF = '#3F7A4A'
const LEAF_L = '#5E9A5E'
const POT = '#9A5B3C'

const WALL_H = 32
const TOP = 16
const BOT = 240

const r = (x: number, y: number, w: number, h: number, fill: string) =>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}"/>`

type Room = { x: number; w: number; floor: string; floorD: string; name: string }
const ROOMS: Room[] = [
  { name: 'mdr', x: 16, w: 256, floor: LINO, floorD: LINO_D },
  { name: 'head', x: 288, w: 112, floor: CARPET, floorD: CARPET_D },
  { name: 'wellness', x: 416, w: 112, floor: CARPET, floorD: CARPET_D },
  { name: 'break', x: 544, w: 80, floor: LINO, floorD: LINO_D },
]

/** corridor floor between rooms, with a darker centre line of tiles */
function corridors(): string {
  let s = r(0, 0, CAMERA_W, CAMERA_H, WALL_TOP)
  for (const x of [272, 400, 528]) {
    s += r(x, TOP, 16, BOT - TOP, WALL)
    for (let y = TOP + WALL_H; y < BOT; y += 16) s += r(x + 4, y + 2, 8, 12, LINO_D)
  }
  return s
}

/** one room: wall strip (front-facing, with baseboard and a lit top edge) over a checker floor */
function shell(m: Room): string {
  const { x, w } = m
  let s = r(x - 4, TOP - 4, w + 8, BOT - TOP + 8, WALL_TOP)
  s += r(x, TOP, w, WALL_H, WALL)
  s += r(x, TOP, w, 3, '#FFFFFF')
  s += r(x, TOP + WALL_H - 6, w, 6, WALL_D)
  s += r(x, TOP + WALL_H - 2, w, 2, '#9AA09A')
  s += r(x, TOP + WALL_H, w, BOT - TOP - WALL_H, m.floor)
  for (let ty = 0; ty < (BOT - TOP - WALL_H) / 16; ty++)
    for (let tx = 0; tx < w / 16; tx++)
      if ((tx + ty) % 2 === 0) s += r(x + tx * 16, TOP + WALL_H + ty * 16, 16, 16, m.floorD)
  // soft shade where the floor meets the back wall
  s += r(x, TOP + WALL_H, w, 3, '#00000022')
  return s
}

/** CRT facing the camera: body, screen, stand */
function crt(x: number, y: number, on: boolean): string {
  return (
    r(x, y, 16, 14, CRT_BODY) +
    r(x, y + 12, 16, 2, CRT_BODY_D) +
    r(x + 2, y + 2, 12, 9, on ? CRT : '#1b2326') +
    (on ? r(x + 3, y + 3, 6, 1, PHOS) + r(x + 3, y + 5, 9, 1, PHOS) + r(x + 3, y + 7, 4, 1, PHOS) : '') +
    r(x + 5, y + 14, 6, 2, CRT_BODY_D) +
    r(x + 3, y + 16, 10, 2, CRT_BODY)
  )
}

/** desk seen from above-front: top face, then front face, two legs */
function desk(x: number, y: number, w: number, top: string, topL: string, front: string): string {
  return (
    r(x, y, w, 10, top) +
    r(x, y, w, 2, topL) +
    r(x, y + 10, w, 8, front) +
    r(x, y + 17, w, 1, WOOD_D) +
    r(x + 2, y + 18, 3, 6, WOOD_D) +
    r(x + w - 5, y + 18, 3, 6, WOOD_D) +
    r(x + 2, y + 24, w - 4, 1, '#00000022')
  )
}

function chair(x: number, y: number, fill: string, dark: string): string {
  return r(x, y, 14, 12, fill) + r(x + 1, y, 12, 3, dark) + r(x, y + 12, 14, 3, dark) + r(x + 5, y + 15, 4, 3, INK)
}

/** 24x32 person, front-facing. y is the top of the head. */
function person(x: number, y: number, hair: string, suit: string, shirt: string, tie: string, seated: boolean): string {
  let s = ''
  s += r(x + 6, y, 12, 4, hair)
  s += r(x + 5, y + 2, 2, 6, hair) + r(x + 17, y + 2, 2, 6, hair)
  s += r(x + 7, y + 4, 10, 9, SKIN)
  s += r(x + 9, y + 7, 2, 2, INK) + r(x + 14, y + 7, 2, 2, INK)
  s += r(x + 10, y + 11, 4, 1, '#B07A5A')
  s += r(x + 10, y + 13, 4, 2, SKIN)
  s += r(x + 4, y + 15, 16, 14, suit)
  s += r(x + 2, y + 16, 3, 11, suit) + r(x + 19, y + 16, 3, 11, suit)
  s += r(x + 2, y + 27, 3, 2, SKIN) + r(x + 19, y + 27, 3, 2, SKIN)
  s += r(x + 9, y + 15, 6, 6, shirt)
  s += r(x + 11, y + 16, 2, 9, tie)
  s += r(x + 15, y + 21, 3, 3, BADGE)
  if (!seated) s += r(x + 6, y + 29, 5, 3, INK) + r(x + 13, y + 29, 5, 3, INK)
  return s
}

function plant(x: number, y: number): string {
  return (
    r(x + 4, y + 14, 12, 10, POT) +
    r(x + 4, y + 14, 12, 2, '#B87250') +
    r(x + 8, y + 6, 4, 8, LEAF) +
    r(x + 2, y + 4, 6, 8, LEAF) +
    r(x + 12, y + 2, 6, 10, LEAF) +
    r(x + 6, y, 6, 6, LEAF_L) +
    r(x + 14, y + 4, 2, 4, LEAF_L)
  )
}

/** cubicle: low partitions left and right, desk, chair, CRT, optional person */
function cubicle(x: number, y: number, p: { hair: string; suit: string; shirt: string; tie: string } | null, layer = ''): string {
  let s = ''
  // side partitions: a top face plus a front face, standing on the floor
  s += r(x, y - 8, 4, 50, PANEL) + r(x, y - 8, 4, 3, PANEL_L) + r(x + 3, y - 5, 1, 47, PANEL_D)
  s += r(x + 68, y - 8, 4, 50, PANEL) + r(x + 68, y - 8, 4, 3, PANEL_L) + r(x + 68, y - 5, 1, 47, PANEL_D)
  // back partition (front-facing strip)
  s += r(x + 4, y - 8, 64, 12, PANEL) + r(x + 4, y - 8, 64, 3, PANEL_L) + r(x + 4, y + 2, 64, 2, PANEL_D)
  s += chair(x + 14, y + 22, PANEL_D, '#46526A')
  if (p) s += person(x + 12, y + 2, p.hair, p.suit, p.shirt, p.tie, true)
  s += layer
  s += desk(x + 8, y + 24, 56, WOOD_L, '#B98560', WOOD)
  s += crt(x + 40, y + 6, !!p || layer !== '')
  s += r(x + 14, y + 29, 18, 4, '#D9D6CB') + r(x + 14, y + 32, 18, 1, CRT_BODY_D)
  return s
}

/** seats: markup drawn behind the desk of cubicle `${row}-${col}` instead of a fixed person (the live mock) */
function mdr(m: Room, seats: Record<string, string> = {}): string {
  let s = shell(m)
  // back wall: whiteboard and a wall clock
  s += r(104, 20, 64, 20, '#8F959A') + r(106, 22, 60, 16, '#F4F5F2')
  s += r(110, 26, 20, 1, '#3F78B8') + r(110, 30, 34, 1, '#B5483A') + r(110, 34, 14, 1, INK) + r(150, 25, 12, 10, '#E3E8E0')
  s += r(72, 22, 12, 12, INK) + r(74, 24, 8, 8, SHIRT) + r(77, 25, 2, 5, INK) + r(77, 29, 4, 1, INK)
  s += r(200, 20, 40, 18, '#8FB6D4') + r(219, 20, 2, 18, WALL_D) + r(200, 36, 40, 2, WALL_D)
  // two rows of three cubicles
  const rows = [76, 156]
  const who = [
    [{ hair: '#5A4632', suit: HELLY, shirt: SHIRT, tie: HELLY }, null, { hair: '#7A5A3A', suit: BURT, shirt: SHIRT, tie: '#33445E' }],
    [null, { hair: CASEY_HAIR, suit: NAVY, shirt: SHIRT, tie: TIE }, null],
  ]
  rows.forEach((y, i) => {
    for (let c = 0; c < 3; c++) {
      const seat = seats[`${i}-${c}`]
      s += seat === undefined ? cubicle(24 + c * 80, y, who[i]?.[c] ?? null) : cubicle(24 + c * 80, y, null, seat)
    }
  })
  s += plant(246, 52)
  return s
}

function head(m: Room): string {
  let s = shell(m)
  // back wall: bookshelf and a framed print
  s += r(296, 20, 44, 20, WOOD_D) + r(298, 22, 40, 7, '#3C2A1E') + r(298, 31, 40, 7, '#3C2A1E')
  for (let i = 0; i < 9; i++) {
    s += r(299 + i * 4, 23, 3, 6, i % 2 ? '#B5483A' : '#3F78B8') + r(299 + i * 4, 32, 3, 6, i % 3 ? '#CDD0D3' : '#2D5A46')
  }
  s += r(358, 22, 24, 14, WOOD_D) + r(360, 24, 20, 10, '#9FB8B4')
  // rug
  s += r(308, 112, 72, 56, '#7A3F3A') + r(312, 116, 64, 48, '#8F4D45')
  // desk with person behind
  s += chair(336, 90, WOOD_D, '#4A2D1C')
  s += person(332, 76, COBEL_HAIR, NAVY, SHIRT, '#8C2F39', true)
  s += desk(312, 104, 64, WOOD, WOOD_L, '#7A4D31')
  s += r(318, 108, 14, 3, '#E8DFC4') + r(352, 107, 8, 5, CRT_BODY)
  s += chair(338, 148, '#2B3552', '#1E2640')
  s += plant(298, 190)
  return s
}

function wellness(m: Room): string {
  let s = shell(m)
  // back wall: calm picture and a window
  s += r(428, 20, 36, 18, '#8FB6D4') + r(445, 20, 2, 18, WALL_D) + r(428, 36, 36, 2, WALL_D)
  s += r(484, 22, 28, 12, WOOD_D) + r(486, 24, 24, 8, '#BFD8C4') + r(492, 26, 12, 4, '#7FA8B8')
  s += plant(424, 24) + plant(504, 24)
  // armchairs and a sofa along the walls
  s += r(436, 84, 48, 16, '#B9B09A') + r(436, 84, 48, 4, '#D1C9B3') + r(436, 100, 48, 10, '#9E957F') + r(436, 108, 4, 6, INK) + r(480, 108, 4, 6, INK)
  s += chair(432, 150, '#B9B09A', '#9E957F') + chair(480, 150, '#B9B09A', '#9E957F')
  s += r(454, 156, 20, 10, WOOD) + r(454, 156, 20, 2, WOOD_L) + r(454, 166, 20, 4, WOOD_D)
  s += plant(424, 196) + plant(500, 196) + plant(500, 120)
  // person on the sofa
  s += person(448, 70, '#9A6A3C', '#8A6F9E', SHIRT, '#8A6F9E', true)
  s += r(436, 90, 48, 12, '#B9B09A') + r(436, 90, 48, 3, '#D1C9B3')
  return s
}

function breakroom(m: Room): string {
  let s = shell(m)
  // back wall: bare except a small notice and a clock-less nail
  s += r(574, 24, 20, 12, '#E8DFC4') + r(577, 27, 14, 1, INK) + r(577, 30, 10, 1, INK) + r(582, 22, 4, 2, INK)
  // one table, one chair
  s += r(570, 124, 36, 12, '#D9D6CB') + r(570, 124, 36, 2, '#EFEDE4') + r(570, 136, 36, 6, '#B4B1A4')
  s += r(574, 142, 4, 10, '#8E8B80') + r(598, 142, 4, 10, '#8E8B80')
  s += chair(582, 106, '#6E7479', '#575C61')
  return s
}

function doors(): string {
  let s = ''
  // door gaps in the room edge walls where they meet a corridor
  for (const x of [272, 400, 528]) {
    s += r(x, 92, 4, 24, WALL) + r(x + 12, 92, 4, 24, WALL)
  }
  return s
}

/** the whole mock as one SVG string (8-bit style, crisp edges) */
export function drawCameraMock(): string {
  const [mdrRoom, headRoom, wellRoom, breakRoom] = ROOMS as [Room, Room, Room, Room]
  const body = corridors() + mdr(mdrRoom) + head(headRoom) + wellness(wellRoom) + breakroom(breakRoom) + doors()
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${CAMERA_W} ${CAMERA_H}" width="${CAMERA_W}" height="${CAMERA_H}" shape-rendering="crispEdges">` +
    `<title>Severed floor camera mock: MDR, head's office, Wellness, break room</title>` +
    body +
    `</svg>`
  return svg
}

// ---------- live mock: people sit, stand up and walk the corridors (SMIL only, no script) ----------

type Look = { hair: string; suit: string; shirt: string; tie: string }
/** one beat of a person's day: sit at the desk, stand at a spot, walk to a spot, or wait where they are */
type Beat = { sit: number } | { at: [number, number] } | { to: [number, number] } | { wait: number }

const FPS = 10
const SPEED = 64 // pixels per second
const WALK_S = 0.25 // one leg frame

/** expand beats into one position and one seated flag per frame */
function frames(beats: Beat[], seat: [number, number]): { pos: [number, number][]; seated: boolean[] } {
  const pos: [number, number][] = []
  const seated: boolean[] = []
  let cur: [number, number] = seat
  const hold = (sec: number, isSeated: boolean): void => {
    for (let i = 0; i < Math.round(sec * FPS); i++) {
      pos.push(cur)
      seated.push(isSeated)
    }
  }
  for (const b of beats) {
    if ('sit' in b) {
      cur = seat
      hold(b.sit, true)
    } else if ('at' in b) cur = b.at
    else if ('wait' in b) hold(b.wait, false)
    else {
      const [fx, fy] = cur
      const [tx, ty] = b.to
      const n = Math.max(1, Math.round((Math.hypot(tx - fx, ty - fy) / SPEED) * FPS))
      for (let i = 1; i <= n; i++) {
        pos.push([Math.round(fx + ((tx - fx) * i) / n), Math.round(fy + ((ty - fy) * i) / n)])
        seated.push(false)
      }
      cur = b.to
    }
  }
  return { pos, seated }
}

/** discrete visibility track that only lists the frames where it changes */
function visTrack(on: boolean[], dur: number): string {
  const values: string[] = []
  const times: string[] = []
  on.forEach((v, i) => {
    if (i === 0 || v !== on[i - 1]) {
      values.push(v ? 'visible' : 'hidden')
      times.push((i / on.length).toFixed(4))
    }
  })
  return `<animate attributeName="visibility" calcMode="discrete" dur="${dur}s" repeatCount="indefinite" values="${values.join(';')}" keyTimes="${times.join(';')}"/>`
}

/** a person's seated copy (goes behind the desk) and walking copy (drawn over the room) */
function actor(look: Look, seat: [number, number], beats: Beat[], loopS: number, tip: string, carry: boolean): { seat: string; walker: string } {
  const f = frames(beats, seat)
  while (f.pos.length < loopS * FPS) {
    f.pos.push(seat)
    f.seated.push(true)
  }
  const sitting = `<g>${person(seat[0], seat[1], look.hair, look.suit, look.shirt, look.tie, true)}${visTrack(f.seated, loopS)}</g>`
  const moves = f.pos.map(([x, y]) => `${x} ${y}`).join(';')
  const legs = (a: boolean): string =>
    // opacity, not visibility: a child's visibility would override the walker being hidden while seated
    `<g opacity="${a ? 1 : 0}">${a ? r(6, 29, 5, 3, INK) + r(13, 29, 5, 2, INK) : r(6, 29, 5, 2, INK) + r(13, 29, 5, 3, INK)}` +
    `<animate attributeName="opacity" calcMode="discrete" values="${a ? '1;0' : '0;1'}" keyTimes="0;0.5" dur="${WALK_S * 2}s" repeatCount="indefinite"/></g>`
  const folder = carry ? r(14, 22, 9, 7, '#E8DFC4') + r(14, 22, 9, 1, '#B5A98A') : ''
  const walker =
    `<g transform="translate(${seat[0]} ${seat[1]})"><title>${tip}</title>` +
    `<animateTransform attributeName="transform" type="translate" calcMode="discrete" dur="${loopS}s" repeatCount="indefinite" values="${moves}"/>` +
    person(0, 0, look.hair, look.suit, look.shirt, look.tie, true) +
    legs(true) +
    legs(false) +
    folder +
    visTrack(
      f.seated.map(v => !v),
      loopS,
    ) +
    `</g>`
  return { seat: sitting, walker }
}

export const LIVE_LOOP_S = 36

/** the camera mock with people moving: Helly goes to the break room (rework), Mark carries a folder to Wellness (hand-off) */
export function drawCameraMockLive(): string {
  const [mdrRoom, headRoom, wellRoom, breakRoom] = ROOMS as [Room, Room, Room, Room]
  const helly = actor(
    { hair: '#7A3B2A', suit: HELLY, shirt: SHIRT, tie: HELLY },
    [36, 78],
    [{ sit: 3 }, { at: [36, 116] }, { wait: 0.6 }, { to: [268, 116] }, { to: [268, 204] }, { to: [556, 204] }, { to: [556, 150] }, { wait: 4 },
      { to: [556, 204] }, { to: [268, 204] }, { to: [268, 116] }, { to: [36, 116] }, { wait: 0.6 }],
    LIVE_LOOP_S,
    'Helly R.: rework, off to the break room',
    false,
  )
  const mark = actor(
    { hair: '#5A4632', suit: NAVY, shirt: SHIRT, tie: '#B5483A' },
    [36, 158],
    [{ sit: 12 }, { at: [36, 204] }, { wait: 0.6 }, { to: [452, 204] }, { to: [452, 118] }, { wait: 4 }, { to: [452, 204] }, { to: [36, 204] }, { wait: 0.6 }],
    LIVE_LOOP_S,
    'Mark S.: hand-off, carrying the folder to Wellness',
    true,
  )
  const body =
    corridors() +
    mdr(mdrRoom, { '0-0': helly.seat, '1-0': mark.seat }) +
    head(headRoom) +
    wellness(wellRoom) +
    breakroom(breakRoom) +
    doors() +
    helly.walker +
    mark.walker
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${CAMERA_W} ${CAMERA_H}" width="${CAMERA_W * 2}" height="${CAMERA_H * 2}" shape-rendering="crispEdges" style="image-rendering:pixelated">` +
    `<title>Severed floor camera mock, live: people sit, stand and walk</title>` +
    body +
    `</svg>`
  )
}
