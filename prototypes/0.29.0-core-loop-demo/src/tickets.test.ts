/**
 * 🎟️ Tickets: only whoever one is of can print it, and it is good once (tickets.ts, ticketsHere.ts); what there is to say of it (ticketPanel.ts), and
 * what it looks like (ticketPaint.ts).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PageKind } from './bookKinds';
import { TICKET, paintTicket } from './ticketPaint';
import { handedInWords, punchRefusal, punchedWords, ticketsPart, type OwnTicket } from './ticketPanel';
import { GOOD_FOR, asTicket, toSign, type Ticket } from './tickets';
import type { Came } from './ticketsHere';

const NOW = Date.UTC(2027, 0, 1, 12);
const stores = new Map<string, Map<string, string>>();
let who = '';
beforeEach(() => {
  stores.clear();
  vi.stubGlobal('navigator', {});
  vi.stubGlobal('localStorage', { getItem: (key: string) => stores.get(who)!.get(key) ?? null, setItem: (key: string, value: string) => { stores.get(who)!.set(key, value); } });
});
/** The game of a player, with a key of their own, which knows nothing of any other game. */
async function game(name: string) {
  who = name;
  if (!stores.has(name)) stores.set(name, new Map());
  vi.resetModules();
  const [keys, here, books, pack, people] = await Promise.all([import('./keypair'), import('./ticketsHere'), import('./books'), import('./orePack'), import('./identity')]);
  people.setPlayerName(name);
  return { ...keys, ...here, ...books, ...pack, me: { key: keys.getIdentityPub(), name } };
}
const HERE = () => true;
const copy = <T>(of: T): T => JSON.parse(JSON.stringify(of)) as T;
const DRAFT = { good: 'ride', title: 'To the moon', line: 'Friday, at the gate', ink: 'black' } as const;

