/**
 * 📠 Faxes (faxHere.ts): which rooms have a number, that one comes out over there and is paid for once, whatever becomes of the line, who takes it, and what is said of all that
 * (faxPanel.ts).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';

const me = vi.hoisted(() => ({ key: 'ann-key', name: 'Ann' }));
vi.mock('./identity', () => ({ getPlayerId: () => me.name, getPlayerName: () => me.name }));
vi.mock('./keypair', () => ({ getIdentityPub: () => me.key, hasStoredIdentity: () => true }));

import { PAPER, type PageKind } from './bookKinds';
import { kindOfPrint, printIn, type Print } from './books';
import { MOST_FAXES, asCrateLabel, type Crate } from './crates';
import { bindCratesDoc, cratesIn, unitsInCrates } from './cratesDoc';
import { setRoomStateArrivedCheck } from './croupier';
import { bindDeskGearDoc, deskGearKey, readDeskPlaces, readPrinting, setDeskPlace } from './deskGearDoc';
import { DESK_ITEMS } from './deskItems';
import { callUp, faxLine, faxesHere, faxesIn, faxesOn, forgetFaxesForTest, initFaxes, numbers, pickedNumber, printersIn, sendFax, tendFaxes, type FaxNews } from './faxHere';
import { NO_NUMBERS, faxNews, faxTaken, faxesPart, lineWords, sentWords } from './faxPanel';
import { bindFurnitureDoc, writeFurnitureItem } from './furnitureDoc';
import type { GateLink, GateRoom } from './gateLink';
import { bindModuleBuildDoc } from './moduleBuildDoc';
import { noOre, type SomeOre } from './ore';
import { PACK_LIMIT, readPack } from './orePack';
import { takeOut } from './sacksHere';

const [ann, bo] = ['Ann', 'Bo <b>'].map((name) => ({ key: `${name.slice(0, 3).trim().toLowerCase()}-key`, name }));
const sign: Print = { what: 'sign', title: 'Free tea', picto: 'left', ink: 'black', look: 'frame', by: ann };
const SIGN = kindOfPrint(sign) as PageKind;
const PRINTS = { ms: 5_500, sheets: 1 };
const NOW = Date.UTC(2027, 0, 5, 12);

const stores = new Map<string, Map<string, string>>();
let full = false;
function play(who: typeof ann, pack?: SomeOre): void {
  Object.assign(me, who);
  if (!stores.has(who.key)) stores.set(who.key, new Map());
  if (pack) stores.get(who.key)!.set('ssf-ore-pack', JSON.stringify({ ...noOre(), ...pack, id: who.name }));
}
const rooms = new Map<string, Y.Doc>();
function enter(id: string): Y.Doc {
  const doc = rooms.get(id) ?? new Y.Doc();
  rooms.set(id, doc);
  bindFurnitureDoc(doc);
  bindCratesDoc(doc);
  bindDeskGearDoc(doc);
  bindModuleBuildDoc(doc, id);
  return doc;
}
/** A room with a desk, and a printer on that. */
function furnish(id: string, desk = 'desk', on = true): Y.Doc {
  const doc = enter(id);
  writeFurnitureItem({ id: desk, kind: 'computer-desk', pos: { x: 0, z: 0 }, rot: 0, movable: true });
  if (on) expect(setDeskPlace(desk, 'printer', { at: 'desk', x: -0.62, z: -0.2 })).toBeNull();
  return doc;
}

/** The lines: who can be reached, and does what goes out get there, and is that known? */
let wire: { up: boolean; hears: boolean; says: boolean };
let called: readonly GateRoom[] = [];
const docOf = (room: string): Y.Doc | null => (wire.up && called.some(({ roomId }) => roomId === room) ? rooms.get(room) ?? null : null);
const link = {
  want: (all: readonly GateRoom[]) => { called = all; },
  state: (room: string) => (!called.some(({ roomId }) => roomId === room) ? null : wire.up ? 'live' : 'failed'),
  doc: docOf,
} as unknown as GateLink;
let passes: Record<string, string | null>;
/** For how long the printer was heard, each time. */
let heard: number[];
const hear = (ms: number): void => void heard.push(ms);
const visit = async ({ roomId, address }: GateRoom, change: (doc: Y.Doc) => boolean): Promise<boolean> => {
  await Promise.resolve();
  return wire.up && address === `pass-${roomId}` && wire.hears && change(rooms.get(roomId)!) && wire.says;
};
const soon = (): Promise<void> => new Promise((go) => setTimeout(go, 0));

