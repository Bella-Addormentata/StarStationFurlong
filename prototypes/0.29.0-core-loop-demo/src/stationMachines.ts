/**
 * 🗄️ The machines that keep a station going, for its air (air.ts) and its power (hydrogen.ts), in
 * three sizes: small, medium and full.
 *
 * Dorkmo's ask (2026-12-26): "could we make a server rack style system to house systems like the
 * life support machines? different sized machines could take up different amounts of the rack? a
 * small, medium and full rack sizes?" So a machine rack has four slots (racks.ts): a small
 * machine takes one of them, a medium one two, and a full one all four. What a machine does, and
 * what it takes for that, goes by its slots, so a rack full of small ones comes to the same as
 * one with a full one in it. All of them work on the floor as well.
 *
 * The medium ones are those that there were before there were racks.
 *
 * Pure: no imports but types. Pinned by stationMachines.test.ts.
 */

import type { FurnitureKind } from './furniture';

/** What it is for: oxygen (and hydrogen, and fuel) out of water, the carbon out of the air, or
 *  power out of hydrogen. */
export type MachineJob = 'oxygen' | 'scrubs' | 'power';
export type MachineSize = 'small' | 'medium' | 'full';

export const JOBS: readonly MachineJob[] = ['oxygen', 'scrubs', 'power'];
export const SIZES: readonly MachineSize[] = ['small', 'medium', 'full'];

/** So many slots of a rack one of each size takes. */
const SLOTS: Readonly<Record<MachineSize, number>> = { small: 1, medium: 2, full: 4 };

const KINDS: Readonly<Record<MachineJob, Readonly<Record<MachineSize, FurnitureKind>>>> = {
  oxygen: { small: 'electrolysis-small', medium: 'electrolysis-machine', full: 'electrolysis-full' },
  scrubs: { small: 'scrubber-small', medium: 'air-scrubber', full: 'scrubber-full' },
  power: { small: 'fuel-cell-small', medium: 'fuel-cell', full: 'fuel-cell-full' },
};

/** For how many players an electrolysis machine makes oxygen for each slot that it takes, or a
 *  scrubber takes the carbon out. (What there is to say of hydrogen is in hydrogen.ts.) */
export const PLAYERS_A_SLOT = 2;

export interface Machine {
  kind: FurnitureKind;
  job: MachineJob;
  size: MachineSize;
  slots: number;
}

export const machineFor = (job: MachineJob, size: MachineSize): Machine => ({ kind: KINDS[job][size], job, size, slots: SLOTS[size] });

const MACHINES: ReadonlyMap<string, Machine> = new Map(JOBS.flatMap((job) => SIZES.map((size) => {
  const machine = machineFor(job, size);
  return [machine.kind, machine] as const;
})));

/** What machine this is, or undefined for any other piece. (`kind` may be out of a record that
 *  somebody else wrote.) */
export const machineOf = (kind: string): Machine | undefined => MACHINES.get(kind);

const NAMES: Readonly<Record<MachineJob, string>> = { oxygen: 'electrolysis machine', scrubs: 'air scrubber', power: 'fuel cell' };

/** What players read: a medium one is called what they all were before. */
export const machineName = ({ job, size }: Pick<Machine, 'job' | 'size'>): string => ({ small: 'small ', medium: '', full: 'full-size ' }[size] + NAMES[job]);

/** How many slots there are together of the machines for this job among these. */
export const slotsFor = (job: MachineJob, kinds: readonly string[]): number =>
  kinds.reduce((sum, kind) => sum + (machineOf(kind)?.job === job ? machineOf(kind)!.slots : 0), 0);
