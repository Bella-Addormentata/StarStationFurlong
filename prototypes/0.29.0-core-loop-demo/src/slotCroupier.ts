/**
 * 🎰 Slot-machine operator (#109) — accepts spin requests, holds each round's
 * house seed, and settles or refunds the round.
 *
 * ELECTION: ONE browser session operates every slot machine in the room. It
 * takes the room's `slot-operator` lease, waits OPERATOR_LEASE_SETTLE_MS for
 * the doc to converge, then works while it keeps the lease (renewed every
 * OPERATOR_LEASE_RENEW_MS, lapsing after OPERATOR_LEASE_MS). One operator for
 * the room, not one per machine: that dates from when a player's chips were
 * one whole value, which two sessions settling that player's spins on two
 * machines at once would each write, the merge keeping only one. Chips are now
 * records that add up in any order (casinoDoc's CHIP LEDGER); the lease stays
 * for the machines' own whole values. The session operates the machines whose
 * bankroll its player owns:
 *   • AUTO: the room's deed holder (canRunCroupier) operates every one.
 *   • BY HAND (a venture room, where nobody runs the croupier): a room owner
 *     starts one from its service panel, and this page operates the machines
 *     it started.
 * Machines whose bankroll another player owns wait until that player's
 * session holds the lease. World ticks the room every frame on every client
 * (tickSlotMachineRoom); there is no per-machine lease to fight over. A
 * session with no machine left to operate lets the lease go. A round's settle
 * and refunds write only while this session still holds the lease
 * (stillOperates), so a lease let go, lost or lapsed mid-settle is never
 * written behind: the round stays on its machine for the next operator.
 *
 * WIND-DOWN: a round this session accepted on a machine it no longer operates
 * (the bankroll changed hands, or its run by hand ended) can't wait for that
 * machine's next operator, who can't operate while this session holds the
 * lease. This session keeps the lease until it has refunded the round.
 *
 * TERMINAL WRITES: a round's stake and its spin go out together. Accepting
 * locks the stake and publishes the spin in one transaction, and a settle, a
 * refund or a teardown returns the stake and ends the spin (or removes the
 * machine) in one transaction, so a peer never sees one without the other.
 * A spin with no stake locked was settled or refunded by an operator whose
 * state never followed (an earlier build sends the two as separate updates):
 * the next operator ends it without moving chips, and a teardown removes the
 * machine without a refund.
 *
 * TEARDOWN: a removed machine can still hold chips (a round's stake in escrow,
 * its own bankroll), and paying them out rewrites balances. So every session
 * that may manage the room queues the teardown (closeSlotMachine), and only
 * the room's operator, past its settling wait, pays the chips out and deletes
 * the machine's keys, in one transaction and in the take it began under: a
 * teardown never races a settle on another machine for the same player. A
 * session with a teardown queued takes the lease if nobody holds it, as for a
 * machine to operate, so a removal is torn down with nobody else present. A
 * removed machine holding no chips (paid out already, or never funded) is torn
 * down at once by whoever queued it: deleting its keys writes no balance.
 *
 * SPLITS: a Y.Map lease is not a mutex. Two sessions cut off from each other
 * could each take it and settle spins; when the docs merge, only one machine
 * value survives while both sessions' chip records do (a spin refunded or
 * paid on each side counts twice). Settling can't be made split-safe without an
 * authoritative ledger (the Registry-anchored chips), so a session on ANOTHER
 * device takes over a lease it has seen lapse only
 * OPERATOR_UNCLEAN_TAKEOVER_MS later, in case its holder is only cut off.
 * Tabs on one device share its local node, so they take over as soon as the
 * lease lapses (a reload, a closed tab). A session that stops operating
 * releases its lease, so a successor needn't wait; so does one leaving the
 * room, or the page (best effort on close). That window guards only a lease
 * this page has seen. One that sees no lease at all (cut off from the
 * operator) takes it at once and operates after the settling wait, which is
 * enough only where the two are connected: each sees the other's take, and
 * the merge keeps one. So a split of any length that begins before a device
 * has seen the other's lease can put two operators in one room; once it has,
 * only a split outlasting the window can.
 * A page back in the room on the room cache's copy takes no lease until the
 * room's state is in (croupier roomStateIn), nor does one whose doc holds part
 * of an update (casinoWhole), where a renewal parked there reads as none.
 *
 * CLOCKS: devices' clocks aren't synchronised, so a lease written on another
 * device is never judged by the expiry it claims: it lapses one
 * OPERATOR_LEASE_MS after this page last saw it renewed (leaseLapsesAt). Only
 * a tab on this device, which shares the clock, is also held to its own
 * expiry. The record is peer-writable: one claiming a far-future expiry holds
 * the room for one lease term, not forever.
 *
 * EARLIER BUILDS took a lease per machine (`slot-operator:<mid>`) and don't
 * read the room's. This build never writes those. While one is being renewed,
 * an earlier build is operating that machine, so this build operates nothing
 * in the room until the record lapses; a session that could operate then
 * deletes it, so it never holds up a later page. Every such record in the doc
 * counts, found through an index casinoDoc keeps, whatever machines the
 * room's layout listed at the last frame. RUN and the check before every
 * write (stillOperates) read those records afresh, so one that arrives
 * between two frames counts at once, even for a machine placed since. A read
 * returns at most LEGACY_SLOT_LEASE_READ_CAP of them, since any peer can
 * write such keys. While the doc holds more, one left unread may be live, so
 * this build operates nothing; a session that could operate deletes the
 * lapsed ones it read, a batch a term, until the rest fit.
 */
import {
  casinoDocEpoch,
  casinoWhole,
  clearLegacySlotOperatorLease,
  clearSlotMachineKeys,
  clearSlotOperatorLease,
  clearSlotPlayRequest,
  clearSlotReveal,
  drainSlotMachineFunding,
  hasSlotEscrow,
  slotMachineHoldsChips,
  readLegacySlotOperatorLease,
  readLegacySlotOperatorMachineIds,
  readSlotFundingConfig,
  readSlotMachineState,
  readSlotOddsConfig,
  readSlotOperatorLease,
  readSlotPlayRequests,
  readSlotReveal,
  readSlotSharedBankrollLease,
  releaseSlotSharedBankrollLease,
  refundSlotWager,
  reserveSlotWager,
  settleSlotWager,
  transactCasino,
  writeSlotMachineState,
  writeSlotOperatorLease,
} from './casinoDoc';
import type { SlotOperatorLease } from './casinoDoc';
import { canRunCroupier, roomStateIn } from './croupier';
import {
  commitSlotSeed,
  DEFAULT_PAYTABLE,
  deriveReelStops,
  hashSlotPaytable,
  initialSlotMachineState,
  randomSlotSeed,
  resolveSlot,
  SLOT_REQUEST_TTL_MS,
  SLOT_SPIN_MS,
  slotReserve,
  spinReels,
} from './games/slots';
import type {
  SlotFundingConfig,
  SlotMachineState,
  SlotPayEntry,
} from './games/slots';
import { getPlayerId } from './identity';