// (Each game is loaded anew, which takes a while.)
describe('a ticket of Ann’s', { timeout: 20_000 }, () => {
  async function printed() {
    const bo = await game('Bo');
    const ann = await game('Ann');
    ann.keepTicket(DRAFT);
    const ticket = ann.ticketNow(undefined, NOW)!;
    const kind = ann.kindOfPrint(ticket) as PageKind;
    who = 'Bo';
    bo.learnPrint(kind, copy(ticket));
    bo.stowAll({ [kind]: 2 });
    return { ann, bo, ticket, kind };
  }

  it('is the same all day, so that they can be counted, and signed', async () => {
    const { ann, ticket, kind } = await printed();
    who = 'Ann';
    expect([ticket, ann.isGenuine(ticket)]).toEqual([{ what: 'ticket', ...DRAFT, day: 20_819, by: ann.me, sig: expect.any(String) }, true]);
    expect(ann.kindOfPrint(ann.ticketNow(undefined, NOW + 3_600_000)!)).toBe(kind);
    expect(ann.ticketNow({ ...DRAFT, title: ' ' }, NOW)).toBeNull();
    for (const other of [{ title: 'To the sun' }, { line: undefined }, { good: 'party' }, { ink: 'blue' }, { day: 20_820 }, { by: { ...ann.me, name: 'Cy' } }] as Array<Partial<Ticket>>) expect(ann.isGenuine({ ...ticket, ...other })).toBe(false);
  });

  const tells = (all: Came[]) => all.map((one) => [one.who.name, one.ticket.title, one.many, one.over]);

  it('is good once: it is a punched one then, and she hears of it, once', async () => {
    const { ann, bo, ticket, kind } = await printed();
    expect([bo.ownTickets(), bo.handedIn(NOW)]).toEqual([[kind], null]);
    expect(await bo.handIn(kind, HERE, NOW)).toBeNull();
    const stub = bo.kindOfPrint({ ...ticket, punched: { who: bo.me, day: 20_819 } }) as PageKind;
    expect([bo.readPack()[kind], bo.readPack()[stub], new Set(bo.ownTickets())]).toEqual([1, 1, new Set([kind, stub])]);
    // What is left of it is good for nothing more.
    expect(await bo.handIn(stub, HERE, NOW)).toBe('gone');
    const all = [copy(bo.handedIn(NOW + 5_000)), undefined];
    who = 'Ann';
    expect(tells(ann.hearOfTickets(all, NOW))).toEqual([['Bo', 'To the moon', 1, false]]);
    expect(ann.hearOfTickets(all, NOW)).toEqual([]);
    // Nor once more after she loaded the page anew.
    const again = await game('Ann');
    expect(again.hearOfTickets(all, NOW)).toEqual([]);
    expect(again.ticketsCame()).toEqual([{ title: 'To the moon', printed: 0, total: 1, by: [{ name: 'Bo', many: 1 }] }]);
    who = 'Bo';
    expect([await bo.throwAway(stub), await bo.throwAway(stub), bo.ownTickets()]).toEqual([true, false, [kind]]);
  });

  it('two at once, or while she is away from her screen and he loads his page anew: she hears of each', async () => {
    const { ann, bo, kind } = await printed();
    expect([await bo.handIn(kind, HERE, NOW), await bo.handIn(kind, HERE, NOW), await bo.handIn(kind, HERE, NOW)]).toEqual([null, null, 'gone']);
    const again = await game('Bo');
    expect(again.handedIn(NOW + bo.SAID_MS - 1)!.map(({ times }) => times.length)).toEqual([2]);
    const said = copy(again.handedIn(NOW + 60_000));
    expect([again.handedIn(NOW + bo.SAID_MS + 1), JSON.stringify(said).length < 1_000]).toEqual([null, true]);
    who = 'Ann';
    expect(tells(ann.hearOfTickets([said], NOW + 60_000))).toEqual([['Bo', 'To the moon', 1, false], ['Bo', 'To the moon', 2, false]]);
  });

  it('a pack full of them within a minute: none is left out', async () => {
    const { ann, bo, kind } = await printed();
    bo.stowAll({ [kind]: 38 });
    for (let i = 0; i < 40; i++) expect(await bo.handIn(kind, HERE, NOW + i)).toBeNull();
    const said = copy(bo.handedIn(NOW + 60_000));
    who = 'Ann';
    // (So many a second, as each has to be looked at.)
    expect([1, 2, 3].map(() => ann.hearOfTickets([said], NOW).length)).toEqual([20, 20, 0]);
    expect(ann.ticketsCame()[0].total).toBe(40);
  });

  it('a browser that can keep nothing says it for as long as the page is open', async () => {
    const { bo, kind } = await printed();
    const { setItem } = localStorage;
    localStorage.setItem = (key, value) => { if (key === 'ssf-tickets-said') throw new Error('full'); setItem(key, value); };
    await bo.handIn(kind, HERE, NOW);
    await bo.handIn(kind, HERE, NOW + 1);
    expect(bo.handedIn(NOW + 2)![0].times).toHaveLength(2);
  });

  it('what another tab could keep meanwhile is not lost: each of them is said once', async () => {
    const { ann, bo, ticket, kind } = await printed();
    const other = await game('Bo');
    other.learnPrint(kind, copy(ticket));
    bo.stowAll({ [kind]: 2 });
    const { setItem } = localStorage;
    localStorage.setItem = (key, value) => { if (key === 'ssf-tickets-said') throw new Error('full'); setItem(key, value); };
    expect(await bo.handIn(kind, HERE, NOW)).toBeNull();
    localStorage.setItem = setItem;
    // (The other tab knows nothing of that one.)
    expect([await other.handIn(kind, HERE, NOW + 1), await other.handIn(kind, HERE, NOW + 2), other.handedIn(NOW + 3)![0].times.length]).toEqual([null, null, 2]);
    expect(bo.handedIn(NOW + 3)![0].times.map(([at]) => at)).toEqual([NOW, NOW + 1, NOW + 2]);
    expect([await bo.handIn(kind, HERE, NOW + 3), bo.handedIn(NOW + 4)![0].times.length, other.handedIn(NOW + 4)![0].times.length]).toEqual([null, 4, 4]);
    const said = copy(bo.handedIn(NOW + 4));
    who = 'Ann';
    expect([ann.hearOfTickets([said], NOW + 5).length, ann.ticketsCame()[0].total]).toEqual([4, 4]);
  });

  it('a browser that hands in the same one again: she is told that there are too many', async () => {
    const { ann, bo, ticket, kind } = await printed();
    who = 'Ann';
    ann.ticketsPrinted(ticket, 1);
    who = 'Bo';
    for (const at of [NOW, NOW + 1_000]) await bo.handIn(kind, HERE, at);
    const said = copy(bo.handedIn(NOW + 2_000));
    who = 'Ann';
    expect(tells(ann.hearOfTickets([said], NOW))).toEqual([['Bo', 'To the moon', 1, false], ['Bo', 'To the moon', 2, true]]);
    expect(ann.ticketsCame()).toEqual([{ title: 'To the moon', printed: 1, total: 2, by: [{ name: 'Bo', many: 2 }] }]);
    // However many came before, and whoever they were.
    const kept = JSON.parse(stores.get('Ann')!.get('ssf-tickets-made')!);
    Object.assign(kept[0][1], { printed: 5_000, total: 5_000, by: Array.from({ length: 200 }, (_, i) => [`k${i}`, `F${i}`, 25]) });
    stores.get('Ann')!.set('ssf-tickets-made', JSON.stringify(kept));
    who = 'Bo';
    bo.stowAll({ [kind]: 1 });
    await bo.handIn(kind, HERE, NOW + 3_000);
    const next = copy(bo.handedIn(NOW + 3_000));
    who = 'Ann';
    expect([tells(ann.hearOfTickets([next], NOW)), ann.ticketsCame()[0].total, ann.ticketsCame()[0].by.length]).toEqual([[['Bo', 'To the moon', 1, true]], 5_001, 200]);
  });

  it('a page that says more of them than it may: the rest is not looked at', async () => {
    const { ann, bo, kind } = await printed();
    bo.stowAll({ [kind]: 2 });
    for (let i = 0; i < 4; i++) await bo.handIn(kind, HERE, NOW + i);
    const [{ is, times }] = copy(bo.handedIn(NOW + 4))!;
    who = 'Ann';
    // (The last of them first, as they are looked at: a hundred that are nothing, and then real ones.)
    expect(ann.hearOfTickets([[{ is, times: Array.from({ length: 100 }, () => [NOW, 'x'.repeat(86)]) }, { is, times: times.slice(0, 2) }, { is, times }]], NOW)).toEqual([]);
    // What can't be a signature is none of them, however long it is.
    const check = vi.spyOn(await import('./keypair'), 'verifyIdentityStrict').mockClear();
    for (const sig of ['x', 'x'.repeat(5_000_000), `${times[0][1]}=`]) expect(ann.hearOfTickets([[{ is, times: [[NOW, sig]] }]], NOW)).toEqual([]);
    expect(check).not.toHaveBeenCalled();
    expect(ann.hearOfTickets([[{ is, times: [...Array.from({ length: 98 }, () => [NOW, 'x'.repeat(86)]), times[0]] }, { is, times: times.slice(1) }]], NOW)).toHaveLength(2);
  });

  it('players who say a great many of them: a few are looked at each second, each of them once, and nobody else waits for long', async () => {
    const { ann, bo, kind } = await printed();
    await bo.handIn(kind, HERE, NOW);
    const said = copy(bo.handedIn(NOW))!;
    const [{ is }] = said;
    who = 'Ann';
    const nonsense = Array.from({ length: 30 }, (_, no) => [{ is, times: Array.from({ length: 100 }, (_, i) => [NOW + no * 100 + i, 'x'.repeat(86)]) }]);
    const check = vi.spyOn(await import('./keypair'), 'verifyIdentityStrict').mockClear();
    const all = [...nonsense, said];
    const heard: number[] = [];
    for (let i = 0; i < 155; i++) heard.push(ann.hearOfTickets(all, NOW).length);
    expect([heard.indexOf(1) <= 1, heard.filter((n) => n > 0)]).toEqual([true, [1]]);
    // (3,000 that are nothing, hers, and who made the ticket.)
    expect(check.mock.calls.length).toBe(3_002);
    for (let i = 0; i < 5; i++) ann.hearOfTickets(all, NOW);
    expect(check.mock.calls.length).toBe(3_002);
    // Gone for a moment and there again: it is looked at, but nothing is written down again.
    ann.hearOfTickets([], NOW);
    const write = vi.spyOn(localStorage, 'setItem');
    expect([ann.hearOfTickets([said], NOW), check.mock.calls.length]).toEqual([[], 3_003]);
    expect(write).not.toHaveBeenCalled();
  });

  it('whoever made it has left when it is his turn at the pack: it is as good as it was', async () => {
    const { bo, kind } = await printed();
    let here = true;
    let turn = (): void => {};
    const first = new Promise<void>((go) => { turn = go; });
    vi.stubGlobal('navigator', { locks: { request: async (...all: unknown[]) => { await first; return (all.at(-1) as (lock: object) => unknown)({}); } } });
    const why = bo.handIn(kind, () => here, NOW);
    here = false;
    turn();
    expect([await why, bo.readPack()[kind], bo.handedIn(NOW)]).toEqual(['away', 2, null]);
  });

  it('she hears of each once, however many came since', async () => {
    const { ann, bo, kind } = await printed();
    await bo.handIn(kind, HERE, NOW);
    const said = [copy(bo.handedIn(NOW))];
    await bo.handIn(kind, HERE, NOW + 10_000);
    const late = [copy(bo.handedIn(NOW + 10_000))];
    who = 'Ann';
    expect(ann.hearOfTickets(said, NOW)).toHaveLength(1);
    const kept = JSON.parse(stores.get('Ann')!.get('ssf-tickets-made')!);
    kept[0][1].times.push(...Array.from({ length: 499 }, (_, i) => [`k${i}`, NOW + 1 + i]));
    stores.get('Ann')!.set('ssf-tickets-made', JSON.stringify(kept));
    // The one that came first is not on the list any more then, but what is before all of those on it is no news.
    expect(ann.hearOfTickets(late, NOW)).toHaveLength(1);
    const now = JSON.parse(stores.get('Ann')!.get('ssf-tickets-made')!)[0][1];
    expect([now.times.length, now.times.some(([, at]: [string, number]) => at === NOW), now.from]).toEqual([500, false, NOW]);
    const again = await game('Ann');
    expect([again.hearOfTickets(said, NOW), again.ticketsCame()[0].total]).toEqual([[], 2]);
  });

  it('a browser that has no room to keep the count keeps it in mind, and writes it down later, whatever another tab wrote meanwhile', async () => {
    const { ann, bo, ticket, kind } = await printed();
    await bo.handIn(kind, HERE, NOW);
    const first = [copy(bo.handedIn(NOW))];
    await bo.handIn(kind, HERE, NOW + 1);
    const both = [copy(bo.handedIn(NOW + 1))];
    who = 'Ann';
    const { setItem } = localStorage;
    localStorage.setItem = (key, value) => { if (key === 'ssf-tickets-made') throw new Error('full'); setItem(key, value); };
    await ann.ticketsPrinted(ticket, 1);
    expect([tells(ann.hearOfTickets(first, NOW)), ann.ticketsCame()[0]]).toMatchObject([[['Bo', 'To the moon', 1, false]], { printed: 1, total: 1 }]);
    localStorage.setItem = setItem;
    const tab = await game('Ann');
    await tab.ticketsPrinted(ticket, 5);
    expect([tells(ann.hearOfTickets(both, NOW)), tab.ticketsCame()[0]]).toMatchObject([[['Bo', 'To the moon', 2, false]], { printed: 6, total: 2, by: [{ name: 'Bo', many: 2 }] }]);
    expect(ann.ticketsCame()).toEqual(tab.ticketsCame());
  });

  it('two tabs of hers are at the count one after the other', async () => {
    const { ann, bo, ticket, kind } = await printed();
    await bo.handIn(kind, HERE, NOW);
    const said = [copy(bo.handedIn(NOW))];
    who = 'Ann';
    const waits: Array<() => void> = [];
    vi.stubGlobal('navigator', { locks: { request: (_: string, what: () => unknown) => new Promise((done) => waits.push(() => done(what()))) } });
    const is = ann.ticketsPrinted(ticket, 5);
    expect([ann.hearOfTickets(said, NOW), waits.length, ann.ticketsCame()]).toEqual([[], 2, []]);
    for (const go of waits) go();
    await is;
    expect([tells(ann.hearOfTickets(said, NOW)), ann.hearOfTickets(said, NOW), ann.ticketsCame()[0].printed]).toEqual([[['Bo', 'To the moon', 1, false]], [], 5]);
  });

  it('nobody else hears of it, nor does she of one that she never made, or that Bo never handed in', async () => {
    const { ann, bo, ticket, kind } = await printed();
    await bo.handIn(kind, HERE, NOW);
    const said = copy(bo.handedIn(NOW))!;
    expect(bo.hearOfTickets([said], NOW)).toEqual([]);
    who = 'Ann';
    const [{ is, times: [[at, sig]] }] = said;
    const punched = is.punched!;
    const wrong: unknown[] = [
      { is: { ...is, title: 'Free ice' }, times: [[at, sig]] }, { is: ticket, times: [[at, sig]] }, { is: 7, times: [[at, sig]] }, { is }, { is, times: [] }, { is, times: [7, null, [at], ['x', sig], [at + 1, sig], [at, 'x'], [at]] },
      // By somebody else, or with another name.
      { is: { ...is, punched: { ...punched, who: { key: 'cy', name: 'Bo' } } }, times: [[at, sig]] }, { is: { ...is, punched: { ...punched, who: { ...punched.who, name: 'Cy' } } }, times: [[at, sig]] }, 7, null,
    ];
    expect(ann.hearOfTickets([...wrong.map((one) => [one]), 7, null, is, {}], NOW)).toEqual([]);
    // Nor of one that is written down in another way, which would be counted as another ticket.
    const other = `${ticket.sig.slice(0, -1)}${'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'['ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'.indexOf(ticket.sig.at(-1)!) + 1]}`;
    expect([ann.verifyIdentity(ticket.by.key, toSign(ticket), other), ann.isGenuine({ ...ticket, sig: other })]).toEqual([true, false]);
    // What is days old is no news. And all of that hides nothing.
    expect(ann.hearOfTickets([said], NOW + 2 * 86_400_000)).toEqual([]);
    expect(ann.hearOfTickets([said], NOW)).toHaveLength(1);
    // And his own game doesn't punch one that is not signed.
    who = 'Bo';
    const forged = bo.kindOfPrint({ ...ticket, title: 'Free ice' }) as PageKind;
    bo.stowAll({ [forged]: 1 });
    expect([await bo.handIn(forged, HERE, NOW), bo.readPack()[forged]]).toEqual(['gone', 1]);
  });

  it('what is kept of them stays small, and nonsense is nothing', async () => {
    const { ann, ticket } = await printed();
    who = 'Ann';
    for (let i = 0; i < 60; i++) ann.ticketsPrinted({ ...ticket, sig: `${i}` }, 5);
    expect(JSON.parse(stores.get('Ann')!.get('ssf-tickets-made')!)).toHaveLength(40);
    for (const wrong of ['{', '7', '[1, [2], ["x", {}], ["y", null], ["z", {"title": "Z", "printed": 1, "total": 1, "by": 7}]]']) {
      stores.get('Ann')!.set('ssf-tickets-made', wrong);
      expect(ann.ticketsCame()).toEqual([]);
    }
  });
});

