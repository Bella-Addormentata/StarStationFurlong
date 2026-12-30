// companyMoves.ts, and what of a company's page (companyView.ts) has to do with its shares on Chia: as players read and
// tap it, each with a node and a wallet of their own on a pretended chain (sharesTestKit.ts).

import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Phone, allMeet, readCode } from './companyTestKit';
import { beginGames, chanceIs, endGames, pass, skip } from './marketTestKit';
import { SharesChain, homeOf } from './sharesTestKit';

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
let chain: SharesChain;
beforeAll(readCode, 60_000);
beforeEach(() => {
  beginGames();
  let n = 0;
  chanceIs(() => (n = (n * 16807 + 11) % 2147483647) / 2147483647);
  chain = new SharesChain(() => Date.now());
});
afterEach(endGames);

/** The part of the page under this heading. */
const part = (phone: Phone, heading: string): string => {
  const text = phone.text();
  const heads = ['SHARES', 'ON CHIA', 'MANAGERS', 'WHO MAY DO WHAT', 'ASKED'].map((one) => text.search(new RegExp(` ${one} (?![a-z])`))).filter((at) => at >= 0);
  const from = text.search(new RegExp(` ${heading} (?![a-z])`));
  if (from < 0) return '';
  const to = Math.min(...heads.filter((at) => at > from), text.length);
  return text.slice(from + heading.length + 2, to).trim();
};
/** Everybody's game looks after its companies, and hears what comes of it. */
async function tend(...phones: Phone[]): Promise<void> {
  for (const { member } of phones) {
    member.as(({ chain: { lookAt }, view }) => lookAt(view.openCompany())); // (as main.ts has it)
    member.tend();
  }
  await pass(50);
}

/** Ann has founded Acme, and has all of its shares but for those of the others. */
async function company(...others: [name: string, shares: number][]): Promise<{ co: string; ann: Phone; rest: Phone[]; all: Phone[]; meet: () => Promise<void> }> {
  const ann = await Phone.of('Ann');
  ann.member.on(chain);
  const co = ann.found('Acme');
  const rest: Phone[] = [];
  for (const [name, shares] of others) {
    const one = await Phone.of(name);
    one.member.on(chain);
    ann.member.give(co, one.member, shares);
    one.member.as(({ books }) => books.lookFor(co));
    rest.push(one);
  }
  const all = [ann, ...rest];
  const meet = async (): Promise<void> => {
    await allMeet(all.map(({ member }) => member), co);
    await tend(...all);
  };
  await meet();
  for (const one of rest) one.tap('Acme');
  return { co, ann, rest, all, meet };
}
/** …and its shares are on Chia. */
async function onChia(...others: [name: string, shares: number][]): Promise<Awaited<ReturnType<typeof company>>> {
  const all = await company(...others);
  const { ann, rest, meet } = all;
  ann.type('company-code', 'acme');
  await ann.do('PUT THEM ON CHIA');
  if (rest.length) {
    await meet();
    for (const one of rest) await one.do('YES, MINE GO THERE');
    await meet();
    await ann.do('MAKE THE 100 SHARES');
  }
  chain.block();
  await skip(MINUTE);
  await meet();
  expect(ann.member.company(all.co)).toMatchObject({ chia: { code: 'ACME' }, unread: false });
  return all;
}

