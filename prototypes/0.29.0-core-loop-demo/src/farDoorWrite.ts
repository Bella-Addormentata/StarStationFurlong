/**
 * ⚓ Far-room dock writes (#163)
 *
 * DOCK and UNDOCK change BOTH ends of a docking adapter, but only one room doc
 * is bound at a time — which is why every undock before this was one-sided,
 * and why the spaceship plan (§5.1) had accepted a station that keeps drawing
 * a ship that already left. This closes that gap where it can:
 *
 *   a short-lived background session to the FAR room's doc — the roomPasses
 *   prefetch pattern: its own NetworkProvider + YjsSync on the local node —
 *   waits until the far replica holds real state (for a room hosted
 *   elsewhere: a fresh answer from its live host, never the node's cached
 *   copy), applies ONE decision (dockRules: compare-and-swap on the far
 *   door's record), waits for the node's acknowledgment
 *   (YjsSync.confirmOwnWrites), and — for a DOCK, which is not a lock —
 *   lets concurrent claims on the same berth settle and checks it is still
 *   the one the berth names (berthAfterSettle). Then it hangs up.
 *
 * Best effort by design: an unreachable far room is REPORTED (the caller says
 * so), never retried behind the player's back. Serialized per far room, so a
 * quick UNDOCK → DOCK lands in order. The decision half is pure over a Y.Doc
 * (applyFarDockRequest, berthAfterSettle, roomStateReady) and pinned by
 * farDoorWrite.test.ts. What no client can close alone: a claim that reaches
 * the berth only AFTER the settle window — exactly-once arbitration needs an
 * authority for the berth (the room host arbitrating claims, the #67 D3
 * owner-authority direction).
 */

import * as Y from 'yjs';
import { NetworkProvider } from './network/NetworkProvider';
import { YjsSync } from './network/YjsSync';
import type { RoomBootstrap } from './network/protocol';
import { ysyncSigner } from './keypair';
import { holderNodeTrust, noteRoomKept } from './roomHolders';
import { readAllDoorsFrom, readDoorFrom, writeDoorRecordTo } from './doorsDoc';
import {
  dockPortFlagIn, dockPortsIn, fitDockPortIn, gateAccessIn, gatesInUseIn, mayNumberNewPort, type DockPortAt,
} from './doorPolicy';
import { freeGateNumber, readAtlas, roomIdFromSeed, withSharedAtlasOf } from './stationAtlas';
import { MIN_DOOR_GAP } from './doorLayout';
import { doorExistsIn, doorPlaceIn, doorsIn, type DoorWall } from './doorLayoutDoc';
import {
  farDockPatch, farUndockPatch, findFarDoor, holdsDockTo, type NearEnd,
} from './dockRules';
import type { FarDockRequest, FarDockResult } from './docking';
import { moduleUnderWayIn } from './ferryDoc';
import { siteOfModule } from './outpost';
import { rememberMovesIn, roomDocLockedByMove } from './stationMove';

// ── The decision (pure over a doc) ───────────────────────────────────────────

/**
 * Apply one DOCK / UNDOCK to the far room's doc, or answer a legacy berth's
 * release (read only). Returns what to tell the player and whether anything
 * was written (only a write needs an ack). `farRoomId` is the room the doc
 * is (by default, the one its address names), and `nowMs` the moment a DOCK
 * is judged at (an UNDOCK or a release goes by its own stamp, never later
 * than `nowMs`: releaseMoment). A DOCK that leaves its door to the room is
 * told which one the answer is about (`gate`: gateForDock, doorAtPlace).
 */
