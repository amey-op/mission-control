// Base colours for the office surfaces, furnishings and role sprites.

/** Shared room surfaces. */
export const ROOM = {
  // Work floor
  mdrWall: '#C3E0E4', // back wall panel beside the clock
  mdrCeiling: '#7FC3BD', // coffered mint-green ceiling panel
  workCeilingLit: '#B8D2CD', // ceiling in the close shot
  mdrLouver: '#2E6578', // shaded louvred wall strip on the right
  mdrPartition: '#184538', // dark-green low partition, shaded face
  mdrPartitionLit: '#308B81', // same partition where light catches it
  mdrDesk: '#D2E3ED', // white desk surface
  // Head's office
  headWall: '#A1B0AF', // pale plaster wall by the fluted panel
  headPanel: '#242624', // fluted dark wood wall panel, lit slat
  headPanelDeep: '#1D2123', // fluted panel in shadow
  headChair: '#182A37', // tufted black leather chair, blue cast
  // Break room
  breakWall: '#0B1411', // dark wall the statement text is shown on
  breakText: '#718185', // white monospace text, mid-fade glyph pixel
  breakStrip: '#E2E5E3', // bright vertical light strip at the wall edge
  // Review room
  wellSkylight: '#FAFDF6', // circular skylight glow
  wellChair: '#3D5C46', // green mid-century chair
} as const

/** Floors. */
export const FLOOR = {
  // Glossy white corridor floor.
  linoleum: '#DFEDEE', // lit centre of the shiny white floor
  linoleumShade: '#ABB9BA', // same floor in the left shade
  carpet: '#6FC295', // Green carpet in open light
  carpetMid: '#56AD7F', // carpet on the right, slightly dimmer
  carpetShadow: '#194425', // carpet in shadow under the desk edge
  carpetMat: '#18393C', // grey-teal chair mat shadow on the carpet
} as const

/** Props: CRT cream, screen, wood veneer. */
export const PROP = {
  crtCream: '#EFF3F5', // cream CRT casing, lit face
  crtCreamShade: '#B5C0C2', // CRT casing side in shade
  screen: '#0E212B', // CRT glass, off or dim
  screenLit: '#10325D', // CRT glass showing a blue terminal display
  woodVeneer: '#241B14', // walnut veneer curved wall
  woodVeneerLit: '#1F160F', // walnut veneer nearer the plant
  deskWood: '#553E2F', // head's office dark wood desk top edge
} as const

type Person = {
  hair: string
  skin: string
  outfit: string
  /** Second outfit colour: shirt, jacket or collar, as named in the comment. */
  outfit2: string
  /** Tie, dress contrast or lanyard cord, as named in the comment. */
  accent: string
  badge: string
}

// Shared blue staff badge.
const STAFF_BADGE = '#12375E'

