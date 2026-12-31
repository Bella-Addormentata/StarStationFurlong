/**
 * 🧑‍🚀 Parts out of crates are fitted by hand to a module that is being built (buildUnits.ts; Dorkmo, 2026-12-31: "Players could bring one of the
 * part's crates from the warehouse outside through the air lock [...] and then click the ghosted part to install the next part").
 *
 * The crates stand in the room that the player went outside from, and the module is often one that another room builds. So each part comes out
 * of its crate, goes in among that room's building materials, and is on the module there, all in one: the player's pack writes that down
 * first (orePack.ts fitOut), and both rooms follow it. What the other room could not be told just then it hears as soon as it is on the line
 * again, or as the player comes in (settleFits). So whatever comes in between, each part is somewhere, once.
 *
 * What is fitted is a beam, a plate, a blanket or a pipe, 📜 or what players make of those on a SHEET ROLLER or a PIPE BENDER (machining.ts).
 *
 * Pinned by handFitHere.test.ts and handFitRandom.test.ts.
 */

import type * as Y from 'yjs';
import { outOfCrates, tookOut } from './benchHere';
import { unitsNow, unitsOfSteps, type UnitsNow } from './buildUnits';
import { CARGO, asCargo, partsIn, unitsOf, type Cargo, type CargoKind, type PartKind } from './cargo';
import { boxOf, isCrate, mayOpen, type Crate, type CrateCount } from './crates';
import { atOnce, crateOf } from './cratesDoc';
import { inTurn, knownParts } from './cratesHere';
import { goesTo } from './freight';
import { getIdentityPub } from './keypair';
import { laborMsFor } from './labor';
import type { FormedPart } from './machining';
import { eachKind, jobIdOf, type DoorBuild, type MaterialKind, type ModuleBuild } from './moduleBuild';
import { buildRoomId, cratedParts, fittedBy, noteFittedParts, roomBuildsIn, type CratedParts } from './moduleBuildDoc';
import { noOre } from './ore';
import { fitOut, fittedFor } from './orePack';
import { noteGiven } from './warehouseHere';

/** Which made part goes where so much of a building material does. Insulation is used as it comes. */
export const FORMED_OF: Readonly<Partial<Record<MaterialKind, FormedPart>>> = { beam: 'squaretube', plate: 'panel', copper: 'roundtube' };
/** What can be fitted, as crates have it. */
export type FitKind = PartKind | FormedPart;
const RAW = new Map(CARGO.flatMap(({ kind, part }): Array<[CargoKind, MaterialKind]> => (part ? [[kind, part]] : [])));
const MADE = new Map(Object.entries(FORMED_OF).map(([part, kind]) => [kind as CargoKind, part as MaterialKind]));
/** For which building material it counts on a module, or undefined if it is nothing for that. */
export const goesAs = (kind: CargoKind): MaterialKind | undefined => RAW.get(kind) ?? MADE.get(kind);
/** Is it one that was made to fit? (The others have to be cut and bent on the spot.) */
export const isMadeToFit = (kind: CargoKind): boolean => MADE.has(kind) || kind === 'insulation';

/** The parts of one kind that the player may take out of this crate to fit them. */
export const partsToTake = (crate: Crate | undefined, kind: CargoKind): number =>
  (crate?.stands && isCrate(crate.id) && !crate.label.co && !goesTo(crate.label) && !boxOf(crate) && mayOpen(crate.label, getIdentityPub()) ? unitsOf(crate.ore, kind) : 0);

/** A module that is being built, and the doc of the room that builds it. */
export interface BuildSite {
  room: string;
  doc: Y.Doc;
  job: string;
}

/** How a module that goes up stands, part by part. */
export const unitsAt = ({ record, hours, crew }: ModuleBuild): UnitsNow => {
  const fitted = record.fitted ?? [];
  const units = unitsOfSteps(record.steps);
  return unitsNow(record.steps, fitted, hours * laborMsFor(1) - fitted.reduce((sum, no) => sum + units[no].ms, 0), crew.length);
};

/** The modules that a room builds at its doors, the oldest first; none where that can't be told. */
export function sitesIn(doc: Y.Doc, now = Date.now()): Array<ModuleBuild<DoorBuild>> {
  const { builds, partial } = roomBuildsIn(doc, now);
  return partial ? [] : builds.filter((b): b is ModuleBuild<DoorBuild> => b.record.kind === 'new');
}

/** Why a part is not on:
 *  - `coming`: this room is still on its way, or the player has left it since;
 *  - `gone`: that module isn't built there any more, or all of it is;
 *  - `on`: there is one in that place by now, or a robot is at it;
 *  - `none`: what they had for it isn't in its crate any more, or doesn't go there;
 *  - `unsaved`: their pack can't be kept. */
export type NotFitted = 'coming' | 'gone' | 'on' | 'none' | 'unsaved';

const asCounts = ({ in: used, out: back }: CrateCount): CratedParts => ({ used: partsIn(used), back: partsIn(back) });

/** Fit a part out of a crate in this room to that module, in its place `no`. Null once it is on. */
export async function fitPart(site: BuildSite, no: number, from: { crate: string; kind: CargoKind }, now = Date.now()): Promise<NotFitted | null> {
  return inTurn((): NotFitted | null => {
    if (buildRoomId() === '') return 'coming';
    const build = sitesIn(site.doc, now).find(({ record }) => jobIdOf(record) === site.job);
    if (!build) return 'gone';
    const { step, open } = unitsAt(build);
    if (step >= build.record.steps.length) return 'gone';
    const unit = open.find((one) => one.no === no);
    if (!unit) return 'on';
    const crate = crateOf(from.crate);
    if (goesAs(from.kind) !== unit.kind || partsToTake(crate, from.kind) < 1) return 'none';
    const some: Cargo = { ...noOre(), [from.kind]: 1 };
    const legs = outOfCrates([crate!], some);
    if (!legs) return 'none';
    const map = site.doc.getMap('moduleBuild');
    const known = (pack: string) => {
      const { used, back } = cratedParts(pack, map);
      return { parts: site.room === buildRoomId() ? knownParts(pack) : { in: asCargo(used), out: asCargo(back) }, fitted: fittedBy(site.doc, site.job, pack) };
    };
    const done = fitOut(legs, buildRoomId(), { room: site.room, job: site.job, fitted: [no], what: asCargo(eachKind((kind) => (kind === unit.kind ? 1 : 0))), known });
    if (!done) return 'unsaved';
    atOnce(() => {
      tookOut(legs);
      noteGiven(done.pack, done.all);
    });
    noteFittedParts(site.doc, done.pack, [{ job: site.job, fitted: done.fitted }], asCounts(done.parts), now);
    return null;
  });
}

/** What the player ever fitted to the modules that this room builds is down in its doc: as it comes on the line. */
export function settleFits(room: string, doc: Y.Doc, now = Date.now()): void {
  const own = room === '' ? null : fittedFor(room);
  if (own) noteFittedParts(doc, own.pack, own.fits, own.parts && asCounts(own.parts), now);
}
