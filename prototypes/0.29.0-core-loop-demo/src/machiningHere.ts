/**
 * ⚙️ The LATHES and MILLS in this room (machining.ts), and what players do at them.
 *
 * A machine is set up for a part, and whoever is there puts metal blocks into it, 📜 or hull plates, steel beams or copper pipes, several of them together if they like: those come out of a
 * crate (blocksHere.ts), and are in the machine's own from then on (loadsHere.ts). With the last one that whoever put it in begins to cut,
 * and goes on with it until it is done, or called off. The metal is written down each time that they lift the tool, so it can be left and
 * taken up again, and everybody sees it. In the end the part is in that crate instead of the blocks, once, and the crate stands beside the
 * machine.
 *
 * Pinned by machiningHere.test.ts.
 */

import { materialsAt, mendWith, outOfCrates, putTogether } from './benchHere';
import { blocksInPaws, takeBlocks } from './blocksHere';
import { unitsOf, type Cargo } from './cargo';
import { opened } from './crates';
import { atOnce, crateOf, noteCrateCount, writeCrate } from './cratesDoc';
import { inTurn, me, type FindSpot } from './cratesHere';
import { roomStateHere } from './croupier';
import { readAllFurniture } from './furnitureDoc';
import { getIdentityPub } from './keypair';
import { inMachine } from './loads';
import { loadOf, nextLoad } from './loadsDoc';
import { labelOf, mayTakeOut, putInto, putLoadDown } from './loadsHere';
import { STOCK, isMetalMachine, isMetalPart, partInfo, partsAt, slipOf, type MetalJob, type MetalMachine, type MetalPart, type MetalStage, type Stock } from './machining';
import { metalAt, metalAtWork, metalJobAt, noteMetalJob, noteMetalStage, noteSetUp, setUpFor, type OnMetal } from './machiningDoc';
import { stepWords } from './metalSteps';
import { noMaterials } from './moduleBuild';
import { buildRoomId } from './moduleBuildDoc';
import { noOre } from './ore';
import { storageOf } from './playersHere';
import { learn, skillLevel } from './skillsHere';
import { toolsHere } from './trunksHere';

/** Why nothing came of it: the room is still on its way, the machine is gone, or somebody is at work on something in it; the player has none
 *  of it in their paws, or all that it takes are in; there are blocks in it for something else; what is in it is not theirs; there is no
 *  pipe to weld with, or something is missing; or their pack can't be kept. */
export type NotCut = 'coming' | 'gone' | 'busy' | 'none' | 'enough' | 'blocks' | 'shut' | 'lacks' | 'unsaved';

export function metalMachine(id: string): MetalMachine | null {
  const kind = readAllFurniture().get(id)?.kind;
  return isMetalMachine(kind) ? kind : null;
}
/** What it is set up for: the first part that it makes, unless somebody said something else. */
export function partFor(id: string): MetalPart | null {
  const [machine, part] = [metalMachine(id), setUpFor(id)];
  return machine && (part && partInfo(part).at === machine ? part : partsAt(machine)[0].part);
}
export const stepsOf = (part: MetalPart): number => stepWords(part).length;

const metal = ({ kind, units }: Stock): Cargo => ({ ...noOre(), [kind]: units });
/** What is in it, and of which kind; as a rule that's all of one. */
export function stockIn(id: string): Stock | null {
  const some = inMachine(id);
  const kind = STOCK.find((one) => unitsOf(some, one) > 0);
  return kind ? { kind, units: unitsOf(some, kind) } : null;
}
/** How many pieces are in it. */
export const blocksInMachine = (id: string): number => stockIn(id)?.units ?? 0;
/** What it still takes, for what it is set up for: null if there is something else in it. */
function lacksOf(id: string, part: MetalPart): Stock | null {
  const [{ of, takes }, has] = [partInfo(part), stockIn(id)];
  return !has ? { kind: of, units: takes } : has.kind === of ? { kind: of, units: takes - has.units } : null;
}

function whyNot(id: string): NotCut | null {
  return buildRoomId() === '' || !roomStateHere() ? 'coming' : !metalMachine(id) ? 'gone' : metalJobAt(id) ? 'busy' : null;
}

