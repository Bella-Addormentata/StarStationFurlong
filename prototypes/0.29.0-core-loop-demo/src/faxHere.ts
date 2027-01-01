/**
 * 📠 Faxes: what the player has on TYPE comes out of the printer on a desk in another room, at a friend's (Dorkmo's list of ideas for the printer: "print at a friend's
 * desk in another station"). It costs them what a copy does (crtTypeApp.ts), and the sheet lies in that printer until somebody over there takes it.
 *
 *  - Whoever was in a room with a printer on a desk has its number: this browser keeps those for each player (`numbers`).
 *  - For as long as one is picked on TYPE there is a line to that room (gateLink.ts), so they see whether there is a printer, and room in its tray.
 *  - As far as the records go a fax is a crate over there that stands nowhere (crates.ts isFax), which says on whose desk it came out. What goes in it is out of the
 *    pack of whoever sent it first. If the line breaks just then, this game tells that room again until it has it, or the player comes by there themselves.
 *
 * Who is in the room hears of a new one. Pinned by faxes.test.ts.
 */

import type * as Y from 'yjs';
import { kindOfPrint, learnPrint, type Print } from './books';
import { MOST_FAXES, isFax, type Crate, type CrateLabel } from './crates';
import { crateCountOf, crates, cratesIn, cratesVisit, noteCrateCount, writeLabel } from './cratesDoc';
import { isMine, me, newName } from './cratesHere';
import { roomStateHere } from './croupier';
import { desksWithPrinter, readPrinting, tellPrinting } from './deskGearDoc';
import { hasPiece, placedFurnitureIn } from './furnitureDoc';
import type { GateLink, GateRoom } from './gateLink';
import { keepDraft, keptDraft } from './keptDraft';
import { buildRoomId } from './moduleBuildDoc';
import { noOre, oreOf, oreTotal, type SomeOre } from './ore';
import { cratedAll, makeInto, withPack } from './orePack';

/** What main.ts does for it: `visit` changes a room's record, over a line to it if the player isn't in there. */
export interface FaxDeps {
  link: GateLink;
  passTo(roomId: string): Promise<string | null>;
  visit(room: GateRoom, change: (doc: Y.Doc) => boolean): Promise<boolean>;
  /** What a room is called, as far as this game knows. */
  nameOf(roomId: string): string;
  /** 🔊 The printer here is at it for so long yet, ms. */
  hear(ms: number): void;
}
let deps: FaxDeps | null = null;
export const initFaxes = (all: FaxDeps | null): void => { deps = all; };

// ── 📒 The numbers ───────────────────────────────────────────────────────────

const BOOK = 'ssf-fax-book';
/** So many, the rooms that they were in last. */
export const MOST_NUMBERS = 12;
export interface FaxNumber { room: string; name: string }
const isNumber = (one: unknown): one is FaxNumber => typeof (one as FaxNumber | null)?.room === 'string' && typeof (one as FaxNumber).name === 'string' && (one as FaxNumber).room !== '';
const book = (): FaxNumber[] => {
  const { all } = keptDraft<{ all: FaxNumber[] }>(BOOK);
  return Array.isArray(all) ? all.filter(isNumber).slice(0, MOST_NUMBERS) : [];
};
/** The desks over there that have a printer on them. */
export const printersIn = (doc: Y.Doc): string[] => desksWithPrinter(doc).filter((desk) => placedFurnitureIn(doc, desk)?.kind === 'computer-desk');
/** …and here. */
const printersHere = (): string[] => desksWithPrinter().filter(hasPiece);
/** All but that of the room that they are in. */
export const numbers = (): FaxNumber[] => book().filter(({ room }) => room !== buildRoomId());
/** This room has a printer on a desk, or none any more. */
function noteNumber(): void {
  const [room, all] = [buildRoomId(), book()];
  if (room === '') return;
  const is = printersHere().length > 0 ? { room, name: (deps?.nameOf(room) || room).slice(0, 60) } : null;
  const first = all.at(0);
  if (is ? first?.room === room && first.name === is.name : !all.some((one) => one.room === room)) return;
  keepDraft(BOOK, { all: [...(is ? [is] : []), ...all.filter((one) => one.room !== room)].slice(0, MOST_NUMBERS) });
}

// ── 📞 The line ──────────────────────────────────────────────────────────────