export function applyFarDockRequest(
  doc: Y.Doc,
  req: FarDockRequest,
  near: NearEnd,
  farRoomId: string = roomIdFromSeed(req.farAddress),
  nowMs: number = Date.now(),
): { result: FarDockResult; wrote: boolean } {
  if (req.kind === 'release') {
    // 🚚 A legacy berth's far end is not this end's to change (DETACH lets
    // go of this end only), but its room may know of a move the asking
    // install has not heard of: judged as an UNDOCK is (releaseMoment).
    return roomDocLockedByMove(doc, farRoomId, releaseMoment(req.undockedAt, nowMs))
      ? { result: { ok: false, reason: 'moving' }, wrote: false }
      : { result: { ok: true, detail: 'nothing-to-undo' }, wrote: false };
  }
  if (req.kind === 'undock') {
    // A named door is read on its own (readDoorFrom — the capped snapshot
    // could hide it); the snapshot only serves the scan when none is named.
    const farDoor =
      req.farDoor || findFarDoor(readAllDoorsFrom(doc), near.roomId, near.doorId);
    if (!farDoor) return { result: { ok: true, detail: 'nothing-to-undo' }, wrote: false };
    const patch = farUndockPatch(readDoorFrom(doc, farDoor), near, req.undockedAt, req.onlyDockedAt, req.at);
    if (patch.action === 'skip') {
      return { result: { ok: true, detail: 'nothing-to-undo' }, wrote: false };
    }
    // 🚚 Nor does a station between planets let go of a ship, by the moves
    // booked in this room too (as for a DOCK below): one the asking install
    // has not heard of yet would set the ship loose mid-transfer. Judged at
    // the release's own moment (releaseMoment), so one made before its
    // station left still lands however late it gets here; a take-back of a
    // DOCK this client never completed (onlyDockedAt) is never held.
    if (req.onlyDockedAt === undefined && roomDocLockedByMove(doc, farRoomId, releaseMoment(req.undockedAt, nowMs))) {
      return { result: { ok: false, reason: 'moving' }, wrote: false };
    }
    writeDoorRecordTo(doc, farDoor, patch.record);
    return { result: { ok: true, detail: 'written' }, wrote: true };
  }
  // 🚚 No ship joins a station between planets, by the moves booked in the
  // berth's own room too: one this install has not heard of yet would let
  // both sides pair with a station already gone.
  if (roomDocLockedByMove(doc, farRoomId, nowMs)) {
    return { result: { ok: false, reason: 'moving' }, wrote: false };
  }
  // …nor one under way itself: it docks once it has arrived. (A ferry at its
  // stop is not: its keeper there docks it.)
  if (moduleUnderWayIn(doc, nowMs)) {
    return { result: { ok: false, reason: 'moving', underWay: true }, wrote: false };
  }
  // ⛏️ Among the rocks there is only what flew there and has not left since.
  if (req.site !== undefined && siteOfModule(doc, nowMs) !== req.site) {
    return { result: { ok: false, reason: 'moving', away: true }, wrote: false };
  }
  const gate = req.farPlace
    ? doorAtPlace(doc, req.farPlace, req.farDoor)
    : req.farDoor ? undefined : gateForDock(doc, req, near, farRoomId, nowMs);
  if (gate === null) {
    // A room with no port yet gets its first as a player walks in (a one-sided
    // dock). Not one whose only port is the one that asks, nor one with more
    // doors than are looked at, where a gate may be among the rest; nor, for a
    // DOCK aimed at a wall, one whose doors stand elsewhere.
    const none = gatesInUseIn(doc).complete && dockPortsIn(doc).length === 0
      && (!req.farPlace || doorsIn(doc)?.length === 0);
    return { result: { ok: false, reason: none ? 'no-far-door' : 'gone' }, wrote: false };
  }
  const farDoor = gate?.doorId ?? req.farDoor!;
  const named = gate ? { gate } : {};
  // The requester's key is its own claim, as every door write is in the
  // dev phase (doorPolicy's enforcement posture): signed records are #67 D3.
  // 🛂 So is the ship's room, which a clearance names (dockAsks.ts).
  const access = gateAccessIn(doc, farDoor, req.requesterPub, near.roomId, nowMs);
  const patch = farDockPatch(
    readDoorFrom(doc, farDoor),
    farBerth(doc, farDoor),
    near,
    req.dockedAt,
    req.replacesUndockedAt,
    access,
  );
  if (patch.action === 'refuse') {
    return {
      result: {
        ok: false,
        reason: patch.reason,
        ...named,
        ...(patch.stamp !== undefined ? { stamp: patch.stamp } : {}),
        // 🚏⚓🚦 Which setting refused: a route's keeper tells a gate by
        // permission (this rider's key) from one shut to the ship. Additive;
        // the refusal itself is farDockPatch's, unchanged.
        ...(patch.reason === 'not-allowed' && access.access !== 'open' ? { gateAccess: access.access } : {}),
      },
      wrote: false,
    };
  }
  // ⚓🚦 A port born of a DOCK takes the far station's lowest free gate; with
  // every number taken, neither record is written. The far doc's shared atlas
  // is read too: on a first visit this client's own atlas may not know the far
  // station's other rooms or the gates they already use. While the far room's
  // gates are not known (a flood hides some of its ports from the gate read,
  // or a port has no number yet), the port is fitted unnumbered
  // (mayNumberNewPort).
  const newPort = !dockPortFlagIn(doc, farDoor);
  const inUse = newPort ? gatesInUseIn(doc) : null;
  const free = inUse
    ? freeGateNumber(
      withSharedAtlasOf(doc, readAtlas(), farRoomOf(req.farAddress)), farRoomOf(req.farAddress), inUse.gates,
    )
    : null;
  if (newPort && free === null) {
    return { result: { ok: false, reason: 'no-gate' }, wrote: false };
  }
  const number = inUse && mayNumberNewPort(inUse) ? free : null;
  // One transaction: the berth's record and its port land together, so no
  // peer ever sees a dock on a door without its half.
  doc.transact(() => {
    writeDoorRecordTo(doc, farDoor, patch.record);
    if (newPort) fitDockPortIn(doc, farDoor, number);
  });
  return { result: { ok: true, detail: 'written', ...named }, wrote: true };
}