/** Set it up for another part: anybody may, for as long as there is no more in it than that takes. */
export function setUp(id: string, part: MetalPart): NotCut | null {
  const why = whyNot(id);
  if (why) return why;
  if (partInfo(part).at !== metalMachine(id)) return 'gone';
  if ((lacksOf(id, part)?.units ?? -1) < 0) return 'blocks';
  noteSetUp(id, part);
  return null;
}

/** They are at work on it from now on. What comes of it is theirs, and whoever else brought metal for it may open its crate too. */
function begin(id: string, part: MetalPart, now: number): void {
  const [load, label] = [loadOf(id), labelOf(id)!];
  if (label.by.key !== getIdentityPub()) writeCrate(load, { ...label, by: me(), opens: label.opens === 'all' ? 'all' : opened(label.opens.filter(({ key }) => key !== getIdentityPub()), label.by) });
  noteMetalJob(id, { by: me(), at: now, part, load });
}

/** Put in the blocks that they have in their paws, as many as it takes. With the last of them they are at work on it. */
export async function putBlocks(id: string, now = Date.now()): Promise<NotCut | null> {
  return inTurn((): NotCut | null => {
    const why = whyNot(id);
    if (why) return why;
    const [hand, part] = [blocksInPaws(), partFor(id)!];
    const lacks = lacksOf(id, part);
    if (!lacks) return 'blocks';
    if (hand?.kind !== lacks.kind) return 'none';
    if (lacks.units < 1) return 'enough';
    const units = Math.min(hand.units, lacks.units);
    const some = metal({ kind: hand.kind, units });
    const legs = outOfCrates([crateOf(hand.crate)!], some);
    if (!legs) return 'none';
    if (!putInto(id, some, () => { if (units === lacks.units) begin(id, part, now); }, now, legs)) return 'unsaved';
    takeBlocks(hand.crate, hand.units - units, hand.kind);
    return null;
  });
}

/** May the player begin with the blocks that are in there, or put them down? */
export const mayCut = (id: string, editsRoom: boolean): boolean => labelOf(id) !== undefined && mayTakeOut(id, editsRoom);

/** Begin with what is in there. */
export async function startCutting(id: string, editsRoom: boolean, now = Date.now()): Promise<NotCut | null> {
  return inTurn((): NotCut | null => {
    const why = whyNot(id);
    if (why) return why;
    const part = partFor(id)!;
    if (lacksOf(id, part)?.units !== 0) return 'lacks';
    if (!mayCut(id, editsRoom)) return 'shut';
    begin(id, part, now);
    return null;
  });
}
/** Put the blocks that are in there down beside it, in a crate. Why it can't be, in words, or null. */
export const blocksDown = (id: string, find: FindSpot): string | null => (metalJobAt(id) ? null : putLoadDown(id, find));

/** What is made at this machine, if it is the player's to go on with. */
export function ownMetal(id: string): OnMetal | null {
  const on = metalAt(id);
  return on?.job.by.key === getIdentityPub() ? on : null;
}
/** 📈 How much of a slip gets into the metal, as good as they are at it here (machining.ts). */
export const slipHere = (): number => slipOf(skillLevel('metalwork'), toolsHere());

/** At which machines somebody cut too deep, by when they began: then it is not one that they can do again without looking. */
const slipped = new Map<string, number>();
export const noteSlip = (id: string): void => {
  const on = ownMetal(id);
  if (on) slipped.set(id, on.job.at);
};

/** They lifted the tool: the metal is like that now. */
export function noteMetal(id: string, now: string): void {
  const on = ownMetal(id);
  if (on && on.stage.metal !== now) noteMetalStage(id, { ...on.stage, metal: now });
}

/** What was cut too deep is filled up with a copper pipe: the metal is like that then. Null once it is. */
export async function weldUp(id: string, now: string, editsRoom: () => boolean): Promise<NotCut | null> {
  return inTurn((): NotCut | null => {
    const on = ownMetal(id);
    if (!on) return 'gone';
    const { job, stage } = on;
    const copper = (n: number) => ({ ...noMaterials(), copper: n });
    const done = mendWith(`weld:${job.load}`, copper(1), materialsAt(editsRoom), (source) => {
      noteMetalStage(id, { ...stage, metal: now, pipes: stage.pipes + (source === 'room' ? 1 : 0) });
    }, copper(stage.pipes));
    return done === 'lacks' || done === 'unsaved' ? done : null;
  });
}

