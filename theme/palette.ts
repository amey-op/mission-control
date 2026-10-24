// Office palette, sampled from reference stills that are kept locally and are not part of this repository.
// Method: mean of a 5x5 to 9x9 pixel patch at the pixel (x,y) named in each comment, on the
// original saved file. Image names drop the date prefix and the "ref-" stem and keep the
// 2026-10-24 set unless a "10-23" tag is shown. Rooms covered: MDR floor, head's office,
// Wellness, break room. Corrections follow theme/REFERENCES.md section 1 (not the old plan).
// Stills are private design reference only.

/** Shared room surfaces. */
export const ROOM = {
  // MDR floor
  mdrWall: '#C3E0E4', // mdr-cubicles (900,200), back wall panel beside the clock
  mdrCeiling: '#7FC3BD', // mdr-cubicles (300,95), coffered mint-green ceiling panel
  mdrCeilingLit: '#B8D2CD', // mdr-mark-dylan-irving-helly (560,120), ceiling in the close shot
  mdrLouver: '#2E6578', // mdr-cubicles (1340,300), shaded louvred wall strip on the right
  mdrPartition: '#184538', // mdr-cubicles (420,280), dark-green low partition, shaded face
  mdrPartitionLit: '#308B81', // mdr-cubicles (740,270), same partition where light catches it
  mdrDesk: '#D2E3ED', // mdr-cubicles (820,395), white desk surface
  // Head's office
  headWall: '#A1B0AF', // cobel-arquette-s1 (900,150), pale plaster wall by the fluted panel
  headPanel: '#242624', // cobel-arquette-s1 (1050,100), fluted dark wood wall panel, lit slat
  headPanelDeep: '#1D2123', // cobel-arquette-s1 (1100,170), fluted panel in shadow
  headChair: '#182A37', // cobel-arquette-s1 (200,470), tufted black leather chair, blue cast
  // Break room
  breakWall: '#0B1411', // break-room (500,60), dark wall the statement text is shown on
  breakText: '#718185', // break-room (95,130), white monospace text, mid-fade glyph pixel
  breakStrip: '#E2E5E3', // break-room (895,300), bright vertical light strip at the wall edge
  // Wellness
  wellSkylight: '#FAFDF6', // wellness-irving (1030,100), circular skylight glow
  wellChair: '#3D5C46', // wellness-irving (205,520), green mid-century chair
} as const

/** Floors. */
export const FLOOR = {
  // Linoleum: no MDR, office or break room frame shows a clean lino floor, so this is the white
  // glossy floor of the Optics and Design hall, the closest saved sample (use for corridors).
  linoleum: '#DFEDEE', // optics-design-dept (700,660), lit centre of the shiny white floor
  linoleumShade: '#ABB9BA', // optics-design-dept (300,680), same floor in the left shade
  carpet: '#6FC295', // mdr-cubicles (60,470), MDR green carpet in open light
  carpetMid: '#56AD7F', // mdr-cubicles (1300,600), carpet on the right, slightly dimmer
  carpetShadow: '#194425', // mdr-cubicles (700,670), carpet in shadow under the desk edge
  carpetMat: '#18393C', // mdr-cubicles (1000,640), grey-teal chair mat shadow on the carpet
} as const

