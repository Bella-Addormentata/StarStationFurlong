// companyChain.ts: when a game asks its node for what is on Chia of the companies that it knows, for what, and what it keeps.

import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { TESTNET11 } from './chiaNetwork';
import { Member, allMeet, decided, readCode } from './companyTestKit';
import { beginGames, chanceIs, endGames, pass, skip } from './marketTestKit';
import { SharesChain, homeOf, proofOf } from './sharesTestKit';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
let chain: SharesChain;
beforeAll(readCode, 60_000);
beforeEach(() => {
  beginGames();
  let n = 0;
  chanceIs(() => (n = (n * 16807 + 11) % 2147483647) / 2147483647);
  chain = new SharesChain(() => Date.now());
});
afterEach(endGames);

/** What they were asked since the last time, by the node of this wallet. */
let seen = 0;
beforeEach(() => { seen = 0; });
function asked(wallet: string): string[] {
  const all = chain.asked.slice(seen).filter((one) => one.wallet === wallet).map(({ ask }) => ask.op);
  seen = chain.asked.length;
  return all;
}
/** Their game looks after its companies once a second for so long. */
async function play(member: Member, seconds: number): Promise<void> {
  for (let second = 0; second < seconds; second += 1) {
    member.tend();
    await pass(1_000);
  }
}
/** Ann signs that all of her shares go to Chia, and that she makes them. Her node hasn't heard of that yet. */
function signed(ann: Member, co: string, code = 'ACME'): string {
  ann.sign(({ book }) => book.goToChia(ann.company(co)!, ann.me(), code, proofOf(ann.name, co, ann.key)));
  const goes = ann.company(co)!.moving!.goes;
  return ann.sign(() => ({ line: { v: 1, k: 'moved', co, by: ann.key, at: ann.me().now, of: [...goes] } }));
}
/** …and makes them. */
async function founded(name = 'Acme', code = 'ACME'): Promise<{ ann: Member; co: string }> {
  const ann = (await Member.make('Ann')).on(chain);
  const co = ann.found(name);
  const line = signed(ann, co, code);
  await make(ann, co, line, code);
  return { ann, co };
}
async function make(ann: Member, co: string, line: string, code: string): Promise<void> {
  const { markBytes } = await import('./companyOnChia');
  const sig = ann.as(({ keypair }) => keypair.signIdentity(markBytes('testnet11', co, line)));
  expect(chain.answer(ann.name, { op: 'found', fee: 1e12, company: co, line, by: ann.key, sig, code, hands: [{ to: homeOf(ann.name), shares: 100 }] })).toMatchObject({ ok: true });
  chain.block();
}

it('nothing is asked for before the shares of a company are to go there', async () => {
  const [ann, ben] = [(await Member.make('Ann')).on(chain), (await Member.make('Ben')).on(chain)];
  const co = ann.found('Acme');
  ann.give(co, ben, 40);
  ann.hire(co, ben);
  await allMeet([ann, ben], co);
  await play(ann, 60);
  expect(chain.asked).toEqual([]);
  expect(ann.game.kept.get('ssf-company-chia') ?? '[]').toBe('[]');
});

