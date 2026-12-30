// companyOnChia.ts: which shares on Chia are a company's, whose they are, and what those who have them decided. The chain
// is a pretended one (sharesTestKit.ts).

import { beforeEach, describe, expect, it } from 'vitest';
import {
  ASKED_FOR, HIRED_AFTER, askToHire, askToSell, asLine, bring, byTime, canBeDecided, found, giveShares, goToChia, isWritten, lineId, makeShares, readBook, sayDecided, sayYes, signLine, speakFor,
  type Company, type Done, type Gave, type Goes, type Line, type Written,
} from './companyBook';
import { GOES_FOR, READ_FOR, UNITS, markBytes, nameOf, type Answers, type Question } from './companyOnChia';
import { SharesChain, allAnswers, homeOf, proofOf } from './sharesTestKit';

const HOUR = 60 * 60_000;
const DAY = 24 * HOUR;
const NOW = 1_800_000_000_000;
const NET = 'testnet11';
const key = (name: string): string => name.padEnd(43, '_');
const [ANN, BEN, CID, DEE, EVE] = ['ann', 'ben', 'cid', 'dee', 'eve'].map(key);
const nameOfKey = (who: string): string => who.replace(/_+$/, '');
/** (A signature says no more than whose it is, and of what length.) */
const signedBy = (who: string) => (bytes: Uint8Array): string => `${nameOfKey(who)}-${bytes.length}`.padEnd(86, 's');
const isSigned = (by: string, bytes: Uint8Array, sig: string): boolean => sig === signedBy(by)(bytes);

let now = NOW;
let chain: SharesChain;
beforeEach(() => {
  now = NOW;
  chain = new SharesChain(() => now, isSigned);
});

/** One game: the lines that it has heard of, in that order. Each player's wallet is called as they are. */
class Game {
  readonly heard = new Map<string, Line>();
  constructor(public co = '') {}
  write<L extends Line>(written: Written<L>): string {
    if (!isWritten(written)) throw new Error(written.error);
    const line = asLine(signLine(written.line, signedBy(written.line.by)));
    if (!line) throw new Error('This is no line.');
    const id = lineId(line);
    this.heard.set(id, line);
    if (line.k === 'made') this.co = id;
    return id;
  }
  /** Everything that another game has heard, or only these lines. */
  hear(from: Game, ...only: string[]): this {
    this.co = from.co;
    for (const [id, line] of [...from.heard].filter(([id]) => !this.heard.has(id) && (!only.length || only.includes(id))).sort(byTime)) this.heard.set(id, line);
    return this;
  }
  /** As this game reads it with these answers. */
  read = (answers?: Answers): Company => readBook(this.co, this.heard, now, undefined, answers)!;
  /** …and after it asked its node for everything. */
  get answers(): Answers {
    return allAnswers(chain, this.co, this.heard, now, this.read);
  }
  get book(): Company {
    return this.read(this.answers);
  }
  me = (who: string) => ({ key: who, now });
  give = (from: string, to: string, shares: number, chance = 0): string => this.write(giveShares(this.book, this.me(from), to, nameOfKey(to), shares, chance));
  goes = (who: string, code = 'ACME', wallet = nameOfKey(who)): string => this.write(goToChia(this.book, this.me(who), code, proofOf(wallet, this.co, who)));
  /** The founder signs for all of them… */
  made = (who = ANN): string => this.write(makeShares(this.book, this.me(who)));
  /** …and their node makes them. What it says. */
  found(moved: string, op: 'check' | 'found' = 'found', wallet = 'ann'): Record<string, unknown> {
    const line = this.heard.get(moved)!;
    if (line.k !== 'moved') throw new Error('no such line');
    const hands = new Map<string, number>();
    let code = '';
    for (const id of line.of) {
      const goes = this.heard.get(id)!;
      if (goes.k !== 'goes') throw new Error('no such line');
      code = goes.code;
      const to = homeOf([...['ann', 'ben', 'cid', 'dee', 'eve', 'ann-2']].find((name) => proofOf(name, this.co, goes.by).key === goes.key)!);
      hands.set(to, (hands.get(to) ?? 0) + goes.of.reduce((sum, [, a, b]) => sum + b - a + 1, 0));
    }
    return chain.answer(wallet, {
      op, fee: 1e12, company: this.co, line: moved, by: line.by, sig: signedBy(line.by)(markBytes(NET, this.co, moved)), code, hands: [...hands].map(([to, shares]) => ({ to, shares })),
    } as never);
  }
  hire = (by: string, who: string): string => this.write(askToHire(this.book, this.me(by), who, nameOfKey(who)));
  yes = (by: string, ask: string): string => this.write(sayYes(this.book, this.me(by), this.ask(ask)));
  ask = (id: string) => this.book.asks.find((one) => one.id === id)!;
  done = (by: string, ask: string): string => this.write(sayDecided(this.book, this.me(by), this.ask(ask)));
  /** …and their node leaves a mark for that. */
  decide(line: string, by: string, wallet = nameOfKey(by)): Record<string, unknown> {
    return chain.answer(wallet, { op: 'decide', fee: 1e12, company: this.co, line, by, sig: signedBy(by)(markBytes(NET, this.co, line)), asset: this.book.chia!.asset });
  }
  speaks = (who: string, wallet = nameOfKey(who), height = chain.height): string => this.write(speakFor(this.book, this.me(who), nameOfKey(who), proofOf(wallet, this.co, who), height));
  shares = (): Record<string, number> => Object.fromEntries([...this.book.shares].map(([who, n]) => [nameOfKey(who), n]));
  managers = (): string[] => this.book.managers.filter(({ from }) => from <= now).map(({ who }) => nameOfKey(who));
}
/** Ann founds a company, and gives these shares away. */
function company(split: [string, number][] = [], name = 'Acme'): Game {
  const game = new Game();
  game.write(found(game.me(ANN), 'Ann', name, `${name}salt`));
  for (const [to, shares] of split) game.give(ANN, to, shares);
  return game;
}
/** …and its shares go to Chia. */
function onChia(split: [string, number][] = [], code = 'ACME', name = 'Acme'): Game {
  const game = company(split, name);
  for (const who of [ANN, ...split.map(([to]) => to)]) game.goes(who, code);
  expect(game.found(game.made())).toMatchObject({ ok: true });
  chain.block();
  return game;
}
/** Somebody's changed node makes shares by this line, for these. */
function force(game: Game, line: string, hands: [string, number][], code = 'ACME'): void {
  const { by } = game.heard.get(line)!;
  chain.leave({
    company: game.co, line, sig: signedBy(by)(markBytes(NET, game.co, line)), from: homeOf(nameOfKey(by)),
    made: { asset: 'aa'.repeat(32), code, hands: hands.map(([to, shares]) => `${homeOf(nameOfKey(to))}:${shares}`).sort().join() },
  });
  chain.block();
}
/** What it has read, but for what changes with every look. */
const plain = ({ hands: _, said: __, asked: ___, counts, asks, ...rest }: Company): object => ({ ...rest, counts: [...counts].sort(), asks });

