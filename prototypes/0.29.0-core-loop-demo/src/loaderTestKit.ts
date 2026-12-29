/** Two rooms for the tests of the loader robots: a station's module with a gate, and a ferry. */

import * as Y from 'yjs';
import type { CargoStop } from './cargoOrders';
import type { Cargo } from './cargo';
import type { CrateLabel, Place } from './crates';
import { cratesIn } from './cratesDoc';
import { layoutIn } from './furnitureDoc';
import type { LoaderView, Side } from './loaderDoc';
import { noOre, oreTotal } from './ore';

export const T0 = 1_800_000_000_000;
export const [ANN, BO, CAPTAIN] = ['ann', 'bo', 'captain'].map((key) => ({ key, name: key.toUpperCase() }));
export const SHIP_WHO = { key: 'ship-1', name: 'FERRY 1' };
export const isIn = ({ berth }: CargoStop, { room }: Place): boolean => berth?.roomId === room;
export const stop = (roomId: string, orders: Partial<CargoStop> = {}): CargoStop => ({ berth: { roomId }, ...orders });
export const iron = (n: number): Cargo => ({ ...noOre(), iron: n });

export const label = (room?: string, more: Partial<CrateLabel> = {}): CrateLabel => ({
  by: ANN, at: T0 - 9000, opens: [], ...(room && { to: { station: `st-${room}`, room, name: room.toUpperCase(), at: T0 - 5000 } }), ...more,
});

/** A crate that a player put down here, on the floor or in a bay. */
export function addCrate({ doc }: Side, id: string, says: CrateLabel, ore: Cargo, bay?: string): void {
  doc.transact(() => {
    doc.getMap('crates').set(`crate:${id}`, says);
    doc.getMap('crates').set(`pack:${id}:annpack`, { in: ore, out: noOre(), by: says.by.key });
    doc.getMap('furniture').set(id, { kind: 'cargo-crate', x: 2, z: 2, rot: 0, movable: true, ...(bay && { bay }) });
    doc.getMap('moves').set(id, `annpack:1:${doc.clientID}`);
  });
}
/** Somebody picks one up, by hand. */
export function pickUp({ doc }: Side, id: string, pack: string, n: number): Cargo {
  const { ore } = cratesIn(doc).find((one) => one.id === id)!;
  doc.transact(() => {
    doc.getMap('furniture').set(id, null);
    doc.getMap('furniture').delete(id);
    const was = (doc.getMap('crates').get(`pack:${id}:${pack}`) as { in: Cargo; out: Cargo } | undefined) ?? { in: noOre(), out: noOre() };
    doc.getMap('crates').set(`pack:${id}:${pack}`, { ...was, out: { ...was.out, iron: was.out.iron + ore.iron }, by: pack });
    doc.getMap('moves').set(id, `${pack}:${n}:${doc.clientID}`);
  });
  return ore;
}

export function addRack({ doc }: Side, id: string, out = false, x = 0): void {
  doc.getMap('furniture').set(id, { kind: 'cargo-rack', x, z: -4, rot: 0, movable: true });
  if (out) doc.getMap('racks').set(`out:${id}`, true);
}

/** A station's module with a rack, and a ferry of the usual size with one. */
export function rooms(): { here: Side; ship: LoaderView['ship'] } {
  const [here, ship] = [{ room: 'port', doc: new Y.Doc() }, { room: 'ferry', doc: new Y.Doc(), who: SHIP_WHO }];
  addRack(here, 'rack-1');
  addRack(ship, 'rack-s');
  for (const { doc } of [here, ship]) {
    doc.getMap('roomInfo').set('owner', 'p-captain');
    doc.getMap('players').set('p-captain', { name: CAPTAIN.name, keyB64: CAPTAIN.key });
  }
  return { here, ship };
}

export const view = (of: { here: Side; ship: LoaderView['ship'] }, more: Partial<LoaderView> = {}): LoaderView => ({
  ...of, stay: { name: '1:0', stop: stop('port') }, next: [stop('mine')], isIn, robots: 1, before: [], now: T0, ...more,
});

/** What stands in a room: each crate, the units in it, and its bay. */
export const standing = ({ doc }: Side): Array<[units: number, to: string | undefined, bay: string | undefined]> => {
  const layout = layoutIn(doc);
  return cratesIn(doc).filter(({ id, stands }) => stands && id.startsWith('crate-')).map(({ id, ore, label: { to, came } }) => [oreTotal(ore), came ? `${to?.room} (${came.name})` : to?.room, layout.get(id)?.bay]);
};
