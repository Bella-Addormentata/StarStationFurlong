/** Players who are in companies together, each with a game of their own: a copy of the code, a browser that
 *  keeps things, a wallet on a pretended chain if the test gives them one, and a copy of each room and of each
 *  company's record, which hears of the others' when the test says so. For companyBooks.test.ts, companyView.test.ts,
 *  companyChain.test.ts, companyMoves.test.ts, companyRandom.test.ts, homesHere.test.ts, sharesHere.test.ts and
 *  roomChangesDoc.test.ts. */

import * as Y from 'yjs';
import { TESTNET11 } from './chiaNetwork';
import type { Company, Line, Right, Written } from './companyBook';
import type { Move } from './companyMoves';
import type { Here } from './companyView';
import { Game, newDoc, pass, skip } from './marketTestKit';
import type { SharesChain } from './sharesTestKit';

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
  const pay = await import('./pay');
  const shares = await import('./shares');
  const chain = await import('./companyChain');
  const moves = await import('./companyMoves');
  const offers = await import('./chiaOffers');
  const market = await import('./sharesHere');
  return { pay, shares, chain, moves, offers, market, property, homes, stations, keypair, changes, pairs, doors, windows, plan, length, book, books, deeds, view, ventures, cratesDoc, furnitureDoc, warehouseDoc, stores, moduleBuildDoc, croupier };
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
  /** `also`: what else there is to have of their copy of the code. */
  static async make(name: string, same?: Member, also?: () => Promise<void>): Promise<Member> {
    let code: Code | null = null;
    const game = await Game.make(name, [], same?.game, async () => {
      code = await codeOf();
      await also?.();
    });
    game.kept.delete('ssf-company-books');
    return new Member(name, game, code!);
  }
  get key(): string {
    return this.game.key;
  }
  as<T>(what: (code: Code) => T): T {
    return this.game.run(() => what(this.code));
  }
  /** The chain that their node is on, and what their wallet there is called. */
  private purse: { chain: SharesChain; name: string } | null = null;
  /** Their node is on this chain from now on, with that wallet; '' for none. Or it is on no test network. */
  on(chain: SharesChain | null, name = this.name): this {
    this.purse = chain && { chain, name };
    this.plug();
    return this;
  }
  private plug(): void {
    const { purse } = this;
    this.as(({ pay, shares, offers }) => {
      pay.setPayLane(purse && { net: () => TESTNET11, ask: () => Promise.reject(new Error('It asks for shares alone.')) });
      shares.setSharesLane(purse && purse.chain.lane(purse.name));
      offers.setOffersLane(purse && purse.chain.trades(purse.name));
    });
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
    this.as(() => this.game.market.closeBoard());
    const { vi } = await import('vitest');
    vi.resetModules();
    this.code = await this.game.run(codeOf);
    this.game.market = await this.game.run(() => import('./marketBoard'));
    this.game.reload();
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

/** They do something with a company's shares on Chia, and are sure of it. */
async function sure(member: Member, step: (code: Code) => Promise<Move>): Promise<void> {
  const move = await member.as(step);
  const done = 'go' in move ? await member.as(move.go) : move;
  if (!done.isDone) throw new Error(done.say);
}
/** …and it is in a block, which all of them hear of. */
async function landed(chain: SharesChain, members: readonly Member[], co: string): Promise<void> {
  chain.block();
  await skip(60_000);
  await allMeet(members, co);
}
/** The shares of a company go to Chia. These have some, and the first of them founded it. */
export async function toChia(chain: SharesChain, members: readonly Member[], co: string, code = 'ACME'): Promise<void> {
  for (const one of members) await sure(one, ({ moves }) => moves.goThere(co, code, String));
  await allMeet(members, co);
  if (members.length > 1) await sure(members[0], ({ moves }) => moves.makeThem(co, String));
  await landed(chain, members, co);
}
/** Enough of them said yes to this question: that is decided there. */
export async function decided(chain: SharesChain, members: readonly Member[], co: string, question: string): Promise<void> {
  await allMeet(members, co);
  await sure(members[0], ({ moves }) => moves.haveDecided(co, question));
  await landed(chain, members, co);
}

const words = (html: string): string => html.replace(/<[^>]*>/g, ' ').replace(/&lt;/g, '<').replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();

/** What one of them has on the screen of the VENTURES app. */
export class Phone {
  copied: string[] = [];
  /** How often something came of a tap later. */
  painted = 0;
  /** Whom they can name but for who is in the company. */
  met: Member[] = [];
  room = '';
  constructor(readonly member: Member) {}
  static async of(name: string): Promise<Phone> {
    return new Phone(await Member.make(name));
  }
  private here(): Here {
    const { member, room, met } = this;
    const doc = member.rooms.get(room);
    return {
      room, name: room, myName: member.name, people: met.map(({ key, name }) => ({ key, name })),
      ...member.as(({ deeds }) => {
        const deed = doc && deeds.deedIn(doc, room);
        return { mine: doc?.getMap('roomInfo').get('owner') === member.name || deed?.owner === member.key, deed: deed?.head };
      }),
    };
  }
  html(): string {
    const here = this.here();
    return this.member.as(({ view }) => view.companyPage(here) ?? view.companyRows() + view.companyBlocks(here));
  }
  /** …without how it looks. */
  text(): string {
    return words(this.html().replace(/<select.*?<\/select>/gs, ''));
  }
  buttons(): { words: string; data: Record<string, string> }[] {
    return [...this.html().matchAll(/<button type="button" ([^>]*)>(.*?)<\/button>/gs)].map(([, attributes, html]) => ({
      words: words(html),
      data: Object.fromEntries([...attributes.matchAll(/data-([a-z-]+)="([^"]*)"/g)].map(([, name, value]) => [name.replace(/-(.)/g, (_, letter: string) => letter.toUpperCase()), value])),
    }));
  }
  /** Tap the `nth` button with these words in it; what the page says to that. */
  tap(says: string, nth = 0): string {
    const button = this.buttons().filter((one) => one.words.includes(says))[nth];
    if (!button) throw new Error(`no ${says} on: ${this.text()}`);
    this.press(button.data);
    return this.says();
  }
  press(data: Record<string, string>): void {
    const here = this.here();
    this.member.as(({ view }) => view.companyTap(data, here, (text) => this.copied.push(text), () => { this.painted += 1; }));
  }
  sure = (says: string, nth = 0): string => {
    this.tap(says, nth);
    return this.tap('⚠ CONFIRM');
  };
  /** …where their node is asked first: what the page says then, and after they confirmed that. */
  async ask(says: string): Promise<string> {
    this.tap(says);
    await pass(10);
    return this.says();
  }
  async do(says: string): Promise<string> {
    const asked = await this.ask(says);
    if (!this.has('⚠ CONFIRM')) throw new Error(`it asks for nothing, and says: ${asked}`);
    return this.ask('⚠ CONFIRM');
  }
  says = (): string => /color:#ffb300; margin-top:4px; min-height:11px;">([^<]*)</.exec(this.html())?.[1] ?? '';
  type(id: string, value: string): this {
    if (!this.html().includes(`id="${id}"`)) throw new Error(`no field ${id}`);
    this.member.as(({ view }) => view.companyTyped({ id, value }));
    return this;
  }
  has = (says: string): boolean => this.buttons().some((one) => one.words.includes(says));
  found(name: string): string {
    this.type('company-name', name).tap('FOUND IT');
    return this.member.as(({ view }) => view.openCompany());
  }
}
