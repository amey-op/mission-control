// Hair: one hand-drawn front template per style (indexed rows on the 24x32 grid, segment form [x, pixels]),
// plus the few numbers the side and back views are built from. Keys: h hair, H light, j shade, i temples,
// s skin (a parting line). Head skin in the front view spans x 6..17, y 3..13; ears at x 5 and 18, y 9..10.

import type { HairStyle } from '../../../theme/cast'
import type { Template } from './engine'

export type HairShape = {
  front: Template
  /** last row of hair over the face, seen from the side */
  fringe: number
  /** last row of hair at the back of the head */
  len: number
  /** hair one pixel outside the skull (top and back) */
  volume: boolean
  curly: boolean
  /** hair falls past the shoulders and covers the ears */
  long: boolean
  /** bangs that stand off the forehead in the side view */
  bangs: boolean
  /** temples drawn with key i (silver on the Designer) */
  temples: boolean
}

const sides = (a: number, l: string, b: number, r: string, n: number): Template => Array.from({ length: n }, () => [[a, l], [b, r]])

export const HAIR: Record<HairStyle, HairShape> = {
  // Builder: brown, side-parted, fringe swept to his left
  sidePart: {
    front: [
      null,
      [8, 'hhhhhhhh'],
      [6, 'hhhjHHHHhhhh'],
      [5, 'hhhjhHHhhhhhhj'],
      [5, 'hhjhhhhhhhhhhj'],
      [[5, 'hhh'], [11, 'hhhhhhhj']],
      [[5, 'hh'], [13, 'hhhhhj']],
      [[5, 'hh'], [16, 'hhj']],
      [[5, 'hh'], [17, 'hj']],
    ],
    fringe: 5,
    len: 12,
    volume: true,
    curly: false,
    long: false,
    bangs: false,
    temples: false,
  },
  // Manager: close crop, straight hairline, no volume (keeps him tall and neat)
  crop: {
    front: [
      null,
      null,
      [7, 'hhhhhhhhhh'],
      [6, 'hhhHHHHhhhhh'],
      [6, 'hhHhhhhhhhhj'],
      [6, 'hjjjjjjjjjjj'],
      [[6, 'h'], [17, 'j']],
    ],
    fringe: 5,
    len: 11,
    volume: false,
    curly: false,
    long: false,
    bangs: false,
    temples: false,
  },
  // Researcher: gray curls with volume, high forehead
  curly: {
    front: [
      null,
      [7, 'hh.hhh.hhh'],
      [5, 'hhhHhHhhHhhhhh'],
      [4, 'hhHhHhhHhhHhhhhj'],
      [4, 'hhhjhhjhhjhhjhhj'],
      [[4, 'hhhh'], [16, 'hhhj']],
      [[4, 'hhh'], [17, 'hhj']],
      [[4, 'hjh'], [17, 'hjj']],
      [[4, 'hh'], [18, 'hj']],
    ],
    fringe: 4,
    len: 12,
    volume: true,
    curly: true,
    long: false,
    bangs: false,
    temples: false,
  },
  // Marketer: short dark curls, tight to the head
  curlyShort: {
    front: [
      null,
      [7, 'hh.hhhh.hh'],
      [6, 'hHhhHhhHhhhh'],
      [5, 'hhjhhjhhjhhjhj'],
      [5, 'hhhhhhhhhhhhhj'],
      [[5, 'hhj'], [16, 'hhj']],
      [[5, 'hh'], [17, 'hj']],
    ],
    fringe: 5,
    len: 11,
    volume: true,
    curly: true,
    long: false,
    bangs: false,
    temples: false,
  },
  // Designer and Analyst: combed straight back, streaked; Designer's temples are silver
  swept: {
    front: [
      null,
      [7, 'hhhhhhhhhh'],
      [6, 'hHHHHHHHHhhh'],
      [5, 'hhhhhhhhhhhhhj'],
      [5, 'hHHHHHHHHHHhhj'],
      [[5, 'hhh'], [16, 'hhj']],
      [[5, 'ih'], [17, 'hi']],
      [[5, 'ih'], [17, 'hi']],
      [[5, 'i'], [18, 'i']],
    ],
    fringe: 4,
    len: 12,
    volume: true,
    curly: false,
    long: false,
    bangs: false,
    temples: true,
  },
  // Writer: auburn, straight bangs, shoulder length
  bangsLong: {
    front: [
      null,
      [7, 'hhhhhhhhhh'],
      [5, 'hhhHHHHHHhhhhh'],
      [4, 'hhHHHhhhhhhhhhhj'],
      [4, 'hhhhhhhhhhhhhhhj'],
      [4, 'hhhhhhhhhhhhhhhj'],
      [4, 'hhhjhhjhhjhhjhhj'],
      ...sides(4, 'hhh', 17, 'hhj', 6),
      ...sides(4, 'hhhh', 16, 'hhhj', 3),
      [[4, 'jHhh'], [16, 'hhHj']],
      [[4, 'jj'], [18, 'jj']],
    ],
    fringe: 7,
    len: 17,
    volume: true,
    curly: false,
    long: true,
    bangs: true,
    temples: false,
  },
  // Head: silver, centre part, shoulder length, swept away from the forehead
  silverPart: {
    front: [
      null,
      [7, 'hhhhhhhhhh'],
      [5, 'hhHHHhssHHHhhh'],
      [4, 'hhHHhhhjjhhHHhhj'],
      [4, 'hhhhhhh..hhhhhhj'],
      [4, 'hhhhhh....hhhhhj'],
      [[4, 'hhhhh'], [15, 'hhhhj']],
      [[4, 'hhhh'], [16, 'hhhj']],
      ...sides(4, 'hhh', 17, 'hhj', 5),
      ...sides(4, 'hhhh', 16, 'hhhj', 3),
      [[4, 'Hhhj'], [16, 'jhhH']],
    ],
    fringe: 4,
    len: 16,
    volume: true,
    curly: false,
    long: true,
    bangs: false,
    temples: false,
  },
  // Reviewer: black chin-length bob, blunt straight bangs
  bob: {
    front: [
      null,
      [7, 'hhhhhhhhhh'],
      [5, 'hhhHHHHhhhhhhh'],
      [4, 'hhHHHhhhhhhhhhhj'],
      [4, 'hhhhhhhhhhhhhhhj'],
      [4, 'hhhhhhhhhhhhhhhj'],
      [4, 'hhhhhhhhhhhhhhhj'],
      [4, 'hhhjjjjjjjjjjhhj'],
      ...sides(4, 'hhh', 17, 'hhj', 5),
      [[4, 'jjjj'], [16, 'jjjj']],
    ],
    fringe: 7,
    len: 13,
    volume: true,
    curly: false,
    long: true,
    bangs: true,
    temples: false,
  },
}