it('what it takes is asked for in turn, and kept', async () => {
  const { ann, co } = await founded();
  ann.found('Another'); // (nothing of that one is there)
  asked('Ann');
  ann.tend();
  ann.tend();
  await pass(10);
  expect(ann.company(co)).toMatchObject({ unread: false, chia: { code: 'ACME', height: chain.height }, shares: new Map([[ann.key, 100]]) });
  expect(JSON.parse(ann.game.kept.get('ssf-company-chia')!).map(([one]: [string]) => one)).toEqual([co]);
  // (What was made comes first, then whose wallet that is, what was made for it, what was decided by those who have some.)
  expect(asked('Ann')).toEqual(['marks', 'proven', 'founded', 'marks', 'held']);
  await play(ann, 15);
  expect(asked('Ann')).toEqual([]);
  // The page is loaded anew, a while later: what can't change is known, and what can is asked for again.
  chain.block(40);
  await skip(10 * MINUTE);
  ann.tend();
  await pass(10);
  expect(asked('Ann')).toEqual(['marks', 'founded', 'held']);
  await ann.reload();
  expect(ann.company(co)).toMatchObject({ unread: false, chia: { code: 'ACME' } });
  await play(ann, 5);
  expect(asked('Ann')).toEqual([]);
  await skip(DAY);
  expect(ann.company(co)).toMatchObject({ unread: true, chia: { code: 'ACME' } }); // that was long ago: more may have happened
  ann.tend();
  await pass(10);
  expect(asked('Ann')).toEqual(['marks', 'held']);
  expect(ann.company(co)!.unread).toBe(false);
});

it('it is asked for often where something is on its way, or the page is open, and else now and then', async () => {
  const { ann, co } = await founded();
  await play(ann, 5);
  /** How many times the marks were asked for in ten minutes. */
  const often = async (): Promise<number> => {
    asked('Ann');
    await play(ann, 600);
    return asked('Ann').filter((op) => op === 'marks').length;
  };
  // (The founder's word that they are made was just now, but they are there.)
  expect(await often()).toBeLessThanOrEqual(1);
  ann.as(({ chain: { lookAt } }) => lookAt(co));
  expect(await often()).toBe(10);
  ann.as(({ chain: { sentOff } }) => sentOff(co));
  expect(await often()).toBe(30);
  await skip(HOUR);
  ann.as(({ chain: { lookAt } }) => lookAt(''));
  expect(await often()).toBeLessThanOrEqual(2);
});

it('it looks for shares that somebody else makes just now, until it is too late for them', async () => {
  const [ann, ben] = [(await Member.make('Ann')).on(chain), (await Member.make('Ben')).on(chain)];
  const co = ann.found('Acme');
  ann.give(co, ben, 40);
  await allMeet([ann, ben], co);
  ben.as(({ books }) => books.lookFor(co));
  await allMeet([ann, ben], co);
  for (const one of [ann, ben]) one.sign(({ book }) => book.goToChia(one.company(co)!, one.me(), 'ACME', proofOf(one.name, co, one.key)));
  await allMeet([ann, ben], co);
  ann.sign(({ book }) => book.makeShares(ann.company(co)!, ann.me()));
  await allMeet([ann, ben], co);
  asked('Ben');
  await play(ben, 200);
  expect(asked('Ben').filter((op) => op === 'marks').length).toBeGreaterThanOrEqual(9);
  // They never come: it goes on asking now and then, until they couldn't be any that count.
  await skip(HOUR);
  await play(ben, 5);
  expect(asked('Ben')).toEqual(['marks']);
  expect(ben.company(co)!.mayBeThere).toBe(true);
  await skip(5 * DAY);
  await play(ben, 5);
  expect(ben.company(co)).toMatchObject({ mayBeThere: false, unread: false, chia: undefined });
  asked('Ben');
  await skip(HOUR);
  await play(ben, 5);
  expect(asked('Ben')).toEqual([]);
});

it('a node that gives no answer is asked less and less often, and the rest goes on', async () => {
  const { ann, co } = await founded();
  asked('Ann');
  chain.instead.set('founded', Array.from({ length: 100 }, () => ({ ok: false, why: 'chain', error: 'no' })));
  await play(ann, 600);
  const ops = asked('Ann');
  expect(ops.filter((op) => op === 'founded').length).toBeLessThanOrEqual(6);
  expect(ops.slice(0, 3)).toEqual(['marks', 'proven', 'founded']);
  expect(ann.company(co)).toMatchObject({ unread: true, chia: undefined });
  chain.instead.clear();
  await play(ann, 600);
  expect(ann.company(co)).toMatchObject({ unread: false, chia: { code: 'ACME' } });
  // An answer that lacks what it should have is none.
  await skip(HOUR);
  chain.instead.set('marks', [{ ok: true }, { ok: true, height: 7 }, { ok: true, marks: 'x', height: 7 }]);
  chain.instead.set('held', [{ ok: true, height: 7, held: [] }, { ok: true, held: [1] }]);
  await play(ann, 5);
  expect(ann.company(co)).toMatchObject({ unread: true, shares: new Map([[ann.key, 100]]) });
  await play(ann, 600);
  expect(ann.company(co)).toMatchObject({ unread: false, shares: new Map([[ann.key, 100]]) });
});

