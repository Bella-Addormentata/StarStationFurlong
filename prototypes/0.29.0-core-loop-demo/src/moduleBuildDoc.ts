/**
 * 🏗️ `moduleBuild` map binding — the modules a room is building or taking
 * apart, its own changes of length, the fuel tanks and solar panels going up
 * on its outside or coming off, its building materials and its construction
 * robots' labor (moduleBuild.ts has the rules).
 *
 * All of it is in the room's own doc, one key per fact, so players writing at
 * once never overwrite each other. A job's id is jobIdOf's:
 *  - `build:<job>`     an open job. Written as it starts and never again, so
 *    that whoever ends it or calls it off does so for good, whatever a game
 *    that has not heard of that still does;
 *  - `waived:<job>`    the labor hours of it that the DEV menu waved through;
 *  - `fit:[job, pack]` 🧑‍🚀 the parts of it that the player with this pack fitted by
 *    hand (buildUnits.ts), all of them by now, as the pack has them. Their
 *    materials are noted with them, as taken out of crates for the room;
 *  - `off:<roomId>`    since when a new module's build is off, until the
 *    player who started it has had its connection's parts back (docking.ts
 *    settleCalledOff);
 *  - `done:<roomId>#n` what the n-th job to end on a module at a door took out
 *    of the materials, and what it put back in;
 *  - `done:<roomId>`   the same for this room's own length, all its changes in
 *    one account;
 *  - `done:vat:<site>` the same for one clone vat;
 *  - `stock:<player>`  the materials one player ever put in;
 *  - `stock:pack:<id>` everything made here of the ore in one player's pack,
 *    which has the count of it (orePack.ts);
 *  - `done:crates:<pack>` all that the player with this pack ever put into
 *    crates of the materials, and took out of crates for the room (crates.ts).
 *    Their pack has that count, too. It is written like a job that is over,
 *    with what that took and gave back, so every game reckons with it, also
 *    one that knows no crates (v0.60.0);
 *  - `done:robot:<id>` what a robot took that was built here. The robot's own
 *    record says it (robotDoc.ts Made), and this only repeats that for a game
 *    that knows of no such robots (v0.63.0): so the materials are gone for as
 *    long as the robot is there, and back however it went;
 *  - `done:repair:<what>` 📈 what the repair of a robot, or of what is in a box, took out of the materials for
 *    good, or what of it was of no use any more as it was taken apart;
 *  - `labor:[site, dockId, startedAt, game]`  one robot's labor on one job
 *    (its site: moduleBuild.ts siteOf), as that game last settled it (putLabor;
 *    labor.ts has the record). `tank-labor:` for that on what is on the hull,
 *    or in the room (laborKeys), and also for what a player does at a bench with
 *    their own hands (handsOf).
 * What the tanks and panels on the hull took is kept with each of them
 * (exteriorDoc.ts). A vat has a piece in the room's layout that keeps its place
 * (VatBuild): it is there from the moment on that the job is, and goes with it.
 * What is made at a bench takes nothing of the room's while it is made, as that is
 * in its box from the start (MakeBuild): so nothing of it is left here at its end.
 *
 * Nothing is written while the robots simply work: where a build stands is
 * read from the clock. Writes happen as something changes, and each one first
 * settles what had run out by then, then puts the robots on the oldest build
 * they can get on with (tendIn). A build that ran out of work or materials
 * while nobody was here is settled at the time it ran out, and the next one
 * in line starts from then, so the robots lose nothing by being alone.
 *
 * Rebinds per join from main.ts beside bindRobotDoc, after it. The robots
 * themselves are the docks set to "Construction" in the `robot` map.
 */

import * as Y from 'yjs';
import { asFitted } from './buildUnits';
import { isGadget, readGadgets } from './cargo';
import { CRATE_LIMIT, asNamed, isCrate } from './crates';
import { doorsIn } from './doorLayoutDoc';
import { isAcceptableDoorKey, sanitizeDoorRecord } from './doorsDoc';
import { fittingsIn, putOnHull, takeOffHull, type Mounted } from './exteriorDoc';
import { isRoomDims, placeNow, withMeasure } from './floorPlanDoc';
import type { FurnitureKind, Rot } from './furniture';
import type { HullFitting } from './hullFitting';
import { isHullPanel } from './hullPanel';
import { SURFACES } from './hullSection';
import { fromKept, isHullTank, plainTank, toKept } from './hullTank';
import { getPlayerId } from './identity';
import {
  MAX_CREW, isLabor, jobDueAt, jobLaborMs, laborRanOut, readLabor, startWork, stopWork, workedMs, workingCrew, type Labor, type LaborJob,
} from './labor';
import {
  MAX_MATERIAL, addMaterialsTo, anyMaterials, atBench, atDoor, atEnd, billOf, byAge, eachKind, fittingsOn, goesUp, handsOf, inHandOf, inRoom, isBuildSteps, isDoorBuild,
  isHullBuild, isLengthBuild, isMakeBuild, isMaterials, isVatBuild, jobIdOf, laborJob, materialList, noMaterials, onHull, reachFor, readBuild, shareOut, siteOf, totalHours, vatOf,
  type DoorBuild, type HoldingBuild, type HullBuild, type LengthBuild, type MakeBuild, type Materials, type ModuleBuild, type ModuleBuildRecord,
  type PanelBuild, type PanelsOff, type PanelsUp, type TankBuild, type TanksOff, type TanksUp, type VatBuild,
} from './moduleBuild';
import { dealtOut, endWallsOf, lengthOf, lengthened } from './moduleSize';
import type { Recipe } from './recipes';
import { MAX_AT_DOCK, buildRobotAt, builtIn, isBroken, madeOf, mended, robotIsIn, robotsPutTo, robotsWorkingOn, sendRobotAway, type Made } from './robotDoc';
import { lostOf } from './skills';
import { movedWindow } from './roomShift';
import { notePools } from './waterDoc';

const MAX_ID = 128;
const MAX_SITE = 64;
const MAX_NAME = 64;

/** Most entries one read of the map walks, junk included: far more than the
 *  modules a room will ever build. Past it the room reads as partial, and
 *  nothing is started, moved on or ended from what was read. */
export const MAX_BUILD_SCAN = 1024;

const buildKey = (job: string) => `build:${job}`;
const waivedKey = (job: string) => `waived:${job}`;
const FITS = 'fit:';
const fitKey = (job: string, pack: string) => FITS + JSON.stringify([job, pack]);
/** Whose job such a key is about. */
function fitJob(key: string): string | null {
  try {
    const v: unknown = JSON.parse(key.slice(FITS.length));
    return Array.isArray(v) && typeof v[0] === 'string' ? v[0] : null;
  } catch {
    return null;
  }
}
const offKey = (roomId: string) => `off:${roomId}`;
/** By the module and how many jobs on it came before, never by the job's own
 *  id: two players who each did it before hearing of the other did one job. */