/** A step is done. With the last one it is what it was to be, and its crate is put down. */
export function stepDone(id: string, now: string, find: FindSpot): void {
  const on = ownMetal(id);
  if (!on || on.stage.step >= stepsOf(on.job.part)) return;
  const stage: MetalStage = { ...on.stage, step: on.stage.step + 1, metal: now };
  if (stage.step < stepsOf(on.job.part)) return noteMetalStage(id, stage);
  if (slipped.get(id) !== on.job.at) remember(on.job.part);
  finish(id, { job: on.job, stage }, find);
}

/** All of it at once: they have done one by hand before, without a slip. False if they never have. */
export function likeLastTime(id: string, find: FindSpot): boolean {
  const on = ownMetal(id);
  if (!on || !knowsBy(on.job.part)) return false;
  finish(id, { job: on.job, stage: { ...on.stage, step: stepsOf(on.job.part), metal: '' } }, find);
  return true;
}

function finish(id: string, { job, stage }: OnMetal, find: FindSpot): void {
  slipped.delete(id);
  atOnce(() => {
    noteMetalStage(id, stage);
    learn('metalwork', partInfo(job.part).pieces, partInfo(job.part).teaches);
    partOut(id, job, find);
  });
}

/** Put its crate down, with the part in it. Why it can't be yet, or null. */
function partOut(id: string, job: MetalJob, find: FindSpot): string | null {
  const over = (): void => noteMetalJob(id, null);
  // (Somebody who was out of touch had put it down already.)
  if (loadOf(id) !== job.load || crateOf(job.load)?.stands) {
    over();
    return null;
  }
  const { part, of, takes, gives } = partInfo(job.part);
  const why = putLoadDown(id, find, () => {
    // (Counted as by the machine itself, so that it is once, however many games write it down.)
    noteCrateCount(job.load, 'cut', { in: { ...noOre(), [part]: gives }, out: metal({ kind: of, units: takes }) });
    over();
  });
  if (!why) void putTogether(job.load);
  return why;
}

/** May the player call it off? Whose it is, and who may edit the room. */
export const mayCallOffMetal = ({ by }: Pick<MetalJob, 'by'>, editsRoom: boolean): boolean => by.key === getIdentityPub() || editsRoom;

/** Call it off: the blocks are whole again, in their crate. (Where there is no floor for that, it is one that was put away: they get it from
 *  the PACK page of their phone.) */
export function callOffMetal(id: string, find: FindSpot): void {
  const job = roomStateHere() ? metalJobAt(id) : null;
  if (!job) return;
  slipped.delete(id);
  const over = (): void => noteMetalJob(id, null);
  if (loadOf(id) !== job.load) return over();
  if (putLoadDown(id, find, over)) atOnce(() => {
    nextLoad(id);
    over();
  });
}

/** Why the crate of what is done can't be put down yet, by the machine. */
let blocked: ReadonlyMap<string, string> = new Map();
export const metalBlocked = (id: string): string | null => blocked.get(id) ?? null;

/** Put down what is done, and what was in a machine that is gone, once a second (main.ts). `find`: free floor beside a machine. */
export function tendMachining(find: (id: string) => FindSpot): void {
  if (!roomStateHere() || buildRoomId() === '') return;
  const why = new Map<string, string>();
  for (const id of metalAtWork()) {
    const { job, stage } = metalAt(id)!;
    if (!metalMachine(id) || loadOf(id) !== job.load) callOffMetal(id, find(id));
    else if (stage.step >= stepsOf(job.part)) {
      const not = partOut(id, job, find(id));
      if (not) why.set(id, not);
    }
  }
  blocked = why;
}

// ── What they can do again without looking ───────────────────────────────────

const KEY = 'ssf-metalwork';
/** The parts that the player has made by hand without a slip, in this browser. */
function known(): MetalPart[] {
  try {
    const had: unknown = JSON.parse(storageOf(getIdentityPub()).getItem(KEY) ?? '[]');
    return Array.isArray(had) ? had.filter(isMetalPart) : [];
  } catch {
    return [];
  }
}
export const knowsBy = (part: MetalPart): boolean => known().includes(part);
function remember(part: MetalPart): void {
  if (knowsBy(part)) return;
  try {
    storageOf(getIdentityPub()).setItem(KEY, JSON.stringify([...known(), part]));
  } catch { /* they do it by hand again */ }
}
