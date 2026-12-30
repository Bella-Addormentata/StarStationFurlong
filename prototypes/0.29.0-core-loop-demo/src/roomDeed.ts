/**
 * 🔏 The signed deed of a room: whose it is, said so that nobody else can say it.
 *
 * `roomInfo.owner` is one plain line of the room's data, and whoever is in the
 * room can write it: a changed game could make itself the owner of any room it
 * gets into. The deed is a few lines, each signed:
 *
 *  - `made`  the first line of a room whose id is worked out from its owner's
 *            key (madeRoomId), so that no other key fits it.
 *  - `old`   the first line of a room from before there were deeds, signed by its
 *            owner on a later visit. Nothing in its id says whose it was, so a
 *            game stays with the one it saw first (roomDeedDoc.ts).
 *  - `gave`  its owner gave it to another key.
 *  - `took`  another key took the signed offer its owner had made (offers.ts).
 *  - `ends`  its owner took an offer back.
 *  - `corp`  its owner gave it to a company. From then on no player's own signature
 *            passes it on. The company's signed book (companyBook.ts) says who
 *            keeps it, as its owner would…
 *  - `sold`  …and to whom its shareholders sold it, which that one signs here.
 *
 * Every line but the first names the one its signer has the room by, or for
 * `took` the one its owner had it by. So a deed can't be cut up and put together
 * in another way. What it can't do is settle a quarrel: an owner who gives one
 * room to two keys signed both, and a game that hears of both stays with the
 * one it saw first. That takes something everybody reads the same, such as an
 * NFT on a blockchain, and there is room for one here: a later game can write a
 * line of a kind of its own. A game that does not know the kind keeps the deed as
 * it is and says that the room is nobody's it can tell, instead of going by an
 * owner from before.
 *
 * Pure: how a deed gets into a room's data, and what this game remembers of it,
 * is in roomDeedDoc.ts.
 */
import { sha256 } from '@noble/hashes/sha256';
import { canonicalJson } from './chatSign';
import { verifyIdentityStrict } from './keypair';
import { offerSignBytes, type TransferOffer } from './offerBytes';

/** One line, as it is kept and signed. A later game may add to it: all of it is
 *  signed, and a game that does not know what was added keeps it. */
export interface DeedLine {
  /** It stays 1. An older game passes over a line of another version, and would
   *  go by the owner from before it: what is new gets a kind of its own. */
  v: 1;
  k: 'made' | 'old' | 'gave' | 'took' | 'ends' | 'corp' | 'sold' | (string & {});
  room: string;
  /** The key that has the room from here on; on `corp` the one that gave it. */
  to: string;
  /** The line the room was had by until this one (deedLineId); none on a first
   *  line. */
  prev?: string;
  /** When, by the clock of who signed. Not on a first line: an owner who writes
   *  that on two computers writes the same one. */
  at?: number;
  /** `made`: what the id was worked out from, beside the key. */
  salt?: string;
  /** `took`: the offer that was taken. */
  offer?: TransferOffer;
  /** `ends`: the number of the offer that no longer stands. */
  nonce?: string;
  /** `corp`: which company it belongs to now. */
  co?: string;
  /** `sold`: what the company's shareholders said yes to, by its line in the book. */
  ask?: string;
  /** By the key that had the room before; by `to` on a first line, on `took` and `sold`.
   *  '' on a first line that the owner's offer stands in for ({@link offeredDeed}). */
  sig: string;
}

/** A line that is not signed yet. */
export type DeedDraft = Omit<DeedLine, 'sig'>;

