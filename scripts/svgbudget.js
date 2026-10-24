#!/usr/bin/env node
// SVG size budget for the Office scenes (docs/DESIGN.md: at most 131072 characters per scene).
// Renders each room as one <svg> and the whole floor as one more, using the sprites (hooks/office/sprites)
// and props (hooks/office/props), then prints character counts and the biggest contributors.
// Exits 1 if any scene is over the limit.
// Layout is a stand-in until the floor map (L1) lands: props are shelf-packed in each room and people
// stand or sit at fixed spots.
// Frames are only the ones a scene really needs: a seated or standing person contributes its one current
// pose (type0 at a desk, front when standing); a walker contributes the four walk frames for one facing
// (WALK.side), because the walk cycle animates through all four.
// The .ts sources are compiled to a temp folder with TypeScript: node_modules/typescript if present,
// else npx -p typescript. The temp folder is removed afterwards.
const fs = require('fs')
const os = require('os')
const path = require('path')
const { execFileSync, execSync } = require('child_process')

const ROOT = path.join(__dirname, '..')
const LIMIT = 131072
const ROOM_W = 320
const ROOM_H = 224
const PAD = 8
const GAP = 6
const TOP_N = 5

/** Compile the sprite and prop entry points (and what they import) to CommonJS in a temp folder. */
function compileSources() {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'svgbudget-'))
  const args = [
    '--rootDir', '.', '--outDir', out, '--module', 'node16', '--target', 'es2022', '--skipLibCheck', '--ignoreConfig',
    'hooks/office/sprites/index.ts', 'hooks/office/props/index.ts',
  ]
  const local = path.join(ROOT, 'node_modules', 'typescript', 'bin', 'tsc')
  try {
    if (fs.existsSync(local)) execFileSync(process.execPath, [local, ...args], { cwd: ROOT, stdio: 'inherit' })
    else execSync(['npx', '-y', '-p', 'typescript', 'tsc', ...args].join(' '), { cwd: ROOT, stdio: 'inherit' })
  } catch (e) {
    fs.rmSync(out, { recursive: true, force: true })
    throw new Error('TypeScript compile failed; fix the type errors in hooks/office first')
  }
  return out
}

/** Shelf-pack props into a room from the top-left; returns markup, per-prop lengths and the bottom edge. */
function packProps(props, top, ox, oy) {
  const parts = []
  let x = PAD
  let y = top
  let rowH = 0
  let bottom = top
  for (const p of props) {
    if (x > PAD && x + p.w > ROOM_W - PAD) {
      y += rowH + GAP
      x = PAD
      rowH = 0
    }
    const markup = p.draw(ox + x, oy + y)
    parts.push({ label: `prop: ${p.name}`, markup })
    x += p.w + GAP
    rowH = Math.max(rowH, p.h)
    bottom = Math.max(bottom, y + p.h)
  }
  return { parts, bottom }
}

