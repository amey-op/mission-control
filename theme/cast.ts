// Office cast: role to character, look (hair, outfit, extras) and the indexed sprite palette.
// Base colours come from theme/palette.ts (sampled from frames). Many samples were taken in low
// light and are too dark to read at 24x32, so each one goes through a named fix below; the fix
// is written next to the value. Looks follow theme/REFERENCES.md section 1 (not the old plan).

import { CAST } from './palette'
import type { Role } from '../types'

/** Front hair template (hooks/office/sprites/hair.ts) and the parameters for its side and back views. */
export type HairStyle = 'silverPart' | 'crop' | 'sidePart' | 'curly' | 'curlyShort' | 'swept' | 'bangsLong' | 'bob'
export type Outfit = 'suit' | 'suspenders' | 'coat' | 'turtleneck' | 'highneck' | 'dress'
/** Tie pattern: stripes (Mark, Dylan, Irving), diamonds (Petey) or plain. */
export type TieKind = 'striped' | 'diamond' | 'plain' | 'none'

export type Look = {
  role: Role
  name: string
  hair: HairStyle
  outfit: Outfit
  tie: TieKind
  /** skirt and tights instead of trousers */
  skirt: boolean
  glasses?: boolean
  beard?: boolean
  mustache?: boolean
  /** one pixel taller (Milchick) */
  tall?: boolean
  /** one pixel wider in the torso (Dylan) */
  stocky?: boolean
  /** the raw colours before shades are derived */
  colors: {
    hair: string
    temples?: string
    skin: string
    outfit: string
    shirt: string
    tie: string
    badge: string
    cord: string
    legs: string
    shoes: string
    beard?: string
    skirt?: string
  }
}

// ---------- colour helpers ----------
const hex2 = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0')
const rgb = (h: string): [number, number, number] => {
  const v = parseInt(h.slice(1), 16)
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255]
}
const out = (r: number, g: number, b: number) => `#${hex2(r)}${hex2(g)}${hex2(b)}`.toUpperCase()
/** mix a toward b by t (0..1) */
export const mix = (a: string, b: string, t: number): string => {
  const [r1, g1, b1] = rgb(a)
  const [r2, g2, b2] = rgb(b)
  return out(r1 + (r2 - r1) * t, g1 + (g2 - g1) * t, b1 + (b2 - b1) * t)
}
/** scale every channel by f: lifts a low-light sample while keeping its hue */
export const brighten = (a: string, f: number): string => {
  const [r, g, b] = rgb(a)
  return out(r * f, g * f, b * f)
}

/** Shared ink for outlines, same as the camera mock. */
export const INK = '#1B1A17'
const SHADOW = '#1A1C33' // cool shadow tone that shades mix toward (light comes from the top left)
const WHITE = '#FFFFFF'
const SHOE = '#26211E'
const FOLDER = '#E3C77A' // manila folder (carrying pose)
const BLUSH = '#D9776B'

const MDR_BADGE = brighten(CAST.mark.badge, 2) // blue MDR badge card, #12375E lifted x2 to read