it('an answer that says too little is none', async () => {
  const { ann, co } = await founded();
  const ben = await Member.make('Ben');
  const has = (): number | undefined => ann.company(co)!.shares.get(ann.key);
  // Whose the wallets are, …
  chain.instead.set('proven', [{ ok: true, proven: [] }]);
  await play(ann, 5);
  expect(ann.company(co)!.unread).toBe(true);
  await play(ann, 40);
  expect(ann.company(co)!.unread).toBe(false);
  // …what is in them, …
  chain.move(ann.company(co)!.chia!.asset, 'Ann', 'Ben', 30_000);
  chain.block();
  await skip(11 * MINUTE);
  await play(ann, 5);
  expect(has()).toBe(70);
  await skip(11 * MINUTE);
  chain.instead.set('held', [{ ok: true, height: 7, held: [] }]);
  await play(ann, 5);
  expect(has()).toBe(70);
  // …and what those had who decided something.
  chain.instead.set('decided', [{ ok: true, height: 9, mark: { line: 'x', height: 5, at: 1, from: homeOf('Ann'), units: 1_000 }, held: [] }]);
  await decided(chain, [ann], co, ann.hire(co, ben));
  expect(ann.company(co)).toMatchObject({ unread: true, asks: [{ state: 'open' }] });
  await play(ann, 40);
  expect(ann.company(co)).toMatchObject({ unread: false, asks: [{ state: 'passed', count: 70 }] });
});

it('a node that is silent is left alone for half a minute, however much there is to ask', async () => {
  const ann = (await Member.make('Ann')).on(chain);
  for (let nth = 0; nth < 10; nth += 1) signed(ann, ann.found(`Acme ${nth}`));
  for (const op of ['marks', 'proven'] as const) chain.instead.set(op, Array(100).fill(null));
  asked('Ann');
  ann.tend();
  await pass(10);
  expect(asked('Ann')).toHaveLength(3);
  await play(ann, 28);
  expect(asked('Ann')).toEqual([]);
  await play(ann, 4);
  expect(asked('Ann')).toHaveLength(3);
});

it('what was read on one test network says nothing of another one', async () => {
  const { ann, co } = await founded();
  await play(ann, 5);
  const other = { ...TESTNET11, id: 'testnet12' as 'testnet11' };
  ann.as(({ pay }) => pay.setPayLane({ net: () => other, ask: () => Promise.reject(new Error('not here')) }));
  chain.instead.set('marks', Array(100).fill({ ok: true, net: 'testnet12', height: 9, marks: [] }));
  await skip(11 * MINUTE);
  await play(ann, 5);
  expect(ann.company(co)).toMatchObject({ unread: true });
  chain.instead.clear();
  ann.on(chain);
  await play(ann, 60);
  expect(ann.company(co)).toMatchObject({ unread: false, chia: { code: 'ACME' } });
});

it('a game whose node is on no test network asks for nothing, and goes by nothing that it had read long ago', async () => {
  const { ann, co } = await founded();
  await play(ann, 5);
  ann.on(null);
  asked('Ann');
  await play(ann, 60);
  expect(ann.company(co)!.unread).toBe(false); // it was read a moment ago
  await skip(2 * HOUR);
  await play(ann, 60);
  expect(chain.asked.slice(seen)).toEqual([]);
  expect(ann.company(co)).toMatchObject({ unread: true, chia: { code: 'ACME' } });
});

