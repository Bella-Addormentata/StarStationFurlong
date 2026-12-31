/**
 * 🧰 What there is to find in a room's trunk beside ore and ice: tools, and outfits to put on
 * (TR2 of issue #35, brainstorming/device-focus-and-storage-trunk-plan.md §3).
 *
 *  - ItemDef : one of them. An outfit names an OutfitDef by its id (outfits.ts OUTFITS), which
 *              the trunk's panel puts on the player (trunkUI.ts).
 *  - Things  : the slots of one trunk, 8 for tools and then 4 for outfits, each with the id of
 *              what is in it, or null. The room keeps them (cratesDoc.ts), so everybody finds
 *              the same; a trunk that it has nothing down of holds what every trunk does at
 *              first.
 *
 * They can be looked at and worn, and not taken out. 🔧 What each tool is good for is in tools.ts. Those that players make
 * lie in a trunk as well, but each is in its own box as far as the records go (trunksHere.ts madeToolsIn).
 *
 * Pure. Pinned by items.test.ts.
 */

export type ItemKind = 'tool' | 'outfit';

export interface ItemDef {
  id: string;
  name: string;
  /** Tile glyph — emoji is fine for v1. */
  icon: string;
  kind: ItemKind;
  /** For kind 'outfit': the OutfitDef id in outfits.ts OUTFITS. */
  outfit?: string;
  /** One-line inspect-card flavor text. */
  flavor: string;
  /** For kind 'tool': what it does. */
  does?: string;
}

/** All of them. */
export const ITEM_DEFS: ItemDef[] = [
  // ── Tools ────────────────────────────────────────────────────────────────
  {
    id: 'wrench',
    name: 'Hex Wrench',
    icon: '🔧',
    kind: 'tool',
    flavor: 'Station-issue spanner. Fits every bolt except the one you need.',
    does: 'Whatever is made at a WORKBENCH takes one.',
  },
  {
    id: 'scanner',
    name: 'Hull Scanner',
    icon: '📡',
    kind: 'tool',
    flavor: 'Reads micro-fractures through 40cm of plating. Battery at 62%.',
    does: 'What is made at an ELECTRONICS BENCH takes one.',
  },
  {
    id: 'multitool',
    name: 'Multitool',
    icon: '🛠️',
    kind: 'tool',
    flavor: 'Eleven functions. Nine of them are "pry".',
    does: 'It stands in for any tool that is missing, but the work takes half as long again.',
  },
  // ── 🔧 …that players make (tools.ts) ─────────────────────────────────────
  {
    id: 'driver',
    name: 'Powered Driver',
    icon: '⚡',
    kind: 'tool',
    flavor: 'Two speeds: loud, and through the wall.',
    does: 'Machines and robots are done a third sooner with it. It does what the hex wrench does, too.',
  },
  {
    id: 'gauge',
    name: 'Caliper Gauge',
    icon: '📐',
    kind: 'tool',
    flavor: 'Reads to a hundredth of a millimeter. Your cut was off by six.',
    does: 'Only half as many machines and robots come out broken.',
  },
  {
    id: 'shears',
    name: 'Tailor’s Shears',
    icon: '✂️',
    kind: 'tool',
    flavor: 'For fabric only. Whoever opens a crate with them will be found.',
    does: 'At a SEWING BENCH your scissors go only half as far astray.',
  },
  {
    id: 'welder',
    name: 'Hand Welder',
    icon: '🔥',
    kind: 'tool',
    flavor: 'Burns anywhere, air or no air. Do not point it at the airlock.',
    does: 'In the trunk of an airlock: whoever goes out from there welds parts onto a module three times as fast as with bolts.',
  },
  // ── Outfits (each maps to an outfits.ts OUTFITS id, incl. its accessory) ──
  {
    id: 'outfit-default',
    name: 'Station Standard',
    icon: '🦊',
    kind: 'outfit',
    outfit: 'default',
    flavor: 'The pristine fox. No overrides, no accessory, no nonsense.',
  },
  {
    id: 'outfit-midnight',
    name: 'Midnight Courier',
    icon: '🧢',
    kind: 'outfit',
    outfit: 'midnight',
    flavor: 'Silver-blue arctic courier kit with a snap-brim cap.',
  },
  {
    id: 'outfit-ember',
    name: 'Ember Flightcrew',
    icon: '🧣',
    kind: 'outfit',
    outfit: 'ember',
    flavor: 'Deep-red flight-deck fur and a knitted scarf. Smells of ozone.',
  },
  {
    id: 'outfit-snowdrift',
    name: 'Snowdrift Scout',
    icon: '🥽',
    kind: 'outfit',
    outfit: 'snowdrift',
    flavor: 'Arctic-white scout coat with a tinted recon visor.',
  },
];

export const getItemDef = (id: string | null | undefined): ItemDef | undefined => ITEM_DEFS.find((def) => def.id === id);

/** How many slots a trunk has for tools, and after those for outfits. */
export const SLOTS: Readonly<Record<ItemKind, number>> = { tool: 8, outfit: 4 };

export type Things = ReadonlyArray<string | null>;

const slots = (tools: readonly string[], outfits: readonly string[]): Things => [
  ...Array.from({ length: SLOTS.tool }, (_, i) => tools[i] ?? null), ...Array.from({ length: SLOTS.outfit }, (_, i) => outfits[i] ?? null),
];
/** What is in every trunk at first. */
const AT_FIRST = slots(['wrench', 'scanner', 'multitool'], ['outfit-default', 'outfit-midnight', 'outfit-ember', 'outfit-snowdrift']);

/** The slots of a trunk out of a room's record. (What nobody here knows is no more than an empty
 *  slot, and one that makes no sense at all is a trunk as it is at first.) */
export const asThings = (value: unknown): Things => (Array.isArray(value) ? AT_FIRST.map((_, i) => getItemDef(value[i])?.id ?? null) : AT_FIRST);

/** What of one kind is in there, with the slot that each is in. */
export function thingsOf(things: Things, kind: ItemKind): Array<{ slot: number; def: ItemDef }> {
  return things.flatMap((id, slot) => {
    const def = getItemDef(id);
    return def?.kind === kind ? [{ slot, def }] : [];
  });
}

/** The first empty slot for one of this kind, or null. */
export function slotFor(things: Things, kind: ItemKind): number | null {
  const from = kind === 'tool' ? 0 : SLOTS.tool;
  const at = things.slice(from, from + SLOTS[kind]).indexOf(null);
  return at < 0 ? null : from + at;
}
