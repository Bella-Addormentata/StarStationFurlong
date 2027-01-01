/**
 * 📜 What a diploma looks like (diplomas.ts): a border with a knot in each corner, whom it is for in big letters, what they have reached, and the seal of
 * the skill beside the name of whoever signed it. On a wall, on panels, and in TYPE as it is made (crtDiploma.ts).
 *
 * Pinned by diplomas.test.ts.
 */

import { nameOfDegree, type Diploma } from './diplomas';
import { dateOf } from './news';
import { PIXEL_LINE, type PixelSurface } from './pixelFont';
import { SHEET, coloursOf, heightOf, penOn, setIn, stamp, type Colours } from './sheetKit';
import { SKILLS, type Skill } from './skills';

const EDGE = 26;
const INSIDE = SHEET.w - 2 * EDGE;

/** What is on the seal: an anvil, a wrench, a needle with its thread, and a chip. */
const SIGNS: Readonly<Record<Skill, readonly string[]>> = {
  metalwork: ['...........', '...........', '###########', '#########..', '.#######...', '...###.....', '...###.....', '..#####....', '.#######...', '...........', '...........'],
  assembly: ['..##...##..', '.##.....##.', '.##.....##.', '.###...###.', '..#######..', '....###....', '....###....', '....###....', '....###....', '....###....', '....###....'],
  tailoring: ['.........##', '........#.#', '.......####', '......###..', '.....###...', '....###....', '#..###.....', '.####......', '.##..#.....', '#.....#....', '.......###.'],
  electronics: ['...#.#.#...', '...#.#.#...', '..#######..', '###.....###', '..#.###.#..', '###.###.###', '..#.###.#..', '###.....###', '..#######..', '...#.#.#...', '...#.#.#...'],
};
/** The knot in a corner. */
const KNOT = ['.###...', '#...#..', '#.#.###', '#...#.#', '.###..#', '..#..#.', '..###..'];

/** All of it, SHEET big. */
export function paintDiploma(c2d: PixelSurface, diploma: Diploma, colours: Colours = coloursOf(diploma)): void {
  const { w, h } = SHEET;
  const { paper, ink } = colours;
  const { to, skill, level, by, of, day } = diploma;
  const pen = penOn(c2d);
  pen.fill(paper, 0, 0, w, h);
  const ring = (at: number, wide: number): void => {
    pen.fill(ink, at, at, w - 2 * at, h - 2 * at);
    pen.fill(paper, at + wide, at + wide, w - 2 * (at + wide), h - 2 * (at + wide));
  };
  ring(8, 3);
  ring(14, 1);
  for (const [x, y] of [[4, 4], [w - 18, 4], [4, h - 18], [w - 18, h - 18]]) {
    pen.fill(paper, x, y, 14, 14);
    stamp(pen, KNOT, ink, x, y, 2);
  }
  const center = (text: string, y: number, high: number, most: number): number => pen.set(setIn(text, INSIDE, high, most), ink, EDGE, y, INSIDE);
  let y = center('DIPLOMA', 32, 40, 4) + 8;
  y = center('THIS IS TO SAY THAT', y, PIXEL_LINE, 1) + 6;
  // (The longer the name, the less room there is over and under it.)
  const name = setIn(to.name.toUpperCase(), INSIDE, 44, 4);
  y = pen.set(name, ink, EDGE, y + Math.floor((44 - heightOf(name)) / 2), INSIDE) + Math.ceil((44 - heightOf(name)) / 2) + 6;
  y = center(`HAS REACHED LEVEL ${level} IN`, y, PIXEL_LINE, 1) + 6;
  y = center(SKILLS.find((one) => one.skill === skill)!.name, y, 24, 3) + 4;
  y = center(`AND IS ${/^[AEIOU]/.test(nameOfDegree(level)) ? 'AN' : 'A'} ${nameOfDegree(level)} OF IT`, y, PIXEL_LINE, 1);
  // The seal.
  const [r, x0, y0] = [27, EDGE + 30, h - 66];
  for (let i = -r; i <= r; i++) {
    const far = Math.round(Math.sqrt(r * r - i * i));
    pen.fill(ink, x0 - far, y0 + i, 2 * far, 1);
    const near = Math.abs(i) < r - 2 ? Math.round(Math.sqrt((r - 2) * (r - 2) - i * i)) : 0;
    if (near > 0 && Math.abs(i) < r - 2) pen.fill(paper, x0 - near, y0 + i, 2 * near, 1);
    const inner = Math.abs(i) < r - 4 ? Math.round(Math.sqrt((r - 4) * (r - 4) - i * i)) : 0;
    if (inner > 0) pen.fill(ink, x0 - inner, y0 + i, 2 * inner, 1);
  }
  stamp(pen, SIGNS[skill], paper, x0 - 16, y0 - 16, 3);
  // Who signed it.
  const [x, wide] = [x0 + r + 12, w - EDGE - (x0 + r + 12)];
  const who = setIn(by.name, wide, 2 * PIXEL_LINE, 2);
  pen.set(who, ink, x, y0 - 4 - heightOf(who), wide);
  pen.fill(ink, x, y0 - 2, wide, 1);
  pen.set(setIn(`AT LEVEL ${of}`, wide, PIXEL_LINE, 1), ink, x, y0 + 2, wide);
  pen.set(setIn(dateOf(day).replace(/^(\w{3})\w*/, '$1'), wide, PIXEL_LINE, 1), ink, x, y0 + 4 + PIXEL_LINE, wide);
}
