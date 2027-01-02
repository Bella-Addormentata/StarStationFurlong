/**
 * 🧵 Yarn: what a SPINNING MACHINE makes of raw materials (spinningHere.ts), and a KNITTING MACHINE knits (knit.ts).
 * Dorkmo, 2026-12-31: "should we also make a spinning machine? that is where we would insert the raw materials to make the
 * yarn?" And of its screen: "we can select different recepies from the screen and it will display how much of each material
 * has been inserted our of the required amount? players could also insert random amount of materials without a recipie and it
 * will output varied things?"
 *
 * What comes out goes by what went in, and by nothing else: the same mix is the same yarn for everybody, so there are yarns
 * to be found, and what somebody found others can make too.
 *
 *  - What it is spun of: cotton, or 🧪 synthetic fiber, which is made of CO₂ and hydrogen, one of each. That stretches, so
 *    clothes of it fit closely (garmentShape.ts), and half of each stretches half as much. Each of those is one spool.
 *  - Its colour: by the dyes that the rest comes to. The one that there is most of is what it looks like, and the next is in
 *    it as flecks, as in tweed. How much of them there is for so many spools makes it pale or deep.
 *  - And how it feels: silica that is left over makes it silky, hydrogen that is left over fluffy, and anorthite paler.
 *
 * A spool is a unit of goods (ore.ts) of a kind that says all of that. There are thousands of them, so they are in no list:
 * a count has those that there are.
 *
 * Pure: no DOM, no docs. Pinned by yarn.test.ts.
 */

import type { DugKind } from './ore';

/** What yarn is called among goods: `yarn`, and a letter for each of what there is to say of it. */
export type YarnKind = `yarn${string}`;

// ── Colours ──────────────────────────────────────────────────────────────────

/** How strong a colour is. */
export type Shade = 'pale' | 'normal' | 'deep';
type DyeOre = Exclude<DugKind, 'ice' | 'dryice'>;
export interface Dye {
  id: string;
  letter: string;
  /** What players call it, and what it looks like, by how strong it is. */
  names: Readonly<Record<Shade, string>>;
  colors: Readonly<Record<Shade, number>>;
  /** What it is made of, a unit of each… */
  ores: readonly DyeOre[];
  /** …and so much CO₂. */
  co2?: number;
  /** 🌟 Does it glitter, or give off light of its own? */
  look?: 'glitters' | 'glows';
}

/** The colours. Cotton is white by itself, and so is what is synthetic; the others are made of what everybody can dig. (Blue
 *  is what the Egyptians made of silica, copper and lime, and there is lime in anorthite.) 🌟 The last three take something
 *  rare, of which there is a rock only one day a week (oreRocks.ts). */
export const DYES = [
  { id: 'white', letter: 'w', names: { pale: 'white', normal: 'white', deep: 'white' }, colors: { pale: 0xf3ecdc, normal: 0xf3ecdc, deep: 0xf3ecdc }, ores: [] },
  { id: 'rust', letter: 'r', names: { pale: 'salmon pink', normal: 'rust red', deep: 'oxblood' }, colors: { pale: 0xe0977c, normal: 0xb5492a, deep: 0x6e2219 }, ores: ['iron'] },
  { id: 'ochre', letter: 'o', names: { pale: 'straw yellow', normal: 'ochre', deep: 'amber brown' }, colors: { pale: 0xedd08d, normal: 0xd99a3a, deep: 0x9a5c17 }, ores: ['iron', 'anorthite'] },
  { id: 'green', letter: 'g', names: { pale: 'mint', normal: 'verdigris', deep: 'sea green' }, colors: { pale: 0xa6d8bf, normal: 0x4f9b7e, deep: 0x1f5e4c }, ores: ['copper'] },
  { id: 'blue', letter: 'b', names: { pale: 'sky blue', normal: 'Egyptian blue', deep: 'navy blue' }, colors: { pale: 0x8fb8e6, normal: 0x2f62b5, deep: 0x182f66 }, ores: ['silica', 'copper', 'anorthite'] },
  { id: 'black', letter: 'k', names: { pale: 'ash gray', normal: 'soot black', deep: 'jet black' }, colors: { pale: 0x8d8b91, normal: 0x2b2a30, deep: 0x111114 }, ores: [], co2: 1 },
  { id: 'violet', letter: 'v', names: { pale: 'lilac', normal: 'cobalt violet', deep: 'royal purple' }, colors: { pale: 0xb99be0, normal: 0x7b3fb8, deep: 0x431c70 }, ores: ['cobalt'] },
  { id: 'gold', letter: 'a', names: { pale: 'champagne', normal: 'gold', deep: 'old gold' }, colors: { pale: 0xe8cf8c, normal: 0xd9a62b, deep: 0x9c6f12 }, ores: ['gold'], look: 'glitters' },
  { id: 'glow', letter: 'l', names: { pale: 'moonlight green', normal: 'glowing green', deep: 'glowing emerald' }, colors: { pale: 0xb8ffc6, normal: 0x6dff8a, deep: 0x1fd55c }, ores: ['willemite'], look: 'glows' },
] as const satisfies readonly Dye[];
export type DyeId = (typeof DYES)[number]['id'];
export const isDye = (id: unknown): id is DyeId => DYES.some((dye) => dye.id === id);
export const dyeOf = (id: DyeId): Dye => DYES.find((dye) => dye.id === id)!;
/** 🖨️ What of them a printer has for ink. (White on white paper is none.) */
export const INKS: readonly DyeId[] = ['black', ...DYES.map(({ id }) => id).filter((id) => id !== 'white' && id !== 'black')];