describe('the shares go to Chia', () => {
  it('all of the founder\'s at once', () => {
    const game = company();
    now += HOUR;
    const goes = game.goes(ANN);
    expect(game.book.moving).toEqual({ net: NET, code: 'ACME', goes: [goes], who: new Map([[ANN, 100]]), until: now + GOES_FOR, homes: [[homeOf('ann'), 100]] });
    expect(game.book.unread).toBe(false);
    const moved = game.made();
    expect(game.book).toMatchObject({ unread: false, moving: { moved: { line: moved, at: now } } });
    expect(game.found(moved, 'check')).toMatchObject({ ok: true, cost: { fee: 540_000_000 } });
    expect(game.found(moved)).toMatchObject({ ok: true });
    expect(game.book.chia).toBeUndefined();
    now += 60_000;
    chain.block();
    const { chia, moving, hands, going, doubts, unread } = game.book;
    expect(chia).toMatchObject({ id: moved, net: NET, code: 'ACME', height: chain.height, at: now, isFirst: true, wallets: [{ line: goes, who: ANN, home: homeOf('ann'), units: 100 * UNITS }], readAt: now });
    expect({ moving, hands, going: going.size, doubts, unread }).toEqual({ moving: undefined, hands: [], going: 0, doubts: [], unread: false });
    expect(game.shares()).toEqual({ ann: 100 });
    expect(game.managers()).toEqual(['ann']);
  });

  it('of several once all of them said so, under one name, and until then they stay as they are', () => {
    const game = company([[BEN, 30], [CID, 10]]);
    game.goes(ANN);
    game.goes(BEN, 'ACNE'); // a slip
    expect(game.book.moving).toMatchObject({ code: 'ACME', who: new Map([[ANN, 60]]) });
    expect(() => game.made()).toThrow('Not everybody');
    for (const act of [() => game.give(ANN, BEN, 5), () => game.hire(ANN, BEN), () => game.goes(DEE)]) expect(act).toThrow();
    expect(() => game.give(ANN, BEN, 5)).toThrow('wait to go to Chia');
    game.give(CID, DEE, 4);
    now += 1000;
    game.goes(BEN);
    game.goes(CID);
    expect(() => game.made()).toThrow('Not everybody');
    game.goes(DEE);
    expect(game.book.moving?.who).toEqual(new Map([[ANN, 60], [BEN, 30], [CID, 6], [DEE, 4]]));
    expect(() => game.made(BEN)).toThrow('Only whoever founded it');
    game.found(game.made());
    chain.block();
    expect(game.shares()).toEqual({ ann: 60, ben: 30, cid: 6, dee: 4 });
    expect(() => game.goes(ANN)).toThrow('on Chia already');
    expect(() => game.made()).toThrow('on Chia already');
    expect(() => game.give(ANN, BEN, 5)).toThrow('Its shares are on Chia.');
  });

  it('not by what somebody signed too long ago, or for a wallet that isn\'t theirs', () => {
    const game = company([[BEN, 30]]);
    game.goes(BEN);
    game.write(goToChia(game.book, game.me(ANN), 'ACME', proofOf('ann', game.co, BEN))); // Ben's word, in her line
    expect(game.book.moving?.who).toEqual(new Map([[BEN, 30]]));
    now += 1000;
    game.goes(ANN);
    now += GOES_FOR - 30 * 60_000;
    expect(() => game.made()).toThrow('no longer good for long enough');
    now += HOUR;
    expect([game.book.moving, game.book.going.size]).toEqual([undefined, 0]);
    game.give(ANN, BEN, 5);
    expect(game.shares()).toEqual({ ann: 65, ben: 35 });
  });

  it('by the last word of each, under the name that the founder said', () => {
    const game = company([[BEN, 70]]);
    game.goes(BEN, 'ACNE');
    const first = game.goes(ANN);
    expect(game.book.moving).toMatchObject({ code: 'ACME', goes: [first] });
    const again = game.goes(ANN, 'ACME', 'ann-2'); // at the same moment, by her clock
    expect(game.book.moving).toMatchObject({ code: 'ACME', goes: [again], who: new Map([[ANN, 30]]), homes: [[homeOf('ann-2'), 30]] });
  });

  it('not where somebody gave some of them away since, though they have them again', () => {
    const game = company();
    const elsewhere = new Game().hear(game);
    game.goes(ANN);
    elsewhere.give(ANN, BEN, 10);
    elsewhere.give(BEN, ANN, 10);
    expect(game.hear(elsewhere).book.moving).toBeUndefined();
    game.goes(ANN);
    expect(game.book.moving?.who).toEqual(new Map([[ANN, 100]]));
  });

  it('not by what others say, or what the founder says where it doesn\'t fit', () => {
    const game = company([[BEN, 30]]);
    const goes = [game.goes(ANN), game.goes(BEN)];
    const word = (by: string, of: string[]): string => game.write({ line: { v: 1, k: 'moved', co: game.co, by, at: now += 1000, of } });
    word(BEN, goes);
    expect(game.book).toMatchObject({ mayBeThere: false, unread: false, moving: { goes: expect.arrayContaining(goes) } });
    expect(game.book.moving!.moved).toBeUndefined();
    // Another name for each, a line that nobody has heard of, not all, the same ones twice, and what was never theirs.
    const [acne, again] = [game.goes(BEN, 'ACNE'), game.goes(BEN)];
    const eves = (of: Goes['of']): string => game.write({ line: { v: 1, k: 'goes', co: game.co, by: EVE, at: now, of, ...proofOf('eve', game.co, EVE), code: 'ACME', stands: [] } });
    const [all, bens] = [eves([[game.co, 1, 100]]), eves((game.heard.get(again) as Goes).of)];
    const words: [of: string[], hands: [string, number][]][] = [
      [[goes[0], acne], [[ANN, 70], [BEN, 30]]], [[...goes, 'x'.repeat(43)], [[ANN, 70], [BEN, 30]]], [[goes[0]], [[ANN, 100]]], [[...goes, again], [[ANN, 70], [BEN, 30]]],
      [[all], [[EVE, 100]]], [[goes[0], bens], [[ANN, 70], [EVE, 30]]],
    ];
    for (const [of, hands] of words) {
      force(game, word(ANN, of), hands);
      expect([game.book.chia, game.book.mayBeThere, game.book.unread, game.shares()]).toEqual([undefined, false, false, { ann: 70, ben: 30 }]);
    }
    // A wallet that isn't theirs. (No node has an answer to where such shares went.)
    const cids = game.write(goToChia(game.book, game.me(BEN), 'ACME', proofOf('cid', game.co, CID)));
    force(game, word(ANN, [goes[0], cids]), [[ANN, 70], [BEN, 30]]);
    expect([game.book.chia, game.book.unread, game.shares()]).toEqual([undefined, false, { ann: 70, ben: 30 }]);
    expect(game.book.asked.map(({ op }) => op)).not.toContain('founded');
  });

  it('and what can no longer come there is waited for no longer', () => {
    const game = company();
    game.goes(ANN);
    const { until } = game.book.moving!;
    game.made();
    now = until + DAY; // (the time in a block can be a little off)
    const before = game.answers;
    expect(game.read(before)).toMatchObject({ mayBeThere: true, unread: false });
    now += 1;
    expect(game.read(before)).toMatchObject({ mayBeThere: true, unread: false }); // nobody has looked since
    const after = game.answers;
    expect(game.read(after)).toMatchObject({ mayBeThere: false, unread: false });
    expect(game.read({ ...after, marks: { ...after.marks!, more: true } })).toMatchObject({ mayBeThere: true, unread: true });
  });

  it('and they can be sent on there, to anybody', () => {
    const game = onChia([[BEN, 30]]);
    const { asset } = game.book.chia!;
    chain.move(asset, 'ann', 'dee', 7 * UNITS);
    chain.block();
    expect(game.shares()).toEqual({ ann: 63, ben: 30 }); // (nobody knows whose the wallet is)
    const [there] = [chain.height];
    game.speaks(DEE);
    expect(game.shares()).toEqual({ ann: 63, ben: 30, dee: 7 });
    expect(game.book.names.get(DEE)).toBe('dee');
    chain.move(asset, 'dee', 'cid', 7 * UNITS);
    chain.move(asset, 'ben', 'ann', 500);
    chain.block();
    expect(game.shares()).toEqual({ ann: 63.5, ben: 29.5 });
    expect(game.book.chia!.wallets.map(({ who, units }) => [who, units])).toEqual(expect.arrayContaining([[DEE, 0]]));
    // Somebody whose wallet never had one, or not yet at the block that they name, or who has another one's word.
    game.speaks(EVE);
    game.speaks(CID, 'cid', there);
    game.write(speakFor(game.book, game.me(EVE), 'eve', proofOf('cid', game.co, CID), chain.height));
    // …or whose word is for another network, or for a time before there were any.
    game.write(speakFor(game.book, game.me(EVE), 'eve', { ...proofOf('ann', game.co, EVE), net: 'mainnet' }, chain.height));
    game.speaks(EVE, 'eve', game.book.chia!.height - 1);
    expect(game.shares()).toEqual({ ann: 63.5, ben: 29.5 });
    expect(game.book.chia!.wallets.map(({ who }) => who).sort()).toEqual([ANN, BEN, DEE]);
    expect(game.book.asked.filter((question) => question.op === 'held' && question.height < game.book.chia!.height)).toEqual([]);
  });

  it('and whoever plays with another key now speaks for their wallet again', () => {
    const game = onChia([[BEN, 30]]);
    now += 1000;
    const line = game.speaks(DEE, 'ben');
    expect(game.shares()).toEqual({ ann: 70, dee: 30 });
    expect(game.book.chia!.wallets).toContainEqual({ line, who: DEE, home: homeOf('ben'), units: 30 * UNITS });
    now += 1000;
    game.speaks(BEN, 'ben');
    expect(game.shares()).toEqual({ ann: 70, ben: 30 });
    expect(game.book.counts.has(line)).toBe(false);
  });
});

