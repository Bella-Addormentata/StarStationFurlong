/**
 * 🔑🏠 A player's backup (#79): the one text the phone's CONTACTS ▸ Backup
 * copies and the title's LOAD FROM BACKUP reads.
 *
 * The recovery key brings back who a player is (keypair.ts) and nothing else:
 * a new computer knows none of their rooms, so they started at the welcome
 * room under a new name. The backup is the key with the rest behind it: the
 * name, the fox, and the way home (the home room's key and the computers that
 * keep the room), or for a player with no home the way to where they were.
 *
 *     <key, 43 characters>.<its check, 4>.<the rest, base64url JSON>.<check, 8>
 *
 *  - The first 43 characters are the recovery key, as before. A key saved
 *    before backups existed still reads, and a game from before them refuses
 *    the longer text and changes nothing.
 *  - The first 48 are the key and a check of it, which is enough on paper to
 *    be that player again. Any 32 bytes are some player's key, so a mistyped
 *    one is refused, and not loaded as somebody else.
 *  - The last check covers everything. A text that was cut short or mistyped
 *    is refused, and the first 48 characters are named as good alone only
 *    where they are.
 *  - Whoever holds the text is the player, exactly as with the key. The pass
 *    in it opens one room of theirs.
 *
 * Text in, values out: nothing here stores, dials or reads a clock. What it
 * reads was pasted by hand, so every value is checked before it is returned.
 */
import { sha512 } from '@noble/hashes/sha512';
import { lookFromArray, lookToArray, type FoxLook } from './foxLook';
import { previewRecoveryKey } from './keypair';
import type { RoomBootstrap, RoomMemberHint } from './network/protocol';
import { cardsForPass, collectMemberHints, latin1Json, mergeMemberHints, withPassRoutes } from './network/roomCap';

/** The way into a room, without what only the computer that wrote it can use
 *  (its own node's address and certificate): any computer reads it as a pass
 *  and goes through its own node. */
export type HomePass = Pick<RoomBootstrap, 'roomId' | 'memberHints'> & { v: 2; roomKeyB64: string };

export interface BackupHome {
  pass: HomePass;
  /** The room's name; '' while it has none of its own. */
  name: string;
  /** The tank the player wakes up in, when they picked one there. */
  vat?: string;
}

/** The room the player was in when they made the backup. */
export interface BackupLast {
  /** When, in ms. */
  at: number;
  pass: HomePass;
  /** The room's name; '' while it has none of its own. */
  name: string;
}

/** What a backup carries beside the key. */
export interface PlayerBackup {
  name?: string;
  look?: FoxLook;
  outfit?: string;
  home?: BackupHome;
  /** Of a player without a home. One with a home finds a newer note there
   *  (lastRoomKeeper.ts). */
  last?: BackupLast;
}

/** A backup that was read: the key, and whose it is. `extras` is null for a
 *  recovery key alone. */
export interface LoadedBackup {
  key: string;
  who: { pub: string; fingerprint: string };
  extras: PlayerBackup | null;
}

export type BackupRead =
  | ({ ok: true } & LoadedBackup)
  /** `key`: this is no backup and no key. `broken`: the key in it is mistyped,
   *  or may be. `cut`: its key is whole, and part of the rest is missing or
   *  mistyped. */
  | { ok: false; why: 'key' | 'broken' | 'cut' };

/** How many computers that keep the home ride in a backup. Each adds about
 *  300 characters; any one of them that is on is enough. */
export const BACKUP_HOLDERS = 6;
const MAX_RELAYS = 2;
const MAX_ADDRESSES = 4;
/** Longer than any backup this file writes: a paste past it is not one. */
const MAX_TEXT = 32_768;

/** What mail programs, chats and line wraps put into a long text. */
const STRAY = /[\s\u200b-\u200d\u2060\ufeff]+/g;

