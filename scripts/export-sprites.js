#!/usr/bin/env node
// Export the Office sprites, props and floor tiles to office-app/sprites.svg (one <symbol> each)
// and office-app/sprites-preview.html. No dependencies: Node strips the TypeScript types itself,
// and a tiny resolve hook below lets the extensionless imports of hooks/office/* load.
// Run: node scripts/export-sprites.js
import { register } from 'node:module'
import { writeFileSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')

const hook = String.raw`
import { existsSync, statSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
export async function resolve(spec, ctx, next) {
  if (/^\.\.?\//.test(spec) && ctx.parentURL && !/\.[cm]?[jt]sx?$/.test(spec)) {
    const base = new URL(spec, ctx.parentURL)
    for (const ext of ['.ts', '.tsx', '/index.ts', '/index.tsx']) {
      const u = new URL(base.href + ext)
      const p = fileURLToPath(u)
      if (existsSync(p) && statSync(p).isFile()) return next(u.href, ctx)
    }
  }
  return next(spec, ctx)
}`
register('data:text/javascript,' + encodeURIComponent(hook), import.meta.url)

const load = async (p) => { try { return await import(pathToFileURL(join(root, p)).href) } catch (e) { console.error("failed loading " + p); throw e } }
const { LOOKS, ROLES } = await load('theme/cast.ts')
const { FRAMES, spriteSymbol, spriteId, spriteMap, SPRITE_W, SPRITE_H } = await load('hooks/office/sprites/index.ts')
const props = await load('hooks/office/props/index.ts')
const { TILE, WALL_H } = props

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;')
const items = [] // { id, group, label, w, h }
let body = ''

// Characters: every frame, plus a bare role id that points at the front frame.
for (const role of ROLES) {
  for (const f of FRAMES) {
    body += spriteSymbol(role, f) + '\n'
    items.push({ id: spriteId(role, f), group: `Cast: ${LOOKS[role].name} (${role})`, w: SPRITE_W, h: SPRITE_H })
  }
  body += `<symbol id="${role}" viewBox="0 0 ${SPRITE_W} ${SPRITE_H}" width="${SPRITE_W}" height="${SPRITE_H}" shape-rendering="crispEdges"><use href="#${spriteId(role, 'front')}"/></symbol>\n`
  items.push({ id: role, group: 'Cast: role ids (front frame)', w: SPRITE_W, h: SPRITE_H })
}

// Props: drawn at the origin; overflow visible so contact shadows are not clipped.
for (const p of props.ALL_PROPS) {
  const id = 'prop-' + p.id.replace(/\./g, '-')
  body += `<symbol id="${id}" viewBox="0 0 ${p.w} ${p.h}" width="${p.w}" height="${p.h}" overflow="visible" shape-rendering="crispEdges">${p.draw(0, 0)}</symbol>\n`
  items.push({ id, group: `Props: ${props.ROOM_TITLES[p.room]}`, w: p.w, h: p.h, label: p.name })
}

// Floors and walls: a repeatable sample per room (floors 2x2 tiles, planks 5 tiles wide).
for (const room of props.ROOM_ORDER) {
  const { floor, wall } = props.ROOM_SURFACES[room]
  const fw = room === 'head' ? TILE * 5 : TILE * 2
  const fh = room === 'head' ? TILE : TILE * 2
  const ww = TILE * 4
  const wh = WALL_H + 3
  body += `<symbol id="floor-${room}" viewBox="0 0 ${fw} ${fh}" width="${fw}" height="${fh}" shape-rendering="crispEdges">${floor(0, 0, fw, fh)}</symbol>\n`
  items.push({ id: `floor-${room}`, group: 'Floor tiles', w: fw, h: fh, label: props.ROOM_TITLES[room] })
  body += `<symbol id="wall-${room}" viewBox="0 0 ${ww} ${wh}" width="${ww}" height="${wh}" shape-rendering="crispEdges">${wall(0, 0, ww)}</symbol>\n`
  items.push({ id: `wall-${room}`, group: 'Wall sections', w: ww, h: wh, label: props.ROOM_TITLES[room] })
}

const out = join(root, 'office-app')
mkdirSync(out, { recursive: true })
writeFileSync(
  join(out, 'sprites.svg'),
  `<svg xmlns="http://www.w3.org/2000/svg" style="display:none" shape-rendering="crispEdges">\n${body}</svg>\n`,
)

// Preview: the sheet inlined, every symbol on a card with its id.
const groups = new Map()
for (const it of items) (groups.get(it.group) ?? groups.set(it.group, []).get(it.group)).push(it)
const sections = [...groups]
  .map(([g, list]) => {
    const cards = list
      .map((it) => {
        const z = Math.max(1, Math.min(6, Math.floor(160 / Math.max(it.w, it.h))))
        return `<figure><svg width="${it.w * z}" height="${it.h * z}" viewBox="0 0 ${it.w} ${it.h}" shape-rendering="crispEdges" overflow="visible"><use href="#${it.id}"/></svg><figcaption>${esc(it.id)}${it.label ? `<small>${esc(it.label)}</small>` : ''}</figcaption></figure>`
      })
      .join('')
    return `<section><h2>${esc(g)} <small>${list.length}</small></h2><div class="grid">${cards}</div></section>`
  })
  .join('\n')
writeFileSync(
  join(out, 'sprites-preview.html'),
  `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Office sprites</title>
<style>
body{margin:0;padding:24px;background:#16201d;color:#d7e3dc;font:13px/1.4 ui-monospace,Consolas,monospace}
h1{font-size:18px;margin:0 0 16px}h2{font-size:14px;margin:28px 0 10px;border-bottom:1px solid #2f4640;padding-bottom:6px}
small{color:#7f968c;margin-left:6px;font-weight:normal}
.grid{display:flex;flex-wrap:wrap;gap:10px}
figure{margin:0;padding:8px;background:#e6efe9;border:1px solid #2f4640;display:flex;flex-direction:column;align-items:center;gap:6px;min-width:96px}
figcaption{color:#16201d;font-size:11px;text-align:center;display:flex;flex-direction:column}
figcaption small{margin:0;color:#4d625a}
svg{image-rendering:pixelated}
</style></head><body>
<h1>Office sprites <small>${items.length} symbols from sprites.svg</small></h1>
<div hidden>${body}</div>
${sections}
</body></html>
`,
)
console.log(`wrote ${items.length} symbols to office-app/sprites.svg and sprites-preview.html`)