/** The nine characters. Order follows docs/DESIGN.md. */
export const LOOKS: Record<Role, Look> = {
  head: {
    role: 'head',
    name: 'Harmony Cobel',
    hair: 'silverPart',
    outfit: 'highneck',
    tie: 'none',
    skirt: true,
    colors: {
      hair: brighten(CAST.cobel.hair, 1.45), // silver-gray hair, lifted toward the platinum seen in light
      skin: brighten(CAST.cobel.skin, 2), // cheek sampled in low light, x2
      outfit: brighten(CAST.cobel.outfit, 2), // dark navy high-necked jacket, x2
      shirt: brighten(CAST.cobel.outfit, 2.6), // collar band, a step lighter than the jacket
      tie: brighten(CAST.cobel.accent, 1.6), // wood-brown trim, used for the buttons
      skirt: mix(brighten(CAST.cobel.outfit, 2), INK, 0.3), // navy skirt, a step darker than the jacket
      badge: brighten(CAST.cobel.badge, 2),
      cord: brighten(CAST.cobel.badge, 2),
      legs: mix(brighten(CAST.cobel.skin, 2), INK, 0.45), // dark tights
      shoes: SHOE,
    },
  },
  manager: {
    role: 'manager',
    name: 'Seth Milchick',
    hair: 'crop',
    outfit: 'suit',
    tie: 'plain',
    skirt: false,
    tall: true,
    colors: {
      hair: brighten(CAST.milchick.hair, 1.3), // short black hair
      skin: '#7A5038', // the frame is too dark to sample a face (#1C1E20); set by hand to a deep brown
      outfit: brighten(CAST.milchick.outfit, 2), // black suit, lifted to charcoal so the outline still reads
      shirt: mix(brighten(CAST.milchick.outfit2, 1.6), WHITE, 0.3), // white shirt, shaded in the frame
      tie: CAST.milchick.accent, // dark tie, same as the jacket in the frame
      badge: MDR_BADGE,
      cord: brighten(CAST.milchick.badge, 2),
      legs: brighten(CAST.milchick.outfit, 2),
      shoes: SHOE,
    },
  },
  researcher: {
    role: 'researcher',
    name: 'Irving B.',
    hair: 'curly',
    outfit: 'suspenders',
    tie: 'striped',
    skirt: false,
    mustache: true,
    colors: {
      hair: brighten(CAST.irving.hair, 1.6), // gray curls
      skin: brighten(CAST.irving.skin, 1.1),
      outfit: CAST.irving.outfit2, // gray-blue suspenders (the shirt is the main colour, see `shirt`)
      shirt: CAST.irving.outfit, // light-blue shirt
      tie: brighten(CAST.irving.accent, 1.8), // navy striped tie
      badge: MDR_BADGE,
      cord: CAST.irving.badge, // blue lanyard cord
      legs: mix(CAST.irving.outfit2, INK, 0.25), // dark trousers
      shoes: SHOE,
      beard: brighten(CAST.irving.hair, 1.6), // gray mustache
    },
  },
  marketer: {
    role: 'marketer',
    name: 'Dylan G.',
    hair: 'curlyShort',
    outfit: 'suit',
    tie: 'striped',
    skirt: false,
    glasses: true,
    beard: true,
    stocky: true,
    colors: {
      hair: brighten(CAST.dylan.hair, 1.2),
      skin: CAST.dylan.skin,
      outfit: brighten(CAST.dylan.outfit, 1.45), // olive-gray suit
      shirt: CAST.dylan.outfit2,
      tie: brighten(CAST.dylan.accent, 2), // dark red striped tie
      badge: MDR_BADGE,
      cord: MDR_BADGE,
      legs: brighten(CAST.dylan.outfit, 1.3),
      shoes: SHOE,
      beard: brighten(CAST.dylan.beard, 2.6), // full dark beard, lifted so it parts from the outline
    },
  },
  designer: {
    role: 'designer',
    name: 'Burt G.',
    hair: 'swept',
    outfit: 'coat',
    tie: 'plain',
    skirt: false,
    colors: {
      hair: brighten(CAST.burt.hair, 1.4), // dark gray swept back
      temples: mix(CAST.burt.hair, WHITE, 0.6), // silver at the temples
      skin: mix(brighten(CAST.burt.skin, 1.2), '#E0A07E', 0.3), // cheek under the hall's cold light, warmed
      outfit: brighten(CAST.burt.outfit, 1.45), // blue work coat
      shirt: CAST.burt.outfit2,
      tie: CAST.burt.accent, // dark tie
      badge: brighten(CAST.burt.badge, 0.8), // GREEN lanyard: Optics and Design, not MDR
      cord: CAST.burt.badge,
      legs: mix(CAST.burt.outfit, INK, 0.35),
      shoes: SHOE,
    },
  },
  builder: {
    role: 'builder',
    name: 'Mark S.',
    hair: 'sidePart',
    outfit: 'suit',
    tie: 'striped',
    skirt: false,
    colors: {
      hair: brighten(CAST.mark.hair, 2.2), // dark brown, side-parted
      skin: brighten(CAST.mark.skin, 1.08),
      outfit: brighten(CAST.mark.outfit, 2.1), // navy suit
      shirt: CAST.mark.outfit2,
      tie: brighten(CAST.mark.accent, 3.2), // red and white striped tie
      badge: MDR_BADGE,
      cord: MDR_BADGE,
      legs: brighten(CAST.mark.outfit, 2.1),
      shoes: SHOE,
    },
  },
  analyst: {
    role: 'analyst',
    name: 'Petey K.',
    hair: 'swept',
    outfit: 'suit',
    tie: 'diamond',
    skirt: false,
    colors: {
      hair: brighten(CAST.petey.hair, 1.1), // gray swept back
      skin: brighten(CAST.petey.skin, 1.12),
      outfit: brighten(CAST.petey.outfit, 1.35), // gray textured suit (blue cast)
      shirt: CAST.petey.outfit2, // light-blue shirt
      tie: brighten(CAST.petey.accent, 1.3), // green-gray diamond tie
      badge: MDR_BADGE,
      cord: brighten(CAST.petey.badge, 2),
      legs: brighten(CAST.petey.outfit, 1.25),
      shoes: SHOE,
    },
  },
  writer: {
    role: 'writer',
    name: 'Helly R.',
    hair: 'bangsLong',
    outfit: 'turtleneck',
    tie: 'none',
    skirt: true,
    colors: {
      hair: brighten(CAST.helly.hair, 1.35), // auburn
      skin: brighten(CAST.helly.skin, 1.08),
      outfit: brighten(CAST.helly.outfit, 1.9), // green turtleneck, sampled in shade
      shirt: brighten(CAST.helly.outfit, 1.9),
      tie: brighten(CAST.helly.outfit, 1.9),
      skirt: mix(CAST.helly.accent, '#3A4560', 0.55), // navy skirt, sampled near black
      badge: MDR_BADGE,
      cord: MDR_BADGE,
      legs: mix(brighten(CAST.helly.skin, 1.08), INK, 0.4), // tights
      shoes: SHOE,
    },
  },
  reviewer: {
    role: 'reviewer',
    name: 'Ms. Casey',
    hair: 'bob',
    outfit: 'dress',
    tie: 'none',
    skirt: true,
    colors: {
      hair: brighten(CAST.casey.hair, 1.3), // black bob
      skin: brighten(CAST.casey.skin, 1.22),
      outfit: brighten(CAST.casey.outfit, 1.6), // navy dress
      shirt: mix(CAST.casey.accent, WHITE, 0.72), // white round collar, sampled in shade
      tie: brighten(CAST.casey.outfit, 1.6),
      badge: brighten(CAST.casey.outfit, 1.6), // no badge visible: drawn in the dress colour
      cord: brighten(CAST.casey.outfit, 1.6),
      legs: mix(brighten(CAST.casey.skin, 1.22), INK, 0.4),
      shoes: SHOE,
    },
  },
}

