/**
 * 🏗️ Building a module, step by step, and taking it apart again
 *
 * A new module used to stand at the end of its tube the moment it was asked
 * for. Dorkmo's ask (2026-12-22): it runs through building steps, the steps
 * take time (less with more construction robots), and the work goes only as
 * far as the building materials allow. The four steps are Dorkmo's four
 * pictures: the bare octagon frame, the docking rings and the floor grating,
 * the hull plates over insulation and pipes, and the finished module. Taking
 * a module apart is the same steps undone, and its materials come back. In
 * between, with an end cap off, a module can be made longer or shorter, and
 * fuel tanks and solar panels can be put on its outside (hullTank.ts,
 * hullPanel.ts). moduleSize.ts has the sizes and what each job costs. And in
 * the room itself they build a clone vat (vatJob.ts), and help the players who
 * make machines at a bench (benchHere.ts).
 *
 * A module goes up, or comes down, at a door of the room it hangs on, and the
 * job belongs to that room; its length and what is on its outside are changed
 * from inside.
 * The record, the room's materials and its robots' labor are in the room's own
 * doc (moduleBuildDoc.ts). Each robot keeps its own labor record, one labor
 * hour is one real minute of one robot's work on the orbital clock (labor.ts),
 * and progress is a pure function of the clock, so the work goes on while
 * nobody is looking and every player sees the same.
 *
 * What the materials allow is a ceiling on that labor (reachOf): a step with
 * half its beams at hand gets half way, and the robots wait there.
 *
 * Pure: no DOM, no docs. Pinned by moduleBuild.test.ts.
 */

import { laborMsFor, readLabor, workedMs, type Labor, type LaborJob, type LaborRead } from './labor';
import type { DoorWall } from './doorLayoutDoc';
import type { DoorPairing } from './doorsDoc';
import type { Gadgets } from './cargo';
import type { RoomDims } from './floorPlanDoc';
import { SURFACES, type HullSurface } from './hullSection';
import type { HullFitting } from './hullFitting';
import type { HullPanel } from './hullPanel';
import type { HullTank } from './hullTank';
import type { BuildNews } from './moduleBuildNews';
import { fittedMs, fittedNeeds, unitsOfSteps } from './buildUnits';

// ── Building materials ───────────────────────────────────────────────────────

export type MaterialKind = 'beam' | 'plate' | 'insulation' | 'copper';

/** A count of each building material. */
export type Materials = Record<MaterialKind, number>;

export interface MaterialInfo {
  kind: MaterialKind;
  icon: string;
  one: string;
  many: string;
}

export const MATERIALS: readonly MaterialInfo[] = [
  { kind: 'beam', icon: '🔩', one: 'steel beam', many: 'steel beams' },
  { kind: 'plate', icon: '🛡️', one: 'hull plate', many: 'hull plates' },
  { kind: 'insulation', icon: '🟫', one: 'insulation blanket', many: 'insulation blankets' },
  { kind: 'copper', icon: '🟠', one: 'copper pipe', many: 'copper pipes' },
];

const KINDS: readonly MaterialKind[] = MATERIALS.map((m) => m.kind);

export function noMaterials(): Materials {
  return { beam: 0, plate: 0, insulation: 0, copper: 0 };
}

/** One set of counts out of whatever `of` says for each kind. */
export function eachKind(of: (kind: MaterialKind) => number): Materials {
  const out = noMaterials();
  for (const kind of KINDS) out[kind] = of(kind);
  return out;
}

export function addMaterialsTo(a: Materials, b: Materials): Materials {
  return eachKind((k) => a[k] + b[k]);
}

export function anyMaterials(m: Materials): boolean {
  return KINDS.some((k) => m[k] > 0);
}