/** Which one is picked, and the way there: undefined while that is looked up. */
let picked: { room: string; address?: string | null } | null = null;
export const pickedNumber = (): string | null => picked?.room ?? null;
/** Call that one, and hang up on any other. */
export function callUp(room: string | null): void {
  if (room === (picked?.room ?? null)) return;
  deps?.link.want([]);
  const is = picked = room === null ? null : { room };
  if (!is) return;
  void (deps?.passTo(is.room) ?? Promise.resolve(null)).catch(() => null).then((address) => {
    if (picked !== is) return;
    picked.address = address;
    if (address) deps!.link.want([{ roomId: is.room, address }]);
  });
}

/** All that lie in the printers of that room. */
export const faxesIn = (doc: Y.Doc): Crate[] => cratesIn(doc).filter(({ id, ore }) => isFax(id) && oreTotal(ore) > 0);

export type FaxLine = 'calling' | 'no way' | 'no answer' | 'no printer' | 'full' | 'ready';
/** How it stands with the one that is picked; null for none. */
export function faxLine(): FaxLine | null {
  if (!picked || !deps) return null;
  if (picked.address === null) return 'no way';
  const doc = deps.link.doc(picked.room);
  if (!doc) return deps.link.state(picked.room) === 'failed' ? 'no answer' : 'calling';
  return printersIn(doc).length === 0 ? 'no printer' : faxesIn(doc).length >= MOST_FAXES ? 'full' : 'ready';
}

// ── Out it goes ──────────────────────────────────────────────────────────────

/** What that room has yet to hear of: how much of `kind` is in the pack's own book, and what is on that is here, as it is nowhere else for sure once the sender
 *  has reloaded the page (toldGoods.ts keeps so many, those in the pack first). */
interface Due { id: string; room: string; address: string; name: string; since: number; ms: number; sheets: number; kind: string; is: Print }
const DUE = 'ssf-faxes-due';
const isDue = (one: unknown): one is Due => (['id', 'room', 'address', 'name'] as const).every((key) => typeof (one as Due | null)?.[key] === 'string') && Number.isFinite((one as Due).since);
/** (Where the browser can keep nothing, for as long as the page is open.) */
let inMemory: Due[] | null = null;
const dues = (): Due[] => {
  if (inMemory) return inMemory;
  const { all } = keptDraft<{ all: Due[] }>(DUE);
  return Array.isArray(all) ? all.filter(isDue) : [];
};
function keepDues(all: Due[]): void {
  inMemory = keepDraft(DUE, { all }) ? null : all;
}
/** (Another tab may be sending one just now.) */
const forgetDue = (id: string): Promise<void> => withPack(() => keepDues(dues().filter((one) => one.id !== id)));

/** Tell that room of it: whether it has it now. ('gone': the pack's book says nothing of it any more, so nobody can tell that room either.) */
async function bring({ id, room, address, ms, sheets, kind, is }: Due): Promise<'there' | 'gone' | 'no answer'> {
  learnPrint(kind, is);
  // (The way there as it is known now, and as it was when it was sent.)
  for (const way of new Set([await deps?.passTo(room).catch(() => null), address])) {
    let out: 'there' | 'gone' = 'gone';
    const isTold = !!way && !!deps && await deps.visit({ roomId: room, address: way }, (doc) => {
      const { pack, crates: known } = cratedAll();
      const mine = known.get(id);
      if (!mine) return true;
      const isNew = oreTotal(crateCountOf(id, pack, doc).in) < oreTotal(mine.in);
      // (The tray may have filled up since it was sent: it waits until somebody has taken some.)
      if (isNew && faxesIn(doc).length >= MOST_FAXES) return false;
      out = 'there';
      doc.transact(() => {
        // (A second time it isn't heard to print once more.)
        if (isNew) tellPrinting(mine.label.tray ?? '', ms, sheets, Date.now(), doc);
        writeLabel(id, mine.label, doc);
        noteCrateCount(id, pack, mine, doc);
      });
      return true;
    }).catch(() => false);
    if (!isTold) continue;
    await forgetDue(id);
    return out;
  }
  return 'no answer';
}

/** Send so many of it to the one that is picked: 'sent' once it has come out over there, 'later' if it didn't get through just then, or why nothing was sent ('other':
 *  another one is picked by now). `ms`: so long the
 *  printer is at it. */
