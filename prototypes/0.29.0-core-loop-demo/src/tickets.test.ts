/**
 * 🎟️ Tickets: only whoever one is of can print it, and it is good once (tickets.ts, ticketsHere.ts); what there is to say of it (ticketPanel.ts), and
 * what it looks like (ticketPaint.ts).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PageKind } from './bookKinds';
import { TICKET, paintTicket } from './ticketPaint';
import { handedInWords, punchRefusal, punchedWords, ticketsPart, type OwnTicket } from './ticketPanel';
import { GOOD_FOR, asTicket, type Ticket } from './tickets';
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
const copy = <T>(of: T): T => JSON.parse(JSON.stringify(of)) as T;
const DRAFT = { good: 'ride', title: 'To the moon', line: 'Friday, at the gate', ink: 'black' } as const;

describe('a ticket of Ann’s', () => {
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
    expect(await bo.handIn(kind, NOW)).toBeNull();
    const stub = bo.kindOfPrint({ ...ticket, punched: { who: bo.me, day: 20_819 } }) as PageKind;
    expect([bo.readPack()[kind], bo.readPack()[stub], new Set(bo.ownTickets())]).toEqual([1, 1, new Set([kind, stub])]);
    // What is left of it is good for nothing more.
    expect(await bo.handIn(stub, NOW)).toBe('gone');
    const all = [{ who: bo.me, said: copy(bo.handedIn(NOW + 5_000)) }, { who: { key: 'cy', name: 'Cy' }, said: undefined }];
    who = 'Ann';
    expect(tells(ann.hearOfTickets(all, NOW))).toEqual([['Bo', 'To the moon', 1, false]]);
    expect(ann.hearOfTickets(all, NOW)).toEqual([]);
    // Nor once more after she loaded the page anew.
    const again = await game('Ann');
    expect(again.hearOfTickets(all, NOW)).toEqual([]);
    expect(again.ticketsCame()).toEqual([{ title: 'To the moon', printed: 0, by: [{ name: 'Bo', many: 1 }] }]);
    who = 'Bo';
    expect([await bo.throwAway(stub), await bo.throwAway(stub), bo.ownTickets()]).toEqual([true, false, [kind]]);
  });

  it('two at once, or while she is away from her screen: she hears of each', async () => {
    const { ann, bo, kind } = await printed();
    expect([await bo.handIn(kind, NOW), await bo.handIn(kind, NOW), await bo.handIn(kind, NOW)]).toEqual([null, null, 'gone']);
    expect(bo.handedIn(NOW + bo.SAID_MS - 1)).toHaveLength(2);
    const said = copy(bo.handedIn(NOW + 60_000));
    expect(bo.handedIn(NOW + bo.SAID_MS + 1)).toBeNull();
    who = 'Ann';
    expect(tells(ann.hearOfTickets([{ who: bo.me, said }], NOW + 60_000))).toEqual([['Bo', 'To the moon', 1, false], ['Bo', 'To the moon', 2, false]]);
  });

  it('a browser that hands in the same one again: she is told that there are too many', async () => {
    const { ann, bo, ticket, kind } = await printed();
    who = 'Ann';
    ann.ticketsPrinted(ticket, 1);
    who = 'Bo';
    for (const at of [NOW, NOW + 1_000]) await bo.handIn(kind, at);
    const said = copy(bo.handedIn(NOW + 2_000));
    who = 'Ann';
    expect(tells(ann.hearOfTickets([{ who: bo.me, said }], NOW))).toEqual([['Bo', 'To the moon', 1, false], ['Bo', 'To the moon', 2, true]]);
    expect(ann.ticketsCame()).toEqual([{ title: 'To the moon', printed: 1, by: [{ name: 'Bo', many: 2 }] }]);
  });

  it('nobody else hears of it, nor does she of one that she never made, or that Bo never handed in', async () => {
    const { ann, bo, ticket, kind } = await printed();
    await bo.handIn(kind, NOW);
    const said = copy(bo.handedIn(NOW))!;
    const cy = { key: 'cy', name: 'Cy' };
    expect(bo.hearOfTickets([{ who: cy, said }], NOW)).toEqual([]);
    who = 'Ann';
    const [one] = said;
    const wrong = [{ ...one, is: { ...one.is, title: 'Free ice' } }, { ...one, is: ticket }, { ...one, is: 7 }, { ...one, at: 'x' }, { ...one, at: one.at + 1 }, { ...one, sig: 'x' }, { ...one, sig: undefined }, 7, null];
    expect(ann.hearOfTickets([...wrong.map((of) => ({ who: bo.me, said: [of] })), ...[7, null, one, {}].map((of) => ({ who: bo.me, said: of })), { who: cy, said }], NOW)).toEqual([]);
    // What is days old is no news. And all of that hides nothing.
    expect(ann.hearOfTickets([{ who: bo.me, said }], NOW + 2 * 86_400_000)).toEqual([]);
    expect(ann.hearOfTickets([{ who: bo.me, said }], NOW)).toHaveLength(1);
    // And his own game doesn't punch one that is not signed.
    who = 'Bo';
    const forged = bo.kindOfPrint({ ...ticket, title: 'Free ice' }) as PageKind;
    bo.stowAll({ [forged]: 1 });
    expect([await bo.handIn(forged, NOW), bo.readPack()[forged]]).toEqual(['gone', 1]);
  });

  it('what is kept of them stays small, and nonsense is nothing', async () => {
    const { ann, ticket } = await printed();
    who = 'Ann';
    for (let i = 0; i < 60; i++) ann.ticketsPrinted({ ...ticket, sig: `${i}` }, 5);
    expect(JSON.parse(stores.get('Ann')!.get('ssf-tickets-made')!)).toHaveLength(40);
    for (const wrong of ['{', '7', '[1, [2], ["x", {}], ["y", {"came": 7}]]']) {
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
    const came = (printed: number, by: Array<[string, number]>) => ticketsPart([], [{ title: 'One <tea>', printed, by: by.map(([name, many]) => ({ name, many })) }], '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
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