it('it counts what is in many wallets as of one block', async () => {
  const { ann, co } = await founded();
  await play(ann, 2);
  const { asset } = ann.company(co)!.chia!;
  // 150 wallets that had a share each, all of them Ann's: more than one question can name.
  for (let nth = 0; nth < 150; nth += 1) {
    const wallet = `w${nth}`;
    chain.move(asset, nth ? `w${nth - 1}` : 'Ann', wallet, 1_000);
    chain.block();
    ann.sign(({ book }) => book.speakFor(ann.company(co)!, ann.me(), 'Ann', proofOf(wallet, co, ann.key), chain.height));
  }
  await skip(11 * MINUTE);
  asked('Ann');
  await play(ann, 150);
  expect(asked('Ann').length).toBeLessThan(20); // (a hundred at a time: what each of them held then, and now)
  // Once all of that lies deep in the chain, only what is in them now is asked for.
  chain.block(40);
  for (let time = 0; time < 2; time += 1) {
    await skip(11 * MINUTE);
    asked('Ann');
    await play(ann, 120);
  }
  const held = (): unknown[] => chain.asked.slice(seen).flatMap(({ ask }) => (ask.op === 'held' ? [[ask.homes.length, ask.at]] : []));
  const holders = (): unknown[] => ann.company(co)!.chia!.wallets.filter(({ units }) => units).map(({ home, units }) => [home, units]);
  expect(held()).toEqual([[100, undefined], [51, chain.height]]);
  expect(holders()).toEqual([[homeOf('w149'), 1_000], [homeOf('Ann'), 99_000]]);
  // Where the node falls silent halfway, all of it is asked for anew later: a share can be in another wallet by then.
  await skip(11 * MINUTE);
  asked('Ann');
  const [then, homes] = [chain.height, ann.company(co)!.chia!.wallets.map(({ home }) => home).slice(0, 100)];
  chain.instead.set('held', [{ ok: true, height: then, held: homes.map((home) => chain.held(asset, home)) }, null]);
  await play(ann, 5);
  chain.move(asset, 'w149', 'w0', 1_000);
  chain.block();
  await skip(11 * MINUTE);
  await play(ann, 120);
  expect(held()).toEqual([[100, undefined], [51, then], [100, undefined], [51, chain.height]]);
  expect(holders()).toEqual([[homeOf('w0'), 1_000], [homeOf('Ann'), 99_000]]);
}, 60_000);

it('a wallet that somebody shows is counted as of the same block as the others', async () => {
  const { ann, co } = await founded();
  await play(ann, 2);
  chain.move(ann.company(co)!.chia!.asset, 'Ann', 'w1', 5_000);
  chain.block();
  const at = chain.height;
  chain.block();
  ann.sign(({ book }) => book.speakFor(ann.company(co)!, ann.me(), 'Ann', proofOf('w1', co, ann.key), at));
  asked('Ann');
  const from = chain.asked.length;
  await play(ann, 2);
  // (What it held then, and now.)
  expect(chain.asked.slice(from).flatMap(({ ask }) => (ask.op === 'held' || ask.op === 'was' ? [ask] : []))).toEqual([
    { op: 'was', asset: ann.company(co)!.chia!.asset, homes: [homeOf('w1')], ats: [at] },
    { op: 'held', asset: ann.company(co)!.chia!.asset, homes: [homeOf('w1'), homeOf('Ann')] },
  ]);
  expect(ann.company(co)!.chia!.wallets.map(({ units }) => units)).toEqual([5_000, 95_000]);
});