/** What the lines of a room come to. */
export interface Deed {
  /** The key that has the room, for a company's the one that keeps it for them; null
   *  where a newer game wrote on in a way that this one can't read, or it takes the
   *  book of a company that this game doesn't have ({@link Deed.lacks}). */
  owner: string | null;
  /** The company that it belongs to, and the line by which it does. */
  co?: { id: string; by: string };
  /** The company whose book it takes to say whose this is. */
  lacks?: string;
  /** The lines it goes by, the first one first; where this game remembers it from a
   *  {@link DeedStart} on, the ones after that. */
  lines: DeedLine[];
  /** The line its owner has it by: what the next ones name. */
  head: string;
  /** When the room came to its owner; 0 where the deed begins with them. */
  since: number;
  /** All offers made until then are over. It is `since`, or later where the owner
   *  took back more of them than a game remembers ({@link toRemember}). */
  over: number;
  /** The offers they took back since, and when. */
  ended: ReadonlyMap<string, number>;
}

/** What the first lines of a deed came to. */
export type DeedStart = Pick<Deed, 'head' | 'since' | 'co'> & { owner: string };

/** What a game remembers of a deed: all of it, or of a long one what
 *  {@link toRemember} leaves. */
export interface DeedMemory {
  /** Signed ones only. */
  lines: DeedLine[];
  /** What the lines before those came to. */
  from?: DeedStart;
  /** The offers its owner took back, and when, where no line among those says so. */
  takenBack?: [nonce: string, at: number][];
  /** {@link Deed.over} */
  over?: number;
  /** The `sold` lines among those that the company's book has borne out: that is so for good. */
  sold?: string[];
}

/** What the signed books of companies say of their rooms (companyBooks.ts). */
export interface CompanyWord {
  /** Who keeps a room for the company that `from` brought it to; null where this game doesn't have its book. */
  keeper(co: string, from: string): string | null;
  /** Is the room theirs that is the company's by the line `by`, since its shareholders sold it to them? 0 for
   *  no; where two of them say so, the one with more has it. Null where this game doesn't have its book. */
  sold(co: string, by: string, line: DeedLine): number | null;
  /** Has it moved on where this game can't look (companyOnChia.ts)? Then it is only the last that this game knows. */
  isUnread?(co: string): boolean;
}
const NO_BOOKS: CompanyWord = { keeper: () => null, sold: () => null };

type Verify = (pub: string, bytes: Uint8Array, sig: string) => boolean;

const text = new TextEncoder();
/** 32 bytes and 64 bytes in base64url. */
const HASH = /^[\w-]{43}$/;
const SIG = /^[\w-]{86}$/;
/** Is this a key that a room can be given to? */
export const isDeedKey = (key: string): boolean => HASH.test(key);
/** Far longer than a line with an offer in it. */
const LINE_MAX = 4_000;
/** No line's time counts for later than this. An owner who dates a hand-over to the
 *  end of time would keep the next one from ever signing a line after it. */
export const LATEST = 2 ** 52;
/** The number of an offer is no longer than this. */
const NONCE_MAX = 64;
const isNonce = (nonce: unknown): nonce is string => typeof nonce === 'string' && nonce.length <= NONCE_MAX;

function base64Url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

// ── Ids ─────────────────────────────────────────────────────────────────────

const LETTERS = 'abcdefghijklmnopqrstuvwxyz234567';
const MADE_ID = /^module-[a-z2-7]{26}$/; // 130 bits
const MADE_LETTERS = 26;

/** The id of a new room of `owner`'s. */
export function madeRoomId(owner: string, salt: string): string {
  const hash = sha256(text.encode(`ssf-room-id:v1\n${owner}\n${salt}`));
  let id = '';
  for (let bit = 0; id.length < MADE_LETTERS; bit += 5) {
    const pair = (hash[bit >> 3] << 8) | hash[(bit >> 3) + 1];
    id += LETTERS[(pair >> (11 - (bit & 7))) & 31];
  }
  return `module-${id}`;
}

/** What a room's id is worked out from beside its owner's key. It comes from the
 *  room's own key, so whoever has a pass to the room can work it out again. */
export function roomSalt(roomKeyB64: string): string {
  return base64Url(sha256(text.encode(`ssf-room-salt:v1\n${roomKeyB64}`)).subarray(0, 16));
}

