// Two ferries that meet at a hub (loaderRandom.test.ts has one), with three computers that all keep
// both gates and lose touch with a room now and then: a crate goes on with the next ferry as soon as
// one of them has seen it come off the first, whatever the others know of that by then.

import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import type { CargoOrders } from './cargoOrders';
import { cratesIn } from './cratesDoc';
import { haulsIn, loaderLook } from './loaderDoc';
import { T0, addCrate, addRack, iron, isIn, label, stop } from './loaderTestKit';
import { oreTotal } from './ore';

/** Numbers in [0, 1) that a seed gives, the same each time. */
function draws(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), s | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

/** Whoever hears nothing of a room for so long does nothing there (gateKeeper.ts GATE_ACK_MS), s. */
const DEAF = 6;
/** A ferry stays for so long, and flies for so long to its other stop, s. */
const [STAY, WAY] = [60, 30];
const FERRIES: Readonly<Record<string, ReadonlyArray<readonly [room: string, orders: CargoOrders]>>> = {
  one: [['mine', {}], ['hub', { unload: 'pass', load: 'none' }]], two: [['hub', {}], ['home', { unload: 'all', load: 'none' }]],
};
const ROOMS = ['mine', 'hub', 'home', 'one', 'two'];
const CRATES = 6;

/** One room as one computer has it: what it wrote and nobody else has yet, and how much of what all
 *  wrote it has. It hears nothing until then, and heard something last at, s. */
interface Copy { doc: Y.Doc; mine: Uint8Array[]; has: number; deaf: number; since: number }

class Hub {
  readonly pick: (n: number) => number;
  readonly rooms = new Map(ROOMS.map((room) => [room, new Y.Doc()]));
  readonly said = new Map<string, Uint8Array[]>();
  readonly all: Array<{ copies: Map<string, Copy>; off: number }>;
  had = 0;
  now = 0;

  constructor(seed: number) {
    const draw = draws(seed);
    this.pick = (n) => Math.floor(draw() * n);
    [...this.rooms].forEach(([room, doc], i) => {
      doc.clientID = 1000 + i;
      addRack({ room, doc }, 'rack-in');
      if (!(room in FERRIES)) addRack({ room, doc }, 'rack-out', true, 4);
    });
    for (let i = 0; i < CRATES; i++) {
      const units = 30 + this.pick(21);
      addCrate({ room: 'mine', doc: this.rooms.get('mine')! }, `crate-${i}`, label(this.pick(2) ? 'home' : undefined, { at: T0 + i }), iron(units), `rack-out:${i}`);
      this.had += units;
    }
    this.all = [0, 1, 2].map((i) => ({
      off: this.pick(3000) - 1500,
      copies: new Map([...this.rooms].map(([room, from]) => {
        const copy: Copy = { doc: new Y.Doc(), mine: [], has: 0, deaf: 0, since: 0 };
        copy.doc.clientID = 1 + this.pick(1000) * 3 + i;
        Y.applyUpdate(copy.doc, Y.encodeStateAsUpdate(from), 'others');
        copy.doc.on('update', (update: Uint8Array, by: unknown) => { if (by !== 'others') copy.mine.push(update); });
        return [room, copy];
      })),
    }));
    for (const [room, doc] of this.rooms) {
      const said: Uint8Array[] = [];
      this.said.set(room, said);
      doc.on('update', (update: Uint8Array) => { said.push(update); });
    }
  }

  /** A computer hears of all that the others wrote, and they of what it did. */
  sync(copies: Map<string, Copy>): void {
    for (const [room, copy] of copies) {
      if (this.now < copy.deaf) continue;
      copy.since = this.now;
      const said = this.said.get(room)!;
      for (const update of copy.mine.splice(0)) Y.applyUpdate(this.rooms.get(room)!, update);
      for (; copy.has < said.length; copy.has++) Y.applyUpdate(copy.doc, said[copy.has], 'others');
    }
  }

  /** So many seconds, in which some of them do what they see that there is to do, or all of them once
   *  nobody loses touch any more. */
  run(secs: number, calm = false): void {
    if (calm) for (const { copies } of this.all) for (const copy of copies.values()) copy.deaf = 0;
    for (const end = this.now + secs; this.now < end; this.now++) {
      const [round, at] = [Math.floor(this.now / (STAY + WAY)), this.now % (STAY + WAY)];
      for (const { copies, off } of this.all) {
        if (!calm && this.pick(60) === 0) copies.get(ROOMS[this.pick(ROOMS.length)])!.deaf = this.now + 1 + this.pick(this.pick(4) === 0 ? 60 : 5);
        if (calm || this.pick(3) > 0) this.sync(copies);
        const hears = (room: string): boolean => this.now - copies.get(room)!.since <= DEAF;
        for (const [ship, stops] of Object.entries(FERRIES)) {
          // (They are both at the hub in every other round.)
          const [[room, orders], [other, more]] = [stops[(round + Number(ship === 'two')) % 2], stops[(round + 1 + Number(ship === 'two')) % 2]];
          if (at >= STAY || (!calm && this.pick(4) === 0) || !hears(ship) || !hears(room)) continue;
          loaderLook({
            here: { room, doc: copies.get(room)!.doc }, ship: { room: ship, doc: copies.get(ship)!.doc, who: { key: ship, name: ship } },
            stay: { name: `1:${round}`, stop: stop(room, orders) }, next: [stop(other, more)], isIn, robots: at < STAY - 20 ? 2 : 0, before: [], now: T0 + this.now * 1000 + off,
          }).step?.write();
          if (calm) this.sync(copies);
        }
      }
    }
  }

  crates = () => [...this.rooms.values()].flatMap((doc) => cratesIn(doc).filter(({ id }) => id.startsWith('crate-')));
}

describe('two ferries at a hub, and computers that lose touch', () => {
  // (In the first of these, two of them once lost one: one had it taken up again just as the other gave
  // that up.)
  it.each([1024, 1, 2])('make two of no crate, and lose none (%i)', (seed) => {
    const hub = new Hub(seed);
    hub.run(8 * (STAY + WAY));
    hub.run(6 * (STAY + WAY), true);
    const [there, gone] = [true, false].map((is) => hub.crates().filter(({ stands }) => stands === is));
    expect([there.length, there.reduce((sum, { ore }) => sum + oreTotal(ore), 0)]).toEqual([CRATES, hub.had]);
    // Nor is there anything left in one that is gone, for its owner to have a second time.
    expect(gone.filter(({ ore }) => oreTotal(ore) > 0)).toEqual([]);
    for (const doc of hub.rooms.values()) expect(haulsIn(doc).filter(({ over }) => !over)).toEqual([]);
  }, 30_000);
});