/** "8 hull plates and 1 copper pipe"; '' for none at all. */
export function materialList(m: Materials): string {
  const parts = MATERIALS.filter((i) => m[i.kind] > 0).map((i) => `${m[i.kind]} ${m[i.kind] === 1 ? i.one : i.many}`);
  if (parts.length < 2) return parts.join('');
  return `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
}

/** Most of one material a single count may say (peer-written numbers). */
export const MAX_MATERIAL = 1_000_000;

/** Shape guard: a set of counts crosses the room-doc trust boundary. Every
 *  kind is there, a whole number, and no kind this build does not know: a
 *  newer game's extra material would otherwise be left out of the sum. */
export function isMaterials(v: unknown): v is Materials {
  if (typeof v !== 'object' || v === null) return false;
  const m = v as Record<string, unknown>;
  return Object.keys(m).every((k) => (KINDS as readonly string[]).includes(k))
    && KINDS.every((k) => Number.isInteger(m[k]) && (m[k] as number) >= 0 && (m[k] as number) <= MAX_MATERIAL);
}

// ── The steps ────────────────────────────────────────────────────────────────

/** What one step of one build takes. Kept in the build's own record: a build
 *  under way, and the materials a finished one used, stay what they were when
 *  a later version of the game tunes these numbers. */
export interface BuildStepCost {
  /** Labor hours: real minutes of one robot's work. */
  hours: number;
  needs: Materials;
}

/**
 * What the robots are at:
 *  - `new`: a new module at one of the room's doors;
 *  - `apart`: a finished one at a door, taken apart;
 *  - `longer`, `shorter`: the room's own module, at one of its ends;
 *  - `tanks`, `tanksOff`: fuel tanks on the outside of the room's own module;
 *  - `panels`, `panelsOff`: solar panels there;
 *  - `vat`: a clone vat in the room, or a quad vat;
 *  - `make`: what a player makes at a bench there, with their own hands, too.
 */
export type BuildKind = 'new' | 'apart' | 'longer' | 'shorter' | 'tanks' | 'tanksOff' | 'panels' | 'panelsOff' | 'vat' | 'make';

export interface StepWords {
  name: string;
  /** What the robots do in it. */
  does: string;
}

const CAP_OFF: StepWords = { name: 'END CAP OFF', does: 'cutting the end cap loose and swinging it out' };
const CAP_ON: StepWords = { name: 'END CAP ON', does: 'bringing the end cap back and welding it on' };
const FRAME: StepWords = { name: 'FRAME', does: 'welding the ribs and beams' };
const HULL: StepWords = { name: 'HULL AND WIRING', does: 'riveting hull plates over insulation, pipes and wires' };
const HULL_OFF: StepWords = { name: 'HULL OFF', does: 'lifting the hull plates and pulling the pipes and wires' };
const FRAME_DOWN: StepWords = { name: 'FRAME DOWN', does: 'cutting the ribs and beams apart' };

/** Each job's steps, in order. */
export const STEP_WORDS: Record<BuildKind, readonly StepWords[]> = {
  new: [
    FRAME,
    { name: 'RINGS AND FLOOR', does: 'hanging the docking rings and laying the floor grating' },
    HULL,
    { name: 'FIT-OUT', does: 'closing the last plates and fitting portholes, boxes and the bellows' },
  ],
  apart: [
    { name: 'FITTINGS OFF', does: 'taking off the bellows, boxes and portholes and opening the ends' },
    HULL_OFF,
    { name: 'RINGS AND FLOOR OUT', does: 'taking up the floor grating and the docking rings' },
    FRAME_DOWN,
  ],
  longer: [
    CAP_OFF, FRAME,
    { name: 'FLOOR', does: 'laying the floor grating' },
    HULL,
    { name: 'FIT-OUT', does: 'closing the last plates and fitting what goes on them' },
    CAP_ON,
  ],
  shorter: [
    CAP_OFF,
    { name: 'FITTINGS OFF', does: 'taking off what hangs on the hull' },
    HULL_OFF,
    { name: 'FLOOR OUT', does: 'taking up the floor grating' },
    FRAME_DOWN,
    CAP_ON,
  ],
  tanks: [
    { name: 'BRACKETS', does: 'welding brackets to the hull' },
    { name: 'SHELL', does: 'bringing the tank out ring by ring and welding it up' },
    { name: 'FOIL AND STRAPS', does: 'wrapping the tank in foil and pulling its straps tight' },
    { name: 'PIPES', does: 'running the pipes from the tank into the hull' },
  ],
  tanksOff: [
    { name: 'PIPES OFF', does: 'draining the pipes and taking them off' },
    { name: 'STRAPS AND FOIL OFF', does: 'loosening the straps and rolling up the foil' },
    { name: 'SHELL OFF', does: 'cutting the tank loose ring by ring' },
    { name: 'BRACKETS OFF', does: 'cutting the brackets off the hull' },
  ],
  panels: [
    { name: 'MOUNTS', does: 'bolting the mounts to the hull' },
    { name: 'FRAMES', does: 'bringing the frames out and joining them up' },
    { name: 'SOLAR CELLS', does: 'laying the solar cells in' },
    { name: 'WIRING', does: 'running the cables into the hull' },
  ],
  panelsOff: [
    { name: 'WIRING OFF', does: 'pulling the cables out' },
    { name: 'SOLAR CELLS OFF', does: 'lifting the solar cells out' },
    { name: 'FRAMES OFF', does: 'taking the frames apart' },
    { name: 'MOUNTS OFF', does: 'unbolting the mounts from the hull' },
  ],
  vat: [
    { name: 'BASE AND POSTS', does: 'bolting the base down and putting the posts up' },
    { name: 'GLASS AND PLATES', does: 'bringing the glass in ring by ring and sealing it' },
    { name: 'PIPES', does: 'running the pipes for water, carbon and hydrogen' },
    { name: 'INSULATION AND WIRING', does: 'wrapping it all up warm and wiring what opens and shuts' },
  ],
  make: [
    { name: 'CUT TO SIZE', does: 'cutting the beams, plates and pipes to size' },
    { name: 'PUT TOGETHER', does: 'welding and bolting it together' },
    { name: 'INTO ITS BOX', does: 'trying it out and packing it into its box' },
  ],
};

export function stepName(kind: BuildKind, step: number): string {
  return STEP_WORDS[kind][step]?.name ?? `STEP ${step + 1}`;
}

/** What a job does to the module called `name`, as a heading. */
export function jobTitle(kind: BuildKind, name: string): string {
  switch (kind) {
    case 'new':
    case 'tanks':
    case 'panels':
    case 'vat': return `BUILDING ${name}`;
    case 'apart': return `TAKING ${name} APART`;
    case 'longer': return `MAKING ${name} LONGER`;
    case 'shorter': return `MAKING ${name} SHORTER`;
    case 'tanksOff':
    case 'panelsOff': return `TAKING OFF ${name}`;
    case 'make': return `MAKING ${name}`;
  }
}

/** What the button that calls a job off says, and asks before it does. */
export const CANCEL_WORDS: Record<BuildKind, { press: string; sure: string }> = {
  new: { press: 'CANCEL BUILD', sure: 'PRESS AGAIN: THE WORK IS LOST, THE MATERIALS STAY' },
  apart: { press: 'LEAVE IT WHOLE', sure: 'PRESS AGAIN: THE WORK IS LOST, THE MODULE STAYS' },
  longer: { press: 'CANCEL THIS', sure: 'PRESS AGAIN: THE WORK IS LOST, THE MATERIALS STAY' },
  shorter: { press: 'CANCEL THIS', sure: 'PRESS AGAIN: THE WORK IS LOST, THE LENGTH STAYS' },
  tanks: { press: 'CANCEL THIS', sure: 'PRESS AGAIN: THE WORK IS LOST, THE MATERIALS STAY' },
  tanksOff: { press: 'LEAVE THEM ON', sure: 'PRESS AGAIN: THE WORK IS LOST, THE TANKS STAY' },
  panels: { press: 'CANCEL THIS', sure: 'PRESS AGAIN: THE WORK IS LOST, THE MATERIALS STAY' },
  panelsOff: { press: 'LEAVE THEM ON', sure: 'PRESS AGAIN: THE WORK IS LOST, THE PANELS STAY' },
  vat: { press: 'CANCEL THIS', sure: 'PRESS AGAIN: THE WORK IS LOST, THE MATERIALS STAY' },
  make: { press: 'CANCEL THIS', sure: 'PRESS AGAIN: THE WORK IS LOST, THE MATERIALS COME BACK IN A CRATE' },
};

export function totalHours(steps: readonly Pick<BuildStepCost, 'hours'>[]): number {
  return steps.reduce((t, s) => t + s.hours, 0);
}

/** Everything the steps take together. */
export function billOf(steps: readonly BuildStepCost[]): Materials {
  return steps.reduce((t, s) => addMaterialsTo(t, s.needs), noMaterials());
}

const MAX_STEPS = 8;
const MAX_STEP_HOURS = 1000;

/** Shape guard for a record's steps (peer writes). */
export function isBuildSteps(v: unknown): v is BuildStepCost[] {
  return Array.isArray(v) && v.length > 0 && v.length <= MAX_STEPS && v.every((s: unknown) => {
    if (typeof s !== 'object' || s === null) return false;
    const c = s as Partial<BuildStepCost>;
    return typeof c.hours === 'number' && c.hours > 0 && c.hours <= MAX_STEP_HOURS
      && isMaterials(c.needs);
  });
}

// ── A build ──────────────────────────────────────────────────────────────────

interface JobRecord {
  /** The module's room id. */
  roomId: string;
  /** What the work is on: the module (one to be built has a room template's
   *  name), or "4 fuel tanks", or "a clone vat". A label. */
  name: string;
  /** Its size as the job starts, for good across. */
  dims: RoomDims;
  steps: BuildStepCost[];
  /** The materials the room gets when the job is done. */
  back?: Materials;
  startedAt: number;
  /** Labor hours the DEV menu waved through: as good as worked. */
  waived?: number;
  /** 🧑‍🚀 The parts of it that players fitted by hand (buildUnits.ts), by their numbers, in order. The materials of those are the room's by then.
   *  That is written beside the record, by whoever fitted them (moduleBuildDoc.ts), and never in it. */
  fitted?: readonly number[];
}

/** A module going up at a door of the room, or coming down there. The record
 *  is gone once the module is joined to the door (or off it), or the job is
 *  called off. */
export interface DoorBuild extends JobRecord {
  kind: 'new' | 'apart';
  /** This room's door it hangs on. */
  doorId: string;
  /** The connection the door gets when the module is done, or has: its seed
   *  link, the tube or dock between them, and which of its walls faces us. */
  pairing: DoorPairing;
}

/** The room's own module, made longer or shorter. */
export interface LengthBuild extends JobRecord {
  kind: 'longer' | 'shorter';
  /** The end whose cap comes off. */
  end: DoorWall;
  /** The size it has when the cap is back on. */
  to: RoomDims;
}

/** Fuel tanks put on the outside of the room's own module… */
export interface TanksUp extends JobRecord {
  kind: 'tanks';
  /** One to a side. */
  tanks: HullTank[];
}

/** …or taken off it. */
export interface TanksOff extends JobRecord {
  kind: 'tanksOff';
  /** One to a side, each with the job that put it there: by the end another
   *  player's game may have one there that nobody asked to be taken off. */
  tanks: Array<HullTank & { job: string }>;
}

/** Solar panels put on the outside of the room's own module… */
export interface PanelsUp extends JobRecord {
  kind: 'panels';
  /** One to a side. */
  panels: HullPanel[];
}

/** …or taken off it. */
export interface PanelsOff extends JobRecord {
  kind: 'panelsOff';
  /** One to a side, each with the job that put it there. */
  panels: Array<HullPanel & { job: string }>;
}

export type TankBuild = TanksUp | TanksOff;
export type PanelBuild = PanelsUp | PanelsOff;

/** A job on what is on the outside of the module. */
export type HullBuild = TankBuild | PanelBuild;

/** 🧬 A clone vat, built in the room, or a quad vat. */
export interface VatBuild extends JobRecord {
  kind: 'vat';
  quad?: true;
  /** The piece in the room's layout that keeps its place and shows how far it
   *  is (vatJob.ts): where that is moved to, the vat will stand. */
  site: string;
}

/** 🛠️ Something that a player makes at a bench in the room (benchRecipes.ts). What it is made of
 *  lies in its box from the start, a crate of theirs that is put down once it is done: so the
 *  steps need nothing of the room's. */
export interface MakeBuild extends JobRecord {
  kind: 'make';
  /** The bench, by its piece in the room's layout. */
  bench: string;
  /** The crate that is its box (crates.ts)… */
  box: string;
  /** …what will be in that: a kind of furniture, maybe one that only a later game knows… */
  makes: string;
  /** …and all that it is made of… */
  parts: Materials;
  /** …🔌 with so many motors and control boards. */
  also?: Gadgets;
  /** 🔌 How many of those come out, if it is them that are made (cargo.ts GADGETS). */
  gives?: number;
  /** 📈 It comes out broken (skills.ts). Nobody is told before it is done. */
  broken?: true;
  /** Who makes it, by their identity key, with the name they had. */
  by: { key: string; name: string };
}

/** The jobs that hold doors of the room while they are on (holdText). */
export type HoldingBuild = DoorBuild | LengthBuild;

/** An open job of the construction robots, as the room doc keeps it. */
export type ModuleBuildRecord = HoldingBuild | HullBuild | VatBuild | MakeBuild;

export const atDoor = (b: ModuleBuildRecord): b is DoorBuild => b.kind === 'new' || b.kind === 'apart';
export const atEnd = (b: ModuleBuildRecord): b is LengthBuild => b.kind === 'longer' || b.kind === 'shorter';
export const onHull = (b: ModuleBuildRecord): b is HullBuild => 'tanks' in b || 'panels' in b;
export const inRoom = (b: ModuleBuildRecord): b is VatBuild => b.kind === 'vat';
export const atBench = (b: ModuleBuildRecord): b is MakeBuild => b.kind === 'make';

/** Does a job put them on the hull, and not take them off? */
export const goesUp = (b: HullBuild): b is TanksUp | PanelsUp => b.kind === 'tanks' || b.kind === 'panels';

/** The tanks or the panels a job was started for. */
export const fittingsOn = (b: HullBuild): ReadonlyArray<HullFitting & { job?: string }> => ('tanks' in b ? b.tanks : b.panels);

/** Those of them it has in hand, `there` being what is on the hull: the ones
 *  it puts up at sides that are still free, or those it takes off that are
 *  still there. On the others another player's game was quicker, and what that
 *  has put there stays. */
export function inHandOf(b: HullBuild, there: ReadonlyArray<{ side: HullSurface; job: string }>): readonly HullFitting[] {
  const by = new Map(there.map(({ side, job }) => [side, job]));
  return fittingsOn(b).filter(({ side, job }) => (goesUp(b) ? !by.has(side) : by.get(side) === job));
}

/** What a job is at, as its records name it: a module, and for what goes on
 *  its hull or off it the numbers of the sides, after a p for panels, for a vat
 *  the piece that keeps its place, and for what is made at a bench its box. Two
 *  players who are out of touch may each begin one in the same millisecond, and
 *  what is at different sides is two. */
export function siteOf(b: ModuleBuildRecord): string {
  if (inRoom(b)) return `${b.roomId}#vat:${b.site}`;
  if (atBench(b)) return `${b.roomId}#make:${b.box}`;
  if (!onHull(b)) return b.roomId;
  return `${b.roomId}#${'panels' in b ? 'p' : ''}${fittingsOn(b).map(({ side }) => SURFACES.indexOf(side)).sort().join('')}`;
}