beforeEach(() => {
  // (A printer goes by the clock of the game that has it print, so that has to say the same as `NOW`, whatever day it is.)
  vi.setSystemTime(NOW);
  full = false;
  stores.clear();
  rooms.clear();
  called = [];
  heard = [];
  wire = { up: true, hears: true, says: true };
  passes = { bar: 'pass-bar' };
  vi.stubGlobal('navigator', {});
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => stores.get(me.key)!.get(key) ?? null,
    setItem: (key: string, value: string) => {
      if (full) throw new Error('quota');
      stores.get(me.key)!.set(key, value);
    },
  });
  setRoomStateArrivedCheck(() => true);
  forgetFaxesForTest();
  initFaxes({ link, visit, hear, passTo: async (room) => passes[room] ?? null, nameOf: (room) => (room === 'bar' ? 'Bo’s <bar>' : room === 'home' ? 'Home' : '') });
  play(ann, { [PAPER]: 5 });
  furnish('bar');
  tendFaxes(NOW);
  furnish('home');
});
afterEach(() => { vi.useRealTimers(); });
async function call(room = 'bar'): Promise<void> {
  callUp(room);
  await soon();
}
const sends = (takes: SomeOre = { [PAPER]: 1 }, many = 1, now = NOW): ReturnType<typeof sendFax> => sendFax(sign, takes, many, PRINTS, now);
const inBar = (): Crate[] => faxesIn(rooms.get('bar')!);

it('a room has a number once one was in there, for as long as it has a printer on a desk', () => {
  expect(numbers()).toEqual([{ room: 'bar', name: 'Bo’s <bar>' }]);
  tendFaxes(NOW);
  expect(numbers().map(({ room }) => room)).toEqual(['bar']);
  furnish('empty', 'desk', false);
  tendFaxes(NOW);
  expect(numbers().map(({ room }) => room)).toEqual(['home', 'bar']);
  enter('bar');
  setDeskPlace('desk', 'printer', { at: 'drawer' });
  tendFaxes(NOW);
  enter('empty');
  expect(numbers().map(({ room }) => room)).toEqual(['home']);
  for (let i = 0; i < 20; i++) {
    furnish(`room-${i}`);
    tendFaxes(NOW);
  }
  enter('empty');
  expect([numbers().length, numbers()[0]]).toEqual([12, { room: 'room-19', name: 'room-19' }]);
  stores.get(me.key)!.set('ssf-fax-book', '{"all":[7,{"room":""},{"room":"x","name":"X"}]}');
  expect(numbers()).toEqual([{ room: 'x', name: 'X' }]);
});

it('a printer counts only if it stands on a desk that is there', () => {
  const doc = rooms.get('bar')!;
  expect(printersIn(doc)).toEqual(['desk']);
  const gear = doc.getMap('deskGear');
  const record = gear.get(deskGearKey('desk', 'printer')) as object;
  gear.set(deskGearKey('gone', 'printer'), { ...record, itemId: 'gone' });
  gear.set('x', { ...record });
  gear.set('y', 7);
  expect(printersIn(doc)).toEqual(['desk']);
  doc.getMap('furniture').delete('desk');
  expect(printersIn(doc)).toEqual([]);
});

it('a printer that two players put where others stand is where everybody sees it, and that may be in the drawer', () => {
  const doc = enter('full');
  writeFurnitureItem({ id: 'desk', kind: 'computer-desk', pos: { x: 0, z: 0 }, rot: 0, movable: true });
  const gear = doc.getMap('deskGear');
  const on = { desk: 0, drawer: 0 };
  // (Just so, from any numbers that are always the same.)
  let seed = 7;
  const next = (): number => (seed = (seed * 48_271) % 2_147_483_647) / 2_147_483_647;
  for (let i = 0; i < 50; i++) {
    for (const item of DESK_ITEMS) gear.set(deskGearKey('desk', item), { itemId: 'desk', item, place: { at: 'desk', x: next() * 1.6 - 0.8, z: next() * 0.6 - 0.3 }, t: Math.floor(next() * 1_000) });
    const at = readDeskPlaces('desk').printer.at;
    expect(printersIn(doc)).toEqual(at === 'desk' ? ['desk'] : []);
    on[at === 'desk' ? 'desk' : 'drawer'] += 1;
  }
  expect(Math.min(on.desk, on.drawer)).toBeGreaterThan(0);
});

