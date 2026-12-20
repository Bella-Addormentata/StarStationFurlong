/**
 * 💬 Chat rooms (chat rooms plan, slices 2, 4 and 5): the rooms a player is
 * in, the lobby everyone is in, invites, public rooms listed in a module, the
 * BLOCK list, and a live session per room.
 *
 * A chat room is a random 32-byte key and nothing else: it belongs to no
 * module and no station. Its id (what the network sees) is a hash of the
 * key, its creator and whether it is public, so a listing or an invite cannot
 * claim another creator for the same key. The rooms a player has joined are
 * kept on their own computer, as contacts are.
 *
 * Each room has its own shared document, held by the player's node and
 * passed to every node linked in that room: the transport direct messages
 * already use (directMessages.ts), so the node needs no change. Messages are
 * signed records in the document's 'log' map (chatLog.ts).
 *
 *  - Private room: the key travels by invite only. An invite is one
 *    `ssf://chat?i=…` link with the key, the name and the routes of members
 *    the inviter knows, so the node can dial them.
 *  - Public room: its creator can post a signed listing in the module they
 *    are in, and anyone there joins with one click. The creator can delete
 *    messages, mute a writer for everyone and set the topic. Its invites and
 *    listings carry only routes already given out openly (the poster's own,
 *    and the invite's or listing's they came in by), since a room is not
 *    found by its key alone yet (plan slice 9).
 *  - The lobby: one public room built into the game, which every player is
 *    in from the start and can mute (Dorkmo 2026-12-19). No moderators; up
 *    and down votes fold bad messages instead.
 *
 * A new member sees nothing written before they joined (Dorkmo 2026-12-19).
 * A lobby message carries a name and a key only; a contact card, which holds
 * its owner's node addresses, goes in only when its owner posts it.
 */

import * as Y from 'yjs';
import { sha512 } from '@noble/hashes/sha512';
import { bytesToHex } from '@noble/hashes/utils';
import {
  HINT_MAX,
  NAME_MAX,
  TEXT_MAX,
  TOPIC_MAX,
  cardProblem,
  nextRecord,
  readRoom,
  recordHash,
  recordKey,
  roomRules,
  signRecord,
  type ChatKind,
  type ChatView,
  type RoomRules,
} from './chatLog';
import { canonicalJson } from './chatSign';
import { getIdentityPub, signIdentity, verifyIdentityStrict } from './keypair';
import type { FlightPlan } from './flightPlan';
import type { RoomBootstrap, RoomMemberHint } from './network/protocol';
import { normalizeMemberHint, routeHint } from './network/roomCap';

// ── Keys and ids ────────────────────────────────────────────────────────────

function b64url(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function b64urlBytes(s: string): Uint8Array | null {
  if (!/^[A-Za-z0-9_-]+$/.test(s)) return null;
  try {
    const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4));
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return b64url(out) === s ? out : null;
  } catch {
    return null;
  }
}

/** A chat room's key: 32 bytes, base64url. */
export function isRoomKey(s: unknown): s is string {
  return typeof s === 'string' && b64urlBytes(s)?.length === 32;
}

export function newRoomKey(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return b64url(bytes);
}

const enc = (s: string) => new TextEncoder().encode(s);

/** The room's id: what the network and the node see. Bound to the key, the
 *  creator and the kind, so none can be swapped without changing the room. */
export function chatRoomId(key: string, creator: string, isPublic: boolean): string {
  return `chat-${bytesToHex(sha512(enc(`ssf-chat-room:v1|${key}|${creator}|${isPublic ? 'public' : 'private'}`))).slice(0, 32)}`;
}

/** The key handed to the node for the room: derived, never the room key. */
function nodeRoomKey(key: string): string {
  const h = sha512(enc(`ssf-chat-node:v1|${key}`)).subarray(0, 32);
  let s = '';
  for (const b of h) s += String.fromCharCode(b);
  return btoa(s);
}

/** The lobby's key: a constant, so every install is in it with no invite. */
export const LOBBY_KEY = b64url(sha512(enc('ssf-chat-lobby:v1')).subarray(0, 32));
export const LOBBY_ID = chatRoomId(LOBBY_KEY, '', true);
export const LOBBY_NAME = 'LOBBY';

// ── The joined list ─────────────────────────────────────────────────────────

export interface JoinedRoom {
  id: string;
  key: string;
  name: string;
  public: boolean;
  /** The key of whoever made it ('' for the lobby). */
  creator: string;
  lobby: boolean;
  /** When this player joined: their view starts here. */
  joinedAt: number;
  /** The newest message they have read. */
  lastRead: number;
  /** Muted: no unread count, not connected until opened. */
  muted: boolean;
  /** This player's newest record in the room, kept here as well as in the
   *  room so a trimmed room never restarts their numbering. */
  seq: number;
  head: string;
  /** Whether their join record is in the room yet. */
  joinWritten: boolean;
  /** Routes from the invite, for the node to dial. */
  hints: RoomMemberHint[];
}

const STORE_KEY = 'ssf-chat-rooms';
const BLOCK_KEY = 'ssf-chat-blocked';
export const ROOMS_MAX = 40;
const HINTS_MAX = 6;

let memory: JoinedRoom[] | null = null;
let lasting = true;

