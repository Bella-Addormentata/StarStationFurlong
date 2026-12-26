/**
 * 🗄️ A rack for machines in words (racks.ts, stationMachines.ts): what its panel says
 * (machineRackUI.ts), slot by slot; what there is to put in; and what one of the machines does.
 *
 * Pure: strings in, HTML out. Pinned by machineRackPanel.test.ts.
 */

import { cargo } from './arms';
import type { Held } from './arms';
import { notDownWords, placeName, staysWords, withThem } from './armsBar';
import type { NotDown, Stays } from './armsHere';
import type { FurnitureKind } from './furniture';
import { FUEL_CELL_W } from './hydrogen';
import { PANEL_BAD, panelButton, panelChip, panelChips, panelLine, panelTitle } from './machinePanel';
import { POWER_USE, kw } from './power';
import { BAYS, placesOf } from './racks';
import { JOBS, PLAYERS_A_SLOT, SIZES, machineFor, machineName, machineOf } from './stationMachines';
import type { Machine, MachineJob } from './stationMachines';

/** What it shows: its slots, what can go in, or one of the machines in it, by its id. */
export type MachineRackPage = 'slots' | 'add' | { of: string };

export interface MachineIn {
  id: string;
  kind: FurnitureKind;
}

export interface MachineRackState {
  page: MachineRackPage;
  /** What stands in it, by the lowest slot, that on top of it too. */
  has: ReadonlyMap<number, MachineIn>;
  /** The lowest slots from which there is room for one of this kind. */
  free(kind: FurnitureKind): readonly number[];
  /** What the player has with them, why it can't go in, if so, and what the button for it carries
   *  (armsHere.ts quoteFor). */
  held: Held | null;
  why: NotDown | null;
  quote: string;
  /** May they edit the room? They put new ones in, and what stands on the floor of the room. */
  edits: boolean;
  onFloor: readonly MachineIn[];
  /** Why they can't pick up the machine that the page is about, or null. */
  stays: Stays | null;
  /** How the station's air and power are, in HTML. */
  station: string;
  /** Why nothing came of the last button, if so. */
  refused: string;
}

const HEADS: Readonly<Record<MachineJob, string>> = {
  oxygen: '🫧 ELECTROLYSIS: OXYGEN', scrubs: '🌀 AIR SCRUBBER: CARBON OUT', power: '🔋 FUEL CELL: POWER OF HYDROGEN',
};

/** The slots that one like this takes from there up, in words… */
export function slotsName(no: number, kind: FurnitureKind): string {
  return no >= BAYS.length ? 'ON TOP' : placeName(no, kind).toUpperCase();
}

/** …and what it does. */
export function machineDoes({ job, slots, kind }: Machine): string {
  const players = slots * PLAYERS_A_SLOT;
  const uses = `It uses ${POWER_USE[kind].toLocaleString('en-US')} W, and more for the players it is needed for`;
  return {
    oxygen: `Makes oxygen for ${players} players, with a scrubber to go with it. ${uses}. With power to spare it keeps hydrogen for fuel cells.`,
    scrubs: `Takes the carbon out of the air for ${players} players, with an electrolysis machine to go with it. ${uses}.`,
    power: `Makes up to ${kw(slots * FUEL_CELL_W)} out of the station’s hydrogen while power is short.`,
  }[job];
}

const inShort = ({ job, slots }: Machine): string => ({
  oxygen: `oxygen for ${slots * PLAYERS_A_SLOT}`, scrubs: `carbon of ${slots * PLAYERS_A_SLOT}`, power: `up to ${kw(slots * FUEL_CELL_W)}`,
}[job]);

const row = (name: string, says: string, chip = ''): string => `<div style="display:flex; align-items:center; gap:10px; min-height:36px; font-size:11px; line-height:1.5;">
  <span style="flex:none; width:52px; color:#F0C060; font-weight:800;">${name}</span><span style="flex:1; min-width:0; overflow-wrap:anywhere; color:#b8a57a;">${says}</span>${chip}</div>`;

const nameOf = (kind: string): string => machineName(machineOf(kind)!).toUpperCase();