it('where the node came through a part of what Chia names, that adds to what is known and takes nothing away', async () => {
  const { ann, co } = await founded();
  await play(ann, 5);
  await decided(chain, [ann], co, ann.hire(co, await Member.make('Ben')));
  await decided(chain, [ann], co, ann.hire(co, await Member.make('Cid')));
  const { marks } = chain.answer('Ann', { op: 'marks', company: co, by: ann.key, asset: ann.company(co)!.chia!.asset }) as unknown as { marks: object[] };
  expect(marks).toHaveLength(3);
  /** What the page says of it: whether it can tell, whether they are on Chia, and how many managers were voted in there. */
  const says = (one: Member): unknown[] => {
    const { unread, chia, asks } = one.company(co)!;
    return [unread, chia !== undefined, asks.filter(({ state }) => state === 'passed').length];
  };
  const more = 'that is too much at once';
  expect(says(ann)).toEqual([false, true, 2]);
  await skip(11 * MINUTE);
  chain.instead.set('marks', [{ ok: true, height: chain.height, marks: marks.slice(0, 2), more }]);
  asked('Ann');
  await play(ann, 5);
  expect(asked('Ann').filter((op) => op === 'marks')).toHaveLength(1);
  expect(says(ann)).toEqual([false, true, 2]);
  const lines = (): string[] => ann.as((code) => code.chain.answersOf(co)!.marks!.all.map(({ line }) => line));
  const all = marks.map((mark) => (mark as { line: string }).line);
  expect(lines()).toEqual(all);
  await play(ann, 28);
  expect(asked('Ann').filter((op) => op === 'marks')).toHaveLength(1); // (the rest, half a minute later)
  expect(says(ann)).toEqual([false, true, 2]);
  // By parts alone it can't tell for ever what there is.
  chain.instead.set('marks', Array(1_000).fill({ ok: true, height: chain.height, marks: marks.slice(0, 1), more }));
  const later: unknown[] = [];
  for (let time = 0; time < 7; time += 1) {
    await skip(10 * MINUTE);
    await play(ann, 2);
    later.push(says(ann)[0]);
  }
  expect([later, lines()]).toEqual([[false, false, false, false, false, true, true], all]);
  // What was decided by those who had some of other shares says nothing of these.
  const other = { asset: 'b'.repeat(64), height: chain.height, at: Math.floor(Date.now() / 1000) };
  chain.instead.set('founded', Array(1_000).fill({ ok: true, height: chain.height, founding: other, first: other }));
  chain.instead.set('marks', Array(1_000).fill({ ok: true, height: chain.height, marks: [{ ...marks[0], ...other }], more }));
  await skip(11 * MINUTE);
  await play(ann, 35);
  expect([says(ann), lines()]).toEqual([[true, true, 0], all.slice(0, 1)]);
  chain.instead.clear();
  await skip(11 * MINUTE);
  await play(ann, 3);
  expect([says(ann), lines()]).toEqual([[false, true, 2], all]);

  // Dee's game has never read any of it. It can't tell before it has all of it.
  const dee = (await Member.make('Dee')).on(chain);
  dee.as(({ books }) => books.lookFor(co));
  const { asset: _, ...first } = marks[0] as { asset: string };
  chain.instead.set('marks', [
    { ok: true, height: chain.height, marks: [], more },
    { ok: true, height: chain.height, marks: [marks[0]], more },
    { ok: true, height: chain.height, marks: [marks[1]], more },
    { ok: true, height: chain.height, marks: [first, marks[2]], more }, // (and that this line is decided, which says nothing)
  ]);
  await allMeet([ann, dee], co);
  const seenThen: unknown[] = [];
  for (let time = 0; time < 5; time += 1) {
    seenThen.push(says(dee));
    await skip(30_000);
    await play(dee, 1);
  }
  expect(seenThen).toEqual([[true, false, 0], [true, true, 0], [true, true, 1], [true, true, 2], [false, true, 2]]);
});