function cleanHints(raw: unknown): RoomMemberHint[] {
  if (!Array.isArray(raw)) return [];
  const out: RoomMemberHint[] = [];
  for (const h of raw) {
    const n = normalizeMemberHint(h);
    if (n && !out.some((o) => o.irohNodeId === n.irohNodeId)) out.push(routeHint(n));
    if (out.length >= HINTS_MAX) break;
  }
  return out;
}

/** A route as plain JSON: no card, no empty fields (what a signature
 *  covers must read back the same from the document). */
function plainHint(h: RoomMemberHint): RoomMemberHint {
  return JSON.parse(JSON.stringify(routeHint(h))) as RoomMemberHint;
}

function cleanName(raw: unknown, fallback: string): string {
  const s = typeof raw === 'string' ? raw.replace(/\s+/g, ' ').trim().slice(0, NAME_MAX) : '';
  return s || fallback;
}

function parseRoom(raw: unknown): JoinedRoom | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (!isRoomKey(r.key) || typeof r.public !== 'boolean' || typeof r.creator !== 'string') return null;
  const lobby = r.lobby === true;
  const id = chatRoomId(r.key, r.creator, r.public);
  if (r.id !== id || (lobby && id !== LOBBY_ID)) return null;
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : 0);
  return {
    id,
    key: r.key,
    name: lobby ? LOBBY_NAME : cleanName(r.name, 'ROOM'),
    public: r.public,
    creator: r.creator,
    lobby,
    joinedAt: num(r.joinedAt),
    lastRead: num(r.lastRead),
    muted: r.muted === true,
    seq: Math.floor(num(r.seq)),
    head: typeof r.head === 'string' && /^[0-9a-f]{32}$/.test(r.head) ? r.head : '',
    joinWritten: r.joinWritten === true,
    hints: cleanHints(r.hints),
  };
}

function lobbyEntry(now: number): JoinedRoom {
  return {
    id: LOBBY_ID,
    key: LOBBY_KEY,
    name: LOBBY_NAME,
    public: true,
    creator: '',
    lobby: true,
    joinedAt: now,
    lastRead: now,
    muted: false,
    seq: 0,
    head: '',
    joinWritten: true,
    hints: [],
  };
}

function fromStorage(): JoinedRoom[] | null {
  try {
    const raw = globalThis.localStorage?.getItem(STORE_KEY);
    if (raw == null) return [];
    const parsed = JSON.parse(raw) as { rooms?: unknown };
    if (!parsed || !Array.isArray(parsed.rooms)) return [];
    const out: JoinedRoom[] = [];
    for (const r of parsed.rooms) {
      const room = parseRoom(r);
      if (room && !out.some((o) => o.id === room.id)) out.push(room);
    }
    return out;
  } catch (e) {
    return e instanceof SyntaxError ? [] : null;
  }
}

/** The joined list as it stands: storage first (another tab may have
 *  changed it), this session's copy when the browser keeps nothing. The
 *  lobby is always in it, first. */
function read(now = Date.now()): JoinedRoom[] {
  let rooms: JoinedRoom[];
  if (lasting) {
    const stored = fromStorage();
    if (stored === null) {
      lasting = false;
      rooms = memory ?? [];
    } else rooms = stored;
  } else rooms = memory ?? [];
  if (!rooms.some((r) => r.lobby)) {
    // First sight of the lobby: kept at once, so its join time stays put.
    rooms = [lobbyEntry(now), ...rooms];
    write(rooms);
  } else rooms = [...rooms.filter((r) => r.lobby), ...rooms.filter((r) => !r.lobby)];
  return rooms;
}

function write(rooms: JoinedRoom[]): void {
  memory = rooms;
  if (!lasting) return;
  try {
    globalThis.localStorage.setItem(STORE_KEY, JSON.stringify({ v: 1, rooms }));
  } catch {
    lasting = false;
  }
}

/** Change the list as it stands now, and tell everyone. */
function mutate(fn: (rooms: JoinedRoom[]) => JoinedRoom[] | void): JoinedRoom[] {
  const rooms = read();
  const out = fn(rooms) ?? rooms;
  write(out);
  tell();
  return out;
}

export function listRooms(): JoinedRoom[] {
  return read();
}

export function getRoom(id: string): JoinedRoom | undefined {
  return read().find((r) => r.id === id);
}

function patchRoom(id: string, patch: Partial<JoinedRoom>): void {
  mutate((rooms) => rooms.map((r) => (r.id === id ? { ...r, ...patch } : r)));
}

export function setRoomMuted(id: string, muted: boolean): void {
  patchRoom(id, { muted });
}

export function markRoomRead(id: string, at: number): void {
  const r = getRoom(id);
  if (r && at > r.lastRead) patchRoom(id, { lastRead: at });
}

/** Make a room and join it. */
export function createRoom(name: string, isPublic: boolean, now = Date.now()): JoinedRoom | null {
  if (read().length >= ROOMS_MAX) return null;
  const key = newRoomKey();
  const creator = getIdentityPub();
  const room: JoinedRoom = {
    id: chatRoomId(key, creator, isPublic),
    key,
    name: cleanName(name, isPublic ? 'PUBLIC ROOM' : 'PRIVATE ROOM'),
    public: isPublic,
    creator,
    lobby: false,
    joinedAt: now,
    lastRead: now,
    muted: false,
    seq: 0,
    head: '',
    joinWritten: false,
    hints: [],
  };
  mutate((rooms) => [...rooms, room]);
  return room;
}

/** Leave a room: it goes from the list and its session closes. The lobby
 *  cannot be left, only muted. */