function slotsPart({ has, free, held, why, quote, edits, station }: MachineRackState): string {
  const what = cargo(held);
  const goesIn = what && machineOf(what.kind) ? what.kind : null;
  const fits = goesIn && !why ? free(goesIn) : [];
  const full = ([no, { id, kind }]: [number, MachineIn]): string => row(slotsName(no, kind), `${nameOf(kind)}<br>${inShort(machineOf(kind)!)}`, panelChip('MORE', `of:${id}`));
  const taken = new Set([...has].flatMap(([no, { kind }]) => Array.from({ length: placesOf(kind) }, (_, i) => no + i)));
  const rows = BAYS.filter((no) => !taken.has(no)).map((no): [number, string] => (
    [no, row(`SLOT ${no + 1}`, 'free', fits.includes(no) ? panelChip(placesOf(goesIn!) > 1 ? `PUT IT IN ${slotsName(no, goesIn!)}` : 'PUT IT HERE', `put:${no}:${quote}`, undefined, '#2fe6a0') : '')]));
  // (As they are one over the other.)
  const all = [...rows, ...[...has].map((one): [number, string] => [one[0], full(one)])].sort(([a], [b]) => b - a).map(([, html]) => html);
  return [
    panelLine('A small machine takes one of its four slots, a medium one two, and a full-size one all of them.'),
    goesIn && held ? panelLine(withThem(held)) + (why ? panelLine(notDownWords(why), PANEL_BAD) : fits.length === 0 ? panelLine('There is no room for that in this rack.', PANEL_BAD) : '') : '',
    ...all,
    edits ? (rows.length > 0 ? panelButton('ADD A MACHINE', 'page:add') : '') : panelLine('Only who may edit this room puts machines in, or takes them out.'),
    station,
  ].join('');
}

function addPart({ free, onFloor, edits }: MachineRackState): string {
  if (!edits) return panelLine('Only who may edit this room puts machines in, or takes them out.');
  const fits = onFloor.filter(({ kind }) => free(kind).length > 0);
  return [
    // (Three beside each other: what a size does, and where it goes.)
    ...JOBS.map((job) => panelLine(`<b style="color:#F0C060;">${HEADS[job]}</b>`) + `<div style="display:grid; grid-template-columns:repeat(3, 1fr); gap:6px;">${SIZES.flatMap((size) => {
      const machine = machineFor(job, size);
      const [no] = free(machine.kind);
      const does = job === 'power' ? kw(machine.slots * FUEL_CELL_W) : `for ${machine.slots * PLAYERS_A_SLOT}`;
      return no === undefined ? [] : [panelChip(`${size.toUpperCase()}<br><span style="font-weight:400; font-size:10px; white-space:nowrap;">${does}<br>${slotsName(no, machine.kind).toLowerCase().replace(' to ', '–')}</span>`, `new:${machine.kind}:${no}`)];
    }).join('')}</div>`),
    ...(fits.length > 0 ? [panelLine('<b style="color:#F0C060;">FROM THE FLOOR OF THIS ROOM</b>'), ...fits.map(({ id, kind }) => {
      const [no] = free(kind);
      return row(slotsName(no, kind), nameOf(kind), panelChip('PUT IT IN', `move:${no}:${id}`));
    })] : []),
    panelButton('BACK', 'page:slots'),
  ].join('');
}

function machinePart({ stays, edits }: MachineRackState, no: number, { id, kind }: MachineIn): string {
  const machine = machineOf(kind)!;
  return [
    panelLine(`<b style="color:#F0C060;">${nameOf(kind)}</b> · ${slotsName(no, kind)}`),
    panelLine(machineDoes(machine)),
    machine.job === 'oxygen' ? panelButton('MAKE FUEL OF ICE', `go:${id}`) : '',
    stays === null ? panelButton('TAKE IT OUT', `take:${id}`) : edits ? panelLine(staysWords(stays)) : '',
    edits ? panelChips([panelChip('SET IT ON THE FLOOR', `down:${id}`), panelChip('PUT IT AWAY', `away:${id}`)]) : '',
    panelButton('BACK', 'page:slots'),
  ].join('');
}

export function machineRackHtml(state: MachineRackState): string {
  const { page, has, refused } = state;
  const about = typeof page === 'object' ? [...has].find(([, { id }]) => id === page.of) : undefined;
  return [
    panelTitle('🗄️ MACHINE RACK'),
    about ? machinePart(state, ...about) : page === 'add' ? addPart(state) : slotsPart(state),
    refused ? panelLine(refused, PANEL_BAD) : '',
  ].join('');
}
