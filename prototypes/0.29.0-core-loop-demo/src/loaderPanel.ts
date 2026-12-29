/**
 * 🤖📦 What a loader robot's console says (loaderHere.ts): at which gates it works, what it is at,
 * and what it still needs for that. And a rack that is marked OUT, to who may mark it.
 *
 * Pure: pinned by loaderPanel.test.ts.
 */

import { escapeHtml as esc } from './htmlEscape';
import { line } from './moduleBuildPanel';
import type { Load } from './loaderDoc';

/** A ferry that is docked here, by its name on the departures board, and what is noted of it. */
export interface LoadingFerry {
  name: string;
  gate?: number;
  load: Load | null;
}

export interface LoaderConsole {
  parked: boolean;
  /** The gates with AUTO-DOCK FERRIES, and how many docks there are at all. */
  gates: readonly number[];
  docks: number;
  /** The racks in this module, and how many of them are marked OUT. */
  racks: number;
  out: number;
  ferries: readonly LoadingFerry[];
}

const WAITS = '#ffb300';
const STOPPED = '#ff8a50';

const gateWords = (gates: readonly number[]): string => `gate${gates.length > 1 ? 's' : ''} ${gates.length > 1 ? `${gates.slice(0, -1).join(', ')} and ${gates.at(-1)}` : gates[0]}`;

function ferryLine({ name, gate, load }: LoadingFerry): string {
  const at = `${esc(name)}${gate !== undefined ? ` at gate ${gate}` : ''}`;
  if (!load) return line(`📦 ${at}: nothing to load or unload.`);
  const has = `📦 ${at} has ${load.units} of ${load.limit} units aboard${load.full ? ', and takes no more' : ''}.`;
  if (load.lacks === 'here') return line(`${has} There are crates to come off, and no free bay for them in a rack here.`, WAITS);
  if (load.lacks === 'aboard') return line(`${has} There is no cargo rack aboard to put crates in.`, WAITS);
  return line(has);
}

export function loaderConsoleHtml({ parked, gates, docks, racks, out, ferries }: LoaderConsole): string {
  if (parked) return line('⏸ This robot is parked: ▶ START puts it back to work.', STOPPED);
  const needs = [
    gates.length > 0 ? '' : docks > 0
      ? 'It loads ferries at a gate with AUTO-DOCK FERRIES: turn that on at the panel of the dock’s door.'
      : 'It loads ferries, and there is no dock on this module for one.',
    racks > 0 ? '' : 'It sets crates down in cargo racks, and there is none in this module.',
  ].filter(Boolean);
  if (needs.length > 0) return needs.map((one) => line(`📦 ${one}`, WAITS)).join('');
  return [
    ...(ferries.length > 0 ? ferries.map(ferryLine) : [line(`📦 It waits for a ferry at ${gateWords(gates)}. It goes on while you are away.`)]),
    line(`It loads crates that are sent to one of the ferry’s stops. Where a later stop has UNLOAD EVERYTHING or PASS ON, it also loads what stands in a rack marked OUT (${out} of ${racks} here; the mark is on the RULES page of a rack). What it does at each stop is set in the ferry’s ROUTE, at its helm. It never opens a crate.`),
  ].join('');
}