describe('which shares count', () => {
  it('are those that the founder signed for, and the first ones of these', () => {
    const game = company();
    game.goes(ANN);
    const first = game.made();
    now += 1000;
    game.write({ line: { v: 1, k: 'moved', co: game.co, by: EVE, at: now, of: [...game.book.moving!.goes] } });
    game.goes(ANN, 'ACMEX');
    const second = game.write(makeShares({ ...game.book, moving: { ...game.book.moving!, goes: [[...game.heard].reverse().find(([, { k }]) => k === 'goes')![0]] } }, game.me(ANN)));
    expect(game.found(second)).toMatchObject({ ok: true });
    chain.block();
    expect(game.found(first, 'found', 'eve')).toMatchObject({ ok: true });
    chain.block();
    expect(game.book.chia).toMatchObject({ id: second, code: 'ACMEX' });
    expect(game.book.doubts).toEqual([]); // (both are hers, and everybody can see them)
    const other = new Game().hear(game, ...[...game.heard.keys()].filter((id) => id !== second));
    expect(other.book).toMatchObject({ chia: { id: first }, doubts: [{ k: 'before', at: expect.any(Number) }] });
    const early = new Game().hear(game, ...[...game.heard.keys()].filter((id) => id !== first));
    expect(early.book).toMatchObject({ chia: { id: second }, doubts: [] }); // (what came after changes nothing)
  });

  it('are none that were made by another line, for others, or too late', () => {
    const game = company([[BEN, 30]]);
    game.goes(ANN);
    game.goes(BEN);
    const moved = game.made();
    const ask = { op: 'found', fee: 1e12, company: game.co, line: moved, by: ANN, sig: signedBy(ANN)(markBytes(NET, game.co, moved)), code: 'ACME' } as const;
    // All to herself, though Ben signed for his.
    expect(chain.answer('ann', { ...ask, hands: [{ to: homeOf('ann'), shares: 100 }] })).toMatchObject({ ok: true });
    chain.block();
    expect([game.book.chia, game.book.unread, game.book.moving?.code]).toEqual([undefined, false, 'ACME']);
    expect(game.shares()).toEqual({ ann: 70, ben: 30 });
    now += GOES_FOR + 1000;
    chain.answer('ann', { ...ask, code: 'ACMEX', hands: [{ to: homeOf('ann'), shares: 70 }, { to: homeOf('ben'), shares: 30 }] });
    chain.block();
    expect([game.book.chia, game.book.unread, game.book.moving]).toEqual([undefined, false, undefined]);
    chain.left.find(({ made }) => made?.code === 'ACMEX')!.made!.code = 'ACME'; // as it should be, but for the time
    expect([game.book.chia, game.book.unread]).toEqual([undefined, false]);
    game.give(ANN, BEN, 5);
    expect(game.shares()).toEqual({ ann: 65, ben: 35 });
  });

  it('whoever has another one\'s name says so', () => {
    onChia();
    const other = company([], 'Acme 2');
    other.goes(ANN);
    const moved = other.made();
    expect(other.found(moved)).toMatchObject({ ok: false, why: 'taken' });
    // …but a changed node does it all the same.
    chain.leave({ company: other.co, line: moved, sig: signedBy(ANN)(markBytes(NET, other.co, moved)), from: homeOf('ann'), made: { asset: 'aa'.repeat(32), code: 'ACME', hands: `${homeOf('ann')}:100` } });
    chain.block();
    expect(other.book.chia).toMatchObject({ code: 'ACME', isFirst: false });
  });

  it('friends stay with what they had heard, where the founder leaves them out', () => {
    const game = company([[BEN, 30]]);
    const late = new Game().hear(game); // Ben's game
    // Ann has an old copy of the book in which all shares are hers.
    const old = new Game().hear(game, game.co);
    now += 1000;
    old.goes(ANN);
    old.found(old.made());
    chain.block();
    expect(old.shares()).toEqual({ ann: 100 });
    late.hear(old);
    expect([late.book.chia, late.book.unread, late.book.doubts]).toEqual([undefined, false, [{ k: 'left-out', to: BEN, shares: 30, at: NOW }]]);
    expect(late.shares()).toEqual({ ann: 70, ben: 30 });
    // Whoever hears of both at once goes by Chia, and is told.
    const buyer = new Game(game.co);
    const moved = [...old.heard].find(([, { k }]) => k === 'moved')![0];
    buyer.hear(old, moved).hear(late);
    expect(buyer.shares()).toEqual({ ann: 100 });
    expect(buyer.book.doubts).toEqual([{ k: 'twice', by: ANN, to: BEN, shares: 30, at: NOW }]);
  });

  it('nobody takes them back by a gift that they make up later', () => {
    const game = onChia([[BEN, 30]]);
    const { asset } = game.book.chia!;
    chain.move(asset, 'ben', 'cid', 30 * UNITS);
    chain.block();
    game.speaks(CID);
    // Ben says that he had given them to Eve before all this.
    const old = new Game(game.co);
    for (const [id, line] of game.heard) if (line.k === 'made' || line.k === 'gave') old.heard.set(id, line);
    const lie = old.give(BEN, EVE, 30);
    game.hear(old, lie);
    expect(game.shares()).toEqual({ ann: 70, cid: 30 });
    const twice = [{ k: 'twice', by: BEN, to: EVE, shares: 30, at: now }];
    expect(game.book.doubts).toEqual(twice);
    // What he signs after he said that they go there is no such thing, nor what somebody else signs.
    const { sig: _, ...gift } = game.heard.get(lie) as Gave;
    for (const one of [{ ...gift, at: now + 1000 }, { ...gift, by: DEE }]) game.write<Gave>({ line: one });
    expect(game.book.doubts).toEqual(twice);
  });
});

