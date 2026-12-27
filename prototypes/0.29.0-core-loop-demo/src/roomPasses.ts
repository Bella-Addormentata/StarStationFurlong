/**
 * 🚪 Room passes list + background prefetch (issue #60 P2 — staged room-list UX)
 *
 * The ACCESS app keeps a persisted LIST of rooms the user holds a pass to.
 * Instead of beaming you the instant you paste a pass (the v0.26.0 behaviour,
 * which dropped you into a room mid-connect), USE PASS now just ADDS the room
 * to this list and starts loading it in the BACKGROUND — you stay where you
 * are, a per-room loading indicator runs (the vestibule-loading spirit), and
 * once the room's state has actually synced you tap it to enter instantly.
 *
 * How the background load works — the node already supports many rooms, and it
 * never drops one, so "warming" a room on the node makes a later join instant:
 *   - each pending pass gets its OWN NetworkProvider (a second WebTransport
 *     connection to the LOCAL node — the node keys rooms per connection, so a
 *     second channel on the ACTIVE connection would be misattributed) plus a
 *     passive YjsSync bound to that room's doc;
 *   - the prefetch bootstrap carries the host's memberHints, so the node dials
 *     the host and the room's state streams in;
 *   - the prefetch's own `cap` hands the node the room key and the pass's
 *     member cards, with no posture and nothing armed (#231 P6b, #272 review
 *     round 9), so a host every live route fails to reach can be knocked on
 *     through the chain — which is what makes such a prefetch READY at all;
 *   - "ready" = the node answered AND the host's roomInfo (name/owner) has
 *     arrived — i.e. the room is genuinely downloaded, not just "my node
 *     acknowledged". Until then the row shows LOADING.
 * Entering a ready room reuses performRoomSwap (fast — the node is warm and no
 * re-dial fires). A DEV "jump now" button keeps the immediate-transport path.
 *
 * The list is LOCAL (per-install, localStorage) — it is your set of keys, not
 * shared room truth. The raw seed is stored so a reload can re-warm every room
 * with full reachability (memberHints live only in the seed / active session).
 * What the player adds and removes goes on to their own other computers, sealed
 * (myThings.ts).
 */

import type * as Y from 'yjs';
import { NetworkProvider } from './network/NetworkProvider';
import { YjsSync } from './network/YjsSync';
import type { RoomBootstrap } from './network/protocol';
import { ysyncSigner } from './keypair';
import { storageOf } from './playersHere';
import { playerWaitsFor } from './roomAsked';
import { plainRoomName } from './roomDeed';
import { deedOwnerIn, ownerKeyIn } from './roomDeedDoc';

export type PassState = 'connecting' | 'loading' | 'ready' | 'offline' | 'current';

/** Persisted pass — the raw seed is the full reconnect payload (memberHints
 *  included); roomId/name are decoded/synced copies for display + dedup. */
export interface RoomPass {
  seed: string;
  roomId: string;
  name: string;
  /** When the player put it here; 0 where the game did, by itself. */
  addedAt: number;
}

interface Prefetch {
  provider: NetworkProvider;
  sync: YjsSync | null;
  state: PassState;
  /** Its connection has closed under it: the node went away. Nothing here
   *  reconnects by itself (NetworkProvider.ts whenLinkLost). */
  cut: boolean;
  /** Bumped on every (re)start so a stale async resolve can't touch a newer
   *  prefetch of the same room (teardown/restart races). */
  epoch: number;
}

export interface RoomPassDeps {
  /** Decode a pasted pass / link into a RoomBootstrap (null if unreadable). */
  decode: (seed: string) => RoomBootstrap | null;
  /** Rewrite an imported bootstrap onto the LOCAL node (wtUrl + cert), with its
   *  host memberHints and the key to ask for its room by — resolveBridgeBootstrap. */
  resolve: (boot: RoomBootstrap) => Promise<RoomBootstrap>;
  /** The pass to keep in the place of this one, where this build has another
   *  for it (defaultStation.ts withoutFormerPass). */
  renew?: (seed: string) => string;
}

const STORAGE_KEY = 'ssf-room-passes';
const READY_TICK_MS = 250; // roomInfo poll cadence while a prefetch loads
/** loading → offline if the host never delivers state: how long a room is given to answer */
export const LOAD_TIMEOUT_MS = 25_000;
const BACKFILL_RESYNC_MS = 2_000; // re-issue SyncStep1 at most this often while loading (v0.29.7)

let deps: RoomPassDeps | null = null;
let passes: RoomPass[] = [];
const storage = storageOf();
const prefetches = new Map<string, Prefetch>();
const listeners = new Set<() => void>();
let activeRoomId: string | null = null;

