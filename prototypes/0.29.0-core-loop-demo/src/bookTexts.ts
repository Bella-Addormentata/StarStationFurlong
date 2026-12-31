/**
 * 📖 What is in a skill book to be read (books.ts): it writes itself as its author is at it in TYPE (crtTypeApp.ts), and whoever reads it
 * gets to see it line by line (readingBar.ts). Nobody has to do either for the book to be written or read, but what is there is true
 * of the game, and of use at that level.
 *
 * Pure. What it says in numbers is pinned to where they come from by bookTexts.test.ts.
 */

import { nameOfSkill, plainTitle, volumeOf, type RecipeBook, type SkillBook, type VolumeNo } from './books';
import { linesOfThing } from './recipeBook';
import type { Skill } from './skills';

const TEXTS: Readonly<Record<Skill, Readonly<Record<VolumeNo, readonly string[]>>>> = {
  metalwork: {
    1: [
      'Begin at a WORKSHOP with steel beams and insulation blankets. They are made of common ore, and teach up to level 40.',
      'The more of them you make, the better. Nothing that you make there ever fails.',
      'At level 25 about one piece in 20 costs you no ore. Later that gets better.',
    ],
    2: [
      'Past level 40 beams and blankets teach nothing more. Hull plates and copper pipes teach up to 70.',
      'A WORKSHOP casts metal blocks. Take them in your paws and carry them to a LATHE, where the finer work is done.',
      'If you slip and cut too deep, weld it up with a copper pipe and cut again. Nothing is lost by that.',
    ],
    3: [
      'At the LATHE a thruster nozzle teaches up to 70, and a gas cylinder up to 80.',
      'An engine bell takes three blocks, and counts as much as two of any other part.',
      'A CALIPER GAUGE in the trunk halves how far you go astray, at the LATHE and at the MILL.',
    ],
    4: [
      'Only engine bells, valves and neck rings teach you all the way to 100.',
      'The MILL cuts two valves out of a single block. Engines take four of them.',
      'At level 100 every fifth piece that you make at a WORKSHOP costs you no ore.',
    ],
  },
  assembly: {
    1: [
      'A cargo rack, a machine rack and a trunk are easy to make, and never come out broken.',
      'The WORKBENCH asks for a hex wrench. Every trunk that is made has one in it, so make a trunk first.',
      'Whatever comes out broken can be repaired with a third of its materials. That always works.',
    ],
    2: [
      'A charging dock never comes out broken, and teaches up to level 50.',
      'A CALIPER GAUGE in the trunk: only half as many machines come out broken in that room.',
      'A POWERED DRIVER in the trunk: everything is done a third sooner. Both are made at the WORKBENCH.',
    ],
    3: [
      'From level 50 on neither a WORKSHOP nor a main engine comes out broken any more.',
      'Are you as good as a machine asks for? Then a single copper pipe repairs it.',
      'Robots teach up to 70. ORE CUTTERS teach up to 90, and WORKSHOPS all the way.',
    ],
    4: [
      'A life support pack asks for level 70, and a thruster pack for 80. Take your time with those.',
      'An airlock hatch teaches up to 100, and takes as much material as a WORKSHOP does.',
      'At level 100 your work is done a third sooner than at first.',
    ],
  },
  tailoring: {
    1: [
      'At the SEWING BENCH every piece that you cut by hand counts, and so does every seam.',
      'What a FABRIC CUTTER has cut for you teaches you nothing. The seams still do.',
      'Follow the chalk line slowly. How even the hem is, everybody can see for as long as there is a garment.',
    ],
    2: [
      'A pair of SHEARS in the trunk: you go only half as far astray.',
      'Clothes of synthetic yarn fit closely, and those of cotton hang loosely. Neither is better.',
      'A garment of many pieces has many seams, and teaches you more than a plain one.',
    ],
    3: [
      'At level 50 your scissors go astray 45% less than on your first day.',
      'You can leave a garment on the bench at any time, and go on later. A rested paw is a steady paw.',
      'Draw the pieces in SEW-CAD first. What does not fit on the roll there does not fit on the bench.',
    ],
    4: [
      'A space suit has three layers that are cut and sewn by hand. Begin with the innermost.',
      'The pressure suit takes fabric of synthetic yarn, nearly all of it. Nothing else holds the air in.',
      'The straighter you cut a layer, the longer the air in the suit lasts.',
    ],
  },
  electronics: {
    1: [
      'Two motors take 2 steel beams and 4 copper pipes, at an ELECTRONICS BENCH.',
      'Two control boards take 2 insulation blankets and 2 copper pipes. They are glass fibre with copper on it.',
      'The bench asks for a hull scanner. The multitool does it as well, but takes half as long again.',
    ],
    2: [
      'Now and then one more comes out than you have paid for. At level 50 that is 20 of 100 tries.',
      'Sell what you do not need. Whoever builds machines for air and power needs both.',
      'You need no luck to learn: every motor and every board counts.',
    ],
    3: [
      'Motors teach up to level 70. After that only control boards teach you more.',
      'An ELECTRONICS BENCH in a room of its own keeps the copper dust out of the soup.',
      'At level 75 your work is done a quarter sooner.',
    ],
    4: [
      'At level 100 one more comes out in 40 of 100 tries.',
      'A life support pack takes two motors and two boards, and a thruster pack two boards.',
      'Write it all down. Somebody is at level 1 today.',
    ],
  },
};

/** The lines of a volume, one after the other. */
export const linesOf = ({ skill, vol }: Pick<SkillBook, 'skill' | 'vol'>): readonly string[] => TEXTS[skill][vol];

function skillPage(book: Pick<SkillBook, 'skill' | 'vol' | 'title'>): string[] {
  const { from, to } = volumeOf(book.vol);
  return [book.title, `${nameOfSkill(book.skill)}, VOLUME ${book.vol}: LEVELS ${from} TO ${to}`, '', ...linesOf(book).flatMap((line, i) => [`${i + 1}. ${line}`, ''])];
}

/** All that is typed of it once so big a share of it is done, 0 to 1: headed as a page of an old typewriter is. */
export function typedOf(book: Pick<SkillBook, 'what' | 'skill' | 'vol' | 'title'> | Pick<RecipeBook, 'what' | 'things' | 'title'>, part: number): string {
  const all = (book.what === 'skill' ? skillPage(book) : [book.title, ...(book.title === plainTitle(book) ? [] : [plainTitle(book)]), '', ...book.things.flatMap((thing) => [...linesOfThing(thing), ''])]).join('\n').trimEnd();
  const letters = [...all];
  return letters.slice(0, Math.round(letters.length * Math.min(1, Math.max(0, part)))).join('');
}

/** What somebody reads just now who is so far with it. */
export function readAt(book: Pick<SkillBook, 'what' | 'skill' | 'vol'> | Pick<RecipeBook, 'what' | 'things'>, part: number): string {
  // (Of a drawing there is only its name to read out.)
  const lines = book.what === 'skill' ? linesOf(book) : book.things.map((thing) => ('yarn' in thing ? linesOfThing(thing)[1] : linesOfThing(thing)[0]));
  return lines[Math.min(lines.length - 1, Math.floor(Math.max(0, part) * lines.length))];
}
