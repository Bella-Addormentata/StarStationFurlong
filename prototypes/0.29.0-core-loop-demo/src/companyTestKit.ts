/** Players who are in companies together, each with a game of their own: a copy of the code, a browser that
 *  keeps things, and a copy of each room and of each company's record, which hears of the others' when the test
 *  says so. For companyBooks.test.ts, companyView.test.ts, companyRandom.test.ts, homesHere.test.ts and
 *  roomChangesDoc.test.ts. */

import * as Y from 'yjs';
import type { Company, Line, Right, Written } from './companyBook';
import { Game, newDoc, pass } from './marketTestKit';

async function codeOf() {
  const book = await import('./companyBook');
  const books = await import('./companyBooks');
  const deeds = await import('./roomDeedDoc');
  const view = await import('./companyView');
  const ventures = await import('./ventures');
  const cratesDoc = await import('./cratesDoc');
  const furnitureDoc = await import('./furnitureDoc');
  const warehouseDoc = await import('./warehouseDoc');
  const stores = await import('./companyStores');
  const moduleBuildDoc = await import('./moduleBuildDoc');
  const croupier = await import('./croupier');
  const changes = await import('./roomChangesDoc');
  const doors = await import('./doorLayoutDoc');
  const pairs = await import('./doorsDoc');
  const windows = await import('./windowLayoutDoc');
  const plan = await import('./floorPlanDoc');
  const length = await import('./moduleLengthDoc');
  const keypair = await import('./keypair');
  const property = await import('./companyProperty');
  const homes = await import('./homesHere');
  const stations = await import('./stations');
  return { property, homes, stations, keypair, changes, pairs, doors, windows, plan, length, book, books, deeds, view, ventures, cratesDoc, furnitureDoc, warehouseDoc, stores, moduleBuildDoc, croupier };
}
type Code = Awaited<ReturnType<typeof codeOf>>;
/** For a beforeAll: the first of all copies takes seconds, which would be more than a test has. */
export const readCode = (): Promise<unknown> => codeOf();

export class Member {
  readonly rooms = new Map<string, Y.Doc>();
  /** What their node has of each company's record. */
  readonly records = new Map<string, Y.Doc>();
  private readonly links = new Set<() => void>();
  /** Has their computer a link to a node at all? */
  online = true;
  private constructor(readonly name: string, readonly game: Game, public code: Code) {
    this.plug();
  }
  static async make(name: string, same?: Member): Promise<Member> {
    let code: Code | null = null;
    const game = await Game.make(name, [], same?.game, async () => { code = await codeOf(); });
    game.kept.delete('ssf-company-books');
    return new Member(name, game, code!);
  }
  get key(): string {
    return this.game.key;
  }
  as<T>(what: (code: Code) => T): T {
    return this.game.run(() => what(this.code));
  }
  private plug(): void {
    this.as(({ books }) => books.setBookTransport((co) => (this.online ? Promise.resolve(this.open(co)) : Promise.reject(new Error('OFF')))));
  }
  record(co: string): Y.Doc {
    if (!this.records.has(co)) this.records.set(co, newDoc());
    return this.records.get(co)!;
  }
  private open(co: string): { doc: Y.Doc; close: () => Promise<void>; lost: Promise<void> } {
    const [node, page] = [this.record(co), newDoc()];
    Y.applyUpdate(page, Y.encodeStateAsUpdate(node), 'node');
    const up = (update: Uint8Array, from: unknown): void => { if (from !== 'node') Y.applyUpdate(node, update, 'page'); };
    const down = (update: Uint8Array, from: unknown): void => { if (from !== 'page') this.game.run(() => Y.applyUpdate(page, update, 'node')); };
    page.on('update', up);
    node.on('update', down);
    const off = (): void => {
      page.off('update', up);
      node.off('update', down);
    };
    const lost = new Promise<void>((resolve) => this.links.add(() => {
      off();
      resolve();
    }));
    return { doc: page, close: async () => off(), lost };
  }
  /** Their node goes away. */
  drop(): void {
    for (const link of this.links) link();
    this.links.clear();
  }
  /** The page is loaded again: what is only in its memory is gone. */
  async reload(): Promise<void> {
    this.drop();
    const { vi } = await import('vitest');
    vi.resetModules();
    this.code = await this.game.run(codeOf);
    this.plug();
  }