interface AcceptedSlotRound {
  docEpoch: number;
  requestId: string;
  player: string;
  playerCommit: string;
  houseSeed: string;
  houseCommit: string;
  round: number;
  acceptedAt: number;
  bet: number;
  funding: SlotFundingConfig;
  sharedLeaseToken: string | null;
  paytable: SlotPayEntry[];
}

interface SlotOperatorSession {
  docEpoch: number;
  playerId: string;
  /** This turn's token in the lease record, fresh for every take and kept
   *  across its renewals (SlotOperatorLease.tenure). */
  tenure: string;
  readyAt: number;
  renewedAt: number;
}

const settling = new Set<string>();
const accepting = new Set<string>();
const acceptedRounds = new Map<string, AcceptedSlotRound>();
/** Removed machines waiting for their teardown (TEARDOWN above), by the doc
 *  epoch of the room they were removed from. */
const pendingTeardowns = new Map<string, number>();
/** This session's turn as the room's operator, if it has one. */
let operator: SlotOperatorSession | null = null;
/** Machines this page runs by hand (a venture room): started from their
 *  service panel by `playerId`, in the room whose doc epoch is `docEpoch`. */
const manualMachines = new Map<string, { docEpoch: number; playerId: string }>();
const requestPolls = new Map<string, { docEpoch: number; checkedAt: number }>();
const requestFirstSeen = new Map<string, {
  docEpoch: number;
  requestId: string;
  seenAt: number;
}>();
const REVEAL_TIMEOUT_MS = 30_000;
const REQUEST_POLL_MS = 250;
const OPERATOR_LEASE_MS = 8_000;
const OPERATOR_LEASE_SETTLE_MS = 2_000;
const OPERATOR_LEASE_RENEW_MS = 3_000;
/** How much longer than a lapse a session on another device waits before
 *  taking over (see SPLITS above). */
export const OPERATOR_UNCLEAN_TAKEOVER_MS = 60_000;
const DEVICE_KEY = 'ssf-slot-operator-device';

/** One id per browser profile (localStorage), shared by its tabs. */
function loadDeviceId(): string {
  try {
    const stored = localStorage.getItem(DEVICE_KEY);
    if (stored && /^[0-9a-f-]{36}$/.test(stored)) return stored;
    const fresh = crypto.randomUUID();
    localStorage.setItem(DEVICE_KEY, fresh);
    return fresh;
  } catch {
    return crypto.randomUUID(); // private mode: this page is its own device
  }
}

const deviceId = loadDeviceId();
/** `<device>:<page load>` — the lease record's sessionId. */
const operatorSessionId = `${deviceId}:${crypto.randomUUID()}`;

/** This page's operator session id (`<device>:<page load>`). */
export function slotOperatorSession(): string {
  return operatorSessionId;
}

/** The room's lease as this page saw it in this room's doc: when it first
 *  saw the current record (`at` — the operator rewrites its record at every
 *  renewal, so this is when this page last saw the lease renewed). */
let leaseSeen: { id: string; at: number } | null = null;

/** Earlier builds' per-machine leases as this page saw them in this room's
 *  doc (EARLIER BUILDS above), by machine: when it first saw each record. */
const earlierBuildLeasesSeen = new Map<string, { id: string; at: number }>();

/** The machines the last room tick found this session operating, not merely
 *  winding down, in the doc it ran in. An accept checks it after each await:
 *  a machine whose run has ended meanwhile (the croupier gate closed, the run
 *  by hand stopped, the bankroll changed hands) takes no new wager. */
let operatedNow: { docEpoch: number; ids: ReadonlySet<string> } | null = null;

function isOperatedNow(machineId: string, docEpoch: number): boolean {
  return operatedNow?.docEpoch === docEpoch && operatedNow.ids.has(machineId);
}

/** The doc epoch of the room this session is leaving (leaveSlotMachineRoom):
 *  nothing there is operated or watched again, even while its last writes
 *  are being sent. The next room's doc has another epoch. */
let leavingDocEpoch: number | null = null;

function isLeavingRoom(): boolean {
  return leavingDocEpoch === casinoDocEpoch();
}

/**
 * When `lease` lapses as far as this page can tell, without comparing clocks
 * across devices (CLOCKS above): one OPERATOR_LEASE_MS after this page first
 * saw that exact record in this room's doc (what a previous room's doc showed
 * never counts). A tab on this device shares this clock, so its own expiry
 * counts too, though never past that.
 */
function leaseLapsesAt(lease: SlotOperatorLease, now: number): number {
  const heldUntil = seeLease(lease, now).at + OPERATOR_LEASE_MS;
  return isThisDevice(lease) ? Math.min(lease.expiresAt, heldUntil) : heldUntil;
}

/** Note the room's lease as this page sees it now (leaseSeen). Each take
 *  carries a new tenure, so a release and retake this page never saw the gap
 *  between still starts a full term. */
function seeLease(lease: SlotOperatorLease, now: number): { id: string; at: number } {
  // Scoped to the bound doc: another room's same record starts afresh.
  const id = `${casinoDocEpoch()}|${lease.playerId}|${lease.sessionId}|${lease.tenure ?? ''}|${lease.expiresAt}`;
  if (leaseSeen?.id !== id) leaseSeen = { id, at: now };
  return leaseSeen;
}

/** Whether a lease was written by a session on this device (its tabs share
 *  the clock and the local node). */
function isThisDevice(lease: SlotOperatorLease): boolean {
  return lease.sessionId.startsWith(`${deviceId}:`);
}

/** Earliest time this session may take `lease` over: when it lapses, plus
 *  the split window when it is another device's (SPLITS). */
function takeoverAt(lease: SlotOperatorLease, now: number): number {
  const lapsesAt = leaseLapsesAt(lease, now);
  return isThisDevice(lease) ? lapsesAt : lapsesAt + OPERATOR_UNCLEAN_TAKEOVER_MS;
}

/** Whether another session may still be operating the room's slot machines:
 *  until then, this session neither takes the lease nor starts a machine. */
function heldElsewhere(lease: SlotOperatorLease | null, now: number): boolean {
  return lease !== null
    && lease.sessionId !== operatorSessionId
    && now < takeoverAt(lease, now);
}

/**
 * Watch the earlier builds' per-machine leases in the room (EARLIER BUILDS),
 * and say whether one is operating a machine: a record this page saw written
 * or renewed within the last OPERATOR_LEASE_MS. A session that could operate
 * (`tidy`) deletes a lapsed one. Every lease the doc holds counts, found
 * through casinoDoc's index, whatever machines the room's layout listed at
 * the last frame: one for a machine placed since counts too. At most
 * LEGACY_SLOT_LEASE_READ_CAP are read; while the doc holds more, one of the
 * rest may be live, so this says one is operating.
 */