/**
 * ⚓ The gate a DOCK that names no door goes to (a first dock from a door
 * panel: docking.ts dockFirst). The one that still holds a dock of this very
 * port, if any does; else the lowest numbered one that takes the ship now.
 * With none, the one its refusal says the most of: a free gate BY PERMISSION,
 * which can be asked for, then a taken one, then any. Null when it sees no
 * dock port but the one that asks (gatesInUseIn: whether it saw them all).
 */
export function gateForDock(
  doc: Y.Doc,
  req: Extract<FarDockRequest, { kind: 'dock' }>,
  near: NearEnd,
  farRoomId: string,
  nowMs: number,
): DockPortAt | null {
  const rank = (doorId: string): number => {
    const record = readDoorFrom(doc, doorId);
    if (holdsDockTo(record, near)) return 0;
    const access = gateAccessIn(doc, doorId, req.requesterPub, near.roomId, nowMs);
    const patch = farDockPatch(record, farBerth(doc, doorId), near, req.dockedAt, req.replacesUndockedAt, access);
    if (patch.action === 'write') return 1;
    if (record?.paired) return 3;
    return patch.reason === 'not-allowed' && access.access === 'pass' ? 2 : 4;
  };
  let best: { port: DockPortAt; rank: number } | null = null;
  for (const port of dockPortsIn(doc)) {
    // A module's port docks to another of its doors, never to itself.
    if (farRoomId === near.roomId && port.doorId === near.doorId) continue;
    const r = rank(port.doorId);
    if (!best || r < best.rank) best = { port, rank: r };
  }
  return best?.port ?? null;
}

/**
 * ⚓ The door a DOCK aimed at a wall is for: the one that stands there, and
 * its port first when the wall holds more than one that close. The id it came
 * with is a guess, and counts only in a room whose layout does not say where
 * that door stands: it is taken to stand where the DOCK is aimed. Null when no
 * door is there.
 */