// ── Persistence ──────────────────────────────────────────────────────────────

function load(): RoomPass[] {
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (p): p is RoomPass =>
        p && typeof p.seed === 'string' && typeof p.roomId === 'string' && typeof p.name === 'string',
    );
  } catch {
    return [];
  }
}

function persist(): void {
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(passes));
  } catch {
    /* storage full / disabled — the list degrades to session-only */
  }
}

function notify(): void {
  for (const listener of [...listeners]) {
    try {
      listener();
    } catch (e) {
      console.error('[passes] listener threw:', e);
    }
  }
}

/** Who tells the player's other computers which rooms the player adds here, or
 *  finds another way into (myThingsHere.ts). Null: they removed the pass. */
let tell: (roomId: string, pass: RoomPass | null) => void = () => {};
export function onPassChange(teller: typeof tell): void {
  tell = teller;
}

// ── Public API ───────────────────────────────────────────────────────────────

/** Wire the bootstrap helpers + restore the saved list, then start warming
 *  every pass (except the active room). Call once after networking is up. */
export function initRoomPasses(d: RoomPassDeps): void {
  deps = d;
  passes = load();
  if (d.renew) {
    for (const p of passes) p.seed = d.renew(p.seed);
    persist();
  }
  notify();
  for (const p of passes) startPrefetch(p);
}

export function listPasses(): RoomPass[] {
  return passes.slice();
}

export function passState(roomId: string): PassState {
  if (roomId === activeRoomId) return 'current';
  return prefetches.get(roomId)?.state ?? 'connecting';
}