describe('what was decided before', () => {
  it('stands, and what wasn\'t is asked again', () => {
    const game = company([[BEN, 40]]);
    const hired = game.hire(ANN, CID);
    const open = game.hire(BEN, DEE);
    game.write(bring(game.book, game.me(ANN), 'room-1', 'Hall', 'd'.repeat(43)));
    now += HOUR;
    game.goes(ANN);
    game.goes(BEN);
    game.found(game.made());
    chain.block();
    expect(game.ask(hired)).toMatchObject({ state: 'passed', passed: NOW, count: 60 });
    expect(game.ask(open)).toBeUndefined();
    now += HIRED_AFTER;
    expect(game.managers()).toEqual(['ann', 'cid']);
    // Ann signs a yes with a share that has a number no longer, and dates it back.
    const old = new Game(game.co);
    for (const [id, line] of game.heard) if (!['goes', 'moved'].includes(line.k)) old.heard.set(id, line);
    const back = old.write(sayYes(old.read(), { key: ANN, now: NOW + 1 }, old.read().asks.find(({ id }) => id === open)!));
    expect(old.read().asks.find(({ id }) => id === open)!.state).toBe('passed');
    game.hear(old, back);
    expect([game.ask(open), game.managers()]).toEqual([undefined, ['ann', 'cid']]);
  });

  it('is kept as long as the company is, also what no page shows any more', () => {
    const game = company([[BEN, 40]]);
    game.write(bring(game.book, game.me(ANN), 'room-1', 'Hall', 'd'.repeat(43)));
    const sale = game.write(askToSell(game.book, game.me(ANN), game.book.owns[0], 'iron', 5));
    game.yes(BEN, sale);
    game.goes(ANN);
    game.goes(BEN);
    game.found(game.made());
    chain.block();
    expect(game.ask(sale).state).toBe('passed');
    now += 100 * DAY; // nobody wanted it
    expect(game.ask(sale)).toBeUndefined();
    const again = new Game().hear(game, ...game.book.counts);
    expect(again.book.doubts).toEqual([]);
  });

  it('is named by those who sign that theirs go, and a game that hasn\'t heard of it says so', () => {
    const game = company([[BEN, 40]]);
    const hired = game.hire(ANN, CID);
    game.goes(ANN);
    game.goes(BEN);
    game.found(game.made());
    chain.block();
    const other = new Game().hear(game, ...[...game.heard.keys()].filter((id) => id !== hired));
    expect(other.book.doubts).toEqual([{ k: 'unheard', at: now }]);
    expect(other.shares()).toEqual({ ann: 60, ben: 40 });
  });
});

