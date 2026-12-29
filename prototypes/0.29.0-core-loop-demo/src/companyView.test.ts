// companyView.ts: the pages of the VENTURES app about companies, as a player reads and taps them.

import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Member, allMeet, readCode } from './companyTestKit';
import type { Here } from './companyView';
import { beginGames, chanceIs, endGames, pass, skip } from './marketTestKit';
import { noOre, oreOf } from './ore';

const DAY = 24 * 60 * 60_000;
beforeAll(readCode, 60_000);
beforeEach(() => {
  beginGames();
  let n = 0;
  chanceIs(() => (n = (n * 16807 + 11) % 2147483647) / 2147483647);
});
afterEach(endGames);

const words = (html: string): string => html.replace(/<[^>]*>/g, ' ').replace(/&lt;/g, '<').replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();

/** What one of them has on the screen. */
class Phone {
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

describe('a company', () => {
  it('is founded with a name, and is the player\'s own to begin with', async () => {
    const ann = await Phone.of('Ann');
    expect(ann.text()).toMatch(/^You are in no company yet/);
    expect(ann.tap('FOUND IT')).toMatch(/needs a name/);
    ann.found('Ore & Co');
    expect(ann.text()).toMatch(/🚀 Ore & Co Founded by Ann, .* 100 shares It is founded, and you are its manager.* SHARES ⭐ Ann \(you\) \S+ 100 /);
    expect(ann.text()).toMatch(/MANAGERS ⭐ Ann \(you\) \S+ · founder REMOVE/);
    ann.tap('ALL COMPANIES');
    expect(ann.text()).toMatch(/^🚀 Ore & Co 100 shares · MANAGER FOUND A COMPANY/);
    ann.tap('Ore & Co');
    expect([ann.text().includes('SHARES'), ann.says()]).toEqual([true, '']);
  });

  it('gives shares to whom the player picked, once they said so twice', async () => {
    const [ann, ben] = [await Phone.of('Ann'), await Phone.of('Ben')];
    const co = ann.found('Acme');
    expect(ann.html()).toContain('Nobody to pick');
    ann.met = [ben.member];
    expect(ann.tap('GIVE')).toMatch(/Pick who gets them/);
    ann.type('company-give-to', ben.member.key);
    expect(ann.tap('GIVE')).toMatch(/how many/);
    ann.type('company-shares', '101');
    expect(ann.tap('GIVE')).toMatch(/You have 100 shares/);
    ann.type('company-shares', '40');
    expect(ann.tap('GIVE')).toMatch(/^Give 40 shares to Ben \(key \S+\)\? You can't take them back\.$/);
    // What it asks is not what is in the field any more.
    ann.type('company-shares', '100');
    expect([ann.says(), ann.has('CONFIRM')]).toEqual(['', false]);
    expect(ann.tap('GIVE')).toMatch(/Those are all you have/);
    ann.type('company-shares', '40');
    expect(ann.sure('GIVE')).toMatch(/^Ben has 40 shares more now/);
    expect(ann.text()).toMatch(/Ann \(you\) \S+ 60 👤 Ben \S+ 40/);
    expect(ann.html()).not.toContain('value="40"'); // the field is empty again
    // Another tap between the two asks anew.
    ann.type('company-give-to', ben.member.key).type('company-shares', '1');
    ann.tap('GIVE');
    ann.tap('REMOVE');
    expect(ann.has('GIVE')).toBe(true);
    expect(ann.member.company(co)!.shares.get(ben.member.key)).toBe(40);
  });
});

describe('votes', () => {
  /** Ann has 40 shares and founded it, Ben and Cid 30 each. */
  async function three(): Promise<{ co: string; ann: Phone; ben: Phone; cid: Phone; meet: () => Promise<void> }> {
    const [ann, ben, cid] = [await Phone.of('Ann'), await Phone.of('Ben'), await Phone.of('Cid')];
    const co = ann.found('Acme');
    for (const one of [ben, cid]) {
      ann.member.give(co, one.member, 30);
      one.member.as(({ books }) => books.lookFor(co));
    }
    const meet = (): Promise<void> => allMeet([ann, ben, cid].map(({ member }) => member), co);
    await meet();
    for (const one of [ben, cid]) one.tap('Acme');
    return { co, ann, ben, cid, meet };
  }

  it('appoint a manager, who then says who may do what', async () => {
    const { co, ann, ben, cid, meet } = await three();
    ben.type('company-hire', ben.member.key);
    expect(ben.tap('APPOINT')).toBe('Say yes with your 30 shares to yourself as a manager? A yes stays said. That is 30 of the 51 it takes, so others have to say yes as well.');
    ben.tap('CONFIRM');
    expect(ben.text()).toMatch(/ASKED Shall Ben be a manager\? 30 of 100 shares say yes, 51 are needed\. Asked by Ben, open until/);
    expect(ben.has('SAY YES')).toBe(false);
    await meet();
    cid.tap('ALL COMPANIES');
    expect(cid.text()).toMatch(/^🚀 Acme A VOTE WAITS · 30 shares/);
    cid.tap('Acme');
    expect(cid.tap('SAY YES')).toMatch(/^Say yes with your 30 shares to Ben \(key \S+\) as a manager\? A yes stays said\. That decides it\.$/);
    cid.tap('CONFIRM');
    expect(cid.text()).toMatch(/Shall Ben be a manager\? ✓ YES, JUST NOW/);
    await meet();
    expect(ann.has('SAY YES')).toBe(false);
    // Not before a day has gone by.
    expect(ben.text()).toMatch(/Ben \(you\) \S+ · from /);
    expect(ben.has('+ BUILD')).toBe(false);
    await skip(DAY + 1);
    expect(ben.has('+ BUILD')).toBe(true);
    expect(ben.tap('+ BUILD')).toMatch(/Pick who/);
    ben.type('company-let', cid.member.key);
    expect(ben.tap('+ BUILD')).toBe('Cid has BUILD now.');
    expect(ben.tap('✗ FLY')).toBe('Cid has BUILD and FLY now.');
    expect(ben.tap('✓ BUILD')).toBe('Cid has FLY now.');
    await meet();
    // Cid manages nothing, so there is nothing there to tap.
    expect(cid.text()).toMatch(/WHO MAY DO WHAT ⭐ Cid \(you\) \S+ FLY <?/);
    expect(cid.has('✓ FLY')).toBe(false);
    expect(ben.tap('✓ FLY')).toBe('Cid may do nothing in it any more.');
    expect(ben.member.company(co)!.may.get(cid.member.key)?.rights).toEqual([]);
    expect(ben.text()).toMatch(/Nobody but the managers may do anything/);
  });

  it('remove one, and are over after a month', async () => {
    const { ann, ben, cid, meet } = await three();
    expect(ben.tap('REMOVE')).toMatch(/^Say yes with your 30 shares to Ann \(key \S+\) being no manager any more\?.* That is 30 of the 51/);
    ben.tap('CONFIRM');
    expect(ben.has('REMOVE')).toBe(false); // it is asked, above
    await meet();
    expect(ann.text()).toMatch(/Shall Ann be no manager any more\?/);
    cid.sure('SAY YES');
    await meet();
    expect(ann.text()).toMatch(/MANAGERS Nobody manages it now/);
    expect(ann.has('+ BUILD')).toBe(false);
    ann.type('company-hire', ann.member.key).sure('APPOINT');
    await skip(30 * DAY + 1);
    expect(ann.text()).toMatch(/Shall Ann be a manager\? NOT ENOUGH SAID YES/);
    expect(ann.text()).toMatch(/✓ YES, 30 DAYS AGO/);
  });
});

describe('the stores', () => {
  it('are for whom a manager lets take so much a day out of them', async () => {
    const [ann, ben] = [await Phone.of('Ann'), await Phone.of('Ben')];
    const co = ann.found('Acme');
    ann.met = [ben.member];
    expect(ann.tap('+ STORES')).toMatch(/Pick who/);
    expect(ann.has('50')).toBe(false);
    ann.type('company-let', ben.member.key);
    expect(ann.tap('+ STORES')).toBe('');
    expect(ann.text()).toMatch(/How many units can Ben take out of its crates in a day\? NONE 10 50 200 BUILD/);
    expect(ann.tap('50')).toBe('Ben has STORES (50 units a day) now.');
    expect(ann.has('200')).toBe(false); // asked and answered
    const may = () => ann.member.company(co)!.may.get(ben.member.key);
    expect(may()).toMatchObject({ rights: ['stores'], day: 50 });
    // Another right leaves the amount as it is.
    ann.tap('✗ BUILD');
    expect(may()).toMatchObject({ rights: ['build', 'stores'], day: 50 });
    // Another amount, below their name; a second tap puts the question away.
    ann.tap('✓ STORES 50 A DAY');
    expect(ann.text()).toMatch(/✓ STORES 50 A DAY How many units can Ben take/);
    expect(ann.text().match(/How many units/g)).toHaveLength(1);
    ann.tap('✓ STORES 50 A DAY');
    expect(ann.has('200')).toBe(false);
    ann.tap('✓ STORES 50 A DAY');
    ann.tap('200');
    expect(may()).toMatchObject({ rights: ['build', 'stores'], day: 200 });
    ann.member.as(({ books }) => books.lookFor(co));
    ben.member.as(({ books }) => books.lookFor(co));
    await allMeet([ann.member, ben.member], co);
    ben.tap('Acme');
    expect(ben.text()).toMatch(/Ben \(you\) \S+ BUILD and STORES \(200 units a day\)/);
    expect(ben.has('STORES')).toBe(false);
    ann.tap('✓ STORES 200 A DAY');
    expect(ann.tap('NONE')).toBe('Ben has BUILD now.');
    expect(may()).toMatchObject({ rights: ['build'], day: 0 });
    // Whom it asks about is forgotten with the page.
    ann.tap('✗ STORES');
    ann.tap('ALL COMPANIES');
    ann.tap('Acme');
    expect(ann.has('200')).toBe(false);
  });

  it('are on its page, with what is in them here and who did what', async () => {
    const [ann, ben] = [await Phone.of('Ann'), await Phone.of('Ben')];
    const co = ann.found('Acme');
    expect(ann.text()).toMatch(/STORES No crate of its stands in this room\./);
    ann.member.let(co, ben.member, 'stores');
    const doc = ann.member.enter('hall').rooms.get('hall')!;
    ben.member.rooms.set('hall', doc);
    ben.member.as(({ books }) => books.lookFor(co));
    await allMeet([ann.member, ben.member], co);
    for (const { member } of [ann, ben]) {
      member.as(({ cratesDoc, furnitureDoc, warehouseDoc }) => {
        furnitureDoc.bindFurnitureDoc(doc);
        cratesDoc.bindCratesDoc(doc);
        warehouseDoc.bindWarehouseDoc(doc);
      });
    }
    ann.member.as(({ cratesDoc, stores }) => {
      for (const [id, iron] of [['crate-1', 5], ['crate-2', 7]] as const) {
        const label = stores.companysLabel(ann.member.company(co)!, 1);
        cratesDoc.writeCrate(id, label, { id, kind: 'cargo-crate', pos: { x: iron, z: 1 }, rot: 0, movable: true });
        cratesDoc.noteCrateCount(id, 'pack', { in: oreOf({ iron, ice: 1 }), out: noOre() });
        stores.noteInStores({ id, label }, 'in', oreOf({ iron, ice: 1 }));
      }
    });
    expect(ann.text()).toMatch(/STORES 📦 2 crates here 12 iron ore and 2 ice You put 7 iron ore and 1 ice in, JUST NOW You put 5 iron ore and 1 ice in, JUST NOW Walk up/);
    ben.tap('Acme');
    ben.member.as(({ stores, cratesDoc }) => stores.noteTaken(cratesDoc.crateOf('crate-1')!, 20));
    expect(ben.text()).toMatch(/📦 2 crates here 12 iron ore and 2 ice You can take 30 of 50 units out of them today\./);
  });
});

describe('a module', () => {
  it('is lent by who has its deed, from inside, and taken back from anywhere', async () => {
    const ann = await Phone.of('Ann');
    const co = ann.found('Acme');
    expect(ann.text()).toMatch(/MODULES It has no module yet/);
    expect(ann.has('LEND')).toBe(false);
    ann.member.enter('hall');
    ann.room = 'hall';
    expect(ann.has('LEND')).toBe(false); // somebody else's
    ann.member.rooms.get('hall')!.getMap('roomInfo').set('owner', 'Ann');
    expect(ann.text()).toMatch(/can be lent to it once its deed is signed/);
    ann.member.own('hall').enter('hall');
    expect(ann.tap('LEND IT HALL')).toBe('Lend hall to Acme? Its managers then say who may build and fly in it.');
    expect(ann.tap('CONFIRM')).toBe('hall is lent to Acme.');
    expect(ann.text()).toMatch(/🏠 hall · here, lent by Ann TAKE BACK/);
    expect(ann.has('LEND')).toBe(false);
    ann.tap('ALL COMPANIES');
    expect(ann.text()).toMatch(/^🚀 Acme · here/);
    // Another company gets it: that is one word, even where the first one was signed by a clock that is ahead.
    ann.found('Better');
    expect(ann.tap('LEND IT HALL')).toMatch(/It is no longer lent to Acme then/);
    ann.member.game.ahead = -60_000;
    ann.tap('CONFIRM');
    expect(ann.member.here()).toBe('Better');
    ann.member.enter('elsewhere');
    ann.room = 'elsewhere';
    expect(ann.text()).toMatch(/🏠 hall · lent by Ann TAKE BACK/);
    expect(ann.member.as(({ books }) => books.lentTo('hall')?.name)).toBe('Better');
    expect(ann.tap('TAKE BACK')).toBe('hall is not lent to it any more.');
    expect(ann.member.as(({ books }) => [books.lentTo('hall'), books.lentTo('nowhere')])).toEqual([null, null]);
    ann.member.enter('hall');
    expect(ann.member.here()).toBeUndefined();
    expect(co).not.toBe('');
  });

  it('is shown to who comes by, with nothing to tap', async () => {
    const [ann, eve] = [await Phone.of('Ann'), await Phone.of('Eve')];
    const co = ann.found('Acme');
    ann.member.own('hall').enter('hall').lend(co, 'hall');
    eve.member.enter('hall');
    eve.room = 'hall';
    ann.member.meet(eve.member, 'hall');
    await pass(100);
    eve.tap('Acme');
    expect(eve.text()).toMatch(/🏠 hall · here, lent by Ann/);
    expect(eve.buttons().map(({ words }) => words)).toEqual(['← ALL COMPANIES', '📋 COPY ITS LINK']);
    eve.tap('COPY ITS LINK');
    expect(eve.member.as(({ books }) => books.companyInLink(eve.copied[0]))).toBe(co);
  });
});

describe('a module of the company\'s own', () => {
  /** Ann, with 70 shares, and Ben, with 30, are in the hall, which is Ann's. */
  const inHall = async (): Promise<[Phone, Phone, string]> => {
    const [ann, ben] = [await Phone.of('Ann'), await Phone.of('Ben')];
    const co = ann.found('Acme');
    ann.member.own('hall').enter('hall').give(co, ben.member, 30);
    const doc = ann.member.rooms.get('hall')!;
    ben.member.rooms.set('hall', doc);
    doc.getMap('players').set('Ben', { name: 'Ben', keyB64: ben.member.key });
    for (const phone of [ann, ben]) {
      phone.room = 'hall';
      phone.member.enter('hall').as(({ cratesDoc, furnitureDoc, moduleBuildDoc, croupier }) => {
        furnitureDoc.bindFurnitureDoc(doc);
        moduleBuildDoc.bindModuleBuildDoc(doc, 'hall');
        cratesDoc.bindCratesDoc(doc);
        croupier.setRoomStateArrivedCheck(() => true);
      });
    }
    await pass(100);
    ben.tap('Acme');
    return [ann, ben, co];
  };

  it('is given to it from inside, once they said so twice', async () => {
    const [ann, ben] = await inHall();
    expect(ben.has('GIVE IT')).toBe(false);
    expect(ann.tap('GIVE IT HALL FOR GOOD')).toBe("Give hall to Acme for good? It is no longer yours then: you can't take it back, hand it on or take it apart. Only 67 of its 100 shares can sell it, and you have 70.");
    expect(ann.text()).toMatch(/MODULES It has no module yet/);
    expect(ann.tap('CONFIRM')).toBe('hall is Acme\'s now.');
    expect(ann.text()).toMatch(/MODULES 🏠 hall · here, its own SELL A module that is lent/);
    expect([ann.has('GIVE IT'), ann.has('LEND IT')]).toEqual([false, false]);
    ann.room = 'elsewhere';
    ann.member.enter('elsewhere');
    expect(ann.text()).toMatch(/MODULES 🏠 hall · its own SELL/);
  });

  it('is on the list once, where it was lent before', async () => {
    const [ann] = await inHall();
    ann.sure('LEND IT HALL');
    expect(ann.text()).toMatch(/hall · here, lent by Ann/);
    ann.sure('GIVE IT HALL FOR GOOD');
    expect(ann.text().match(/🏠 hall/g)).toHaveLength(1);
  });

  it('is on it once also where who had it before lent it, wherever they are', async () => {
    const [ann, ben, co] = await inHall();
    ann.sure('LEND IT HALL');
    ann.member.as(({ deeds }) => deeds.giveDeed(ann.member.rooms.get('hall')!, 'hall', ben.member.key));
    ben.member.rooms.get('hall')!.getMap('roomInfo').set('owner', 'Ben');
    await pass(100);
    ben.sure('GIVE IT HALL FOR GOOD');
    await pass(100);
    expect(ann.member.company(co)!.lent.map(({ on }) => on)).toEqual([true]);
    ann.room = 'elsewhere';
    ann.member.enter('elsewhere');
    expect(ann.text()).toMatch(/MODULES 🏠 hall · its own SELL A module/);
  });

  it('is put up for sale in a form that shuts again, by who has shares', async () => {
    const [ann, ben, co] = await inHall();
    ann.sure('GIVE IT HALL FOR GOOD');
    const form = (one = ann): boolean => one.html().includes('id="company-sell-least"');
    const seen = [form()];
    for (const words of ['SELL', 'SELL', 'SELL', 'ALL COMPANIES', 'Acme']) {
      ann.tap(words);
      seen.push(form());
    }
    expect(seen).toEqual([false, true, false, true, false, false]);
    // It shuts once they asked the others…
    ann.member.give(co, ben.member, 10);
    ann.tap('SELL');
    ann.type('company-sell-for', 'iron').type('company-sell-least', '20').sure('ASK THEM');
    expect([ann.member.company(co)!.asks[0].state, form()]).toEqual(['open', false]);
    // …and as soon as it is decided.
    await pass(100);
    ann.tap('SELL');
    ben.tap('SELL');
    expect([form(), form(ben)]).toEqual([true, true]);
    ben.member.sign(({ book }) => book.sayYes(ben.member.company(co)!, ben.member.me(), ben.member.company(co)!.asks[0]));
    await pass(100);
    expect([form(), form(ben)]).toEqual([false, false]);
    // Ann has no shares any more. She still manages it.
    await skip(8 * DAY + 60_000);
    expect(ann.has('SELL')).toBe(true);
    ann.member.give(co, ben.member, 60);
    expect([ann.has('SELL'), ben.has('SELL')]).toEqual([false, true]);
  });

  it('is sold by the shares, bid for, paid for and taken over', async () => {
    const [ann, ben, co] = await inHall();
    ann.sure('GIVE IT HALL FOR GOOD');
    expect(ann.has('ASK THEM')).toBe(true); // to close it
    ann.tap('SELL');
    expect(ann.tap('ASK THEM')).toBe('Pick what is to be paid with.');
    expect(ann.html()).toMatch(/<option value="beam">steel beams<\/option>/);
    ann.type('company-sell-for', 'iron').type('company-sell-least', '20');
    expect(ann.html()).toMatch(/<option value="iron" selected>/);
    expect(ann.tap('ASK THEM')).toBe('Say yes with your 70 shares to selling hall to whoever bids most, for 20 iron ore at least? A yes stays said. That decides it.');
    expect(ann.tap('CONFIRM')).toBe('Your shares have said yes.');
    expect(ann.text()).toMatch(/ASKED Shall hall be sold to whoever bids most, for 20 iron ore at least\? ✓ YES, JUST NOW FOR SALE 🏠 hall no bid yet BID IRON ORE Everybody can bid until .*, for 20 iron ore at least\. The highest bid has it, from .* on\./);
    expect(ann.text()).toMatch(/hall · here, its own FOR SALE/);
    await pass(100);
    const ask = ben.member.company(co)!.asks[0].id;
    expect(ben.tap('BID IRON ORE')).toBe('Say how many, in whole units, 20 at least and 1000 at most.');
    expect(ben.type(`company-bid-${ask}`, '30').tap('BID IRON ORE')).toMatch(/^Bid 30 iron ore for hall\? You can't take that back\. If nobody bids more until .*, you have from .* to .* to bring them there\.$/);
    expect(ben.tap('CONFIRM')).toMatch(/^Your bid is in\./);
    expect(ben.text()).toMatch(/FOR SALE 🏠 hall 30 iron ore 30 iron ore · ⭐ Ben \(you\) \S+ Everybody can bid/);
    expect(ben.has('BID IRON ORE')).toBe(false); // it is the highest
    await skip(7 * DAY + 60_000);
    expect([ann, ben].map((one) => /The bids are over\. From .* on the highest one has it/.test(one.text()))).toEqual([true, true]);
    expect(ann.has('BID IRON ORE')).toBe(false);
    await skip(DAY);
    expect(ann.text()).toMatch(/Ben has until .* to pay 30 iron ore there, in crates, and take it over\. Then it is the next one's turn\./);
    expect(ben.text()).toMatch(/You have until .* To pay, bring 30 iron ore here, in crates of yours with nothing else in them\. SHARES/);
    const crate = (id: string, iron: number): void => ben.member.as(({ cratesDoc }) => {
      cratesDoc.writeCrate(id, { by: { key: ben.member.key, name: 'Ben' }, at: 1, opens: [] }, { id, kind: 'cargo-crate', pos: { x: iron % 9, z: 1 }, rot: 0, movable: true });
      cratesDoc.noteCrateCount(id, `pack${iron}`, { in: oreOf({ iron }), out: noOre() });
    });
    crate('crate-1', 25);
    expect(ben.text()).toMatch(/There are 25 so far\. SHARES/);
    crate('crate-2', 10);
    expect(ben.tap('PAY 30 IRON ORE AND TAKE IT')).toBe('Pay 30 iron ore, and have hall? You give 2 crates to Acme for it. They hold 35, and all of it goes.');
    ben.tap('CONFIRM');
    await pass(100);
    expect([ben.painted, ben.says()]).toEqual([1, 'hall is yours now.']);
    expect(ben.text()).toMatch(/SOLD to Ben SHARES/);
    expect(ben.text()).toMatch(/STORES 📦 2 crates here 35 iron ore/);
    expect(ben.text()).toMatch(/MODULES It has no module any more\./);
    expect(ben.has('LEND IT HALL')).toBe(true);
  });

  it('is paid for once, also while the company is being closed', async () => {
    const [ann, ben, co] = await inHall();
    ann.sure('GIVE IT HALL FOR GOOD');
    ann.tap('SELL');
    ann.type('company-sell-for', 'iron').type('company-sell-least', '20').sure('ASK THEM');
    ann.type('company-close', ann.member.key).sure('ASK THEM');
    await skip(2 * DAY);
    ben.type(`company-bid-${ben.member.company(co)!.asks.find(({ sale }) => sale)!.id}`, '30').sure('BID IRON ORE');
    ben.sure('SAY YES');
    await skip(6 * DAY + 60_000);
    expect(ben.text()).toMatch(/IT IS BEING CLOSED/);
    expect(ben.text().match(/To pay, bring 30 iron ore here/g)).toHaveLength(1);
  });

  it('is there for somebody who looked the company up, as long as they want', async () => {
    const [ann, , co] = await inHall();
    ann.sure('GIVE IT HALL FOR GOOD');
    const dee = await Phone.of('Dee');
    dee.member.as(({ books }) => books.lookFor(co));
    expect(dee.text()).toMatch(/Looking for a company by the link/);
    await allMeet([ann.member, dee.member], co);
    expect(dee.text()).toMatch(/^🚀 Acme LOOKED UP FOUND A COMPANY/);
    ann.tap('SELL');
    ann.type('company-sell-for', 'iron').type('company-sell-least', '20').sure('ASK THEM');
    await allMeet([ann.member, dee.member], co);
    expect(dee.text()).toMatch(/^🚀 Acme 1 FOR SALE · LOOKED UP FOUND/);
    expect(ann.has('TAKE IT OFF THE LIST')).toBe(false);
    dee.member.rooms.set('hall', ann.member.rooms.get('hall')!);
    dee.member.enter('hall');
    expect(dee.text()).toMatch(/^🚀 Acme · here 1 FOR SALE · LOOKED UP FOUND/); // once
    dee.member.enter('elsewhere');
    dee.tap('Acme');
    dee.tap('TAKE IT OFF THE LIST');
    expect(dee.text()).toMatch(/^You are in no company yet/);
    // Who has bid has to do with it.
    dee.member.as(({ books }) => books.lookFor(co));
    dee.tap('Acme');
    dee.type(`company-bid-${dee.member.company(co)!.asks[0].id}`, '30').sure('BID IRON ORE');
    expect(dee.has('TAKE IT OFF THE LIST')).toBe(false);
    dee.tap('ALL COMPANIES');
    expect(dee.text()).toMatch(/^🚀 Acme 1 FOR SALE FOUND/);
  });

  it('says so where nobody bid, and can be asked again', async () => {
    const [ann] = await inHall();
    ann.sure('GIVE IT HALL FOR GOOD');
    ann.tap('SELL');
    ann.type('company-sell-for', 'ice').type('company-sell-least', '5').sure('ASK THEM');
    await skip(7 * DAY + 60_000);
    expect(ann.text()).toMatch(/Nobody bid for it\./);
    await skip(DAY);
    expect(ann.text()).toMatch(/for 5 ice at least\? NOBODY TOOK IT SHARES/);
    expect(ann.has('SELL')).toBe(true);
  });

  it('is left to whom the shares name as they close the company', async () => {
    const [ann, ben] = await inHall();
    ann.sure('GIVE IT HALL FOR GOOD');
    ann.type('company-close', ben.member.key);
    expect(ann.tap('ASK THEM')).toMatch(/^Say yes with your 70 shares to closing Acme, so that Ben \(key \S+\) has what is left of it\? A yes stays said\. That is 70 of the 75 it takes, so others have to say yes as well\.$/);
    ann.tap('CONFIRM');
    await pass(100);
    expect(ben.text()).toMatch(/ASKED Shall the company be closed, and Ben have what is left of it\? SAY YES 70 of 100 shares say yes, 75 are needed/);
    expect(ben.tap('SAY YES')).toMatch(/^Say yes with your 30 shares to closing Acme, so that Ben \(key \S+\) has what is left of it\? A yes stays said\. That decides it\.$/);
    ben.tap('CONFIRM');
    expect(ben.text()).toMatch(/IT IS BEING CLOSED Its shareholders have decided that\. On .* it has no managers any more, and what is left of it goes to you: its modules/);
    expect(ben.has('ASK THEM')).toBe(false);
    await skip(7 * DAY + 60_000);
    expect(ann.text()).toMatch(/IT IS CLOSED Its shareholders closed it on .*\. What is left of it goes to Ben: its modules, and what is in its crates\./);
    expect([ann, ben].map((one) => one.has('TAKE THIS MODULE'))).toEqual([false, true]);
    expect(ben.tap('TAKE THIS MODULE')).toBe('Take hall? It is yours then, and no longer a module of Acme.');
    ben.tap('CONFIRM');
    await pass(100);
    expect(ben.says()).toBe('hall is yours now.');
    expect([ben.has('TAKE THIS MODULE'), ben.has('LEND IT'), ben.has('GIVE IT')]).toEqual([false, false, false]);
  });
});

describe('a record from before there were books', () => {
  const RECORD = { id: 'vnt-1', name: 'Old Co', foundedAt: 5, founderPub: '', founderName: 'Ann', totalShares: 100, holderNames: {}, officeRoomId: 'hall' };
  const enter = (phone: Phone, room: string): void => {
    phone.room = room;
    phone.member.enter(room).as(({ ventures }) => ventures.bindVentures(phone.member.rooms.get(room)!));
  };
  const write = (phone: Phone, over: object): void => void phone.member.rooms.get(phone.room)!.getMap('venture').set('v', { ...RECORD, ...over });

  it('is signed anew by its founder, and everybody has what they had', async () => {
    const [ann, ben] = [await Phone.of('Ann'), await Phone.of('Ben')];
    const [a, b] = [ann.member.key, ben.member.key];
    ann.member.own('hall');
    enter(ann, 'hall');
    write(ann, { founderPub: a, shares: { [a]: 60, [b]: 40 }, holderNames: { [a]: 'Ann', [b]: 'Ben' } });
    for (const { member } of [ann, ben]) member.game.kept.set('ssf-venture-ledger', JSON.stringify([{ id: 'vnt-1', name: 'Old Co', officeRoomId: 'hall', myShares: 40 }]));
    enter(ben, 'hall');
    ann.member.meet(ben.member, 'hall');
    expect(ben.text()).toMatch(/^🚀 Old Co OLD RECORD .* OLD COMPANY RECORD .* opens nothing any more\. Its founder can sign its book/);
    expect([ben.has('SIGN ITS BOOK'), ben.has('REMOVE THE RECORD')]).toEqual([false, false]);
    ben.tap('Old Co');
    expect(ben.text()).toMatch(/You had 40 shares in it .* Its founder can sign its book/);
    ben.tap('ALL COMPANIES');

    expect(ann.text()).toMatch(/It says that you founded it, and whose its shares are \(Ann 60, Ben 40\)\. If that is right, sign its book/);
    expect(ann.tap('SIGN ITS BOOK')).toMatch(/^Sign the book of Old Co, with 60 for you, 40 for Ben\?/);
    expect(ann.tap('CONFIRM')).toMatch(/^Its book is signed, and hall is lent to it/);
    expect(ann.text()).toMatch(/Ann \(you\) \S+ 60 👤 Ben \S+ 40 .* WHO MAY DO WHAT 👤 Ben \S+ ✓ BUILD ✓ FLY/);
    expect(ann.member.rooms.get('hall')!.getMap('venture').size).toBe(0);
    expect(ann.member.game.kept.get('ssf-venture-ledger')).toBe('[]');
    ann.member.meet(ben.member, 'hall');
    await pass(100);
    expect([ben.member.here(), ben.member.may()]).toEqual(['Old Co', 'build,fly']);
    expect(ben.text()).toMatch(/^🚀 Old Co · here 40 shares · BUILD and FLY FOUND/); // once, and no old one
    // The company's other room had a copy.
    ann.member.own('den');
    enter(ann, 'den');
    write(ann, { founderPub: a, shares: { [a]: 60, [b]: 40 }, snapshotAt: 7 });
    ann.tap('ALL COMPANIES');
    expect(ann.text()).toMatch(/Its book is signed\. Open 🚀 Old Co above to lend it this module again/);
    expect(ann.has('SIGN ITS BOOK')).toBe(false);
    enter(ben, 'den');
    ann.member.meet(ben.member, 'den');
    for (let i = 0; i < 2; i += 1) ben.press({ companyAct: 'drop', id: 'vnt-1' }); // it isn't his module
    expect(ben.member.rooms.get('den')!.getMap('venture').size).toBe(1);
    ann.sure('REMOVE THE RECORD');
    expect(ann.text()).not.toMatch(/OLD COMPANY RECORD/);
  });

  it('that somebody made up is nothing to the player, and can be removed by whose the module is', async () => {
    const [ann, eve] = [await Phone.of('Ann'), await Phone.of('Eve')];
    ann.member.own('hall');
    enter(ann, 'hall');
    write(ann, { founderPub: eve.member.key, name: '<img src=x onerror=1>"', shares: { [eve.member.key]: 100 }, holderNames: { [eve.member.key]: '<b>Eve' } });
    expect(ann.has('SIGN ITS BOOK')).toBe(false);
    expect(ann.html()).not.toContain('<img');
    expect(ann.tap('REMOVE THE RECORD')).toMatch(/Its founder can't sign/);
    ann.tap('CONFIRM');
    expect(ann.member.rooms.get('hall')!.getMap('venture').size).toBe(0);
    // One whose shares don't come to 100 can't be signed.
    write(ann, { founderPub: ann.member.key, shares: { [ann.member.key]: 60 } });
    expect(ann.tap('SIGN ITS BOOK')).toMatch(/doesn't say whose all 100 shares are/);
    // Nor one that is only a copy, which may be behind.
    write(ann, { founderPub: ann.member.key, shares: { [ann.member.key]: 100 }, snapshotAt: 7 });
    expect([ann.has('SIGN ITS BOOK'), ann.has('REMOVE THE RECORD')]).toEqual([false, true]);
    expect(ann.member.rooms.get('hall')!.getMap('venture').size).toBe(1);
  });

  it('can be taken off the list', async () => {
    const ann = await Phone.of('Ann');
    ann.member.game.kept.set('ssf-venture-ledger', JSON.stringify([{ id: 'vnt-1', name: 'Old Co', officeRoomId: 'hall', myShares: 1 }]));
    ann.tap('Old Co');
    ann.tap('TAKE IT OFF THE LIST');
    expect(ann.text()).toMatch(/^You are in no company yet/);
  });
});

it('nothing that another player is called gets into the page as anything but words', async () => {
  const eve = await Phone.of('<i>"Eve"</i>');
  const co = eve.found('<script>"x"</script>');
  eve.member.own('<u>hall').enter('<u>hall').lend(co, '<u>hall');
  eve.room = '<u>hall';
  eve.met = [eve.member];
  for (const page of ['', 'ALL COMPANIES']) {
    if (page) eve.tap(page);
    const html = eve.html();
    for (const tag of ['<script', '<i>', '<u>']) expect(html).not.toContain(tag);
    expect(html).toContain('&lt;script>&quot;x&quot;&lt;/script>');
  }
});
