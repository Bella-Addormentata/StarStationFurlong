/**
 * 🔏 Notes that only the player's own computers can open, and the way they lie
 * on the DHT. What they say is in lastRoomNote.ts (where the player was last),
 * myModules.ts (the modules that are theirs) and myThings.ts (their contacts,
 * keys and offers).
 *
 * What seals a note is worked out from the player's own key (keypair.ts
 * identitySecret), so each computer they play on has it and nobody else does.
 * Each kind of note has secrets of its own, and each place it lies in too: a
 * note copied to another place opens nothing there.
 *
 * On the BitTorrent Mainline DHT a note lies under a key that names no player
 * and is another one every hour, so the DHT's nodes cannot follow anyone from
 * day to day. This computer's node passes it on without being able to read it
 * (ssf-p2p-node/src/dht_note.rs). The DHT keeps an item for about two hours
 * after it was last written.
 */
import * as ed from '@noble/ed25519';
import { hmac } from '@noble/hashes/hmac';
import { sha512 } from '@noble/hashes/sha512';
import { identitySecret } from './keypair';

/** An item as the node takes and gives it (dht_note.rs `WireNote`): the key it
 *  lies under and its signature in hex, the sealed value in base64. */
export interface DhtNote {
  k: string;
  seq: number;
  sig: string;
  v: string;
}

/** A sealed value's length on the DHT, always the same: one of its nodes may
 *  refuse a value over 996 bytes. */
export const DHT_SEALED = 992;
/** …and in base64. */
const DHT_TEXT = 4 * Math.ceil(DHT_SEALED / 3);
const IV = 12;
/** What a seal adds to a text: the IV and AES-GCM's own 16 bytes. */
export const SEAL_ADDS = IV + 16;

const HOUR_MS = 3_600_000;
/** Two computers' clocks may be this far apart around the turn of an hour. */
const CLOCK_SLACK_MS = 600_000;

const text = new TextEncoder();
const bs = (bytes: Uint8Array): BufferSource => bytes as Uint8Array<ArrayBuffer>;

export const b64 = (bytes: Uint8Array): string => {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
};
const hex = (bytes: Uint8Array): string => ed.etc.bytesToHex(bytes);

export function hourOf(ms: number): number {
  return Math.floor(ms / HOUR_MS);
}

/** The hours a note that still lies on the DHT can be from, the newest first. */
export function hoursToRead(now: number): number[] {
  const hour = hourOf(now);
  return [...(hourOf(now + CLOCK_SLACK_MS) > hour ? [hour + 1] : []), hour, hour - 1, hour - 2];
}

/** The moment a new note gets: now, and after every note this computer knows
 *  of, so that one from a computer whose clock runs fast does not stand above
 *  all that comes later. */
export function momentAfter(now: number, known: number): number {
  return Math.max(Math.floor(now), known + 1);
}

/** One kind of note, with secrets of its own. */
export interface NoteKind {
  /** Seal `written`, filled up to `length` bytes, seal included. */
  seal(place: string, written: Uint8Array, length: number): Promise<Uint8Array>;
  /** What a sealed text says: the seal shows that the player wrote it. Null for
   *  anything else. */
  open(place: string, sealed: string): Promise<unknown>;
  /** The key it lies under on the DHT, in hex. */
  dhtKey(place: string): string;
  /** The item that leaves `written` there, sealed. It is the player's who asks:
   *  another one may be on this computer once it is done. */
  dhtItem(place: string, seq: number, written: Uint8Array): Promise<DhtNote>;
  /** A name for `what` that only this player's computers can tell is theirs. */
  tag(what: string): string;
}

/** `name` keeps its secrets apart from every other kind's, `about` is what its
 *  seals say they are. A sealed text over `longest` characters is none of them:
 *  whoever is in a room can leave one of any length there. */