function watchEarlierBuilds(tidy: boolean, now: number): boolean {
  const docEpoch = casinoDocEpoch();
  const { machineIds, more } = readLegacySlotOperatorMachineIds();
  const read = new Set(machineIds);
  for (const machineId of [...earlierBuildLeasesSeen.keys()]) {
    if (!read.has(machineId)) earlierBuildLeasesSeen.delete(machineId);
  }
  let until = 0;
  for (const machineId of machineIds) {
    const lease = readLegacySlotOperatorLease(machineId);
    if (!lease) {
      earlierBuildLeasesSeen.delete(machineId);
      continue;
    }
    const id = `${docEpoch}|${lease.playerId}|${lease.sessionId}|${lease.expiresAt}`;
    let seen = earlierBuildLeasesSeen.get(machineId);
    if (seen?.id !== id) {
      seen = { id, at: now };
      earlierBuildLeasesSeen.set(machineId, seen);
    }
    const lapsesAt = seen.at + OPERATOR_LEASE_MS;
    if (now < lapsesAt) {
      until = Math.max(until, lapsesAt);
    } else if (tidy) {
      clearLegacySlotOperatorLease(machineId);
      earlierBuildLeasesSeen.delete(machineId);
    }
  }
  return more || now < until;
}

/** Whether an earlier build is operating a machine in this room now, read
 *  afresh from the doc, so a lease written or renewed since the last room
 *  tick counts, for any machine. Reads only: the room tick tidies lapsed
 *  records. */
function isEarlierBuildOperatingNow(now: number): boolean {
  return watchEarlierBuilds(false, now);
}

/** True while this session is the room's operator and holds a live lease,
 *  in its current take: a record naming this page with another take is not
 *  this page's lease. */
function ownsOperatorLease(playerId: string, now = Date.now()): boolean {
  const lease = readSlotOperatorLease();
  return operator?.docEpoch === casinoDocEpoch()
    && operator.playerId === playerId
    && lease?.playerId === playerId
    && lease.sessionId === operatorSessionId
    && lease.tenure === operator.tenure
    && lease.expiresAt > now;
}

/** True while this browser session operates the room's slot machines. */
export function isSlotOperator(now = Date.now()): boolean {
  return ownsOperatorLease(getPlayerId(), now);
}

/** Who would answer a pull on a machine now, as far as this page can tell:
 *  a session at work on it, or this page within a few seconds (`ready`); this
 *  page once another device's lease has run out (`starting`: see SPLITS);
 *  nobody (`away`), so a pull would only wait; or it can't tell (`unknown`),
 *  while the doc holds part of an update, where a lease rewritten in the
 *  part still to come reads as none (casinoWhole). */
export type SlotOperatorState = 'ready' | 'starting' | 'away' | 'unknown';

/**
 * That state for one machine, which only a session of its bankroll's owner
 * operates (ELECTION above). A lease held elsewhere counts until it lapses
 * (leaseLapsesAt). In a venture room it doesn't say which machines its holder
 * started by hand, so it counts for all of that player's; and while an earlier
 * build runs a machine here (EARLIER BUILDS), no page can tell which, so all
 * count. A pull those leave unanswered is withdrawn once it has waited long
 * enough (devices.ts).
 */
export function slotOperatorState(machineId: string, now = Date.now()): SlotOperatorState {
  if (isLeavingRoom()) return 'away';
  if (!casinoWhole()) return 'unknown';
  if (isEarlierBuildOperatingNow(now)) return 'ready';
  const playerId = getPlayerId();
  const ownerId = readSlotFundingConfig(machineId)?.ownerId;
  const manual = manualMachines.get(machineId);
  const runsHere = ownerId === playerId
    && (canRunCroupier() || (manual?.docEpoch === casinoDocEpoch() && manual.playerId === playerId));
  const lease = readSlotOperatorLease();
  if (lease && lease.sessionId !== operatorSessionId) {
    if (now < leaseLapsesAt(lease, now) && lease.playerId === ownerId) return 'ready';
    if (heldElsewhere(lease, now)) return runsHere ? 'starting' : 'away';
  }
  return runsHere ? 'ready' : 'away';
}

/**
 * Whether this session still operates the room in the same take of the lease
 * (`tenure`) as when a piece of work on a machine began, in the doc of
 * `docEpoch`. A round's accept, settle and refunds check it after their
 * awaits, just before they write: a session that has let the lease go (a room
 * it is leaving, a page put away in the back/forward cache, a lease lost or
 * lapsed) never writes behind whoever took over, and work begun under one
 * take never writes under a later one, which may still be in its settling
 * wait. The earlier builds' leases are read afresh too, so a renewal that
 * arrived while the work was paused stops it before the next frame does
 * (EARLIER BUILDS). The round stays on its machine, and that machine's next
 * operator finishes it. 📒 Nor does it write on a doc holding part of an
 * update that came in meanwhile (casinoWhole): a machine, its odds or a
 * stake rewritten in the part still to come reads as gone there, and chips
 * on a felt as free. The work is done again once the rest has come.
 */
function stillOperates(docEpoch: number, tenure: string): boolean {
  return operator !== null
    && operator.docEpoch === docEpoch
    && docEpoch === casinoDocEpoch()
    && operator.tenure === tenure
    && ownsOperatorLease(operator.playerId)
    && !isEarlierBuildOperatingNow(Date.now())
    && casinoWhole();
}

function takeOperatorLease(playerId: string, now: number): void {
  const tenure = crypto.randomUUID();
  writeSlotOperatorLease({
    playerId,
    sessionId: operatorSessionId,
    tenure,
    expiresAt: now + OPERATOR_LEASE_MS,
  });
  operator = {
    docEpoch: casinoDocEpoch(),
    playerId,
    tenure,
    readyAt: now + OPERATOR_LEASE_SETTLE_MS,
    renewedAt: now,
  };
}

/** Stop operating the room's slot machines here and, unless told to keep
 *  them, forget the machines this page runs by hand. The lease record goes
 *  too, so a successor needn't wait it out: a round still settling here
 *  writes nothing once this session no longer operates (stillOperates). */
function stopSlotOperator(forgetManualMachines = true): void {
  if (forgetManualMachines) manualMachines.clear();
  operatedNow = null;
  if (!operator) return;
  operator = null;
  requestPolls.clear();
  if (readSlotOperatorLease()?.sessionId === operatorSessionId) clearSlotOperatorLease();
}

/**
 * The room's election, once a frame (ELECTION above), for a session that has
 * machines to operate: take the lease when no other session may hold it,
 * renew it, or give it up once lost or lapsed. Returns the operator's player
 * id once it is past its settling wait, else null.
 */
