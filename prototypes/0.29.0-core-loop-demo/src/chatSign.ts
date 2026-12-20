/**
 * ✍️ Signed chat lines (chat rooms plan, slice 1; step S0 of PR 200's
 * module-chat plan).
 *
 * A module's own chat is the Yjs array 'chat' in its room doc. Until now a
 * line said who wrote it in plain fields anyone could fill in. Now each line
 * a game writes also carries the writer's identity key, the time and an
 * Ed25519 signature over the room, the key, the name, the time, the text and
 * any card riding with it (a flight plan, a chat room invite). Both places a
 * line is read (the phone's chat log and the bubbles over heads) check it:
 *
 *  - signed:   the signature holds; the name shown is the signed one.
 *  - unsigned: a line from an older game, shown as before with a mark.
 *  - bad:      a signature that does not hold, or a key with no signature.
 *              Dropped, never shown.
 *
 * `canonicalJson` is shared with the chat rooms' records (chatLog.ts): one
 * spelling for any JSON value, keys sorted, so a signature covers exactly
 * one string.
 */

import { getIdentityPub, signIdentity, verifyIdentityStrict } from './keypair';

/** One spelling of a JSON value: object keys sorted at every depth, no
 *  undefined members, finite numbers only (anything else throws). */
export function canonicalJson(value: unknown): string {
  if (value === null) return 'null';
  switch (typeof value) {
    case 'string':
      return JSON.stringify(value);
    case 'boolean':
      return value ? 'true' : 'false';
    case 'number':
      if (!Number.isFinite(value)) throw new TypeError('canonicalJson: number is not finite');
      return JSON.stringify(value);
    case 'object': {
      if (Array.isArray(value)) return `[${value.map((v) => canonicalJson(v === undefined ? null : v)).join(',')}]`;
      const obj = value as Record<string, unknown>;
      const keys = Object.keys(obj).filter((k) => obj[k] !== undefined).sort();
      return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(obj[k])}`).join(',')}}`;
    }
    default:
      throw new TypeError(`canonicalJson: cannot spell a ${typeof value}`);
  }
}

/** The signed fields a room chat line adds. */
export interface RoomChatSig {
  /** The writer's identity key (base64url Ed25519). */
  key: string;
  /** When it was written, ms since 1970. */
  ts: number;
  sig: string;
}

/** What a line says, as far as the signature covers it. */
export interface RoomChatContent {
  authorName: string;
  text: string;
  plan?: unknown;
  invite?: unknown;
}

const LINE_TAG = 'ssf-room-chat:v1';

function lineBytes(roomId: string, key: string, ts: number, c: RoomChatContent): string {
  return canonicalJson({
    k: LINE_TAG,
    room: roomId,
    key,
    ts,
    name: c.authorName,
    text: c.text,
    plan: c.plan ?? null,
    invite: c.invite ?? null,
  });
}

/** The key, time and signature to put on a line this game writes into
 *  `roomId`'s chat. */
export function signRoomChatLine(roomId: string, c: RoomChatContent, now = Date.now()): RoomChatSig {
  const key = getIdentityPub();
  const ts = Math.floor(now);
  const sig = signIdentity(new TextEncoder().encode(lineBytes(roomId, key, ts, c)));
  return { key, ts, sig };
}

export type RoomChatCheck = 'signed' | 'unsigned' | 'bad';

/** Checked lines, by what was signed and the signature: a line is checked
 *  once, however often the log is drawn. Bounded, oldest out. */
const checked = new Map<string, boolean>();
const CHECKED_MAX = 2_000;

/** Judge one line read out of `roomId`'s chat array. */
export function checkRoomChatLine(roomId: string, line: unknown): RoomChatCheck {
  if (!line || typeof line !== 'object') return 'bad';
  const l = line as Record<string, unknown>;
  if (l.key === undefined && l.sig === undefined) return 'unsigned';
  if (
    typeof l.key !== 'string' || typeof l.sig !== 'string' || typeof l.ts !== 'number' || !Number.isFinite(l.ts) ||
    typeof l.authorName !== 'string' || typeof l.text !== 'string'
  ) return 'bad';
  let bytes: string;
  try {
    bytes = lineBytes(roomId, l.key, l.ts, { authorName: l.authorName, text: l.text, plan: l.plan, invite: l.invite });
  } catch {
    return 'bad';
  }
  const memo = `${bytes}\u0000${l.sig}`;
  let ok = checked.get(memo);
  if (ok === undefined) {
    ok = verifyIdentityStrict(l.key, new TextEncoder().encode(bytes), l.sig);
    checked.set(memo, ok);
    while (checked.size > CHECKED_MAX) checked.delete(checked.keys().next().value as string);
  }
  return ok ? 'signed' : 'bad';
}

/** Whether a line was written by this game's own identity. A signed line
 *  answers by its key; an older line by the player id it carries. */
export function isOwnRoomChatLine(line: Record<string, unknown>, check: RoomChatCheck, playerId: string): boolean {
  if (check === 'signed') return line.key === getIdentityPub();
  return typeof line.authorId === 'string' ? line.authorId === playerId : line.authorName === 'Local-Clone';
}