export function subscribePasses(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Mark which room the local player is currently IN. Its pass (if any) shows
 *  CURRENT and its prefetch is torn down (the active session owns it); the
 *  room we just LEFT re-warms so the list stays live. */
export function setActivePassRoom(roomId: string | null): void {
  if (activeRoomId === roomId) return;
  const previous = activeRoomId;
  activeRoomId = roomId;
  // Stop warming the room we just entered — the active session owns it now.
  if (roomId) stopPrefetch(roomId);
  // Re-warm the room we just left, if it's a saved pass.
  if (previous) {
    const p = passes.find((x) => x.roomId === previous);
    if (p) startPrefetch(p);
  }
  // Retry any pass that went OFFLINE (node/host was down when it last tried) —
  // a room change is a cheap, natural moment to self-heal (review LOW), and
  // the node now reclaims the stale connection so re-warming doesn't leak.
  for (const p of passes) {
    if (p.roomId !== activeRoomId && prefetches.get(p.roomId)?.state === 'offline') {
      startPrefetch(p);
    }
  }
  notify();
}

/**
 * Add a pass to the list (dedup by roomId) and begin warming it. Returns the
 * decoded roomId, or an error string. Does NOT enter the room — the caller
 * renders the list; the user enters a room once it reads READY. `name` is what
 * the room is called where that is known already: a new entry shows it until
 * the room itself answers, in place of what a room without a name is called.
 * `byItself`: the game files it, not the player. That is no word of theirs, so
 * where they threw the key out on another computer, it stays out.
 */
export function addPass(
  seed: string,
  name = '',
  { byItself = false } = {},
): { ok: true; roomId: string } | { ok: false; error: string } {
  if (!deps) return { ok: false, error: 'passes not initialised' };
  const kept = deps.renew?.(seed.trim()) ?? seed.trim();
  const boot = deps.decode(kept);
  if (!boot) return { ok: false, error: 'Invalid pass — paste a room link or seed.' };
  const roomId = boot.roomId;
  const existing = passes.find((p) => p.roomId === roomId);
  if (existing) {
    // Refresh the seed (newer hints) and re-warm rather than duplicate.
    existing.seed = kept;
    persist();
    if (roomId !== activeRoomId) startPrefetch(existing);
    notify();
    if (!byItself) tell(roomId, existing);
    return { ok: true, roomId };
  }
  const pass: RoomPass = { seed: kept, roomId, name: name || plainRoomName(roomId), addedAt: byItself ? 0 : Date.now() };
  passes.push(pass);
  persist();
  startPrefetch(pass);
  notify();
  if (!byItself) tell(roomId, pass);
  return { ok: true, roomId };
}

/** 🤝 The player asked for this room again without pasting its pass anew:
 *  they have just let friends find them, for this invite (findMe.ts). Its
 *  cap goes to the node again, which now says that the room is waited for
 *  (roomAsked.ts), and the room is asked for again, which starts a dial to
 *  its computers where none is running; a dial that is still trying is left
 *  alone. Where the node was away when the room was last warmed, or went away
 *  since, there is no connection to ask on, and it is warmed anew: the cap
 *  its new connection begins with says the same. Nothing for a room that is
 *  not being warmed: the active room's own session owns it. */
export function askAgain(roomId: string): void {
  const pf = prefetches.get(roomId);
  if (!pf) return;
  if (pf.cut || (pf.state === 'offline' && !pf.sync)) {
    const pass = passes.find((p) => p.roomId === roomId);
    if (pass) startPrefetch(pass);
    return;
  }
  void pf.provider.refreshRoomCap().catch(() => { /* the next cap says it */ });
  pf.sync?.resync();
}

export function removePass(roomId: string): void {
  stopPrefetch(roomId);
  passes = passes.filter((p) => p.roomId !== roomId);
  persist();
  notify();
  tell(roomId, null);
}

/** The saved pass to a room. The list is loaded once the node is up
 *  (initRoomPasses); before that it is read from storage, since the loading
 *  screen asks (#79). */
function savedPass(roomId: string): RoomPass | undefined {
  return (deps ? passes : load()).find((p) => p.roomId === roomId);
}

/** The stored seed for a room (for entering / dev-jump via performRoomSwap). */
export function passSeed(roomId: string): string | null {
  return savedPass(roomId)?.seed ?? null;
}

/** The name a saved pass's room was last seen with (its id until then). */
export function passName(roomId: string): string | null {
  return savedPass(roomId)?.name ?? null;
}

/** The copy of a pass's room that was fetched in the background, as far as it
 *  has come. */
export function passDoc(roomId: string): Y.Doc | undefined {
  return prefetches.get(roomId)?.sync?.doc;
}

/**
 * The owner of a warmed pass's room, read from its background prefetch doc —
 * returns `{}` until the room's `roomInfo` has actually synced (owner unknown =
 * not-yet-reached). `ownerPub` is whose the room is by its signed deed, or in
 * a room without one the key of the owner's players entry, so the caller can
 * match it against the friends list, which is keyed by pubkey. `signed`: it is
 * by the deed, which counts and not `ownerId`. Owner categorisation for the
 * room you're CURRENTLY in is the caller's job (its doc is the active session,
 * not a prefetch here).
 */
export function passRoomInfo(roomId: string): { ownerId?: string; ownerPub?: string; signed?: boolean } {
  const doc = passDoc(roomId);
  if (!doc) return {};
  const ownerId = doc.getMap('roomInfo').get('owner');
  if (typeof ownerId !== 'string' || !ownerId) return {};
  return { ownerId, ownerPub: ownerKeyIn(doc, roomId), signed: deedOwnerIn(doc, roomId) !== undefined };
}

// ── Prefetch lifecycle ───────────────────────────────────────────────────────

function setState(roomId: string, state: PassState): void {
  const pf = prefetches.get(roomId);
  if (pf && pf.state !== state) {
    pf.state = state;
    notify();
  }
}

function stopPrefetch(roomId: string): void {
  const pf = prefetches.get(roomId);
  if (!pf) return;
  prefetches.delete(roomId);
  // Fire-and-forget teardown; the epoch bump already fenced its async resolves.
  void (async () => {
    try { await pf.sync?.stop(); } catch { /* doc may be gone */ }
    try { await pf.provider.disconnect(); } catch { /* transport may be gone */ }
  })();
}

function startPrefetch(pass: RoomPass): void {
  if (!deps) return;
  if (pass.roomId === activeRoomId) return; // active session owns it
  // Replace any existing prefetch for this room (re-warm with the latest seed).
  const prior = prefetches.get(pass.roomId);
  const epoch = (prior?.epoch ?? 0) + 1;
  if (prior) stopPrefetch(pass.roomId);

  const provider = new NetworkProvider();
  // #231 P6b (#272 review round 9): the node learns this room's key and the
  // pass's member cards from the prefetch itself — the primary session joins
  // only once the room is READY, and with every live route to the host
  // failing that takes the knock the cards allow. No posture, nothing armed.
  provider.markPassPrefetch();
  // 🚪 And whether the player waits for this room: a pass they have just
  // pasted is warmed here, and its cap tells the node so (roomAsked.ts). A
  // pass the game warms by itself, at start or after a room change, says
  // nothing, unless the player asked for that room in the last half hour and
  // has not got there yet.
  provider.setAwaitedProbe(playerWaitsFor);
  const pf: Prefetch = { provider, sync: null, state: 'connecting', cut: false, epoch };
  prefetches.set(pass.roomId, pf);
  notify();

  void warm(pass, pf).catch((e) => {
    if (prefetches.get(pass.roomId) === pf) setState(pass.roomId, 'offline');
    console.warn(`[passes] prefetch for ${pass.roomId} failed:`, e);
  });
}

async function warm(pass: RoomPass, pf: Prefetch): Promise<void> {
  const d = deps!;
  const alive = () => prefetches.get(pass.roomId) === pf;

  const decoded = d.decode(pass.seed);
  if (!decoded) { if (alive()) setState(pass.roomId, 'offline'); return; }
  const boot = await d.resolve(decoded);
  if (!alive()) return;

  await pf.provider.connect(boot); // throws → caught by caller → 'offline'
  if (!alive()) { void pf.provider.disconnect(); return; }
  void pf.provider.whenLinkLost().then(() => { pf.cut = true; });

  const channel = await pf.provider.openChannel('ysync');
  if (!alive()) { try { await channel.writable.close(); } catch {} return; }

  const sync = new YjsSync({
    roomId: boot.roomId,
    channel,
    ...ysyncSigner(), // Slice 2: sign + verify-before-apply on the prefetch too
    // Stamp THIS room's dial hints on outgoing envelopes (review HIGH): without
    // this the prefetch inherits the ACTIVE room's hints from the global
    // provider and the node dials the wrong peer — the prefetch never syncs.
    bootRecord: () => pf.provider.getBootRecord(),
  });
  pf.sync = sync;
  // The node forwards this room's updates to THIS connection; feed them in.
  pf.provider.onEnvelope((env: { kind?: string; room?: string; payload?: string }) => {
    if (env.kind === 'ysync') { sync.ingestEnvelope(env); return; }
    // Fast path (v0.29.7): the instant the node reports the host LINKED, re-ask
    // for state. The prefetch's opening SyncStep1 (start()) fires before the
    // host dial completes and is relayed to an empty neighbor set, so a static
    // room's roomInfo never arrives and the row is stuck LOADING → UNREACHABLE.
    // The main session already resyncs on 'connected' (main.ts); the prefetch
    // used to drop this status entirely. The poll below also re-asks as a
    // fallback in case this status is missed.
    if (env.kind === 'bridge' && typeof env.payload === 'string') {
      try { if (JSON.parse(atob(env.payload))?.status === 'connected') sync.resync(); } catch { /* non-JSON bridge payload */ }
    }
  });
  await sync.start();
  if (!alive()) return;
  setState(pass.roomId, 'loading');

  const roomMap = sync.doc.getMap('roomInfo');
  // Keep the pass's display NAME in sync with the room's LIVE roomInfo.name. A
  // host RENAME must propagate to the joiner's list — the old code captured the
  // name ONCE at READY and froze it, so a rename left every joiner showing the
  // stale name forever. The observer fires on the initial sync AND every later
  // rename, persists, and re-renders via notify(); it's torn down with the doc
  // when the prefetch stops (sync.stop()), so it can't leak.
  const syncPassName = () => {
    if (!alive()) return;
    const name = roomMap.get('name');
    if (typeof name === 'string' && name) {
      const p = passes.find((x) => x.roomId === pass.roomId);
      if (p && p.name !== name) { p.name = name; persist(); notify(); }
    }
  };
  roomMap.observe(syncPassName);
  const ready = () => typeof roomMap.get('name') === 'string' && roomMap.has('owner');
  const finishReady = () => {
    if (!alive()) return;
    syncPassName();
    setState(pass.roomId, 'ready');
  };
  // "Downloaded" = the host's roomInfo (name+owner) has arrived via the mesh —
  // poll for it directly (roomInfo fills as updates apply, independent of the
  // whenServerSynced signal, so we never block on a node that never answers).
  // After LOAD_TIMEOUT_MS still-not-ready surfaces OFFLINE so a dead room is
  // distinguishable from a slow one (review LOW); the poll keeps running, so a
  // late-arriving host still flips the row to READY.
  if (ready()) { finishReady(); return; }
  const deadline = performance.now() + LOAD_TIMEOUT_MS;
  let lastResync = 0;
  const tick = () => {
    if (!alive()) return;
    if (ready()) { finishReady(); return; }
    const now = performance.now();
    if (now >= deadline) {
      if (prefetches.get(pass.roomId)?.state === 'loading') setState(pass.roomId, 'offline');
    } else if (now - lastResync >= BACKFILL_RESYNC_MS) {
      // Fallback re-ask (v0.29.7): re-issue SyncStep1 on a slow cadence until the
      // host's quiescent roomInfo backfills, in case the 'connected' fast path
      // was missed (e.g. the host dial was single-flight-claimed by another
      // connection so this one never saw a 'connected' status).
      lastResync = now;
      sync.resync();
    }
    window.setTimeout(tick, READY_TICK_MS);
  };
  window.setTimeout(tick, READY_TICK_MS);
}