function electSlotOperator(lease: SlotOperatorLease | null, playerId: string, now: number): string | null {
  if (!operator
    || operator.docEpoch !== casinoDocEpoch()
    || operator.playerId !== playerId) {
    if (heldElsewhere(lease, now)) {
      // Another session holds the lease: machines run by hand here, kept
      // across a lapse of this page's own lease, are forgotten, as when the
      // lease is taken from a take still running. RUN starts them again.
      manualMachines.clear();
      return null;
    }
    // 📒 No take on a doc holding part of an update, where another session's
    // renewal parked there reads as no lease, nor on the room cache's copy
    // before the room's state is in (roomStateIn): a spin on it may be one
    // another session has since refunded or settled.
    if (!casinoWhole() || !roomStateIn(now)) return null;
    takeOperatorLease(playerId, now);
    return null;
  }
  if (lease?.playerId !== playerId
    || lease.sessionId !== operatorSessionId
    || lease.tenure !== operator.tenure
    || lease.expiresAt <= now) {
    // Lost, lapsed (a tab that got no frames for a while), or rewritten with
    // another take (by a peer, or an old record of this page's own written
    // back): this take is over. A record naming this session goes now, and
    // the next frame takes the lease afresh, settling wait and all, if nobody
    // else has: machines run by hand are forgotten only once another session
    // holds the lease.
    stopSlotOperator(lease !== null && lease.sessionId !== operatorSessionId);
    return null;
  }
  if (now - operator.renewedAt >= OPERATOR_LEASE_RENEW_MS) {
    writeSlotOperatorLease({
      playerId,
      sessionId: operatorSessionId,
      tenure: operator.tenure,
      expiresAt: now + OPERATOR_LEASE_MS,
    });
    operator.renewedAt = now;
  }
  return now < operator.readyAt ? null : playerId;
}

/** A round this session accepted is still on the machine: its spin is the
 *  machine's current one. */
function isRoundSpinning(machineId: string, accepted: AcceptedSlotRound): boolean {
  const state = readSlotMachineState(machineId);
  return state?.phase === 'spinning'
    && state.requestId === accepted.requestId
    && state.player === accepted.player
    && state.fairness?.commits?.[1] === accepted.houseCommit;
}

/**
 * World calls this every frame, on every client, with the room's slot
 * machines, and whether this client may run machines by hand (a room owner
 * where nobody runs the croupier). It watches the room's lease, runs the
 * election for a session with machines to operate or tear down, then the
 * operator's work on each machine, the refund of any round it is winding
 * down, and the teardowns queued here.
 */
export function tickSlotMachineRoom(
  machineIds: readonly string[],
  manualAuthorized: boolean,
  now = Date.now(),
): void {
  // A room this session is leaving isn't operated again: its released lease
  // stays released while the release is being sent (leaveSlotMachineRoom).
  if (isLeavingRoom()) return;
  // Every client watches the lease's renewals, a frame at a time: that is how
  // it tells a live operator from a lapsed one (CLOCKS above).
  const lease = readSlotOperatorLease();
  if (!lease) leaseSeen = null;
  else if (lease.sessionId !== operatorSessionId) seeLease(lease, now);

  const auto = canRunCroupier();
  const docEpoch = casinoDocEpoch();
  const playerId = getPlayerId();
  // A teardown belongs to the room it was queued in, and a machine put back
  // before it ran is no longer to be torn down (TEARDOWN). A session that may
  // no longer manage the room tears nothing down: those that may queued the
  // same removals.
  for (const [machineId, removedIn] of [...pendingTeardowns]) {
    if (removedIn !== docEpoch || machineIds.includes(machineId)
      || !(auto || manualAuthorized)) pendingTeardowns.delete(machineId);
  }
  for (const [machineId, manual] of manualMachines) {
    // Machines are run by hand only where nobody runs the croupier, by a room
    // owner, in the room and for the player they were started in and for.
    if (auto || !manualAuthorized
      || manual.docEpoch !== docEpoch
      || manual.playerId !== playerId
      || !machineIds.includes(machineId)) manualMachines.delete(machineId);
  }
  const earlierBuild = watchEarlierBuilds(auto || manualAuthorized, now);
  if (earlierBuild) {
    // An earlier build is operating a machine here: it doesn't read this
    // lease, so any work here could settle alongside it (EARLIER BUILDS).
    stopSlotOperator();
    return;
  }
  // A round of a machine that has left the room is done with here: nobody
  // operates that machine again. (A teardown refunds its stake from the
  // machine's own record.)
  for (const machineId of [...acceptedRounds.keys()]) {
    if (!machineIds.includes(machineId)
      && !settling.has(machineId) && !accepting.has(machineId)) acceptedRounds.delete(machineId);
  }
  // A removed machine holding no chips is torn down at once: deleting its keys
  // writes no balance. One still holding chips waits for the room's operator
  // (TEARDOWN), and so does any while the doc holds part of an update, where
  // a machine rewritten in the part still to come reads as holding nothing.
  const teardowns: string[] = [];
  for (const machineId of [...pendingTeardowns.keys()]) {
    if (!casinoWhole() || slotMachineHoldsChips(machineId)) {
      teardowns.push(machineId);
    } else {
      clearSlotMachineKeys(machineId);
      pendingTeardowns.delete(machineId);
    }
  }
  const operated = machineIds.filter((machineId) =>
    (auto || manualMachines.has(machineId))
    && readSlotFundingConfig(machineId)?.ownerId === playerId);
  const windingDown: string[] = [];
  for (const machineId of machineIds) {
    if (operated.includes(machineId)) continue;
    if (settling.has(machineId) || accepting.has(machineId)) {
      windingDown.push(machineId); // still at work on it: keep the lease
      continue;
    }
    const accepted = currentAcceptedRound(machineId);
    if (!accepted) continue;
    if (isRoundSpinning(machineId, accepted)) windingDown.push(machineId);
    // Refunded or settled meanwhile by another operator: nothing left here.
    else acceptedRounds.delete(machineId);
  }
  if (operated.length === 0 && windingDown.length === 0 && teardowns.length === 0) {
    // Nothing to operate or tear down: let the lease go, so another player's
    // machines needn't wait it out.
    stopSlotOperator();
    return;
  }
  const operatorId = electSlotOperator(lease, playerId, now);
  if (operatorId === null || !operator) return;
  // 📒 No work on a doc holding part of an update: a machine or a stake
  // rewritten in the part still to come reads as gone there, and chips on a
  // felt may read as free (casinoDoc spendableChips). It waits for the rest.
  if (!casinoWhole()) return;
  operatedNow = { docEpoch, ids: new Set(operated) };
  // Work started now belongs to this take of the lease (stillOperates).
  const { tenure } = operator;
  for (const machineId of operated) tickSlotMachine(machineId, operatorId, tenure);
  for (const machineId of windingDown) {
    const accepted = currentAcceptedRound(machineId);
    if (!accepted || accepting.has(machineId)) continue;
    runTerminal(machineId, 'operator-change refund', () => windDownRound(machineId, accepted, tenure));
  }
  for (const machineId of teardowns) {
    if (accepting.has(machineId)) continue;
    runTerminal(machineId, 'close', () => closeSlotMachineManaged(machineId, tenure));
  }
}