/** What the vat is called that comes of one: another piece than the one that
 *  kept its place, and the same in every game that puts it there. */
export const vatOf = ({ site }: Pick<VatBuild, 'site'>): string => `clone-${site}`;

/** What a job's records are filed under. A module is built once, and its room
 *  id is new; the other jobs can come round again. */
export function jobIdOf(b: ModuleBuildRecord): string {
  return b.kind === 'new' ? b.roomId : `${siteOf(b)}@${b.startedAt}`;
}

/** What holds a door while a job is on: said to whoever would use it. */
export function holdText(kind: HoldingBuild['kind']): string {
  switch (kind) {
    case 'new': return 'A module is being built at this door.';
    case 'apart': return 'The module at this door is being taken apart.';
    default: return 'This door is in an end cap that is off.';
  }
}

/** How far the materials at hand let a build get. */
export interface BuildReach {
  /** Labor hours from the start. */
  hours: number;
  /** The step they give out in; steps.length when they last to the end. */
  step: number;
  /** What more that step needs. */
  short: Materials;
}

/**
 * The steps take their materials in order, and within a step in even amounts:
 * with half the beams the frame gets half way. So a step gets as far as its
 * scarcest material, and no later step starts before it is whole.
 */
export function reachOf(steps: readonly BuildStepCost[], have: Materials): BuildReach {
  let left = { ...have };
  let hours = 0;
  for (let i = 0; i < steps.length; i++) {
    const { needs: n, hours: h } = steps[i];
    const part = Math.min(1, ...KINDS.filter((k) => n[k] > 0).map((k) => left[k] / n[k]));
    hours += h * part;
    if (part < 1) return { hours, step: i, short: eachKind((k) => Math.max(0, n[k] - left[k])) };
    left = eachKind((k) => left[k] - n[k]);
  }
  return { hours, step: steps.length, short: noMaterials() };
}