function doorAtPlace(doc: Y.Doc, at: { wall: DoorWall; lateral: number }, guess?: string): DockPortAt | null {
  const off = (d: { wall?: DoorWall; lateral?: number }): number =>
    d.wall === at.wall ? Math.abs((d.lateral ?? 0) - at.lateral) : Infinity;
  const nearest = (doors: DockPortAt[]): DockPortAt | null =>
    doors.filter((d) => off(d) < MIN_DOOR_GAP).sort((a, b) => off(a) - off(b))[0] ?? null;
  const ports = dockPortsIn(doc);
  const there = nearest(ports) ?? nearest(doorsIn(doc) ?? []);
  if (there || !guess || !doorExistsIn(doc, guess) || doorPlaceIn(doc, guess)) return there;
  return { doorId: guess, ...ports.find((p) => p.doorId === guess), wall: at.wall, lateral: at.lateral };
}

/** The far room's id from its address ('' when it names none). */
function farRoomOf(address: string): string {
  try { return roomIdFromSeed(address); } catch { return ''; }
}

/** 🚚 The moment a release (an UNDOCK, or a legacy berth's) is judged at:
 *  its own stamp, so one made before its station left still lands however
 *  late it gets here, but never later than `nowMs`. A stamp ahead of now (a
 *  door stamp is any positive time, and stampAfter keeps a dock's stamped
 *  ahead) is judged as it lands: a station between planets now holds it,
 *  whenever it says it arrives. Its record keeps its own stamp. */
function releaseMoment(undockedAt: number, nowMs: number): number {
  return Math.min(undockedAt, nowMs);
}

/** What farDockPatch needs to know about the far door besides its record. */
function farBerth(doc: Y.Doc, farDoor: string): { exists: boolean; portFlag: boolean } {
  return { exists: doorExistsIn(doc, farDoor), portFlag: dockPortFlagIn(doc, farDoor) };
}

/**
 * A DOCK's far write is not a lock. Another module can read the same free
 * berth, write its own claim concurrently, and have it acknowledged too; the
 * CRDT then keeps exactly ONE of the two — the same one on every replica. So,
 * once concurrent writes have had a settle window to arrive (the session calls
 * this after it), only the writer whose EXACT claim the berth still holds —
 * our room, our door, our stamp — has docked: this returns null for it, and
 * the refusal to report for anyone else, whose own side must then stay
 * undocked. A claim on the same berth from this very port with another stamp
 * (a second client docking it at the same moment) is `superseded`: that dock
 * stands, and only its writer commits its side, so both ends keep one stamp.
 * Pure over the far doc.
 */
export function berthAfterSettle(
  doc: Y.Doc,
  req: Extract<FarDockRequest, { kind: 'dock' }> & { farDoor: string },
  near: NearEnd,
): FarDockResult | null {
  const record = readDoorFrom(doc, req.farDoor);
  if (holdsDockTo(record, near) && record?.paired) {
    if (record.dockedAt === req.dockedAt) return null;
    return {
      ok: false,
      reason: 'superseded',
      ...(record.dockedAt !== undefined ? { stamp: record.dockedAt } : {}),
    };
  }
  const now = farDockPatch(record, farBerth(doc, req.farDoor), near, req.dockedAt, req.replacesUndockedAt);
  return { ok: false, reason: now.action === 'refuse' ? now.reason : 'occupied' };
}

/** The readiness rule for the far room's replica. A room hosted on THIS
 *  machine's node: the transit curtain's rule (a post-link sync, or the room's
 *  owner + name). A room hosted elsewhere: only a fresh, verified frame from
 *  the live host — the local node may be answering from a stale cached copy,
 *  and a decision on that could clobber a berth that has since changed. */