/** Refund a round this session accepted on a machine it no longer operates
 *  (WIND-DOWN above). One attempt: a round whose refund can't be made (its
 *  escrow is already gone) isn't held here, and the machine's next operator
 *  finds its spin like any other it didn't accept. A refund put off for the
 *  rest of an update is still this session's: the next tick on a whole doc
 *  tries again, the lease held meanwhile. */
async function windDownRound(
  machineId: string,
  accepted: AcceptedSlotRound,
  tenure: string,
): Promise<void> {
  let waits = false;
  try {
    waits = await cancelForHouseCommit(machineId, readSlotMachineState(machineId), tenure);
  } finally {
    if (!waits && acceptedRounds.get(machineId) === accepted) acceptedRounds.delete(machineId);
  }
}

/**
 * Start or stop running a machine by hand (its service panel, in a venture
 * room). Starting needs its bankroll to be this player's, and neither another
 * session nor an earlier build to be operating the room's slots, as the doc
 * reads now; this session then takes the room's lease at once. Stopping waits
 * for the machine's round to finish; the room tick lets the lease go once this
 * page runs no machine.
 */
export function setManualSlotMachineRunning(
  machineId: string,
  playerId: string,
  running: boolean,
  now = Date.now(),
): boolean {
  if (!running) {
    if (accepting.has(machineId)
      || currentAcceptedRound(machineId)
      || readSlotMachineState(machineId)?.phase === 'spinning') return false;
    manualMachines.delete(machineId);
    return true;
  }
  if (isLeavingRoom()
    || readSlotFundingConfig(machineId)?.ownerId !== playerId
    || isEarlierBuildOperatingNow(now)
    || heldElsewhere(readSlotOperatorLease(), now)
    || !casinoWhole() || !roomStateIn(now)) return false;
  manualMachines.set(machineId, { docEpoch: casinoDocEpoch(), playerId });
  if (!ownsOperatorLease(playerId, now)) takeOperatorLease(playerId, now);
  return true;
}

export function isManualSlotMachineRunning(machineId: string, playerId: string): boolean {
  const manual = manualMachines.get(machineId);
  return manual?.docEpoch === casinoDocEpoch()
    && manual.playerId === playerId
    && ownsOperatorLease(playerId)
    && readSlotFundingConfig(machineId)?.ownerId === playerId;
}

function currentAcceptedRound(machineId: string): AcceptedSlotRound | undefined {
  const accepted = acceptedRounds.get(machineId);
  if (accepted?.docEpoch === casinoDocEpoch()) return accepted;
  if (accepted) acceptedRounds.delete(machineId);
  return undefined;
}

function releaseAcceptedFundingLease(
  machineId: string,
  accepted: AcceptedSlotRound | undefined,
): void {
  if (accepted?.sharedLeaseToken) {
    releaseSlotSharedBankrollLease(machineId, accepted.sharedLeaseToken);
  }
}

function sharedFundingLeaseToken(
  machineId: string,
  funding: SlotFundingConfig | undefined,
  accepted?: AcceptedSlotRound,
  stateToken?: string | null,
): string | undefined {
  if (funding?.mode !== 'shared') return undefined;
  if (accepted?.sharedLeaseToken) return accepted.sharedLeaseToken;
  if (stateToken) return stateToken;
  const lease = readSlotSharedBankrollLease();
  return lease?.machineId === machineId
    ? lease.token
    : undefined;
}

async function ensureTerminalFundingLease(
  machineId: string,
  funding: SlotFundingConfig,
  token: string | undefined,
): Promise<boolean> {
  void machineId;
  void token;
  // Shared wagering is disabled. Never mutate a legacy shared escrow under
  // the old LWW lease; recovery requires an authoritative migration path.
  return funding.mode !== 'shared';
}

function runTerminal(
  machineId: string,
  label: string,
  action: () => Promise<unknown>,
): void {
  if (settling.has(machineId)) return;
  settling.add(machineId);
  action()
    .catch((err) => console.error(`[slots] ${label} failed:`, err))
    .finally(() => settling.delete(machineId));
}

function tickSlotMachine(machineId: string, operatorId: string, tenure: string): void {
  if (settling.has(machineId) || accepting.has(machineId)) return;
  const state = readSlotMachineState(machineId);
  let activeAccepted = currentAcceptedRound(machineId);
  if (activeAccepted
    && (state?.phase !== 'spinning'
      || state.requestId !== activeAccepted.requestId
      || state.player !== activeAccepted.player)) {
    if (state?.phase === 'spinning' || !hasSlotEscrow(machineId)) {
      // Resolved without this session (a lease it lost for a while): another
      // round is spinning here, whose escrow this is, or nothing is locked.
      // Nothing of this round is left to refund.
      acceptedRounds.delete(machineId);
      activeAccepted = undefined;
    } else {
      // No spin shown, and a stake still locked. An operator locks a stake and
      // publishes its spin in one transaction (accept), so this stake is this
      // round's own, and its spin was overwritten while the stake was locked.
      runTerminal(machineId, 'state-change refund', () =>
        cancelForHouseCommit(machineId, state, tenure));
      return;
    }
  }
  if (readSlotFundingConfig(machineId)?.ownerId !== operatorId) return;
  if (state?.phase === 'spinning' && state.funding?.ownerId !== operatorId) {
    runTerminal(machineId, 'funding-owner transfer refund', () =>
      cancelForHouseCommit(machineId, state, tenure));
    return;
  }
  if (state?.phase === 'spinning') {
    const player = state.player;
    const houseCommit = state.fairness?.commits?.[1];
    const accepted = activeAccepted;
    // A spin this session didn't accept is refunded, and so is one with no
    // stake locked, which ends without moving chips (TERMINAL WRITES above).
    if (!player || !state.requestId || !houseCommit
      || !accepted
      || accepted.requestId !== state.requestId
      || accepted.player !== player
      || accepted.houseCommit !== houseCommit
      || !hasSlotEscrow(machineId)) {
      runTerminal(machineId, 'house-commit refund', () =>
        cancelForHouseCommit(machineId, state, tenure));
      return;
    }
    let reveal = readSlotReveal(machineId, player);
    if (reveal?.requestId === state.requestId && reveal.houseCommit !== houseCommit) {
      clearSlotReveal(machineId, player);
      reveal = null;
    }
    if (!reveal || reveal.requestId !== state.requestId) {
      if (Date.now() - accepted.acceptedAt >= REVEAL_TIMEOUT_MS) {
        runTerminal(machineId, 'reveal timeout', () =>
          settleRevealTimeout(machineId, state, accepted, tenure));
      }
      return;
    }
    if (Date.now() - accepted.acceptedAt < SLOT_SPIN_MS) return;
    runTerminal(machineId, 'settle', () =>
      settle(machineId, state, reveal.seed, accepted, tenure));
    return;
  }

  const now = Date.now();
  const docEpoch = casinoDocEpoch();
  const lastPoll = requestPolls.get(machineId);
  if (lastPoll?.docEpoch === docEpoch && now - lastPoll.checkedAt < REQUEST_POLL_MS) return;
  requestPolls.set(machineId, { docEpoch, checkedAt: now });
  const request = readSlotPlayRequests(machineId)[0];
  if (!request) {
    requestFirstSeen.delete(machineId);
    return;
  }
  let firstSeen = requestFirstSeen.get(machineId);
  if (firstSeen?.docEpoch !== docEpoch || firstSeen.requestId !== request.requestId) {
    firstSeen = { docEpoch, requestId: request.requestId, seenAt: now };
    requestFirstSeen.set(machineId, firstSeen);
  }
  if (now - firstSeen.seenAt > SLOT_REQUEST_TTL_MS) {
    clearSlotPlayRequest(machineId, request.player);
    requestFirstSeen.delete(machineId);
    writeSlotMachineState(machineId, {
      ...initialSlotMachineState(),
      phase: 'settled',
      round: (state?.round ?? 0) + 1,
      player: request.player,
      bet: request.bet,
      requestId: request.requestId,
      credited: 0,
      settledAt: now,
      failure: 'request-expired',
    });
    return;
  }
  accepting.add(machineId);
  accept(machineId, state, request, operatorId, tenure)
    .catch((err) => console.error('[slots] accept failed:', err))
    .finally(() => accepting.delete(machineId));
}

