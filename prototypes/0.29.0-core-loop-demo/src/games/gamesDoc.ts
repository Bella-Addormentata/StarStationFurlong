/**
 * `games` map binding — the Yjs seam for issue #45's game tables.
 *
 * The room doc carries a `games` Y.Map keyed by game-table furniture item id;
 * each value is a plain-JSON CheckersState (no nested Y types — the same
 * contract as the `players` map, see main.ts PlayerEntry). Every state
 * transition is a whole-value transacted set: Yjs last-writer-wins per key
 * resolves races (two simultaneous seat claims collapse to one winner; moves
 * are already serialized by the turn gate).
 *
 * REBIND PER JOIN (T0 seam): leaveRoom() destroys the Y.Doc, so main.ts's
 * joinRoomAtEpoch calls bindGamesDoc(sync.doc) beside the players/roomInfo/
 * chat bindings — the observer attaches to the FRESH doc and every subscriber
 * (mounted game UIs, the in-world board mirror in world.ts) re-renders from
 * it. This module keeps the subscriber set OUTSIDE the doc so the seam
 * survives the swap.
 *
 * OFFLINE FALLBACK: when no room doc is bound (node down, networking failed)
 * the first read/write lazily binds a page-local Y.Doc. Same code path, same
 * transactions — just nobody to sync with; a later real join rebinds and the
 * local practice game is discarded with its doc (documented v1 semantics).
 */

import * as Y from 'yjs';
import { initialState, legalMoves, applyMove, chooseBotMove, isCheckersState } from './checkers';
import type { CheckersState } from './checkers';
import { isChessState } from './chess';
import type { ChessState } from './chess';
import { isAirHockeyState } from './airHockey';
import type { AirHockeyState } from './airHockey';
import { isAlligatorsState } from './alligators';
import type { AlligatorsState } from './alligators';
import type { RoomOwnerKey } from '../treasuryView';
import { deedOwnerIn, plainOwnerKey } from '../roomDeedDoc';
import { isArcadeMatch, isArcadeSnapshot, snapshotKey } from './arcade';
import type { ArcadeMatch, ArcadeSnapshot } from './arcade';
import {
  NATIVE_MAX_SEATS, isNativeMatch, isNativeSeat, isNativeSnapshot, nativeSeatKey, nativeSnapshotKey,
} from './nativeArcade';
import type { NativeMatch, NativeSeat, NativeSnapshot } from './nativeArcade';

/** A table hosts ONE game at a time. Chess states carry `kind: 'chess'`,
 *  air hockey `kind: 'airhockey'` (#115) and insatiable alligators
 *  `kind: 'alligators'` (#185) — each its own furniture, same map;
 *  legacy checkers states are kind-less (isCheckersState identifies them) —
 *  the additive discriminator keeps every pre-chess doc entry working. */
export type TableGame =
  | { kind: 'checkers'; state: CheckersState }
  | { kind: 'chess'; state: ChessState }
  | { kind: 'airhockey'; state: AirHockeyState }
  | { kind: 'alligators'; state: AlligatorsState };

let boundDoc: Y.Doc | null = null;
/** The bound room's id ('' for a page-local doc): its deed is signed for it. */
let boundRoomId = '';
let gamesMap: Y.Map<unknown> | null = null;
const listeners = new Set<() => void>();
/** readArcadeMatches' answer until the games map next changes: a host
 *  checks it every frame, and the map holds every table's game. */
let arcadeMatches: ReadonlyMap<string, ArcadeMatch> | null = null;

function notify(): void {
  // Copy: a listener may unsubscribe (or mount a new UI) mid-notify.
  // Isolate: this runs inside Yjs's observe callback — one throwing render
  // must not kill the remaining listeners or Yjs's transaction cleanup.
  for (const listener of [...listeners]) {
    try {
      listener();
    } catch (err) {
      console.error('[games] listener threw during doc notify:', err);
    }
  }
}