describe('what is decided on Chia', () => {
  it('counts from the block that says so, by what the wallets hold right after it', () => {
    const game = onChia([[BEN, 30], [CID, 25]]);
    now += HOUR;
    const id = game.hire(BEN, DEE);
    expect(game.ask(id)).toMatchObject({ by: BEN, spoke: [[BEN, id]], count: 30, needs: 51, state: 'open' });
    expect(() => game.hire(BEN, DEE)).toThrow('have said yes');
    expect(() => game.hire(DEE, DEE)).toThrow('Only shares have a vote');
    expect(() => game.done(BEN, id)).toThrow('Not enough');
    now += HOUR;
    const yes = game.yes(CID, id);
    expect(game.ask(id)).toMatchObject({ spoke: [[BEN, id], [CID, yes]], count: 55, state: 'open' });
    expect(() => game.done(DEE, id)).toThrow('It takes a share');
    const other = game.hire(CID, EVE);
    const done = game.done(ANN, id); // whoever has a share can say so, also who said nothing
    const { sig: _, ...same } = game.heard.get(done) as Done;
    game.write<Done>({ line: { ...same, by: DEE, at: now + 1 } }); // (what somebody without a share says is nothing)
    expect(game.ask(id)).toMatchObject({ state: 'open', waits: [{ line: done, by: ANN, at: now, yes: same.yes, as: same.as }] });
    expect(game.ask(other).waits).toEqual([]);
    expect([canBeDecided(game.book, game.ask(id)), canBeDecided(game.book, game.ask(other))]).toEqual([true, false]);
    expect(canBeDecided({ ...game.book, unread: true }, game.ask(id))).toBe(false); // (nobody can tell then who has how many)
    // Each of those who have one says it for themselves: the last word of each, the latest first.
    const bens = game.write<Done>({ line: { ...same, by: BEN, at: now + 2 } });
    game.write<Done>({ line: { ...same, at: now - 1 } });
    expect(game.ask(id).waits!.map(({ line }) => line)).toEqual([bens, done]);
    expect(game.decide(done, ANN)).toMatchObject({ ok: true, cost: { fee: 200_000_000 } });
    now += HOUR;
    chain.block();
    expect(game.ask(id)).toMatchObject({ state: 'passed', passed: now, count: 55 });
    expect(game.ask(id).waits).toBeUndefined();
    expect(game.book.managers.find(({ who }) => who === DEE)).toMatchObject({ from: now + HIRED_AFTER });
    expect(() => game.yes(ANN, id)).toThrow('This is decided.');
    // What becomes of the shares later changes nothing.
    const { asset } = game.book.chia!;
    const passed = now;
    chain.move(asset, 'ben', 'eve', 4 * UNITS);
    chain.block();
    expect(game.ask(id)).toMatchObject({ state: 'passed', passed, count: 55 });
    // …nor does somebody who says it once more, whether it would still be enough, or not.
    for (const more of [0, 25]) {
      chain.move(asset, 'ben', 'eve', more * UNITS);
      chain.block();
      game.decide(game.write<Done>({ line: { ...same, by: CID, at: now += HOUR } }), CID);
      chain.block();
      expect(game.ask(id)).toMatchObject({ state: 'passed', passed, count: 55 });
    }
  });

  it('strangers have no say in it', () => {
    const game = onChia([[BEN, 30]]);
    const id = game.write({ line: { v: 1, k: 'hire', co: game.co, by: EVE, at: now, who: DEE, as: 'dee', of: [] } });
    const say = (by: string): string => game.write({ line: { v: 1, k: 'yes', co: game.co, by, at: now += 1000, to: id, of: [] } });
    say(CID);
    expect(game.ask(id)).toBeUndefined();
    // Somebody with shares says yes to it: now it is a question as any other.
    const yes = say(BEN);
    expect(game.ask(id)).toMatchObject({ by: EVE, spoke: [[EVE, id], [BEN, yes]], count: 30, state: 'open' });
  });

  it('nobody asks more than twenty things in that time, but what is decided is decided', () => {
    const game = onChia();
    const ids = Array.from({ length: 21 }, (_, nth) => game.write({ line: { v: 1, k: 'hire', co: game.co, by: ANN, at: now + nth, who: key(`p${nth}`), as: `p${nth}`, of: [] } }));
    expect(game.book.asks.map((ask) => ask.id).reverse()).toEqual(ids.slice(0, 20));
    // (Another game may not have heard of all the others.)
    const other = new Game().hear(game, ...[...game.heard.keys()].filter((id) => id !== ids[0]));
    const done = other.done(ANN, ids[20]);
    game.hear(other).decide(done, ANN);
    chain.block();
    expect(game.ask(ids[20])).toMatchObject({ state: 'passed' });
  });

  it('whom all hundred appoint is a manager at once', () => {
    const game = onChia([[BEN, 30]]);
    const id = game.hire(ANN, DEE);
    game.yes(BEN, id);
    game.decide(game.done(ANN, id), ANN);
    now += HOUR;
    chain.block();
    expect(game.managers()).toEqual(['ann', 'dee']);
  });

  it('not with shares that were sold before that block, though they said yes', () => {
    const game = onChia([[BEN, 30], [CID, 25]]);
    const { asset } = game.book.chia!;
    const id = game.hire(BEN, DEE);
    game.yes(CID, id);
    const done = game.done(BEN, id);
    chain.move(asset, 'ben', 'eve', 10 * UNITS);
    game.decide(done, BEN);
    chain.block();
    expect(game.ask(id)).toMatchObject({ state: 'open', count: 45, waits: [] }); // (Chia has it, and it wasn't enough)
    // Whoever has them now can say yes as well. (And no share counts twice.)
    chain.move(asset, 'ben', 'eve', 20 * UNITS);
    chain.block();
    game.speaks(EVE);
    now += 1000;
    const yes = game.yes(EVE, id);
    expect(game.ask(id)).toMatchObject({ state: 'open', count: 55 });
    expect(() => game.done(BEN, id)).toThrow('It takes a share'); // Ben had some once
    const again = game.done(EVE, id);
    expect(game.heard.get(again)).toMatchObject({ yes: expect.arrayContaining([yes]), as: { length: 2 } }); // Ben has nothing any more
    game.decide(again, EVE);
    chain.block();
    expect(game.ask(id)).toMatchObject({ state: 'passed', count: 55 });
  });

  it('and is waited for by the word of those alone who have a share now', () => {
    const game = onChia([[BEN, 30]]);
    const { asset } = game.book.chia!;
    const id = game.hire(ANN, DEE);
    const done = game.done(BEN, id);
    const waits = (): unknown => game.ask(id).waits!.map(({ line, by }) => [line, by]);
    for (const [units, is] of [[29 * UNITS, true], [1, false], [-1, true], [UNITS, false]] as const) {
      if (units > 0) chain.move(asset, 'ben', 'cid', units);
      else chain.move(asset, 'cid', 'ben', -units);
      chain.block();
      expect(waits(), `${units}`).toEqual(is ? [[done, BEN]] : []);
    }
  });

  it('not by those who didn\'t say yes, or whose wallet somebody else has', () => {
    const game = onChia([[BEN, 30], [CID, 45]]);
    const id = game.hire(BEN, DEE);
    const wallet = (who: string): string => game.book.chia!.wallets.find((one) => one.who === who)!.line;
    const lie = (yes: string[], as: string[]): void => {
      const line = game.write({ line: { v: 1, k: 'done', co: game.co, by: BEN, at: now += 1000, to: id, yes, as } });
      expect(game.decide(line, BEN)).toMatchObject({ ok: true });
      chain.block();
      expect(game.ask(id)).toMatchObject({ state: 'open', count: 30 });
    };
    lie([], [wallet(BEN), wallet(CID)]); // Cid said nothing
    lie([wallet(CID)], [wallet(BEN), wallet(CID)]); // that is no yes
    lie([], [id]); // that is no wallet
    lie([game.hire(CID, EVE)], [wallet(BEN), wallet(CID)]); // that was another question
    lie([game.yes(CID, game.hire(ANN, CID))], [wallet(BEN), wallet(CID)]); // …and yes to another one
    lie([game.write({ line: { v: 1, k: 'yes', co: game.co, by: CID, at: now, to: id, of: [[game.co, 1, 45]] } })], [wallet(BEN), wallet(CID)]); // with shares that have no numbers any more
    const false_ = game.write({ line: { v: 1, k: 'speaks', co: game.co, by: BEN, at: now, as: 'Ben', ...proofOf('cid', game.co, CID), height: chain.height } });
    lie([], [wallet(BEN), false_]); // Cid's word is for Cid
    const elsewhere = game.write({ line: { v: 1, k: 'speaks', co: game.co, by: BEN, at: now, as: 'Ben', ...proofOf('cid', game.co, BEN), net: 'mainnet', height: chain.height } });
    lie([], [wallet(BEN), elsewhere]); // that is no wallet on this network
  });

  it('what was asked before that isn\'t decided there', () => {
    const game = company([[BEN, 40]]);
    const id = game.hire(BEN, DEE);
    game.goes(ANN);
    game.goes(BEN);
    game.found(game.made());
    chain.block();
    const line = game.write({ line: { v: 1, k: 'done', co: game.co, by: ANN, at: now, to: id, yes: [], as: game.book.chia!.wallets.filter(({ who }) => who === BEN).map((one) => one.line) } });
    game.decide(line, ANN);
    chain.block();
    expect(game.ask(id)).toBeUndefined();
    expect(game.book.asked.map(({ op }) => op)).not.toContain('decided');
  });

  it('and a sale that is decided there is a sale as any other', () => {
    const game = company([[BEN, 40]]);
    game.write(bring(game.book, game.me(ANN), 'room-1', 'Hall', 'd'.repeat(43)));
    game.goes(ANN);
    game.goes(BEN);
    game.found(game.made());
    chain.block();
    const id = game.write(askToSell(game.book, game.me(ANN), game.book.owns[0], 'iron', 5));
    game.yes(BEN, id);
    game.decide(game.done(BEN, id), BEN);
    now += HOUR;
    chain.block();
    expect(game.ask(id)).toMatchObject({ state: 'passed', passed: now, sale: { bids: [], until: now + 7 * DAY } });
  });

  it('somebody who tells nobody shows all the same that there is something', () => {
    const game = onChia([[BEN, 60]]);
    const secret = new Game().hear(game);
    now += 1000;
    const id = secret.hire(BEN, BEN);
    secret.decide(secret.done(BEN, id), BEN);
    chain.block();
    expect(secret.ask(id).state).toBe('passed');
    expect(game.book.doubts).toEqual([{ k: 'unheard', at: now }]);
    expect(game.ask(id)).toBeUndefined();
    // …also if only a part of it gets around.
    game.hear(secret, [...secret.heard].find(([, { k }]) => k === 'done')![0]);
    expect(game.book.doubts).toEqual([{ k: 'unheard', at: now }]);
    game.hear(secret);
    expect(game.book.doubts).toEqual([]);
    expect(game.ask(id).state).toBe('passed');
    // A mark by somebody without a share says nothing.
    chain.leave({ company: game.co, line: 'x'.repeat(43), sig: 's'.repeat(86), from: homeOf('eve') });
    chain.block();
    expect(game.book.doubts).toEqual([]);
  });

  it('too late is too late, whatever somebody\'s clock says', () => {
    const game = onChia();
    const id = game.hire(ANN, DEE);
    now += ASKED_FOR;
    const done = game.done(ANN, id);
    game.decide(done, ANN);
    now += HOUR;
    chain.block();
    expect(game.ask(id)).toMatchObject({ state: 'over' });
    expect(() => game.done(ANN, id)).toThrow('The time for this is up.');
  });
});