it('a game that can\'t read who has the shares now can\'t tell how they stand', async () => {
  const { ann, co } = await founded();
  await play(ann, 5);
  expect(ann.company(co)!.unread).toBe(false);
  chain.instead.set('held', Array(1_000).fill({ ok: false, why: 'chain', error: 'no' }));
  const seenThen: boolean[] = [];
  for (let time = 0; time < 8; time += 1) {
    await skip(9 * MINUTE);
    await play(ann, 2);
    seenThen.push(ann.company(co)!.unread);
  }
  expect(seenThen).toEqual([false, false, false, false, false, false, true, true]);
  chain.instead.clear();
  await skip(9 * MINUTE);
  await play(ann, 2);
  expect(ann.company(co)!.unread).toBe(false);
});

it('what the player says of a wallet of theirs is kept and passed on, though nobody has looked into it yet', async () => {
  const { ann, co } = await founded();
  await play(ann, 5);
  chain.move(ann.company(co)!.chia!.asset, 'Ann', 'w1', 5_000);
  chain.block();
  chain.instead.set('proven', Array(100).fill(null));
  const line = ann.sign(({ book }) => book.speakFor(ann.company(co)!, ann.me(), 'Ann', proofOf('w1', co, ann.key), chain.height));
  await play(ann, 3);
  expect(ann.record(co).getMap('company').has(line)).toBe(true);
  await ann.reload();
  chain.instead.clear();
  await skip(11 * MINUTE);
  await play(ann, 3);
  expect(ann.company(co)!.chia!.wallets).toMatchObject([{ line, units: 5_000 }, { units: 95_000 }]);
});

it('the player\'s own wallet is looked into for the page that is open alone', async () => {
  const { ann, co } = await founded();
  await play(ann, 5);
  expect(asked('Ann')).not.toContain('have');
  expect(ann.as(({ chain: { mineOf } }) => mineOf(co))).toBeUndefined();
  ann.as(({ chain: { lookAt } }) => lookAt(co));
  await play(ann, 5);
  expect(ann.as(({ chain: { mineOf } }) => mineOf(co))).toMatchObject({ units: 100_000, free: 100_000, home: homeOf('Ann'), address: `txch1${homeOf('Ann')}` });
  // They sent some: that is looked up again at once.
  ann.as(({ chain: { sentOff } }) => sentOff(co));
  asked('Ann');
  await play(ann, 2);
  expect(asked('Ann')).toContain('have');
});