// ── What there is to say of a yarn ───────────────────────────────────────────

/** 🧪 How much of it is synthetic: none, some, or all. */
export type Fiber = 'cotton' | 'blend' | 'synthetic';
export interface Yarn {
  fiber: Fiber;
  dye: DyeId;
  shade: Shade;
  /** Another colour that is in it as flecks. */
  fleck: DyeId | null;
  silky: boolean;
  fluffy: boolean;
}

const FIBERS: Readonly<Record<Fiber, string>> = { cotton: 'c', blend: 'b', synthetic: 's' };
const SHADES: Readonly<Record<Shade, string>> = { pale: 'p', normal: 'n', deep: 'd' };
/** (None of a kind.) */
const NONE = 'x';
const FEELS = [[false, false, NONE], [true, false, 's'], [false, true, 'f'], [true, true, 'b']] as const;
const keyOf = <T extends string>(of: Readonly<Record<T, string>>, letter: string): T | undefined => (Object.keys(of) as T[]).find((key) => of[key] === letter);
const dyeBy = (letter: string): DyeId | undefined => DYES.find((dye) => dye.letter === letter)?.id;

/** What goods it is. */
export function kindOf({ fiber, dye, shade, fleck, silky, fluffy }: Yarn): YarnKind {
  const feel = FEELS.find(([silk, fluff]) => silk === silky && fluff === fluffy)![2];
  return `yarn${FIBERS[fiber]}${dyeOf(dye).letter}${SHADES[shade]}${fleck ? dyeOf(fleck).letter : NONE}${feel}`;
}
/** A yarn that is one colour and no more. */
export const plain = (dye: DyeId, fiber: Fiber = 'cotton', shade: Shade = 'normal'): YarnKind => kindOf({ fiber, dye, shade, fleck: null, silky: false, fluffy: false });

const read = new Map<string, Yarn | null>();
/** What there is to say of goods of that kind; null for whatever is no yarn, or one that only a later game knows. */
export function yarnOf(kind: unknown): Yarn | null {
  if (typeof kind !== 'string' || !kind.startsWith('yarn') || kind.length !== 9) return null;
  const had = read.get(kind);
  if (had !== undefined) return had;
  if (read.size > 2000) read.clear();
  const [f, d, s, k, e] = kind.slice(4);
  const [fiber, dye, shade, fleck, feel] = [keyOf(FIBERS, f), dyeBy(d), keyOf(SHADES, s), k === NONE ? null : dyeBy(k), FEELS.find(([, , letter]) => letter === e)];
  // (White is white, and has no flecks: there is one name for each.)
  const makesSense = fiber && dye && shade && fleck !== undefined && feel && fleck !== dye && fleck !== 'white' && (dye !== 'white' || (shade === 'normal' && !fleck));
  const yarn = makesSense ? { fiber, dye, shade, fleck, silky: feel[0], fluffy: feel[1] } : null;
  read.set(kind, yarn);
  return yarn;
}
export const isYarn = (kind: unknown): kind is YarnKind => yarnOf(kind) !== null;

/** 🧪 How far a yarn stretches, 0 to 1, and 1 as far as what is all synthetic. */
export const stretchOf = (kind: YarnKind): number => ({ cotton: 0, blend: 0.5, synthetic: 1 })[yarnOf(kind)?.fiber ?? 'cotton'];

/** What it is called, in the middle of a sentence. */
export function yarnName(kind: YarnKind): string {
  const yarn = yarnOf(kind);
  if (!yarn) return 'yarn';
  const { fiber, dye, shade, fleck, silky, fluffy } = yarn;
  return [
    dyeOf(dye).names[shade], fleck && `and ${dyeOf(fleck).names.normal} tweed`, silky && 'silky', fluffy && 'fluffy', { cotton: 'cotton', blend: 'half-stretchy', synthetic: 'stretchy' }[fiber], 'yarn',
  ].filter(Boolean).join(' ');
}