describe('a game that can\'t tell', () => {
  it('says so, and changes nothing', () => {
    const game = onChia([[BEN, 40]]);
    chain.move(game.book.chia!.asset, 'ben', 'cid', 10 * UNITS);
    chain.block();
    const cids = game.speaks(CID);
    const id = game.hire(ANN, CID);
    game.yes(CID, id);
    game.decide(game.done(ANN, id), ANN);
    chain.block();
    const all = game.answers;
    expect(game.read(all)).toMatchObject({ unread: false, chia: {}, asks: [{ id, state: 'passed', count: 70 }] });
    const marks = all.marks!;
    const said = (without: string): Answers['said'] => new Map([...all.said].filter(([name]) => !name.startsWith(without)));
    const some: [string, Answers | undefined][] = [
      ['nothing', undefined],
      ['what is there', { ...all, marks: undefined }],
      ['whether that is all', { ...all, marks: { ...marks, more: true } }],
      ['who the wallets are', { ...all, said: said('proven') }],
      ['whether one of those who decided it has theirs', { ...all, said: said(`proven ${cids}`) }],
      ['whether it was enough', { ...all, said: said('decided') }],
      ['what was made', { ...all, said: said('founded') }],
      ['what is there now', { ...all, marks: { ...marks, at: now - READ_FOR - 1 } }],
      ['what was decided', { ...all, marks: { ...marks, asset: undefined } }],
      ['who has them', { ...all, held: undefined }],
      ['who has them now', { ...all, held: { ...all.held!, at: now - READ_FOR - 1 } }],
      ['who has these', { ...all, held: { ...all.held!, asset: 'aa'.repeat(32) } }],
      ['which network it is', { ...all, net: 'mainnet' }],
    ];
    for (const [what, answers] of some) {
      const book = game.read(answers);
      expect(book.unread, what).toBe(true);
      expect(game.heard.size, what).toBe(book.counts.size); // what it can't judge it keeps for others
      for (const written of [askToHire(book, game.me(ANN), DEE, 'Dee'), giveShares(book, game.me(ANN), BEN, 'Ben', 1, 0), speakFor(book, game.me(ANN), 'Ann', proofOf('ann', game.co, ANN), chain.height), goToChia(book, game.me(ANN), 'ACME', proofOf('ann', game.co, ANN)), makeShares(book, game.me(ANN))]) {
        expect(isWritten(written as Written<Line>), what).toBe(false);
      }
    }
    // …also once nobody's word that they go there is good any more.
    now += GOES_FOR + HOUR;
    const late = game.read();
    expect([late.unread, late.moving, late.shares]).toEqual([true, undefined, new Map([[ANN, 60], [BEN, 40]])]);
    expect(giveShares(late, game.me(ANN), BEN, 'Ben', 1, 0)).toEqual({ error: expect.stringContaining('can\'t') });
    now -= GOES_FOR + HOUR;
    // As long as nothing was read of what the wallets hold now, they have what everybody had to begin with.
    const book = game.read({ ...all, held: undefined });
    expect([book.unread, book.chia!.readAt, book.shares]).toEqual([true, undefined, new Map([[ANN, 60], [BEN, 40]])]);
  });

  it('asks for what it takes, and for nothing before the shares are to go there', () => {
    const game = company([[BEN, 40]]);
    expect(game.read()).toMatchObject({ asked: [], unread: false });
    const goes = [game.goes(ANN), game.goes(BEN)];
    expect(game.read().asked).toEqual(expect.arrayContaining(goes.map((line) => ({ op: 'proven', line }))));
    expect([game.read().asked.length, game.read().unread]).toEqual([2, false]);
    const moved = game.made();
    expect(game.read().asked.map(nameOf).sort()).toEqual(goes.map((line) => `proven ${line}`).sort());
    game.found(moved);
    chain.block();
    expect(game.book.asked.map(({ op }) => op).sort()).toEqual(['founded', 'proven', 'proven']);
  });
});