  /** They come to this room, as they last heard of it. */
  enter(room: string): this {
    if (!this.rooms.has(room)) this.rooms.set(room, newDoc());
    this.as(({ books, stations }) => {
      stations.setStationRoomSource(() => room);
      books.bindCompanyRoom(this.rooms.get(room)!, room);
    });
    return this;
  }
  /** …and their game looks after the list of what stands there by rights (roomChangesDoc.ts). `held`: tables that a game
   *  holds where they are. */
  guard(room: string, held: ReadonlySet<string> = new Set(), ready = (): boolean => true): this {
    this.enter(room);
    const doc = this.rooms.get(room)!;
    this.as(({ changes, furnitureDoc, pairs, doors, windows, plan, moduleBuildDoc }) => {
      changes.bindRoomChanges(doc, room, { ready, isHeld: (id) => held.has(id) });
      plan.bindFloorPlan(doc);
      plan.roomPlanArrived(doc);
      furnitureDoc.bindFurnitureDoc(doc);
      doors.bindDoorLayoutDoc(doc);
      pairs.bindDoorsDoc(doc);
      windows.bindWindowLayoutDoc(doc);
      moduleBuildDoc.bindModuleBuildDoc(doc, room);
    });
    return this;
  }
  /** …which is theirs. */
  own(room: string): this {
    const doc = this.rooms.get(room) ?? newDoc();
    this.rooms.set(room, doc);
    doc.getMap('players').set(this.name, { name: this.name, keyB64: this.key });
    doc.getMap('roomInfo').set('owner', this.name);
    this.as(({ deeds }) => deeds.beginDeed(doc, room));
    return this;
  }
  /** Two games hear all that the other one has of a room, or of a company's record. */
  meet(other: Member, room: string): void {
    this.swap(other, this.rooms.get(room), other.rooms.get(room));
  }
  link(other: Member, co: string): void {
    this.swap(other, this.record(co), other.record(co));
  }
  private swap(other: Member, mine?: Y.Doc, theirs?: Y.Doc): void {
    if (!mine || !theirs) return;
    other.game.run(() => Y.applyUpdate(theirs, Y.encodeStateAsUpdate(mine, Y.encodeStateVector(theirs)), 'mail'));
    this.game.run(() => Y.applyUpdate(mine, Y.encodeStateAsUpdate(theirs, Y.encodeStateVector(mine)), 'mail'));
  }

  me = (): { key: string; now: number } => ({ key: this.key, now: this.as(() => Date.now()) });
  sign<L extends Line>(write: (code: Code) => Written<L>): string {
    const done = this.as((code) => code.books.sign(write(code)));
    if ('error' in done) throw new Error(done.error);
    return done.id;
  }
  found = (name: string): string => this.sign(({ book }) => book.found(this.me(), this.name, name, `${this.name}${name}`));
  company = (co: string): Company | null => this.as(({ books }) => books.companyBook(co));
  give = (co: string, to: Member, shares: number, chance = 0): string => this.sign(({ book }) => book.giveShares(this.company(co)!, this.me(), to.key, to.name, shares, chance));
  hire = (co: string, who: Member): string => this.sign(({ book }) => book.askToHire(this.company(co)!, this.me(), who.key, who.name));
  fire = (co: string, who: Member): string => this.sign(({ book }) => book.askToFire(this.company(co)!, this.me(), who.key));
  let = (co: string, who: Member, ...may: Right[]): string => this.sign(({ book }) => book.letDo(this.company(co)!, this.me(), who.key, who.name, may, may.includes('stores') ? 50 : 0));
  lend = (co: string, room: string, on = true): string =>
    this.sign(({ book, deeds }) => book.lend(this.company(co)!, this.me(), room, room, deeds.deedIn(this.rooms.get(room)!, room)!.head, on));
  /** What they may do in the room they are in. */
  may = (): string => this.as(({ books }) => (['build', 'fly'] as const).filter(books.letHere).join());
  here = (): string | undefined => this.as(({ books }) => books.companyHere()?.name);
  tend = (): void => this.as(({ books }) => books.tendCompanies());
  news = (): string[] => this.as(({ books }) => books.newsToTell().map(({ text }) => text));
}

/** All of them hear all there is of a company, through its record. */
export async function allMeet(members: readonly Member[], co: string): Promise<void> {
  for (let round = 0; round < 3; round += 1) {
    for (const one of members) one.tend();
    await pass(50);
    for (const one of members) for (const other of members) if (one !== other) one.link(other, co);
    await pass(50);
  }
}