describe('one goes out', () => {
  it('on a line to the room that is picked, which says how it stands', async () => {
    expect([faxLine(), pickedNumber(), await sends()]).toEqual([null, null, 'no way']);
    callUp('bar');
    expect([faxLine(), pickedNumber()]).toEqual(['calling', 'bar']);
    await soon();
    expect([faxLine(), called]).toEqual(['ready', [{ roomId: 'bar', address: 'pass-bar' }]]);
    wire.up = false;
    expect([faxLine(), await sends()]).toEqual(['no answer', 'no answer']);
    wire.up = true;
    rooms.get('bar')!.getMap('furniture').delete('desk');
    expect([faxLine(), await sends(), readPack()[PAPER]]).toEqual(['no printer', 'no printer', 5]);
    callUp('elsewhere');
    await soon();
    expect([faxLine(), called]).toEqual(['no way', []]);
    callUp(null);
    expect(faxLine()).toBeNull();
  });

  it('comes out over there, is paid for with the paper of who sends it, and whoever is there takes it', async () => {
    await call();
    expect([await sends({ [PAPER]: 2 }, 3), readPack()[PAPER], readPack()[SIGN] ?? 0, tendFaxes(NOW)]).toEqual(['sent', 3, 0, []]);
    const [fax] = inBar();
    expect([inBar().length, fax.label, fax.ore[SIGN], fax.stands]).toEqual([1, { by: ann, at: NOW, opens: 'all', tray: 'desk' }, 3, true]);
    play(bo, {});
    enter('bar');
    // It is heard to print, and who is there is told of it, once.
    expect(readPrinting('desk')).toMatchObject(PRINTS);
    const from = readPrinting('desk')!.t;
    const news = tendFaxes(from + 1_000);
    expect([heard, tendFaxes(from + 1_500)]).toEqual([[PRINTS.ms - 1_000], []]);
    expect([news.map(faxNews), tendFaxes(NOW + 2_000)]).toEqual([['📠 A fax from Ann is in the printer here: 3 signs “Free tea”. Take it on the PACK page of your phone, or at the desk.'], []]);
    expect([faxesOn('desk').length, faxesOn('other').length, printIn(SIGN)]).toEqual([1, 0, sign]);
    // It makes no ship too heavy.
    expect(unitsInCrates()).toBe(0);
    const out = await takeOut(fax.id);
    expect([readPack()[SIGN], faxesHere(), typeof out !== 'string' && faxTaken(out, fax.label, false), await takeOut(fax.id)]).toEqual([3, [], '📠 You have 3 signs “Free tea” in your pack, from Ann.', expect.objectContaining({ took: noOre() })]);
    // The next one uses the same records.
    play(ann);
    enter('home');
    expect([await sends(undefined, 1, NOW + 9_000), inBar().map(({ id }) => id), cratesIn(rooms.get('bar')!).length]).toEqual(['sent', [fax.id], 1]);
    play(bo);
    enter('bar');
    expect(tendFaxes(NOW + 10_000).length).toBe(1);
  });

  it('with no paper, or where nothing can be kept, nothing does', async () => {
    await call();
    expect([await sends({ [PAPER]: 6 }), await sends({ [PAPER]: 1, cobalt: 1 } as SomeOre)]).toEqual(['no paper', 'no paper']);
    full = true;
    expect([await sends(), inBar()]).toEqual(['no paper', []]);
    full = false;
    expect(readPack()[PAPER]).toBe(5);
  });

  it('a tray holds so many', async () => {
    play(ann, { [PAPER]: 20 });
    await call();
    for (let i = 0; i < MOST_FAXES; i++) expect(await sends()).toBe('sent');
    expect([await sends(), faxLine(), readPack()[PAPER], inBar().length]).toEqual(['full', 'full', 20 - MOST_FAXES, MOST_FAXES]);
    play(bo, {});
    enter('bar');
    expect(tendFaxes(NOW + 60_000).map(faxNews)).toEqual([`📠 ${MOST_FAXES} faxes are in the printer here, from Ann. Take them on the PACK page of your phone, or at the desk.`]);
    // (By then it is quiet.)
    expect(heard).toEqual([]);
  });

  it('nowhere, if another room is picked while the pack is busy', async () => {
    furnish('cafe');
    tendFaxes(NOW);
    enter('home');
    passes.cafe = 'pass-cafe';
    await call();
    // Another tab is at the pack.
    let free = (): void => {};
    const busy = new Promise<void>((go) => { free = go; });
    vi.stubGlobal('navigator', { locks: { request: async (_: string, run: () => unknown) => (await busy, run()) } });
    const out = sends();
    await call('cafe');
    free();
    expect([await out, readPack()[PAPER], inBar(), faxesIn(rooms.get('cafe')!)]).toEqual(['other', 5, [], []]);
    expect(sentWords(await out, 'Bar')).toContain('NOTHING WAS SENT');
  });
});