/**
 * …and one that players fitted parts to, by hand (buildUnits.ts). Those are on, whatever step they are of, and have their materials; what is left
 * of each step gets as far as what is left of the materials. So a part of a later step never takes from the robots' work what they have done.
 */
export function reachFor({ steps, fitted }: Pick<ModuleBuildRecord, 'steps' | 'fitted'>, have: Materials): BuildReach {
  const on = fittedNeeds(steps, fitted ?? []);
  // (Where not even those are there any more, it waits for them.)
  if (!fitted || KINDS.some((k) => have[k] < on[k])) return reachOf(steps, have);
  const less = (a: Materials, b: Materials): Materials => eachKind((k) => Math.max(0, a[k] - b[k]));
  const units = unitsOfSteps(steps);
  const left = steps.map((one, step) => {
    const its = fitted.filter((no) => units[no]?.step === step);
    return { hours: Math.max(0, one.hours - fittedMs(steps, its) / laborMsFor(1)), needs: less(one.needs, fittedNeeds(steps, its)) };
  });
  const reach = reachOf(left, less(have, on));
  return { ...reach, hours: reach.hours + fittedMs(steps, fitted) / laborMsFor(1) };
}

/** The room's materials shared out, by job id: the oldest build takes what it still
 *  needs first, the next one what that leaves, so a build started later never
 *  holds up one under way. */
