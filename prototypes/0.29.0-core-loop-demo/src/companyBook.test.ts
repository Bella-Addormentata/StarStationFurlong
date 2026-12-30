// companyBook.ts: the lines of a company's book, and what every game makes of them.

import { describe, expect, it } from 'vitest';
import {
  ASKED_FOR, BIDS_FOR, BIDS_LATE, CLOSED_AFTER, HIRED_AFTER, MOST_A_DAY, MOST_ASKS, MOST_BID, MOST_TURNS, NAME_MAX, SHARES, TURN,
  asLine, askToClose, askToFire, askToHire, askToSell, bidFor, bring, byTime, companyOf, found, giveShares, isClosed, isIn, isSelling, isTheirs, isWritten, goToChia, keeperOf, lend, letDo,
  lineBytes, lineId, managerOf, mayDo, mayTakeADay, openAsk, readBook, rightsWords, sayYes, signLine, took, turnAt, type Company, type Draft, type Line, type Written,
} from './companyBook';

const DAY = 24 * 60 * 60_000;
const NOW = 1_800_000_000_000;
const key = (name: string): string => name.padEnd(43, '_');
const [ANN, BEN, CID, DEE] = ['ann', 'ben', 'cid', 'dee'].map(key);
const sign = (bytes: Uint8Array): string => `${bytes.length}`.padEnd(86, 's');
const DEED = 'd'.repeat(43);

/** One game: the lines it has heard of, in that order. */
class Game {
  now = NOW;
  readonly heard = new Map<string, Line>();
  co = '';
  /** Signs it, and puts it down; or throws what is wrong with it. */
  write<L extends Line>(written: Written<L>): string {
    if (!isWritten(written)) throw new Error(written.error);
    const line = asLine(signLine(written.line, sign));
    if (!line) throw new Error('This is no line.');
    const id = lineId(line);
    this.heard.set(id, line);
    if (line.k === 'made') this.co = id;
    return id;
  }
  hear(from: Game): this {
    this.co = from.co;
    for (const [id, line] of inOrder([...from.heard.values()].filter((one) => !this.heard.has(lineId(one))))) this.heard.set(id, line);
    return this;
  }
  get book(): Company {
    return readBook(this.co, this.heard, this.now)!;
  }
  me = (who: string) => ({ key: who, now: this.now });
  give = (from: string, to: string, shares: number, chance = 0): string => this.write(giveShares(this.book, this.me(from), to, 'Somebody', shares, chance));
  hire = (by: string, who: string): string => this.write(askToHire(this.book, this.me(by), who, who.slice(0, 3)));
  fire = (by: string, who: string): string => this.write(askToFire(this.book, this.me(by), who));
  let = (by: string, who: string, ...may: ('build' | 'fly')[]): string => this.write(letDo(this.book, this.me(by), who, who.slice(0, 3), may));
  shares = (): Record<string, number> => Object.fromEntries([...this.book.shares].map(([who, n]) => [who.slice(0, 3), n]));
  managers = (): string[] => this.book.managers.filter(({ from }) => from <= this.now).map(({ who }) => who.slice(0, 3));
  may = (who: string): string => (['build', 'fly'] as const).filter((right) => mayDo(this.book, who, right, this.now)).join();
}
/** Ann founds a company, and gives these shares away. */
function company(split: [string, number][] = []): Game {
  const game = new Game();
  game.write(found(game.me(ANN), 'Ann', 'Acme', 'salt'));
  for (const [to, shares] of split) game.give(ANN, to, shares);
  return game;
}
const inOrder = (lines: Iterable<Line>): [string, Line][] => [...lines].map((line): [string, Line] => [lineId(line), line]).sort(byTime);
const apart = (game: Game): Game => new Game().hear(game);