describe('what anybody can write into a book', () => {
  it('doesn\'t keep the game from asking for what matters', async () => {
    const { ann, co } = await founded();
    const eve = await Member.make('Eve');
    await play(ann, 5);
    ann.own('hall').enter('hall').lend(co, 'hall');
    // Eve claims two hundred wallets in the room, none of them hers, and at blocks that aren't there yet.
    const { signIdentity } = await eve.game.run(() => import('./keypair'));
    const room = ann.rooms.get('hall')!.getMap('company');
    for (let nth = 0; nth < 200; nth += 1) {
      const line = eve.as(({ book }) => book.signLine({ v: 1, k: 'speaks', co, by: eve.key, at: ann.me().now + nth, as: 'Eve', ...proofOf(`w${nth}`, co, nth % 2 ? eve.key : 'other'), height: chain.height + nth }, signIdentity));
      room.set(eve.as(({ book }) => book.lineId(line)), line);
    }
    await pass(1_000);
    asked('Ann');
    await skip(11 * MINUTE);
    chain.block(3);
    await play(ann, 120);
    const ops = asked('Ann');
    expect(ops[0]).toBe('marks');
    expect(ops.length).toBeLessThan(60);
    expect(ann.company(co)).toMatchObject({ unread: false, shares: new Map([[ann.key, 100]]) });
    expect(ann.game.kept.get('ssf-company-books')).not.toContain('Eve');
  }, 60_000);

  it('holds up nobody else\'s wallet: neither one that nobody can count, nor a block that is yet to come', async () => {
    const { ann, co } = await founded();
    const [ben, eve] = [await Member.make('Ben'), await Member.make('Eve')];
    await play(ann, 5);
    ann.own('hall').enter('hall').lend(co, 'hall');
    chain.move(ann.company(co)!.chia!.asset, 'Ann', 'Ben', 5_000);
    chain.move(ann.company(co)!.chia!.asset, 'Ann', 'e1', 2_000);
    chain.block();
    const then = chain.height;
    chain.block(40);
    await skip(11 * MINUTE);
    await play(ann, 5);
    const says = (one: Member, wallet: string, height: number, at: number): void => {
      const line = one.as(({ book, keypair }) => book.signLine({ v: 1, k: 'speaks', co, by: one.key, at, as: one.name, ...proofOf(wallet, co, one.key), height }, keypair.signIdentity));
      ann.rooms.get('hall')!.getMap('company').set(one.as(({ book }) => book.lineId(line)), line);
    };
    const now = ann.me().now;
    says(ben, 'Ben', then, now);
    for (const [nth, wallet] of ['e1', 'e2', 'e3'].entries()) {
      says(eve, wallet, nth === 1 ? chain.height + 9 : then, now + 1 + nth);
      if (nth !== 1) chain.flooded.add(homeOf(wallet));
    }
    await pass(1_000);
    const asks = (): number => asked('Ann').filter((op) => op === 'was').length;
    asks();
    // (An answer about none of them says nothing, and they are asked for again half a minute later.)
    chain.instead.set('was', [{ ok: true, height: chain.height, was: [] }]);
    await play(ann, 3);
    expect([ann.company(co)!.shares, asks()]).toEqual([new Map([[ann.key, 93]]), 1]);
    await play(ann, 31);
    expect(ann.company(co)).toMatchObject({ unread: false, shares: new Map([[ben.key, 5], [ann.key, 93]]) });
    // So is what nobody can tell now, less and less often.
    expect(asks()).toBe(1);
    await play(ann, 9 * 60);
    expect([1, 2, 3, 4, 5, 6]).toContain(asks());
    chain.flooded.clear();
    chain.block(60);
    await skip(11 * MINUTE);
    await play(ann, 3);
    expect(ann.company(co)).toMatchObject({ unread: false, shares: new Map([[eve.key, 2], [ben.key, 5], [ann.key, 93]]) });
    // What lies that deep is never asked for again.
    asks();
    await skip(DAY);
    await play(ann, 60);
    expect(asks()).toBe(0);
  });

  it('lets the other companies have their turn', async () => {
    const { ann, co } = await founded();
    const other = ann.found('Other');
    await make(ann, other, signed(ann, other, 'OTHER'), 'OTHER');
    await play(ann, 40);
    // Ann has something decided thirty times over.
    const question = ann.hire(co, await Member.make('Ben'));
    const [{ line: wallet }] = ann.company(co)!.chia!.wallets;
    const { markBytes } = await import('./companyOnChia');
    for (let nth = 0; nth < 30; nth += 1) {
      const line = ann.sign(() => ({ line: { v: 1, k: 'done', co, by: ann.key, at: ann.me().now + nth, to: question, yes: [], as: [wallet] } }));
      chain.leave({ company: co, line, sig: ann.as(({ keypair }) => keypair.signIdentity(markBytes('testnet11', co, line))), from: homeOf('Ann') });
    }
    chain.block();
    await skip(11 * MINUTE);
    const from = chain.asked.length;
    await play(ann, 20);
    const all = chain.asked.slice(from).map(({ ask }) => ('company' in ask ? `${ask.op} ${ask.company === co ? 'Acme' : 'Other'}` : ask.op));
    expect(all.filter((one) => one.endsWith('Acme'))).toHaveLength(20);
    expect(all).toContain('marks Other');
    await play(ann, 20);
    expect(ann.company(co)).toMatchObject({ unread: false, asks: [{ state: 'passed' }] });
  });
});