const ann = { key: 'ann-key', name: 'Ann <b>' };
const ticket: Ticket = { what: 'ticket', good: 'drink', title: 'One <tea>', line: 'at the bar', ink: 'black', day: 20_819, by: ann, sig: 'x'.repeat(86) };

it('a record of one is only what makes sense', () => {
  const punched = { ...ticket, punched: { who: { key: 'bo-key', name: 'Bo' }, day: 20_820 } };
  expect([asTicket(copy({ ...ticket, more: 1 })), asTicket(copy(punched))]).toEqual([ticket, punched]);
  for (const wrong of [null, 7, {}, { ...ticket, what: 'stub' }, { ...ticket, good: 'gold' }, { ...ticket, title: ' ' }, { ...ticket, ink: 'white' }, { ...ticket, day: 1 }, { ...ticket, by: null }, { ...ticket, sig: 'x' }, { ...ticket, punched: {} }, { ...ticket, punched: { ...punched.punched, day: 'x' } }]) expect(asTicket(wrong)).toBeNull();
});

describe('in words', () => {
  const kind = 'pageabcdefghijkl' as PageKind;
  const own = (over: Partial<OwnTicket> = {}): OwnTicket => ({ kind, ticket, copies: 1, genuine: true, mine: false, here: false, sure: false, ...over });
  const says = (all: OwnTicket[], refused = ''): string => ticketsPart(all, [], refused).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  const punched = { ...ticket, title: 'Old one', punched: { who: { key: 'bo-key', name: 'Bo' }, day: 20_819 } };

  it('it is handed in where who made it is, at the second press', () => {
    expect(ticketsPart([], [], 'x')).toBe('');
    expect(says([own({ copies: 3 })])).toBe(' 🎟️ TICKETS One &lt;tea&gt; · 3 TICKETS 🥤 Good for one drink: at the bar Hand it in where Ann &lt;b&gt; is. ');
    expect(says([own({ here: true })])).toContain('HAND IT IN TO ANN &lt;B&gt;');
    expect(says([own({ here: true, sure: true })])).toContain('PRESS AGAIN: IT IS PUNCHED THEN');
    expect(says([own({ mine: true, here: true })], 'No')).toContain('Yours to give away, or to swap for something. No');
    expect(says([own({ here: true, genuine: false })])).not.toContain('HAND');
  });
  it('those first that are good for something, and keepsakes last', () => {
    const all = says([own({ ticket: punched, copies: 2 }), own({ mine: true, ticket: { ...ticket, title: 'Mine' } }), own(), own({ here: true, ticket: { ...ticket, title: 'Here' } })]);
    expect(['Here', 'One', 'Mine', 'Old one · 2 PUNCHED ONES', 'Punched on JANUARY 1, 2027, and a keepsake now. THROW IT AWAY'].map((one) => all.indexOf(one)).every((at, i, every) => at >= 0 && (i === 0 || at > every[i - 1]))).toBe(true);
  });
  it('both hear of it', () => {
    const bo = { key: 'bo-key', name: 'Bo' };
    expect([punchedWords(ticket), handedInWords({ who: bo, ticket, many: 1, over: false }), punchRefusal('gone')]).toEqual(['🎟️ Your ticket “One <tea>” is punched, and Ann <b> hears of it. What is left of it is in your pack, to keep.', '🎟️ Bo handed in a ticket of yours, “One <tea>”: good for one drink.', 'It is not in your pack any more.']);
    // (Never the same words twice: a hint leaves out what it says already.)
    expect(handedInWords({ who: bo, ticket, many: 2, over: true })).toBe('🎟️ Bo handed in a ticket of yours, “One <tea>”: good for one drink. That is number 2 from them. Take care: more of these came in than you ever printed.');
  });
  it('and she can look who came', () => {
    const came = (printed: number, by: Array<[string, number]>) => ticketsPart([], [{ title: 'One <tea>', printed, total: by.reduce((sum, [, many]) => sum + many, 0), by: by.map(([name, many]) => ({ name, many })) }], '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
    expect(came(5, [['Bo', 2], ['C<y>', 1]])).toBe(' 🎟️ TICKETS One &lt;tea&gt; : 3 handed in to you, by Bo (2), C&lt;y&gt;. You printed 5. ');
    expect(came(0, [['Bo', 1]])).toContain(': 1 handed in to you, by Bo.');
    expect(came(1, [['Bo', 2]])).toContain('Somebody hands in the same ticket again.');
    expect(came(20, Array.from({ length: 14 }, (_, i) => [`F${i}`, 1]))).toContain('F13 and 2 more.');
  });
  it('and its picture stays within it', () => {
    for (const { good } of GOOD_FOR) {
      const c2d = { fillStyle: '', fillRect: vi.fn() };
      paintTicket(c2d as never, { ...punched, good, title: 'W'.repeat(26), line: 'W'.repeat(48), by: { ...ann, name: 'W'.repeat(24) } });
      for (const [x, y, w, h] of c2d.fillRect.mock.calls) expect([x >= 0, y >= 0, x + w <= TICKET.w, y + h <= TICKET.h]).toEqual([true, true, true, true]);
    }
  });
});