describe('what anybody can say of a wallet', () => {
  /** What there is still to ask for, with these answers. */
  const open = (game: Game, answers: Answers): Question[] => game.read(answers).asked.filter((question) => !answers.said.has(nameOf(question)));
  /** Eve says that these wallets are hers. */
  const eves = (game: Game, wallet: string, height: number): string =>
    game.write({ line: { v: 1, k: 'speaks', co: game.co, by: EVE, at: now += 1, as: 'Eve', ...proofOf(wallet, game.co, EVE), height } });

  it('gives a game only so much to ask for at a time, and holds up nobody else\'s word for good', () => {
    const game = onChia([[BEN, 30]]);
    chain.move(game.book.chia!.asset, 'ben', 'cid', 5 * UNITS);
    chain.block();
    game.speaks(CID);
    for (let nth = 0; nth < 250; nth += 1) eves(game, `w${nth}`, chain.height);
    const most: number[] = [];
    const read = (answers: Answers): Company => {
      most.push(open(game, answers).length);
      return game.read(answers);
    };
    const all = allAnswers(chain, game.co, game.heard, now, read);
    expect(Math.max(...most)).toBe(100);
    expect(most.length).toBeLessThan(20);
    expect([...game.read(all).shares]).toEqual([[ANN, 70], [BEN, 25], [CID, 5]]);
    // (Nobody keeps what says nothing.)
    expect([...game.read(all).counts].filter((id) => (game.heard.get(id)!.by === EVE))).toEqual([]);
  });

  it('is looked into three times for one wallet, the last ones', () => {
    const game = onChia();
    chain.block(20);
    for (let nth = 0; nth < 10; nth += 1) eves(game, 'eve', chain.height - 10 + nth);
    const heights = game.book.asked.flatMap((question) => (question.op === 'held' ? [question.height] : []));
    expect(heights).toEqual([1, 2, 3].map((back) => chain.height - back));
  });

  it('is looked into once such a block can be there', () => {
    const game = onChia();
    const before = game.answers;
    const height = chain.height + 60;
    eves(game, 'eve', height);
    const asked = (): boolean => {
      const answers = { ...before, said: new Map([...before.said, ...[...game.heard].flatMap(([line, { k }]) => (k === 'speaks' ? [[`proven ${line}`, homeOf('eve')] as const] : []))]) };
      return game.read(answers).asked.some((question) => question.op === 'held' && question.height === height);
    };
    expect(asked()).toBe(false);
    now += 5 * 60_000;
    expect(asked()).toBe(false);
    now += 5 * 60_000; // (that is about 32 blocks, and may be some more)
    expect(asked()).toBe(true);
  });
});