export function shareOut(stock: Materials, builds: readonly ModuleBuildRecord[]): Map<string, Materials> {
  let left = { ...stock };
  const take = (most: Materials): Materials => {
    const some = eachKind((k) => Math.min(most[k], left[k]));
    left = eachKind((k) => left[k] - some[k]);
    return some;
  };
  // 🧑‍🚀 (What is on a module already is that one's, however old another is.)
  const on = builds.map((b) => take(b.fitted ? fittedNeeds(b.steps, b.fitted) : noMaterials()));
  return new Map(builds.map((b, i) => {
    const bill = billOf(b.steps);
    return [jobIdOf(b), addMaterialsTo(on[i], take(eachKind((k) => bill[k] - on[i][k])))];
  }));
}

/** Oldest first, the same order on every client. */
export function byAge(a: ModuleBuildRecord, b: ModuleBuildRecord): number {
  const [x, y] = [jobIdOf(a), jobIdOf(b)];
  return a.startedAt - b.startedAt || (x < y ? -1 : x > y ? 1 : 0);
}

/** Under what name a player's own work counts, beside the robots' (Labor.dockId): what they do at a
 *  bench with their hands. It is written down every so often while they are at it, and is never
 *  `working` in between (moduleBuildDoc.ts workByHand). */
export const handsOf = (key: string): string => `hands:${key}`;
const isHands = ({ dockId }: Pick<Labor, 'dockId'>): boolean => dockId.startsWith('hands:');
/** Whose work was written down that long ago at most is still at it, ms: for longer than they take
 *  from one time to the next. */