export function roomStateReady(s: {
  linkedSynced: boolean;
  hasOwnerAndName: boolean;
  hostedHere: boolean;
}): boolean {
  return s.linkedSynced || (s.hostedHere && s.hasOwnerAndName);
}

// ── The session ──────────────────────────────────────────────────────────────

export interface FarDoorWriteDeps {
  /** Decode a pass / link into a bootstrap (null if unreadable). */
  decode: (seed: string) => RoomBootstrap | null;
  /** Rewrite it onto the LOCAL node, with its host hints and the key to ask for its room by. */
  resolve: (boot: RoomBootstrap) => Promise<RoomBootstrap>;
  /** Is this room hosted by THIS machine's node (our home, or a module we
   *  minted)? Then our node's replica is the room's own copy; otherwise only
   *  a fresh frame from the live host counts (roomStateReady). */
  hostedHere: (roomId: string) => boolean;
  /** The bound doc when `roomId` is the room this client stands in — where
   *  a dock between two doors of ONE module keeps its far end. */
  activeRoomDoc: (roomId: string) => Y.Doc | null;
}

let deps: FarDoorWriteDeps | null = null;

export function initFarDoorWrite(d: FarDoorWriteDeps): void {
  deps = d;
}

/** How long the far room's state may take to arrive (dial + sync). */
const READY_TIMEOUT_MS = 10_000;
/** …for a room hosted elsewhere, whose live host must answer (a P2P dial). */
const HOST_READY_TIMEOUT_MS = 20_000;
/** How long the node may take to acknowledge the write. */
const ACK_TIMEOUT_MS = 5_000;
/** How long a DOCK waits for concurrent claims on the same berth to arrive
 *  before it believes it holds it (berthAfterSettle). */
const SETTLE_MS = 1_500;
/** Re-ask for state this often while waiting (a cross-node host links late). */
const RESYNC_EVERY_MS = 2_000;
/** The longest one far session may take, end to end (boundedSession). Every
 *  step it waits on is bounded, with room to spare for a slow dial. */
const SESSION_DEADLINE_MS = 60_000;

/** One far write at a time per far room. */
const queues = new Map<string, Promise<unknown>>();

/**
 * Tell the far room. `near` describes this end of the connection. Never
 * throws: every failure is a FarDockResult the caller can show.
 */
export function writeFarDock(req: FarDockRequest, near: NearEnd): Promise<FarDockResult> {
  const d = deps;
  if (!d) return Promise.resolve({ ok: false, reason: 'unreachable' });
  const imported = d.decode(req.farAddress);
  if (!imported) return Promise.resolve({ ok: false, reason: 'no-address' });
  // A dock between two doors of ONE module keeps its far end in the room this
  // client stands in (sameRoomWrite); anything else needs a session.
  const write = imported.roomId === near.roomId
    ? () => sameRoomWrite(d, req, near)
    : () => boundedSession(d, imported, req, near);
  const key = imported.roomId;
  const prior = queues.get(key) ?? Promise.resolve();
  const run = prior.then(write, write);
  const tail = run.catch(() => undefined);
  queues.set(key, tail);
  void tail.then(() => {
    if (queues.get(key) === tail) queues.delete(key);
  });
  return run;
}

/**
 * The far end of a dock between two doors of ONE module: the OTHER door of the
 * room this client stands in. Same decision, applied to the bound doc — and,
 * for a DOCK, the same settle-and-verify as a far room's: two clients in this
 * room may re-dock two of its doors to the same third one at once, and the
 * CRDT keeps one claim. If the player leaves the room during the settle, the
 * write is reported as made, and the caller's own room check (redockPort)
 * tries to take it back — and says so when it cannot.
 */