export function leaveRoom(id: string): void {
  if (id === LOBBY_ID) return;
  mutate((rooms) => rooms.filter((r) => r.id !== id));
  void closeSession(id);
}

// ── Invites ─────────────────────────────────────────────────────────────────

export interface ChatInvite {
  v: 1;
  key: string;
  name: string;
  creator: string;
  public: boolean;
  hints: RoomMemberHint[];
}

function inviteOf(r: JoinedRoom, hints: RoomMemberHint[]): ChatInvite {
  return { v: 1, key: r.key, name: r.name, creator: r.creator, public: r.public, hints: hints.slice(0, HINTS_MAX) };
}

export function encodeInvite(inv: ChatInvite): string {
  const json = JSON.stringify({ v: 1, k: inv.key, n: inv.name, c: inv.creator, p: inv.public ? 1 : 0, h: inv.hints });
  return `ssf://chat?i=${b64url(enc(json))}`;
}

/** Read an invite from a pasted link (or its bare code). */
export function decodeInvite(text: string): ChatInvite | null {
  const raw = String(text ?? '').trim();
  const m = raw.match(/[?&]i=([A-Za-z0-9_-]+)/);
  const code = m ? m[1]! : raw;
  const bytes = b64urlBytes(code);
  if (!bytes || bytes.length > 8_000) return null;
  try {
    const o = JSON.parse(new TextDecoder().decode(bytes)) as Record<string, unknown>;
    if (o.v !== 1 || !isRoomKey(o.k) || typeof o.c !== 'string' || o.c.length > 200) return null;
    if (o.p !== 0 && o.p !== 1) return null;
    if (o.k === LOBBY_KEY) return null;
    return { v: 1, key: o.k, name: cleanName(o.n, 'ROOM'), creator: o.c, public: o.p === 1, hints: cleanHints(o.h) };
  } catch {
    return null;
  }
}

export type JoinResult = { ok: true; room: JoinedRoom; already: boolean } | { ok: false; error: string };

/** Join the room an invite (or a listing) names. */
export function joinRoom(inv: ChatInvite, now = Date.now()): JoinResult {
  const id = chatRoomId(inv.key, inv.creator, inv.public);
  const have = getRoom(id);
  if (have) {
    if (inv.hints.length) patchRoom(id, { hints: cleanHints([...inv.hints, ...have.hints]) });
    return { ok: true, room: getRoom(id)!, already: true };
  }
  if (read().length >= ROOMS_MAX) return { ok: false, error: `YOU ARE IN ${ROOMS_MAX} ROOMS. LEAVE ONE FIRST.` };
  const room: JoinedRoom = {
    id,
    key: inv.key,
    name: inv.name,
    public: inv.public,
    creator: inv.creator,
    lobby: false,
    joinedAt: now,
    lastRead: now,
    muted: false,
    seq: 0,
    head: '',
    joinWritten: false,
    hints: cleanHints(inv.hints),
  };
  mutate((rooms) => [...rooms, room]);
  return { ok: true, room, already: false };
}

export function joinFromInviteText(text: string): JoinResult {
  const inv = decodeInvite(text);
  if (!inv) return { ok: false, error: 'THAT IS NOT A CHAT ROOM INVITE.' };
  return joinRoom(inv);
}

/** The invite for a room: its key and the routes of members we know (ours
 *  first), so the joiner's node has someone to dial: a room is not found by
 *  its key alone yet (plan slice 9). A public room's members put no route in
 *  their join records, so its invite carries ours and the ones we came in
 *  by. The lobby has no invite. */
export function inviteFor(id: string): ChatInvite | null {
  const r = getRoom(id);
  if (!r || r.lobby) return null;
  const mine = deps?.myHint() ?? null;
  const known = [...(mine ? [mine] : []), ...memberHintsIn(id), ...r.hints];
  return inviteOf(r, cleanHints(known));
}

// ── BLOCK ───────────────────────────────────────────────────────────────────

let blockedMemory: string[] | null = null;

function readBlocked(): string[] {
  try {
    const raw = globalThis.localStorage?.getItem(BLOCK_KEY);
    if (raw == null) return blockedMemory ?? [];
    const list = JSON.parse(raw);
    return Array.isArray(list) ? list.filter((p): p is string => typeof p === 'string') : [];
  } catch {
    return blockedMemory ?? [];
  }
}

export function isBlocked(pub: string): boolean {
  return readBlocked().includes(pub);
}

export function listBlocked(): string[] {
  return readBlocked();
}

/** BLOCK a player: their messages and votes are hidden in every chat room
 *  on this computer. Local: nobody else is told. */
export function setBlocked(pub: string, on: boolean): void {
  if (!pub || pub === getIdentityPub()) return;
  const list = readBlocked().filter((p) => p !== pub);
  if (on) list.push(pub);
  blockedMemory = list.slice(-500);
  try {
    globalThis.localStorage.setItem(BLOCK_KEY, JSON.stringify(blockedMemory));
  } catch {
    /* this session only */
  }
  for (const s of sessions.values()) s.view = null;
  tell();
}

// ── Listeners ───────────────────────────────────────────────────────────────

const listeners = new Set<() => void>();
let telling = false;
let watching = false;

function tell(): void {
  if (telling) return;
  telling = true;
  try {
    for (const l of [...listeners]) {
      try {
        l();
      } catch (e) {
        console.error('[chatRooms] listener threw:', e);
      }
    }
  } finally {
    telling = false;
  }
}