/** Is `roomKeyB64` the room's own key, as far as its deed tells? A room that was
 *  made with a deed has the salt of that key on its first line, and its id was
 *  worked out from it. Null where these lines don't tell: the room is from before
 *  deeds, or its deed is so long that a game remembers it without the first one. */
export function fitsRoomKey({ lines: [first] }: Pick<Deed, 'lines'>, roomKeyB64: string | undefined): boolean | null {
  return first?.k === 'made' ? roomKeyB64 !== undefined && first.salt === roomSalt(roomKeyB64) : null;
}

/** Is this the id of a room that was made with a deed? Then no plain line says
 *  whose it is. */
export const isMadeRoomId = (roomId: string): boolean => MADE_ID.test(roomId);

/** What a room is called until it gets a name of its own. */
export const plainRoomName = (roomId: string): string => (isMadeRoomId(roomId) ? roomId.slice(0, 13) : roomId);

// ── Lines ───────────────────────────────────────────────────────────────────

const lineBytes = ({ sig: _, ...draft }: DeedDraft & { sig?: string }): Uint8Array =>
  text.encode(`ssf-room-deed:v1\n${canonicalJson(draft)}`);

export function signDeedLine(draft: DeedDraft, sign: (bytes: Uint8Array) => string): DeedLine {
  return { ...draft, sig: sign(lineBytes(draft)) };
}

/** What other lines name it by, and where it lies in the room's data. The
 *  signature is not in it: one signs, another one may name it first. */
export function deedLineId({ sig: _, ...draft }: DeedDraft & { sig?: string }): string {
  return base64Url(sha256(text.encode(canonicalJson(draft))));
}

/** A line of this room as something written down has it; null for what is none.
 *  Whether it holds is not looked at yet. */
export function readDeedLine(raw: unknown, roomId: string): DeedLine | null {
  const line = raw as DeedLine | null;
  if (typeof line !== 'object' || line === null || line.v !== 1 || line.room !== roomId) return null;
  if (typeof line.k !== 'string' || typeof line.to !== 'string' || !HASH.test(line.to)) return null;
  if (typeof line.sig !== 'string' || !SIG.test(line.sig)) return null;
  if (line.prev !== undefined && (typeof line.prev !== 'string' || !HASH.test(line.prev))) return null;
  if (line.at !== undefined && !Number.isSafeInteger(line.at)) return null;
  try {
    return canonicalJson(line).length <= LINE_MAX ? line : null;
  } catch {
    return null;
  }
}

/** The first line of a room of the player's own. */
export function firstDeedLine(roomId: string, owner: string, roomKeyB64: string | undefined): DeedDraft {
  const salt = roomKeyB64 && roomSalt(roomKeyB64);
  return salt && madeRoomId(owner, salt) === roomId ? { v: 1, k: 'made', room: roomId, to: owner, salt } : oldFirstLine(roomId, owner);
}

const oldFirstLine = (room: string, owner: string): DeedDraft => ({ v: 1, k: 'old', room, to: owner });

/** The deed of a room from before deeds for one who takes its owner's offer there:
 *  its first line, which that owner has yet to sign. Until then their signature on
 *  the offer stands for it, and theirs is the same line when it comes. */
export function offeredDeed(roomId: string, { makerPub }: TransferOffer): Deed {
  const first = oldFirstLine(roomId, makerPub);
  return { owner: makerPub, lines: [{ ...first, sig: '' }], head: deedLineId(first), since: 0, over: 0, ended: new Map() };
}

/** The next line of `deed`. Its time is never before the room came to its owner,
 *  whatever this computer's clock says: offers from before that are dead. */
export function nextDeedLine(
  { lines: [{ room }], head, since }: Deed,
  line: Pick<DeedDraft, 'k' | 'to' | 'offer' | 'nonce' | 'co' | 'ask'>,
  now: number,
): DeedDraft {
  return { v: 1, room, prev: head, at: Math.max(now, since + 1, (line.offer?.issuedAt ?? 0) + 1), ...line };
}

