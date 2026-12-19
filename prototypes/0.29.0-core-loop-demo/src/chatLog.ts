/**
 * 💬 Chat room records (chat rooms plan, slice 2): what one entry in a chat
 * room's log is, how it is signed and checked, the order entries read in,
 * and what a reader sees.
 *
 * A record is the SsfLog record of Architecture v006 §12.3 with Cable's
 * `links` added: its writer's key, their own message number (`seq`) and the
 * hash of their previous record (`back`), the hashes of the newest records
 * the writer had seen (`links`), a kind, a time and a body, signed by the
 * writer over all of that and the room's id. The records live in a map in
 * the chat room's own shared document, filed under `writer:seq`.
 *
 * Nothing here touches the network, the document or the page: chatRooms.ts
 * feeds the map's entries in and gets back the lines to show and the
 * entries any member may clear out. Pure, so every rule is tested.
 *
 * The reading rules:
 *  - A record must be well formed, filed under its own `writer:seq`, carry
 *    this room's id, verify, and not be dated more than ten minutes ahead.
 *  - A writer's records must chain: where the one before is present, `back`
 *    must be its hash (a fork or a forged middle shows and is dropped).
 *  - Messages from one writer closer together than the room's pace are
 *    dropped, and a writer keeps at most the room's share of records.
 *  - Order: a record comes after everything it links to and its own `back`;
 *    otherwise by time, then hash. Every member sorts the same set alike.
 *  - A reader sees nothing written before they joined (Dorkmo 2026-12-19:
 *    "a new member doesnt need to see the history").
 *  - Deletes: a writer may delete their own; in a public room the creator
 *    may delete anyone's. Mutes: only a public room's creator, for everyone.
 *  - Votes (the lobby; Dorkmo 2026-12-19, "a downvote or upvote button to
 *    mute bad messages, perhaps after 20 downvotes a message is hidden"):
 *    one per voter per message, the later replacing the earlier; an upvote
 *    cancels a downvote; at 20 more downs than ups the message folds to one
 *    line a reader can still open. A writer's votes on their own messages
 *    do not count.
 */

import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex } from '@noble/hashes/utils';
import { canonicalJson } from './chatSign';

export const CHAT_RECORD_TAG = 'ssf-chat-rec:v1';

export type ChatKind = 'text' | 'card' | 'join' | 'delete' | 'topic' | 'vote' | 'mute';
const KINDS: readonly ChatKind[] = ['text', 'card', 'join', 'delete', 'topic', 'vote', 'mute'];

/** One entry in a chat room's log. */
export interface ChatRecord {
  v: 1;
  room: string;
  writer: string;
  name: string;
  seq: number;
  back: string;
  links: string[];
  kind: ChatKind;
  at: number;
  body: Record<string, unknown>;
  sig: string;
}

export type UnsignedRecord = Omit<ChatRecord, 'sig'>;

// ── Sizes ───────────────────────────────────────────────────────────────────

/** Text in a message or a topic, in characters. (Cable's limit is 4 KiB.) */
export const TEXT_MAX = 1_000;
export const TOPIC_MAX = 120;
export const NAME_MAX = 32;
export const LINKS_MAX = 4;
/** A card's JSON, in characters. */
export const CARD_MAX = 4_000;
/** A record dated further ahead than this is not believed yet. */
export const FUTURE_SLACK_MS = 10 * 60_000;
/** A record dated further ahead than this is never believed: it is cleared
 *  out. (Between the two it waits, counted in its writer's share.) */
export const FUTURE_DROP_MS = 24 * 60 * 60_000;
/** A join record's route, as JSON, in characters. */
export const HINT_MAX = 1_000;
/** The hash: 32 hex characters (128 bits) of SHA-256 over the whole record. */
const HASH_HEX = 32;
const HASH_RE = /^[0-9a-f]{32}$/;
/** A delete or a vote whose message is not here may be waiting for it to
 *  arrive: it is cleared out only after this long. */
export const ORPHAN_KEEP_MS = 60 * 60_000;
/** Votes that fold a message: 20 more downs than ups. One constant, to tune
 *  once the lobby has real traffic. */