/** Called on any change: the list, a room's messages, a session's state,
 *  the BLOCK list, this module's listings. */
export function onChatRoomsChange(fn: () => void): () => void {
  listeners.add(fn);
  if (!watching && typeof window !== 'undefined') {
    watching = true;
    window.addEventListener('storage', (e) => {
      if (e.key === STORE_KEY || e.key === BLOCK_KEY || e.key === null) {
        for (const s of sessions.values()) s.view = null;
        tell();
      }
    });
  }
  return () => listeners.delete(fn);
}

// ── Sessions ────────────────────────────────────────────────────────────────

/** A room's shared document, opened somewhere. */
export interface OpenRoom {
  doc: Y.Doc;
  /** Settles if the link drops by itself (the node went away); never for
   *  our own close(). */
  lost?: Promise<void>;
  close(): Promise<void>;
}

/** How a room's document is reached: through the player's node, or (tests,
 *  a page with no node) anything else that hands back a document. */
export type ChatTransport = (roomId: string, nodeKeyB64: string, hints: RoomMemberHint[]) => Promise<OpenRoom>;

export interface ChatRoomsDeps {
  /** Rewrite a bootstrap onto the local node (resolveBridgeBootstrap). */
  resolve: (boot: RoomBootstrap) => Promise<RoomBootstrap>;
  myName: () => string;
  /** Our node's route (no card), for invites and private rooms' join
   *  records. Null when there is no node. */
  myHint: () => RoomMemberHint | null;
  /** Routes the lobby can start from: friends, contacts and the mesh. */
  lobbyHints: () => RoomMemberHint[];
}

let deps: ChatRoomsDeps | null = null;
let transport: ChatTransport | null = null;

export function initChatRooms(d: ChatRoomsDeps): void {
  deps = d;
}

/** Swap how rooms are reached (tests; a page with no node). */
export function setChatTransport(t: ChatTransport | null): void {
  transport = t;
}

export type RoomState = 'idle' | 'connecting' | 'live' | 'offline';

interface Session {
  id: string;
  state: RoomState;
  error: string;
  open: OpenRoom | null;
  log: Y.Map<unknown> | null;
  view: ChatView | null;
  /** When the view was read (it holds time windows, so it goes stale). */
  viewBuiltAt: number;
  /** Last asked for: which room to close first past LIVE_MAX. */
  viewAt: number;
  /** Members' routes from the last view, to dial again after a lost link. */
  knownHints: RoomMemberHint[];
  lastPrune: number;
  liveAt: number;
  pending: Promise<void> | null;
  unobserve: (() => void) | null;
}

const sessions = new Map<string, Session>();

const LOG_MAP = 'log';
/** Rooms connected at once; the rest wait until opened. */
export const LIVE_MAX = 8;
const PRUNE_EVERY_MS = 15_000;
const PRUNE_SETTLE_MS = 5_000;
/** A view is read again after this long even in a quiet room, so time
 *  windows close, records dated ahead come due and pruning is retried. */
const VIEW_TTL_MS = 30_000;
/** How long the node may take to hand over its copy of a room. */
const SYNC_DEADLINE_MS = 8_000;
/** After opening, ask the room for its state again this often for a while,
 *  in case the node's report that a member linked is missed
 *  (roomPasses.ts does the same). */
const RESYNC_EVERY_MS = 4_000;
const RESYNC_FOR_MS = 30_000;

/** The node's report that it linked a member of the room. */
function bridgeLinked(env: { kind?: string; payload?: string }): boolean {
  if (env.kind !== 'bridge' || typeof env.payload !== 'string') return false;
  try {
    return (JSON.parse(atob(env.payload)) as { status?: unknown } | null)?.status === 'connected';
  } catch {
    return false;
  }
}

async function openViaNode(roomId: string, nodeKeyB64: string, hints: RoomMemberHint[]): Promise<OpenRoom> {
  if (!deps) throw new Error('chat rooms are not set up');
  const imported: RoomBootstrap = {
    v: 2,
    roomId,
    roomKeyB64: nodeKeyB64,
    wtUrl: '',
    certHashesB64: [],
    memberHints: hints.length ? hints : undefined,
    irohNodeId: hints[0]?.irohNodeId,
    irohRelayUrls: hints[0]?.irohRelayUrls,
    irohDirectAddrs: hints[0]?.irohDirectAddrs,
  };
  const boot = await deps.resolve(imported);
  if (!boot.wtUrl) throw new Error('NO NODE ON THIS COMPUTER');
  const [{ NetworkProvider }, { YjsSync }, { ysyncSigner }] = await Promise.all([
    import('./network/NetworkProvider'),
    import('./network/YjsSync'),
    import('./keypair'),
  ]);
  const provider = new NetworkProvider();
  await provider.connect(boot);
  let sync: InstanceType<typeof YjsSync> | null = null;
  let timer: ReturnType<typeof setInterval> | null = null;
  const close = async () => {
    if (timer !== null) clearInterval(timer);
    timer = null;
    try {
      await sync?.stop();
    } catch {
      /* doc may be gone */
    }
    try {
      await provider.disconnect();
    } catch {
      /* transport may be gone */
    }
  };
  try {
    const channel = await provider.openChannel('ysync');
    // The opening ask goes out before the node has dialled anyone, so it
    // reaches nobody: ask again once the node says a member linked. That
    // report can come on the provider's stream or on the sync channel.
    const onOther = (env: { kind?: string; room?: string; payload?: string }) => {
      if (bridgeLinked(env)) {
        sync?.markPeerLinked();
        sync?.resync();
      }
    };
    const live = new YjsSync({ roomId, channel, ...ysyncSigner(), bootRecord: () => provider.getBootRecord(), onOtherEnvelope: onOther });
    sync = live;
    provider.onEnvelope((env: { kind?: string; room?: string; payload?: string }) => {
      if (env.kind === 'ysync') live.ingestEnvelope(env);
      else onOther(env);
    });
    await live.start();
    const started = Date.now();
    timer = setInterval(() => {
      if (Date.now() - started > RESYNC_FOR_MS) {
        if (timer !== null) clearInterval(timer);
        timer = null;
        return;
      }
      live.resync();
    }, RESYNC_EVERY_MS);
    // The node's copy of the room first: nothing is written against an
    // empty log (a rejoin would number its records from 1 again).
    let deadline: ReturnType<typeof setTimeout> | undefined;
    const inTime = await Promise.race([
      live.whenServerSynced.then(() => true),
      new Promise<boolean>((res) => {
        deadline = setTimeout(() => res(false), SYNC_DEADLINE_MS);
      }),
    ]);
    clearTimeout(deadline);
    if (!inTime) throw new Error('THE NODE DID NOT HAND OVER THE ROOM');
    return { doc: live.doc, lost: provider.whenLinkLost(), close };
  } catch (e) {
    await close();
    throw e;
  }
}

