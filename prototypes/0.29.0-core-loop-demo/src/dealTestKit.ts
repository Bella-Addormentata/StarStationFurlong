/** Players with a game and a pack each, who trade at the crates of rooms that they come to: each game
 *  has its own copy of the code, of the board (marketTestKit.ts) and of every room, and hears of the
 *  others when the test says so. For dealHere.test.ts, dealRandom.test.ts, companyStores.test.ts,
 *  storesRandom.test.ts, companyProperty.test.ts and propertyRandom.test.ts. */

import * as Y from 'yjs';
import type { Cargo } from './cargo';
import type { CrateLabel } from './crates';
import type { Wants } from './dealHere';
import type { GoodKind, Terms } from './market';
import { Game, newDoc } from './marketTestKit';
import type { OreCount } from './ore';

/** (One after the other: all are of the same copy of the code.) */
async function codeOf() {
  const deal = await import('./dealHere');
  const cratesDoc = await import('./cratesDoc');
  const cratesHere = await import('./cratesHere');
  const gasCanHere = await import('./gasCanHere');
  const croupier = await import('./croupier');
  const furnitureDoc = await import('./furnitureDoc');
  const moduleBuildDoc = await import('./moduleBuildDoc');
  const ore = await import('./ore');
  const orePack = await import('./orePack');
  const stallDoc = await import('./stallDoc');
  const warehouseDoc = await import('./warehouseDoc');
  const crates = await import('./crates');
  const market = await import('./market');
  const marks = await import('./marketMarks');
  const arms = await import('./armsHere');
  const asks = await import('./marketAsks');
  const deliver = await import('./deliverHere');
  const deliverUI = await import('./deliverUI');
  const jobs = await import('./jobsHere');
  const freight = await import('./freightHere');
  const movesDoc = await import('./movesDoc');
  const stations = await import('./stations');
  const book = await import('./companyBook');
  const books = await import('./companyBooks');
  const stores = await import('./companyStores');
  const storesUI = await import('./storesUI');
  const deeds = await import('./roomDeedDoc');
  const property = await import('./companyProperty');
  const identity = await import('./identity');
  croupier.setRoomStateArrivedCheck(() => true);
  return { deal, cratesDoc, cratesHere, gasCanHere, croupier, furnitureDoc, moduleBuildDoc, ore, orePack, stallDoc, warehouseDoc, crates, market, marks, arms, asks, deliver, deliverUI, jobs, freight, movesDoc, stations, book, books, stores, storesUI, deeds, property, identity };
}
type Code = Awaited<ReturnType<typeof codeOf>>;

let made = 0;
/** Crates and packs are called by numbers from here on. */
export const nameFrom = (n: number): void => { made = n; };
export const at = (room: string): Pick<Terms, 'region' | 'place'> => ({ region: 'planet-sovereign', place: { room, roomName: room, station: 'dock', stationName: 'Dock' } });

export class Trader {
  readonly rooms = new Map<string, Y.Doc>();
  room = '';
  private constructor(readonly name: string, readonly game: Game, readonly code: Code) {
    this.as(({ stations }) => stations.setStationRoomSource(() => this.room));
  }

  static async make(name: string, others: readonly Trader[] = [], same?: Trader): Promise<Trader> {
    let code: Code | null = null;
    const game = await Game.make(name, others.map((one) => one.game), same?.game, async () => { code = await codeOf(); });
    return new Trader(name, game, code!);
  }
  get key(): string {
    return this.game.key;
  }
  /** Do this as them. */
  as<T>(what: (code: Code) => T): T {
    return this.game.run(() => what(this.code));
  }

  /** They have this in their pack from now on. */
  carry(ore: Partial<OreCount>): void {
    const had = JSON.parse(this.game.kept.get('ssf-ore-pack') ?? '{}') as object;
    this.game.kept.set('ssf-ore-pack', JSON.stringify({ id: `p${this.name}${made++}`, ...had, ...this.code.ore.oreOf(ore) }));
  }
  pack(): Partial<OreCount> {
    return some(this.as(({ orePack }) => orePack.readPack()));
  }

  /** They come to this room, as they last heard of it. */
  enter(room: string): this {
    const doc = this.rooms.get(room) ?? newDoc();
    this.rooms.set(room, doc);
    this.room = room;
    this.as(({ furnitureDoc, cratesDoc, moduleBuildDoc, stallDoc, warehouseDoc, movesDoc }) => {
      furnitureDoc.bindFurnitureDoc(doc);
      moduleBuildDoc.bindModuleBuildDoc(doc, room);
      cratesDoc.bindCratesDoc(doc);
      stallDoc.bindStallDoc(doc);
      warehouseDoc.bindWarehouseDoc(doc);
      movesDoc.bindMovesDoc(doc);
      if (furnitureDoc.furnitureDocSize() === 0) furnitureDoc.writeFurnitureItem({ id: 'sofa', kind: 'sofa-back', pos: { x: 3, z: 3 }, rot: 0, movable: true });
    });
    return this;
  }
  /** Two who are in the same room, or have been, hear of each other's changes there. */
  meet(other: Trader, room = this.room): void {
    for (const [from, to] of [[this, other], [other, this]] as const) {
      const [has, gets] = [from.rooms.get(room), to.rooms.get(room)];
      if (has && gets) to.game.run(() => Y.applyUpdate(gets, Y.encodeStateAsUpdate(has, Y.encodeStateVector(gets))));
    }
  }

