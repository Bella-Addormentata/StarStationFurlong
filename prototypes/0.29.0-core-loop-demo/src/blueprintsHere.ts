/**
 * 📐 Blueprints (blueprints.ts) and the room that the player is in: one is drawn up of it, and what is on one is built there.
 *
 *  - On it is the furniture of the room, but for what is somebody's own (crates, rugs, posters …), what hangs outside or holds fuel, and the clone vat.
 *  - Building adds to a room, and takes nothing out of it. Each piece goes where the blueprint has it, if the player could put it there in EDIT ROOM
 *    (spawnSpot.ts placementGate), and is left out otherwise, so whoever presses it again gets only what was missing. In a room of another size what was by
 *    a wall is by that wall.
 *  - Nobody gets for a sheet of paper what others make at a WORKBENCH: storage trunks, racks, machines. The blueprint shows where they stand, and says what
 *    is left to make.
 *
 * Pinned by blueprints.test.ts.
 */

import { recipeFor } from './benchRecipes';
import { MAX_BOARDS_PER_ROOM, boardKindOf, countBoards } from './boardDoc';
import { MAX_PLAN, MOST_PIECES, asBlueprint, boxAround, movedTo, piecesOn, planBox, spotOf, turnedBox, type Blueprint, type PlanBox, type PlanPiece, type PlanRow, type PlanSpot } from './blueprints';
import { MAX_CHALKBOARDS_PER_ROOM, countChalkboards, isChalkboardKind } from './chalkDoc';
import { me } from './cratesHere';
import { roomStateHere } from './croupier';
import { roomHalfExtents } from './floorPlanDoc';
import { FURNITURE, FURNITURE_DEFS, footprintAabb, isRoomAnchoredKind, isWallMounted, wallMountBox, type FurnitureItem, type FurnitureKind, type RoomTheme } from './furniture';
import { keepDraft, keptDraft, keptWords } from './keptDraft';
import { buildRoomId } from './moduleBuildDoc';
import { PLANNED, addAsOne, stampRoomTheme } from './roomTemplates';

/** What main.ts does for it. */
export interface PlanDeps {
  /** May the player edit this room? */
  edits(): boolean;
  /** What it is called, and how it looks. */
  name(): string;
  theme(): RoomTheme;
  /** Could they put a piece there, as the room is now with all in FURNITURE? Asked for once each time that something is built; `anew`: it was arranged for a room of
   *  another size. */
  gate(anew: boolean): (piece: FurnitureItem) => boolean;
  /** There is new furniture. */
  built(): void;
}
let deps: PlanDeps | null = null;
export const initBlueprints = (all: PlanDeps | null): void => { deps = all; };
export const mayEditHere = (): boolean => deps?.edits() === true;

// ── What is on one ───────────────────────────────────────────────────────────

/** Parts of the room itself, 📦 what has somebody's name on it, and 🧬 vats. */
const ROOM_ITSELF: ReadonlySet<FurnitureKind> = new Set<FurnitureKind>(['fireplace-wall', 'bar-corner', 'wall-computer']);
const NOT_ON_IT: ReadonlySet<FurnitureKind> = new Set<FurnitureKind>([
  ...ROOM_ITSELF, 'cargo-crate', 'gas-can', 'gift-sack', 'paper-plane', 'swap-mat', 'knit-rug', 'poster', 'banner', 'guest-book', 'pallet-jack', 'vat-site', 'clone-vat', 'quad-vat-site', 'quad-vat',
]);
const isOutside = (kind: FurnitureKind): boolean => (FURNITURE_DEFS[kind].mount ?? 'interior') !== 'interior' || recipeFor(kind)?.outside === true;
const isOnOne = (kind: FurnitureKind): boolean => !NOT_ON_IT.has(kind) && !isOutside(kind);
/** …🛠️ and is it for whoever builds the room to make? */
export const isToMake = (kind: string): boolean => recipeFor(kind) !== undefined;
const isKind = (kind: string): kind is FurnitureKind => Object.prototype.hasOwnProperty.call(FURNITURE_DEFS, kind);