export const CAST = {
  // Builder 1: brown side-parted hair, navy suit, red and white striped tie.
  builder: {
    hair: '#211506', // dark brown fringe
    skin: '#BD9F94', // cheek
    outfit: '#15202C', // navy suit jacket
    outfit2: '#CADBDF', // white shirt (blue cast)
    accent: '#310805', // dark red striped tie
    badge: STAFF_BADGE,
  },
  // Builder, cubicle variant: white shirt, gray-blue patterned tie, no jacket.
  builderCubicle: {
    hair: '#211506', // same hair as above
    skin: '#BD9F94', // same cheek as above
    outfit: '#D9ECF9', // white shirt, no jacket
    outfit2: '#15202C', // trousers fall back to navy
    accent: '#38709F', // gray-blue patterned tie
    badge: STAFF_BADGE,
  },
  // Marketer: glasses, full dark beard, short dark curly hair, OLIVE-GRAY suit (not navy), white shirt, red striped tie.
  marketer: {
    hair: '#2F2E28', // short dark curly hair
    skin: '#D5AE9F', // forehead
    outfit: '#3D4740', // olive-gray suit jacket
    outfit2: '#E1E4E9', // white shirt
    accent: '#4F1A16', // dark red striped tie
    badge: STAFF_BADGE,
    beard: '#1B0D01', // full dark beard
  },
  // Marketer, cubicle variant: yellow shirt, navy tie.
  marketerCubicle: {
    hair: '#2F2E28', // same hair as above
    skin: '#D5AE9F', // same forehead as above
    outfit: '#F3E9D8', // pale yellow shirt
    outfit2: '#3D4740', // olive-gray suit when worn
    accent: '#143E74', // navy tie
    badge: STAFF_BADGE,
  },
  // Researcher: NO glasses, gray CURLY hair, gray mustache, light-blue shirt, gray suspenders, navy striped tie.
  researcher: {
    hair: '#535B5F', // gray curls
    skin: '#A87662', // cheek
    outfit: '#B2CBDB', // light-blue shirt
    outfit2: '#44556C', // gray-blue suspender
    accent: '#152438', // navy striped tie
    badge: '#9AB6CE', // blue lanyard cord, lit
  },
  // Writer: auburn bangs, green turtleneck (also yellow short-sleeve dress on arrival).
  writer: {
    hair: '#744016', // auburn bangs
    skin: '#C69B77', // cheek
    outfit: '#0F3F42', // green turtleneck, dark teal-green in shade
    outfit2: '#DCAF51', // yellow arrival dress
    accent: '#030E3A', // navy skirt on the seated figure
    badge: STAFF_BADGE,
  },
  // Designer: NO glasses, dark gray hair swept back, blue work coat, white shirt, tie, GREEN lanyard.
  designer: {
    hair: '#303B39', // dark gray swept-back hair
    skin: '#8D7B70', // cheek
    outfit: '#2E4866', // blue work coat
    outfit2: '#C4CED7', // white shirt (cool cast)
    accent: '#314842', // dark striped tie
    badge: '#5F998D', // green lanyard cord
  },
  // Analyst: NO glasses, clean-shaven, gray swept-back hair, gray textured suit, light-blue shirt, green-gray diamond tie, blue lanyard.
  analyst: {
    hair: '#8F9E9F', // gray swept-back hair
    skin: '#A97A6B', // cheek
    outfit: '#324E63', // gray textured suit (blue cast in frame)
    outfit2: '#ACD2E6', // light-blue shirt
    accent: '#24485F', // dark green-gray diamond tie
    badge: '#1D4156', // blue lanyard cord, shaded
  },
  // Head: silver-gray shoulder-length hair, centre part, dark navy high-necked jacket.
  head: {
    hair: '#84817D', // silver-gray hair in light
    skin: '#62473C', // cheek in low light
    outfit: '#0D2235', // dark navy fitted jacket
    outfit2: '#071017', // jacket in deep shade
    accent: '#553E2F', // wood desk edge, used as outfit trim
    badge: '#1D4156', // no badge visible; staff blue used
  },
  // Manager: dark suit, short dark hair.
  manager: {
    hair: '#151C22', // short dark hair
    skin: '#1C1E20', // face, very dark in the frame
    outfit: '#13181C', // black suit jacket
    outfit2: '#7C8691', // white shirt, shaded
    accent: '#13181C', // dark tie, same as jacket
    badge: '#1D4156', // no badge visible; staff blue used
  },
  // Reviewer: black bob, navy dress with white collar (alternate teal dress).
  reviewer: {
    hair: '#191D1C', // black bob
    skin: '#9B7D6C', // cheek
    outfit: '#1F2B36', // navy dress
    outfit2: '#0F2A30', // teal dress
    accent: '#596766', // white bow collar, shaded
    badge: '#0F2A30', // no badge visible; dress colour used
  },
} satisfies Record<string, Person & { beard?: string }>

export type CastId = keyof typeof CAST

export const PALETTE = { room: ROOM, floor: FLOOR, prop: PROP, cast: CAST } as const