/** Props: CRT cream, screen, wood veneer. */
export const PROP = {
  crtCream: '#EFF3F5', // mdr-cubicles (610,320), cream CRT casing, lit face
  crtCreamShade: '#B5C0C2', // cobel-arquette-s1 (1150,420), CRT casing side in shade
  screen: '#0E212B', // cobel-arquette-s1 (910,400), CRT glass, off or dim
  screenLit: '#10325D', // mdr-cubicles (1010,325), CRT glass showing a blue refinement screen
  woodVeneer: '#241B14', // wellness-irving (1100,380), walnut veneer curved wall
  woodVeneerLit: '#1F160F', // wellness-irving (1000,450), walnut veneer nearer the plant
  deskWood: '#553E2F', // cobel-arquette-s1 (700,645), head's office dark wood desk top edge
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

// MDR staff wear blue lanyard badges. Dylan's badge card is the one clear sample.
const MDR_BADGE = '#12375E' // mdr-mark-dylan-irving-helly (677,578), blue badge card on Dylan

export const CAST = {
  // Mark S.: brown side-parted hair, navy suit, red and white striped tie (REFERENCES: keep both variants).
  mark: {
    hair: '#211506', // mdr-mark-dylan-irving-helly (190,150), dark brown fringe
    skin: '#BD9F94', // mdr-mark-dylan-irving-helly (260,200), cheek
    outfit: '#15202C', // mdr-mark-dylan-irving-helly (150,520), navy suit jacket
    outfit2: '#CADBDF', // mdr-mark-dylan-irving-helly (385,480), white shirt (blue cast)
    accent: '#310805', // mdr-mark-dylan-irving-helly (345,455), dark red striped tie
    badge: MDR_BADGE,
  },
  // Mark, cubicle variant: white shirt, gray-blue patterned tie, no jacket.
  markCubicle: {
    hair: '#211506', // mdr-mark-dylan-irving-helly (190,150), same hair as above
    skin: '#BD9F94', // mdr-mark-dylan-irving-helly (260,200), same cheek as above
    outfit: '#D9ECF9', // mdr-cubicles (1160,290), white shirt, no jacket
    outfit2: '#15202C', // mdr-mark-dylan-irving-helly (150,520), trousers fall back to navy
    accent: '#38709F', // mdr-cubicles (1128,265), gray-blue patterned tie
    badge: MDR_BADGE,
  },
  // Dylan G.: glasses, full dark beard, short dark curly hair, OLIVE-GRAY suit (not navy), white shirt, red striped tie.
  dylan: {
    hair: '#2F2E28', // mdr-mark-dylan-irving-helly (745,115), short dark curly hair
    skin: '#D5AE9F', // mdr-mark-dylan-irving-helly (700,172), forehead
    outfit: '#3D4740', // mdr-mark-dylan-irving-helly (540,430), olive-gray suit jacket
    outfit2: '#E1E4E9', // mdr-mark-dylan-irving-helly (800,520), white shirt
    accent: '#4F1A16', // mdr-mark-dylan-irving-helly (695,520), dark red striped tie
    badge: MDR_BADGE,
    beard: '#1B0D01', // mdr-mark-dylan-irving-helly (700,335), full dark beard
  },
  // Dylan, cubicle variant: yellow shirt, navy tie.
  dylanCubicle: {
    hair: '#2F2E28', // mdr-mark-dylan-irving-helly (745,115), same hair as above
    skin: '#D5AE9F', // mdr-mark-dylan-irving-helly (700,172), same forehead as above
    outfit: '#F3E9D8', // mdr-cubicles (480,370), pale yellow shirt
    outfit2: '#3D4740', // mdr-mark-dylan-irving-helly (540,430), olive-gray suit when worn
    accent: '#143E74', // mdr-cubicles (465,350), navy tie
    badge: MDR_BADGE,
  },
  // Irving B.: NO glasses, gray CURLY hair, gray mustache, light-blue shirt, gray suspenders, navy striped tie.
  irving: {
    hair: '#535B5F', // burt-irving-art (950,55), gray curls
    skin: '#A87662', // mdr-mark-dylan-irving-helly (1030,190), cheek
    outfit: '#B2CBDB', // burt-irving-art (820,640), light-blue shirt
    outfit2: '#44556C', // burt-irving-art (1200,560), gray-blue suspender
    accent: '#152438', // mdr-mark-dylan-irving-helly (1005,400), navy striped tie
    badge: '#9AB6CE', // burt-irving-art (1030,580), blue lanyard cord, lit
  },
  // Helly R.: auburn bangs, green turtleneck (also yellow short-sleeve dress on arrival).
  helly: {
    hair: '#744016', // mdr-mark-dylan-irving-helly (1300,190), auburn bangs
    skin: '#C69B77', // mdr-mark-dylan-irving-helly (1235,310), cheek
    outfit: '#0F3F42', // mdr-cubicles (940,400), green turtleneck, dark teal-green in shade
    outfit2: '#DCAF51', // mdr-mark-dylan-irving-helly (1330,540), yellow arrival dress
    accent: '#030E3A', // mdr-cubicles (880,480), navy skirt on the seated figure
    badge: MDR_BADGE,
  },
  // Burt G.: NO glasses, dark gray hair swept back, blue work coat, white shirt, tie, GREEN lanyard (MDR staff wear blue).
  burt: {
    hair: '#303B39', // burt-lab-coat-hall (520,60), dark gray swept-back hair
    skin: '#8D7B70', // burt-lab-coat-hall (500,230), cheek
    outfit: '#2E4866', // burt-lab-coat-hall (330,520), blue work coat
    outfit2: '#C4CED7', // burt-lab-coat-hall (500,480), white shirt (cool cast)
    accent: '#314842', // burt-lab-coat-hall (550,530), dark striped tie (REFERENCES says black, frame shows navy/green-black)
    badge: '#5F998D', // burt-irving-art (311,609), green lanyard cord
  },
  // Petey K.: NO glasses, clean-shaven, gray swept-back hair, gray textured suit, light-blue shirt, green-gray diamond tie, blue lanyard.
  petey: {
    hair: '#8F9E9F', // petey-suit-office (640,50), gray swept-back hair
    skin: '#A97A6B', // petey-suit-office (700,220), cheek
    outfit: '#324E63', // petey-suit-office (500,520), gray textured suit (blue cast in frame)
    outfit2: '#ACD2E6', // petey-suit-office (660,400), light-blue shirt
    accent: '#24485F', // petey-suit-office (735,520), dark green-gray diamond tie
    badge: '#1D4156', // petey-suit-office (712,455), blue lanyard cord, shaded
  },
  // Harmony Cobel: silver-gray shoulder-length hair, centre part, dark navy high-necked jacket. Season 2 outfits not verified.
  cobel: {
    hair: '#84817D', // cobel-arquette-s1 (740,320), silver-gray hair in light
    skin: '#62473C', // cobel-arquette-s1 (690,225), cheek in low light
    outfit: '#0D2235', // cobel-arquette-s1 (850,430), dark navy fitted jacket
    outfit2: '#071017', // cobel-arquette-s1 (450,470), jacket in deep shade
    accent: '#553E2F', // cobel-arquette-s1 (700,645), wood desk edge, used as outfit trim
    badge: '#1D4156', // petey-suit-office (712,455), no badge visible in cobel-arquette-s1; staff blue used
  },
  // Seth Milchick: dark suit, short dark hair. Source frame is a low-res search screenshot, so values run dark.
  milchick: {
    hair: '#151C22', // 10-23 cobel-desk-milchick-standing (392,100), short dark hair
    skin: '#1C1E20', // 10-23 cobel-desk-milchick-standing (392,125), face, very dark in the frame
    outfit: '#13181C', // 10-23 cobel-desk-milchick-standing (380,175), black suit jacket
    outfit2: '#7C8691', // 10-23 cobel-desk-milchick-standing (395,150), white shirt, shaded
    accent: '#13181C', // 10-23 cobel-desk-milchick-standing (380,175), dark tie, same as jacket
    badge: '#1D4156', // petey-suit-office (712,455), no badge visible in the frame; staff blue used
  },
  // Ms. Casey: black bob, navy dress with white collar (teal dress in Wellness).
  casey: {
    hair: '#191D1C', // 10-23 ms-casey (275,143), black bob
    skin: '#9B7D6C', // 10-23 ms-casey (282,163), cheek
    outfit: '#1F2B36', // 10-23 ms-casey (267,200), navy dress
    outfit2: '#0F2A30', // wellness-irving (1040,560), teal Wellness dress
    accent: '#596766', // 10-23 ms-casey (283,182), white bow collar, shaded
    badge: '#0F2A30', // wellness-irving (1040,560), no badge visible; dress colour used
  },
} satisfies Record<string, Person & { beard?: string }>

export type CastId = keyof typeof CAST

export const PALETTE = { room: ROOM, floor: FLOOR, prop: PROP, cast: CAST } as const