function toB64Url(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function keyCheck(key: string): string {
  return toB64Url(sha512(new TextEncoder().encode(`ssf-backup:v1:key\n${key}`)).slice(0, 3));
}

function check(key: string, rest: string): string {
  return toB64Url(sha512(new TextEncoder().encode(`ssf-backup:v1\n${key}\n${rest}`)).slice(0, 6));
}

/** One short line of text, or undefined. */
function line(raw: unknown, max: number): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const text = raw.replace(/\s+/g, ' ').trim().slice(0, max);
  return text || undefined;
}

/** A room's pass cut down to what brings a new computer in: the key, and the
 *  computers that keep the room, the pass's own first. The first one's contact
 *  card rides along (a node behind a changed address is found by it); the
 *  others' would double the text. Null for a pass with no room key: this
 *  computer would have to invent one, and that opens another room. */
export function homePass(boot: RoomBootstrap): HomePass | null {
  if (!boot.roomId || !boot.roomKeyB64) return null;
  const hints = mergeMemberHints(collectMemberHints(boot))
    .slice(0, BACKUP_HOLDERS)
    .map((hint, i): RoomMemberHint => ({
      irohNodeId: hint.irohNodeId,
      ...(hint.irohRelayUrls ? { irohRelayUrls: hint.irohRelayUrls.slice(0, MAX_RELAYS) } : {}),
      ...(hint.irohDirectAddrs ? { irohDirectAddrs: hint.irohDirectAddrs.slice(0, MAX_ADDRESSES) } : {}),
      ...(i === 0 && hint.nodeCard ? { nodeCard: hint.nodeCard } : {}),
    }));
  return { v: 2, roomId: boot.roomId, roomKeyB64: boot.roomKeyB64, ...(hints.length ? { memberHints: hints } : {}) };
}

/** Whose contact cards may be in a pass to the home, as things stand now. */
export interface HomeCards {
  /** The room is known to be public: nobody's. */
  publicRoom: boolean;
  /** The room's Share Card, for this computer's own. */
  shareOwnCard: boolean;
  selfNodeId: string | null | undefined;
}

/** The pass a backup carries: `fresh`, as this computer would hand it out now,
 *  with the computers that the pass on file, `held`, names beside. The cards
 *  of both go by `cards`: the one on file can be from before the room's Share
 *  Card was turned off. Null without a pass. */
export function backupPass(fresh: RoomBootstrap | null, held: RoomBootstrap | null, cards: HomeCards): HomePass | null {
  const boot = fresh && held ? withPassRoutes(fresh, held) : (fresh ?? held);
  if (!boot) return null;
  const { publicRoom, shareOwnCard, selfNodeId } = cards;
  return homePass({ ...boot, memberHints: cardsForPass(collectMemberHints(boot), publicRoom, shareOwnCard, selfNodeId) });
}

/** A pass out of a backup as the seed every pass box of the game reads. */
export function homeSeed(pass: HomePass): string {
  return btoa(latin1Json(pass));
}

/** The backup's text. `key` is `exportRecoveryKey()`. */
export function writeBackup(key: string, extras: PlayerBackup): string {
  const { name, look, outfit, home, last } = extras;
  const json = latin1Json({
    v: 1,
    ...(name ? { name } : {}),
    ...(look ? { look: lookToArray(look) } : {}),
    ...(outfit ? { outfit } : {}),
    ...(home ? { home: { name: home.name, ...(home.vat ? { vat: home.vat } : {}), pass: home.pass } } : {}),
    ...(last ? { last: { at: last.at, name: last.name, pass: last.pass } } : {}),
  });
  const rest = toB64Url(new TextEncoder().encode(json));
  return `${key}.${keyCheck(key)}.${rest}.${check(key, rest)}`;
}

/** A pass and its room's name, as something written down has them; null for
 *  what is none. */