/** What one takes up around its spot, before it is turned. */
function boxFor({ kind, pos, rot }: FurnitureItem): PlanBox | null {
  const here = { x: 0, z: 0 };
  if (isWallMounted(kind)) return wallMountBox(kind, here, 0);
  const box = footprintAabb(kind, here, 0);
  const all = box ? [] : FURNITURE_DEFS[kind].obstacleBoxes?.({ id: '', kind, pos, rot, movable: true }, FURNITURE) ?? [];
  if (box || all.length === 0) return box;
  // (🏝️ Water: all that it takes up in the room, as it lies there.)
  const [x0, z0, x1, z1] = [Math.min(...all.map((one) => one.x0)), Math.min(...all.map((one) => one.z0)), Math.max(...all.map((one) => one.x1)), Math.max(...all.map((one) => one.z1))];
  return turnedBox({ x0: x0 - pos.x, z0: z0 - pos.z, x1: x1 - pos.x, z1: z1 - pos.z }, ((4 - rot) % 4) as PlanSpot[2]);
}

function rowsHere(): PlanRow[] {
  const rows = new Map<FurnitureKind, { kind: FurnitureKind; box?: PlanBox; at: PlanSpot[] }>();
  for (const item of FURNITURE) {
    const { kind, pos, rot } = item;
    if (!isOnOne(kind)) continue;
    const row = rows.get(kind) ?? { kind, at: [] };
    if (!rows.has(kind)) {
      const box = boxFor(item);
      if (box) row.box = planBox(box);
      rows.set(kind, row);
    }
    row.at.push(spotOf(pos.x, pos.z, rot));
  }
  return [...rows.values()];
}

const DRAFT = 'ssf-plan';
export interface PlanDraft { title: string }
/** (A name that they gave it is for this room alone.) */
export function planDraft(): PlanDraft {
  const { title, room } = keptDraft<PlanDraft & { room: string }>(DRAFT);
  return { title: room === buildRoomId() ? keptWords(title, MAX_PLAN) : '' };
}
export const keepPlan = ({ title }: PlanDraft): boolean => keepDraft(DRAFT, { title, room: buildRoomId() });

/** Why there is no blueprint of this room. */
export type NoPlan = 'not yours' | 'coming' | 'empty' | 'many';
let last: { of: string; plan: Blueprint | NoPlan } | null = null;
/** The one of this room, as it is now. */
export function drawUp(draft = planDraft()): Blueprint | NoPlan {
  if (!deps || !roomStateHere() || buildRoomId() === '') return 'coming';
  if (!deps.edits()) return 'not yours';
  const { halfX, halfZ } = roomHalfExtents();
  const title = draft.title.trim() || deps.name() || 'A ROOM';
  // (TYPE asks for it many times a second.)
  const of = JSON.stringify([buildRoomId(), title, deps.theme(), halfX, halfZ, me(), FURNITURE.map(({ kind, pos, rot }) => [kind, pos.x, pos.z, rot])]);
  if (last?.of !== of) {
    const rows = rowsHere();
    const many = rows.reduce((sum, { at }) => sum + at.length, 0);
    last = { of, plan: many === 0 ? 'empty' : many > MOST_PIECES ? 'many' : asBlueprint({ what: 'plan', title, half: [halfX, halfZ], theme: deps.theme(), rows, by: me() }) ?? 'empty' };
  }
  return last.plan;
}
export function planNow(): Blueprint | null {
  const plan = drawUp();
  return typeof plan === 'string' ? null : plan;
}

// ── Building it ──────────────────────────────────────────────────────────────

export interface Fitted {
  /** What would be put down… */
  items: FurnitureItem[];
  /** …how many stand there already, and how many have no place here. */
  there: number;
  noRoom: number;
  /** 🛠️ What is left to make, and how many of each. */
  toMake: ReadonlyMap<string, number>;
  /** How many are of a kind that this game doesn't know. */
  unknown: number;
}

/** 🏝️ The sea, a river: what they take up follows from the room. */
const isWater = (kind: FurnitureKind): boolean => FURNITURE_DEFS[kind].footprint === null && FURNITURE_DEFS[kind].obstacleBoxes !== undefined;
const areaOf = (box: PlanBox | null): number => (box ? (box.x1 - box.x0) * (box.z1 - box.z0) : 0);
const overlap = (a: PlanBox | null, b: PlanBox | null): boolean => a !== null && b !== null && a.x0 < b.x1 && a.x1 > b.x0 && a.z0 < b.z1 && a.z1 > b.z0;
/** What one took up over there: as this game has that kind, if it does. The sheet is another player's word. */
const boxOver = (was: PlanPiece): PlanBox | null => {
  const { kind, x, z, rot } = was;
  if (!isKind(kind) || isWater(kind)) return boxAround(was);
  return isWallMounted(kind) ? wallMountBox(kind, { x, z }, rot) : footprintAabb(kind, { x, z }, rot);
};
/** How near one of the same kind has to be to be that one, m. */
const SAME = 0.05;