export function noteKind(name: string, about: string, longest = DHT_TEXT): NoteKind {
  const additionalData = bs(text.encode(about));
  const sealKey = (place: string): Uint8Array => identitySecret(`${name}:seal:${place}`);
  /** The DHT finds an item by the key it is signed with. */
  const signKey = (place: string): Uint8Array => identitySecret(`${name}:sign:${place}`);
  const cipher = async (use: 'encrypt' | 'decrypt', place: string, iv: Uint8Array, bytes: Uint8Array): Promise<Uint8Array> => {
    const key = await crypto.subtle.importKey('raw', bs(sealKey(place)), 'AES-GCM', false, [use]);
    return new Uint8Array(await crypto.subtle[use]({ name: 'AES-GCM', iv: bs(iv), additionalData }, key, bs(bytes)));
  };
  return {
    async seal(place, written, length) {
      const plain = new Uint8Array(length - SEAL_ADDS).fill(0x20); // JSON may end on spaces
      plain.set(written);
      // Another text has another IV, with no need to count or to remember any.
      const iv = hmac(sha512, sealKey(place), plain).slice(0, IV);
      return ed.etc.concatBytes(iv, await cipher('encrypt', place, iv, plain));
    },
    async open(place, sealed) {
      if (sealed.length > longest) return null;
      try {
        const value = Uint8Array.from(atob(sealed), (c) => c.charCodeAt(0));
        const plain = await cipher('decrypt', place, value.subarray(0, IV), value.subarray(IV));
        return JSON.parse(new TextDecoder().decode(plain)) as unknown;
      } catch {
        return null;
      }
    },
    dhtKey: (place) => hex(ed.getPublicKey(signKey(place))),
    async dhtItem(place, seq, written) {
      const key = signKey(place);
      const sealed = await this.seal(place, written, DHT_SEALED);
      const signed = ed.etc.concatBytes(text.encode(`3:seqi${seq}e1:v${sealed.length}:`), sealed); // BEP 44
      return { k: hex(ed.getPublicKey(key)), seq, sig: hex(ed.sign(signed, key)), v: b64(sealed) };
    },
    tag: (what) => hex(identitySecret(`${name}:tag:${what}`).slice(0, 8)),
  };
}

// ── In a room's doc ─────────────────────────────────────────────────────────

/** A sealed note as a room keeps it. The day it was written is all that anybody
 *  can read. */
export interface RoomNote {
  day: number;
  sealed: string;
}

export const dayOf = (ms: number): number => Math.floor(ms / (24 * HOUR_MS));

export function roomNote(raw: unknown): RoomNote | null {
  const { day, sealed } = (raw ?? {}) as Partial<RoomNote>;
  return typeof day === 'number' && typeof sealed === 'string' ? { day, sealed } : null;
}

// ── The two requests to this computer's node (dht_note.rs) ──────────────────

/** Longer than the node itself waits for the DHT to answer… */
const READ_MS = 20_000;
/** …and to store an item. */
const WRITE_MS = 90_000;

export interface DhtRead {
  /** The versions of an item that came in. */
  items: DhtNote[];
  /** The DHT answered to the end: it holds no others. */
  whole: boolean;
}

/** The item under `key`. Nothing, and not the whole of it, where the node or the
 *  DHT does not answer. */
export async function readDhtItems(origin: string, key: string): Promise<DhtRead> {
  try {
    const res = await fetch(`${origin}/api/dht/note?k=${key}`, { redirect: 'error', signal: AbortSignal.timeout(READ_MS) });
    const { notes, done } = (await res.json()) as { notes?: unknown; done?: unknown };
    const items = (Array.isArray(notes) ? notes : []).map((item: Partial<DhtNote> | null) => ({
      k: key, seq: Number(item?.seq) || 0, sig: String(item?.sig), v: String(item?.v),
    }));
    return { items, whole: done === true };
  } catch {
    return { items: [], whole: false };
  }
}

/** What became of an item that was to be left there. `refused`: the DHT's nodes
 *  hold a later one, or another than it was to take the place of. `lost`: it did
 *  not get there. */
export type DhtWrite = 'stored' | 'refused' | 'lost';

/** Leave an item there, in place of any earlier one; with `over`, only in place of
 *  the one of that version, or where there is none (BEP 44 `cas`). */
export async function writeDhtItem(origin: string, item: DhtNote, over?: number): Promise<DhtWrite> {
  const body = JSON.stringify({ ...item, cas: over });
  const { status } = await fetch(`${origin}/api/dht/note`, { method: 'POST', body, redirect: 'error', signal: AbortSignal.timeout(WRITE_MS) });
  return status === 200 ? 'stored' : status === 409 ? 'refused' : 'lost';
}