async function sameRoomWrite(
  d: FarDoorWriteDeps,
  req: FarDockRequest,
  near: NearEnd,
): Promise<FarDockResult> {
  const doc = d.activeRoomDoc(near.roomId);
  if (!doc) return { ok: false, reason: 'unreachable' };
  const { result, wrote } = applyFarDockRequest(doc, req, near, near.roomId);
  if (!wrote || req.kind !== 'dock') return result;
  await new Promise((r) => setTimeout(r, SETTLE_MS));
  if ((doc as { isDestroyed?: boolean }).isDestroyed) return result;
  const lost = berthAfterSettle(doc, atGate(req, result), near);
  return lost ? ofGate(lost, result) : result;
}

/** A DOCK as it was written: at the door it named, or the one the room did. */
function atGate(req: Extract<FarDockRequest, { kind: 'dock' }>, written: FarDockResult): typeof req & { farDoor: string } {
  return { ...req, farDoor: written.gate?.doorId ?? req.farDoor ?? '' };
}

/** A later answer about the same DOCK, naming the gate the room chose. */
function ofGate(later: FarDockResult, written: FarDockResult): FarDockResult {
  return written.gate ? { ...later, gate: written.gate } : later;
}

/**
 * A far session under one overall deadline. Each step inside is bounded, but a
 * transport can still wedge where no step expects it (a channel that never
 * opens, a start that never finishes). Past the deadline, BEFORE the write,
 * the caller hears `unreachable`, this room's queue moves on — and the
 * session, should it ever wake, is barred from writing (`mayWrite`). Once the
 * write has begun, the deadline no longer cuts it short: the write's own steps
 * (the acknowledgment, the settle) are bounded, and only they can say what
 * happened — an `unreachable` over a write that may still land would hide it
 * from the caller's take-back while the next request ran.
 */
function boundedSession(
  d: FarDoorWriteDeps,
  imported: RoomBootstrap,
  req: FarDockRequest,
  near: NearEnd,
): Promise<FarDockResult> {
  return underWriteDeadline<FarDockResult>(
    (mayWrite) => session(d, imported, req, near, mayWrite),
    SESSION_DEADLINE_MS,
    () => {
      console.warn(
        `[farDoorWrite] ${imported.roomId}: no outcome within ${SESSION_DEADLINE_MS} ms — abandoned`,
      );
      return { ok: false, reason: 'unreachable' };
    },
  );
}

/**
 * The deadline boundedSession runs under, on its own (exported for its test):
 * until `run` claims its write (`mayWrite()` → true), the deadline may end it
 * with `onLate()` — and a claim after that is refused. Once the write is
 * claimed, only `run`'s own result counts. The claim is checked and made in
 * one synchronous step, so the timer can never fire in between.
 */
export function underWriteDeadline<T>(
  run: (mayWrite: () => boolean) => Promise<T>,
  deadlineMs: number,
  onLate: () => T,
): Promise<T> {
  let late = false;
  let writing = false;
  return new Promise<T>((resolve) => {
    const timer = setTimeout(() => {
      if (writing) return;
      late = true;
      resolve(onLate());
    }, deadlineMs);
    const mayWrite = () => {
      if (late) return false;
      writing = true;
      return true;
    };
    const settle = (result: T) => {
      clearTimeout(timer);
      resolve(result);
    };
    run(mayWrite).then(settle, () => settle(onLate()));
  });
}

