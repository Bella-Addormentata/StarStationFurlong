// marketJobs.ts: what an entry on the board says of something that is to be brought, and what comes of all of them.

import { describe, expect, it } from 'vitest';
import type { CrateLabel } from './crates';
import { LONGEST, MOST_A_WEEK, MOST_OPEN, asEntry, asListing, entryKey, listingEntry, priceOf, readBoard, signed, type Signed, type Where } from './market';
import { CAME, asBrought, asJob, bringsIn, isOnList, isSameJob, jobIn, jobKey, jobOf, jobsOn, openJobs, withList, type JobTerms } from './marketJobs';
import { noOre, oreOf } from './ore';

const NOW = 1_800_000_000_000;
const key = (n: number): string => String(n).padStart(43, '0');
const at = (room: string): Where => ({ region: 'planet-sovereign', place: { room, roomName: room, station: `${room}-dock`, stationName: `${room} station` } });
const terms = (more: Partial<JobTerms> = {}): JobTerms => ({ sent: 5, again: 0, what: 'crate', from: at('here'), to: at('there'), pays: oreOf({ iron: 10 }), ...more });

let made = 0;
/** Something that this player signed so long after NOW; what the board makes of it as well. */
function entry(who: number, about: Record<string, unknown>, { from = 0, state = 'open', ...more }: { from?: number; state?: string; id?: string; rev?: number; name?: string } = {}): Signed {
  made += 1;
  const one = signed({ v: 1, seller: key(who), id: String(made).padStart(12, '0'), rev: 1, from: NOW + from, until: NOW + from + LONGEST, state, name: `P${who}`, ...more, ...about }, () => 'sig');
  expect(asEntry(entryKey(one), one)).toEqual(one);
  return one;
}
const job = (more: Partial<JobTerms> = {}, from = 0) => entry(1, jobIn(terms(more)), { from });
const says = (who: number, from: number, where?: string, state = 'open') => entry(who, bringsIn({ owner: key(1), sent: 5, ...(where && { at: at(where) }) }), { from, state });
/** What there is to bring: from which room, and who has it. */
const open = (...entries: Signed[]): string[] => openJobs(entries).map(({ job: { sent }, at: { place }, has }) => `${sent} at ${place.room}${has ? `, ${has.name} ${has.came ? 'brought' : 'has'} it` : ''}`);

describe('what is on the list', () => {
  const label = (more: Partial<CrateLabel> = {}): CrateLabel => ({ by: { key: key(1), name: 'Ann' }, at: 1, opens: [], to: { station: 's', room: 'r', name: 'R', at: 5 }, ...more });

  it('is what is on its way and pays something, or what its owner wants on it', () => {
    const pays = oreOf({ iron: 1 });
    expect([label(), label({ pays }), label({ to: undefined, pays })].map(isOnList)).toEqual([false, true, false]);
    expect([withList(label(), true, 6), withList(label({ pays }), false, 6), withList(withList(label({ pays }), false, 6), true, 7)].map(isOnList)).toEqual([true, false, true]);
    // It has arrived.
    expect(isOnList(withList(label({ came: { key: key(2), name: 'Ben' } }), true, 6))).toBe(false);
    expect(withList(label({ to: undefined }), true, 6)).toEqual(label({ to: undefined }));
  });

  it('says when it was sent, and not what it is called', () => {
    expect(jobOf({ id: 'can-7', label: label() }, noOre(), at('a'), at('b'))).toEqual({ sent: 5, again: 0, what: 'can', from: at('a'), to: at('b'), pays: noOre() });
    expect(jobOf({ id: 'crate-7', label: label() }, noOre(), at('a'), at('b')).what).toBe('crate');
  });

  it('is the same as long as nothing changes but names', () => {
    const named = { ...at('here'), place: { ...at('here').place, roomName: 'Hall' } };
    expect(isSameJob(terms(), terms({ from: named }))).toBe(true);
    for (const other of [{ sent: 6 }, { again: 1 }, { what: 'can' as const }, { from: at('x') }, { to: at('x') }, { pays: oreOf({ iron: 9 }) }, { pays: oreOf({ iron: 10, ice: 1 }) }]) expect(isSameJob(terms(), terms(other)), JSON.stringify(other)).toBe(false);
  });
});