function session(id: string): Session {
  let s = sessions.get(id);
  if (!s) {
    s = {
      id,
      state: 'idle',
      error: '',
      open: null,
      log: null,
      view: null,
      viewBuiltAt: 0,
      viewAt: 0,
      knownHints: [],
      lastPrune: 0,
      liveAt: 0,
      pending: null,
      unobserve: null,
    };
    sessions.set(id, s);
  }
  return s;
}

export function roomState(id: string): RoomState {
  return sessions.get(id)?.state ?? 'idle';
}

export function roomError(id: string): string {
  return sessions.get(id)?.error ?? '';
}

/** Hints for opening a room: the invite's, and for the lobby where we can
 *  start (friends, contacts, the mesh). */
function hintsToOpen(r: JoinedRoom): RoomMemberHint[] {
  const extra = r.lobby ? (deps?.lobbyHints() ?? []) : memberHintsIn(r.id);
  return cleanHints([...r.hints, ...extra]).slice(0, HINTS_MAX);
}

/** A live room's link is gone: it goes offline with the reason, and RETRY
 *  (connectRoom) opens it again. */
function dropLink(s: Session, error: string): void {
  const open = s.open;
  s.unobserve?.();
  s.unobserve = null;
  s.open = null;
  s.log = null;
  s.view = null;
  s.state = 'offline';
  s.error = error;
  void open?.close();
  tell();
}

/** Connect a room (single flight). Past LIVE_MAX links (open and opening
 *  rooms alike) the open room used longest ago closes first, never the
 *  lobby; when none can, this one waits offline for a RETRY. */
export function connectRoom(id: string): Promise<void> {
  const r = getRoom(id);
  if (!r) return Promise.resolve();
  const s = session(id);
  if (s.state === 'live') return Promise.resolve();
  if (s.pending) return s.pending;
  const held = () => [...sessions.values()].filter((x) => x !== s && (x.open || x.pending));
  while (held().length >= LIVE_MAX) {
    const spare = held()
      .filter((x) => x.open && x.id !== LOBBY_ID)
      .sort((a, b) => a.viewAt - b.viewAt)[0];
    if (!spare) {
      s.state = 'offline';
      s.error = 'TOO MANY ROOMS OPENING AT ONCE. TRY AGAIN IN A MOMENT.';
      tell();
      return Promise.resolve();
    }
    void closeSession(spare.id);
  }
  s.state = 'connecting';
  s.error = '';
  tell();
  const how = transport ?? openViaNode;
  s.pending = how(r.id, nodeRoomKey(r.key), hintsToOpen(r))
    .then((open) => {
      if (sessions.get(id) !== s || !getRoom(id)) {
        // Closed or left while it opened (a leave, an identity switch): the
        // link is nobody's now, and a newer session's entry stays.
        void open.close();
        if (sessions.get(id) === s) sessions.delete(id);
        return;
      }
      s.open = open;
      s.log = open.doc.getMap(LOG_MAP);
      const obs = () => {
        s.view = null;
        tell();
      };
      s.log.observe(obs);
      const log = s.log;
      s.unobserve = () => log.unobserve(obs);
      s.state = 'live';
      s.liveAt = Date.now();
      s.view = null;
      void open.lost?.then(() => {
        if (sessions.get(id) === s && s.open === open) dropLink(s, 'LINK LOST');
      });
      writeJoinIfDue(id);
    })
    .catch((e: unknown) => {
      if (sessions.get(id) !== s) return;
      s.state = 'offline';
      s.error = String((e as Error)?.message ?? e ?? 'NO LINK').toUpperCase().slice(0, 80);
    })
    .finally(() => {
      s.pending = null;
      tell();
    });
  return s.pending;
}

export async function closeSession(id: string): Promise<void> {
  const s = sessions.get(id);
  if (!s) return;
  sessions.delete(id);
  s.unobserve?.();
  s.unobserve = null;
  const open = s.open;
  s.open = null;
  s.log = null;
  await open?.close();
  tell();
}