// ── What they come to ───────────────────────────────────────────────────────

/** Did the owner of `deed` make the offer that `line` took, for who took it? One
 *  made out to a company (from before those had signed books: offers.ts) is, as
 *  far as the deed goes, for whoever holds it. Whether
 *  it had run out goes by the clock of who took it: nobody else was there. */
function offerHolds({ room, to, at, offer }: DeedLine, { owner, over }: Deed, verify: Verify): boolean {
  if (offer?.v !== 1 || offer.kind !== 'transfer-offer' || offer.price !== 0 || !isNonce(offer.nonce)) return false;
  if (offer.asset?.kind !== 'deed' || offer.asset.roomId !== room || offer.makerPub !== owner) return false;
  if (to === owner || (offer.toPub !== undefined && offer.toPub !== to)) return false;
  if (!Number.isSafeInteger(offer.issuedAt) || !Number.isSafeInteger(offer.expiresAt)) return false;
  if (offer.issuedAt <= over || at! <= offer.issuedAt || at! >= offer.expiresAt) return false;
  const { sig, ...unsigned } = offer;
  return verify(offer.makerPub, offerSignBytes(unsigned), sig);
}

/** The deed that begins with `line`; null where that is no first line. */
function begun(id: string, line: DeedLine, verify: Verify): Deed | null {
  const fits = line.k === 'made' ? typeof line.salt === 'string' && madeRoomId(line.to, line.salt) === line.room : line.k === 'old' && !isMadeRoomId(line.room);
  if (!fits || (line.sig !== '' && !verify(line.to, lineBytes(line), line.sig))) return null;
  return { owner: line.to, lines: [line], head: id, since: 0, over: 0, ended: new Map() };
}

/** The deed once `line` stands on it; null where that does not hold. `isSold`: does the book of the
 *  company that has the room bear it out? */
function withLine(deed: Deed, id: string, line: DeedLine, verify: Verify, isSold: (co: string, by: string) => number | null): Deed | null {
  if (deed.owner === null || line.at === undefined || line.at <= deed.since || line.k === 'made' || line.k === 'old') return null;
  // A company's goes on by a sale alone, whatever who brought it there signs.
  if ((line.k === 'sold') !== (deed.co !== undefined)) return null;
  if (line.k === 'took' && !offerHolds(line, deed, verify)) return null;
  if (line.k === 'ends' && !isNonce(line.nonce)) return null;
  if (line.k === 'corp' && (line.to !== deed.owner || typeof line.co !== 'string' || !HASH.test(line.co))) return null;
  if (line.k === 'sold' && (typeof line.ask !== 'string' || !HASH.test(line.ask))) return null;
  if (!verify(line.k === 'took' || line.k === 'sold' ? line.to : deed.owner, lineBytes(line), line.sig)) return null;
  const lines = [...deed.lines, line];
  if (line.k === 'ends') return { ...deed, lines, ended: new Map(deed.ended).set(line.nonce!, line.at) };
  const since = Math.min(line.at, LATEST);
  const next: Deed = { owner: HANDS_ON.has(line.k) ? line.to : null, lines, head: id, since, over: since, ended: new Map() };
  if (line.k === 'corp') next.co = { id: line.co!, by: id };
  if (deed.co) {
    const sold = isSold(deed.co.id, deed.co.by);
    if (sold === 0) return null;
    if (sold === null) return { ...next, owner: null, lacks: deed.co.id };
  }
  return next;
}
/** The kinds of lines after which this game knows whose the room is. */
const HANDS_ON: ReadonlySet<string> = new Set(['gave', 'took', 'corp', 'sold']);

/** …with who keeps a company's room for them. */
function kept(deed: Deed, word: CompanyWord): Deed {
  if (!deed.co || deed.owner === null) return deed;
  const owner = word.keeper(deed.co.id, deed.owner);
  return { ...deed, owner, ...(owner === null && { lacks: deed.co.id }) };
}