async function settleRevealTimeout(
  machineId: string,
  state: SlotMachineState,
  accepted: AcceptedSlotRound,
  tenure: string,
): Promise<void> {
  const token = accepted.sharedLeaseToken ?? undefined;
  if (!await ensureTerminalFundingLease(machineId, accepted.funding, token)) return;
  if (!stillOperates(accepted.docEpoch, tenure)) return;
  const refunded = transactCasino(() => {
    if (!refundSlotWager(
      machineId,
      accepted.player,
      accepted.bet,
      accepted.funding,
      token,
    )) return false;
    clearSlotReveal(machineId, accepted.player);
    writeSlotMachineState(machineId, {
      ...state,
      bet: accepted.bet,
      funding: accepted.funding,
      paytable: accepted.paytable,
      sharedLeaseToken: null,
      phase: 'settled',
      credited: 0,
      settledAt: Date.now(),
      failure: 'reveal-timeout',
    });
    return true;
  });
  if (!refunded) return;
  releaseAcceptedFundingLease(machineId, accepted);
  acceptedRounds.delete(machineId);
}

/** End a spin with its stake refunded (a round this session didn't accept,
 *  or whose house commit doesn't match). True when it wrote nothing because
 *  the doc holds part of an update: it is to be tried again once whole. */
async function cancelForHouseCommit(
  machineId: string,
  state: SlotMachineState | null,
  tenure: string,
): Promise<boolean> {
  const docEpoch = casinoDocEpoch();
  const accepted = currentAcceptedRound(machineId);
  const player = accepted?.player ?? state?.player;
  const bet = accepted?.bet ?? state?.bet;
  const funding = accepted?.funding ?? state?.funding;
  const sharedLeaseToken = sharedFundingLeaseToken(
    machineId,
    funding,
    accepted,
    state?.sharedLeaseToken,
  );
  const refund = player && bet && funding ? { player, bet, funding } : null;
  const fundingReady = !refund
    || await ensureTerminalFundingLease(machineId, refund.funding, sharedLeaseToken);
  // Nothing is written once this session no longer operates the room, nor
  // on a doc holding part of an update (stillOperates), which waits for the
  // rest: the one case the caller is told of.
  if (!stillOperates(docEpoch, tenure)) return !casinoWhole();
  // The refund and the settled state go out in one transaction (TERMINAL
  // WRITES above).
  const ended = transactCasino(() => {
    if (state?.player) clearSlotReveal(machineId, state.player);
    if (!fundingReady) return false;
    // No stake locked: the round was settled or refunded already, and only
    // its spin is left to end.
    if (refund && hasSlotEscrow(machineId) && !refundSlotWager(
      machineId,
      refund.player,
      refund.bet,
      refund.funding,
      sharedLeaseToken,
    )) return false;
    writeSlotMachineState(machineId, {
      ...(state ?? initialSlotMachineState()),
      ...(accepted ? {
        round: accepted.round,
        player: accepted.player,
        bet: accepted.bet,
        requestId: accepted.requestId,
        acceptedAt: accepted.acceptedAt,
        funding: accepted.funding,
        paytable: accepted.paytable,
      } : {}),
      phase: 'settled',
      credited: 0,
      settledAt: Date.now(),
      failure: 'invalid-house-commit',
      sharedLeaseToken: null,
    });
    return true;
  });
  if (!ended) return false;
  if (sharedLeaseToken) releaseSlotSharedBankrollLease(machineId, sharedLeaseToken);
  acceptedRounds.delete(machineId);
  return false;
}

