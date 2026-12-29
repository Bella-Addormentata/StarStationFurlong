import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import type { CargoOrders } from './cargoOrders';
import { cratesIn } from './cratesDoc';
import { haulsIn, loaderLook } from './loaderDoc';
import { CAPTAIN, SHIP_WHO, T0, addCrate, addRack, iron, isIn, label, pickUp, stop } from './loaderTestKit';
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

const ROOMS = ['port', 'mine', 'ferry'] as const;
type Room = (typeof ROOMS)[number];
/** The ferry is at the one for so long, then on its way to the other for as long again, s. */
const [STAY, WAY] = [90, 40];
/** Whoever hears nothing of a room for so long does nothing there (gateKeeper.ts GATE_ACK_MS). */
const DEAF = 6;

interface Computer {
  docs: Record<Room, Y.Doc>;
  /** How far off its clock is, ms. */
  off: number;
  /** Until when it hears nothing of a room, and nobody hears of it what it does there; and since when. */
  deaf: Record<Room, number>;
  since: Record<Room, number>;
}

/** A ferry between two stations for a quarter of an hour, and computers that all keep its gates. */
class Flights {
  readonly pick: (n: number) => number;
  readonly all: Computer[];
  readonly rooms = Object.fromEntries(ROOMS.map((room) => [room, new Y.Doc()])) as Record<Room, Y.Doc>;
  readonly orders: CargoOrders[];
  readonly had: number;
  /** What players took with them. */
  taken = 0;
  now = 0;

  constructor(seed: number, readonly people: boolean) {
    const draw = draws(seed);
    this.pick = (n) => Math.floor(draw() * n);
    for (const room of ROOMS) {
      const side = { room, doc: this.rooms[room] };
      side.doc.clientID = 1000 + ROOMS.indexOf(room);
      addRack(side, 'rack-1');
      if (room !== 'ferry') addRack(side, 'rack-out', true, 4);
      side.doc.getMap('roomInfo').set('owner', 'p');
      side.doc.getMap('players').set('p', { name: CAPTAIN.name, keyB64: CAPTAIN.key });
    }
    this.orders = [0, 1].map(() => ({ unload: (['here', 'all', 'pass', 'none'] as const)[this.pick(4)], load: (['waiting', 'full', 'none'] as const)[this.pick(3)] }));
    let had = 0;
    for (let i = 0; i < 6; i++) {
      const units = 5 + this.pick(40);
      const room = ROOMS[this.pick(2)];
      const to = [undefined, 'port', 'mine', 'mine', 'elsewhere'][this.pick(5)];
      addCrate({ room, doc: this.rooms[room] }, `crate-${i}`, label(to, { at: T0 + i, ...(this.pick(2) && { pays: iron(1 + this.pick(4)) }) }), iron(units), this.pick(2) ? `rack-${this.pick(2) ? '1' : 'out'}:${this.pick(4)}` : undefined);
      had += units;
    }
    this.had = had;
    this.all = [0, 1, 2].map((i) => {
      const docs = Object.fromEntries(ROOMS.map((room) => {
        const doc = new Y.Doc();
        doc.clientID = 1 + this.pick(1000) * 3 + i;
        Y.applyUpdate(doc, Y.encodeStateAsUpdate(this.rooms[room]));
        return [room, doc];
      })) as Record<Room, Y.Doc>;
      const none = () => ({ port: 0, mine: 0, ferry: 0 });
      return { docs, off: this.pick(3000) - 1500, deaf: none(), since: none() };
    });
  }

  /** What each computer hears of, and what is heard of it. */
  sync({ docs, deaf, since }: Computer): void {
    for (const room of ROOMS) {
      if (this.now < deaf[room]) continue;
      since[room] = this.now;
      Y.applyUpdate(this.rooms[room], Y.encodeStateAsUpdate(docs[room], Y.encodeStateVector(this.rooms[room])));
      Y.applyUpdate(docs[room], Y.encodeStateAsUpdate(this.rooms[room], Y.encodeStateVector(docs[room])));
    }
  }

