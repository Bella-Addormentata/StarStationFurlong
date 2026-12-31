/**
 * 🧶 Rolls of fabric are goods like any other: each is a unit in a count of ore (ore.ts) and of cargo (cargo.ts), so they go
 * into packs, crates, sacks and onto swap mats as those do (Dorkmo, 2026-12-31: "maybe we should also allow for fabric to be
 * placed in the storage crates, or directly on a rack, piled on top of other spools of fabric").
 *
 * What is on a roll is a knit (knit.ts), too much for the name of a kind. So the name is made out of the knit, the same for two
 * rolls that are alike and for no others, and rolls.ts knows which knit that is. Here is only what those need who count
 * them: what players call it, and its colour.
 *
 * Pure, and nothing is imported here: ore.ts needs it. Pinned by rolls.test.ts.
 */

export type RollKind = `roll${string}`;
export const isRoll = (kind: unknown): kind is RollKind => typeof kind === 'string' && /^roll[a-z]{12}$/.test(kind);

export interface RollInfo {
  kind: RollKind;
  /** One of them, and more. (Other players name their knits: there is nothing in it that means something in HTML.) */
  name: string;
  many: string;
  color: number;
  css: string;
}

const UNKNOWN = { name: 'roll of fabric', many: 'rolls of fabric', color: 0xd8cbb0, css: '#d8cbb0' } as const;
const infos = new Map<RollKind, RollInfo>();
/** What a roll is called. (Of one that nobody here knows the knit of only that it is one.) */
export const rollInfo = (kind: RollKind): RollInfo => infos.get(kind) ?? { kind, ...UNKNOWN };
/** Said by rolls.ts, once it knows. */
export function callRoll(kind: RollKind, knit: string, color: number): void {
  const plain = plainWords(knit);
  infos.set(kind, { kind, name: `roll of ${plain}`, many: `rolls of ${plain}`, color, css: `#${color.toString(16).padStart(6, '0')}` });
}
/** What another player calls something, with nothing in it that means something in HTML. */
export const plainWords = (text: string): string => text.replace(/[<>&"'`]/g, (sign) => SIGNS[sign]);
const SIGNS: Readonly<Record<string, string>> = { '<': '‹', '>': '›', '&': '＆', '"': '”', "'": '’', '`': '’' };