/** True while the bound doc is usable (leaveRoom destroys the previous doc). */
function docAlive(): boolean {
  return boundDoc !== null
    && (boundDoc as { isDestroyed?: boolean }).isDestroyed !== true;
}

/**
 * Bind (or re-bind) the games map to a room doc. Called from main.ts
 * joinRoomAtEpoch in the no-awaits zone; also self-called with a local doc as
 * the offline fallback. Observers on the PREVIOUS doc died with it
 * (doc.destroy() in leaveRoom) — nothing to detach here.
 */
export function bindGamesDoc(doc: Y.Doc, roomId = ''): void {
  boundDoc = doc;
  boundRoomId = roomId;
  gamesMap = doc.getMap('games');
  arcadeMatches = null;
  gamesMap.observe(() => {
    arcadeMatches = null;
    notify();
  });
  notify(); // repaint subscribers from the fresh doc (mirror of rebuildChatLog)
}

/** The bound games map, lazily falling back to a page-local doc (see header). */
function ensureMap(): Y.Map<unknown> {
  if (!docAlive() || !gamesMap) bindGamesDoc(new Y.Doc());
  return gamesMap!;
}

/**
 * Subscribe to games-map changes (any table, any rebind). Returns the
 * unsubscribe. Subscribers re-read via readGame — events carry no payload on
 * purpose, since a rebind swaps the whole map identity.
 */