function build(lib) {
  const { spriteDefs, spriteUse, WALK } = lib.sprites
  const { ALL_PROPS, ROOM_ORDER, ROOM_SURFACES, WALL_H } = lib.props
  const { LOOKS } = lib.cast

  // Stand-in placement: [role, pose, x, y] per room, all nine characters on the floor.
  // A pose is one frame name (seated at a desk: type0, standing: front) or, for a walker, the four walk frames.
  const SEATS = {
    work: [
      ['builder', 'type0', 24, 96], ['researcher', 'type0', 68, 96], ['marketer', 'type0', 112, 96],
      ['designer', 'type0', 156, 96], ['writer', 'type0', 200, 96], ['analyst', 'type0', 244, 96],
    ],
    head: [['head', 'front', 200, 120], ['manager', WALK.side, 60, 120]],
    reviewer: [['reviewer', 'front', 150, 120]],
    break: [],
  }
  const roles = Object.keys(LOOKS)

  /** The frames a pose needs in the defs: all four for a walker, the single frame otherwise. */
  const framesOf = (pose) => (Array.isArray(pose) ? pose : [pose])

  /** One room (its surfaces, props and people) as parts, offset by (ox, oy). */
  function roomParts(room, ox, oy) {
    const surf = ROOM_SURFACES[room]
    const parts = [
      { label: 'room surfaces', markup: surf.wall(ox, oy, ROOM_W) + surf.floor(ox, oy + WALL_H, ROOM_W, ROOM_H - WALL_H) },
    ]
    const props = ALL_PROPS.filter((p) => p.room === room)
    const packed = packProps(props, WALL_H + PAD, ox, oy)
    parts.push(...packed.parts)
    for (const [role, pose, x, y] of SEATS[room]) {
      parts.push({ label: `people: ${role}`, markup: spriteUse(role, framesOf(pose)[0], ox + x, oy + y) })
    }
    return { parts, bottom: packed.bottom }
  }

  /** Sprite defs for the people on a scene: only the frames each person's pose needs, one contributor per role. */
  function defsParts(people) {
    const need = new Map()
    for (const [role, pose] of people) {
      if (!need.has(role)) need.set(role, new Set())
      for (const f of framesOf(pose)) need.get(role).add(f)
    }
    return [...need].map(([role, frames]) => ({
      label: `sprite defs: ${role} (${frames.size} frame${frames.size > 1 ? 's' : ''})`,
      markup: spriteDefs([role], [...frames]),
    }))
  }

  function svgOf(width, height, parts) {
    const head =
      `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" ` +
      `shape-rendering="crispEdges" style="image-rendering:pixelated">`
    return { svg: head + parts.map((p) => p.markup).join('') + '</svg>', parts }
  }

  const scenes = []
  for (const room of ROOM_ORDER) {
    const { parts, bottom } = roomParts(room, 0, 0)
    const all = [...defsParts(SEATS[room]), ...parts]
    const height = Math.max(ROOM_H, bottom + PAD)
    scenes.push({ name: room, width: ROOM_W, height, ...svgOf(ROOM_W, height, all) })
  }

  // Whole floor: the four rooms in a 2 by 2 grid, all nine characters.
  const floorParts = []
  const floorPeople = ROOM_ORDER.flatMap((room) => SEATS[room])
  const pos = { work: [0, 0], head: [ROOM_W, 0], reviewer: [0, ROOM_H], break: [ROOM_W, ROOM_H] }
  for (const room of ROOM_ORDER) {
    const [ox, oy] = pos[room]
    const { parts } = roomParts(room, ox, oy)
    floorParts.push(...parts)
  }
  const floorAll = [...defsParts(floorPeople), ...floorParts]
  scenes.push({ name: 'floor (4 rooms, 9 people)', width: ROOM_W * 2, height: ROOM_H * 2, ...svgOf(ROOM_W * 2, ROOM_H * 2, floorAll) })

  if (floorPeople.length !== roles.length) throw new Error(`placement has ${floorPeople.length} people, expected ${roles.length}`)
  return scenes
}

function report(scenes) {
  let failed = 0
  console.log(`SVG size budget: limit ${LIMIT} characters per scene`)
  console.log('scene'.padEnd(30) + 'chars'.padStart(8) + 'headroom'.padStart(11) + '  status')
  for (const s of scenes) {
    const n = s.svg.length
    const over = n > LIMIT
    if (over) failed++
    console.log(
      s.name.padEnd(30) + String(n).padStart(8) + String(LIMIT - n).padStart(11) + `  ${over ? 'OVER' : 'ok'}`,
    )
  }
  for (const s of scenes) {
    const byLabel = new Map()
    for (const p of s.parts) byLabel.set(p.label, (byLabel.get(p.label) || 0) + p.markup.length)
    const top = [...byLabel.entries()].sort((a, b) => b[1] - a[1]).slice(0, TOP_N)
    console.log(`\nbiggest contributors, ${s.name}:`)
    for (const [label, n] of top) {
      console.log(`  ${label.padEnd(40)}${String(n).padStart(8)}  ${((100 * n) / s.svg.length).toFixed(1)}%`)
    }
  }
  return failed
}

function main() {
  const out = compileSources()
  let scenes
  try {
    const lib = {
      sprites: require(path.join(out, 'hooks/office/sprites/index.js')),
      props: require(path.join(out, 'hooks/office/props/index.js')),
      cast: require(path.join(out, 'theme/cast.js')),
    }
    scenes = build(lib)
  } finally {
    fs.rmSync(out, { recursive: true, force: true })
  }
  const failed = report(scenes)
  if (failed) {
    console.log(`\n${failed} scene(s) over ${LIMIT} characters`)
    process.exitCode = 1
  } else {
    console.log(`\nall ${scenes.length} scenes under ${LIMIT} characters`)
  }
}

main()