/**
 * The indexed palette of one character: one key per sprite pixel class.
 * Keys: o outline; h/H/j/i hair, light, shade, temples; s/S skin and shade; e eye; m mouth and blush;
 * a/A/L/q outfit, shade, light, deep line; b/B shirt and shade; t/T tie and its pattern; g/G/w badge
 * card, cord, glint; p/P legs or trousers and shade; r/R skirt and shade; k/K shoes and shine; d/D beard and light;
 * l glasses; f/F folder and shade.
 */
export function spritePalette(look: Look): Record<string, string> {
  const c = look.colors
  const shade = (x: string, t = 0.32) => mix(x, SHADOW, t)
  const light = (x: string, t = 0.22) => mix(x, WHITE, t)
  const beard = c.beard ?? c.hair
  return {
    o: INK,
    h: c.hair,
    H: light(c.hair, 0.28),
    j: shade(c.hair, 0.35),
    i: c.temples ?? light(c.hair, 0.28),
    s: c.skin,
    S: shade(c.skin, 0.22),
    e: INK,
    m: mix(c.skin, BLUSH, 0.45),
    a: c.outfit,
    A: shade(c.outfit),
    L: light(c.outfit, 0.16),
    q: mix(c.outfit, INK, 0.6),
    b: c.shirt,
    B: shade(c.shirt, 0.2),
    t: c.tie,
    T: look.tie === 'striped' ? light(c.shirt, 0.3) : look.tie === 'diamond' ? light(c.tie, 0.35) : shade(c.tie),
    g: c.badge,
    G: c.cord,
    w: '#F4F6F2',
    p: c.legs,
    P: shade(c.legs, 0.3),
    r: c.skirt ?? c.outfit,
    R: shade(c.skirt ?? c.outfit),
    k: c.shoes,
    K: light(c.shoes, 0.25),
    d: beard,
    D: light(beard, 0.2),
    l: '#3B3428',
    f: FOLDER,
    F: shade(FOLDER, 0.3),
  }
}

export const ROLES = Object.keys(LOOKS) as Role[]
