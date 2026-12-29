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
        return { mine: doc?.getMap('roomInfo').get('owner') === member.name, deed: deed?.head };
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
    this.member.as(({ view }) => view.companyTap(data, here, (text) => this.copied.push(text)));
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
    expect(ann.text()).toMatch(/MODULES No module is lent to it yet/);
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