export const HANDS_ON_MS = 12_000;

/** Labor hours of a build that no robot has to work: the DEV menu's, 🧑‍🚀 and what players fitted by hand. */
const sparedHours = (b: Pick<ModuleBuildRecord, 'waived' | 'steps' | 'fitted'>): number =>
  (b.waived ?? 0) + (b.fitted ? fittedMs(b.steps, b.fitted) / laborMsFor(1) : 0);

/** The robots' part of a build's first `hours`, as labor.ts counts it. */
export function laborJob(b: ModuleBuildRecord, hours: number): LaborJob {
  return { roomId: siteOf(b), startedAt: b.startedAt, laborHours: Math.max(0, hours - sparedHours(b)) };
}

/** Where some labor gets a build. */
export interface BuildProgress {
  /** The step under way; steps.length once all of them are done. */
  step: number;
  /** How much of that step is done, 0 to 1. */
  part: number;
  /** How much of the whole build is done, 0 to 1. */
  whole: number;
}

/** Labor this close to a step's end counts as its end: the robots' work is
 *  kept in milliseconds and a step's in hours. */
export const NEAR_HOURS = 1e-6;

export function progressAt(steps: readonly Pick<BuildStepCost, 'hours'>[], hours: number): BuildProgress {
  const total = totalHours(steps);
  let left = Math.min(total, Math.max(0, hours));
  const whole = left / total;
  for (let i = 0; i < steps.length; i++) {
    if (left < steps[i].hours - NEAR_HOURS) return { step: i, part: left / steps[i].hours, whole };
    left -= steps[i].hours;
  }
  return { step: steps.length, part: 0, whole: 1 };
}

/** What a build is doing.
 *  - `working`: robots are on it;
 *  - `materials`: it can get no further with the materials in the room;
 *  - `robots`: there is no construction robot to work on it;
 *  - `queued`: the room's robots are on another build;
 *  - `built`: all its labor is done, and what it was for is still to happen:
 *    the new module joined to its door, the one taken apart off the station,
 *    the room its new size, the tanks or panels theirs or gone, the vat there. */
export type BuildState = 'working' | 'materials' | 'robots' | 'queued' | 'built';

/** A build as read at one moment. */
export interface ModuleBuild<R extends ModuleBuildRecord = ModuleBuildRecord> {
  record: R;
  state: BuildState;
  /** The robots at work on it (their charging docks), sorted. */
  crew: string[];
  /** How many players are at it with their own hands; not there for none. */
  hands?: number;
  progress: BuildProgress;
  /** The materials set aside for it, and how far they reach. */
  have: Materials;
  reach: BuildReach;
  /** Labor hours done, and how many of them by the last change to its crew:
   *  between two changes each robot adds an hour an hour. */
  hours: number;
  since: { at: number; hours: number };
}

/** How many of its four steps a build has behind it, the one under way in part. (A job of a
 *  later game may have more or fewer: then it is as much of four as of those.) */
export const stepsDone = ({ record: { steps }, progress: { step, part, whole } }: ModuleBuild): number => (steps.length === 4 ? step + part : whole * 4);

/** A module going up or coming down at one of the room's doors. */
export const isDoorBuild = (b: ModuleBuild): b is ModuleBuild<DoorBuild> => atDoor(b.record);
/** The room's own module getting longer or shorter. */
export const isLengthBuild = (b: ModuleBuild): b is ModuleBuild<LengthBuild> => atEnd(b.record);
/** Tanks or panels going up on the room's own module, or coming off it. */
export const isHullBuild = (b: ModuleBuild): b is ModuleBuild<HullBuild> => onHull(b.record);
/** A clone vat going up in the room. */
export const isVatBuild = (b: ModuleBuild): b is ModuleBuild<VatBuild> => inRoom(b.record);

/** Something that is made at a bench in the room. */
export const isMakeBuild = (b: ModuleBuild): b is ModuleBuild<MakeBuild> => atBench(b.record);