export async function sendFax(is: Print, takes: SomeOre, many: number, { ms, sheets }: { ms: number; sheets: number }, now = Date.now()): Promise<'sent' | 'later' | 'other' | 'no paper' | Exclude<FaxLine, 'ready'>> {
  const to = picked;
  const due = await withPack((): Due | 'other' | 'no paper' | Exclude<FaxLine, 'ready'> => {
    // (They may have waited for the pack for a while.)
    if (picked !== to) return 'other';
    const line = faxLine() ?? 'no way';
    if (line !== 'ready') return line;
    const { room, address } = picked as { room: string; address: string };
    const doc = deps!.link.doc(room)!;
    // (What is in a room's records stays there for good, so an empty one is used again.)
    const again = cratesIn(doc).find((one) => isFax(one.id) && isMine(one) && oreTotal(one.ore) + oreTotal(one.owes) === 0 && !dues().some(({ id }) => id === one.id));
    const id = again?.id ?? newName('fax');
    const label: CrateLabel = { by: me(), at: now, opens: 'all', tray: printersIn(doc)[0] };
    if (!makeInto({ id, label }, room, oreOf(takes), { ...noOre(), [kindOfPrint(is)]: many }, (pack) => crateCountOf(id, pack, doc))) return 'no paper';
    const one: Due = { id, room, address, name: book().find((one) => one.room === room)?.name ?? room, since: now, ms, sheets, kind: kindOfPrint(is), is };
    keepDues([...dues(), one]);
    return one;
  });
  if (typeof due === 'string') return due;
  tries.set(due.id, { at: now, times: 1 });
  return (await bring(due)) === 'there' ? 'sent' : 'later';
}

// ── Once a second ────────────────────────────────────────────────────────────

/** When each was tried last, and how often: again after so long, and then after twice as long each time. */
const tries = new Map<string, { at: number; times: number }>();
const [AGAIN_MS, MOST_DOUBLED] = [20_000, 6];
/** After so long that room isn't called any more, ms. (It is still told if they come by there.) */
const LOST_MS = 3 * 86_400_000;

/** What the player was told of in this room, on which visit. */
let told = { visit: -1, of: new Set<string>() };
const called = ({ id, label }: Crate): string => `${id} ${label.at}`;

export type FaxNews = { got: readonly Crate[] } | { sent: string } | { lost: string };
let news: FaxNews[] = [];
/** What there is to say: a fax that came in here, or that one of theirs got through after all, or never did. */
export function tendFaxes(now = Date.now()): FaxNews[] {
  const one = dues().find(({ id }) => {
    const { at, times } = tries.get(id) ?? { at: -Infinity, times: 0 };
    return Math.abs(now - at) >= AGAIN_MS * 2 ** Math.min(times - 1, MOST_DOUBLED);
  });
  if (one && deps) {
    tries.set(one.id, { at: now, times: (tries.get(one.id)?.times ?? 0) + 1 });
    const isLost = now - one.since > LOST_MS;
    void (isLost ? forgetDue(one.id) : bring(one)).then((out) => {
      if (out === 'there') news.push({ sent: one.name });
      else if (isLost || out === 'gone') news.push({ lost: one.name });
    });
  }
  const is = news;
  news = [];
  if (!roomStateHere()) return is;
  noteNumber();
  if (told.visit !== cratesVisit()) told = { visit: cratesVisit(), of: new Set() };
  const got = faxesHere().filter((fax) => !told.of.has(called(fax)));
  for (const fax of got) told.of.add(called(fax));
  // (What came out before they came in is quiet by now.)
  const prints = got.map(({ label }) => readPrinting(label.tray ?? '')).map((is) => (is ? Math.min(is.ms, is.t + is.ms - now) : 0));
  if (Math.max(0, ...prints) > 0) deps?.hear(Math.max(...prints));
  const others = got.filter((fax) => !isMine(fax));
  return others.length > 0 ? [...is, { got: others }] : is;
}

/** All that lie in the printers here. */
export const faxesHere = (): Crate[] => crates().filter(({ id, ore }) => isFax(id) && oreTotal(ore) > 0);
/** …in the one on this desk. */
export const faxesOn = (desk: string): Crate[] => faxesHere().filter(({ label }) => label.tray === desk);

export function forgetFaxesForTest(): void {
  [picked, inMemory, news, told] = [null, null, [], { visit: -1, of: new Set() }];
  tries.clear();
}