describe('the line breaks', () => {
  const later = async (now: number): Promise<FaxNews[]> => {
    const first = tendFaxes(now);
    await soon();
    return [...first, ...tendFaxes(now)];
  };
  it('just as it goes out: it gets there later, once, and is paid for once', async () => {
    for (const broken of [{ hears: false }, { says: false }]) {
      const before = [readPack()[PAPER]!, inBar().length];
      await call();
      Object.assign(wire, broken);
      expect(await sends()).toBe('later');
      callUp(null);
      expect([readPack()[PAPER], await later(NOW + 5_000)]).toEqual([before[0] - 1, []]);
      // (No more often than that, and then less and less.)
      expect([await later(NOW + 21_000), await later(NOW + 42_000), inBar().length]).toEqual([[], [], before[1] + ('says' in broken ? 1 : 0)]);
      Object.assign(wire, { hears: true, says: true });
      expect(await later(NOW + 62_000)).toEqual([{ sent: 'Bo’s <bar>' }]);
      expect([inBar().length, inBar().every(({ ore }) => ore[SIGN] === 1), await later(NOW + 600_000), readPack()[PAPER]]).toEqual([before[1] + 1, true, [], before[0] - 1]);
    }
  });

  it('for good: it is lost after three days', async () => {
    await call();
    Object.assign(wire, { hears: false });
    await sends();
    const day = 86_400_000;
    expect(await later(NOW + day)).toEqual([]);
    // (Also where that room could be reached again by now: nobody is called any more.)
    Object.assign(wire, { hears: true });
    expect([(await later(NOW + 3 * day + 1_000)).map(faxNews), inBar(), await later(NOW + 9 * day)]).toEqual([['📠 Your fax never got through to Bo’s <bar>, and it is lost.'], [], []]);
  });

  it('and others fill the tray meanwhile: it waits for its turn', async () => {
    play(bo, { [PAPER]: 20 });
    await call();
    for (let i = 1; i < MOST_FAXES; i++) await sends();
    play(ann);
    Object.assign(wire, { hears: false });
    expect(await sends()).toBe('later');
    Object.assign(wire, { hears: true });
    play(bo);
    await sends();
    play(ann);
    expect([await later(NOW + 21_000), inBar().length]).toEqual([[], MOST_FAXES]);
    enter('bar');
    await takeOut(inBar()[0].id);
    enter('home');
    expect([await later(NOW + 62_000), inBar().length]).toEqual([[{ sent: 'Bo’s <bar>' }], MOST_FAXES]);
  });

  it('what is told of one takes none of those away that another tab sends just then', async () => {
    await call();
    Object.assign(wire, { hears: false });
    await sends();
    Object.assign(wire, { hears: true });
    const kept = (): string[] => (JSON.parse(stores.get(me.key)!.get('ssf-faxes-due') ?? '{"all":[]}') as { all: Array<{ id: string }> }).all.map(({ id }) => id);
    const [mine] = kept();
    vi.stubGlobal('navigator', { locks: { request: async (_: string, run: () => unknown) => {
      // The other tab had the pack first.
      const { all } = JSON.parse(stores.get(me.key)!.get('ssf-faxes-due')!) as { all: object[] };
      if (kept().length === 1) stores.get(me.key)!.set('ssf-faxes-due', JSON.stringify({ all: [...all, { ...all[0], id: 'fax-other' }] }));
      return run();
    } } });
    tendFaxes(NOW + 21_000);
    await soon();
    expect([mine !== 'fax-other', kept()]).toEqual([true, ['fax-other']]);
  });

  it('the way there may be another one by then, and the book of the pack may have lost it', async () => {
    await call();
    Object.assign(wire, { hears: false });
    await sends();
    const ways: string[] = [];
    let knows = 'new-pass';
    const comes = { link, hear, nameOf: () => '', passTo: async () => knows, visit: async ({ address }: GateRoom, change: (doc: Y.Doc) => boolean) => (ways.push(address), address === 'new-pass' && change(rooms.get('bar')!)) };
    initFaxes(comes);
    expect([await later(NOW + 21_000), ways, inBar().length]).toEqual([[{ sent: 'Bo’s <bar>' }], ['new-pass'], 1]);
    Object.assign(wire, { hears: false });
    initFaxes({ ...comes, visit, passTo: async (room) => passes[room] ?? null });
    await sends(undefined, 1, NOW + 30_000);
    play(ann, { [PAPER]: 1 });
    knows = 'old-pass';
    initFaxes({ ...comes, visit: async ({ address }, change) => (ways.push(address), address === 'pass-bar' && change(rooms.get('bar')!)) });
    expect([await later(NOW + 60_000), ways.slice(1), inBar().length, await later(NOW + 900_000)]).toEqual([[{ lost: 'Bo’s <bar>' }], ['old-pass', 'pass-bar'], 1, []]);
  });

  it('what is on it goes with it, whatever this browser still knew of', async () => {
    await call();
    Object.assign(wire, { hears: false });
    await sends();
    expect(JSON.parse(stores.get(me.key)!.get('ssf-faxes-due')!).all).toMatchObject([{ kind: SIGN, is: sign }]);
  });

  it('and it is there, too, if they come by themselves', async () => {
    await call();
    Object.assign(wire, { hears: false });
    await sends();
    initFaxes({ link, hear, passTo: async () => null, nameOf: () => '', visit: async ({ roomId }, change) => roomId === 'bar' && change(rooms.get('bar')!) });
    enter('bar');
    await later(NOW + 30_000);
    expect(faxesHere().length).toBe(1);
  });
});