async function session(
  d: FarDoorWriteDeps,
  imported: RoomBootstrap,
  req: FarDockRequest,
  near: NearEnd,
  mayWrite: () => boolean,
): Promise<FarDockResult> {
  let provider: NetworkProvider | null = null;
  let sync: YjsSync | null = null;
  // Once a write is made, an `unreachable` may hide it: say so.
  let written: FarDockResult | null = null;
  try {
    const boot = await d.resolve(imported);
    provider = new NetworkProvider();
    const p = provider;
    await withTimeout(p.connect(boot), READY_TIMEOUT_MS, 'far room dial');
    // Bounded like the dial: a stream that never opens must still reach the
    // teardown below, or the provider would outlive the session.
    const channel = await withTimeout(p.openChannel('ysync'), READY_TIMEOUT_MS, 'far room channel');
    sync = new YjsSync({
      roomId: boot.roomId,
      channel,
      ...ysyncSigner(),
      ...holderNodeTrust, // 🤝 a holder's node counts as the room's own state
      // THIS room's dial hints on our envelopes — never the active room's
      // (the same review-HIGH trap roomPasses documents).
      bootRecord: () => p.getBootRecord(),
    });
    const s = sync;
    p.onEnvelope((env: { kind?: string; room?: string; payload?: string }) => {
      if (env.kind === 'ysync') {
        s.ingestEnvelope(env);
        return;
      }
      if (env.kind === 'bridge' && typeof env.payload === 'string') {
        try {
          if (JSON.parse(atob(env.payload))?.status === 'connected') {
            s.markPeerLinked();
            s.resync();
          }
        } catch {
          /* non-JSON bridge payload */
        }
      }
    });
    await s.start();
    const hostedHere = d.hostedHere(boot.roomId);
    // A room hosted elsewhere is known only from its live host. Arm the gate
    // now — the bridge may already be linked by another session, and then no
    // `connected` status ever reaches this one: the next VERIFIED frame from
    // another author (the host answering a resync) opens it. The node's own
    // answers are unsigned, so a stale cached replica never does.
    if (!hostedHere) s.markPeerLinked();
    const readyWithin = hostedHere ? READY_TIMEOUT_MS : HOST_READY_TIMEOUT_MS;
    if (!(await roomStateArrived(s, readyWithin, hostedHere))) {
      console.warn(
        `[farDoorWrite] ${boot.roomId}: no ${hostedHere ? 'room state' : 'answer from its host'} within ${readyWithin} ms`,
      );
      return { ok: false, reason: 'unreachable' };
    }
    noteRoomKept(s.doc, boot.roomId, boot.wtUrl); // 🤝 this computer's node has it now, too
    // Past the overall deadline the caller has already been told `unreachable`:
    // it must not now find a write it was never told about. Otherwise the
    // write begins, and its outcome is this session's to report.
    if (!mayWrite()) return { ok: false, reason: 'unreachable' };
    return await writeAndSettle(
      s.doc,
      req,
      near,
      boot.roomId,
      (since) => s.confirmOwnWrites(since, ACK_TIMEOUT_MS),
      (result) => { written = result; },
    );
  } catch (err) {
    console.warn('[farDoorWrite] far room session failed:', err);
    return written ? unconfirmed(written) : { ok: false, reason: 'unreachable' };
  } finally {
    // Hang up WITHOUT holding the result: it is decided, and a transport that
    // wedges on close must not keep the caller (or this room's queue) waiting.
    // Both at once: a sync whose writer close is stuck behind a wedged write
    // never finishes stop() — disconnecting the provider is what breaks it,
    // so it must not wait its turn. (Every write that mattered was already
    // acknowledged before the result was decided.)
    const closing = { sync, provider };
    void closing.sync?.stop().catch(() => undefined);
    void closing.provider?.disconnect().catch(() => undefined);
  }
}

/**
 * The far write over the far room's doc, once its state has arrived, and
 * what follows it (exported for its test): the node's acknowledgment
 * (`confirm`, given the state vector from before the write) and, for a DOCK,
 * the settle among rival claims (berthAfterSettle). `onWritten` hears the
 * write that was made, before either wait. 🚚 The moves the far room holds are
 * learned as the write is decided, and again once those waits are over,
 * whatever they decided: a move booked there meanwhile (a tow, say) holds as
 * much as one booked before, and the caller judges what it does next by the
 * moves known here (docking.ts redockPort: dockLockedByMove, berthStillThere).
 */