describe('an entry on the board', () => {
  it('has a job in it, or what became of one, and never a listing', () => {
    const [one, brings] = [job(), says(2, 0, 'half', CAME)];
    expect(asJob(one)).toEqual({ ...terms(), owner: key(1), name: 'P1', entry: { id: one.id, rev: 1, from: NOW, until: NOW + LONGEST } });
    expect(asBrought(brings)).toEqual({ owner: key(1), sent: 5, at: at('half'), who: key(2), name: 'P2', came: true, entry: { id: brings.id, rev: 1, from: NOW, until: NOW + LONGEST } });
    expect(asJob(job({ again: 2 }))).toMatchObject({ again: 2 });
    expect(asBrought(says(2, 0))).toMatchObject({ came: false });
    expect(asBrought(says(2, 0))).not.toHaveProperty('at');
    expect([asJob(brings), asBrought(one), asListing(one), asListing(brings)]).toEqual([null, null, null, null]);
    // One that is over is no job any more, whatever it says.
    expect(asJob(entry(1, jobIn(terms()), { state: 'back' }))).toBeNull();
    expect(asBrought(entry(1, bringsIn({ owner: key(1), sent: 5 }), { state: 'back' }))).toBeNull();
  });

  it('counts for nothing if anything in it makes no sense', () => {
    const good = jobIn(terms()).job as Record<string, unknown>;
    const bad = [
      { sent: 0 }, { sent: 1.5 }, { again: -1 }, { again: '1' }, { again: null }, { what: 'sack' }, { from: at('') }, { to: null }, { to: { ...at('x'), more: 1 } }, { from: { place: at('x').place } }, { pays: null, more: 1 },
      { pays: { iron: 0 } }, { pays: { iron: 51 } }, { pays: { iron: 30, ice: 30 } }, { pays: { silver: 1 } }, { pays: { iron: '1' } },
      { from: { ...at('x'), place: { ...at('x').place, roomName: 'x'.repeat(200) } } },
    ];
    expect(asJob(entry(1, { job: good }))).not.toBeNull();
    for (const one of bad) expect(asJob(entry(1, { job: { ...good, ...one } })), JSON.stringify(one)).toBeNull();
    for (const one of [null, 5, 'x', [], {}]) expect(asJob(entry(1, { job: one }))).toBeNull();
    expect([entry(1, { job: good, more: 1 }), entry(1, { job: good, v: 2 }), entry(1, { job: good, name: 'x'.repeat(100) })].map(asJob)).toEqual([null, null, null]);
    for (const one of [null, 5, {}, { owner: 'ann', sent: 5 }, { owner: key(1) }, { owner: key(1), sent: 0 }, { owner: key(1), sent: 5, at: null }, { owner: key(1), sent: 5, at: at('') }, { owner: key(1), sent: 5, more: 1 }]) {
      expect(asBrought(entry(2, { brings: one })), JSON.stringify(one)).toBeNull();
    }
  });

  it('has names in short lines, whatever somebody signed', () => {
    const loud = { region: 'r', place: { room: 'a', roomName: 'A\nB\u202e', station: '', stationName: '' } };
    const one = asJob(entry(1, { job: { ...(jobIn(terms()).job as object), from: loud } }, { name: 'A\n\u202eB' }))!;
    expect(`${one.name}${one.from.place.roomName}${one.from.place.stationName}`).not.toMatch(/[\n\u202e]/);
  });
});