it('what is said of it', () => {
  expect(asCrateLabel({ by: ann, at: 1, opens: 'all', tray: 7 })).toEqual({ by: ann, at: 1, opens: 'all' });
  const all = [null, 'calling', 'no way', 'no answer', 'no printer', 'full', 'ready'] as const;
  expect(all.map((line) => lineWords(line, 'Bo’s bar')).every((words) => words === words.toUpperCase() && /[.…]$/.test(words) && words.length < 110)).toBe(true);
  expect([sentWords('sent', 'Bo’s bar'), sentWords('no answer', 'x'), NO_NUMBERS.length < 130]).toEqual(['IT CAME OUT OF THE PRINTER AT BO’S BAR', 'NOBODY ANSWERS AT X. IT GOES ON CALLING', true]);
  const fax = { id: 'fax-a', label: { by: bo, at: NOW, opens: 'all' }, ore: { ...noOre(), [SIGN]: 1 }, owes: noOre(), stands: true } as Crate;
  const html = faxesPart([fax], 'ann-key', NOW + 120_000);
  expect([html.includes('<b>,'), html.includes('from Bo &lt;b&gt;'), html.includes('data-press="fetch:fax-a"'), html.includes('2 min ago'), faxesPart([], 'ann-key')]).toEqual([false, true, true, true, '']);
  expect([faxTaken({ took: noOre(), rest: fax.ore }, fax.label, false), faxTaken({ took: noOre(), rest: noOre() }, fax.label, false)]).toEqual(['📠 Your pack is full, so the fax stays in the printer.', 'Somebody else has taken it already.']);
  expect(PACK_LIMIT).toBeGreaterThan(5);
});