/** What it looks like. */
export interface YarnLook {
  color: number;
  look?: Dye['look'];
  /** Another colour, in one stitch of a few. */
  fleck?: Omit<YarnLook, 'fleck' | 'smooth' | 'fluffy'>;
  /** As smooth as satin, … */
  smooth?: true;
  /** …or with a haze of loose fibers. */
  fluffy?: true;
}
export function yarnLook(kind: YarnKind): YarnLook {
  const { fiber, dye, shade, fleck, silky, fluffy } = yarnOf(kind) ?? yarnOf(plain('white'))!;
  const of = (id: DyeId, how: Shade): Pick<YarnLook, 'color' | 'look'> => ({ color: dyeOf(id).colors[how], ...(dyeOf(id).look && { look: dyeOf(id).look }) });
  return { ...of(dye, shade), ...(fleck && { fleck: of(fleck, 'normal') }), ...((silky || fiber === 'synthetic') && { smooth: true }), ...(fluffy && { fluffy: true }) };
}

const channels = (color: number): number[] => [16, 8, 0].map((shift) => (color >> shift) & 0xff);
export const cssOf = (color: number): string => `#${color.toString(16).padStart(6, '0')}`;
/** Its colour as that of its name on a screen, where all is dark. */
function readable(color: number): string {
  const [r, g, b] = channels(color);
  const dark = Math.max(0, 0.62 - (0.3 * r + 0.59 * g + 0.11 * b) / 255);
  return cssOf([r, g, b].reduce((sum, one) => sum * 256 + Math.round(one + (255 - one) * dark), 0));
}

const infos = new Map<YarnKind, { kind: YarnKind; name: string; color: number; css: string }>();
/** A yarn as one of the goods in a pack. The same object each time. */
export function yarnInfo(kind: YarnKind): { kind: YarnKind; name: string; color: number; css: string } {
  const { color } = yarnLook(kind);
  return infos.get(kind) ?? infos.set(kind, { kind, name: yarnName(kind), color, css: readable(color) }).get(kind)!;
}

// ── What it is spun of ───────────────────────────────────────────────────────

/** What can go into the machine: CO₂ comes out of the station's tanks, and so does hydrogen, half a kWh of it at a time. */
export type Stuff = 'cotton' | DyeOre | 'co2' | 'hydrogen';
export const STUFFS: ReadonlyArray<{ stuff: Stuff; name: string }> = [
  { stuff: 'cotton', name: 'COTTON' }, { stuff: 'co2', name: 'CO₂' }, { stuff: 'hydrogen', name: 'HYDROGEN' }, { stuff: 'iron', name: 'IRON ORE' }, { stuff: 'silica', name: 'SILICA' },
  { stuff: 'copper', name: 'COPPER ORE' }, { stuff: 'anorthite', name: 'ANORTHITE' }, { stuff: 'cobalt', name: 'COBALT ORE' }, { stuff: 'gold', name: 'GOLD' }, { stuff: 'willemite', name: 'WILLEMITE' },
];
export type Gas = 'co2' | 'hydrogen';
export type Solid = Exclude<Stuff, Gas>;
export const GASES: readonly Gas[] = ['co2', 'hydrogen'];
export const isGas = (stuff: Stuff): stuff is Gas => stuff === 'co2' || stuff === 'hydrogen';
/** The watt-hours in one measure of hydrogen, that is what a fuel cell makes of it (hydrogen.ts). */
export const HYDROGEN_WH = 500;

export type Mix = Readonly<Partial<Record<Stuff, number>>>;
export const has = (mix: Mix, stuff: Stuff): number => mix[stuff] ?? 0;
/** The spools that one turn makes at most, and as many of anything go in. */
export const MOST_SPOOLS = 8;

/** A mix out of a record: null for anything that no machine takes. */
export function asMix(value: unknown): Mix | null {
  if (typeof value !== 'object' || value === null) return null;
  const all = value as Record<string, unknown>;
  const mix: Partial<Record<Stuff, number>> = {};
  for (const { stuff } of STUFFS) {
    const n = all[stuff];
    if (n === undefined || n === 0) continue;
    if (!Number.isInteger(n) || (n as number) < 0 || (n as number) > MOST_SPOOLS) return null;
    mix[stuff] = n as number;
  }
  return mix;
}
/** The same for all that are the same. */
export const mixKey = (mix: Mix): string => STUFFS.filter(({ stuff }) => has(mix, stuff) > 0).map(({ stuff }) => `${stuff}${has(mix, stuff)}`).join('');