/** What of it has a place in this room as it is now. */
export function fitHere(plan: Blueprint): Fitted {
  const { halfX, halfZ } = roomHalfExtents();
  const half: Blueprint['half'] = [halfX, halfZ];
  const sameSize = half.every((one, i) => Math.abs(one - plan.half[i]) < SAME);
  const toMake = new Map<string, number>();
  const out = { items: [] as FurnitureItem[], there: 0, noRoom: 0, toMake, unknown: 0 };
  const before = [...FURNITURE];
  const isOpen = deps!.gate(!sameSize);
  // (What is biggest first: in a smaller room the rest finds its place around that, or none. 🌉 But a bridge before its river, or that cuts the room in two.)
  const all = piecesOn(plan).map((was) => ({ was, is: movedTo(was, plan.half, half), box: boxOver(was) })).sort((a, b) => Number(b.is.kind === 'plank-bridge') - Number(a.is.kind === 'plank-bridge') || areaOf(b.box) - areaOf(a.box));
  /** All in the room that is on the blueprint, and where it stood over there. */
  const stand = new Map<FurnitureItem, PlanBox | null>();
  const standing = all.map(({ is: { kind, x, z, rot }, box }) => {
    const one = before.find((has) => !stand.has(has) && has.kind === kind && has.rot === rot && Math.hypot(has.pos.x - x, has.pos.z - z) < SAME);
    if (one) stand.set(one, box);
    return one !== undefined;
  });
  const room = [...before];
  try {
    for (const [i, { is: { kind, x, z, rot }, box }] of all.entries()) {
      if (standing[i]) out.there += 1;
      else if (!isKind(kind)) out.unknown += 1;
      else if (!isOnOne(kind)) out.noRoom += 1;
      else if (isToMake(kind)) {
        // (🛠️ One that they have made already may stand anywhere.)
        const made = before.find((has) => !stand.has(has) && has.kind === kind);
        if (made) stand.set(made, null);
        if (made) out.there += 1;
        else toMake.set(kind, (toMake.get(kind) ?? 0) + 1);
      }
      else {
        const item: FurnitureItem = { id: `${PLANNED}${kind}-${out.items.length}`, kind, pos: { x, z }, rot, movable: true };
        // What stood in one another over there may do so here: a stool under a counter. But not in water, whose box is one around all of it, dry sand as well.
        FURNITURE.splice(0, FURNITURE.length, ...room.filter((one) => isWater(one.kind) || isWater(kind) || !overlap(stand.get(one) ?? null, box)));
        const isFull = (boardKindOf(kind) && countBoards(room) >= MAX_BOARDS_PER_ROOM) || (isChalkboardKind(kind) && countChalkboards(room) >= MAX_CHALKBOARDS_PER_ROOM);
        if (isFull || (isRoomAnchoredKind(kind) && !sameSize) || !isOpen(item)) out.noRoom += 1;
        else {
          stand.set(item, box);
          room.push(item);
          out.items.push(item);
        }
      }
    }
  } finally {
    // (Nobody else has seen any of that: it all happens at once.)
    FURNITURE.splice(0, FURNITURE.length, ...before);
  }
  return out;
}

/** Build it: what was put down, or why nothing was. */
export function buildHere(plan: Blueprint): Fitted | 'not yours' | 'coming' {
  if (!deps || !roomStateHere()) return 'coming';
  if (!deps.edits()) return 'not yours';
  // A room with nothing in it but its parts gets the look of the one on the blueprint, too. (🧶 One with a rug in it has its own.)
  const isBare = FURNITURE.every(({ kind }) => ROOM_ITSELF.has(kind) || isOutside(kind));
  const fitted = fitHere(plan);
  if (fitted.items.length === 0) return fitted;
  addAsOne(fitted.items);
  if (isBare && plan.theme !== deps.theme()) stampRoomTheme(plan.theme);
  deps.built();
  return fitted;
}