describe('the shares of a company', () => {
  it('go to Chia at once where whoever founded it has all of them', async () => {
    const { ann, co } = await company();
    expect(part(ann, 'ON CHIA')).toMatch(/^So far its shares are in this book alone/);
    // The name is looked up first, and what it takes; nothing is signed before they said so twice.
    expect(await ann.ask('PUT THEM ON CHIA')).toMatch(/short name of three to five letters/);
    ann.type('company-code', 'beam');
    expect(await ann.ask('PUT THEM ON CHIA')).toMatch(/^A short name is three to five letters, A to Z, and none that goods/);
    ann.type('company-code', 'acme');
    const lines = ann.member.company(co)!.counts.size;
    expect(await ann.ask('PUT THEM ON CHIA')).toMatch(/^Make the 100 shares of Acme on Chia's test network, as ACME\? It takes 0\.00055 TXCH out of your wallet, and nobody can undo it\. Whoever has its book can see which wallet is yours/);
    expect([ann.member.company(co)!.counts.size, chain.waits.length]).toEqual([lines, 0]);
    // They change their mind: it is as it was.
    ann.type('company-code', 'acmee');
    expect([ann.has('⚠ CONFIRM'), ann.has('GIVE')]).toEqual([false, true]);
    ann.type('company-code', 'acme');
    expect(await ann.do('PUT THEM ON CHIA')).toMatch(/^The shares are on their way to Chia\./);
    expect(chain.waits.map(({ what }) => what)).toEqual([`found ${co}`]);
    await tend(ann);
    expect(ann.says()).toMatch(/^The shares are on their way to Chia\./);
    expect(part(ann, 'ON CHIA')).toMatch(/^⏳ Its shares are on their way to Chia's test network, as ACME\.$/);
    expect([ann.has('GIVE'), ann.has('TRY IT AGAIN')]).toEqual([false, false]);
    chain.block();
    await skip(20_000);
    await tend(ann);
    expect(part(ann, 'ON CHIA')).toMatch(/^They are on Chia's test network as ACME since /);
    expect(part(ann, 'SHARES')).toMatch(/^⭐ Ann \(you\) \S+ 100 /);
    expect(ann.says()).toBe(''); // (it no longer says that they are on their way)
    expect(ann.text()).not.toMatch(/⚠️/);
    expect(ann.member.news()).toEqual(["🚀 The shares of Acme are on Chia's test network now, as ACME."]);
    ann.tap('COPY WHAT A WALLET KNOWS THEM BY');
    expect(ann.copied).toEqual([ann.member.company(co)!.chia!.asset]);
    // It says where one can sell some, unless the node is on no test network any more.
    const isToldWhere = (): boolean => part(ann, 'ON CHIA').includes('They are bought and sold on the MARKET, at a computer desk.');
    expect(isToldWhere()).toBe(true);
    ann.member.as(({ pay }) => pay.setPayLane(null));
    expect(isToldWhere()).toBe(false);
  });

  it('go there as soon as everybody says so, and until then those who did can do nothing with theirs', async () => {
    const { co, ann, rest: [ben, cid], all, meet } = await company(['Ben', 30], ['Cid', 10]);
    expect(part(ben, 'ON CHIA')).toMatch(/Ann founded it, and can begin with that\.$/);
    expect(ben.html()).not.toContain('company-code');
    // (Nobody is asked to say yes to a name that is taken.)
    const eve = await Phone.of('Eve');
    eve.member.on(chain);
    eve.found('Evil');
    eve.type('company-code', 'EVIL');
    await eve.do('PUT THEM ON CHIA');
    chain.block();
    ann.type('company-code', 'EVIL');
    expect(await ann.ask('PUT THEM ON CHIA')).toBe('Another company has this short name already. Pick another one.');
    ann.type('company-code', 'ACME');
    expect(await ann.ask('PUT THEM ON CHIA')).toMatch(/^Shall your 60 shares of Acme go to your wallet on Chia's test network, as ACME, as soon as everybody's do\? Until then, for 3 days at most/);
    expect(await ann.ask('⚠ CONFIRM')).toBe("Yours go there as soon as everybody's do.");
    await meet();
    expect(part(ann, 'ON CHIA')).toMatch(/Ben \(30\) and Cid \(10\) have not yet\. There is time until .* Yours are among them\. Until then you can't give them away or say yes with them\./);
    expect(ann.has('GIVE')).toBe(false);
    expect(part(ben, 'ON CHIA')).toMatch(/You \(30\) and Cid \(10\) have not yet\./);
    expect(ben.member.news().filter((news) => news.includes('Chia'))).toEqual([expect.stringMatching(/^🚀 The shares of Acme are to go to Chia's test network, as ACME\. Say in VENTURES if yours do, by /)]);
    expect(await ben.do('YES, MINE GO THERE AS ACME')).toBe("Yours go there as soon as everybody's do.");
    await meet();
    expect(part(ann, 'ON CHIA')).toMatch(/Cid \(10\) has not yet\./);
    expect(ann.has('MAKE THE 100 SHARES')).toBe(false);
    await cid.do('YES, MINE GO THERE');
    await meet();
    expect(part(cid, 'ON CHIA')).toMatch(/^Everybody says that their shares go to Chia's test network, as ACME\. Now Ann has to make them there, by /);
    expect(ann.member.news().at(-1)).toMatch(/^🚀 Everybody who has shares of Acme said yes: you can make them on Chia now, in VENTURES, by /);
    expect(await ann.ask('MAKE THE 100 SHARES')).toMatch(/It takes 0\.00071 TXCH out of your wallet, and nobody can undo it\. They go to you \(60\), Ben \(30\) and Cid \(10\)\.$/);
    expect(await ann.ask('⚠ CONFIRM')).toMatch(/on their way to Chia/);
    await meet();
    expect(part(ben, 'ON CHIA')).toMatch(/^⏳ Its shares are on their way/);
    chain.block();
    await skip(20_000);
    await meet();
    for (const one of all) {
      expect(part(one, 'ON CHIA'), one.member.name).toMatch(/^They are on Chia's test network as ACME since /);
      expect([...one.member.company(co)!.shares.values()]).toEqual([60, 30, 10]);
    }
  });

  it('stay where they are if the network takes no more of it, and it can be tried again', async () => {
    const { ann, co } = await company();
    // Another company was faster with the name.
    const eve = await Phone.of('Eve');
    eve.member.on(chain);
    eve.found('Evil');
    ann.type('company-code', 'ACME');
    await ann.ask('PUT THEM ON CHIA');
    eve.type('company-code', 'ACME');
    await eve.do('PUT THEM ON CHIA');
    chain.block();
    expect(await ann.ask('⚠ CONFIRM')).toBe('Another company has this short name already. Pick another one.');
    await tend(ann);
    expect(part(ann, 'ON CHIA')).toMatch(/^Its shares are not on Chia's test network as ACME yet\. Try it again\. ⚠️ Another company has this short name already\. Pick another one\./);
    ann.type('company-code', 'ACME');
    expect(await ann.ask('ANOTHER SHORT NAME')).toBe('Another company has this short name already. Pick another one.');
    // With another one, and it gets lost on its way.
    ann.type('company-code', 'ACMEE');
    expect(await ann.do('ANOTHER SHORT NAME')).toMatch(/on their way/);
    chain.lose();
    await tend(ann);
    expect(part(ann, 'ON CHIA')).toMatch(/^⏳ Its shares are on their way to Chia's test network, as ACMEE\.$/);
    await skip(31 * MINUTE);
    await tend(ann);
    expect(part(ann, 'ON CHIA')).toMatch(/^Its shares should be on Chia's test network as ACMEE by now, and are not\. Try it again\./);
    const { moving } = ann.member.company(co)!;
    expect(await ann.do('TRY IT AGAIN')).toMatch(/on their way/);
    expect(await ann.ask('TRY IT AGAIN').catch((e: Error) => e.message)).toMatch(/^no TRY IT AGAIN/);
    chain.block();
    await skip(MINUTE);
    await tend(ann);
    expect(ann.member.company(co)!.chia).toMatchObject({ code: 'ACMEE', id: moving!.moved!.line });
    expect(ann.member.company(co)!.doubts).toEqual([]);
  });

  it('are not made of what is no longer so by the time that they confirm it', async () => {
    const { ann, co } = await company();
    ann.type('company-code', 'ACME');
    await ann.ask('PUT THEM ON CHIA');
    const ben = await Phone.of('Ben');
    ann.member.give(co, ben.member, 5); // in another window
    expect(await ann.ask('⚠ CONFIRM')).toBe('Something has changed in its book meanwhile. Look at it again.');
    expect([chain.waits.length, ann.member.company(co)!.moving]).toEqual([0, undefined]);
  });

  it('say why, if the node can\'t do it', async () => {
    const { ann } = await company();
    ann.type('company-code', 'ACME');
    ann.member.on(chain, '');
    expect(await ann.ask('PUT THEM ON CHIA')).toBe('Your node has no wallet on Chia. The Bank can make you one.');
    ann.member.on(chain);
    chain.has.set('Ann', 0);
    expect(await ann.ask('PUT THEM ON CHIA')).toBe("Your wallet has no test coins for the network's fee. Get some in the Bank first.");
    chain.has.set('Ann', 1e9);
    chain.instead.set('check', [null, { ok: true }]);
    expect(await ann.ask('PUT THEM ON CHIA')).toBe("This computer's node does not answer. Try again in a moment.");
    expect(await ann.ask('PUT THEM ON CHIA')).toMatch(/One of the two is out of date/);
    // While the node is at it nothing else is begun, but for leaving the page: then nothing is said of it later.
    ann.tap('PUT THEM ON CHIA');
    expect(ann.says()).toBe('⏳ Your node looks up what that takes…');
    ann.tap('REMOVE');
    expect(ann.has('⚠ CONFIRM')).toBe(false);
    ann.tap('ALL COMPANIES');
    ann.tap('Acme');
    await pass(10);
    expect([ann.says(), ann.has('⚠ CONFIRM')]).toEqual(['', false]);
  });

  it('are nothing that a game says anything of whose node is on no test network, until there is something', async () => {
    const { ann, rest: [ben], co, meet } = await company(['Ben', 30]);
    ben.member.on(null);
    ann.member.on(null);
    expect([part(ann, 'ON CHIA'), part(ben, 'ON CHIA')]).toEqual(['', '']);
    ann.member.on(chain);
    ann.type('company-code', 'ACME');
    await ann.do('PUT THEM ON CHIA');
    await meet();
    expect([part(ben, 'ON CHIA'), ben.member.news().filter((news) => news.includes('Chia'))]).toEqual(['', []]);
    ben.member.on(chain);
    await meet();
    await ben.do('YES, MINE GO THERE');
    await meet();
    await ann.do('MAKE THE 100 SHARES');
    chain.block();
    ben.member.on(null);
    await skip(MINUTE);
    await meet();
    expect(part(ben, 'SHARES')).toMatch(/^⚠️ Its shares may be on Chia's test network\. Your node doesn't run on that one, so this game can't read how they stand\. What it says here is the last that this game knows\. ⭐|^⚠️ .* 👤 Ann/);
    expect([ben.has('GIVE'), ben.has('SEND')]).toEqual([false, false]);
    expect(ben.member.company(co)!.unread).toBe(true);
  });
});

describe('shares on Chia', () => {
  it('are sent on to who has shown their wallet, or to any address', async () => {
    const { co, ann, rest: [ben], meet } = await onChia(['Ben', 30]);
    ann.type('company-shares', '5');
    expect(await ann.ask('SEND')).toMatch(/^Pick who gets them, or paste the address of their wallet\. It begins with txch1/);
    ann.type('company-send-to', ben.member.key).type('company-send-address', 'txch1x');
    expect(await ann.ask('SEND')).toMatch(/not both/);
    ann.type('company-send-address', '');
    for (const none of ['', '0', '1.5', '-5']) {
      ann.type('company-shares', none);
      expect(await ann.ask('SEND'), none).toBe('Say how many, in whole shares.');
    }
    ann.type('company-shares', '71');
    expect(await ann.ask('SEND')).toBe('Your wallet can send 70 shares at once just now, and no more.');
    ann.type('company-shares', '5');
    expect(await ann.ask('SEND')).toMatch(/^Send 5 shares of Acme to Ben \(key \S+\)\? You can't take them back\. It takes 0\.0003 TXCH out of your wallet\.$/);
    expect(await ann.ask('⚠ CONFIRM')).toBe('5 shares are on their way to Chia. That takes a few minutes, and half an hour at most.');
    chain.block();
    await skip(MINUTE);
    await meet();
    expect([...ben.member.company(co)!.shares.values()]).toEqual([65, 35]);
    // To somebody who is not in the company yet: they look it up by its link, and show that the shares are theirs.
    const dee = await Phone.of('Dee');
    dee.member.on(chain);
    ann.type('company-shares', '1').type('company-send-address', `txch1${homeOf('Dee')}`);
    expect(await ann.ask('SEND')).toMatch(/^Send 1 share of Acme to the wallet txch1\S+…\S+\?/);
    expect(await ann.ask('⚠ CONFIRM')).toMatch(/^1 share is on its way to Chia\./);
    await tend(ann);
    expect(ann.says()).toMatch(/^1 share is on its way/);
    chain.block();
    await skip(20_000);
    await meet();
    expect(ann.says()).toBe('');
    expect(part(ann, 'SHARES')).toMatch(/ 64 👤 Ben \S+ 35 👛 in wallets that nobody has shown here, or for sale in parts 1 /);
    dee.member.as(({ books }) => books.lookFor(co));
    await allMeet([ann.member, dee.member], co);
    dee.tap('Acme');
    await tend(dee);
    expect(part(dee, 'SHARES')).toMatch(/👛 There is 1 share of it in your wallet\. Show the others that it is yours, and you have a vote with it\./);
    expect(await dee.ask('IT IS MINE')).toMatch(/^Show the others that the 1 share of Acme in your wallet is yours\?/);
    expect(await dee.ask('⚠ CONFIRM')).toBe('Your shares have a vote now.');
    await allMeet([ann.member, dee.member], co);
    await tend(ann, dee);
    expect(ann.member.company(co)!.shares.get(dee.member.key)).toBe(1);
    expect([dee.has('IT IS MINE'), dee.has('APPOINT')]).toEqual([false, true]);
  });

  it('have a vote, and what they say is decided once Chia has it', async () => {
    const { co, ann, rest: [ben, cid], meet } = await onChia(['Ben', 30], ['Cid', 30]);
    ann.met = [ben.member];
    ann.type('company-hire', ben.member.key);
    expect(ann.tap('APPOINT')).toMatch(/That is 40 of the 51 it takes, so others have to say yes as well\.$/);
    ann.tap('⚠ CONFIRM');
    await meet();
    expect(part(ben, 'ASKED')).toMatch(/SAY YES 40 of 100 shares say yes, 51 are needed\./);
    expect(ben.tap('SAY YES')).toMatch(/with your 30 shares .* That is enough: it counts once somebody has it on Chia\.$/);
    ben.tap('⚠ CONFIRM');
    await meet();
    expect(part(cid, 'ASKED')).toMatch(/70 of 100 shares say yes, 51 are needed\. .* Enough shares say yes\. It counts as soon as somebody with a share has it on Chia/);
    expect(cid.member.news().at(-1)).toMatch(/^🚀 Acme asks its shareholders/); // Cid can still say yes, too
    expect(ann.member.news().at(-1)).toMatch(/^🚀 Enough shares of Acme say yes: shall Ben be a manager\? It is decided as soon as somebody with a share has that on Chia, in VENTURES\.$/);
    expect(await cid.ask('HAVE IT DECIDED')).toMatch(/^Have it on Chia that this is decided\? It counts from then on, if those who said yes still have 51 shares at that moment\. It takes 0\.00021 TXCH out of your wallet\.$/);
    expect(await cid.ask('⚠ CONFIRM')).toMatch(/^That is on its way to Chia\./);
    await meet();
    expect(part(cid, 'ASKED')).toMatch(/⏳ That it is decided is on its way to Chia\. It counts as soon as it is there\.$/);
    // (That is what Cid says. Nobody has to wait for it.)
    for (const one of [ann, ben]) {
      expect(part(one, 'ASKED'), one.member.name).toMatch(/⏳ Cid says that this is on its way to Chia\. It counts as soon as it is there\. If that takes too long, have it decided yourself\. ⛓ HAVE IT DECIDED/);
    }
    expect([ben, cid].map(({ member }) => member.news().some((news) => news.startsWith('🚀 Enough shares of Acme say yes')))).toEqual([true, false]);
    chain.block();
    await skip(20_000);
    await meet();
    for (const one of [ann, ben, cid]) expect(part(one, 'ASKED'), one.member.name).toMatch(/✓ YES/);
    expect(cid.says()).toBe('');
    await skip(DAY);
    await tend(ann, ben, cid);
    expect(ben.member.company(co)!.managers.map(({ who }) => who)).toEqual([ann.member.key, ben.member.key]);
  });

  it('have none in a wallet that holds no whole one any more', async () => {
    const { co, ann } = await onChia();
    const { asset } = ann.member.company(co)!.chia!;
    const dee = await Phone.of('Dee');
    dee.member.on(chain).as(({ books }) => books.lookFor(co));
    chain.move(asset, 'Ann', 'Dee', 1_000);
    chain.block();
    await allMeet([ann.member, dee.member], co);
    dee.tap('Acme');
    await tend(dee);
    expect(dee.has('IT IS MINE')).toBe(true);
    chain.move(asset, 'Dee', 'Ann', 1);
    chain.block();
    expect(await dee.ask('IT IS MINE')).toBe('It takes a whole share in your wallet, and there is none yet.');
  });

  it('are left alone where something has changed since the page was painted', async () => {
    const { co, ann, rest: [ben], meet } = await onChia(['Ben', 30]);
    const id = ann.member.hire(co, ben.member);
    const step = <T>(one: Phone, what: Parameters<typeof one.member.as<T>>[0]): T => one.member.as(what);
    const move = await step(ann, ({ moves }) => moves.haveDecided(co, id));
    await meet();
    await ben.do('HAVE IT DECIDED');
    chain.block();
    await skip(20_000);
    await meet();
    expect(ann.member.company(co)!.asks[0].state).toBe('passed');
    expect('go' in move && await ann.member.as(move.go)).toEqual({ say: 'Something has changed in its book meanwhile. Look at it again.' });
    expect(chain.waits).toEqual([]);
    // Nobody has looked at the chain for hours: more may have happened there.
    await skip(3 * 60 * MINUTE);
    const none = { say: "This game can't tell just now how its shares stand on Chia." };
    expect(await step(ann, ({ moves }) => moves.sendOn(co, ben.member.key, 1, String))).toEqual(none);
    expect(await step(ann, ({ moves }) => moves.showMine(co, 'Ann'))).toEqual(none);
    expect(await step(ann, ({ moves }) => moves.goThere(co, 'ACME', String))).toEqual({ say: 'Its shares are on Chia already.' });
  });

  it('decide it at another try, where the first one failed', async () => {
    const { ann, meet } = await onChia(['Ben', 30]);
    const cid = await Phone.of('Cid');
    ann.met = [cid.member];
    ann.type('company-hire', cid.member.key);
    ann.sure('APPOINT');
    await meet();
    chain.instead.set('decide', [{ ok: false, why: 'chain', error: 'no answer' }]);
    expect(await ann.do('HAVE IT DECIDED')).toBe('The Chia network does not answer just now. Try again in a moment.');
    expect(ann.has('HAVE IT DECIDED')).toBe(true);
    expect(await ann.do('HAVE IT DECIDED')).toMatch(/on its way/);
    chain.lose();
    expect(ann.has('HAVE IT DECIDED')).toBe(false);
    await skip(31 * MINUTE);
    await meet();
    await ann.do('HAVE IT DECIDED');
    chain.block();
    await skip(20_000);
    await meet();
    expect(part(ann, 'ASKED')).toMatch(/✓ YES/);
  });
});

describe('a node that gives no answer', () => {
  it('may have sent shares all the same: nobody sends them twice unaware', async () => {
    const { co, ann, rest: [ben], meet } = await onChia(['Ben', 30]);
    const ask = async (shares: string): Promise<string> => (ann.type('company-shares', shares).type('company-send-to', ben.member.key), ann.ask('SEND'));
    const has = (): number[] => [...ben.member.company(co)!.shares.values()];
    const none = 'Your node gave no answer. It may have sent them all the same: see in half an hour how many you have, before you send any again.';
    chain.instead.set('send', ['unheard']);
    expect(await ask('5')).toMatch(/^Send 5 shares of Acme to Ben/);
    expect(await ann.ask('⚠ CONFIRM')).toBe(none);
    expect(ann.has('SEND')).toBe(false); // (first the wallet is looked into anew)
    await tend(ann);
    expect(await ann.ask('SEND')).toMatch(/^Pick who gets them/); // (nothing is left there that a second tap would send)
    expect(await ask('2')).toMatch(/^⚠️ Your node gave no answer the last time, and may have sent 5 shares already\. Send 2 shares of Acme to Ben/);
    chain.block();
    await skip(MINUTE);
    await meet();
    expect(has()).toEqual([65, 35]);
    expect(await ask('1')).toMatch(/^Send 1 share of Acme to Ben/); // (they are gone: so they were sent)
    // Another time nothing was sent. Half an hour later that is for sure.
    chain.instead.set('send', [null]);
    expect(await ann.ask('⚠ CONFIRM')).toBe(none.replace('them', 'it'));
    await tend(ann);
    expect(await ask('1')).toMatch(/^⚠️ .* may have sent 1 share already\. Send 1 share/);
    chain.block();
    await skip(31 * MINUTE);
    await meet();
    expect(await ask('1')).toMatch(/^Send 1 share of Acme to Ben/);
    expect(await ann.ask('⚠ CONFIRM')).toBe('1 share is on its way to Chia. That takes a few minutes, and half an hour at most.');
    chain.block();
    await skip(MINUTE);
    await meet();
    expect(has()).toEqual([64, 36]);
  });

  it('is asked by the same word again, so that nothing is there twice', async () => {
    const all = await company();
    const { co, ann } = all;
    const silent = /^Your node gave no answer, so it may have gone out or not\. Try it again if nothing comes of it: it never goes out twice\.$/;
    const waits = /^Your wallet waits for something else to reach Chia\./;
    const said = (kind: string): number => JSON.parse(ann.member.game.kept.get('ssf-company-books')!).flat().filter(({ k }: { k: string }) => k === kind).length;
    // The shares, which it did send, …
    chain.instead.set('found', ['unheard']);
    ann.type('company-code', 'ACME');
    expect(await ann.do('PUT THEM ON CHIA')).toMatch(silent);
    expect(part(ann, 'ON CHIA')).toMatch(/^Its shares are not on Chia's test network as ACME yet\. Try it again\. ⚠️ Your node gave no answer/);
    await tend(ann);
    expect(await ann.ask('TRY IT AGAIN')).toMatch(waits);
    chain.block();
    await skip(MINUTE);
    await tend(ann);
    expect(part(ann, 'ON CHIA')).toMatch(/^They are on Chia's test network as ACME/);
    expect([said('moved'), chain.left.length]).toEqual([1, 1]);
    // …and a decision, which it didn't.
    const ben = await Phone.of('Ben');
    ann.met = [ben.member];
    ann.type('company-hire', ben.member.key);
    ann.sure('APPOINT');
    const line = (of: string): string => (chain.asked.filter(({ ask }) => ask.op === of).at(-1)!.ask as { line: string }).line;
    // (What she said of it half an hour ago, by something else, is not that word.)
    const [{ asks: [{ id }], chia }] = [ann.member.company(co)!];
    const before = ann.member.sign(() => ({ line: { v: 1, k: 'done', co, by: ann.member.key, at: ann.member.me().now, to: id, yes: [], as: [chia!.wallets[0].line, id] } }));
    await skip(31 * MINUTE);
    await tend(ann);
    chain.instead.set('decide', [null, 'unheard']);
    for (let time = 0; time < 2; time += 1) {
      expect(await ann.do('HAVE IT DECIDED')).toMatch(silent);
      expect(line('decide')).not.toBe(before);
      await skip(5_000);
    }
    expect(await ann.ask('HAVE IT DECIDED')).toMatch(waits); // (now it is on its way)
    chain.block();
    await skip(MINUTE);
    await tend(ann);
    expect(ann.member.company(co)!.asks).toMatchObject([{ state: 'passed' }]);
    expect([said('done'), chain.left.length]).toEqual([1, 2]); // (her last word is kept, and no other)
  });
});

describe('the page warns', () => {
  it('of a name that another company had first, and of what this game has not heard of', async () => {
    const { ann, co, meet } = await onChia(['Ben', 40]);
    const eve = await Phone.of('Eve');
    eve.member.on(chain);
    const other = eve.found('Acme');
    // Her node lets her take the name all the same.
    chain.instead.set('code', [{ ok: true, height: 1 }]);
    eve.type('company-code', 'ACME');
    expect(await eve.ask('PUT THEM ON CHIA')).toMatch(/Another company has this short name already/);
    expect(eve.member.company(other)!.chia).toBeUndefined();
    // Ann has something decided and tells nobody.
    const game = ann.member.company(co)!;
    chain.leave({ company: co, line: 'x'.repeat(43), sig: 'y', from: homeOf('Ann') });
    chain.block();
    await skip(11 * MINUTE);
    await meet();
    expect(part(ann, 'ON CHIA')).toMatch(/⚠️ Something was decided in it on .* that this game has not heard of\. Somebody who is in it can tell\./);
    expect(game.chia!.isFirst).toBe(true);
  });
});