describe('every game', () => {
  it('reads the same, in whatever order it heard of it, and out of what counts alone', () => {
    const game = onChia([[BEN, 30], [CID, 25]]);
    const { asset } = game.book.chia!;
    const id = game.hire(BEN, DEE);
    now += 1000;
    game.yes(CID, id);
    game.decide(game.done(CID, id), CID);
    chain.move(asset, 'ann', 'eve', 20 * UNITS);
    chain.block();
    game.speaks(EVE);
    game.hire(EVE, EVE);
    const book = plain(game.book);
    const lines = [...game.heard];
    const moved = lines.findIndex(([, { k }]) => k === 'moved');
    for (let turn = 0; turn < lines.length; turn += 1) {
      const other = new Game(game.co);
      // (Of a founding and a gift that it heard of before that, a game stays with the gift: here every gift is in it.)
      for (const [one, line] of [...lines.slice(turn), ...lines.slice(0, turn)].reverse()) other.heard.set(one, line);
      expect(plain(other.book), `${turn}`).toEqual(book);
    }
    expect(moved).toBeGreaterThan(0);
    const again = new Game(game.co);
    for (const [one, line] of lines) if (game.book.counts.has(one)) again.heard.set(one, line);
    expect(plain(again.book)).toEqual(book);
  });
});