async function accept(
  machineId: string,
  state: SlotMachineState | null,
  request: ReturnType<typeof readSlotPlayRequests>[number],
  operatorId: string,
  tenure: string,
): Promise<void> {
  const docEpoch = casinoDocEpoch();
  const houseSeed = randomSlotSeed();
  const houseCommit = await commitSlotSeed(houseSeed);
  if (docEpoch !== casinoDocEpoch()) return;
  const queued = readSlotPlayRequests(machineId)
    .find((candidate) => candidate.player === request.player);
  const current = readSlotMachineState(machineId);
  if (queued?.requestId !== request.requestId
    || current?.phase === 'spinning'
    || !stillOperates(docEpoch, tenure)
    || !isOperatedNow(machineId, docEpoch)
    || readSlotFundingConfig(machineId)?.ownerId !== operatorId) return;
  const funding = readSlotFundingConfig(machineId);
  if (!funding) return;
  if (funding.mode === 'shared') {
    clearSlotPlayRequest(machineId, request.player);
    requestFirstSeen.delete(machineId);
    writeSlotMachineState(machineId, {
      ...initialSlotMachineState(),
      phase: 'settled',
      round: (current?.round ?? state?.round ?? 0) + 1,
      player: request.player,
      bet: request.bet,
      requestId: request.requestId,
      credited: 0,
      settledAt: Date.now(),
      funding,
      failure: 'shared-funding-unavailable',
    });
    return;
  }
  const leaseQueued = readSlotPlayRequests(machineId)
    .find((candidate) => candidate.player === request.player);
  const leaseCurrent = readSlotMachineState(machineId);
  const leaseFunding = readSlotFundingConfig(machineId);
  if (docEpoch !== casinoDocEpoch()
    || leaseQueued?.requestId !== request.requestId
    || leaseCurrent?.phase === 'spinning'
    || leaseFunding?.mode !== funding.mode
    || leaseFunding.ownerId !== funding.ownerId
    || !stillOperates(docEpoch, tenure)
    || !isOperatedNow(machineId, docEpoch)
    || leaseFunding.ownerId !== operatorId) {
    return;
  }
  const paytable = (readSlotOddsConfig(machineId)?.paytable ?? DEFAULT_PAYTABLE)
    .map((entry) => ({ ...entry, symbols: [...entry.symbols] as typeof entry.symbols }));
  const paytableHash = await hashSlotPaytable(paytable);
  // 📒 The odds read again only on a whole doc (stillOperates below checks
  // after this hash too): a rewrite of them in the part still to come reads
  // as the default paytable, and the request would be refused as odds
  // changed. It waits for the rest.
  if (!casinoWhole()) return;
  const latestPaytable = readSlotOddsConfig(machineId)?.paytable ?? DEFAULT_PAYTABLE;
  const latestPaytableHash = await hashSlotPaytable(latestPaytable);
  const postHashQueued = readSlotPlayRequests(machineId)
    .find((candidate) => candidate.player === request.player);
  const postHashState = readSlotMachineState(machineId);
  const postHashFunding = readSlotFundingConfig(machineId);
  if (docEpoch !== casinoDocEpoch()
    || postHashQueued?.requestId !== request.requestId
    || postHashState?.phase === 'spinning'
    || postHashFunding?.mode !== funding.mode
    || postHashFunding.ownerId !== funding.ownerId
    || !stillOperates(docEpoch, tenure)
    || !isOperatedNow(machineId, docEpoch)
    || postHashFunding.ownerId !== operatorId) {
    return;
  }
  const round = (postHashState?.round ?? state?.round ?? 0) + 1;
  if (paytableHash !== request.paytableHash
    || latestPaytableHash !== paytableHash) {
    clearSlotPlayRequest(machineId, request.player);
    requestFirstSeen.delete(machineId);
    writeSlotMachineState(machineId, {
      ...initialSlotMachineState(),
      phase: 'settled',
      round,
      player: request.player,
      bet: request.bet,
      requestId: request.requestId,
      credited: 0,
      settledAt: Date.now(),
      funding,
      paytable,
      failure: 'odds-changed',
      sharedLeaseToken: null,
    });
    return;
  }
  clearSlotPlayRequest(machineId, request.player);
  requestFirstSeen.delete(machineId);
  const acceptedAt = Date.now();
  const accepted: AcceptedSlotRound = {
    docEpoch,
    requestId: request.requestId,
    player: request.player,
    playerCommit: request.playerCommit,
    houseSeed,
    houseCommit,
    round,
    acceptedAt,
    bet: request.bet,
    funding,
    sharedLeaseToken: null,
    paytable,
  };
  // The stake is locked and the spin published in one transaction, so no peer
  // ever sees this round's escrow without its spin (the stale-round rule in
  // tickSlotMachine reads a lone escrow as the round's own).
  const reserve = transactCasino(() => {
    const locked = reserveSlotWager(
      machineId,
      request.player,
      request.bet,
      funding,
      slotReserve(request.bet, paytable),
    );
    if (locked !== 'ok') return locked;
    acceptedRounds.set(machineId, accepted);
    writeSlotMachineState(machineId, {
      ...initialSlotMachineState(),
      phase: 'spinning',
      round,
      player: request.player,
      bet: request.bet,
      requestId: request.requestId,
      houseSeed: null,
      acceptedAt,
      funding,
      paytable,
      sharedLeaseToken: null,
      fairness: { mode: 'commit-reveal', commits: [request.playerCommit, houseCommit] },
    });
    return locked;
  });
  if (reserve !== 'ok') {
    writeSlotMachineState(machineId, {
      ...initialSlotMachineState(),
      phase: 'settled',
      round,
      player: request.player,
      bet: request.bet,
      requestId: request.requestId,
      credited: 0,
      settledAt: Date.now(),
      funding,
      paytable,
      failure: reserve,
      sharedLeaseToken: null,
    });
  }
}

async function settle(
  machineId: string,
  state: SlotMachineState,
  playerSeed: string,
  accepted: AcceptedSlotRound,
  tenure: string,
): Promise<void> {
  const actualPlayerCommit = await commitSlotSeed(playerSeed);
  if (accepted.docEpoch !== casinoDocEpoch()) {
    if (acceptedRounds.get(machineId) === accepted) acceptedRounds.delete(machineId);
    return;
  }
  const current = readSlotMachineState(machineId);
  if (current?.phase !== 'spinning' || current.requestId !== state.requestId) return;
  if (acceptedRounds.get(machineId) !== accepted
    || current.fairness?.commits?.[1] !== accepted.houseCommit) {
    await cancelForHouseCommit(machineId, state, tenure);
    return;
  }
  if (actualPlayerCommit !== accepted.playerCommit) {
    if (stillOperates(accepted.docEpoch, tenure)) clearSlotReveal(machineId, accepted.player);
    return;
  }
  const seeds = await deriveReelStops(
    playerSeed,
    accepted.houseSeed,
    machineId,
    accepted.round,
  );
  if (accepted.docEpoch !== casinoDocEpoch()) {
    if (acceptedRounds.get(machineId) === accepted) acceptedRounds.delete(machineId);
    return;
  }
  if (readSlotMachineState(machineId)?.requestId !== state.requestId) return;
  const result = spinReels(seeds);
  const resolution = resolveSlot(
    result,
    accepted.bet,
    accepted.paytable,
  );
  const latest = readSlotMachineState(machineId);
  if (latest?.phase !== 'spinning' || latest.requestId !== state.requestId) return;
  if (acceptedRounds.get(machineId) !== accepted
    || latest.fairness?.commits?.[1] !== accepted.houseCommit) {
    await cancelForHouseCommit(machineId, state, tenure);
    return;
  }
  const token = accepted.sharedLeaseToken ?? undefined;
  if (!await ensureTerminalFundingLease(machineId, accepted.funding, token)) return;
  if (!stillOperates(accepted.docEpoch, tenure)) return;
  const terminalState = readSlotMachineState(machineId);
  if (terminalState?.phase !== 'spinning'
    || terminalState.requestId !== state.requestId
    || acceptedRounds.get(machineId) !== accepted
    || terminalState.fairness?.commits?.[1] !== accepted.houseCommit) return;
  // The payout and the settled state go out in one transaction (TERMINAL
  // WRITES above).
  const settled = transactCasino(() => {
    const paid = settleSlotWager(
      machineId,
      accepted.player,
      accepted.funding,
      resolution.credited,
      token,
    );
    if (!paid && !settleSlotWager(
      machineId,
      accepted.player,
      accepted.funding,
      0,
      token,
    )) return false;
    writeSlotMachineState(machineId, {
      ...state,
      player: accepted.player,
      bet: accepted.bet,
      houseSeed: accepted.houseSeed,
      funding: accepted.funding,
      paytable: accepted.paytable,
      phase: 'settled',
      seeds,
      result,
      credited: paid ? resolution.credited : 0,
      settledAt: Date.now(),
      ...(paid ? {} : { failure: 'insufficient-bankroll' as const }),
      sharedLeaseToken: null,
      fairness: {
        mode: 'commit-reveal',
        commits: [accepted.playerCommit, accepted.houseCommit],
        seeds: [playerSeed, accepted.houseSeed],
      },
    });
    clearSlotReveal(machineId, accepted.player);
    return true;
  });
  if (!settled) return;
  releaseAcceptedFundingLease(machineId, accepted);
  acceptedRounds.delete(machineId);
}