export async function writeAndSettle(
  doc: Y.Doc,
  req: FarDockRequest,
  near: NearEnd,
  farRoomId: string,
  confirm: (since: Uint8Array) => Promise<boolean>,
  onWritten: (result: FarDockResult) => void = () => {},
): Promise<FarDockResult> {
  // Read-before-write: the decision sees the far room's real state, so the
  // write is causally AFTER the record it replaces and wins everywhere.
  const since = Y.encodeStateVector(doc);
  const { result, wrote } = applyFarDockRequest(doc, req, near, farRoomId);
  if (wrote) onWritten(result);
  // 🚚 Learn the moves the far room holds, whatever it decided: one this
  // install had not heard of refused the request (the station list then
  // shows that station between planets too), or moved its station since
  // this install last heard (an UNDOCK then records where it really let
  // go: docking.ts undockPort).
  rememberMovesIn(doc);
  if (wrote) {
    try {
      if (!(await confirm(since))) {
        console.warn(`[farDoorWrite] ${farRoomId}: the node did not acknowledge the write`);
        return unconfirmed(result);
      }
      if (req.kind === 'dock') {
        // Concurrent claims on the same berth get a moment to arrive (they are
        // applied to this doc as they do); then only the claim the CRDT kept
        // has docked.
        await new Promise((r) => setTimeout(r, SETTLE_MS));
        const claim = atGate(req, result);
        const lost = berthAfterSettle(doc, claim, near);
        if (lost) {
          console.warn(
            `[farDoorWrite] ${farRoomId}: another claim on ${claim.farDoor} won the berth (${lost.ok ? '' : lost.reason})`,
          );
          return ofGate(lost, result);
        }
      }
    } finally {
      rememberMovesIn(doc);
    }
  }
  console.log(
    `⚓ Far dock write → ${farRoomId}: ${req.kind} ${result.ok ? result.detail : result.reason}`,
  );
  return result;
}

/** A write nobody acknowledged: it was made, and may still land. */
function unconfirmed(written: FarDockResult): FarDockResult {
  return ofGate({ ok: false, reason: 'unreachable', unconfirmed: true }, written);
}

/** Wait for roomStateReady on a doc that is not the active one. Until it
 *  holds, the replica is EMPTY (or, for a room hosted elsewhere, possibly
 *  STALE), and neither is knowledge about the room — a decision made on it
 *  could overwrite a record it simply had not received yet. (🚏📋 Exported
 *  for departuresWrite.ts, whose sessions wait the same way.) */
export function roomStateArrived(sync: YjsSync, timeoutMs: number, hostedHere: boolean): Promise<boolean> {
  const roomMap = sync.doc.getMap('roomInfo');
  const ready = () =>
    roomStateReady({
      linkedSynced: sync.linkedSynced,
      hasOwnerAndName: roomMap.has('owner') && roomMap.has('name'),
      hostedHere,
    });
  if (ready()) return Promise.resolve(true);
  return new Promise<boolean>((resolve) => {
    let done = false;
    const started = Date.now();
    let lastResync = started;
    const finish = (ok: boolean) => {
      if (done) return;
      done = true;
      try {
        roomMap.unobserve(onChange);
      } catch {
        /* doc destroyed */
      }
      resolve(ok);
    };
    const onChange = () => {
      if (ready()) finish(true);
    };
    roomMap.observe(onChange);
    void sync.whenLinkedSynced.then(() => finish(true));
    const tick = () => {
      if (done) return;
      if (ready()) return finish(true);
      const now = Date.now();
      if (now - started >= timeoutMs) return finish(false);
      if (now - lastResync >= RESYNC_EVERY_MS) {
        lastResync = now;
        sync.resync();
      }
      setTimeout(tick, 250);
    };
    setTimeout(tick, 250);
  });
}

export function withTimeout<T>(p: Promise<T>, ms: number, what: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${what} timed out after ${ms} ms`)), ms);
    p.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      (e) => {
        clearTimeout(timer);
        reject(e);
      },
    );
  });
}