/** The spools that this makes: one of each cotton, and one of each CO₂ that there is hydrogen for. */
const synthetic = (mix: Mix): number => Math.min(has(mix, 'co2'), has(mix, 'hydrogen'));
export const spoolsOf = (mix: Mix): number => has(mix, 'cotton') + synthetic(mix);

/** Dyes in the order in which they are made of what there is: first what takes the most. */
const BY_NEEDS: readonly DyeId[] = ['blue', 'ochre', 'glow', 'gold', 'violet', 'rust', 'green', 'black'];
/** …and which of two shows more, where there is as much of the one as of the other. */
const SHOWS: readonly DyeId[] = ['gold', 'glow', 'violet', 'blue', 'ochre', 'rust', 'green', 'black'];
/** So many for each four spools are pale, and so many deep. */
const [PALE, DEEP] = [0.75, 2];

/** What this mix is spun into, or null where there is nothing in it to spin. */
export function spun(mix: Mix): { yarn: YarnKind; spools: number } | null {
  const [spools, made] = [spoolsOf(mix), synthetic(mix)];
  if (spools < 1) return null;
  const left: Partial<Record<Stuff, number>> = { ...mix, cotton: 0, co2: has(mix, 'co2') - made, hydrogen: has(mix, 'hydrogen') - made };
  const dyes = new Map<DyeId, number>();
  for (const id of BY_NEEDS) {
    const { ores, co2 = 0 } = dyeOf(id);
    const needs: Stuff[] = [...ores, ...(co2 > 0 ? ['co2' as const] : [])];
    const sets = Math.min(...needs.map((stuff) => left[stuff] ?? 0));
    if (sets < 1) continue;
    dyes.set(id, sets);
    for (const stuff of needs) left[stuff]! -= sets;
  }
  const [main, fleck] = SHOWS.filter((id) => dyes.has(id)).sort((a, b) => dyes.get(b)! - dyes.get(a)!);
  const strong = ([...dyes.values()].reduce((sum, sets) => sum + sets, 0) * 4) / spools;
  const shade = (strong < PALE ? 0 : strong < DEEP ? 1 : 2) - ((left.anorthite ?? 0) > 0 ? 1 : 0);
  return {
    spools,
    yarn: kindOf({
      fiber: made === 0 ? 'cotton' : made === spools ? 'synthetic' : 'blend', dye: main ?? 'white', shade: main ? (['pale', 'normal', 'deep'] as const)[Math.max(0, shade)] : 'normal',
      fleck: fleck ?? null, silky: (left.silica ?? 0) > 0, fluffy: left.hydrogen! > 0,
    }),
  };
}

/** How much more of this fits in: no more of it than the machine holds, and no more spools than one turn makes. With a
 *  recipe, as much as that still needs. */
export function fitsIn(mix: Mix, stuff: Stuff, needs: Mix | null = null): number {
  if (needs) return Math.max(0, has(needs, stuff) - has(mix, stuff));
  let more = MOST_SPOOLS - has(mix, stuff);
  while (more > 0 && spoolsOf({ ...mix, [stuff]: has(mix, stuff) + more }) > MOST_SPOOLS) more--;
  return Math.max(0, more);
}
/** Is all of it in there? */
export const isAllIn = (mix: Mix, needs: Mix): boolean => STUFFS.every(({ stuff }) => has(mix, stuff) >= has(needs, stuff));

// ── Recipes ──────────────────────────────────────────────────────────────────

export interface Recipe {
  yarn: YarnKind;
  needs: Mix;
}
const recipe = (needs: Mix): Recipe => ({ needs, yarn: spun(needs)!.yarn });
const dyeNeeds = (id: DyeId): Mix => ({ ...Object.fromEntries(dyeOf(id).ores.map((ore) => [ore, 1])), ...(dyeOf(id).co2 && { co2: dyeOf(id).co2 }) });
/** The recipes that every machine comes with, for as many spools as a roll of fabric takes: each colour in cotton… */
export const COTTON_YARNS: readonly Recipe[] = DYES.map(({ id }) => recipe({ cotton: 4, ...dyeNeeds(id) }));
/** …and synthetic. */
export const STRETCHY_YARNS: readonly Recipe[] = DYES.map(({ id }) => {
  const { co2 = 0, ...ores } = dyeNeeds(id);
  return recipe({ co2: 4 + co2, hydrogen: 4, ...ores });
});
export const RECIPES: readonly Recipe[] = [...COTTON_YARNS, ...STRETCHY_YARNS];
