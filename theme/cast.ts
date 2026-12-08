// Role sprites use a small indexed palette to keep each look readable at 24 ? 32 pixels.

import { CAST } from './palette'
import type { Role } from '../types'

/** Front hair template (hooks/office/sprites/hair.ts) and the parameters for its side and back views. */
export type HairStyle = 'silverPart' | 'crop' | 'sidePart' | 'curly' | 'curlyShort' | 'swept' | 'bangsLong' | 'bob'
export type Outfit = 'suit' | 'suspenders' | 'coat' | 'turtleneck' | 'highneck' | 'dress'
/** Tie pattern: stripes (Builder, Marketer, Researcher), diamonds (Analyst) or plain. */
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
  /** one pixel taller (Manager) */
  tall?: boolean
  /** one pixel wider in the torso (Marketer) */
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

const STAFF_BADGE = brighten(CAST.builder.badge, 2) // blue staff badge card, #12375E lifted x2 to read

/** Sprite looks by role. */
export const LOOKS: Record<Role, Look> = {
  head: {
    role: 'head',
    name: 'Head',
    hair: 'silverPart',
    outfit: 'highneck',
    tie: 'none',
    skirt: true,
    colors: {
      hair: brighten(CAST.head.hair, 1.45), // silver-gray hair, lifted toward the platinum seen in light
      skin: brighten(CAST.head.skin, 2), // cheek sampled in low light, x2
      outfit: brighten(CAST.head.outfit, 2), // dark navy high-necked jacket, x2
      shirt: brighten(CAST.head.outfit, 2.6), // collar band, a step lighter than the jacket
      tie: brighten(CAST.head.accent, 1.6), // wood-brown trim, used for the buttons
      skirt: mix(brighten(CAST.head.outfit, 2), INK, 0.3), // navy skirt, a step darker than the jacket
      badge: brighten(CAST.head.badge, 2),
      cord: brighten(CAST.head.badge, 2),
      legs: mix(brighten(CAST.head.skin, 2), INK, 0.45), // dark tights
      shoes: SHOE,
    },
  },
  manager: {
    role: 'manager',
    name: 'Manager',
    hair: 'crop',
    outfit: 'suit',
    tie: 'plain',
    skirt: false,
    tall: true,
    colors: {
      hair: brighten(CAST.manager.hair, 1.3), // short black hair
      skin: '#7A5038', // the frame is too dark to sample a face (#1C1E20); set by hand to a deep brown
      outfit: brighten(CAST.manager.outfit, 2), // black suit, lifted to charcoal so the outline still reads
      shirt: mix(brighten(CAST.manager.outfit2, 1.6), WHITE, 0.3), // white shirt, shaded in the frame
      tie: CAST.manager.accent, // dark tie, same as the jacket in the frame
      badge: STAFF_BADGE,
      cord: brighten(CAST.manager.badge, 2),
      legs: brighten(CAST.manager.outfit, 2),
      shoes: SHOE,
    },
  },
  researcher: {
    role: 'researcher',
    name: 'Researcher',
    hair: 'curly',
    outfit: 'suspenders',
    tie: 'striped',
    skirt: false,
    mustache: true,
    colors: {
      hair: brighten(CAST.researcher.hair, 1.6), // gray curls
      skin: brighten(CAST.researcher.skin, 1.1),
      outfit: CAST.researcher.outfit2, // gray-blue suspenders (the shirt is the main colour, see `shirt`)
      shirt: CAST.researcher.outfit, // light-blue shirt
      tie: brighten(CAST.researcher.accent, 1.8), // navy striped tie
      badge: STAFF_BADGE,
      cord: CAST.researcher.badge, // blue lanyard cord
      legs: mix(CAST.researcher.outfit2, INK, 0.25), // dark trousers
      shoes: SHOE,
      beard: brighten(CAST.researcher.hair, 1.6), // gray mustache
    },
  },
  marketer: {
    role: 'marketer',
    name: 'Marketer',
    hair: 'curlyShort',
    outfit: 'suit',
    tie: 'striped',
    skirt: false,
    glasses: true,
    beard: true,
    stocky: true,
    colors: {
      hair: brighten(CAST.marketer.hair, 1.2),
      skin: CAST.marketer.skin,
      outfit: brighten(CAST.marketer.outfit, 1.45), // olive-gray suit
      shirt: CAST.marketer.outfit2,
      tie: brighten(CAST.marketer.accent, 2), // dark red striped tie
      badge: STAFF_BADGE,
      cord: STAFF_BADGE,
      legs: brighten(CAST.marketer.outfit, 1.3),
      shoes: SHOE,
      beard: brighten(CAST.marketer.beard, 2.6), // full dark beard, lifted so it parts from the outline
    },
  },
  designer: {
    role: 'designer',
    name: 'Designer',
    hair: 'swept',
    outfit: 'coat',
    tie: 'plain',
    skirt: false,
    colors: {
      hair: brighten(CAST.designer.hair, 1.4), // dark gray swept back
      temples: mix(CAST.designer.hair, WHITE, 0.6), // silver at the temples
      skin: mix(brighten(CAST.designer.skin, 1.2), '#E0A07E', 0.3), // cheek under the hall's cold light, warmed
      outfit: brighten(CAST.designer.outfit, 1.45), // blue work coat
      shirt: CAST.designer.outfit2,
      tie: CAST.designer.accent, // dark tie
      badge: brighten(CAST.designer.badge, 0.8), // green lanyard
      cord: CAST.designer.badge,
      legs: mix(CAST.designer.outfit, INK, 0.35),
      shoes: SHOE,
    },
  },
  builder: {
    role: 'builder',
    name: 'Builder 1',
    hair: 'sidePart',
    outfit: 'suit',
    tie: 'striped',
    skirt: false,
    colors: {
      hair: brighten(CAST.builder.hair, 2.2), // dark brown, side-parted
      skin: brighten(CAST.builder.skin, 1.08),
      outfit: brighten(CAST.builder.outfit, 2.1), // navy suit
      shirt: CAST.builder.outfit2,
      tie: brighten(CAST.builder.accent, 3.2), // red and white striped tie
      badge: STAFF_BADGE,
      cord: STAFF_BADGE,
      legs: brighten(CAST.builder.outfit, 2.1),
      shoes: SHOE,
    },
  },
  analyst: {
    role: 'analyst',
    name: 'Analyst',
    hair: 'swept',
    outfit: 'suit',
    tie: 'diamond',
    skirt: false,
    colors: {
      hair: brighten(CAST.analyst.hair, 1.1), // gray swept back
      skin: brighten(CAST.analyst.skin, 1.12),
      outfit: brighten(CAST.analyst.outfit, 1.35), // gray textured suit (blue cast)
      shirt: CAST.analyst.outfit2, // light-blue shirt
      tie: brighten(CAST.analyst.accent, 1.3), // green-gray diamond tie
      badge: STAFF_BADGE,
      cord: brighten(CAST.analyst.badge, 2),
      legs: brighten(CAST.analyst.outfit, 1.25),
      shoes: SHOE,
    },
  },
  writer: {
    role: 'writer',
    name: 'Writer',
    hair: 'bangsLong',
    outfit: 'turtleneck',
    tie: 'none',
    skirt: true,
    colors: {
      hair: brighten(CAST.writer.hair, 1.35), // auburn
      skin: brighten(CAST.writer.skin, 1.08),
      outfit: brighten(CAST.writer.outfit, 1.9), // green turtleneck, sampled in shade
      shirt: brighten(CAST.writer.outfit, 1.9),
      tie: brighten(CAST.writer.outfit, 1.9),
      skirt: mix(CAST.writer.accent, '#3A4560', 0.55), // navy skirt, sampled near black
      badge: STAFF_BADGE,
      cord: STAFF_BADGE,
      legs: mix(brighten(CAST.writer.skin, 1.08), INK, 0.4), // tights
      shoes: SHOE,
    },
  },
  reviewer: {
    role: 'reviewer',
    name: 'Reviewer',
    hair: 'bob',
    outfit: 'dress',
    tie: 'none',
    skirt: true,
    colors: {
      hair: brighten(CAST.reviewer.hair, 1.3), // black bob
      skin: brighten(CAST.reviewer.skin, 1.22),
      outfit: brighten(CAST.reviewer.outfit, 1.6), // navy dress
      shirt: mix(CAST.reviewer.accent, WHITE, 0.72), // white round collar, sampled in shade
      tie: brighten(CAST.reviewer.outfit, 1.6),
      badge: brighten(CAST.reviewer.outfit, 1.6), // no badge visible: drawn in the dress colour
      cord: brighten(CAST.reviewer.outfit, 1.6),
      legs: mix(brighten(CAST.reviewer.skin, 1.22), INK, 0.4),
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