/**
 * The deed of a room, out of the lines that lie in its data and the ones this
 * game remembers (`known`); null where nobody has signed one.
 *
 * Where the room went two ways, or somebody took an offer that its owner took
 * back, the way in `known` counts. With none there, it is the one that leads to
 * `plain`, the key that the room's plain line names: the games that know better
 * keep putting that right. Then the earlier one.
 *
 * Anybody in the room can fill it with lines, so there is no number of them that
 * hides the owner's. A signature is looked at only where the deed got to.
 */
export function readDeed(
  roomId: string,
  raw: Iterable<unknown>,
  { known = { lines: [] }, plain, verify = verifyIdentityStrict, word = NO_BOOKS }: { known?: DeedMemory; plain?: string; verify?: Verify; word?: CompanyWord } = {},
): Deed | null {
  const lines = new Map<string, [string, DeedLine]>(); // some may differ in their signature alone
  for (const source of [known.lines, raw]) {
    for (const each of source) {
      const line = readDeedLine(each, roomId);
      if (!line) continue;
      const id = deedLineId(line);
      lines.set(`${id}.${line.sig}`, [id, line]);
      // The first line that this offer's maker has yet to sign.
      if (line.k !== 'took' || typeof line.offer?.makerPub !== 'string' || isMadeRoomId(roomId)) continue;
      const { head, lines: [first] } = offeredDeed(roomId, line.offer);
      if (head === line.prev) lines.set(`${head}.`, [head, first]);
    }
  }
  const after = new Map<string | undefined, [string, DeedLine][]>();
  for (const each of [...lines.values()].sort(([a, x], [b, y]) => (x.at ?? 0) - (y.at ?? 0) || (a === b ? (x.sig < y.sig ? 1 : -1) : a < b ? -1 : 1))) {
    const { prev } = each[1];
    if (after.has(prev)) after.get(prev)!.push(each);
    else after.set(prev, [each]);
  }
  const remembered = new Set(known.lines.flatMap((line) => [deedLineId(line), line.prev]));
  const last = known.lines[known.lines.length - 1];
  const knownHead = last?.k === 'ends' ? last.prev : last ? deedLineId(last) : known.from?.head;
  /** Lines that differ in their signature alone come one after the other. */
  const oneEach = (deeds: Deed[]): Deed[] => deeds.filter(({ head }, i) => head !== deeds[i - 1]?.head);

  /** What the deed `soFar` may have come to next, the earliest first, or that it ended there. */
  const waysOn = (soFar: Deed): { at: number; deed: Deed; ended: boolean }[] => {
    const { over = 0, takenBack: back = [] }: Partial<DeedMemory> = soFar.head === knownHead ? known : {};
    const deed = { ...soFar, over: Math.max(soFar.over, over) };
    const ended = new Map(back.map(([nonce, at]) => [nonce, { at, sure: true }]));
    let here: Deed = { ...deed, ended: new Map(back) };
    const next: Deed[] = [];
    const sold = new Map<string, number>();
    for (const [id, line] of after.get(deed.head) ?? []) {
      const on = withLine(line.k === 'ends' ? here : deed, id, line, verify, (co, by) => {
        const how = known.sold?.includes(id) ? Infinity : word.sold(co, by, line);
        sold.set(id, how ?? 0);
        return how;
      });
      if (!on) continue;
      if (line.k !== 'ends') next.push(on);
      else if (!here.ended.has(line.nonce!)) {
        here = on;
        ended.set(line.nonce!, { at: line.at!, sure: remembered.has(id) });
      }
    }
    const sure = next.find((on) => remembered.has(on.head));
    if (sure) return [{ at: sure.since, deed: sure, ended: false }];
    const takenBack = (on: Deed) => ended.get(on.lines[on.lines.length - 1].offer?.nonce ?? '');
    const [how, most] = [(on: Deed): number => sold.get(on.head) ?? 0, Math.max(...sold.values())];
    const open = oneEach(next).filter((on) => !takenBack(on)?.sure && (!sold.size || how(on) === most));
    const ways = open.map((on) => ({ at: on.since, deed: on, ended: false }));
    if (open.every(takenBack)) ways.push({ at: Math.min(...open.map((on) => takenBack(on)!.at)), deed: here, ended: true });
    return ways.sort((a, b) => a.at - b.at);
  };
  const first = known.from
    ? [{ ...known.from, over: known.from.since, lines: [], ended: new Map<string, number>() }]
    : oneEach((after.get(undefined) ?? []).map(([id, line]) => begun(id, line, verify)).filter((deed) => deed !== null));
  const sure = first.find((deed) => remembered.has(deed.head));
  const left = (sure ? [sure] : first).map((deed) => ({ deed, ended: false })).reverse(); // the next one is the last
  const ends: Deed[] = [];
  for (let way = left.pop(); way; way = left.pop()) {
    if (!way.ended) left.push(...waysOn(way.deed).reverse());
    else if (way.deed.lines.some((line) => line.sig !== '')) ends.push(kept(way.deed, word));
  }
  return ends.find((deed) => deed.owner === plain) ?? ends[0] ?? null;
}

