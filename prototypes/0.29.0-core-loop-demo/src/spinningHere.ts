/**
 * 🧵 The SPINNING MACHINES in this room (spinning.ts), and what players do at them (Dorkmo, 2026-12-31: "that is where we
 * would insert the raw materials to make the yarn").
 *
 * Whoever is there puts raw materials in out of their pack, several of them together if they like, and opens the valves for
 * CO₂ and hydrogen: those come out of the station's tanks as it begins. The rest stays in the machine's own crate
 * (loadsHere.ts), which has yarn in it instead as soon as that is spun, however many games write that down. The yarn stays
 * in there until one of those who put something in takes it.
 *
 * Pinned by spinningHere.test.ts.
 */

import { co2Here, takeCo2 } from './co2Here';
import { mayOpen } from './crates';
import { atOnce, crateOf, noteCrateCount, writeCrate } from './cratesDoc';
import { inTurn, me, type FindSpot } from './cratesHere';
import { roomStateHere } from './croupier';
import { readAllFurniture } from './furnitureDoc';
import { hydrogenHere, takeHydrogen } from './hydrogenHere';
import { getIdentityPub } from './keypair';
import { loadOf, noteLoaded } from './loadsDoc';
import { inMachine } from './loads';
import { labelOf, mayTakeOut, putInto, putLoadDown, takeOut } from './loadsHere';
import { buildRoomId } from './moduleBuildDoc';
import { noOre, oreTotal, type OreCount } from './ore';
import { packRoom, readPack } from './orePack';
import { spinnerState, type SpinnerState } from './spinnerState';
import { isReady, isSpun, solidsOf, type Spin } from './spinning';
import { gasAt, lastSpin, noteGas, noteNeeds, noteSpin, noteSpun, spinAt, spins } from './spinningDoc';
import { takeInPaws } from './spoolHere';
import { GASES, HYDROGEN_WH, STUFFS, fitsIn, has, isGas, spun, yarnName, type Gas, type Mix, type Stuff } from './yarn';
import { noteFound } from './yarnsFound';

/** Why nothing goes in or out, or it doesn't begin: the room is still on its way, the machine is gone, or at work, there is yarn
 *  in it, no more of it fits in, or the player has none of it, there is too little gas in the station's tanks, what is in it is
 *  not theirs, their pack is full, or can't be kept, or there is something missing. */
export type NotSpun = 'coming' | 'gone' | 'busy' | 'yarn' | 'enough' | 'none' | 'gas' | 'shut' | 'full' | 'unsaved' | 'lacks';

const isMachine = (id: string): boolean => readAllFurniture().get(id)?.kind === 'spinning-machine';
function whyNot(machine: string, { run, made }: Pick<SpinnerState, 'run' | 'made'>): 'coming' | 'gone' | 'busy' | 'yarn' | null {
  return buildRoomId() === '' || !roomStateHere() ? 'coming' : !isMachine(machine) ? 'gone' : run ? 'busy' : made ? 'yarn' : null;
}

/** How many measures of a gas there are in the station's tanks. */
export const gasHere = (gas: Gas): number => (gas === 'co2' ? co2Here() ?? 0 : Math.floor((hydrogenHere() ?? 0) / HYDROGEN_WH + 1e-9));
/** How much more of a thing there is for a machine with this mix in it: in the pack, or in those tanks. (The gas in it is
 *  in the tanks until it spins.) */
export const stuffHere = (stuff: Stuff, mix: Mix, pack: Readonly<OreCount> = readPack()): number => (isGas(stuff) ? Math.max(0, gasHere(stuff) - has(mix, stuff)) : pack[stuff]);

/** Put a recipe on its screen, or none: anybody may. */
export function chooseRecipe(machine: string, needs: Mix | null): NotSpun | null {
  const why = whyNot(machine, spinnerState(machine));
  if (!why) noteNeeds(machine, needs);
  return why;
}

/** Put so much of that in, or as much of it as fits, out of the pack, or open its valve. */
export async function putStuff(machine: string, stuff: Stuff, units: number): Promise<NotSpun | null> {
  return inTurn((): NotSpun | null => {
    const state = spinnerState(machine);
    const why = whyNot(machine, state);
    if (why) return why;
    const fits = Math.min(units, fitsIn(state.mix, stuff, state.needs));
    if (fits < 1) return 'enough';
    return put(machine, { [stuff]: Math.min(fits, stuffHere(stuff, state.mix)) });
  });
}
/** Put in all that its recipe still needs, as far as the player has it. */
export async function putAllIn(machine: string): Promise<NotSpun | null> {
  return inTurn((): NotSpun | null => {
    const state = spinnerState(machine);
    const why = whyNot(machine, state);
    if (why) return why;
    return put(machine, Object.fromEntries(STUFFS.map(({ stuff }) => [stuff, state.needs ? Math.min(fitsIn(state.mix, stuff, state.needs), stuffHere(stuff, state.mix)) : 0])));
  });
}
function put(machine: string, more: Mix): NotSpun | null {
  const goes = Object.fromEntries(Object.entries(more).filter(([, n]) => n > 0)) as Mix;
  const kinds = Object.keys(more) as Stuff[];
  if (Object.keys(goes).length === 0) return kinds.length === 1 && isGas(kinds[0]) ? 'gas' : 'none';
  const gas = gasAt(machine);
  const valves = (): void => { for (const one of GASES) if (has(goes, one) > 0) noteGas(machine, one, gas[one] + has(goes, one)); };
  const goods = solidsOf(goes);
  if (oreTotal(goods) > 0) return putInto(machine, goods, valves) ? null : 'unsaved';
  valves();
  return null;
}