export const VOTE_FOLD_AT = 20;

// ── Rules per kind of room ──────────────────────────────────────────────────

export interface RoomRules {
  /** Records older than this go. */
  windowMs: number;
  /** Messages (text and cards) kept; the oldest beyond this go. */
  maxMessages: number;
  /** One message per writer per this many ms. */
  paceMs: number;
  /** Records one writer may have in the room at once (all kinds). */
  perWriter: number;
  /** Up and down votes on messages. */
  votes: boolean;
  /** The key that may delete anyone's message, mute a writer and set the
   *  topic (a public room's creator), or null. */
  moderator: string | null;
  /** Who may set the topic. */
  topic: 'anyone' | 'moderator' | 'nobody';
  /** Show "joined" lines. */
  joinLines: boolean;
}

const DAY = 24 * 60 * 60_000;

/** The lobby: everyone's, so the tightest (plan, "The lobby"). */
export const LOBBY_RULES: RoomRules = {
  windowMs: DAY,
  maxMessages: 200,
  paceMs: 3_000,
  perWriter: 60,
  votes: true,
  moderator: null,
  topic: 'nobody',
  joinLines: false,
};

/** Recommended in the plan, unconfirmed: the newest 2,000 messages, 30 days. */
export function roomRules(kind: { lobby?: boolean; public: boolean; creator: string }): RoomRules {
  if (kind.lobby) return LOBBY_RULES;
  return {
    windowMs: 30 * DAY,
    maxMessages: 2_000,
    paceMs: 1_000,
    perWriter: 1_000,
    votes: false,
    moderator: kind.public && kind.creator ? kind.creator : null,
    topic: kind.public ? 'moderator' : 'anyone',
    joinLines: true,
  };
}

// ── Signing ─────────────────────────────────────────────────────────────────

/** The exact string a record's signature covers. */
export function recordSignString(r: UnsignedRecord): string {
  return canonicalJson({
    k: CHAT_RECORD_TAG,
    v: r.v,
    room: r.room,
    writer: r.writer,
    name: r.name,
    seq: r.seq,
    back: r.back,
    links: r.links,
    kind: r.kind,
    at: r.at,
    body: r.body,
  });
}

export function recordSignBytes(r: UnsignedRecord): Uint8Array {
  return new TextEncoder().encode(recordSignString(r));
}

/** The record's hash: what `back`, `links`, deletes and votes name. */
export function recordHash(r: ChatRecord): string {
  return bytesToHex(sha256(new TextEncoder().encode(`${recordSignString(r)}\u0000${r.sig}`))).slice(0, HASH_HEX);
}

/** Where a record is filed in the room's map. */
export function recordKey(writer: string, seq: number): string {
  return `${writer}:${seq}`;
}

export function signRecord(r: UnsignedRecord, sign: (bytes: Uint8Array) => string): ChatRecord {
  return { ...r, sig: sign(recordSignBytes(r)) };
}

// ── Shape ───────────────────────────────────────────────────────────────────

function isStr(v: unknown, max: number): v is string {
  return typeof v === 'string' && v.length <= max;
}

/** The fields a body of each kind may have: nothing else is let in, so
 *  nothing unbounded rides inside a signed body. */
const BODY_KEYS: Record<ChatKind, readonly string[]> = {
  text: ['text'],
  topic: ['text'],
  card: ['card'],
  join: ['hint'],
  delete: ['target'],
  vote: ['target', 'vote'],
  mute: ['writer', 'on'],
};

/** The fields a record may have. */
const RECORD_KEYS: ReadonlySet<string> = new Set(['v', 'room', 'writer', 'name', 'seq', 'at', 'back', 'links', 'kind', 'body', 'sig']);

/** What is wrong with a card, for its sender, or null when it may go in a
 *  room: a plain object with a string `type`, at most CARD_MAX characters
 *  as JSON. */
export function cardProblem(card: unknown): string | null {
  if (!card || typeof card !== 'object' || Array.isArray(card) || typeof (card as { type?: unknown }).type !== 'string') {
    return 'THAT CARD CANNOT BE SENT.';
  }
  let size: number;
  try {
    size = canonicalJson(card).length;
  } catch {
    return 'THAT CARD CANNOT BE SENT.';
  }
  if (size > CARD_MAX) return `THAT CARD IS TOO BIG FOR A ROOM (${size.toLocaleString('en-US')} CHARACTERS, THE LIMIT IS ${CARD_MAX.toLocaleString('en-US')}).`;
  return null;
}