  second(): void {
    const { now } = this;
    const round = now % (2 * (STAY + WAY));
    const [at, gone] = [Math.floor(round / (STAY + WAY)), (round % (STAY + WAY)) - STAY];
    const [port, other] = at === 0 ? ['port', 'mine'] as const : ['mine', 'port'] as const;
    for (const computer of this.all) {
      if (this.pick(40) === 0) computer.deaf[ROOMS[this.pick(3)]] = now + 1 + this.pick(this.pick(4) === 0 ? 60 : 5);
      if (this.pick(3) > 0) this.sync(computer);
      const { docs, off, since } = computer;
      if (this.pick(4) === 0 || now - since[port] > DEAF || now - since.ferry > DEAF) continue;
      const stay = gone < 0 ? { name: `1:${Math.floor(now / (STAY + WAY))}`, stop: stop(port, this.orders[at]) } : null;
      const { step } = loaderLook({
        here: { room: port, doc: docs[port] }, ship: { room: 'ferry', doc: docs.ferry, who: SHIP_WHO }, stay, isIn,
        next: [stop(other, this.orders[1 - at])], robots: gone < -20 ? 2 : 0, before: [], now: T0 + now * 1000 + off,
      });
      step?.write();
    }
    if (this.people && this.pick(25) === 0) {
      // Somebody who is in touch carries one off.
      const room = ROOMS[this.pick(3)];
      const crate = cratesIn(this.rooms[room]).filter(({ stands, id }) => stands && id.startsWith('crate-'))[0];
      if (crate) this.taken += oreTotal(pickUp({ room, doc: this.rooms[room] }, crate.id, 'bopack', now));
    }
    this.now++;
  }

  /** All in touch again, until there is nothing more to do. */
  settle(): void {
    for (const computer of this.all) computer.deaf = { port: 0, mine: 0, ferry: 0 };
    for (let i = 0; i < 2 * (STAY + WAY); i++) {
      for (const computer of this.all) this.sync(computer);
      this.second();
    }
    for (const computer of [...this.all, ...this.all]) this.sync(computer);
  }

  /** All the units there are, whatever they are in, those on a robot's jack too. */
  units(): number {
    const there = ROOMS.flatMap((room) => cratesIn(this.rooms[room]).map(({ ore }) => oreTotal(ore)));
    const onWay = ROOMS.flatMap((room) => haulsIn(this.rooms[room]).filter(({ over }) => !over).map(({ ore }) => oreTotal(ore)));
    return [...there, ...onWay].reduce((sum, units) => sum + units, 0);
  }
}

describe('several computers that lose touch with each other', () => {
  it('never make two of a crate, and never lose one', () => {
    let hauls = 0;
    for (let seed = 1; seed <= 5; seed++) {
      const flights = new Flights(seed, false);
      for (let i = 0; i < 700; i++) flights.second();
      flights.settle();
      expect([seed, flights.units()]).toEqual([seed, flights.had]);
      hauls += ROOMS.reduce((sum, room) => sum + haulsIn(flights.rooms[room]).length, 0);
    }
    expect(hauls).toBeGreaterThan(12);
  }, 30_000);

  it('nor with people who carry some off', () => {
    let [more, taken] = [0, 0];
    for (let seed = 1; seed <= 5; seed++) {
      const flights = new Flights(seed, true);
      for (let i = 0; i < 700; i++) flights.second();
      flights.settle();
      const units = flights.units() + flights.taken;
      // (Never less. What two took at the same moment they both have, as ever: crates.ts.)
      expect([seed, units >= flights.had]).toEqual([seed, true]);
      more += units - flights.had;
      taken += flights.taken;
    }
    expect(more / taken).toBeLessThan(0.05);
  }, 30_000);
});