export function subscribeGames(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Current state for one table, or null (no game yet / malformed peer write). */
export function readGame(tableId: string): CheckersState | null {
  const value = ensureMap().get(tableId);
  return isCheckersState(value) ? value : null;
}

/** Kind-discriminated read: whichever game currently lives on the table.
 *  Chess carries `kind: 'chess'`; kind-less entries are legacy checkers. */
export function readTable(tableId: string): TableGame | null {
  const value = ensureMap().get(tableId);
  if (isAirHockeyState(value)) return { kind: 'airhockey', state: value };
  if (isAlligatorsState(value)) return { kind: 'alligators', state: value };
  if (isChessState(value)) return { kind: 'chess', state: value };
  if (isCheckersState(value)) return { kind: 'checkers', state: value };
  return null;
}

/** Air-hockey read for one table (#115) — null for other/absent games. */
export function readAirHockey(tableId: string): AirHockeyState | null {
  const value = ensureMap().get(tableId);
  return isAirHockeyState(value) ? value : null;
}

/** Insatiable-alligators read for one table (#185) — null for other/absent games. */
export function readAlligators(tableId: string): AlligatorsState | null {
  const value = ensureMap().get(tableId);
  return isAlligatorsState(value) ? value : null;
}

/** Transacted whole-value write of one table's state (LWW per table key). */
export function writeGame(
  tableId: string,
  state: CheckersState | ChessState | AirHockeyState | AlligatorsState,
): void {
  const map = ensureMap();
  boundDoc!.transact(() => {
    map.set(tableId, state);
  });
}

/** 🕹️ The shared game on an arcade cabinet, or null (none, or malformed). */
export function readArcade(cabinetId: string): ArcadeMatch | null {
  const value = ensureMap().get(cabinetId);
  return isArcadeMatch(value) ? value : null;
}

/** 🕹️ Every cabinet's shared game in the room, by cabinet id. */
export function readArcadeMatches(): ReadonlyMap<string, ArcadeMatch> {
  const map = ensureMap();
  if (arcadeMatches) return arcadeMatches;
  const out = new Map<string, ArcadeMatch>();
  map.forEach((value, key) => {
    if (isArcadeMatch(value)) out.set(key, value);
  });
  arcadeMatches = out;
  return out;
}

/** 🕹️ Start, change or (null) end a cabinet's shared game. Ending also
 *  drops its save state, which is no use to anyone after the match. */
export function writeArcade(cabinetId: string, match: ArcadeMatch | null): void {
  const map = ensureMap();
  boundDoc!.transact(() => {
    if (match) {
      map.set(cabinetId, match);
    } else {
      map.delete(cabinetId);
      map.delete(snapshotKey(cabinetId));
    }
  });
}

/** 🕹️ The cabinet's latest save state for late copies, or null. */
export function readArcadeSnapshot(cabinetId: string): ArcadeSnapshot | null {
  const value = ensureMap().get(snapshotKey(cabinetId));
  return isArcadeSnapshot(value) ? value : null;
}

export function writeArcadeSnapshot(cabinetId: string, snapshot: ArcadeSnapshot): void {
  const map = ensureMap();
  boundDoc!.transact(() => {
    map.set(snapshotKey(cabinetId), snapshot);
  });
}

/** 🕹🕹 A cabinet's own game (games/nativeArcade.ts), or null. */
export function readNativeArcade(cabinetId: string): NativeMatch | null {
  const value = ensureMap().get(cabinetId);
  return isNativeMatch(value) ? value : null;
}

/** 🕹🕹 Every cabinet's own game in the room, by cabinet id. */
export function readNativeArcadeMatches(): ReadonlyMap<string, NativeMatch> {
  const out = new Map<string, NativeMatch>();
  ensureMap().forEach((value, key) => {
    if (isNativeMatch(value)) out.set(key, value);
  });
  return out;
}

/** 🕹🕹 Start, change or (null) end a cabinet's own game. Ending also drops
 *  its seats and its save state. */
export function writeNativeArcade(cabinetId: string, match: NativeMatch | null): void {
  const map = ensureMap();
  boundDoc!.transact(() => {
    if (match) {
      map.set(cabinetId, match);
      return;
    }
    map.delete(cabinetId);
    map.delete(nativeSnapshotKey(cabinetId));
    for (let n = 0; n < NATIVE_MAX_SEATS; n++) map.delete(nativeSeatKey(cabinetId, n));
  });
}

/** 🕹🕹 A guest's seat at a cabinet's own game, or null. */
export function readNativeSeat(cabinetId: string, seat: number): NativeSeat | null {
  const value = ensureMap().get(nativeSeatKey(cabinetId, seat));
  return isNativeSeat(value) ? value : null;
}

/** 🕹🕹 Take (or, null, give back) a seat: the page taking it writes it. */
export function writeNativeSeat(cabinetId: string, seat: number, record: NativeSeat | null): void {
  const map = ensureMap();
  boundDoc!.transact(() => {
    if (record) map.set(nativeSeatKey(cabinetId, seat), record);
    else map.delete(nativeSeatKey(cabinetId, seat));
  });
}

export function readNativeSnapshot(cabinetId: string): NativeSnapshot | null {
  const value = ensureMap().get(nativeSnapshotKey(cabinetId));
  return isNativeSnapshot(value) ? value : null;
}

export function writeNativeSnapshot(cabinetId: string, snapshot: NativeSnapshot): void {
  const map = ensureMap();
  boundDoc!.transact(() => {
    map.set(nativeSnapshotKey(cabinetId), snapshot);
  });
}

/** Clear the table entirely — back to the game PICKER on every client. */
export function clearTable(tableId: string): void {
  const map = ensureMap();
  boundDoc!.transact(() => {
    map.delete(tableId);
  });
}

/** Room owner player id from the bound doc, or null (offline / unclaimed). */
export function readRoomOwner(): string | null {
  if (!docAlive() || !boundDoc) return null;
  const owner = boundDoc.getMap('roomInfo').get('owner');
  return typeof owner === 'string' && owner.length > 0 ? owner : null;
}

/**
 * The room owner's IDENTITY KEY as the room document names it right now —
 * the room-side half of the treasury plan's §10.1 binding check ("verify
 * against the room deed/authority head"), read LIVE on every call because
 * the deed, roomInfo and the owner's players entry sync in separately, and a
 * rotated owner key must take effect without a rebind. Same answer as
 * main.ts's roomOwnerInfo and currentRoomDeedIsMine.
 *
 * 🔏 A room with a signed deed (roomDeedDoc.ts) names its owner's key there, in
 * lines that only the owners themselves could write. In a room from before
 * deeds the key is found by roomInfo.owner → players[owner].keyB64, both peer-
 * writable and neither pinned. Be precise about what that buys: it rules out
 * only the forgery that needs NO owner-map write (a fresh key signing a
 * binding). A peer who overwrites players[owner].keyB64 with their own key —
 * keeping the name, leaving roomInfo.owner alone — substitutes the owner key
 * silently. That is why the badge then says "as its records currently name
 * them" and no more.
 *
 * ISSUE #138 — room modules as Chia NFT deeds — comes in through the deed:
 * brainstorming/chia-authority-architecture.md mints one NFT1 per room and has
 * the owner's node publish a signed authority head {launcher_id, seq,
 * owner_ed25519_pubkey, …}. The owner signs a line of a kind of its own onto the
 * room's deed that names the launcher id (roomDeed.ts keeps room for it), so
 * the root is anchored in what the room already has: a peer can't swap in an
 * NFT of theirs. From there on the reader goes by the head, checked by the
 * local node (the browser holds no chain code), and returns { status: 'known',
 * pub: head.owner_ed25519_pubkey, source: 'head-verified' }, in the same
 * base64url form players.keyB64 uses, so treasuryView's comparison against
 * RoomTreasuryBinding.boundByPub is unchanged. A head this device can read but
 * not verify (no chain access) is 'head-unverified' and worded on screen
 * exactly like room-doc trust. Readers must keep a per-peer highest-seen `seq`
 * watermark, so that a rolled-back head cannot resurrect a rotated-away key's
 * bindings. A game from before that says 'unknown' of such a room.
 */
export function readRoomOwnerKey(): RoomOwnerKey {
  if (!docAlive() || !boundDoc) return { status: 'unknown' };
  const signed = deedOwnerIn(boundDoc, boundRoomId);
  if (signed !== undefined) return signed === null ? { status: 'unknown' } : { status: 'known', pub: signed, source: 'deed' };
  const owner = boundDoc.getMap('roomInfo').get('owner');
  if (typeof owner !== 'string' || owner.length === 0) return { status: 'unknown' };
  // The pre-keyed-identity self-owned marker (see main.ts isLocalPlayerRoomOwner):
  // no player entry, no key, and none can ever appear for it.
  if (owner === 'Local-Clone') return { status: 'legacy' };
  // `source: 'room-doc'` is what lets the treasury badge say only "as its
  // records name them". A #138 head reader returns 'head-verified' when the
  // local node checked the head against the deed, and 'head-unverified' when
  // it could only read it — never 'head-verified' for a head nobody checked.
  const pub = plainOwnerKey(boundDoc);
  return pub === undefined ? { status: 'unknown' } : { status: 'known', pub, source: 'room-doc' };
}

/**
 * Display name for a seat-claimant player id via the doc's `players` map
 * (S2 identity), shortened-id fallback for ids with no entry yet.
 */
export function readPlayerDisplayName(playerId: string): string {
  if (docAlive() && boundDoc) {
    const entry = boundDoc.getMap('players').get(playerId) as { name?: unknown } | undefined;
    if (entry && typeof entry.name === 'string' && entry.name.length > 0) return entry.name;
  }
  return playerId.slice(0, 8);
}

// Permanent debug handle (kept deliberately — runtime verification of doc
// state + engine legality from the console; the __players / __deviceFocus
// precedent). See PR #45 evidence. Guarded so the module is importable where
// there is no window — the treasury tests read readRoomOwnerKey through it.
if (typeof window !== 'undefined') {
  (window as unknown as { __ssfGames: unknown }).__ssfGames = {
    readGame, writeGame, subscribeGames,
    checkers: { initialState, legalMoves, applyMove, chooseBotMove },
  };
}