/** What a room's open jobs are still short of, all together: nothing where its records can't
 *  all be read, and so none of them goes on. */
export function stillShort({ stock, builds, partial }: { stock: Materials; builds: readonly ModuleBuild[]; partial?: boolean }): Materials {
  const bill = (partial ? [] : builds).reduce((sum, { record }) => addMaterialsTo(sum, billOf(record.steps)), noMaterials());
  return eachKind((k) => Math.max(0, bill[k] - stock[k]));
}

export interface BuildFacts {
  have: Materials;
  /** Its robots' labor records. */
  work: Iterable<Labor>;
  /** The room's construction robots that are not stopped. */
  robots: ReadonlySet<string>;
  now: number;
}

/** Read one build. A robot counts as at work while its record says so and
 *  there is still something it can do: at the end of the materials it waits. */
export function readBuild(b: ModuleBuildRecord, f: BuildFacts): ModuleBuild {
  const reach = reachFor(b, f.have);
  // (Read twice, and it may be one that goes by only once.)
  const work = [...f.work];
  const job: LaborRead = readLabor(laborJob(b, reach.hours), work, f.robots);
  const spared = sparedHours(b);
  const hoursBy = (at: number) => spared + workedMs(job, at) / laborMsFor(1);
  const hours = hoursBy(f.now);
  // 🧑‍🚀 (With parts fitted by hand the work may be done before the last of the materials is there.)
  const short = b.fitted !== undefined && reach.step < b.steps.length;
  const done = progressAt(b.steps, hours);
  const progress = short && done.step >= b.steps.length ? { step: b.steps.length - 1, part: 1, whole: 1 } : done;
  const canGoOn = hours < reach.hours - NEAR_HOURS;
  const crew = canGoOn ? job.crew : [];
  const hands = canGoOn && atBench(b) ? work.filter((w) => isHands(w) && w.startedAt === b.startedAt && Math.abs(f.now - w.asOf) < HANDS_ON_MS).length : 0;
  const state: BuildState = progress.step >= b.steps.length ? 'built'
    : !canGoOn ? 'materials'
      : crew.length + hands > 0 ? 'working'
        : f.robots.size === 0 ? 'robots' : 'queued';
  return { record: b, state, crew, ...(hands > 0 && { hands }), progress, have: f.have, reach, hours, since: { at: job.asOf, hours: hoursBy(job.asOf) } };
}

// ── Words ────────────────────────────────────────────────────────────────────

const minutes = (hours: number, crew: number): number => Math.max(1, Math.ceil((laborMsFor(hours) / crew) / 60_000));

/** Percent done, never 100 before it is. */
export function percentDone(b: ModuleBuild): number {
  return b.state === 'built' ? 100 : Math.min(99, Math.floor(b.progress.whole * 100));
}

/** What more the build's stalled step needs; '' when it isn't stalled. */
export function shortList(b: ModuleBuild): string {
  return b.state === 'materials' ? materialList(b.reach.short) : '';
}

/** What the end of a job waits for, once its labor is done. */
const ENDS: Record<BuildKind, { done: string; next: string; not: string }> = {
  new: { done: 'Built.', next: 'Joining it to the door.', not: 'Not joined to the door yet' },
  apart: { done: 'Taken apart.', next: 'Clearing it away.', not: "It can't come off the station yet" },
  longer: { done: 'The end cap is back on.', next: 'Opening the new part.', not: "The new part can't be opened yet" },
  shorter: { done: 'The end cap is back on.', next: 'Closing up.', not: "It can't be closed up yet" },
  tanks: { done: 'Built.', next: 'Letting the fuel in.', not: "They can't be used yet" },
  tanksOff: { done: 'Off the hull.', next: 'Clearing up.', not: "They can't be cleared away yet" },
  panels: { done: 'Built.', next: 'Turning them to the light.', not: "They can't be finished yet" },
  panelsOff: { done: 'Off the hull.', next: 'Clearing up.', not: "They can't be cleared away yet" },
  vat: { done: 'Built.', next: 'Opening its door.', not: "It can't be used yet" },
  make: { done: 'Made.', next: 'Putting its box down.', not: "Its box can't be put down yet" },
};

/** The build a room's robots are on, for the ones waiting their turn. */
export function busyWith(builds: readonly ModuleBuild[]): string | undefined {
  return builds.find((b) => b.state === 'working')?.record.name;
}

/** 🧑‍🏭 What goes on where the robots don't: players put a new module up by hand, too (fitOutside.ts). */
const byHand = ({ record: { kind } }: ModuleBuild): string => (kind === 'new' ? ' Players can fit its parts by hand, outside in a space suit.' : '');

/** One line on where a build stands, for the door panel, the robot console
 *  and the station's BUILD list. `blocked` says why the end of one that is
 *  done has to wait; `busyWith` names the build its robots are on. */