/**
 * A removed machine. Every client that sees the removal stops operating it
 * here, and one that may manage the room queues its teardown for this room's
 * doc (TEARDOWN above). The room tick tears it down: at once when it holds no
 * chips, otherwise as the room's operator past its settling wait, so the
 * payout never races a settle. The room's lease isn't this machine's: the room
 * tick lets it go once this session has nothing left to operate or tear down.
 */
export function closeSlotMachine(
  machineId: string,
  canManage = canRunCroupier(),
): void {
  manualMachines.delete(machineId);
  requestPolls.delete(machineId);
  requestFirstSeen.delete(machineId);
  earlierBuildLeasesSeen.delete(machineId);
  // No longer operated here from now on, not just from the next room tick: an
  // accept paused at an await takes no new wager on it (operatedNow).
  if (operatedNow?.ids.has(machineId)) {
    const ids = new Set(operatedNow.ids);
    ids.delete(machineId);
    operatedNow = { docEpoch: operatedNow.docEpoch, ids };
  }
  // A room this session is leaving is left to the sessions still in it.
  if (!canManage || isLeavingRoom()) {
    pendingTeardowns.delete(machineId);
    return;
  }
  pendingTeardowns.set(machineId, casinoDocEpoch());
}

/** A queued teardown, run by the room's operator (TEARDOWN): refund a round's
 *  stake, return the machine's bankroll to its owner, and delete its keys. One
 *  attempt, in the take it began under. A machine whose chips can't all be
 *  accounted for keeps its keys, chips and all, rather than holding the room's
 *  lease: a stake locked with no round to refund it by (an earlier build's
 *  stake whose spin never arrived, an unreadable spin), a stake that can't be
 *  refunded, or a bankroll its owner can't be credited. */
async function closeSlotMachineManaged(machineId: string, tenure: string): Promise<void> {
  const docEpoch = casinoDocEpoch();
  const forget = (): void => {
    if (pendingTeardowns.get(machineId) === docEpoch) pendingTeardowns.delete(machineId);
  };
  const state = readSlotMachineState(machineId);
  const accepted = currentAcceptedRound(machineId);
  let refund: {
    player: string;
    bet: number;
    funding: SlotFundingConfig;
    token: string | undefined;
  } | null = null;
  if (accepted) {
    const token = accepted.sharedLeaseToken ?? undefined;
    if (!await ensureTerminalFundingLease(machineId, accepted.funding, token)) return forget();
    refund = { player: accepted.player, bet: accepted.bet, funding: accepted.funding, token };
  } else if (state?.phase === 'spinning' && state.player && state.bet && state.funding) {
    const token = sharedFundingLeaseToken(
      machineId,
      state.funding,
      undefined,
      state.sharedLeaseToken,
    );
    if (!await ensureTerminalFundingLease(machineId, state.funding, token)) return forget();
    refund = { player: state.player, bet: state.bet, funding: state.funding, token };
  }
  // Paying out rewrites balances: only this session's take of the room's
  // lease may, and only while it lasts (and on a whole doc: the teardown
  // stays pending until the rest comes).
  if (!stillOperates(docEpoch, tenure)) return;
  forget();
  // The refund and the machine's removal go out in one transaction (TERMINAL
  // WRITES above). With no stake locked there is nothing to refund; a stake
  // locked with no round to refund it by stays, and the machine with it.
  const closed = transactCasino(() => {
    if (hasSlotEscrow(machineId) && (!refund || !refundSlotWager(
      machineId,
      refund.player,
      refund.bet,
      refund.funding,
      refund.token,
    ))) return false;
    if (!drainSlotMachineFunding(machineId)) return false;
    clearSlotMachineKeys(machineId);
    return true;
  });
  if (!closed) return;
  if (!accepted && refund?.token) releaseSlotSharedBankrollLease(machineId, refund.token);
  releaseAcceptedFundingLease(machineId, accepted);
  acceptedRounds.delete(machineId);
}

/** Stop operating here and release the room's lease if this session holds
 *  it, so another tab or device needn't wait it out. A round still settling
 *  here writes nothing more (stillOperates), even on a page restored from the
 *  back/forward cache: whoever takes over finds its spin and refunds it. */
export function releaseSlotOperatorLease(): void {
  operator = null;
  operatedNow = null;
  requestPolls.clear();
  manualMachines.clear();
  if (readSlotOperatorLease()?.sessionId === operatorSessionId) clearSlotOperatorLease();
}

/**
 * Leaving the room (main.ts leaveRoom, while the room's doc is still bound):
 * release the lease if this session holds it, and operate or watch nothing
 * more in this room, so no frame takes the lease back while the release is
 * being sent. The next room's doc lifts this by its own epoch.
 */
export function leaveSlotMachineRoom(): void {
  leavingDocEpoch = casinoDocEpoch();
  releaseSlotOperatorLease();
  leaseSeen = null;
  earlierBuildLeasesSeen.clear();
  pendingTeardowns.clear();
}

/** How much this session is watching in the room (the room's lease, earlier
 *  builds' leases, removed machines waiting for their teardown): tests and
 *  debugging. */
export function slotOperatorWatchCount(): number {
  return (leaseSeen ? 1 : 0) + earlierBuildLeasesSeen.size + pendingTeardowns.size;
}

/** Rounds this session accepted in this room's doc and still holds: tests
 *  and debugging. */
export function slotRoundsInHand(): number {
  const docEpoch = casinoDocEpoch();
  let n = 0;
  for (const accepted of acceptedRounds.values()) if (accepted.docEpoch === docEpoch) n += 1;
  return n;
}

// Best effort on page close: the write may not flush. (A page restored from
// the back/forward cache simply takes the lease again.)
if (typeof window !== 'undefined') window.addEventListener('pagehide', releaseSlotOperatorLease);