/** Close every room (an identity switch: records are signed by the key). */
export async function closeAllChatRooms(): Promise<void> {
  await Promise.all([...sessions.keys()].map((id) => closeSession(id)));
}

function rulesOf(r: JoinedRoom): RoomRules {
  return roomRules({ lobby: r.lobby, public: r.public, creator: r.creator });
}

/** What the player sees in a room, or null until it is live. */
export function roomView(id: string, now = Date.now()): ChatView | null {
  const r = getRoom(id);
  const s = sessions.get(id);
  if (!r || !s?.log) return null;
  s.viewAt = now;
  if (!s.view || Math.abs(now - s.viewBuiltAt) > VIEW_TTL_MS) {
    s.viewBuiltAt = now;
    s.view = readRoom(s.log.entries(), {
      roomId: r.id,
      rules: rulesOf(r),
      me: getIdentityPub(),
      now,
      since: r.joinedAt,
      verify: verifyIdentityStrict,
      blocked: isBlocked,
    });
    s.knownHints = r.public ? [] : cleanHints(s.view.joinHints.map((j) => j.hint));
    prune(s);
  }
  return s.view;
}

/** Clear out what no reader would show: on a quiet beat, once the room has
 *  had a moment to fill (deleting is idempotent, and a partial copy only
 *  ever clears less than a whole one). */
function prune(s: Session): void {
  const now = Date.now();
  if (!s.view || !s.log || !s.open || s.view.prune.length === 0) return;
  if (now - s.liveAt < PRUNE_SETTLE_MS || now - s.lastPrune < PRUNE_EVERY_MS) return;
  s.lastPrune = now;
  const log = s.log;
  // Each entry as it was read: a newer copy that lands before the delete
  // runs is not the one the view judged, so it stays.
  const doomed = s.view.prune.map((k) => [k, log.get(k)] as const);
  setTimeout(() => {
    if (sessions.get(s.id) !== s || !s.open || s.log !== log) return;
    s.open.doc.transact(() => {
      for (const [k, v] of doomed) if (log.has(k) && log.get(k) === v) log.delete(k);
    });
  }, 0);
}

/** Messages from others since the player last read the room. */
export function unreadCount(id: string): number {
  const r = getRoom(id);
  if (!r || r.muted) return 0;
  const v = roomView(id);
  if (!v) return 0;
  return v.lines.filter((l) => !l.mine && l.kind !== 'join' && l.at > r.lastRead).length;
}

// ── Writing ─────────────────────────────────────────────────────────────────

export type SendResult = { ok: true } | { ok: false; error: string };

function writeRecord(id: string, kind: ChatKind, body: Record<string, unknown>, now = Date.now()): SendResult {
  const r = getRoom(id);
  const s = sessions.get(id);
  if (!r) return { ok: false, error: 'YOU ARE NOT IN THAT ROOM.' };
  if (!s?.log || !s.open || s.state !== 'live') return { ok: false, error: 'THE ROOM IS NOT CONNECTED.' };
  const view = roomView(id, now);
  const me = getIdentityPub();
  // Our numbering: whichever is further on, the room's copy or ours.
  let head = view?.myHead ?? null;
  if (r.seq > (head?.seq ?? 0)) head = { seq: r.seq, hash: r.head };
  if ((kind === 'text' || kind === 'card') && view?.myLastMsgAt != null) {
    // Against our last message whether it still shows or not (deleted,
    // muted): every reader paces against it, and would drop this one.
    const wait = view.myLastMsgAt + rulesOf(r).paceMs - Math.floor(now);
    if (wait > 0) return { ok: false, error: `WAIT ${Math.ceil(wait / 1000)} S BETWEEN MESSAGES HERE.` };
  }
  const rec = signRecord(
    nextRecord({ roomId: r.id, me, name: deps?.myName() ?? 'Clone', now }, head, view?.newest ?? [], kind, body),
    signIdentity,
  );
  const hash = recordHash(rec);
  s.open.doc.transact(() => {
    s.log!.set(recordKey(rec.writer, rec.seq), rec);
  });
  patchRoom(id, { seq: rec.seq, head: hash, ...(kind === 'text' || kind === 'card' ? { lastRead: Math.max(r.lastRead, rec.at) } : {}) });
  s.view = null;
  tell();
  return { ok: true };
}

/** The first time a room is live, the player's join goes in: where their
 *  view starts, and in a private room their node's route, so a member's
 *  later invite can carry it. The lobby has no join records. */
function writeJoinIfDue(id: string): void {
  const r = getRoom(id);
  if (!r || r.joinWritten || r.lobby) return;
  const hint = !r.public ? (deps?.myHint() ?? null) : null;
  const res = writeRecord(id, 'join', hint ? { hint } : {});
  if (res.ok) patchRoom(id, { joinWritten: true });
}

export function sendText(id: string, text: string): SendResult {
  const t = text.replace(/\s+$/g, '').replace(/^\s+/g, '');
  if (!t) return { ok: false, error: 'NOTHING TO SEND.' };
  if (t.length > TEXT_MAX) return { ok: false, error: `KEEP IT UNDER ${TEXT_MAX} CHARACTERS.` };
  return writeRecord(id, 'text', { text: t });
}

/** A card: an invite, a contact card or a flight plan. */
export function sendCard(id: string, card: Record<string, unknown>): SendResult {
  // The readers' own rule, so a card they would drop is never said to be
  // posted.
  const problem = cardProblem(card);
  if (problem) return { ok: false, error: problem };
  return writeRecord(id, 'card', { card });
}