const doneKey = (roomId: string, nth: number) => `done:${roomId}#${nth}`;
/** Two players can each change a room's length a different number of times
 *  before they hear of each other, and the size one of them came to is the one
 *  that stays. This is only ever written together with the size
 *  (moduleLengthDoc.ts endLengthJob), so the same player's stays of both: what
 *  has been paid is what the module there is took. */
const lengthKey = (roomId: string) => `done:${roomId}`;
const cratedKey = (pack: string) => `done:crates:${pack}`;
const ROBOT_KEYS = 'done:robot:';
/** By the piece that kept its place, which there is only once. */
const vatKey = (site: string) => `done:vat:${site}`;
/** What every key of a robot's labor at one site begins with. On the outside of
 *  the hull and in the room it is another word: v0.57.0 doesn't know those jobs,
 *  and would clear away what it reads as labor on none. */
const laborKeys = (site: string, dockId: string) =>
  `${site.includes('#') ? 'tank-labor' : 'labor'}:${JSON.stringify([site, dockId]).slice(0, -1)},`;

let boundDoc: Y.Doc | null = null;
let buildMap: Y.Map<unknown> | null = null;
/** The room all this is of. */
let boundRoom = '';
const listeners = new Set<(mine: boolean) => void>();

function notify(mine: boolean): void {
  for (const listener of [...listeners]) {
    try {
      listener(mine);
    } catch (err) {
      console.error('[build] listener threw during doc notify:', err);
    }
  }
}

function docAlive(): boolean {
  return boundDoc !== null && (boundDoc as { isDestroyed?: boolean }).isDestroyed !== true;
}

export function bindModuleBuildDoc(doc: Y.Doc, roomId = ''): void {
  boundDoc = doc;
  boundRoom = roomId;
  const map = doc.getMap('moduleBuild');
  buildMap = map;
  map.observe((_, { local }) => notify(local));
  // A robot set to building here, or taken off it: its clock starts or stops
  // with the change. Other players' games do this for the changes they make.
  doc.getMap('robot').observe((event) => {
    const mine = event.transaction.local;
    if (mine) robotsChangedIn(map, event);
    notify(mine);
  });
  notify(false);
}

/** Bound map, lazily falling back to a page-local doc (offline). */
function ensureMap(): Y.Map<unknown> {
  if (!docAlive() || !buildMap) bindModuleBuildDoc(new Y.Doc());
  return buildMap!;
}

/** The room whose builds and materials these are, by id: '' in no room, where
 *  they are only this page's own. */
export function buildRoomId(): string {
  return docAlive() ? boundRoom : '';
}

/** 🧑‍🚀 That room's doc. */
export const buildDoc = (): Y.Doc => ensureMap().doc!;