/** The body's shape for its kind. */
function bodyOk(kind: ChatKind, body: Record<string, unknown>): boolean {
  const allowed = BODY_KEYS[kind];
  for (const k of Object.keys(body)) if (!allowed.includes(k)) return false;
  switch (kind) {
    case 'text':
      return isStr(body.text, TEXT_MAX) && body.text.trim().length > 0;
    case 'topic':
      return isStr(body.text, TOPIC_MAX);
    case 'card':
      return cardProblem(body.card) === null;
    case 'join': {
      if (body.hint === undefined || body.hint === null) return true;
      try {
        return canonicalJson(body.hint).length <= HINT_MAX;
      } catch {
        return false;
      }
    }
    case 'delete':
      return typeof body.target === 'string' && HASH_RE.test(body.target);
    case 'vote':
      return typeof body.target === 'string' && HASH_RE.test(body.target) && (body.vote === 1 || body.vote === -1 || body.vote === 0);
    case 'mute':
      return isStr(body.writer, 200) && typeof body.on === 'boolean';
  }
}

/** A record's fields are the right kinds and sizes (the signature apart). */
export function recordShapeOk(raw: unknown): raw is ChatRecord {
  if (!raw || typeof raw !== 'object') return false;
  const r = raw as Record<string, unknown>;
  if (r.v !== 1) return false;
  for (const k of Object.keys(r)) if (!RECORD_KEYS.has(k)) return false;
  if (!isStr(r.room, 200) || !isStr(r.writer, 200) || !r.writer || !isStr(r.name, NAME_MAX) || !isStr(r.sig, 200)) return false;
  if (typeof r.seq !== 'number' || !Number.isSafeInteger(r.seq) || r.seq < 1) return false;
  if (typeof r.at !== 'number' || !Number.isFinite(r.at) || r.at < 0) return false;
  if (typeof r.back !== 'string' || (r.back !== '' && !HASH_RE.test(r.back))) return false;
  if (r.seq === 1 && r.back !== '') return false;
  if (!Array.isArray(r.links) || r.links.length > LINKS_MAX || !r.links.every((l) => typeof l === 'string' && HASH_RE.test(l))) return false;
  if (typeof r.kind !== 'string' || !KINDS.includes(r.kind as ChatKind)) return false;
  if (!r.body || typeof r.body !== 'object' || Array.isArray(r.body)) return false;
  return bodyOk(r.kind as ChatKind, r.body as Record<string, unknown>);
}

// ── Checking, once per record ────────────────────────────────────────────────

export type Verifier = (writer: string, bytes: Uint8Array, sig: string) => boolean;

/** Signatures already checked, by the record's hash (which covers the
 *  signature and everything signed). Bounded, oldest out. */
const verdicts = new Map<string, boolean>();
const VERDICTS_MAX = 20_000;

export function clearRecordVerdicts(): void {
  verdicts.clear();
}

interface Checked {
  key: string;
  rec: ChatRecord;
  hash: string;
}

/** Well formed, filed where it says, this room's, and signed by its writer. */
function checkEntry(key: string, raw: unknown, roomId: string, verify: Verifier): Checked | null {
  if (!recordShapeOk(raw)) return null;
  const rec = raw;
  if (rec.room !== roomId || key !== recordKey(rec.writer, rec.seq)) return null;
  let hash: string;
  try {
    hash = recordHash(rec);
  } catch {
    return null;
  }
  let ok = verdicts.get(hash);
  if (ok === undefined) {
    try {
      ok = verify(rec.writer, recordSignBytes(rec), rec.sig);
    } catch {
      ok = false;
    }
    verdicts.set(hash, ok);
    while (verdicts.size > VERDICTS_MAX) verdicts.delete(verdicts.keys().next().value as string);
  }
  return ok ? { key, rec, hash } : null;
}