export function voteOn(id: string, hash: string, vote: 1 | -1 | 0): SendResult {
  const r = getRoom(id);
  if (!r || !rulesOf(r).votes) return { ok: false, error: 'NO VOTES IN THIS ROOM.' };
  return writeRecord(id, 'vote', { target: hash, vote });
}

export function deleteMessage(id: string, hash: string): SendResult {
  return writeRecord(id, 'delete', { target: hash });
}

export function setTopic(id: string, text: string): SendResult {
  return writeRecord(id, 'topic', { text: text.trim().slice(0, TOPIC_MAX) });
}

/** A public room's creator mutes (or unmutes) a writer for everyone. */
export function muteWriter(id: string, writer: string, on: boolean): SendResult {
  const r = getRoom(id);
  if (!r || rulesOf(r).moderator !== getIdentityPub()) return { ok: false, error: 'ONLY THE ROOM\'S CREATOR CAN DO THAT.' };
  return writeRecord(id, 'mute', { writer, on });
}

/** Whether this player moderates the room (a public room they made). */
export function isModerator(id: string): boolean {
  const r = getRoom(id);
  return !!r && rulesOf(r).moderator === getIdentityPub();
}

/** May this player set the room's topic? */
export function maySetTopic(id: string): boolean {
  const r = getRoom(id);
  if (!r) return false;
  const rules = rulesOf(r);
  return rules.topic === 'anyone' || (rules.topic === 'moderator' && rules.moderator === getIdentityPub());
}

/** Routes in a private room's join records, newest first: only from records
 *  the room's view checked (signed, this room's, filed where they say). With
 *  the room offline, the ones it last showed. */
function memberHintsIn(id: string): RoomMemberHint[] {
  const r = getRoom(id);
  if (!r || r.public) return [];
  const v = roomView(id);
  if (v) return cleanHints(v.joinHints.map((j) => j.hint));
  return sessions.get(id)?.knownHints ?? [];
}

/** A private room's members to ring together (CALL ROOM, calls.ts): each
 *  other member with a route in a join record the room's view checked,
 *  newest first, not blocked. Empty for a public room or the lobby, and
 *  until the room is live. Only contacts can ring each other, so whoever
 *  calls picks their contacts from this; the far side checks again. */
export function roomCallMembers(id: string): { pub: string; hint: RoomMemberHint }[] {
  const r = getRoom(id);
  if (!r || r.public || r.lobby) return [];
  const v = roomView(id);
  if (!v) return [];
  const me = getIdentityPub();
  const out: { pub: string; hint: RoomMemberHint }[] = [];
  for (const j of v.joinHints) {
    if (j.writer === me || isBlocked(j.writer) || out.some((o) => o.pub === j.writer)) continue;
    const n = normalizeMemberHint(j.hint);
    if (n) out.push({ pub: j.writer, hint: routeHint(n) });
  }
  return out;
}

// ── Public listings in a module ─────────────────────────────────────────────

/** A public room posted in a module: a signed record in that module's own
 *  shared document, in the 'chatListings' map under the room's id. */
export interface RoomListing {
  v: 1;
  id: string;
  key: string;
  name: string;
  topic: string;
  creator: string;
  at: number;
  /** The creator's node route (no card), so a joiner's node has someone to
   *  dial. Signed with the rest. */
  hint?: RoomMemberHint;
  sig: string;
}

const LISTINGS_MAP = 'chatListings';
const LISTING_TAG = 'ssf-chat-listing:v1';
/** A listing shows for 30 days from when it was posted. */
export const LISTING_DAYS = 30;
const LISTINGS_SHOWN = 30;

let listingDoc: Y.Doc | null = null;
let listingMap: Y.Map<unknown> | null = null;
let listingModule = '';

function listingString(l: Omit<RoomListing, 'sig'>): string {
  return canonicalJson({
    k: LISTING_TAG,
    id: l.id,
    key: l.key,
    name: l.name,
    topic: l.topic,
    creator: l.creator,
    at: l.at,
    hint: l.hint ?? null,
    module: listingModule,
  });
}

/** Bind the module the player is in (main.ts's room-join seam). The module's
 *  id is signed into each listing, so one cannot be copied into another. */
export function bindChatListingsDoc(doc: Y.Doc, moduleRoomId: string): void {
  listingDoc = doc;
  listingModule = moduleRoomId;
  listingMap = doc.getMap(LISTINGS_MAP);
  listingMap.observe(() => tell());
  tell();
}

export function parseListing(raw: unknown, now = Date.now()): RoomListing | null {
  if (!raw || typeof raw !== 'object') return null;
  const l = raw as Record<string, unknown>;
  if (l.v !== 1 || !isRoomKey(l.key) || typeof l.creator !== 'string' || typeof l.sig !== 'string') return null;
  if (typeof l.at !== 'number' || !Number.isFinite(l.at) || l.at > now + 10 * 60_000 || l.at < now - LISTING_DAYS * 24 * 60 * 60_000) return null;
  if (typeof l.name !== 'string' || l.name.length > NAME_MAX || typeof l.topic !== 'string' || l.topic.length > TOPIC_MAX) return null;
  if (l.id !== chatRoomId(l.key, l.creator, true)) return null;
  if (l.hint !== undefined) {
    let size = Infinity;
    try {
      size = canonicalJson(l.hint).length;
    } catch {
      return null;
    }
    if (size > HINT_MAX || !normalizeMemberHint(l.hint)) return null;
  }
  const listing = l as unknown as RoomListing;
  try {
    return verifyIdentityStrict(listing.creator, enc(listingString(listing)), listing.sig) ? listing : null;
  } catch {
    return null;
  }
}