/** Told of every change to the builds, the materials and the robots; `mine`: this game's own. */
export function subscribeModuleBuilds(listener: (mine: boolean) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

// ── Reading ──────────────────────────────────────────────────────────────────

const isStr = (v: unknown, max: number): v is string => typeof v === 'string' && v.length > 0 && v.length <= max;

/** The room's layout (furnitureDoc.ts), and the kind of piece there that keeps
 *  the place of a vat. */
const layoutOf = (doc: Y.Doc): Y.Map<unknown> => doc.getMap('furniture');
const SITES: readonly FurnitureKind[] = ['vat-site', 'quad-vat-site'];
const vatKind = ({ quad }: { quad?: true }): FurnitureKind => (quad === true ? 'quad-vat' : 'clone-vat');

/** The benches where a player can make something (benchRecipes.ts). */
const BENCHES: readonly FurnitureKind[] = ['workbench', 'workshop', 'electronics-bench'];
const isBenchIn = (doc: Y.Doc, id: string): boolean => (BENCHES as readonly unknown[]).includes((layoutOf(doc).get(id) as { kind?: unknown } | null | undefined)?.kind);

/** The places kept for vats, by the pieces that keep them. */
function sitesIn(doc: Y.Doc): Set<string> {
  const sites = new Set<string>();
  for (const [id, piece] of layoutOf(doc).entries()) if ((SITES as readonly unknown[]).includes((piece as { kind?: unknown } | null)?.kind)) sites.add(id);
  return sites;
}

/** A job that came to its end. */
interface DoneJob {
  job: string;
  used: Materials;
  back: Materials;
  /** 🧬 It was a quad vat. */
  quad?: true;
}

function isDoneJob(v: unknown): v is DoneJob {
  const d = v as Partial<DoneJob> | null | undefined;
  return isStr(d?.job, 2 * MAX_ID) && isMaterials(d.used) && isMaterials(d.back);
}

/** Did a job come to its end here that put this vat into the room, and one of this kind? (Nobody gets a quad vat
 *  for the price of a clone vat.) */
export const wasBuiltHere = (doc: Y.Doc, id: string, kind: FurnitureKind): boolean => {
  const site = id.slice(vatOf({ site: '' }).length);
  const done = doc.getMap('moduleBuild').get(vatKey(site));
  return vatOf({ site }) === id && isDoneJob(done) && kind === vatKind(done);
};

/** A job added to an account: what was taken once and given back since is
 *  neither. */
function added(account: DoneJob, last: DoneJob): DoneJob {
  const used = addMaterialsTo(account.used, last.used);
  const back = addMaterialsTo(account.back, last.back);
  return {
    job: last.job,
    used: eachKind((k) => Math.max(0, used[k] - back[k])),
    back: eachKind((k) => Math.max(0, back[k] - used[k])),
  };
}

/** Shape guard for the tanks or panels of a job: each of them good, no two on
 *  one side, and those that come off with the job that put them there. */
function oneToASide<F extends HullFitting & { job: string }>(v: F[] | undefined, good: (f: unknown) => boolean, comingOff: boolean): v is F[] {
  return Array.isArray(v) && v.length > 0 && v.length <= SURFACES.length && v.every(good)
    && new Set(v.map(({ side }) => side)).size === v.length && (!comingOff || v.every(({ job }) => isStr(job, 2 * MAX_ID)));
}

/** Shape guard for a job stored in `doc` (peer writes); its connection is
 *  bounded like any door's. Null for anything else. */
function asRecord(doc: Y.Doc, key: string, v: unknown): ModuleBuildRecord | null {
  if (typeof v !== 'object' || v === null) return null;
  const b = v as Partial<Omit<DoorBuild, 'kind'> & Omit<LengthBuild, 'kind'> & Omit<TanksOff, 'kind'> & Omit<PanelsOff, 'kind'> & Omit<VatBuild, 'kind'> & Omit<MakeBuild, 'kind'>>
    & { kind?: unknown; measure?: unknown };
  const { roomId, name, dims, steps, back, startedAt, waived } = b;
  if (!isStr(roomId, MAX_ID) || typeof name !== 'string' || name.length > MAX_NAME) return null;
  if (typeof startedAt !== 'number' || !Number.isSafeInteger(startedAt) || startedAt < 0) return null;
  if (!isRoomDims(dims) || !isBuildSteps(steps)) return null;
  if (waived !== undefined && !(typeof waived === 'number' && waived >= 0 && waived <= totalHours(steps))) return null;
  // Taking apart gives materials back, building takes them.
  if ((b.kind === 'apart' || b.kind === 'shorter' || b.kind === 'tanksOff' || b.kind === 'panelsOff') !== isMaterials(back)) return null;
  const job = { roomId, name, dims: { cols: dims.cols, rows: dims.rows }, steps, startedAt, ...(back && { back }), ...(waived !== undefined && { waived }) };
  let record: ModuleBuildRecord;
  if (b.kind === 'new' || b.kind === 'apart') {
    const pairing = sanitizeDoorRecord(b.pairing);
    if (typeof b.doorId !== 'string' || !isAcceptableDoorKey(b.doorId) || !pairing?.paired || !pairing.connectedRoomAddress) return null;
    record = { ...job, kind: b.kind, doorId: b.doorId, pairing };
  } else if (b.kind === 'longer' || b.kind === 'shorter') {
    const { end, to } = b;
    if (!isRoomDims(to) || !end || !endWallsOf(dims).includes(end)) return null;
    const rings = lengthOf(to) - lengthOf(dims);
    const next = lengthened(dims, rings);
    if (!next || next.cols !== to.cols || next.rows !== to.rows || (rings > 0) !== (b.kind === 'longer')) return null;
    record = { ...job, kind: b.kind, end, to: next };
  } else if (b.kind === 'tanks' || b.kind === 'tanksOff') {
    const { tanks, measure } = b;
    if (!oneToASide(tanks, (t) => isHullTank(fromKept(t)), b.kind === 'tanksOff')) return null;
    const kept = {
      ...job, kind: b.kind, measure,
      tanks: tanks.map((t) => ({ ...plainTank(fromKept(t)), ...(b.kind === 'tanksOff' && { job: t.job }) })),
    } as TankBuild;
    record = placeNow(doc, kept, (r, by) => ({ ...r, tanks: r.tanks.map((t) => movedWindow(t, by)) }) as TankBuild);
  } else if (b.kind === 'panels' || b.kind === 'panelsOff') {
    const { panels, measure } = b;
    if (!oneToASide(panels, isHullPanel, b.kind === 'panelsOff')) return null;
    const kept = {
      ...job, kind: b.kind, measure,
      panels: panels.map(({ side, kind, wide, long, along, job: by }) => ({ side, kind, wide, long, along, ...(b.kind === 'panelsOff' && { job: by }) })),
    } as PanelBuild;
    record = placeNow(doc, kept, (r, by) => ({ ...r, panels: r.panels.map((p) => movedWindow(p, by)) }) as PanelBuild);
  } else if (b.kind === 'vat') {
    if (!isStr(b.site, MAX_SITE)) return null;
    record = { ...job, kind: b.kind, site: b.site, ...(b.quad === true && { quad: true }) };
  } else if (b.kind === 'make') {
    const { bench, box, makes, parts, also, gives, broken, by } = b;
    const maker = asNamed(by);
    if (!isStr(bench, MAX_ID) || !isStr(box, MAX_SITE) || !isCrate(box) || !isStr(makes, MAX_SITE) || !isMaterials(parts) || !maker) return null;
    const asked = readGadgets(also);
    if ((also !== undefined && !asked) || (gives !== undefined && !(isGadget(makes) && Number.isInteger(gives) && gives > 0 && gives <= CRATE_LIMIT))) return null;
    record = { ...job, kind: b.kind, bench, box, makes, parts, ...(asked && { also: asked }), ...(gives && { gives }), ...(broken === true && { broken }), by: maker };
  } else return null;
  return buildKey(jobIdOf(record)) === key ? record : null;
}

/** A job on the hull as the doc keeps it. */
const keptJob = (b: HullBuild): object => ('tanks' in b ? { ...b, tanks: b.tanks.map(toKept) } : b);

/** What only one job at a time can have: a door, a module at one, the room's
 *  own ends, and each side of its hull, which its length has to itself, and in
 *  the room one vat, and at a bench there each player their own one. None for
 *  one on tanks or panels that has nothing left in hand. */
function placesOf(b: ModuleBuildRecord, there: readonly Mounted[]): string[] {
  if (inRoom(b)) return ['vat'];
  if (atBench(b)) return [`bench:${b.bench}:${b.by.key}`];
  if (atDoor(b)) return [`door:${b.doorId}`, `module:${b.roomId}`];
  return onHull(b) ? inHandOf(b, there).map(({ side }) => `side:${side}`) : ['own', ...SURFACES.map((side) => `side:${side}`)];
}

interface BuildIndex {
  /** The open jobs, oldest first, one to a place (placesOf). */
  builds: ModuleBuildRecord[];
  /** Stored jobs that are none: one that is finished already, a second one
   *  two players started in the same place at once, one on tanks or panels
   *  that another player's game has all put up, or taken off, first, one on a
   *  vat whose place isn't kept any more, or one at a bench that is gone. */
  dead: ModuleBuildRecord[];
  /** The jobs that came to their end, by id. */
  finished: ReadonlySet<string>;
  /** The modules whose builds are off, by room id. */
  off: string[];
  /** The tanks and panels on the module. */
  outside: Mounted[];
  /** The materials in the room, the open jobs' own included. */
  stock: Materials;
  /** Each robot's labor on each open job, as last settled by any game. */
  labor: Labor[];
  /** The keys of what a job that is over leaves: labor, and hours waived… */
  stale: string[];
  /** …and in the layout the pieces that kept the place of a vat. */
  empty: string[];
  /** The robots that were built here and that a game from before that has yet to hear of, by key. */
  untold: Array<[key: string, DoneJob]>;
  /** The walk stopped short of the map's end (MAX_BUILD_SCAN). */
  partial: boolean;
}

function indexBuilds(map: Y.Map<unknown>): BuildIndex {
  const found: ModuleBuildRecord[] = [];
  const waived = new Map<string, number>();
  const fits: Array<{ key: string; job: string; fitted: unknown }> = [];
  const worked: Array<[string, Labor]> = [];
  const finished = new Set<string>();
  const off: string[] = [];
  const told = new Map<string, unknown>();
  let put = noMaterials();
  let used = noMaterials();
  let scanned = 0;
  let partial = false;
  for (const [key, value] of map.entries()) {
    if (++scanned > MAX_BUILD_SCAN) {
      partial = true;
      break;
    }
    if (key.startsWith('build:')) {
      const b = asRecord(map.doc!, key, value);
      if (b) found.push(b);
    } else if (key.startsWith('waived:')) {
      if (typeof value === 'number' && value > 0) waived.set(key.slice(7), value);
    } else if (key.startsWith(FITS)) {
      const job = fitJob(key);
      if (job !== null) fits.push({ key, job, fitted: value });
    } else if (key.startsWith('off:')) {
      off.push(key.slice(4));
    } else if (key.startsWith(ROBOT_KEYS)) {
      told.set(key, value);
    } else if (key.startsWith('done:')) {
      if (!isDoneJob(value)) continue;
      finished.add(value.job);
      used = addMaterialsTo(used, value.used);
      put = addMaterialsTo(put, value.back);
    } else if (key.startsWith('stock:')) {
      if (isMaterials(value)) put = addMaterialsTo(put, value);
    } else if (key.startsWith('labor:') || key.startsWith('tank-labor:')) {
      if (isLabor(value) && key.startsWith(laborKeys(value.roomId, value.dockId))) worked.push([key, value]);
    }
  }
  const outside = fittingsIn(map.doc!);
  for (const { job, took } of outside) {
    finished.add(job);
    used = addMaterialsTo(used, took);
  }
  const untold: BuildIndex['untold'] = [];
  const built = builtIn(map.doc!);
  for (const { id, made: { took } } of built.robots) {
    used = addMaterialsTo(used, took);
    const key = ROBOT_KEYS + id;
    const known = told.get(key);
    if (!isDoneJob(known) || anyMaterials(eachKind((k) => Math.abs(known.used[k] - took[k])))) {
      untold.push([key, { job: `robot:${id}`, used: took, back: noMaterials() }]);
    }
    told.delete(key);
  }
  const builds: ModuleBuildRecord[] = [];
  const dead: ModuleBuildRecord[] = [];
  const taken = new Set<string>();
  const sites = sitesIn(map.doc!);
  for (const b of found.sort(byAge)) {
    const job = jobIdOf(b);
    const places = placesOf(b, outside);
    const gone = (inRoom(b) && !sites.has(b.site)) || (atBench(b) && !isBenchIn(map.doc!, b.bench));
    if (finished.has(job) || places.length === 0 || places.some((p) => taken.has(p)) || gone) {
      dead.push(b);
      continue;
    }
    for (const p of places) taken.add(p);
    if (inRoom(b)) sites.delete(b.site);
    // v0.57.0 keeps them in the job itself.
    const hours = Math.min(totalHours(b.steps), Math.max(b.waived ?? 0, waived.get(job) ?? 0));
    // 🧑‍🚀 (What two players fitted out of touch is on once. Each brought a part, and the other is the room's to keep.)
    const fitted = b.kind === 'new' ? asFitted(fits.filter((one) => one.job === job).flatMap((one) => (Array.isArray(one.fitted) ? one.fitted : [])), b.steps) : [];
    builds.push({ ...b, ...(hours > 0 && { waived: hours }), ...(fitted.length > 0 && { fitted }) });
  }
  const labor = new Map<string, Labor>();
  // A job there is that this game can't read keeps what is its own.
  const open = (...jobs: string[]) => jobs.some((job) => map.has(buildKey(job)));
  const stale = [...told.keys(), ...[...waived.keys()].filter((job) => !open(job)).map(waivedKey), ...fits.filter(({ job }) => !open(job)).map(({ key }) => key)];
  for (const [key, w] of worked) {
    if (!builds.some((b) => onIt(b, w))) {
      if (!open(w.roomId, `${w.roomId}@${w.startedAt}`)) stale.push(key);
      continue;
    }
    const id = JSON.stringify([w.roomId, w.dockId, w.startedAt]);
    const known = labor.get(id);
    if (!known || settledAfter(w, known)) labor.set(id, w);
  }
  const stock = noMaterials();
  for (const k of Object.keys(stock) as Array<keyof Materials>) stock[k] = Math.max(0, put[k] - used[k]);
  return {
    builds, dead, finished, outside, stock, stale, untold, labor: [...labor.values()],
    empty: [...sites],
    partial: partial || built.partial,
    off: off.filter((id) => !finished.has(id) && !builds.some((b) => b.kind === 'new' && b.roomId === id)),
  };
}

const onIt = (b: ModuleBuildRecord, w: Labor): boolean => w.roomId === siteOf(b) && w.startedAt === b.startedAt;

/** Of two records of one robot's labor on one build: is `a` the later word?
 *  The same on every client, whatever order the two arrived in. */
function settledAfter(a: Labor, b: Labor): boolean {
  return (a.asOf - b.asOf || a.ms - b.ms || Number(b.working) - Number(a.working)) > 0;
}

/** Write a robot's labor on a build. Each game has a key of its own for it,
 *  so when two settle the builds before hearing of each other, neither's
 *  word is lost and the later one counts. This one stands for all it has
 *  heard of. */
function putLabor(map: Y.Map<unknown>, w: Labor): void {
  const mine = `${laborKeys(w.roomId, w.dockId)}${w.startedAt},${map.doc?.clientID}]`;
  for (const [key, old] of [...map.entries()]) {
    if (key !== mine && key.startsWith(laborKeys(w.roomId, w.dockId)) && isLabor(old) && old.startedAt === w.startedAt) map.delete(key);
  }
  map.set(mine, w);
}

/** One build's labor records, by dock. */
function laborOn(index: BuildIndex, b: ModuleBuildRecord): Map<string, Labor> {
  return new Map(index.labor.filter((w) => onIt(b, w)).map((w) => [w.dockId, w]));
}

/** What a room is building, as of now. */
export interface RoomBuilds {
  /** Oldest first. */
  builds: ModuleBuild[];
  /** The materials in the room, and what of them no open build will use. */
  stock: Materials;
  spare: Materials;
  /** Its construction robots that are not stopped (their charging docks). */
  robots: string[];
  /** More records than one read takes: nothing can be started or finished. */
  partial: boolean;
}

function readIn(map: Y.Map<unknown>, now: number): RoomBuilds {
  const index = indexBuilds(map);
  const robots = map.doc ? robotsWorkingOn(map.doc, 'build') : new Set<string>();
  const shares = shareOut(index.stock, index.builds);
  const builds = index.builds.map((b) => (
    readBuild(b, { have: shares.get(jobIdOf(b)) ?? noMaterials(), work: laborOn(index, b).values(), robots, now })));
  return { builds, stock: index.stock, spare: beside(index.stock, shares), robots: [...robots].sort(), partial: index.partial };
}

/** What there is beside the open builds' shares. */
const beside = (stock: Materials, shares: ReadonlyMap<string, Materials>): Materials =>
  [...shares.values()].reduce((left, have) => eachKind((k) => left[k] - have[k]), stock);

export function readRoomBuilds(now = Date.now()): RoomBuilds {
  return readIn(ensureMap(), now);
}

/** 🧑‍🚀 The same for any room's doc. */
export const roomBuildsIn = (doc: Y.Doc, now = Date.now()): RoomBuilds => readIn(doc.getMap('moduleBuild'), now);

/** What any room's doc has of building materials that none of its open builds will use, or
 *  null where nobody can tell, as it has more records than one read takes. */
export function spareIn(doc: Y.Doc): Materials | null {
  const { stock, builds, partial } = indexBuilds(doc.getMap('moduleBuild'));
  return partial ? null : beside(stock, shareOut(stock, builds));
}

/** The jobs whose labor is all done, to be ended (docking.ts endBuild, main.ts
 *  tendBuilds). None from a read that stopped short: what it missed may say
 *  otherwise. */
export function builtModules(now = Date.now()): ModuleBuildRecord[] {
  const { builds, partial } = readRoomBuilds(now);
  return partial ? [] : builds.filter((b) => b.state === 'built').map((b) => b.record);
}

/** The modules whose builds in this room are off, by room id: called off, or
 *  begun at a door where another player's build was first. None from a read
 *  that stopped short: one may have been finished after all. */
export function buildsOff(): string[] {
  const { off, partial } = indexBuilds(ensureMap());
  return partial ? [] : off;
}

/** The open job at one of this room's doors, or null. */
export function buildAtDoor(doorId: string, now = Date.now()): ModuleBuild<DoorBuild> | null {
  return readRoomBuilds(now).builds.filter(isDoorBuild).find((b) => b.record.doorId === doorId) ?? null;
}

/** The room's own change of length under way, or null. */
export function lengthBuild(now = Date.now()): ModuleBuild<LengthBuild> | null {
  return readRoomBuilds(now).builds.find(isLengthBuild) ?? null;
}

/** The jobs on what is on the outside of the module, oldest first. */
export function hullBuilds(now = Date.now()): Array<ModuleBuild<HullBuild>> {
  return readRoomBuilds(now).builds.filter(isHullBuild);
}

/** The clone vat or the quad vat that the robots build here, or null. */
export function vatBuild(now = Date.now()): ModuleBuild<VatBuild> | null {
  return readRoomBuilds(now).builds.find(isVatBuild) ?? null;
}

/** What is made at the benches here, or at this one, the oldest first. */
export function makeBuilds(bench?: string, now = Date.now()): Array<ModuleBuild<MakeBuild>> {
  return readRoomBuilds(now).builds.filter(isMakeBuild).filter(({ record }) => bench === undefined || record.bench === bench);
}

/** The boxes that something is made in just now. */
export const boxesInWork = (): ReadonlySet<string> => new Set((docAlive() ? openJobsIn(boundDoc!) : []).filter(atBench).map(({ box }) => box));

/** The tanks or panels that one of them has in hand as of now. */
export function inHand(b: HullBuild): readonly HullFitting[] {
  return inHandOf(b, fittingsIn(ensureMap().doc!));
}

function openJobsIn(doc: Y.Doc): readonly ModuleBuildRecord[] {
  const map = (doc as { isDestroyed?: boolean }).isDestroyed ? null : doc.getMap('moduleBuild');
  return map && map.size > 0 ? indexBuilds(map).builds : [];
}

/** The doors of the bound room a module is being built or taken apart at,
 *  with their jobs. */
export function doorsBuilding(): ReadonlyMap<string, DoorBuild> {
  return new Map((docAlive() ? openJobsIn(boundDoc!) : []).filter(atDoor).map((b) => [b.doorId, b]));
}

/** The doors of any room's doc that the robots' work holds, with the job: the
 *  one a module is being built or taken apart at, and all of those in an end
 *  cap that is off. Such a door takes no other connection, stays where it is,
 *  and stays on its wall. */
export function doorsHeldIn(doc: Y.Doc): ReadonlyMap<string, HoldingBuild> {
  const held = new Map<string, HoldingBuild>();
  for (const b of openJobsIn(doc)) {
    if (atDoor(b)) held.set(b.doorId, b);
    else if (atEnd(b)) for (const { doorId, wall } of doorsIn(doc) ?? []) if (wall === b.end) held.set(doorId, b);
  }
  return held;
}

/** doorsHeldIn on the bound room. */
export function doorsHeld(): ReadonlyMap<string, HoldingBuild> {
  return docAlive() ? doorsHeldIn(boundDoc!) : new Map();
}

/** The job that holds this door of the bound room, if one does. */
export function doorHeldBy(doorId: string): HoldingBuild | undefined {
  return doorsHeld().get(doorId);
}

// ── The robots' clocks ───────────────────────────────────────────────────────

/** A build has labor left that its materials allow, as of `now`. (Half a
 *  millisecond of it is none: the materials' share is a fraction.) */
function canGoOn(job: LaborJob, work: Map<string, Labor>, robots: ReadonlySet<string>, now: number): boolean {
  return jobLaborMs(job) - workedMs(readLabor(job, work.values(), robots), now) > 0.5;
}

/** Two players who each start a build before hearing of the other's put the
 *  same robots on both. A robot is on the oldest of them, and a younger one
 *  counts its hours only up to when it began there: its records on those,
 *  so stopped. */
function workedTwice(index: BuildIndex, robots: ReadonlySet<string>): Labor[] {
  const since = new Map<string, number>();
  return index.builds.flatMap((b) => [...laborOn(index, b).values()].flatMap((w) => {
    if (!w.working || !robots.has(w.dockId)) return [];
    const older = since.get(w.dockId);
    since.set(w.dockId, Math.min(older ?? w.asOf, w.asOf));
    return older === undefined ? [] : [stopWork(w, older)];
  }));
}

/**
 * Settle the builds as of `now` and put the robots where they can get on,
 * inside the caller's transaction. Oldest build first:
 *  - labor that ran out (the module done, or its materials) stops its crew at
 *    the moment it did, credited to then and no further;
 *  - the first build with something left to do gets every robot. One that
 *    came free of an older build starts from that moment, others from `now`;
 *  - robots still on a later one leave it, credited to `now`.
 * Every client reading the same records settles them alike. `robots`: the
 * room's construction robots, or those it had until a change just made.
 */
function tendIn(map: Y.Map<unknown>, robots: ReadonlySet<string>, now: number): void {
  let index = indexBuilds(map);
  if (index.partial) return;
  for (const b of index.dead) {
    map.delete(buildKey(jobIdOf(b)));
    if (b.kind === 'new' && !index.finished.has(b.roomId)) map.set(offKey(b.roomId), now);
  }
  for (const key of index.stale) map.delete(key);
  for (const [key, took] of index.untold) map.set(key, took);
  for (const id of index.empty) layoutOf(map.doc!).delete(id);
  const twice = workedTwice(index, robots);
  for (const w of twice) putLabor(map, w);
  if (twice.length > 0) index = indexBuilds(map);
  const shares = shareOut(index.stock, index.builds);
  const freeAt = new Map<string, number>();
  let taken = false;
  for (const b of index.builds) {
    const work = laborOn(index, b);
    const job = laborJob(b, reachFor(b, shares.get(jobIdOf(b)) ?? noMaterials()).hours);
    const put = (w: Labor) => {
      putLabor(map, w);
      work.set(w.dockId, w);
    };
    const settle = () => {
      for (const w of laborRanOut(job, work.values(), robots, now)) {
        put(w);
        freeAt.set(w.dockId, w.asOf);
      }
    };
    settle();
    if (taken || !canGoOn(job, work, robots, now)) {
      for (const w of [...work.values()]) if (w.working && robots.has(w.dockId)) put(stopWork(w, now));
      continue;
    }
    const crew = workingCrew(work.values(), robots);
    // Two players' robots past the most one build takes: never counted.
    for (const w of [...work.values()]) if (w.working && robots.has(w.dockId) && !crew.has(w.dockId)) put({ ...w, working: false });
    let size = crew.size;
    for (const dockId of [...robots].sort()) {
      if (size >= MAX_CREW) break;
      if (crew.has(dockId)) continue;
      put(startWork(job, dockId, work.get(dockId), freeAt.get(dockId) ?? now));
      size++;
    }
    // Started back in time, it may have run out again since.
    settle();
    taken = canGoOn(job, work, robots, now);
  }
}

/** Do the records say what tendIn would write? Every game in the room asks
 *  once a second, so it must cost nothing while the robots simply work. */
function needsTending(map: Y.Map<unknown>, now: number): boolean {
  const doc = map.doc;
  if (!doc) return false;
  const index = indexBuilds(map);
  if (index.partial) return false;
  if ([index.dead, index.stale, index.empty, index.untold].some(({ length }) => length > 0)) return true;
  if (index.builds.length === 0) return false;
  const robots = robotsWorkingOn(doc, 'build');
  const shares = shareOut(index.stock, index.builds);
  let taken = false;
  for (const b of index.builds) {
    const work = laborOn(index, b);
    const job = laborJob(b, reachFor(b, shares.get(jobIdOf(b)) ?? noMaterials()).hours);
    const full = readLabor(job, work.values(), robots);
    const due = jobDueAt(full);
    if (full.crew.length > 0 && due !== null && due <= now) return true;
    const mine: boolean = !taken && canGoOn(job, work, robots, now);
    if (full.crew.length !== (mine ? Math.min(robots.size, MAX_CREW) : 0)) return true;
    taken = taken || mine;
  }
  return false;
}

/** Keep the robots on the right build (main.ts, once a second). True when
 *  something was written. */
export function tendModuleBuilds(now = Date.now()): boolean {
  const map = ensureMap();
  if (!needsTending(map, now)) return false;
  boundDoc!.transact(() => tendIn(map, robotsWorkingOn(boundDoc!, 'build'), now));
  return true;
}

/** A change to what the robots have to work with: settled as things stood,
 *  changed, and carried on from there. */
function change(now: number, write: (map: Y.Map<unknown>, index: BuildIndex) => void, map = ensureMap()): void {
  const doc = map.doc!;
  doc.transact(() => {
    const robots = robotsWorkingOn(doc, 'build');
    tendIn(map, robots, now);
    write(map, indexBuilds(map));
    tendIn(map, robots, now);
  });
}

/** Robots set to building, or taken off it, by a write made here. The builds
 *  are settled for the robots there were until now, which may have gone from
 *  one to the next since anyone looked. Then one that leaves is credited to
 *  now if its dock still stands (one removed first was not at work any
 *  more), and one that joins starts afresh. */
function robotsChangedIn(map: Y.Map<unknown>, event: Y.YMapEvent<unknown>): void {
  const doc = map.doc;
  if (!doc || map.size === 0) return;
  const now = Date.now();
  const { joined, left } = robotsPutTo('build', event);
  if (left.length === 0 && joined.length === 0) return;
  doc.transact(() => {
    const robots = robotsWorkingOn(doc, 'build');
    const leaving = left.filter((d) => robotIsIn(doc, d));
    tendIn(map, new Set([...robots, ...leaving].filter((d) => !joined.includes(d))), now);
    const { labor, partial } = indexBuilds(map);
    if (partial) return;
    for (const w of labor) {
      if (!w.working || !(left.includes(w.dockId) || joined.includes(w.dockId))) continue;
      putLabor(map, leaving.includes(w.dockId) ? stopWork(w, now) : { ...w, working: false });
    }
    tendIn(map, robots, now);
  });
}

// ── Changing ─────────────────────────────────────────────────────────────────

/** Put building materials in the room. */
export function addMaterials(more: Materials, now = Date.now()): void {
  change(now, (map) => {
    const key = `stock:${getPlayerId()}`;
    const mine = map.get(key);
    const next = addMaterialsTo(isMaterials(mine) ? mine : noMaterials(), more);
    for (const k of Object.keys(next) as Array<keyof Materials>) next[k] = Math.min(MAX_MATERIAL, next[k]);
    map.set(key, next);
  });
}

/** Note everything made here of one pack's ore, as the pack has it: written
 *  when the room has it down as less. Only the browser with that pack writes
 *  this, and always the whole count. So when two of its tabs write at once, or
 *  one does on an older copy of the room, the next look puts it right. */
export function noteMade(pack: string, all: Materials, now = Date.now()): void {
  const key = `stock:pack:${pack}`;
  const there = ensureMap().get(key);
  const is = isMaterials(there) ? there : noMaterials();
  const more = eachKind((k) => Math.max(0, all[k] - is[k]));
  if (anyMaterials(more)) change(now, (map) => map.set(key, addMaterialsTo(is, more)));
}

/** 📦 All that one player ever put into crates here of the room's materials… */
export interface CratedParts {
  used: Materials;
  /** …and all that they took out of crates for it. */
  back: Materials;
}

/** …as the room has it down… */
export function cratedParts(pack: string, map = ensureMap()): CratedParts {
  const there = map.get(cratedKey(pack));
  return isDoneJob(there) ? { used: there.used, back: there.back } : { used: noMaterials(), back: noMaterials() };
}

/** …how much more of it can be noted: as good as any number, up to what a record may say, but
 *  none where the room has more records than one read takes, or would with theirs… */
export function cratedLeft(pack: string): CratedParts {
  const [map, was] = [ensureMap(), cratedParts(pack)];
  const most = map.size + (map.has(cratedKey(pack)) ? 0 : 1) > MAX_BUILD_SCAN ? 0 : MAX_MATERIAL;
  const left = (which: keyof CratedParts): Materials => eachKind((k) => Math.max(0, most - was[which][k]));
  return { used: left('used'), back: left('back') };
}

/** …and note all there ever was, as their pack has it: as noteMade does. (Never more than a
 *  record may say, or it would be written anew for ever.) */
export function noteCratedParts(pack: string, all: CratedParts, now = Date.now(), map = ensureMap()): void {
  const was = cratedParts(pack, map);
  const most = (which: keyof CratedParts): Materials => eachKind((k) => Math.min(MAX_MATERIAL, Math.max(was[which][k], all[which][k])));
  const [used, back] = [most('used'), most('back')];
  const more = eachKind((k) => used[k] - was.used[k] + back[k] - was.back[k]);
  if (anyMaterials(more)) change(now, (map) => map.set(cratedKey(pack), { job: `crates:${pack}`, used, back } satisfies DoneJob), map);
}

/** 🧑‍🚀 What the player with this pack fitted by hand to one of the modules that a room builds, all of it by now… */
export interface FittedParts {
  job: string;
  fitted: readonly number[];
}
/** …as any room's doc has it down… */
export const fittedBy = (doc: Y.Doc, job: string, pack: string): number[] => {
  const there = doc.getMap('moduleBuild').get(fitKey(job, pack));
  return Array.isArray(there) ? there.filter((no): no is number => Number.isInteger(no)) : [];
};
/** …and note all there ever was of that, with what of building materials the player ever took out of crates for this room (cratedParts): as
 *  their pack has it, and all at once. Of a job that is over nothing is noted, but the materials are the room's. */
export function noteFittedParts(doc: Y.Doc, pack: string, all: readonly FittedParts[], parts: CratedParts | null, now = Date.now()): void {
  const map = doc.getMap('moduleBuild');
  const news = all.flatMap(({ job, fitted }) => {
    const was = new Set(fittedBy(doc, job, pack));
    return map.has(buildKey(job)) && fitted.some((no) => !was.has(no)) ? [{ job, fitted: [...new Set([...was, ...fitted])].sort((a, b) => a - b) }] : [];
  });
  doc.transact(() => {
    if (parts) noteCratedParts(pack, parts, now, map);
    if (news.length > 0) change(now, () => { for (const { job, fitted } of news) map.set(fitKey(job, pack), fitted); }, map);
  });
}

const TOO_MANY = "this room's building records can't all be read; it has too many";

/** 🔧 Have the charging dock build a robot of the room's materials. They are taken at once, and only what no
 *  open build here will use. Why it can't be, or null once it is under way. */
export function startRobot(dockId: string, by: Made['by'], { takes, hours, broken }: Pick<Recipe, 'takes' | 'hours'> & Pick<Made, 'broken'>, now = Date.now()): string | null {
  let refusal: string | null = null;
  change(now, (_, index) => {
    const spare = beside(index.stock, shareOut(index.stock, index.builds));
    const short = eachKind((k) => Math.max(0, takes[k] - spare[k]));
    refusal = index.partial ? TOO_MANY
      : anyMaterials(short) ? `the room is short of ${materialList(short)}`
        : buildRobotAt(dockId, { by, hours, took: takes, ...(broken && { broken }) }, now) ? null : `a dock takes ${MAX_AT_DOCK} robots at most`;
  });
  return refusal;
}

/** 📈 What a repair took of the room's materials is gone for good, and so is what of a broken thing is of no use any
 *  more. One record for each thing: it is in here once, however many repair it at the same time. */
const usedOn = (map: Y.Map<unknown>, what: string, used: Materials): void =>
  void map.set(`done:repair:${what}`, { job: `repair:${what}`, used, back: noMaterials() } satisfies DoneJob);

/** 📈 Take that of the room's materials to repair something in it (skills.ts), and only what no open build here will
 *  use: `also` is what is better by it. Why it can't be, or null once it is done. (`before`: what the same thing took by then, ⚙️ if it
 *  is one that can take some again and again.) */
export function repairHere(what: string, needs: Materials, also: () => void, now = Date.now(), before = noMaterials()): string | null {
  let refusal: string | null = null;
  change(now, (map, index) => {
    const spare = beside(index.stock, shareOut(index.stock, index.builds));
    const short = eachKind((k) => Math.max(0, needs[k] - spare[k]));
    if (index.partial) refusal = TOO_MANY;
    else if (anyMaterials(short)) refusal = `the room is short of ${materialList(short)}`;
    else {
      usedOn(map, what, addMaterialsTo(before, needs));
      also();
    }
  });
  return refusal;
}

/** 🔧 Repair a robot that came out broken. */
export const repairRobot = (robotId: string, needs: Materials, now = Date.now()): string | null =>
  repairHere(`robot:${robotId}`, needs, () => mended(robotId), now);

/** 🔧 Take a robot apart that was built here, or call off one that isn't ready: what it took is back among the room's
 *  materials, but for what of a broken one is of no use any more. */
export function takeRobotApart(robotId: string, now = Date.now()): void {
  const made = madeOf(robotId);
  if (made && isBroken(made)) change(now, (map) => usedOn(map, `robot:${robotId}`, lostOf(made.took)));
  sendRobotAway(robotId);
}

/** A job to be started: its record, but for when. */
export type NewBuild = Omit<DoorBuild, 'startedAt' | 'waived'> | Omit<LengthBuild, 'startedAt' | 'waived'>
  | Omit<TanksUp, 'startedAt' | 'waived'> | Omit<TanksOff, 'startedAt' | 'waived'>
  | Omit<PanelsUp, 'startedAt' | 'waived'> | Omit<PanelsOff, 'startedAt' | 'waived'>;

/** Where in the room a vat goes. */
export interface VatPlace {
  x: number;
  z: number;
  rot: Rot;
}

/** Why a job can't have what this one has. */
function heldText(by: ModuleBuildRecord): string {
  if (atEnd(by)) return 'an end cap is off already';
  if (onHull(by)) return `the robots have work to do on the ${'tanks' in by ? 'tanks' : 'solar panels'} outside first`;
  if (inRoom(by)) return `the robots have ${by.name} to build here already`;
  if (atBench(by)) return `you are making ${by.name} at this bench already`;
  return `a module is already being ${by.kind === 'new' ? 'built' : 'taken apart'} at this door`;
}

/** Start a job. Why it can't be, or null once it is under way. */
export const startModuleBuild = (build: NewBuild, now = Date.now()): string | null => start(build, now);

/** The same for a vat, whose place in the room is kept from then on. */
export const startVatBuild = (build: Omit<VatBuild, 'startedAt' | 'waived'>, at: VatPlace, now = Date.now()): string | null => start(build, now, (doc) => {
  layoutOf(doc).set(build.site, withMeasure(doc, { kind: SITES[build.quad ? 1 : 0], x: at.x, z: at.z, rot: at.rot, movable: true }));
});

/** 🛠️ The same for something that a player makes at a bench. (What it takes is in its box by then:
 *  benchHere.ts.) */
export const startMakeBuild = (build: Omit<MakeBuild, 'startedAt' | 'waived'>, now = Date.now()): string | null => start(build, now);

/** 🛠️ The player with this key was at work on it with their own hands for so many ms more, by now:
 *  no more of that counts than there is left to do, or than there was time since the work began.
 *  Whether it is all done. */
export function workByHand(job: string, key: string, ms: number, now = Date.now()): boolean {
  let done = false;
  change(now, (map, index) => {
    const b = index.builds.find((x) => jobIdOf(x) === job);
    if (index.partial || !b || !atBench(b)) return;
    const [dockId, all] = [handsOf(key), laborJob(b, totalHours(b.steps))];
    const work = laborOn(index, b);
    const was = work.get(dockId);
    const asOf = Math.max(now, b.startedAt, was?.asOf ?? 0);
    const left = jobLaborMs(all) - workedMs(readLabor(all, work.values(), robotsWorkingOn(map.doc!, 'build')), now);
    const more = Math.floor(Math.max(0, Math.min(ms, Math.ceil(left), asOf - b.startedAt - (was?.ms ?? 0))));
    done = left - more <= 0;
    putLabor(map, { roomId: siteOf(b), dockId, startedAt: b.startedAt, ms: (was?.ms ?? 0) + more, asOf, working: false });
  });
  return done;
}

function start(build: NewBuild | Omit<VatBuild, 'startedAt' | 'waived'> | Omit<MakeBuild, 'startedAt' | 'waived'>, now: number, also: (doc: Y.Doc) => void = () => {}): string | null {
  let refusal: string | null = null;
  change(now, (map, index) => {
    const record: ModuleBuildRecord = { ...build, name: build.name.slice(0, MAX_NAME), startedAt: now };
    const places = placesOf(record, index.outside);
    const other = index.builds.find((b) => placesOf(b, index.outside).some((p) => places.includes(p)));
    if (index.partial) refusal = TOO_MANY;
    else if (other) refusal = heldText(other);
    else {
      also(map.doc!);
      map.set(buildKey(jobIdOf(record)), onHull(record) ? withMeasure(map.doc!, keptJob(record)) : record);
    }
  });
  return refusal;
}

/** Call a job off: its materials go back to the room, its labor is lost. */
export function cancelModuleBuild(job: string, now = Date.now()): void {
  change(now, (map, index) => {
    const b = index.builds.find((x) => jobIdOf(x) === job);
    if (!b) return;
    map.delete(buildKey(job));
    if (b.kind === 'new') map.set(offKey(b.roomId), now);
  });
}

/** The player who started it has its connection's parts back. */
export function buildSettled(roomId: string): void {
  ensureMap().delete(offKey(roomId));
}

/** What a job was for has happened: it is over, what it took is gone from the
 *  room's materials, and what it gives back is there (`back`: other than was
 *  thought as it began). */
export function finishModuleBuild(job: string, now = Date.now(), back?: Materials): void {
  change(now, (map, index) => {
    const b = index.builds.find((x) => jobIdOf(x) === job);
    if (!b) return;
    const done: DoneJob = { job, used: billOf(b.steps), back: back ?? b.back ?? noMaterials() };
    if (atBench(b)) {
      // (It is all in its box: benchHere.ts.)
    } else if (onHull(b)) {
      if (goesUp(b)) {
        const all = fittingsOn(b);
        const took = dealtOut(done.used, all.length);
        for (const f of inHandOf(b, index.outside)) putOnHull(map.doc!, { ...f, took: took[all.indexOf(f)], job });
      } else for (const f of 'tanks' in b ? b.tanks : b.panels) takeOffHull(map.doc!, f);
    } else if (inRoom(b)) {
      putVat(map.doc!, b, now);
      map.set(vatKey(b.site), { ...done, ...(b.quad && { quad: true }) } satisfies DoneJob);
    } else if (atDoor(b)) {
      let nth = 0;
      while (map.has(doneKey(b.roomId, nth))) nth++;
      map.set(doneKey(b.roomId, nth), done);
    } else {
      const account = map.get(lengthKey(b.roomId));
      map.set(lengthKey(b.roomId), isDoneJob(account) ? added(account, done) : done);
    }
    map.delete(buildKey(job));
  });
}

/** 🧬 The vat stands where its place was kept, and is empty. (tendIn takes away
 *  what kept it, as the job is over.) */
function putVat(doc: Y.Doc, b: VatBuild, now: number): void {
  const [vat, kind] = [vatOf(b), vatKind(b)];
  layoutOf(doc).set(vat, { ...(layoutOf(doc).get(b.site) as object), kind });
  notePools(doc, new Map(), new Map([[vat, kind]]), [], now);
}

/** 🧪 DEV: the step under way is done at once, on the oldest unfinished build
 *  (or the one named): what it was short of is put in the room, and the rest
 *  of its labor waived. False when there is none. */
export function skipBuildStep(job?: string, now = Date.now()): boolean {
  const open = readRoomBuilds(now).builds.find((b) => b.state !== 'built' && (!job || jobIdOf(b.record) === job));
  if (!open) return false;
  const { step } = open.progress;
  if (open.reach.step === step) addMaterials(open.reach.short, now);
  change(now, (map, index) => {
    const b = index.builds.find((x) => jobIdOf(x) === jobIdOf(open.record));
    if (!b) return;
    const total = totalHours(b.steps);
    const left = totalHours(b.steps.slice(0, step + 1)) - open.hours;
    map.set(waivedKey(jobIdOf(b)), Math.min(total, (b.waived ?? 0) + Math.max(0, left)));
  });
  return true;
}