describe('what there is to bring', () => {
  it('goes by the last word on it, whoever says it', () => {
    expect(open(job())).toEqual(['5 at here']);
    expect(open(job(), says(2, 10))).toEqual(['5 at here, P2 has it']);
    expect(open(says(2, 20, 'half'), job(), says(3, 10))).toEqual(['5 at half']);
    // Whoever has it took it from where it was then, and it was there before it arrived.
    expect(open(job(), says(3, 30), says(2, 20, 'half'))).toEqual(['5 at half, P3 has it']);
    expect(open(job({}, 25), says(3, 30), says(2, 20, 'half'))).toEqual(['5 at here, P3 has it']);
    expect([open(job(), says(3, 40, 'there', CAME), says(2, 30)), open(job(), says(3, 40, 'there', CAME), says(2, 20, 'half'))]).toEqual([['5 at here, P3 brought it'], ['5 at half, P3 brought it']]);
    // Its owner has seen it here since.
    expect(open(job({}, 50), says(2, 40))).toEqual(['5 at here']);
    // It is another crate, or somebody else's; and nobody can bring what is not on the list.
    expect(open(job({ sent: 6 }), says(2, 10))).toEqual(['6 at here']);
    expect(open(job(), entry(2, bringsIn({ owner: key(2), sent: 5 }), { from: 10 }))).toEqual(['5 at here']);
    expect(open(says(2, 10))).toEqual([]);
  });

  it('has each once, the newest, and says when the last word on it was signed', () => {
    const [old, late] = [job({ from: at('old') }), job({ from: at('new') }, 5)];
    for (const both of [[old, late], [late, old]]) expect(open(...both)).toEqual(['5 at new']);
    expect(openJobs([late, says(2, 90)])[0].last).toBe(NOW + 90);
    expect(openJobs([late, says(2, 1)])[0].last).toBe(NOW + 5);
    // Of two that were signed at the same time every game takes the same.
    const [one, other] = [job({ from: at('one') }), job({ from: at('other') })];
    expect(open(one, other)).toEqual(open(other, one));
    expect(jobKey(openJobs([one])[0].job)).toBe(`5 ${key(1)}`);
  });
});

describe('the board', () => {
  const listing = (n: number): Signed => listingEntry({ seller: key(1), id: `l${String(n).padStart(11, '0')}`, rev: 1, from: NOW, until: NOW + LONGEST }, 'Ann', { side: 'sell', good: 'iron', units: 1, price: priceOf('ice', 1, 1), least: 1, ...at('here') }, () => 'sig');
  const many = (n: number, of: (i: number) => Signed): Signed[] => Array.from({ length: n }, (_, i) => of(i));

  it('has as many of each kind of one player as of any other, so that none takes the place of another', () => {
    const all = [...many(MOST_OPEN + 3, listing), ...many(MOST_OPEN + 3, (i) => job({ sent: i + 1 })), ...many(30, (i) => entry(1, bringsIn({ owner: key(9), sent: i + 1 })))];
    const board = readBoard(all, key(1), NOW);
    expect([board.listings.length, jobsOn(board).length, board.jobs.length, board.mine.length]).toEqual([MOST_OPEN, MOST_OPEN, MOST_OPEN + 30, 2 * MOST_OPEN + 30]);
    expect(MOST_A_WEEK).toBeGreaterThan(30);
  });

  it('keeps what is over apart as well, and has it in none of the lists', () => {
    const over = many(MOST_A_WEEK, (i) => entry(1, { job: { sent: i + 1 } }, { state: 'back' }));
    const board = readBoard([...over, job(), listing(1)], key(1), NOW);
    expect([board.listings.length, jobsOn(board).length, board.mine.length, board.prune]).toEqual([1, 1, MOST_A_WEEK + 2, []]);
    // Whatever is over stays over.
    const one = job();
    expect(jobsOn(readBoard([one, { ...entry(1, { job: { sent: 5 } }, { state: 'back' }), id: one.id }], key(1), NOW))).toEqual([]);
    expect(jobsOn(null)).toEqual([]);
  });

  it('shows none before its day, or after it', () => {
    expect([jobsOn(readBoard([job()], key(1), NOW + LONGEST)), jobsOn(readBoard([job({}, 3 * 86_400_000)], key(1), NOW))]).toEqual([[], []]);
  });
});