/** Public rooms posted in the module the player is in, newest first. */
export function moduleListings(now = Date.now()): RoomListing[] {
  if (!listingMap) return [];
  const out: RoomListing[] = [];
  for (const [k, v] of listingMap.entries()) {
    const l = parseListing(v, now);
    if (l && l.id === k) out.push(l);
  }
  return out.sort((a, b) => b.at - a.at).slice(0, LISTINGS_SHOWN);
}

export function isListedHere(id: string): boolean {
  return moduleListings().some((l) => l.id === id);
}

/** Post a public room this player made in the module they are in. */
export function listRoomHere(id: string, topic = '', now = Date.now()): SendResult {
  const r = getRoom(id);
  if (!r || !r.public || r.lobby || r.creator !== getIdentityPub()) return { ok: false, error: 'ONLY A PUBLIC ROOM YOU MADE CAN BE POSTED.' };
  if (!listingMap || !listingDoc) return { ok: false, error: 'YOU ARE NOT IN A MODULE.' };
  const mine = deps?.myHint() ?? null;
  const unsigned: Omit<RoomListing, 'sig'> = {
    v: 1,
    id: r.id,
    key: r.key,
    name: r.name,
    topic: topic.trim().slice(0, TOPIC_MAX),
    creator: r.creator,
    at: Math.floor(now),
    ...(mine ? { hint: plainHint(mine) } : {}),
  };
  const listing: RoomListing = { ...unsigned, sig: signIdentity(enc(listingString(unsigned))) };
  const map = listingMap;
  listingDoc.transact(() => map.set(r.id, listing));
  return { ok: true };
}

export function unlistRoomHere(id: string): void {
  const map = listingMap;
  if (!map || !listingDoc) return;
  const l = parseListing(map.get(id));
  if (l && l.creator !== getIdentityPub()) return;
  listingDoc.transact(() => map.delete(id));
}

export function joinListing(l: RoomListing): JoinResult {
  return joinRoom({ v: 1, key: l.key, name: l.name, creator: l.creator, public: true, hints: l.hint ? cleanHints([l.hint]) : [] });
}

// ── THIS ROOM: the module's own chat ────────────────────────────────────────

/** One line of the module's own chat, checked (chatSign.ts). */
export interface ModuleChatLine {
  /** The writer's identity key; '' on a line from an older game. */
  key: string;
  name: string;
  text: string;
  /** When it was written; 0 on a line from an older game. */
  at: number;
  mine: boolean;
  signed: boolean;
  plan: FlightPlan | null;
  /** A chat room invite link riding the line. */
  invite: string | null;
}

/** The module chat as main.ts holds it: its room, its lines, and a way to
 *  add one. */
export interface ModuleChatSource {
  roomId(): string | null;
  lines(): ModuleChatLine[];
  send(text: string, extra?: { invite?: string }): boolean;
}

let moduleChat: ModuleChatSource | null = null;
const MODULE_READ_KEY = 'ssf-chat-module-read';

export function setModuleChatSource(src: ModuleChatSource | null): void {
  moduleChat = src;
  tell();
}

export function getModuleChat(): ModuleChatSource | null {
  return moduleChat;
}

/** The module's chat changed (main.ts's observer on its array). */
export function noteModuleChatChanged(): void {
  tell();
}

function moduleReads(): Record<string, number> {
  try {
    const o = JSON.parse(globalThis.localStorage?.getItem(MODULE_READ_KEY) ?? '{}');
    return o && typeof o === 'object' ? (o as Record<string, number>) : {};
  } catch {
    return {};
  }
}

export function markModuleChatRead(roomId: string, at: number): void {
  const reads = moduleReads();
  if ((reads[roomId] ?? 0) >= at) return;
  reads[roomId] = at;
  // Only the newest rooms are worth remembering.
  const keep = Object.entries(reads).sort((a, b) => b[1] - a[1]).slice(0, 50);
  try {
    globalThis.localStorage.setItem(MODULE_READ_KEY, JSON.stringify(Object.fromEntries(keep)));
  } catch {
    /* this session only */
  }
}

/** Signed lines from others in the module's chat since the player last
 *  read it there. (Older games' lines carry no time, so they never count.) */
export function moduleUnreadCount(): number {
  const id = moduleChat?.roomId();
  if (!moduleChat || !id) return 0;
  const since = moduleReads()[id] ?? 0;
  return moduleChat.lines().filter((l) => !l.mine && l.signed && l.at > since && !isBlocked(l.key)).length;
}

// ── Tests ───────────────────────────────────────────────────────────────────

export async function resetChatRoomsForTest(): Promise<void> {
  await closeAllChatRooms();
  memory = null;
  blockedMemory = null;
  lasting = true;
  listingDoc = null;
  listingMap = null;
  listingModule = '';
  transport = null;
  deps = null;
  moduleChat = null;
  try {
    globalThis.localStorage?.removeItem(STORE_KEY);
    globalThis.localStorage?.removeItem(BLOCK_KEY);
    globalThis.localStorage?.removeItem(MODULE_READ_KEY);
  } catch {
    /* none */
  }
}