// ── Order ───────────────────────────────────────────────────────────────────

function before(a: Checked, b: Checked): boolean {
  return a.rec.at !== b.rec.at ? a.rec.at < b.rec.at : a.hash < b.hash;
}

/** A small binary heap on `before`. */
class Ready {
  private items: Checked[] = [];
  get size(): number {
    return this.items.length;
  }
  push(c: Checked): void {
    const a = this.items;
    a.push(c);
    let i = a.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (!before(a[i]!, a[p]!)) break;
      [a[i], a[p]] = [a[p]!, a[i]!];
      i = p;
    }
  }
  pop(): Checked {
    const a = this.items;
    const top = a[0]!;
    const last = a.pop()!;
    if (a.length > 0) {
      a[0] = last;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1;
        const r = l + 1;
        let m = i;
        if (l < a.length && before(a[l]!, a[m]!)) m = l;
        if (r < a.length && before(a[r]!, a[m]!)) m = r;
        if (m === i) break;
        [a[i], a[m]] = [a[m]!, a[i]!];
        i = m;
      }
    }
    return top;
  }
}

/** Every record after what it links to and its own `back`; otherwise by
 *  time, then hash. Links to records not here are ignored. */
export function orderRecords<T extends { rec: ChatRecord; hash: string }>(list: readonly T[]): T[] {
  const byHash = new Map<string, Checked & T>();
  for (const c of list) byHash.set(c.hash, c as Checked & T);
  const waits = new Map<string, number>();
  const after = new Map<string, string[]>();
  for (const c of byHash.values()) {
    const deps = new Set(c.rec.links);
    if (c.rec.back) deps.add(c.rec.back);
    let n = 0;
    for (const d of deps) {
      if (d === c.hash || !byHash.has(d)) continue;
      n++;
      const list2 = after.get(d);
      if (list2) list2.push(c.hash);
      else after.set(d, [c.hash]);
    }
    waits.set(c.hash, n);
  }
  const ready = new Ready();
  for (const c of byHash.values()) if (waits.get(c.hash) === 0) ready.push(c);
  const out: T[] = [];
  while (ready.size > 0) {
    const c = ready.pop() as Checked & T;
    out.push(c);
    for (const h of after.get(c.hash) ?? []) {
      const left = (waits.get(h) ?? 0) - 1;
      waits.set(h, left);
      if (left === 0) ready.push(byHash.get(h)!);
    }
  }
  // A cycle needs a hash collision; anything left is put at the end in time
  // order rather than lost.
  if (out.length < byHash.size) {
    const done = new Set(out.map((c) => c.hash));
    const rest = [...byHash.values()].filter((c) => !done.has(c.hash)).sort((a, b) => (before(a, b) ? -1 : 1));
    out.push(...rest);
  }
  return out;
}

// ── Reading ─────────────────────────────────────────────────────────────────

/** One line on the screen. */
export interface ChatLine {
  hash: string;
  writer: string;
  name: string;
  at: number;
  kind: 'text' | 'card' | 'join';
  text: string;
  card: Record<string, unknown> | null;
  mine: boolean;
  up: number;
  down: number;
  /** This reader's own vote on it: 1, -1 or 0. */
  myVote: number;
  /** Folded by votes: shown as one line the reader can open. */
  folded: boolean;
}

export interface ChatView {
  lines: ChatLine[];
  topic: string;
  /** Writers the moderator muted for everyone. */
  muted: Set<string>;
  /** Map keys any member may clear: too old, beyond the window, not
   *  verifying, deleted, or a vote on something gone. */
  prune: string[];
  /** This reader's newest record (for seq and back), if any is here. */
  myHead: { seq: number; hash: string } | null;
  /** When this reader's newest message (text or card) that counts for the
   *  pace was written, shown or not (deleted, muted): the next one must be
   *  the room's pace after it, or every reader drops it. Null for none. */
  myLastMsgAt: number | null;
  /** Hashes of the newest records, for a new record's links. */
  newest: string[];
  /** The routes in other members' join records, newest first, one per
   *  writer: only from records that verify, are this room's and are filed
   *  where they say (what a private room's invite passes on). */
  joinHints: { writer: string; at: number; hint: unknown }[];
}