describe('a line', () => {
  it('is known by what it says, and signed for this book alone', () => {
    const game = company();
    const made = game.heard.get(game.co)!;
    expect(companyOf(made)).toBe(game.co);
    expect(lineId({ ...made, sig: 'x' } as Line)).toBe(game.co);
    expect(lineId({ ...made, at: made.at + 1 })).not.toBe(game.co);
    expect(new TextDecoder().decode(lineBytes(made))).toMatch(/^ssf-company-line:v1\n\{"as":"Ann"/);
    expect(new TextDecoder().decode(lineBytes(made))).not.toContain('sig');
  });

  it('is none where anything in it makes no sense', () => {
    const game = company([[BEN, 55]]);
    game.write(lend(game.book, game.me(ANN), 'room-1', 'Hall', DEED, true));
    const vote = game.hire(ANN, BEN);
    game.write(sayYes(game.book, game.me(BEN), openAsk(game.book, 'hire', BEN)!));
    game.let(ANN, BEN, 'build');
    game.fire(ANN, ANN);
    game.write(bring(game.book, game.me(ANN), 'room-2', 'Den', DEED));
    const sale = game.write(askToSell(game.book, game.me(ANN), game.book.owns[0], 'iron', 5));
    game.write({ line: { v: 1, k: 'bid', co: game.co, by: CID, at: NOW, to: sale, as: 'Cid', units: 5 } });
    game.write(took(game.book, game.me(CID), sale, DEED));
    game.write(askToClose(game.book, game.me(ANN), ANN, 'Ann'));
    const wallet = { net: 'testnet11', key: 'a'.repeat(96), word: 'b'.repeat(192) };
    const goes = game.write(goToChia(game.book, game.me(ANN), 'ACME', wallet));
    const word = { v: 1, co: game.co, by: ANN, at: NOW } as const;
    game.write({ line: { ...word, k: 'moved', of: [goes] } });
    game.write({ line: { ...word, k: 'speaks', as: 'Ann', ...wallet, height: 7 } });
    game.write({ line: { ...word, k: 'done', to: vote, yes: [sale], as: [goes] } });
    const lines = [...game.heard.values()];
    expect(new Set(lines.map(({ k }) => k)).size).toBe(16);
    for (const line of lines) {
      expect(asLine(JSON.parse(JSON.stringify(line)))).toEqual(line);
      // Each of its parts matters, but for a few that need not be there.
      for (const part of Object.keys(line)) {
        expect(asLine({ ...line, [part]: undefined }), `${line.k} without ${part}`).toBeNull();
        expect(asLine({ ...line, [part]: { no: 1 } }), `${line.k} with another ${part}`).toBeNull();
      }
    }
    const yes = lines.find(({ k }) => k === 'yes')!;
    expect(asLine({ ...yes, of: [] })).not.toBeNull(); // (with shares that are on Chia)
    for (const of of [[[vote, 0, 3]], [[vote, 5, 4]], [[vote, 1, 101]], [[vote, 1.5, 2]], [['short', 1, 2]], [[vote, 1]], Array(101).fill([vote, 1, 1]), [[vote, 3, 5], [vote, 5, 6]], [[vote, 3, 5], [vote, 1, 2]]]) expect(asLine({ ...yes, of })).toBeNull();
    const made = lines[0];
    for (const split of [[], [[ANN, 99, '']], [[ANN, 50, ''], [ANN, 50, '']], [[ANN, 100]], [['no key', 100, '']], [[ANN, 101, '']]]) expect(asLine({ ...made, split })).toBeNull();
    expect(asLine({ ...made, split: [[ANN, 60, 'Ann'], [BEN, 40, 'Ben']], was: 'vnt-1' })).not.toBeNull();
    for (const name of ['', '  ', 'x'.repeat(NAME_MAX + 1)]) expect(asLine({ ...made, name })).toBeNull();
    const [gave, gone, moved, done] = ['gave', 'goes', 'moved', 'done'].map((kind) => lines.find(({ k }) => k === kind)!);
    for (const line of [gave, gone]) expect(asLine({ ...line, of: [] })).toBeNull();
    for (const of of [[], [goes, goes], ['short'], Array.from({ length: 101 }, (_, i) => `${i}`.padEnd(43, 'x'))]) expect(asLine({ ...moved, of })).toBeNull();
    expect([[], [goes, goes]].map((as) => asLine({ ...done, as }))).toEqual([null, null]);
    expect(asLine({ ...done, yes: [] })).not.toBeNull(); // (whoever asked had enough alone)
    for (const code of ['AC', 'ACMEEE', 'Acme', 'AC1E']) expect(asLine({ ...gone, code })).toBeNull();
    for (const bad of [{ key: 'A'.repeat(96) }, { key: 'a'.repeat(95) }, { word: 'b'.repeat(190) }, { net: 'x'.repeat(33) }]) expect(asLine({ ...gone, ...bad })).toBeNull();
    expect(asLine({ ...gave, to: ANN })).toBeNull(); // to who has them
    expect(asLine({ ...gave, said: Array(500).fill(vote) })).toBeNull(); // as long as a book
    // (What names all that was ever decided can be long.)
    expect([500, 2_000, 2_500].map((many) => asLine({ ...gone, stands: Array(many).fill(vote) }) !== null)).toEqual([true, true, false]);
    expect([null, 7, 'line', [], {}, { ...gave, v: 2 }, { ...gave, by: 'ann' }, { ...gave, at: -1 }].map(asLine)).toEqual(Array(8).fill(null));
  });
});

describe('the shares', () => {
  it('are all the founder\'s, who manages it', () => {
    const game = company();
    expect(game.shares()).toEqual({ ann: SHARES });
    expect(game.managers()).toEqual(['ann']);
    expect(game.book).toMatchObject({ name: 'Acme', founder: ANN, foundedAt: NOW });
    expect([game.may(ANN), game.may(BEN)]).toEqual(['build,fly', '']);
    expect([isIn(game.book, ANN), isIn(game.book, BEN)]).toEqual([true, false]);
  });

  it('go from hand to hand, and nobody gives more than they have', () => {
    const game = company([[BEN, 30], [CID, 5]]);
    game.give(BEN, CID, 10);
    game.give(CID, ANN, 12, 0.5);
    expect(game.shares()).toEqual({ ann: 77, ben: 20, cid: 3 });
    expect([ANN, BEN, CID, DEE].map((who) => game.book.names.get(who))).toEqual(['Ann', 'Somebody', 'Somebody', undefined]); // by her own word
    expect(() => game.give(CID, ANN, 4)).toThrow('You have 3 shares.');
    expect(() => game.give(DEE, ANN, 1)).toThrow('You have no shares in it.');
    expect(() => game.give(ANN, ANN, 1)).toThrow('Pick who gets them.');
    expect(() => game.give(ANN, 'ben', 1)).toThrow('Pick who gets them.');
    for (const shares of [0, -1, 1.5, NaN]) expect(() => game.give(ANN, BEN, shares)).toThrow('whole shares');
    for (const shares of [78, 101]) expect(() => game.give(ANN, BEN, shares)).toThrow('You have 77 shares.');
    game.give(CID, BEN, 3);
    expect(game.shares()).toEqual({ ann: 77, ben: 23 });
    expect(isIn(game.book, CID)).toBe(false);
  });

  it('are given away by nobody else, whatever they sign', () => {
    const game = company([[BEN, 10]]);
    const line = game.heard.get(game.give(BEN, CID, 10))!;
    game.heard.delete(lineId(line));
    for (const by of [ANN, DEE]) {
      const other = { ...line, by, to: DEE === by ? ANN : DEE } as Line;
      game.heard.set(lineId(other), other);
    }
    expect(game.shares()).toEqual({ ann: 90, ben: 10 });
    expect(game.book.counts.size).toBe(2);
  });

  it('are taken from another place in the row by another computer, so that both gifts hold', () => {
    const [laptop, desk] = [company(), new Game()];
    desk.hear(laptop);
    laptop.give(ANN, BEN, 10, 0.2);
    desk.give(ANN, CID, 10, 0.95); // the last five and the first five
    expect(laptop.hear(desk).shares()).toEqual({ ann: 80, ben: 10, cid: 10 });
    expect(desk.hear(laptop).shares()).toEqual(laptop.shares());
  });

  it('that were given to two go to the one that a game heard of first, and else to the earlier', () => {
    const one = company();
    const other = apart(one);
    one.now += DAY;
    one.give(ANN, BEN, 60);
    other.give(ANN, CID, 80); // says that it was a day before
    const late = new Game().hear(one).hear(other);
    const both = new Game();
    both.co = one.co;
    for (const [id, line] of inOrder([...one.heard.values(), ...other.heard.values()])) both.heard.set(id, line);
    for (const game of [one, other, late, both]) game.now = one.now;
    expect(late.shares()).toEqual({ ben: 60, ann: 20, cid: 20 }); // of the 80, those that Ann still had
    expect(both.shares()).toEqual({ cid: 80, ann: 20 });
    expect(late.hear(both).shares()).toEqual({ ben: 60, ann: 20, cid: 20 });
    // What the gift that came to nothing was followed by comes to nothing as well.
    other.give(CID, DEE, 80);
    expect(late.hear(other).shares()).toEqual({ ben: 60, ann: 20, dee: 20 });
  });

  it('can\'t be given away with a line from before they came back', () => {
    const game = company([[BEN, 10]]);
    const old = [...game.heard.values()].at(-1) as Line;
    game.now += DAY;
    game.give(BEN, ANN, 10);
    expect(game.shares()).toEqual({ ann: 100 });
    // The same shares once more, by the hand Ann had them from first.
    game.heard.set(...inOrder([{ ...old, to: CID, at: NOW + 1 } as Line])[0]);
    expect(game.shares()).toEqual({ ann: 100 });
  });

  it('are as its record had them, for a company from before there were books', () => {
    const game = new Game();
    expect(found(game.me(ANN), 'Ann', 'Old', 'salt', { was: 'vnt-1', split: [[ANN, 60, 'Ann'], [BEN, 30, 'Ben']] })).toEqual({ error: expect.stringMatching(/whose all 100 shares are/) });
    game.write(found(game.me(ANN), 'Ann', 'Old', 'salt', { was: 'vnt-1', split: [[ANN, 60, 'Ann'], [BEN, 40, 'B'.repeat(99)]] }));
    expect(game.shares()).toEqual({ ann: 60, ben: 40 });
    expect(game.book.was).toBe('vnt-1');
    expect(game.book.names.get(BEN)).toBe('B'.repeat(NAME_MAX));
    expect(game.managers()).toEqual(['ann']);
    game.give(BEN, CID, 40);
    expect(game.shares()).toEqual({ ann: 60, cid: 40 });
  });
});

describe('a manager', () => {
  it('is one at once where all shares say yes, and else a day after 51 do', () => {
    const alone = company();
    alone.hire(ANN, DEE);
    expect(alone.managers()).toEqual(['ann', 'dee']);

    const game = company([[BEN, 30], [CID, 21]]);
    game.now += 1000;
    const id = game.hire(ANN, DEE);
    expect(game.book.asks).toEqual([{ id, k: 'hire', by: ANN, at: game.now, who: DEE, spoke: [[ANN, id]], yes: expect.any(Set), count: 49, needs: 51, passed: undefined, state: 'open' }]);
    expect(game.book.asks[0].yes.size).toBe(49);
    expect(() => game.hire(ANN, DEE)).toThrow('All of your shares have said yes to this.');
    expect(() => game.hire(DEE, DEE)).toThrow('Only shares have a vote');
    game.now += DAY;
    game.hire(CID, DEE); // the same question: another yes to it
    expect(game.book.asks.map(({ yes, state, passed }) => [yes.size, state, passed])).toEqual([[70, 'passed', game.now]]);
    expect(game.managers()).toEqual(['ann']);
    expect(game.book.managers.map(({ who, from }) => [who, from])).toEqual([[ANN, NOW], [DEE, game.now + HIRED_AFTER]]);
    expect(isIn(game.book, DEE)).toBe(true);
    game.now += HIRED_AFTER - 1;
    expect([game.managers(), game.may(DEE)]).toEqual([['ann'], '']);
    game.now += 1;
    expect([game.managers(), game.may(DEE)]).toEqual([['ann', 'dee'], 'build,fly']);
    expect(() => game.hire(BEN, DEE)).toThrow('They are a manager.');
    expect(() => game.write(sayYes(game.book, game.me(BEN), game.book.asks[0]))).toThrow('This is decided.');
  });

  it('is one sooner than in a day where the last share says yes before', () => {
    const game = company([[BEN, 1]]);
    game.hire(ANN, DEE);
    game.now += 1000;
    game.write(sayYes(game.book, game.me(BEN), { ...game.book.asks[0], state: 'open' }));
    expect(game.managers()).toEqual(['ann', 'dee']);
    expect(game.book.managers[1].from).toBe(game.now);
  });

  it('is sent off at once, also the founder, and what they let others do stays', () => {
    const game = company([[BEN, 51]]);
    game.hire(BEN, BEN);
    game.now += DAY;
    game.let(ANN, CID, 'build');
    game.let(BEN, CID, 'fly');
    game.let(ANN, DEE, 'build');
    const said = [...game.book.may.values()].map(({ id }) => id);
    expect([game.may(CID), game.may(DEE)]).toEqual(['fly', 'build']);
    game.now += 1000;
    const id = game.fire(BEN, ANN);
    expect((game.heard.get(id) as { keeps: string[] }).keeps).toEqual([said[1]]); // the last word on Cid is Ben's
    expect([game.managers(), game.may(ANN), game.may(CID), game.may(DEE)]).toEqual([['ben'], '', 'fly', 'build']);
    expect(() => game.let(ANN, ANN, 'build')).toThrow('Only a manager can say that.');
    expect(() => game.fire(ANN, ANN)).toThrow('They are no manager.');
    // Ben can be sent off, too, and then there is none. (The shares can always appoint one.)
    game.fire(BEN, BEN);
    expect(game.managers()).toEqual([]);
    expect(game.may(DEE)).toBe('build');
  });

  it('who was sent off can\'t let anybody do something by dating it back', () => {
    const game = company([[BEN, 51]]);
    const late = apart(game);
    game.now += 1000;
    game.fire(BEN, ANN);
    late.let(ANN, CID, 'build', 'fly');
    expect(late.may(CID)).toBe('build,fly');
    for (const one of [game.hear(late), late.hear(game)]) {
      one.now = game.now;
      expect([one.managers(), one.may(CID)]).toEqual([[], '']);
    }
  });

  it('who was sent off twice keeps only what both questions left standing', () => {
    const game = company([[BEN, 51]]);
    const other = apart(game);
    game.let(ANN, CID, 'build');
    game.fire(BEN, ANN);
    expect(game.may(CID)).toBe('build');
    other.now += 1;
    other.fire(BEN, ANN); // had not heard of it
    expect(game.hear(other).may(CID)).toBe('');
  });

  it('can be appointed again after that, by another question', () => {
    const game = company([[BEN, 51]]);
    game.fire(BEN, ANN);
    game.now += 1000;
    game.hire(BEN, ANN);
    game.now += DAY;
    expect(game.managers()).toEqual(['ann']);
    // The question that sent them off ended what they were one by then, and no more.
    expect(game.book.managers[0].id).not.toBe(game.co);
  });

  it('is sent off with all they are one by, and somebody else is not', () => {
    const game = company();
    const other = apart(game);
    game.hire(ANN, DEE);
    other.now += 1;
    other.hire(ANN, DEE);
    game.hear(other).now += 10;
    expect(game.managers()).toEqual(['ann', 'dee', 'dee']);
    const id = game.fire(ANN, DEE);
    expect(game.managers()).toEqual(['ann']);
    // A question about Ben that ends what Dee is a manager by does nothing.
    const line = { ...game.heard.get(id)!, who: BEN } as Line;
    game.heard.delete(id);
    game.heard.set(lineId(line), line);
    expect(game.managers()).toEqual(['ann', 'dee', 'dee']);
  });
});

describe('a yes', () => {
  it('stays when its share goes to somebody else, who can\'t say it again with that one', () => {
    const game = company([[BEN, 40]]);
    game.hire(BEN, BEN);
    game.give(BEN, CID, 40);
    const [ask] = game.book.asks;
    expect([ask.yes.size, ask.state]).toEqual([40, 'open']);
    expect(() => game.write(sayYes(game.book, game.me(CID), ask))).toThrow('All of your shares have said yes to this.');
    game.give(ANN, CID, 11);
    game.write(sayYes(game.book, game.me(CID), ask));
    expect(game.book.asks[0]).toMatchObject({ state: 'passed' });
    expect(game.book.asks[0].yes.size).toBe(51);
  });

  it('is named by the line that gives its share away, and what other shares said is not', () => {
    const game = company([[BEN, 40]]);
    const asked = game.hire(BEN, BEN);
    const [mine, his] = [game.give(ANN, CID, 1), game.give(BEN, CID, 1)].map((id) => (game.heard.get(id) as { said: string[] }).said);
    expect([mine, his]).toEqual([[], [asked]]);
    // Nor what others of the player's own said.
    game.give(ANN, BEN, 10);
    expect((game.heard.get(game.give(BEN, CID, 5, 0.9)) as { said: string[] }).said).toEqual([]);
  });

  it('is later than the question, whatever the clock says, and one that adds nothing is not kept', () => {
    const game = company([[BEN, 40]]);
    const asked = game.hire(BEN, DEE);
    const other = apart(game);
    other.now = game.now - 5000;
    const early = other.write(sayYes(other.book, other.me(ANN), other.book.asks[0]));
    expect(other.heard.get(early)!.at).toBe(game.now + 1);
    // Ann says it on another computer as well, later.
    game.now += 5000;
    const late = game.write(sayYes(game.book, game.me(ANN), game.book.asks[0]));
    expect(game.book.asks[0].passed).toBe(game.now);
    game.hear(other);
    expect(game.book.asks[0].passed).toBe(NOW + 1);
    expect([asked, early, late].map((id) => game.book.counts.has(id))).toEqual([true, true, false]);
    // Whoever has heard of that one alone still has to know that it was said.
    expect((game.heard.get(game.give(ANN, CID, 60)) as { said: string[] }).said.sort()).toEqual([early, late].sort());
  });

  it('counts only if whoever gave the share away said that it was given', () => {
    const game = company([[BEN, 60]]);
    const cheat = apart(game);
    game.now += 1000;
    game.give(BEN, CID, 60);
    // Ben still has them in a copy of the book from before, and dates all of it back.
    cheat.hire(BEN, BEN);
    expect(cheat.book.asks[0].state).toBe('passed');
    game.hear(cheat);
    expect(game.book.asks).toEqual([]);
    expect(game.book.counts.size).toBe(3); // the first line and two gifts: no game keeps the rest of it
    // Nor does it count for a question that somebody else asks.
    game.hire(CID, CID);
    expect(game.book.asks[0].yes.size).toBe(60);
  });

  it('of a share that came back is another one', () => {
    const game = company([[BEN, 60]]);
    game.give(BEN, ANN, 60);
    game.now += 1000;
    const id = game.hire(ANN, DEE);
    expect(game.book.asks[0].yes.size).toBe(100);
    expect((game.heard.get(id) as { of: unknown[] }).of.length).toBe(2); // some she always had, some by Ben's line
    // Ben has none, so none of his says anything.
    const of = (game.heard.get(id) as { of: unknown[] }).of;
    const yes = { v: 1, k: 'yes', co: game.co, by: BEN, at: game.now, to: id, of, sig: sign(new Uint8Array(1)) } as Line;
    game.heard.set(lineId(yes), yes);
    expect(game.book.said.size).toBe(1);
  });

  it('counts for 30 days after the question, and what is over goes a week later', () => {
    const game = company([[BEN, 51], [CID, 2]]);
    game.hire(ANN, DEE);
    const [ask] = game.book.asks;
    const intime = apart(game);
    intime.now += ASKED_FOR;
    intime.write(sayYes(intime.book, intime.me(BEN), ask));
    expect(intime.book.asks[0].state).toBe('passed');
    game.now += ASKED_FOR + 1;
    expect(game.book.asks[0].state).toBe('over');
    expect(() => game.write(sayYes(game.book, game.me(BEN), game.book.asks[0]))).toThrow('The time for this is up.');
    // One that is signed all the same, too late.
    const late = apart(game);
    late.now = game.now;
    late.write(sayYes(late.book, late.me(BEN), ask));
    expect(late.book.asks[0].state).toBe('over');
    expect(openAsk(game.book, 'hire', DEE)).toBeUndefined();
    game.now += 7 * DAY;
    expect(game.book.asks).toEqual([]);
    expect(game.book.counts.size).toBe(3);
    // What was decided never goes, also where the last yes comes in now.
    game.hear(intime).now += 365 * DAY;
    expect(game.managers()).toEqual(['ann', 'dee']);
    // Nobody who signs far ahead is listened to before that.
    const ahead = company([[BEN, 51]]);
    ahead.now += 2 * 60 * 60_000;
    ahead.hire(BEN, DEE);
    ahead.now = NOW;
    expect(ahead.book.asks).toEqual([]);
  });

  it('is asked for so many questions of one player\'s at a time and no more', () => {
    const game = company([[BEN, 50]]);
    for (let i = 0; i < MOST_ASKS; i += 1) {
      game.now += 1000;
      game.hire(BEN, key(`p${i}`));
    }
    expect(() => game.hire(BEN, DEE)).toThrow(`You have asked ${MOST_ASKS} things in 30 days.`);
    const other = apart(game);
    for (const id of [...other.heard.keys()].slice(2)) other.heard.delete(id);
    other.now = game.now + 1000;
    other.hire(BEN, DEE); // had not heard of the others
    game.hear(other).now = other.now;
    expect([game.book.asks.length, game.book.asks.some(({ who }) => who === DEE)]).toEqual([MOST_ASKS, false]);
    game.hire(ANN, DEE);
    game.now += ASKED_FOR;
    game.hire(BEN, CID);
    expect(game.book.asks.filter(({ state }) => state === 'open').map(({ who }) => who)).toEqual([CID, DEE]);
  });
});

describe('what somebody may do', () => {
  it('is what a manager said last, whichever of them, and a share alone gives nothing', () => {
    const game = company([[BEN, 60]]);
    expect(game.may(BEN)).toBe('');
    game.hire(BEN, DEE);
    game.now += DAY;
    game.let(ANN, BEN, 'build', 'fly');
    expect(game.may(BEN)).toBe('build,fly');
    // By a clock that is behind: it is later than the last word all the same.
    game.now -= 1000;
    const slow = apart(game);
    slow.now = game.now + 500;
    slow.write(letDo(slow.book, { key: DEE, now: slow.now + 500 }, BEN, 'Ben', ['fly']));
    game.now += 1000;
    expect(game.hear(slow).may(BEN)).toBe('fly');
    game.let(ANN, BEN);
    expect([game.may(BEN), isIn(game.book, BEN), isIn(game.book, CID)]).toEqual(['', true, false]);
    game.let(ANN, CID, 'fly');
    expect(isIn(game.book, CID)).toBe(true);
    game.let(ANN, CID);
    expect(isIn(game.book, CID)).toBe(false);
  });

  it('is nothing that was signed by somebody who was no manager then', () => {
    const game = company([[BEN, 60]]);
    const hired = game.hire(BEN, BEN);
    const line = (by: string, from: string, at: number): Line => ({ v: 1, k: 'lets', co: game.co, by, at, who: CID, as: 'Cid', may: ['build'], from, sig: sign(new Uint8Array(1)) });
    const says = (one: Line): string => {
      const other = apart(game);
      other.now = NOW + 2 * DAY;
      other.heard.set(lineId(one), one);
      return other.may(CID);
    };
    expect(says(line(BEN, hired, NOW + DAY))).toBe('build');
    expect(says(line(BEN, hired, NOW + DAY - 1))).toBe(''); // the day before
    expect(says(line(BEN, game.co, NOW + DAY))).toBe(''); // by what Ann is one
    expect(says(line(DEE, hired, NOW + DAY))).toBe('');
    expect(says(line(BEN, DEED, NOW + DAY))).toBe('');
  });

  it('is to take things out of its stores, so much a day', () => {
    const game = company([[BEN, 10]]);
    const day = (who: string): number => mayTakeADay(game.book, who, game.now);
    const lets = (may: Parameters<typeof letDo>[4], units?: number): string => {
      game.now += 1;
      return game.write(letDo(game.book, game.me(ANN), BEN, 'Ben', may, units));
    };
    expect([day(ANN), day(BEN)]).toEqual([Infinity, 0]);
    for (const units of [undefined, 0, -1, 1.5, NaN, MOST_A_DAY + 1]) expect(() => lets(['stores'], units), String(units)).toThrow(/how many units/);
    lets(['fly', 'stores'], MOST_A_DAY);
    expect([day(BEN), mayDo(game.book, BEN, 'stores', game.now), rightsWords(game.book.may.get(BEN)!)]).toEqual([1000, true, 'FLY and STORES (1000 units a day)']);
    lets(['stores'], 1);
    expect([day(BEN), rightsWords(game.book.may.get(BEN)!)]).toEqual([1, 'STORES (1 unit a day)']);
    // An amount is nothing without the right, nor the other way round.
    const id = lets(['build'], 7);
    expect([day(BEN), rightsWords(game.book.may.get(BEN)!), 'day' in game.heard.get(id)!]).toEqual([0, 'BUILD', false]);
    const line = { ...game.heard.get(id)!, at: game.now + 1 } as unknown as Record<string, unknown>;
    for (const units of [0, -1, 1.5, '7', null, MOST_A_DAY + 1]) expect(asLine({ ...line, may: ['stores'], day: units }), String(units)).toBeNull();
    const other = asLine({ ...line, may: ['build'], day: 7 })!; // by some other version of the game
    game.heard.set(lineId(other), other);
    expect(day(BEN)).toBe(0);
    const without = asLine({ ...line, at: game.now + 2, may: ['stores', 'fly'] })!;
    game.heard.set(lineId(without), without);
    expect([day(BEN), game.may(BEN), mayDo(game.book, BEN, 'stores', game.now)]).toEqual([0, 'fly', false]);
  });

  it('is only what this game knows of', () => {
    const game = company();
    const line = { v: 1, k: 'lets', co: game.co, by: ANN, at: NOW + 1, who: CID, as: 'Cid', may: ['fly', 'bake'], from: game.co, sig: sign(new Uint8Array(1)) } as unknown as Line;
    expect(asLine(line)).not.toBeNull(); // from a later version of the game
    game.heard.set(lineId(line), line);
    expect(game.book.may.get(CID)?.rights).toEqual(['fly']);
  });
});

describe('a module', () => {
  it('is lent to the company by who has to do with it, until they take it back', () => {
    const game = company([[BEN, 10]]);
    game.write(lend(game.book, game.me(BEN), 'room-1', 'Hall', DEED, true));
    expect(game.book.lent).toEqual([{ room: 'room-1', name: 'Hall', by: BEN, at: NOW, deed: DEED, on: true }]);
    game.write(lend(game.book, game.me(BEN), 'room-1', 'Hall', DEED, false));
    expect(game.book.lent).toEqual([{ room: 'room-1', name: 'Hall', by: BEN, at: NOW + 1, deed: DEED, on: false }]);
    expect(game.book.counts.size).toBe(3); // the last word alone
    expect(() => game.write(lend(game.book, game.me(CID), 'room-2', 'Pit', DEED, true))).toThrow('Only its shareholders and managers');
    game.heard.set('x', { v: 1, k: 'lent', co: game.co, by: CID, at: NOW, room: 'room-2', name: 'Pit', deed: DEED, on: true, sig: '' });
    expect(game.book.lent.length).toBe(1);
    // Without a share any more they can take it back, and not lend another one.
    game.give(BEN, ANN, 10);
    expect(isWritten(lend(game.book, game.me(BEN), 'room-1', 'Hall', DEED, false))).toBe(true);
    expect(isWritten(lend(game.book, game.me(BEN), 'room-1', 'Hall', DEED, true))).toBe(false);
  });
});

describe('a book', () => {
  it('leaves alone what a later game wrote in it', () => {
    const game = company([[BEN, 10]]);
    const { of: _, ...gave } = [...game.heard.values()][1] as unknown as Record<string, unknown>;
    const line = asLine({ ...gave, k: 'toString' })!;
    expect(line).not.toBeNull();
    const before = game.book;
    game.heard.set(lineId(line), line);
    expect(game.book).toEqual(before);
    expect([{ ...gave, k: 'x'.repeat(17) }, { ...gave, k: 7 }, { ...gave, k: 'sold', co: 'acme' }].map(asLine)).toEqual([null, null, null]);
  });

  it('is none without its first line, and has nothing of another company in it', () => {
    const [one, other] = [company([[BEN, 10]]), new Game()];
    other.write(found(other.me(BEN), 'Ben', 'Other', 'salt'));
    expect(readBook(DEED, one.heard, NOW)).toBeNull();
    expect(readBook([...one.heard.keys()][1], one.heard, NOW)).toBeNull();
    const line = { ...(giveShares(other.book, other.me(BEN), CID, 'Cid', 10, 0) as { line: Draft }).line, co: one.co, sig: '' } as Line;
    one.heard.set(lineId(line), line);
    one.heard.set(other.co, other.heard.get(other.co)!);
    expect([one.shares(), one.managers()]).toEqual([{ ann: 90, ben: 10 }, ['ann']]);
    expect(managerOf(one.book, BEN, NOW)).toBeUndefined();
  });

  it('comes out the same in whatever order the lines came in', () => {
    const game = company([[BEN, 30], [CID, 25]]);
    game.hire(BEN, DEE);
    game.write(sayYes(game.book, game.me(CID), game.book.asks[0]));
    game.now += DAY;
    game.let(ANN, BEN, 'build');
    game.now += 1;
    game.give(CID, DEE, 20);
    game.fire(ANN, ANN);
    game.write(sayYes(game.book, game.me(DEE), game.book.asks[0]));
    const { hands: _, ...plain } = game.book;
    const lines = [...game.heard];
    for (let turn = 1; turn < lines.length; turn += 1) {
      for (const other of [[...lines.slice(turn), ...lines.slice(0, turn)], [...lines].reverse()]) expect(readBook(game.co, new Map(other), game.now)).toMatchObject(plain);
    }
    // …and out of the lines that count alone.
    expect(readBook(game.co, new Map(lines.filter(([id]) => game.book.counts.has(id))), game.now)).toMatchObject(plain);
  });
});

describe('a book as it was at some time', () => {
  const then = (game: Game, at: number): Company => readBook(game.co, game.heard, game.now, at)!;
  const could = (game: Game, who: string, at: number): string => (['build', 'fly'] as const).filter((right) => mayDo(then(game, at), who, right, at)).join();

  it('has who managed it then, what others might do, and what was lent to it', () => {
    const game = company([[BEN, 51]]);
    const at: number[] = [];
    const next = (): void => {
      at.push(game.now);
      game.now += 2 * DAY;
    };
    const lent = (on: boolean): string => game.write(lend(game.book, game.me(ANN), 'room-1', 'Hall', DEED, on));
    next();
    game.let(ANN, CID, 'build');
    lent(true);
    next();
    game.let(ANN, CID, 'build', 'fly');
    game.hire(BEN, DEE);
    lent(false);
    next();
    game.fire(BEN, ANN);
    game.write(bring(game.book, game.me(BEN), 'room-2', 'Den', DEED));
    next();
    game.let(DEE, CID);
    next();
    const all = [...at, at[2] + HIRED_AFTER - 1, at[2] + HIRED_AFTER, at[3] - 1, at[4] - 1];
    expect(all.map((time) => could(game, CID, time))).toEqual(['', 'build', 'build,fly', 'build,fly', '', 'build,fly', 'build,fly', 'build,fly', 'build,fly']);
    expect(all.map((time) => could(game, ANN, time) && 'x').join()).toBe('x,x,x,,,x,x,x,');
    expect(all.map((time) => could(game, DEE, time) && 'x').join()).toBe(',,,x,x,,x,x,x');
    expect(at.map((time) => then(game, time).lent.map(({ on }) => on))).toEqual([[], [true], [false], [false], [false]]);
    expect(at.map((time) => then(game, time).owns.length)).toEqual([0, 0, 0, 1, 1]);
    // (As it is now it is the same, and none of that is a line that a game no longer needs.)
    expect(then(game, game.now)).toEqual(game.book);
    for (const [id, line] of game.heard) if (line.k === 'lets') expect(game.book.counts.has(id)).toBe(true);
  });

  it('has what a manager had let somebody do, also where another one had the last word on that before they were sent off', () => {
    const game = company([[BEN, 51]]);
    game.hire(BEN, BEN);
    game.now += DAY;
    game.let(ANN, CID, 'build');
    game.now += DAY;
    game.let(BEN, CID, 'fly');
    game.now += DAY;
    game.fire(BEN, ANN);
    expect([2, 1.5, 1, 0].map((days) => could(game, CID, game.now - days * DAY))).toEqual(['build', 'build', 'fly', 'fly']);
    // (Dee, who never managed it, says that she has the last word on whom Ann had let do something.)
    const late = apart(game);
    const { id: _, ...line } = { ...[...game.heard.values()].find(({ k }) => k === 'lets')!, id: 0 };
    for (const more of [{ by: ANN, who: DEE, at: game.now - 2 * DAY }, { by: DEE, who: DEE, at: game.now }]) late.write({ line: { ...line, ...more, sig: undefined } as unknown as Draft<Line> });
    expect(could(late, DEE, game.now - DAY)).toBe('');
  });

  it('has nothing that somebody wrote after they were sent off, with a date from before', () => {
    const game = company([[BEN, 51]]);
    const start = game.now;
    game.let(ANN, CID, 'build');
    game.now += DAY;
    const late = apart(game);
    game.now += DAY;
    game.fire(BEN, ANN);
    late.let(ANN, DEE, 'build');
    late.now += 5;
    late.let(ANN, DEE, 'build', 'fly');
    late.let(ANN, CID, 'build', 'fly');
    game.hear(late);
    expect([start, late.now - 1, late.now, game.now - 1, game.now].map((at) => [could(game, DEE, at), could(game, CID, at)])).toEqual([['', 'build'], ['', 'build'], ['', 'build'], ['', 'build'], ['', 'build']]);
  });

  it('has no vote of a share from before, once that is somebody else\'s who doesn\'t know of it', () => {
    const game = company();
    const late = apart(game);
    game.now += DAY;
    game.give(ANN, BEN, 100);
    late.now += 5;
    late.hire(ANN, DEE);
    expect(could(late, DEE, late.now)).toBe('build,fly');
    expect(could(game.hear(late), DEE, late.now)).toBe('');
  });

  it('is closed from then on, and not before', () => {
    const game = company();
    game.let(ANN, DEE, 'build');
    game.write(askToClose(game.book, game.me(ANN), CID, 'Cid'));
    const { at } = game.book.closes!;
    game.now = at + DAY;
    expect([at - 1, at].map((time) => [ANN, CID, DEE].map((who) => could(game, who, time)))).toEqual([['build,fly', '', 'build'], ['', 'build,fly', '']]);
  });
});

describe('a module of the company\'s own', () => {
  const HOUR = 60 * 60_000;
  const [HALL, OTHER] = ['h'.repeat(43), 'o'.repeat(43)];
  /** Ann, Ben and Cid have 40, 30 and 30 shares; Ann brought the hall. */
  const withHall = (): Game => {
    const game = company([[BEN, 30], [CID, 30]]);
    game.write(bring(game.book, game.me(ANN), 'room-1', 'Hall', HALL));
    return game;
  };
  const hall = (game: Game) => game.book.owns[0];
  const saleOf = (game: Game, ask: string) => game.book.asks.find(({ id }) => id === ask)!;
  /** Ann and Ben sell it, for 20 iron ore at least. */
  const sells = (game: Game, least = 20): string => {
    const ask = game.write(askToSell(game.book, game.me(ANN), hall(game), 'iron', least));
    game.write(sayYes(game.book, game.me(BEN), saleOf(game, ask)));
    return ask;
  };
  const bid = (game: Game, who: string, ask: string, units: number): string => game.write(bidFor(game.book, game.me(who), who.slice(0, 3), saleOf(game, ask), units));
  const turn = (game: Game, ask: string, at = game.now): string | undefined => turnAt(saleOf(game, ask).sale!, at)?.by.slice(0, 3);

  it('is on its list, once, by the word of somebody who has to do with it', () => {
    const game = withHall();
    expect(game.book.owns).toEqual([{ room: 'room-1', name: 'Hall', by: ANN, at: NOW, deed: HALL }]);
    game.now += 5;
    game.write(bring(game.book, game.me(BEN), 'room-2', 'Mine', HALL)); // the same one
    game.write(bring(game.book, game.me(DEE), 'room-3', 'Den', OTHER)); // Dee is nobody in it
    expect(game.book.owns.map(({ name }) => name)).toEqual(['Hall']);
  });

  it('is kept by who brought it as long as they manage it, or else by who has been a manager for longest', () => {
    const game = withHall();
    const keeper = (): string => keeperOf(game.book, ANN, game.now).slice(0, 3);
    expect([keeper(), keeperOf(game.book, BEN, game.now)]).toEqual(['ann', ANN]);
    const vote = game.hire(ANN, CID);
    game.write(sayYes(game.book, game.me(BEN), saleOf(game, vote)));
    game.now += 5;
    const other = game.hire(ANN, BEN);
    game.write(sayYes(game.book, game.me(CID), saleOf(game, other)));
    game.write(askToFire(game.book, game.me(BEN), ANN));
    game.write(sayYes(game.book, game.me(CID), openAsk(game.book, 'fire', ANN)!));
    expect(keeper()).toBe('ann'); // there is no other one yet
    game.now += HIRED_AFTER;
    expect(keeper()).toBe('cid');
  });

  it('is sold by 67 shares, and not by 66', () => {
    const game = company([[BEN, 27]]);
    game.write(bring(game.book, game.me(ANN), 'room-1', 'Hall', HALL));
    game.give(ANN, CID, 7); // Ann has 66 left
    const ask = game.write(askToSell(game.book, game.me(ANN), hall(game), 'iron', 20));
    expect(saleOf(game, ask)).toMatchObject({ k: 'sell', who: '', state: 'open', needs: 67, sale: { room: 'room-1', name: 'Hall', deed: HALL, good: 'iron', least: 20, bids: [] } });
    expect(saleOf(game, ask).sale!.until).toBeUndefined();
    expect(() => bid(game, DEE, ask, 30)).toThrow('It is not for sale.');
    game.now += HOUR;
    game.write(sayYes(game.book, game.me(CID), saleOf(game, ask)));
    expect(saleOf(game, ask)).toMatchObject({ state: 'passed', passed: game.now, sale: { until: game.now + BIDS_FOR } });
  });

  it('is asked for in whole units of something, by who has shares', () => {
    const game = withHall();
    for (const least of [0, 1.5, MOST_BID + 1, NaN]) expect(askToSell(game.book, game.me(ANN), hall(game), 'iron', least)).toEqual({ error: 'Say how many, in whole units, 1 at least and 1000 at most.' });
    expect(askToSell(game.book, game.me(ANN), hall(game), '', 5)).toEqual({ error: 'Pick what is to be paid with.' });
    expect(askToSell(game.book, game.me(DEE), hall(game), 'iron', 5)).toEqual({ error: 'Only shares have a vote, and you have none in it.' });
    // The same question again is a yes to it, another one is another one.
    const ask = game.write(askToSell(game.book, game.me(ANN), hall(game), 'iron', 5));
    expect(askToSell(game.book, game.me(BEN), hall(game), 'iron', 5)).toMatchObject({ line: { k: 'yes', to: ask } });
    for (const [good, least] of [['ice', 5], ['iron', 6]] as const) expect(askToSell(game.book, game.me(BEN), hall(game), good, least)).toMatchObject({ line: { k: 'sell', good, least } });
  });

  it('goes to who bids most in time, and to the first of two who bid as much', () => {
    const game = withHall();
    const ask = sells(game);
    const until = saleOf(game, ask).sale!.until!;
    expect(() => bid(game, DEE, ask, 19)).toThrow('20 at least');
    bid(game, DEE, ask, 20);
    expect(() => bid(game, DEE, ask, 25)).toThrow('Yours is the highest bid.');
    expect(() => bid(game, CID, ask, 20)).toThrow('21 at least');
    bid(game, BEN, ask, 21);
    bid(game, DEE, ask, 22);
    const other = apart(game);
    game.now += 5;
    bid(game, CID, ask, 30);
    other.now += 6;
    bid(other, BEN, ask, 30); // out of touch with Cid
    game.hear(other);
    game.now += 5;
    bid(game, DEE, ask, 31);
    expect(saleOf(game, ask).sale!.bids.map(({ by, units }) => [by.slice(0, 3), units])).toEqual([['dee', 31], ['cid', 30], ['ben', 30]]);
    // Nobody has a turn before a late one could have come in.
    game.now = until + 1;
    expect(() => bid(game, BEN, ask, 50)).toThrow('The bids are over.');
    expect([until + 1, until + BIDS_LATE - 1, until + BIDS_LATE, until + BIDS_LATE + TURN - 1, until + BIDS_LATE + TURN, until + BIDS_LATE + 3 * TURN - 1, until + BIDS_LATE + 3 * TURN].map((at) => turn(game, ask, at)))
      .toEqual([undefined, undefined, 'dee', 'dee', 'cid', 'ben', undefined]);
    expect(turnAt(saleOf(game, ask).sale!, until + BIDS_LATE + TURN)).toEqual({ by: CID, units: 30, until: until + BIDS_LATE + 2 * TURN });
  });

  it('takes no bid from before it was decided or after the end, nor one that is too low, whatever they sign', () => {
    const game = withHall();
    const ask = sells(game);
    const raw = (who: string, at: number, units: number, to = ask): string => game.write({ line: { v: 1, k: 'bid', co: game.co, by: who, at, to, as: 'X', units } });
    const { passed, sale } = saleOf(game, ask);
    raw(DEE, passed! - 1, 90);
    raw(DEE, sale!.until! + 1, 90);
    raw(DEE, passed!, 19);
    game.now += BIDS_FOR + 5;
    expect(saleOf(game, ask).sale!.bids).toEqual([]);
    raw(DEE, game.now - 5, 22);
    raw(DEE, game.now - 5, 21); // the lower one of two of theirs
    expect(saleOf(game, ask).sale!.bids.map(({ units }) => units)).toEqual([22]);
  });

  it('keeps as many bids as there are turns, and those alone', () => {
    const game = withHall();
    const ask = sells(game);
    const bidders = Array.from({ length: MOST_TURNS + 2 }, (_, i) => key(`bidder${i}`));
    const ids = bidders.map((who, i) => bid(game, who, ask, 30 + i));
    const { sale } = saleOf(game, ask);
    expect(sale!.bids.map(({ units }) => units)).toEqual([36, 35, 34, 33, 32]);
    expect(ids.map((id) => game.book.counts.has(id))).toEqual([false, false, true, true, true, true, true]);
    expect(game.book.names.get(bidders[6])).toBe('bid');
    // It ends with the last turn, though there are more who bid.
    const end = sale!.until! + BIDS_LATE + MOST_TURNS * TURN;
    expect([isSelling(sale!, end - 1), isSelling(sale!, end)]).toEqual([true, false]);
    for (const who of bidders) game.write(took(game.book, { key: who, now: end }, ask, HALL));
    game.now = end;
    expect(hall(game).gone).toBeUndefined();
  });

  it('is theirs who take it in their turn, and leaves the company\'s list', () => {
    const game = withHall();
    const ask = sells(game);
    bid(game, CID, ask, 30);
    game.now += 5;
    bid(game, DEE, ask, 40);
    const start = saleOf(game, ask).sale!.until! + BIDS_LATE;
    const theirs = (who: string, at: number, deed = HALL): number => isTheirs(game.book, ask, deed, who, at);
    expect([theirs(DEE, start - 1), theirs(DEE, start), theirs(CID, start), theirs(DEE, start + TURN), theirs(CID, start + TURN), theirs(CID, start + 2 * TURN), theirs(DEE, start, OTHER), theirs(BEN, start)]).toEqual([0, 2, 1, 1, 2, 0, 0, 0]);
    expect(isTheirs(game.book, 'x'.repeat(43), HALL, DEE, start)).toBe(0);
    // Ben says so, who didn't bid, and Dee of another module, and too soon.
    game.now = start;
    game.write(took(game.book, game.me(BEN), ask, HALL));
    game.write(took(game.book, game.me(DEE), ask, OTHER));
    game.write(took(game.book, { key: DEE, now: start - 1 }, ask, HALL));
    expect(hall(game).gone).toBeUndefined();
    expect(isSelling(saleOf(game, ask).sale!, game.now)).toBe(true);
    game.now += 5;
    const id = game.write(took(game.book, game.me(DEE), ask, HALL));
    expect(hall(game).gone).toEqual({ to: DEE, at: game.now });
    expect(saleOf(game, ask).sale!.taken).toEqual({ id, by: DEE, at: game.now });
    expect(isSelling(saleOf(game, ask).sale!, game.now)).toBe(false);
    expect(askToSell(game.book, game.me(ANN), hall(game), 'iron', 5)).toEqual({ error: 'It is no longer the company\'s.' });
    // It stays in the book for good, with all that bears it out.
    game.now += 400 * DAY;
    const again = readBook(game.co, new Map([...game.heard].filter(([line]) => game.book.counts.has(line))), game.now)!;
    expect(again.owns).toEqual(game.book.owns);
    expect(isTheirs(again, ask, HALL, DEE, start)).toBe(2);
  });

  it('is theirs who took it without having heard of a higher bid, unless that one takes it in their turn', () => {
    const game = withHall();
    const ask = sells(game);
    bid(game, CID, ask, 30);
    const cids = apart(game);
    bid(game, DEE, ask, 40);
    for (let i = 0; i < MOST_TURNS; i += 1) bid(game, key(`bidder${i}`), ask, 50 + i);
    const start = saleOf(game, ask).sale!.until! + BIDS_LATE;
    cids.now = start + 5;
    const id = cids.write(took(cids.book, cids.me(CID), ask, HALL));
    game.now = start + 9;
    game.hear(cids);
    // His bid is far from having a turn, and still there.
    expect(saleOf(game, ask).sale).toMatchObject({ taken: { id, by: CID }, bids: { length: MOST_TURNS + 1, [MOST_TURNS]: { by: CID, units: 30 } } });
    expect(game.book.owns[0].gone!.to).toBe(CID);
    expect(readBook(game.co, new Map([...game.heard].filter(([line]) => game.book.counts.has(line))), game.now)!.owns).toEqual(game.book.owns);
    const highest = key(`bidder${MOST_TURNS - 1}`);
    game.write(took(game.book, game.me(highest), ask, HALL));
    expect(game.book.owns[0].gone!.to).toBe(highest);
  });

  it('can be asked for again once nobody took it, and not while it is being sold', () => {
    const game = withHall();
    const other = game.write(askToSell(game.book, game.me(ANN), hall(game), 'ice', 7));
    const ask = sells(game);
    bid(game, DEE, ask, 40);
    const { until } = saleOf(game, ask).sale!;
    game.now = until! + BIDS_LATE + TURN - 1;
    expect(askToSell(game.book, game.me(ANN), hall(game), 'iron', 5)).toEqual({ error: 'It is being sold already.' });
    expect(sayYes(game.book, game.me(BEN), saleOf(game, other))).toEqual({ error: 'It is being sold already.' });
    game.now += 1;
    expect(isWritten(askToSell(game.book, game.me(ANN), hall(game), 'iron', 5))).toBe(true);
    expect(isWritten(sayYes(game.book, game.me(BEN), saleOf(game, other)))).toBe(true);
    // A week later nobody needs to know of it.
    game.now += 7 * DAY;
    expect(saleOf(game, ask)).toBeDefined();
    game.now += 1;
    expect(saleOf(game, ask)).toBeUndefined();
  });
});

describe('closing the company', () => {
  const HALL = 'h'.repeat(43);
  /** Ann has 74 shares, Ben 20 and Cid 6. */
  const closing = (who = CID): [Game, string] => {
    const game = company([[BEN, 20], [CID, 6]]);
    game.write(bring(game.book, game.me(ANN), 'room-1', 'Hall', HALL));
    game.let(ANN, DEE, 'build');
    return [game, game.write(askToClose(game.book, game.me(ANN), who, 'Cid'))];
  };

  it('takes 75 shares and a week, and then only whom they named for it manages it', () => {
    const [game, ask] = closing();
    expect(game.book.closes).toBeUndefined();
    expect(askToClose(game.book, game.me(ANN), 'nobody', '')).toEqual({ error: 'Pick who has what is left of it.' });
    game.now += 5;
    game.write(askToClose(game.book, game.me(CID), CID, 'Cid')); // the same question
    const { closes } = game.book;
    expect(closes).toEqual({ id: ask, who: CID, at: game.now + CLOSED_AFTER });
    expect(askToClose(game.book, game.me(ANN), BEN, 'Ben')).toEqual({ error: 'That is decided.' });
    game.now = closes!.at - 1;
    expect([isClosed(game.book, game.now), game.managers(), game.may(DEE)]).toEqual([false, ['ann'], 'build']);
    game.now += 1;
    expect([isClosed(game.book, game.now), game.managers(), game.may(DEE), game.may(ANN)]).toEqual([true, ['cid'], '', '']);
    expect(keeperOf(game.book, ANN, game.now)).toBe(CID);
    // Cid can let others do something, and the shares can still send Cid off.
    game.let(CID, BEN, 'fly');
    expect(game.may(BEN)).toBe('fly');
    game.write(askToFire(game.book, game.me(ANN), CID));
    expect(game.managers()).toEqual([]);
  });

  it('leaves its modules to them, from then on', () => {
    const [game, ask] = closing(DEE);
    game.write(sayYes(game.book, game.me(BEN), game.book.asks.find(({ id }) => id === ask)!));
    const { at } = game.book.closes!;
    expect([[DEE, at - 1], [DEE, at], [ANN, at]].map(([who, when]) => isTheirs(game.book, ask, HALL, who as string, when as number))).toEqual([0, 2, 0]);
    game.now = at - 1;
    game.write(took(game.book, game.me(DEE), ask, HALL));
    expect(game.book.owns[0].gone).toBeUndefined();
    game.now = at;
    game.write(took(game.book, game.me(ANN), ask, HALL));
    expect(game.book.owns[0].gone).toBeUndefined();
    game.now += 1;
    const id = game.write(took(game.book, game.me(DEE), ask, HALL));
    expect(game.book.owns[0].gone).toEqual({ to: DEE, at: at + 1 });
    expect(game.book.counts.has(id)).toBe(true);
    game.now += 5;
    game.write(took(game.book, game.me(DEE), ask, HALL)); // twice
    expect(game.book.owns[0].gone).toEqual({ to: DEE, at: at + 1 });
  });

  it.each([['later', 20, 'ben'], ['earlier', 8, 'cid']])('goes by what was decided first, where two of them were (%s)', (_when, after, who) => {
    const [game, ask] = closing();
    const other = apart(game);
    other.now += 9;
    other.write(askToClose(other.book, other.me(ANN), BEN, 'Ben'));
    other.write(askToClose(other.book, other.me(BEN), BEN, 'Ben'));
    game.now += after;
    game.write(sayYes(game.book, game.me(CID), game.book.asks.find(({ id }) => id === ask)!));
    expect(game.book.closes!.who).toBe(CID);
    game.now += 20;
    game.hear(other);
    expect(game.book.closes!.who.slice(0, 3)).toBe(who);
    game.now += CLOSED_AFTER;
    expect(game.managers()).toEqual([who]);
  });

  it('keeps whom the shares appoint for after that', () => {
    const [game, ask] = closing();
    game.write(sayYes(game.book, game.me(BEN), game.book.asks.find(({ id }) => id === ask)!));
    game.now = game.book.closes!.at - DAY - 1;
    game.hire(ANN, DEE); // counts a day later: just before it is closed
    game.now += 1;
    game.hire(ANN, BEN);
    game.now += DAY;
    expect(game.managers().sort()).toEqual(['ben', 'cid']);
  });
});