/** Take so much of that out again, into the pack, or close its valve. */
export async function takeStuff(machine: string, stuff: Stuff, units: number, editsRoom: boolean): Promise<NotSpun | null> {
  return inTurn((): NotSpun | null => {
    const state = spinnerState(machine);
    const why = whyNot(machine, state);
    if (why) return why;
    const n = Math.min(units, has(state.mix, stuff));
    if (n < 1) return 'none';
    if (isGas(stuff)) {
      noteGas(machine, stuff, has(state.mix, stuff) - n);
      return null;
    }
    if (!mayTakeOut(machine, editsRoom)) return 'shut';
    if (packRoom() < 1) return 'full';
    return takeOut(machine, { ...noOre(), [stuff]: Math.min(n, packRoom()) }) ? null : 'unsaved';
  });
}

/** May the player have it begin? Those who put something in, and who edits the room. (With nothing in it but gas everybody may.) */
export const mayStart = (machine: string, editsRoom: boolean): boolean => labelOf(machine) === undefined || oreTotal(inMachine(machine)) === 0 || mayTakeOut(machine, editsRoom);

/** Have it spin what is in it. Null once it is at it. */
export async function startSpinning(machine: string, editsRoom: boolean, now = Date.now()): Promise<NotSpun | null> {
  return inTurn((): NotSpun | null => {
    const state = spinnerState(machine);
    const { mix, needs } = state;
    const why = whyNot(machine, state);
    if (why) return why;
    if (!isReady(mix, needs)) return 'lacks';
    if (!mayStart(machine, editsRoom)) return 'shut';
    const gases = GASES.filter((gas) => has(mix, gas) > 0);
    if (gases.some((gas) => gasHere(gas) < has(mix, gas))) return 'gas';
    // (Somebody else on the station may take some of it in this very moment.)
    if (has(mix, 'co2') > 0 && !takeCo2(has(mix, 'co2'), now)) return 'gas';
    if (has(mix, 'hydrogen') > 0 && !takeHydrogen(has(mix, 'hydrogen') * HYDROGEN_WH, now)) return 'gas';
    atOnce(() => {
      const load = loadOf(machine);
      noteLoaded(machine);
      if (!crateOf(load)) writeCrate(load, { by: me(), at: now, opens: [] });
      noteSpin(machine, { by: me(), at: now, mix, load });
      for (const gas of GASES) noteGas(machine, gas, 0);
    });
    return null;
  });
}

/** Take the yarn out, as much as the pack has room for: the fox has it in its paws then. */
export async function takeYarn(machine: string, editsRoom: boolean): Promise<NotSpun | null> {
  return inTurn((): NotSpun | null => {
    const { made } = spinnerState(machine);
    if (!made) return 'none';
    if (!mayTakeOut(machine, editsRoom)) return 'shut';
    const units = Math.min(made.spools, packRoom());
    if (units < 1) return 'full';
    if (!takeOut(machine, { ...noOre(), [made.yarn]: units })) return 'unsaved';
    takeInPaws(made.yarn);
    return null;
  });
}
/** Put all that is in there down beside it, in a crate. Why it can't be, in words, or null. */
export const yarnDown = (machine: string, find: FindSpot): string | null => putLoadDown(machine, find);

/** 🆕 Yarns that the player found just now: whoever looks at the screen sees that it is one. */
const isNewFor = new Set<string>();
export const isNewYarn = (machine: string): boolean => isNewFor.has(lastSpin(machine)?.load ?? '');

/** What the player has in machines of this room, by its crate, while it is spun. */
let own: { room: string; all: ReadonlyMap<string, Spin> } = { room: '', all: new Map() };

/** What is spun is yarn, once a second (main.ts), and what is new of that for the player: each spool of theirs once. */
export function tendSpinning(now = Date.now()): string[] {
  const room = buildRoomId();
  if (!roomStateHere() || room === '') return [];
  for (const [machine, one] of spins()) {
    const made = spun(one.mix)!;
    if (isSpun(one, now)) atOnce(() => {
      // (Counted as by the machine itself, so that it is once, however many games write it down.)
      noteCrateCount(one.load, 'spun', { in: { ...noOre(), [made.yarn]: made.spools }, out: solidsOf(one.mix) });
      noteSpun(machine, one);
    });
  }
  const theirs = (load: string): boolean => {
    const label = crateOf(load)?.label;
    return label !== undefined && mayOpen(label, getIdentityPub());
  };
  // Everybody who put something in found it.
  for (const [machine, { kind }] of readAllFurniture()) {
    const last = kind === 'spinning-machine' && !spinAt(machine) ? lastSpin(machine) : null;
    if (last && last.load === loadOf(machine) && theirs(last.load) && noteFound(last.mix, now)) isNewFor.add(last.load);
  }
  const mine = new Map([...spins().values()].filter(({ load }) => theirs(load)).map((one) => [one.load, one]));
  const was = own.room === room ? own.all : new Map<string, Spin>();
  own = { room, all: mine };
  return [...was].filter(([load]) => !mine.has(load)).map(([load, { mix }]) => {
    const { yarn, spools } = spun(mix)!;
    return `🧵 ${spools} ${spools === 1 ? 'spool' : 'spools'} of ${yarnName(yarn)} ${spools === 1 ? 'is' : 'are'} spun${isNewFor.has(load) ? ', and you have a new recipe' : ''}. ${spools === 1 ? 'It is' : 'They are'} in the SPINNING MACHINE.`;
  });
}