export interface ViewOptions {
  roomId: string;
  rules: RoomRules;
  me: string;
  now: number;
  /** Where this reader's view starts (when they joined), or 0 for all. */
  since: number;
  verify: Verifier;
  /** BLOCK: writers this reader never sees. */
  blocked?: (writer: string) => boolean;
}

/** Everything a reader sees in a room, from its map's entries.
 *
 *  Every record kept in the map counts against its writer's share, shown or
 *  not: a message sent too fast and a record dated a little ahead (waiting
 *  to be believed) included, so no key can leave more than the share behind.
 *  Beyond the share the oldest go; a record dated more than a day ahead goes
 *  at once. */
export function readRoom(entries: Iterable<[string, unknown]>, o: ViewOptions): ChatView {
  const prune: string[] = [];
  const good: Checked[] = [];
  const oldest = o.now - o.rules.windowMs;
  for (const [key, raw] of entries) {
    const c = checkEntry(key, raw, o.roomId, o.verify);
    if (!c) {
      prune.push(key);
      continue;
    }
    if (c.rec.at > o.now + FUTURE_DROP_MS || c.rec.at < oldest) {
      prune.push(key);
      continue;
    }
    good.push(c);
  }

  // Each writer's chain, their pace and their share.
  const byWriter = new Map<string, Checked[]>();
  for (const c of good) {
    const l = byWriter.get(c.rec.writer);
    if (l) l.push(c);
    else byWriter.set(c.rec.writer, [c]);
  }
  const kept: Checked[] = [];
  const joins = new Map<string, Checked>();
  let myHead: { seq: number; hash: string } | null = null;
  let myLastMsgAt: number | null = null;
  for (const [writer, list] of byWriter) {
    list.sort((a, b) => a.rec.seq - b.rec.seq);
    const bySeq = new Map(list.map((c) => [c.rec.seq, c]));
    let lastMsgAt = -Infinity;
    // Records in the chain, each marked whether a reader sees it now.
    const chained: { c: Checked; shown: boolean }[] = [];
    for (const c of list) {
      const prev = bySeq.get(c.rec.seq - 1);
      if (prev && c.rec.back !== prev.hash) {
        prune.push(c.key);
        continue;
      }
      if (c.rec.at > o.now + FUTURE_SLACK_MS) {
        chained.push({ c, shown: false }); // not believed yet: waits, counted
        continue;
      }
      if (c.rec.kind === 'text' || c.rec.kind === 'card') {
        if (c.rec.at < lastMsgAt + o.rules.paceMs) {
          chained.push({ c, shown: false }); // too fast: not shown, counted
          continue;
        }
        lastMsgAt = c.rec.at;
      }
      chained.push({ c, shown: true });
    }
    const over = Math.max(0, chained.length - o.rules.perWriter);
    for (const x of chained.slice(0, over)) prune.push(x.c.key);
    for (const x of chained.slice(over)) {
      if (!x.shown) continue;
      kept.push(x.c);
      if (x.c.rec.kind === 'join' && writer !== o.me) joins.set(writer, x.c);
    }
    if (writer === o.me) {
      if (list.length > 0) {
        const top = list[list.length - 1]!;
        myHead = { seq: top.rec.seq, hash: top.hash };
      }
      if (lastMsgAt > -Infinity) myLastMsgAt = lastMsgAt;
    }
  }
  const joinHints = [...joins.values()]
    .filter((c) => c.rec.body.hint != null && !o.blocked?.(c.rec.writer))
    .sort((a, b) => b.rec.at - a.rec.at)
    .map((c) => ({ writer: c.rec.writer, at: c.rec.at, hint: c.rec.body.hint }));

  const ordered = orderRecords(kept);

  // The window by count: the newest maxMessages messages stay.
  const msgs = ordered.filter((c) => c.rec.kind === 'text' || c.rec.kind === 'card');
  const dropped = new Set<string>();
  if (msgs.length > o.rules.maxMessages) {
    for (const c of msgs.slice(0, msgs.length - o.rules.maxMessages)) {
      dropped.add(c.hash);
      prune.push(c.key);
    }
  }
  const byHash = new Map(ordered.map((c) => [c.hash, c]));

  // Deletes, mutes, the topic and votes, in order.
  const deleted = new Set<string>();
  const muted = new Set<string>();
  let topic = '';
  const votes = new Map<string, Map<string, { seq: number; vote: number }>>();
  const mod = o.rules.moderator;
  for (const c of ordered) {
    const r = c.rec;
    if (r.kind === 'delete') {
      const target = byHash.get(r.body.target as string);
      if (!target) {
        // Its message may not have arrived yet: cleared only once old.
        if (r.at < o.now - ORPHAN_KEEP_MS) prune.push(c.key);
        continue;
      }
      if (target.rec.writer === r.writer || (mod !== null && r.writer === mod)) deleted.add(target.hash);
    } else if (r.kind === 'mute') {
      if (mod !== null && r.writer === mod && r.body.writer !== mod) {
        if (r.body.on) muted.add(r.body.writer as string);
        else muted.delete(r.body.writer as string);
      }
    } else if (r.kind === 'topic') {
      if (o.rules.topic === 'anyone' || (o.rules.topic === 'moderator' && mod !== null && r.writer === mod)) topic = r.body.text as string;
    } else if (r.kind === 'vote') {
      const target = byHash.get(r.body.target as string);
      if (!o.rules.votes || dropped.has(r.body.target as string) || (!target && r.at < o.now - ORPHAN_KEEP_MS)) {
        prune.push(c.key);
        continue;
      }
      if (!target) continue;
      if (target.rec.writer === r.writer) continue;
      let per = votes.get(target.hash);
      if (!per) votes.set(target.hash, (per = new Map()));
      const had = per.get(r.writer);
      if (!had || had.seq < r.seq) per.set(r.writer, { seq: r.seq, vote: r.body.vote as number });
    }
  }
  for (const h of deleted) {
    const t = byHash.get(h);
    if (t) prune.push(t.key);
  }

  const lines: ChatLine[] = [];
  for (const c of ordered) {
    const r = c.rec;
    if (r.kind !== 'text' && r.kind !== 'card' && r.kind !== 'join') continue;
    if (r.kind === 'join' && !o.rules.joinLines) continue;
    if (dropped.has(c.hash) || deleted.has(c.hash)) continue;
    if (r.at < o.since && r.writer !== o.me) continue;
    if (muted.has(r.writer) || o.blocked?.(r.writer)) continue;
    let up = 0;
    let down = 0;
    let myVote = 0;
    for (const [voter, v] of votes.get(c.hash) ?? []) {
      if (o.blocked?.(voter)) continue;
      if (v.vote > 0) up++;
      else if (v.vote < 0) down++;
      if (voter === o.me) myVote = v.vote;
    }
    lines.push({
      hash: c.hash,
      writer: r.writer,
      name: r.name,
      at: r.at,
      kind: r.kind,
      text: r.kind === 'join' ? '' : typeof r.body.text === 'string' ? r.body.text : '',
      card: r.kind === 'card' ? (r.body.card as Record<string, unknown>) : null,
      mine: r.writer === o.me,
      up,
      down,
      myVote,
      folded: o.rules.votes && down - up >= VOTE_FOLD_AT,
    });
  }

  const newest = ordered.slice(-LINKS_MAX).map((c) => c.hash).reverse();
  return { lines, topic, muted, prune: [...new Set(prune)], myHead, myLastMsgAt, newest, joinHints };
}

/** The record a writer adds next, unsigned. */
export function nextRecord(
  o: { roomId: string; me: string; name: string; now: number },
  head: { seq: number; hash: string } | null,
  newest: readonly string[],
  kind: ChatKind,
  body: Record<string, unknown>,
): UnsignedRecord {
  const seq = (head?.seq ?? 0) + 1;
  return {
    v: 1,
    room: o.roomId,
    writer: o.me,
    name: o.name.slice(0, NAME_MAX),
    seq,
    back: seq === 1 ? '' : (head?.hash ?? ''),
    links: newest.filter((h) => h !== head?.hash).slice(0, LINKS_MAX),
    kind,
    at: Math.floor(o.now),
    body,
  };
}