  /** A crate of theirs that stands here, or in this bay of a rack, with this in it that was always theirs. */
  crate(holds: Partial<Record<GoodKind, number>>, opens: CrateLabel['opens'] = [], bay?: string): string {
    const n = made++;
    const id = `crate-c${n}`;
    this.as(({ cratesDoc, crates, ore }) => {
      cratesDoc.writeCrate(id, { by: { key: this.key, name: this.name }, at: n, opens }, { id, kind: 'cargo-crate', pos: { x: n % 9, z: 1 }, rot: 0, movable: true, ...(bay && { bay }) });
      cratesDoc.noteCrateCount(id, `s${n}`, { ...crates.noCount(), in: { ...ore.noOre(), ...holds } });
    });
    return id;
  }
  /** 🛢️ …or a gas can. */
  can(holds: Partial<Record<GoodKind, number>> = {}, opens: CrateLabel['opens'] = []): string {
    const n = made++;
    const id = `can-c${n}`;
    this.as(({ cratesDoc, crates, ore }) => {
      cratesDoc.writeCrate(id, { by: { key: this.key, name: this.name }, at: n, opens }, { id, kind: 'gas-can', pos: { x: n % 9, z: 2 }, rot: 0, movable: true });
      if (Object.keys(holds).length > 0) cratesDoc.noteCrateCount(id, `s${n}`, { ...crates.noCount(), in: { ...ore.noOre(), ...holds } });
    });
    return id;
  }
  inCrate(id: string): Partial<Cargo> {
    return some(this.as(({ cratesDoc }) => cratesDoc.crateOf(id)?.ore ?? ({} as Cargo)));
  }

  /** 📮 They take this crate, or gas can, to another room, on a pallet jack, and set it down there: what it is
   *  called there, and what they got for that. */
  async bring(id: string, to: string): Promise<{ id: string; got: Partial<Cargo>; came: boolean }> {
    const lifted = await this.lift(id);
    if (lifted !== null) throw new Error(lifted);
    return this.enter(to).setDown();
  }
  /** …why it stays where it is, or null… */
  async lift(id: string): Promise<string | null> {
    return this.as(async ({ arms, jobs }) => {
      if (!arms.jackInHand()) await arms.getJack();
      const got = await arms.pickUp(id, this.around());
      jobs.noteJobs();
      return typeof got === 'string' ? got : null;
    });
  }
  async setDown(): Promise<{ id: string; got: Partial<Cargo>; came: boolean }> {
    return this.as(async ({ arms, jobs }) => {
      const put = await arms.setDown(() => ({ x: made++ % 9, z: 3 }), this.around());
      if (typeof put === 'string') throw new Error(put);
      jobs.noteJobs();
      return { id: put.id, got: some(put.got), came: put.came };
    });
  }
  /** (A room is a station here.) */
  private around(): Parameters<Code['arms']['setDown']>[1] {
    return { editsRoom: () => false, inUse: () => false, kept: () => null, barred: () => false, left: () => Infinity, isAt: ({ room }) => room === this.room };
  }

  /** They list something that is in this room. */
  list(terms: Pick<Terms, 'good' | 'units'> & { against: GoodKind; pay: number; each: number; least?: number }, days = 3): string {
    const { good, units, against, pay, each, least = each } = terms;
    const result = this.as(({ market }) => this.game.market.listOnBoard({ side: 'sell', good, units, price: market.priceOf(against, pay, each), least, ...at(this.room) }, days));
    if (!result.ok) throw new Error(result.error);
    return result.id;
  }

  /** What goes on once a second, with a look at all the crates here. */
  tend(): void {
    this.as(({ cratesDoc, cratesHere, deal, arms, freight, jobs }) => {
      arms.settleMoves();
      cratesHere.settleCrates();
      freight.tendFreight(() => () => false);
      deal.tendStall();
      jobs.noteJobs();
      for (const crate of cratesDoc.crates()) deal.offersAt(crate);
    });
  }
  /** What is for sale at this crate, as they see it: "20 iron for 1 copper each 2". */
  offers(id: string, ship = Infinity): string[] {
    return this.as(({ deal, cratesDoc }) => {
      const crate = cratesDoc.crateOf(id);
      return (crate ? deal.offersAt(crate) : []).map((offer) => {
        const { good, price } = offer.listing;
        return `${offer.left} ${good} for ${price.pay} ${price.good} each ${price.for}, buys ${deal.canBuy(offer, ship)}`;
      });
    });
  }
  /** Buy so many units of the last thing that is for sale at this crate, or whatever `wants` says, for what it
   *  is said to cost there. */
  async buy(id: string, units: number, { ship = Infinity, ...wants }: { ship?: number } & Partial<Wants> = {}): Promise<Awaited<ReturnType<Code['deal']['buyAt']>>> {
    return this.as(({ deal, cratesDoc }) => {
      const offers = deal.offersAt(cratesDoc.crateOf(id)!).map(({ listing }) => listing);
      const { price, good = '', ...offer } = offers.find((one) => one.id === wants.id) ?? offers.at(-1) ?? { id: '', rev: 0, good: '' };
      const told = { good, cost: price ? (units / price.for) * price.pay : 0, against: price?.good ?? '' };
      return deal.buyAt(id, { id: offer.id, rev: offer.rev, units, ...told, ...wants }, () => ship);
    });
  }
}

/** Only the kinds that there are any of. */
export const some = <T extends object>(cargo: T): Partial<T> => Object.fromEntries(Object.entries(cargo).filter(([, n]) => n !== 0)) as Partial<T>;