/** Who had the room at that time, by which line, and since when; null before all that the deed says. (Who keeps a
 *  company's is in its book.) */
export function deedThen({ lines, owner, head, since, co }: Deed, at: number): { to: string; head: string; since: number; co?: string } | null {
  const line = lines.filter((one) => one.k !== 'ends' && (one.at ?? 0) <= at).pop();
  if (line) return { to: line.to, head: deedLineId(line), since: line.at ?? 0, ...(line.k === 'corp' && { co: line.co }) };
  return lines.length === 0 && owner !== null && since <= at ? { to: owner, head, since, ...(co && { co: co.id }) } : null;
}

/** How many of the offers that an owner took back a game remembers beside the lines
 *  that say so. */
const BACK_MAX = 200;

/** What to remember of `deed`: its signed lines, as many as go into `max` characters.
 *  Of a longer one the oldest ends of offers go first, then the oldest hand-overs.
 *  Of the ends that went, the numbers of the latest ones stay ({@link BACK_MAX}). For
 *  the others there is only a time until which all offers are over: an end is never
 *  dated before its offer. `from`: what came before its lines. */
export function toRemember(deed: Deed, from: DeedStart | undefined, max: number): DeedMemory {
  const lines = [...deed.lines];
  const size = (line: DeedLine): number => JSON.stringify(line).length + 1;
  let start = from;
  for (let left = lines.reduce((sum, line) => sum + size(line), 0); left > max; ) {
    const end = lines.findIndex((line) => line.k === 'ends');
    const [line] = lines.splice(Math.max(end, 0), 1);
    left -= size(line);
    if (end >= 0) continue;
    const head = deedLineId(line);
    start = { owner: line.to, head, since: Math.min(line.at ?? 0, LATEST), ...(line.k === 'corp' && { co: { id: line.co!, by: head } }) };
  }
  const said = new Set(lines.map((line) => line.nonce));
  const back = [...deed.ended].filter(([nonce]) => !said.has(nonce)).sort(([a, x], [b, y]) => x - y || (a < b ? -1 : 1));
  const [last] = back.splice(0, Math.max(0, back.length - BACK_MAX)).slice(-1);
  const sold = lines.filter((line) => line.k === 'sold').map(deedLineId).filter((id) => id !== deed.head || !deed.lacks);
  return {
    lines: lines.filter((line) => line.sig !== ''),
    from: start,
    over: Math.max(deed.over, last?.[1] ?? 0),
    ...(back.length > 0 && { takenBack: back }),
    ...(sold.length > 0 && { sold }),
  };
}