function readPass(raw: { name?: unknown; pass?: unknown }): { pass: HomePass; name: string } | null {
  if (!raw.pass || typeof raw.pass !== 'object') return null;
  const { roomId, roomKeyB64, memberHints } = raw.pass as Record<string, unknown>;
  const id = line(roomId, 128);
  const roomKey = line(roomKeyB64, 128);
  if (!id || !roomKey) return null;
  const pass = homePass({
    roomId: id,
    roomKeyB64: roomKey,
    wtUrl: '',
    certHashesB64: [],
    // collectMemberHints checks each one, its card's signature too.
    memberHints: Array.isArray(memberHints) ? memberHints : [],
  });
  return pass && { pass, name: line(raw.name, 48) ?? '' };
}

function readHome(raw: unknown): BackupHome | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const home = readPass(raw);
  const tank = line((raw as { vat?: unknown }).vat, 64);
  return home ? { ...home, ...(tank ? { vat: tank } : {}) } : undefined;
}

/** A room and when the player was in it, as something written down has them. */
export function readLast(raw: unknown): BackupLast | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const { at } = raw as { at?: unknown };
  const way = readPass(raw);
  return way && Number.isSafeInteger(at) && (at as number) > 0 ? { at: at as number, ...way } : undefined;
}

/** Read a pasted backup or recovery key. Changes and stores nothing. */
export function readBackup(text: string): BackupRead {
  const clean = text.replace(STRAY, '');
  if (!clean || clean.length > MAX_TEXT) return { ok: false, why: 'key' };
  const [key, keyTag, rest, tag, ...more] = clean.split('.');
  const who = previewRecoveryKey(key);
  if (!who) return { ok: false, why: 'key' };
  if (keyTag !== undefined && keyTag !== keyCheck(key)) return { ok: false, why: 'broken' };
  // The key alone, or with its check behind it.
  if (rest === undefined) return { ok: true, key, who, extras: null };
  if (more.length > 0 || !tag || tag !== check(key, rest)) return { ok: false, why: 'cut' };
  try {
    const bytes = Uint8Array.from(atob(rest.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
    const raw = JSON.parse(new TextDecoder().decode(bytes)) as Record<string, unknown>;
    const name = line(raw.name, 24);
    const outfit = line(raw.outfit, 64);
    const home = readHome(raw.home);
    const last = readLast(raw.last);
    return {
      ok: true,
      key,
      who,
      extras: {
        ...(name ? { name } : {}),
        ...(Array.isArray(raw.look) ? { look: lookFromArray(raw.look as number[]) } : {}),
        ...(outfit ? { outfit } : {}),
        ...(home ? { home } : {}),
        ...(last ? { last } : {}),
      },
    };
  } catch {
    return { ok: false, why: 'cut' };
  }
}

/** Why a pasted text was not loaded, and what to do about it. */
export function backupProblem(why: 'key' | 'broken' | 'cut'): string {
  if (why === 'key') return 'That is not a backup and not a recovery key. Check it and paste it again.';
  return why === 'broken'
    ? 'The key in that text was mistyped or cut short, and would load somebody else. Copy the whole ' +
        'text again, or check its first 48 characters.'
    : 'Part of that backup is missing or was changed. Paste the whole text again, or only its first ' +
        '48 characters: they load the player, but not the way home.';
}

/** Whose backup it is, for the question before it is loaded. `start` names the
 *  room a player with no home in it starts in; null where they stay. */
export function backupInWords({ who, extras }: LoadedBackup, start: string | null): string {
  const player = extras?.name ? `This is ${extras.name}, 🔑 ${who.fingerprint}` : `This is player 🔑 ${who.fingerprint}`;
  const { home, last } = extras ?? {};
  if (home) return `${player}. ${home.name ? `Home: ${home.name}.` : 'The way home is in it.'}`;
  if (last) return `${player}. No home is in it, so you start where you were last${last.name ? `, at ${last.name}` : ''}.`;
  return start ? `${player}. No home is in it, so you start at ${start}.` : `${player}.`;
}

/** The same question for a backup of the player who is here already. */
export function ownBackupInWords(read: LoadedBackup): string {
  const what = read.extras?.home ? 'your name, your fox and your home' : 'your name and your fox';
  return `${backupInWords(read, null)} It is your own backup. Loading it sets ${what} on this computer to the ones in it.`;
}