export function buildStatusText(b: ModuleBuild, opts: { blocked?: string | null; busyWith?: string } = {}): string {
  switch (b.state) {
    case 'built': {
      const { done, next, not } = ENDS[b.record.kind];
      return `${done} ${opts.blocked ? `${not}: ${opts.blocked}.` : next}`;
    }
    case 'materials':
      return `Out of materials. This step needs ${shortList(b)} more.${byHand(b)}`;
    case 'robots':
      return atBench(b.record) ? 'Nobody is at work on it. Step up to the bench, or set a robot here to Construction.' : `No construction robot in this room to work on it.${byHand(b)}`;
    case 'queued':
      return opts.busyWith ? `Waiting its turn: the robots are on ${opts.busyWith}.` : 'Waiting its turn.';
    case 'working':
      return workText(b.crew.length, b.reach.hours - b.hours, b.reach.step >= b.record.steps.length, b.hands);
  }
}

/** A crew of `n`, and so many players with their own `hands`, with `hours` of labor
 *  before them: to the end, or to where the materials give out. */
export function workText(n: number, hours: number, toEnd: boolean, hands = 0): string {
  const all = [...(hands > 0 ? [`${hands} player${hands === 1 ? '' : 's'}`] : []), ...(n > 0 || hands === 0 ? [`${n} robot${n === 1 ? '' : 's'}`] : [])];
  const crew = `${all.join(' and ')} at work`;
  const min = minutes(hours, n + hands);
  return toEnd ? `${crew}, about ${min} min to go.` : `${crew}. The materials last about ${min} min more.`;
}

/** All the labor hours of a build in the news. */
const newsHours = (n: BuildNews): number => n.steps.reduce((t, h) => t + h, 0);

/** The news of all a room's builds, oldest first, with its robots where they
 *  are by `now`: once they can get no further on one build they go on to the
 *  next in line, whether anyone is there or not (moduleBuildDoc.ts tendIn). */
export function movedOn(news: readonly BuildNews[], now: number): BuildNews[] {
  let free: Pick<BuildNews, 'crew' | 'asOf'> | null = null;
  return news.map((n) => {
    const left = Math.max(0, Math.min(newsHours(n), n.reach) - n.done);
    const on = n.crew === 0 && free && left > NEAR_HOURS ? { ...n, crew: free.crew, asOf: Math.max(free.asOf, n.asOf) } : n;
    if (on.crew === 0) return on;
    const out = on.asOf + laborMsFor(left) / on.crew;
    free = out <= now ? { crew: on.crew, asOf: out } : null;
    return on;
  });
}

/** Where a build at another module is by `now`, going by the news of it from
 *  `room` (movedOn), and a line on it. */
export function readNews(n: BuildNews, room: string, now: number): { progress: BuildProgress; percent: number; stalled: boolean; status: string } {
  const total = newsHours(n);
  const reach = Math.min(total, n.reach);
  const hours = Math.min(reach, n.done + (n.crew * Math.max(0, now - n.asOf)) / laborMsFor(1));
  const progress = progressAt(n.steps.map((h) => ({ hours: h })), hours);
  const built = progress.step >= n.steps.length;
  const working = n.crew > 0 && hours < reach - NEAR_HOURS;
  return {
    progress,
    percent: built ? 100 : Math.min(99, Math.floor(progress.whole * 100)),
    stalled: !built && !working,
    status: built ? `${ENDS[n.kind].done} The rest waits for someone who may build there to be in ${room}.`
      : working ? workText(n.crew, reach - hours, reach >= total - NEAR_HOURS)
        : hours >= reach - NEAR_HOURS ? `Out of materials in ${room}.`
          : 'No robot is on it now.',
  };
}

/** What a construction robot last said: the build, where it stood, and what
 *  it was doing. */
export interface BuildAnnouncement {
  job: string;
  step: number;
  state: BuildState;
}

/** The line a crew robot says now, and what it has then said; null when it
 *  has said it already. It speaks as a step begins, and when the materials
 *  give out. */
export function buildAnnouncement(b: ModuleBuild, said: BuildAnnouncement | undefined): { text: string; said: BuildAnnouncement } | null {
  if (b.state !== 'working' && b.state !== 'materials') return null;
  const now: BuildAnnouncement = { job: jobIdOf(b.record), step: b.progress.step, state: b.state };
  if (said && said.job === now.job && said.step === now.step && said.state === now.state) return null;
  const { kind } = b.record;
  const text = b.state === 'materials' ? `🏗️ Out of materials. I need ${shortList(b)} more.`
    : `🏗️ ${stepName(kind, b.progress.step)}: ${STEP_WORDS[kind][b.progress.step]?.does ?? 'on to the next step'}.`;
  return { text, said: now };
}
