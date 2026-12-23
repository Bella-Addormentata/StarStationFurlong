/**
 * 🧮🎡 Computed roulette — this page's part (PR 2 of "Computed casino tables").
 *
 * A computed table has nobody in charge. Every page folds the same records
 * into the same rounds (computedFold.ts, counted by casinoDoc), and each one
 * does its share of moving the table along, on its own clock, from what it
 * has seen: it writes its player's slips, closes betting in its turn,
 * reveals its seeds, forfeits seeds that came too late, voids a round nobody
 * can finish, and puts back its own records when they go missing, and those
 * of rounds it played whose authors may have left (tickComputedTables). It
 * also reads the table's phase off the fold and its own clock, in the shape
 * the felt already draws (readComputedRoulette): no page writes a phase, so
 * no two pages can disagree about one for long, and none can stall the table
 * by leaving.
 *
 * THIS PAGE'S CLOCK. Every timer here runs from when this page first saw
 * something (seen): casinoDoc stamps each record as it arrives, and the first
 * time a duty or the view asks, the stamp is clamped to the page's clock as
 * it is now (a stamp later than now reads as now) and to its last wake (a
 * stamp from before the computer slept reads as the wake), then kept. A wake
 * (croupier tablesWakeCount), or a clock gone back by a second or more,
 * forgets every first-seen time, so a timer whose wait spanned a sleep starts
 * again from the wake: no page forfeits a seed it might have heard while it
 * slept, nor closes a window it never watched. The other side of that: what
 * a page found on waking (or on loading) reads as seen all at once, so of a
 * round decided meanwhile it can't tell which seeds came in time. It answers
 * no forfeit of a close it didn't watch come in, forfeits no void of one,
 * and flags no seed dropped (watchedClose): a seed that came minutes late
 * must not undo a round every page has shown.
 *
 * THE PHASES, first that applies: a chosen close still undecided is
 * "closing" (no more bets, waiting for seeds); a round a forfeit decided is
 * still "closing" until every page could have seen the late seeds (the grace
 * and a second more); a decided round is "settled" for SHOW_MS from when this
 * page saw it decided; then "betting" on the next round, whose window arms on
 * the first chip seen and runs the owner's bet time (croupier betWindowMs,
 * BET_WINDOW_MS at a table with none set) from then (or from the end of
 * the show, if later). A window that runs out with nothing on the felt
 * (every chip taken down) arms again on the next chip.
 *
 * THE DUTIES take turns by dutyRank: each due time adds STAGGER_MS per page
 * ranked ahead, so the best-ranked page online acts first and the rest stand
 * down once its record arrives (the fold picks one among rivals anyway).
 * Only a reveal runs on a doc holding part of an update, or on a page waiting
 * out a wake: a seed never hurts, and a page that holds one back forfeits.
 * Everything else waits for a whole doc, an awake page and checked
 * signatures (casinoWhole, tablesAwake, computedSettled), as a PR 1 settle
 * does. Every record this page signs is marked checked before it is written
 * (markComputedVerdict), so the recount never spends time on it.
 *
 * A PAGE THAT CAN'T HEAR THE ROOM doesn't forfeit for it. A forfeit beats a
 * full set of reveals, so one from a page that missed seeds only because its
 * own link stalled after a close (a wifi blip, the node's link to the host)
 * rewrites, as the link comes back, a round every other page showed. Such a
 * page hears nobody: no tick from any page, no update into its doc
 * (roomHearing.ts, which main.ts and casinoDoc tell). So a forfeit, and an
 * answer to one, goes only from a page that has heard the room all the way
 * from a lapse before the close to its write (heardAround: a close that
 * came in the burst as its link came back was not heard live, even if its
 * stamp is fresh); the rest is the others' to forfeit, or the abandon's to
 * void. And a page still missing a seed near the end of its grace asks the
 * room once for what it lacks (askDuty): an update lost on its way comes
 * back before the forfeit would drop it. In a room of two, a page whose
 * only peer sleeps hears nobody, so the round waits for the sleeper's seed
 * or the abandon. The seed is the other side of it: a full set of reveals
 * beats a void, so a seed that lands after the room voided the round
 * undoes a void every other page showed. So a page reveals for a void round
 * only when it watched that round's close live, hearing the room around it
 * (voidHolds, watchedLive); and a page back from a sleep, or from a spell
 * hearing nobody, holds its seed for a round it slept through with another
 * player's stake in it until it has heard the room again (wakeHolds), so
 * that a void it hadn't heard of yet stands. A round only its own player
 * bets in is a room of one: nobody else is there to void it, and its seed
 * goes at once.
 *
 * WHEN THE AUTHOR HAS LEFT. Any page can delete any record (the honest-client
 * model), and on a table players come and go, the author of a record is
 * often gone. Two things follow, and each has its answer. A round's close
 * deleted after its seeds went out leaves no page able to close the round
 * again (a seed out stands the close down): the stand-down lasts ABANDON_MS
 * from when this page first saw it (seedOutAt), then the round closes
 * afresh in turn, on fresh seeds (no commitment out is frozen again; the old
 * reveals open nothing the new close froze). And a record a decided round's
 * count rests on deleted after its result showed would undo the round, or
 * decide it otherwise, chips moving after the result was shown: so a page
 * whose player played the round keeps a copy of what it rests on (a WITNESS
 * copy), puts it back in its turn after the author's, and decides nothing
 * of the round again meanwhile (no forfeit, no answer, no abandon, nor a
 * trim past it); a page that only watched it trims nothing short of it for
 * MISSING_WAIT_MS, its witnesses' turns. Of a round still closing, or one
 * whose result waits (a forfeit's hold), only the frozen slips: nothing the
 * table decides moves past a slip its close froze, and one lost takes its
 * bettor out of the round, or undoes a forfeit that counted it (none comes
 * twice: the abandon would void it). The rest is the table's to decide
 * until the result shows, deletes and all (the seed-out stand-down, the
 * forfeit, the answer), and a copy taken then could only bring back what
 * the table has moved past. A trim makes what it covers final, copies and
 * all, and what a page saw played that the room didn't keep, it lets go of.
 *
 * TRIMS keep the doc small: once the last decided round shows, a page that
 * played it swaps the session (when it is long, heavy, or idle) for a
 * checkpoint of the nets so far and a fresh session holding the open
 * round's felts, in one transaction, so nobody's chips move. What this page
 * wrote of rounds the checkpoint covers it lets go of, seeds and all, and so
 * of rounds it saw played past it that the new session doesn't hold (the
 * other side of a split, or a trim that hadn't heard of them): those are
 * void, and put back they would only be played again. A table's ended
 * incarnation (removed, or switched off) is compacted the same way into a
 * checkpoint that says it ended, whose nets go on counting.
 *
 * THE SWITCH. The house, with the dev flag (computedTablesEnabled), turns a
 * roulette table computed from its ⚙ card at a quiet point: one transaction
 * ends the owner-run incarnation as a removal does and opens the computed
 * one (switchComputedOn); not while an earlier build drives the room's
 * tables (the lease's `build`), which would go on opening owner-run rounds
 * there. Back once no round is under way (switchComputedOff): a final
 * checkpoint ends the incarnation, its nets count on, and open felts are
 * free again. A page leaving the room first takes its player's felts down
 * (leaveComputedTables): a felt left behind is frozen, and forfeited. Only
 * those two (and a removal) end an incarnation: a switch a peer takes away
 * the pages running the table put back (putSwitchBack), and one a peer
 * writes alone, naming nothing the doc holds, the house's robot drops a
 * lapse on (croupier dropBareSwitch), or the house switches off at once
 * (the way back shows on its ⚙ card with or without the flag). A removal
 * ends the incarnation on the pages that run it; a table out of the room
 * whose switch is still on (an earlier build removed it, or no page of this
 * build heard the removal) every page ends a minute on (awayDuty).
 *
 * AT A CRAPS TABLE (PR 3) a round is one roll, and the fold carries the
 * table's state from roll to roll (computedCraps.ts: the point, every bet
 * that rides, who holds the dice). The incarnation's name says the game
 * (`k…`; roulette's are `c…`), and every slip read here goes through that
 * game's own reader (st.slipOf, st.keyOf). A slip holds the player's whole
 * felt, stamped with the state it was built on (basisOf) and the stand this
 * page's table session stands at (localStandOf), never the doc's seat
 * record. Riders put their riding bets down each roll someone plays
 * (rideDuty), and a page leaving writes a goodbye (`l: 1`) that lets the
 * window let go of it (leaveComputedTables), then writes nothing more. When
 * the dice's holder is in play, betting is followed by the wait for the
 * throw: their page closes the roll at its own fling (noteComputedFling),
 * every other page only once the wait is over (closeDue), and the closes,
 * the re-commits and the burned re-puts run whenever the roll's window has
 * started and no close is in (crapsDutyOn), not only while betting reads
 * open. A roll everyone on it has left, or one nobody closes, takes bets
 * again (build: the re-arms).
 */

import {
  askRoomForMissing,
  casinoDocEpoch,
  casinoRoomId,
  casinoWhole,
  checkpointLabelOf,
  computedCheckpointOf,
  computedCommitHouse,
  computedDeedHolder,
  computedGameMovedOf,
  computedPlayerOfKey,
  computedEndedIncs,
  computedFairOnlyBytes,
  computedFairOnlyEnded,
  computedFairOnlyForged,
  compactFairOnly,
  computedFairOnlyChecking,
  computedFairOnlyRecoveries,
  computedFairOnlyReturns,
  computedFoldOf,
  computedGameMovesOf,
  computedFairOnlyGames,
  computedGamesEnding,
  computedGamesHeldBy,
  deedHeldBy,
  deedOffersTo,
  computedRedecide,
  computedIncEnded,
  computedIncFor,
  computedIncOf,
  computedLiveTables,
  computedRecoveries,
  computedRecoveryPending,
  computedResolutionOf,
  computedRestorePending,
  computedRecoveryOn,
  computedRoomBytes,
  computedSeenAt,
  computedSessionForWrite,
  computedSettled,
  computedSlipDoubted,
  computedSwitchLost,
  computedTablePidBytes,
  computedTablePids,
  COMPUTED_MIN_BUILD,
  computedStandInHeard,
  computedVerdictOf,
  deleteFairOnlyForged,
  delegationHeld,
  delegationOf,
  fairSettingSeq,
  finalizeComputed,
  giveUpComputed,
  giveWayComputed,
  holdsDeed,
  HOUSE_ONLY_MIN_BUILD,
  houseHeardFrom,
  houseOnline,
  houseSetUp,
  houseSumBackedOff,
  isComputedTable,
  markComputedVerdict,
  notifyCasinoView,
  ownerRunChosen,
  putBackHouseRecords,
  putBackFairOnlyRecords,
  putBackFairOnlyTable,
  putComputedSwitchBack,
  readAllBets,
  readAllCrapsBets,
  readChips,
  readCrapsTableState,
  readFairSetting,
  readSeat,
  readSeats,
  readTableState,
  reopenComputedSession,
  reopenFairOnlySession,
  restoreComputedCheckpoint,
  switchIncOf,
  switchLeft,
  switchLeftFor,
  transactCasino,
  writeCheckpointAndTrim,
  writeComputedGone,
  writeComputedOff,
  writeComputedOn,
  writeDelegation,
  writeFairOnlyAdoption,
  writeFairOnlyEnd,
  writeFairOnlyOn,
  writeFairSetting,
  writeHouseSum,
  writeOwnerRunChosen,
} from './casinoDoc';
import type { ComputedRecovery, EndedComputed, FairOnlyEnded, FairOnlyForged, FairOnlyRecovery, RecoveryTrigger } from './casinoDoc';
import {
  abandonKey, asAbandon, asClose, asForfeit, asHouseCommit, asHouseReveal, asReveal, asSlipFor, canon, closeKey, dutyRank,
  forfeitKey, gameOfInc, houseCommitKey, houseRevealKey, houseRules, isPub, MAX_CHECKPOINT_PIDS, MAX_FROZEN, MAX_HELD_ROUNDS, MAX_SLIP_BETS, MAX_TABLE_PID_BYTES, MAX_TABLE_PIDS, nextSid, nextSid3, parseKey,
  recHash, revealKey, seedTable, signBytes, slipCommit, slipKeyFor, utf8Length,
} from './computedFold';
import type {
  AbandonRec, AnySlipRec, Checkpoint, CloseRec, CrapsSlipRec, Decision, Duty, FoldCtx, FoldResult, ForfeitRec, GameName, HouseSum, RecKind,
  RedecideCandidate, RevealRec, RoundView, SignedKind, SlipInfo,
} from './computedFold';
import {
  addedOver, basisOf, canonFelt, CARRY_POINTS, changeOk, EMPTY_CARRY, feltSum, isCanonFelt, MAX_RIDERS, minPerSpot, own, spotKey, TRIM_SEVEN_OUT_MIN,
} from './computedCraps';
import type { CrapsCarry, RollFate } from './computedCraps';
import { FAIR_ONLY_RV, faironlyInc, isFairOnlyInc, MAX_TRANSFERS, OFFER_SKEW_MS, sealCk, sealFin, sealXf } from './computedFairOnly';
import type { CkRec, DeedOffer, FinRec, XferRec } from './computedFairOnly';
import { HOUSE_HEARD_MS, roomSignBytes } from './computedHouse';
import type { DelegationRec } from './computedHouse';
import {
  BET_WINDOW_MS, betWindowMs, canRunCroupier, CRAPS_BET_WINDOW_MS, CRAPS_SHOOTER_MS, CRAPS_SHOW_MS, leaseIsOldBuild, refundAndClear, roomStateIn, setLocalClosing,
  SHOW_MS,
  TABLE_CLOCK_SLACK_MS, TABLE_LEASE_LAPSE_MS, tablesAwake, tablesWakeCount,
} from './croupier';
import { forgetSeed, keepSeed, keyFor, REVEAL_GRACE_MS, seedFor } from './fairTableSeeds';
import { isCrapsBet, MAX_BETS_PER_PLAYER } from './games/craps';
import type { CrapsBet, CrapsTableState } from './games/craps';
import type { TableSeedContext } from './games/diceFairness';
import { randomSeedHex } from './games/fairDice';
import { isRouletteBet } from './games/roulette';
import type { RouletteBet, RouletteTableState } from './games/roulette';
import { getPlayerId } from './identity';
import { getIdentityPub, signIdentity, verifyIdentityStrict } from './keypair';
import { offerSignBytes } from './offerBytes';
import type { TransferOffer } from './offerBytes';
import { setDeedRedeemed } from './offers';
import type { Resolution } from './computedFairOnlyAuth';
import { asDeedOffer, definedOffer } from './computedFairOnly';
import { localStandOf } from './localStands';
import type { HouseFold } from './nodeFingerprint';
import { heardThrough, noteClockRead } from './roomHearing';

// ── ⏱ Timing ─────────────────────────────────────────────────────────────────

/** The betting window once the first chip is seen, and the show beat after a
 *  decided round: the owner-run table's (croupier.ts). */
export { BET_WINDOW_MS, SHOW_MS };
/** The least a frozen bettor's seed is waited for (fairTableSeeds.ts). */
export { REVEAL_GRACE_MS };
/** Whether this page hears the room (roomHearing.ts: main.ts turns it on and
 *  tells it of each tick it hears; the specs reach it here, in each page's
 *  own load of the modules). */
export { HEARD_GAP_MS, listenToRoom, noteRoomHeard } from './roomHearing';
/** The most it is waited for, however late the seeds before it came. */
export const GRACE_MAX_MS = 10_000;
/** A seed seen inside the grace stretches it to this long after that seed. */
export const GRACE_PAD_MS = 1_500;
/** Each page ranked ahead for a duty puts this much on this page's turn. */
export const STAGGER_MS = 1_500;
/** A seed still missing this long before the least grace runs out is asked
 *  of the room (askDuty): the room's answer is in before the forfeit falls
 *  due. */
export const ASK_AHEAD_MS = 1_500;
/** A close nothing has decided for this long is voided (an abandon). */
export const ABANDON_MS = 30_000;
/** Felt changes within this of the last slip written are held, then one
 *  version goes for all of them. */
export const COALESCE_MS = 300;
/** A held felt goes at once from this long before the window's deadline. */
export const FLUSH_BEFORE_MS = 1_000;
/** How often this page looks for its own records gone missing. */
export const REPUT_MS = 1_000;
/** A table's duties run at most this often. */
export const TICK_MS = 200;
/** Trim pressure: rounds since the checkpoint, bytes of the session, of the
 *  room's sessions, and the least a session must weigh to be trimmed for the
 *  room's sake. */
export const TRIM_ROUNDS = 20;
export const TRIM_BYTES = 96 * 1024;
export const ROOM_BYTES = 384 * 1024;
export const ROOM_MIN_BYTES = 24 * 1024;
/** 🔒 A FAIR ONLY game's session holding this many kept bytes (FoldResult
 *  keptBytes less the felts of the open round no close has frozen, feltBytes:
 *  what anyone can put down, and a close is what moves out of the open round)
 *  pauses its closes (design §8.4 P3): no page trims a game, so the house's
 *  trim must come first. The room's FAIR ONLY games together pause at
 *  ROOM_BYTES. */
export const PAUSE_BYTES = 192 * 1024;
/** No new record for this long is pressure to trim too. */
export const IDLE_MS = 60_000;
/** A page none of the last round's bettors is on trims after this idle. */
export const TRIM_FALLBACK_MS = 240_000;
/** A frozen slip missing this long no longer holds a trim back, nor does a
 *  round this page saw decided that a delete took off the chain (its
 *  witnesses, if any are left, have put it back by then). */
export const MISSING_WAIT_MS = 30_000;
/** An ended incarnation's sessions are compacted this long after the end is
 *  seen, or after the fallback on a page with no slip in them. */
export const COMPACT_MS = 10_000;
export const COMPACT_FALLBACK_MS = 60_000;
/** A table whose switch is on, out of the room's tables this long on this
 *  page (awake, its doc whole and checked), is ended as its removal would
 *  have ended it (awayDuty). */
export const AWAY_MS = 60_000;
/** 🩹 A rewound or jumped checkpoint is put back this long after this page
 *  first saw it so (a deleted one, or junk, at once), in turn; a deleted
 *  session is opened again this long after, in turn; and the rounds of a
 *  session deleted for this long are given up (recoverDuty). */
export const RESTORE_WAIT_MS = 5_000;
export const OPEN_WAIT_MS = 5_000;
export const GIVE_UP_MS = 60_000;
/** A page whose key isn't among an incarnation's (ComputedRecovery pubs)
 *  waits this much more for its turn at a restore or a reopen; and no page
 *  waits more than RECOVERY_PLACES places (restores of one head write the
 *  same bytes, so pages writing at once cost the room only bandwidth). So a
 *  reopen comes well inside GIVE_UP_MS, whoever is listed. */
export const OUTSIDER_WAIT_MS = 15_000;
export const RECOVERY_PLACES = 8;
/** A put-back of a deleted or junk checkpoint waits this long after this
 *  page's last restore of it: a peer writing junk on every tick costs the
 *  room a checkpoint a second, not five. */
export const JUNK_GAP_MS = 1_000;
/** 🚩 A page whose restores of an incarnation's checkpoint are written over
 *  CONTESTED_COUNT times in a row by values that put a restore in motion
 *  again, with no CONTESTED_CALM_MS between them, says so on its ⚙ card
 *  until that long passes with none. It never stops restoring: no honest
 *  page writes a rewind or a jump over a restore for long (one that took a
 *  jump as its head drops it once the head it jumped over is back:
 *  casinoDoc noteCounted), so what keeps writing them over is a cheat, and
 *  a page that stopped would leave the table to it. */
export const CONTESTED_COUNT = 3;
export const CONTESTED_CALM_MS = 60_000;
/** 🔒 A page that has seen a FAIR ONLY game's records put back CONTESTED_COUNT
 *  times within CONTESTED_CALM_MS, by itself or by another page, and finds
 *  them gone again, puts none of that game back for this long (design B12, as
 *  an owner-signed checkpoint's put-back stands down: casinoDoc
 *  putBackHouseRecords), and says so on its ⚙ card (computedContested). It
 *  loses nothing by waiting: it holds the records and counts from them
 *  whatever the doc does, and what a put-back is for is the pages that come
 *  later. A checkpoint weighs up to MAX_CHECKPOINT_BYTES, and a peer that
 *  deletes one costs itself a few bytes: were each page to count only its own
 *  put-backs, a room of n pages would send CONTESTED_COUNT × n checkpoints for
 *  it before the last stood down. */
export const KEEP_BACKOFF_MS = 600_000;

/** A round a forfeit decided shows its result this long after the grace on
 *  this page ran out: every page has seen the seeds it was going to see. */
const RESULT_AFTER_GRACE_MS = 1_000;
/** The first in line trims this long after it saw the round decided (once
 *  its result shows): the decision has reached the room by then. */
const TRIM_AFTER_DECIDED_MS = 1_000;
/** The close a final checkpoint names when the incarnation ended before any
 *  round of it was decided (the fold counts no round after an end anyway). */
const NO_CLOSE = '0'.repeat(32);

// ── 🕰 This page's clock ─────────────────────────────────────────────────────

/** What this page has written, by key: put back byte for byte when it goes
 *  missing from the live session (the re-put). */
interface Mine {
  r: number;
  kind: RecKind;
  rec: object;
  /** canon(rec): what the session must hold under its key to hold it (a
   *  peer can write anything under any key). */
  bytes: string;
}

/** One cached view of a table, valid for one fold result and one clock
 *  generation until `validUntil` (the next phase boundary on this clock). */
interface ViewEntry {
  res: FoldResult;
  gen: number;
  builtAt: number;
  validUntil: number;
  view: ComputedRouletteState | ComputedCrapsState;
  /** What a phase change looks like: phase, round, deadline, spin key (at
   *  craps the roll key, the shooter and the stall). */
  key: string;
  /** The key of the first view built for this fold result: what listeners
   *  told of the result read (tellPhase). */
  firstKey: string;
  /** The last decided round (null for none), and whether it is on the live
   *  session's chain or only this page's copy from before a trim. */
  D: RoundView | null;
  onChain: boolean;
  /** The round whose frozen felts the view shows while closing. */
  holding: RoundView | null;
  bets?: Record<string, RouletteBet[]> | Record<string, CrapsBet[]>;
  /** This page's player's part in the round shown (computedMine). */
  mine?: ComputedMine;
  /** At craps, while the open roll's window has started: its end of
   *  betting, W (crapsDutyOn: the close turns take it from the view). */
  betEnd?: number;
}

/** The session's keys, by kind, round and (slips, reveals) pid, read once per
 *  fold result: the duties look up records by them. */
interface Scan {
  res: FoldResult;
  gen: number;
  ses: Session | null;
  /** The incarnation's slip reader (TableState slipOf). */
  slipOf: (v: unknown) => AnySlipRec | null;
  /** r → pid → keys */
  slips: Map<number, Map<string, string[]>>;
  reveals: Map<number, Map<string, string[]>>;
  /** r → keys */
  closes: Map<number, string[]>;
  forfeits: Map<number, string[]>;
  abandons: Map<number, string[]>;
  /** r → keys of the house's reveals and join records (a house table's). */
  houses: Map<number, string[]>;
  joins: Map<number, string[]>;
  /** When this page first saw the newest record in the session (lastSeenOf;
   *  undefined until asked, null for none). */
  last?: number | null;
  /** Whether a seed of the open round is out (seedOut; undefined until asked). */
  seedOut?: boolean;
  /** The pubs of the session's checked slips (checkedSlipPubs). */
  slipPubs?: Set<string>;
}

/** A copy this page keeps of a record a round's count rests on (a witness
 *  copy): the value as the session held it, its bytes once asked for, and
 *  when this page first saw the session lose it (null while it holds it). */
interface Copy {
  v: object;
  bytes?: string;
  missingAt: number | null;
}

/** A round this page's player is frozen in (noteWitness): the records its
 *  count rests on, to put back. */
interface Witnessed {
  r: number;
  /** The pubs that signed its present frozen slips: the turn order. */
  pubs: Set<string>;
  /** key → copy: each present bettor's frozen slip, and once its result has
   *  shown, the close, the seed counted for each revealed one, the deciding
   *  forfeit or abandon; at most 2 × MAX_FROZEN + 2. */
  copies: Map<string, Copy>;
  /** Which copy is the deciding forfeit's or abandon's (one at a time). */
  decider: string | null;
  /** The round as last noted whole: nothing new while it reads the same. */
  noted: string;
}

/** For one close: when this page first saw, for each frozen bettor, the
 *  reveal that opens their frozen slip (revealsSeen), kept once seen — a
 *  peer's delete at the moment a forfeit falls due doesn't make a seed seen
 *  in time a late one — and the scan it last looked at. */
interface Opened {
  r: number;
  at: Map<string, number>;
  sc: Scan | null;
}

type Session = NonNullable<ReturnType<typeof computedSessionForWrite>>;

/** Everything this page keeps of one computed incarnation of a table. */
interface TableState {
  t: string;
  inc: string;
  ctx: FoldCtx;
  /** The game its name says (gameOfInc), and that game's slip reader and
   *  slip key: every slip this page reads or writes of it goes through
   *  them, so no roulette reader ever reads a craps slip. */
  game: GameName;
  slipOf: (v: unknown) => AnySlipRec | null;
  keyOf: (rec: unknown) => string | null;
  /** When this page first saw each session key, on its clock (seen). */
  seen: Map<string, number>;
  /** By `<close>|<decision>`: when this page saw that round decided, and for
   *  a forfeit, when its result may show (showStart). */
  decided: Map<string, { r: number; at: number; show?: number }>;
  mine: Map<string, Mine>;
  /** Commitments this page has revealed or seen revealed (→ their round):
   *  never frozen again, nor reused for a slip. */
  burned: Map<string, number>;
  /** A felt held back by the coalescing, for round r; at craps with the
   *  stamp it was built on, and `ride` for rideDuty's stand rewrite (the
   *  felt as written, only the stand new: no change of the player's). */
  pending: { r: number; felt: RouletteBet[] | CrapsBet[]; basis?: string; ride?: true } | null;
  /** The last round whose close came while a felt of this page's was held
   *  back, and froze another (the status bar's "too late"), with the slip
   *  of this page's it froze ('' for none): a close of that round played
   *  again (past a checkpoint) that froze a felt written since is not; at
   *  craps, whether that felt added chips over what rode in (the ⚙ card's
   *  words). */
  lateFelt: { r: number; frozen: string } | null;
  lateAdded: boolean;
  /** This page's last slip written: round and when. */
  lastSlip: { r: number; at: number } | null;
  /** A window that ran out with nothing on the felt arms again only on a
   *  chip seen from `at` on. */
  rearm: { r: number; at: number } | null;
  /** When round r's window started on this page (windowOf) and how long it
   *  stays open, both kept for the round: a version that left the session (a
   *  trim) or one counted late doesn't move it. Gone with a re-arm, with
   *  every first-seen time, and with a checkpoint, unless it is for the round
   *  after it and this page never saw that round closed (noteResult). */
  window: { r: number; at: number; ms: number } | null;
  /** At craps: this page's own fling for round r (noteComputedFling), when
   *  and with which seed; never from the throw record. A re-show of the
   *  roll before forgets one made before it (buildCraps); a checkpoint, any
   *  but one for the roll after it that this page never saw closed
   *  (noteResult). */
  flung: { r: number; at: number; seed: number } | null;
  /** At craps: this page has said goodbye (leaveComputedTables), and
   *  writes no slip again until the doc is bound afresh or the page comes
   *  back from the back-forward cache. */
  left: boolean;
  /** At craps: how many times this page dropped changes of its player's
   *  because the roll before changed under them, held (flushDuty) or gone in
   *  (rideDuty writes the riding bets over them); the table's notice. Once
   *  for the changes since the last (noteUndone): `changes` counts the ones
   *  this page took for its player (held or written, or a goodbye's felt put
   *  back, or a version this page didn't write taken on as its own),
   *  `changesTold` what `changes` was at the last notice; `toldOver` the
   *  versions this page didn't write that it has told of or taken on (→
   *  their round); `undoneAway` a notice due once this page is back (it
   *  came as the page left). */
  undone: number;
  changes: number;
  changesTold: number;
  toldOver: Map<string, number>;
  undoneAway: boolean;
  /** At craps: what each decided roll on the chain came to as this page
   *  last saw it, and whether this page's player's slip on it was built on
   *  another state; and the last earlier roll this page saw change
   *  (noteChanged: the table's notice, counted by `seq`). */
  rolled: Map<number, { key: string; basis: boolean }>;
  changed: { seq: number; round: number; undid: [number, number] | null };
  tickedAt: number | null;
  reputAt: number | null;
  /** 🔒 When the table started this state's waits afresh (tableOf resumes it
   *  once the game the table plays moved to or from a FAIR ONLY one since the
   *  table was last served: a page-signed incarnation's state waits while a
   *  game is played, a game's while another is or the page-signed incarnation
   *  is), as after a wake; 0 before. No duty ran here meanwhile, so no seed
   *  could be revealed in the time that went by, and a first-seen time from
   *  before it would put the grace long past. */
  wakeAt: number;
  /** The last decided round this page saw on the chain: what the felt
   *  shows once a trim has taken the round out of the session, when it is
   *  the round the checkpoint kept (its close). */
  lastD: RoundView | null;
  lastRes: FoldResult | null;
  /** By how many chips the checkpoint that opened session `sid` differs
   *  from what this page had folded of those rounds (`chips`); of that, by
   *  how many in the nets, and at craps whether the table it hands on
   *  differs (its riding bets, point or dice's hands). `own`: how this page
   *  had the checkpoint's round decided (decisionSig) and its outcome (a
   *  pocket, or the dice; null: void), for the 🔒 check of a game's signed
   *  outcome (computedFairOnlyView); null when it had not seen it decided.
   *  `at`: the round, the close this page had for it and the nets it had
   *  counted to it, kept for a game's next checkpoint at the same round (a
   *  sweep, or its end: cpDiffOf), with at craps the table it had after it; null when it had not seen it decided. */
  cpDiff: {
    sid: string; chips: number; nets: number; carry: boolean; covered: 'unseen' | 'split' | 'same';
    own: { d: string; o: number | [number, number] | null } | null;
    at: { u: number; close: string; expect: ReadonlyMap<string, bigint>; carry: CrapsCarry | null } | null;
  } | null;
  /** 🩹 While the table counts a checkpoint that puts a restore in motion
   *  (noteResult): the head's session, the fold of it, and the keys of what
   *  this page had written into it; and the session the table last moved to
   *  meanwhile, with the keys this page held then (what it wrote since went
   *  into that session). */
  forged: { sid: string; res: FoldResult; mine: Set<string>; on: string; since: Set<string> } | null;
  /** 🏛️ D2: the owner-signed checkpoint this page last wrote for this table —
   *  the sid it opens (so the next trim of it carries the attestation's `a`
   *  on), and that `a` (how far back the checker has folded every round in).
   *  Null when this page isn't the deed holder, or the last trim failed a
   *  vouch condition (a fresh chain starts from the next base's `u`). */
  attested: { sid: string; a: number } | null;
  /** 🏛️ D2: a trim this page folded whose attestation the hearing gate held
   *  off (attestDuty: the page hadn't heard the room for IDLE_MS, so its view
   *  might be stale). noteResult retries it once the gate clears; a newer trim
   *  supersedes it, and it clears when the attestation runs. */
  pendingAttest: { was: FoldResult; res: FoldResult; played: number } | null;
  scan: Scan | null;
  view: ViewEntry | null;
  /** The phase listeners were last told of, for one fold result. */
  told: { res: FoldResult; key: string } | null;
  /** The ⚙ card's verdict; and each one it gave in the session, by its
   *  round's close: a trim that takes the rounds out of the session keeps
   *  the one on the round the checkpoint kept (noteResult). */
  check: { res: FoldResult; gen: number; out: ComputedRoundCheck | null } | null;
  checks: Map<string, ComputedRoundCheck>;
  /** By close hash and bettor (`<close>:<pid>`): when this page first saw
   *  that decided round with that bettor's frozen slip missing (a trim waits
   *  MISSING_WAIT_MS for each; one no longer missing is forgotten, so the
   *  same slip gone again, or another in its place, waits afresh). */
  missingAt: Map<string, number>;
  /** By close hash: the seeds seen opening its frozen slips (revealsSeen). */
  opened: Map<string, Opened>;
  /** When this page first saw round r's close stand down for a seed out
   *  (seedOut, with no tip and no close in): it closes ABANDON_MS on. */
  seedOutAt: { r: number; at: number } | null;
  /** The close this page last asked the room about (askDuty: once per close). */
  askedFor: string | null;
  /** By close hash: the rounds this page witnesses (noteWitness), and a
   *  count bumped whenever a copy comes or goes. */
  witness: Map<string, Witnessed>;
  witnessVer: number;
  /** By close: the keys of the copies the live session has lost, as of one
   *  fold result (witnessLost). */
  lost: { res: FoldResult; gen: number; ver: number; out: Map<string, string[]> } | null;
  /** The last round this page saw decided on the chain of session `sid`,
   *  and when it first saw the chain fall short of it since (noteChain): a
   *  delete took a round it saw played off the chain, and a trim waits. */
  decidedTo: { sid: string; r: number } | null;
  shortAt: number | null;
  /** By round: the close this page last saw decide it on the live
   *  session's chain; and the last round this page saw that close replaced
   *  by one that came after the round's seeds were out (the ⚙ card's flag:
   *  a modified game rewriting a round it has seen the seeds of). */
  chainClose: Map<number, string>;
  replaced: number | null;
  /** 🔒 At a FAIR ONLY game, by round: the close this page first saw a
   *  house reveal decide on the live session's chain; and when it first saw
   *  each thing an end waits for (fairSound), one wait for each: the chain
   *  short of a round it saw decided (by the round it reads to), such a
   *  round decided under another close (by round and close: the closer took
   *  their frozen slip away and laid another close of the round in), a
   *  frozen slip missing from a decided round (by close and bettor). */
  houseClose: Map<number, string>;
  gone: Map<string, number>;
}

/** The binding the per-table state belongs to, the wake count and clock
 *  last looked at, the time of the last wake (0 before any), and a
 *  generation every cached view and scan carries (bumped on a wake). And
 *  from when casinoDoc's arrival stamps are arrivals this page watched: the
 *  first look with the room's state in on this binding (null before; what
 *  the doc held by then came all at once), and the end of the lapse the
 *  page waits out after its last wake or clock gone back (croupier
 *  tablesAwake: its doc catching up; what came by then came all at once,
 *  and stamps up to the latest time read before it were taken before it). */
const clock = {
  epoch: -1, wakes: 0, last: null as number | null, wakeAt: 0, gen: 0, inAt: null as number | null, realFrom: 0,
};
/** By table: the state of the page-signed incarnation this page runs there
 *  (`c k r d`; a new one lets go of the last). */
const tables = new Map<string, TableState>();
/** 🔒 By `<tableId>:<inc>`: the state of each FAIR ONLY game this page plays
 *  (`p q`), apart from the page-signed incarnation's under the same table. A
 *  table may hold several games and a page-signed incarnation, and the one
 *  played changes as S9's choice moves with the deed (computedIncOf); what this
 *  page wrote for the others (its frozen slips, and the seeds behind them)
 *  waits for the day they are played again, so a state is let go only when its
 *  own game ends (compactDuty). */
const fairTables = new Map<string, TableState>();

/** Every state this page keeps: the page-signed incarnations' and the games'. */
function* allStates(): IterableIterator<TableState> {
  yield* tables.values();
  yield* fairTables.values();
}

/** The state of the game table `t` plays now (computedIncOf), if this page
 *  has looked at it: the game's own when that is a FAIR ONLY one, else the
 *  table's page-signed state (which may be of an incarnation the switch no
 *  longer names: a reader checks `inc`). */
function stateOf(t: string): TableState | undefined {
  const inc = computedIncOf(t);
  return inc !== null && isFairOnlyInc(inc) ? fairTables.get(`${t}:${inc}`) : tables.get(t);
}
/** 🏛️ The sids of the final checkpoints this page itself wrote (switch-off or
 *  compaction, finalizeComputed): D2 vouches for an end only when it is one of
 *  these (its own; a cheat's forged `e:1` carrying this page's key is not).
 *  Of the binding, so cleared when the doc rebinds (lookAtClock). */
const endedByMe = new Set<string>();
/** By `<tableId>:<inc>`: when this page first saw that incarnation ended
 *  with its sessions still in the doc (computedEndedIncs), on its clock. */
const endedAt = new Map<string, number>();
/** When compaction last looked (at most every TICK_MS). */
let compactedAt: number | null = null;
/** By `<tableId>:<inc>`: the live incarnations whose table was out of the
 *  room's tables at this page's last tick (awayDuty), and when this page
 *  first saw each so, awake, its doc whole and checked, on its clock. */
const away = new Set<string>();
const awayAt = new Map<string, number>();

/** By table: how many times its game had moved to or from a FAIR ONLY one
 *  (casinoDoc computedGameMovesOf) when this page last served its page-signed
 *  state (tableOf). Whatever state the table plays when that count is not the
 *  one now, one that waited or one made afresh, starts its waits afresh, as
 *  after a wake: a FAIR ONLY game was played meanwhile, and no duty of the
 *  page-signed state ran (nor all of a FAIR ONLY game's that was left: it is
 *  served on the side, serveLeftGames, and starts afresh when played again all
 *  the same). A state made after the game has no first-seen times of its own,
 *  either: the records it reads came to this page long ago, and a close among
 *  them would have its grace long past. Counted by the doc, not by a frame that
 *  looked at the table meanwhile: a table out of the room's list for the whole
 *  game, or a page whose first frame comes after it, resumes the same. Kept
 *  apart from the states: a page that was bound while the game was played has
 *  none. */
const servedMoves = new Map<string, number>();

/** Forget what table st was waiting on, so every wait starts again from now:
 *  its first-seen times, the rounds it saw decided, and each timer a wake
 *  would break (the window, the re-arm, the seed out, the ask, the chain that
 *  fell short, a copy gone missing). What the page kept for the table's
 *  sake (its slips, burned commitments, seeds) stays. */
function forgetWaits(st: TableState): void {
  st.seen.clear();
  st.decided.clear();
  st.rearm = null;
  st.window = null;
  st.flung = null;
  st.missingAt.clear();
  st.opened.clear();
  st.seedOutAt = null;
  st.askedFor = null;
  st.shortAt = null;
  st.gone.clear();
  // (A copy keeps its value: only when it went missing starts again.)
  for (const w of st.witness.values()) for (const copy of w.copies.values()) copy.missingAt = null;
}

/** Look at this page's clock: a new binding starts every table afresh; a
 *  wake, or a clock gone back by TABLE_CLOCK_SLACK_MS or more, forgets every
 *  first-seen time (a timer whose wait spanned it starts again). */
function lookAtClock(now: number): void {
  const epoch = casinoDocEpoch();
  const wakes = tablesWakeCount();
  if (epoch !== clock.epoch) {
    // Another room's doc (or the same room's, bound again): what this page
    // wrote, saw and kept was of that binding.
    clock.epoch = epoch;
    tables.clear();
    servedMoves.clear();
    fairTables.clear();
    endedDiffs.clear();
    endedByMe.clear();
    endedAt.clear();
    compactedAt = null;
    away.clear();
    awayAt.clear();
    // 🩹 The recovery duty's waits and contest counts were of that binding
    // too: rejoining the same table must not reuse an expired reopen/give-up
    // wait or show a stale 🚩 contested warning from the old document.
    recovering.clear();
    recoveredAt = null;
    recoveryRanks.clear();
    keeping.clear();
    keptAt = null;
    tidying.clear();
    tidiedAt = null;
    fairEndedAt.clear();
    fairCompactedAt = null;
    endingSince.clear();
    endLookedAt = null;
    adoptTried.clear();
    adoptLookedAt = null;
    offerVerdicts.clear();
    adoptCursors.clear();
    adoptLooks = 0;
    clock.gen += 1;
    clock.inAt = null;
  }
  if (wakes !== clock.wakes || (clock.last !== null && clock.last - now >= TABLE_CLOCK_SLACK_MS)) {
    clock.wakeAt = now;
    // (Gone back: stamps up to the last time read were taken before it. And
    // a doc that slept too hears what the room wrote meanwhile only now, as
    // it catches up: stamped after the wake, a close and its seeds minutes
    // old read as just in. What comes while the page waits out the lapse
    // came all at once. Never earlier than it was: one step back can come
    // here twice — a read sees the clock gone back, then the frame's run of
    // its tables counts the wake — and the second look, its last time read
    // already the step's, would take stamps from before the step for ones
    // this page watched come in.)
    clock.realFrom = Math.max(clock.realFrom, now + TABLE_LEASE_LAPSE_MS, clock.last ?? now);
    clock.gen += 1;
    for (const st of allStates()) forgetWaits(st);
    endedAt.clear();
    awayAt.clear();
  }
  // What came with the room's state, or from the cache before it, came at
  // once; what comes from the first look with it in, as it happens.
  if (clock.inAt === null && roomStateIn(now)) clock.inAt = now;
  clock.wakes = wakes;
  clock.last = now;
}

/** Whether this page watched round's close come in: casinoDoc stamped it
 *  after the room's state was in on this binding, and after the lapse this
 *  page waited out when it last woke or saw its clock go back (its doc
 *  catching up). Only then are its first-seen times of the round's seeds the
 *  times they came. A page that slept through the close (its doc too, or
 *  not), or loaded after it, reads every record it found as seen at once, a
 *  seed that came minutes late as in time: from it, a forfeit counting that
 *  seed would rewrite a round every page has shown (and its own seed's
 *  lateness would choose, the result known, whether it counts). */
function watchedClose(st: TableState, round: RoundView): boolean {
  const raw = computedSeenAt(st.t, `c:${round.r}:${round.close}`, st.inc);
  return raw !== undefined && clock.inAt !== null && raw > Math.max(clock.realFrom, clock.inAt);
}

/** When this page first saw session key `key` of table st, on its clock:
 *  casinoDoc's arrival stamp, read as now if later than now and as the last
 *  wake (or the table's own, st.wakeAt: it was resumed) if before it, kept
 *  from the first ask on. */
function seen(st: TableState, key: string, now: number): number {
  let at = st.seen.get(key);
  if (at === undefined) {
    const raw = computedSeenAt(st.t, key, st.inc);
    at = Math.min(now, Math.max(raw ?? now, clock.wakeAt, st.wakeAt));
    st.seen.set(key, at);
  }
  return at;
}

function newTable(t: string, inc: string): TableState {
  const ctx: FoldCtx = { room: casinoRoomId(), t, inc };
  return {
    t, inc, ctx, game: gameOfInc(inc), slipOf: asSlipFor(ctx), keyOf: slipKeyFor(ctx),
    seen: new Map(), decided: new Map(), mine: new Map(), burned: new Map(),
    pending: null, lateFelt: null, lateAdded: false, lastSlip: null, rearm: null, window: null, flung: null, left: false, undone: 0, changes: 0, changesTold: 0, toldOver: new Map(), undoneAway: false,
    rolled: new Map(), changed: { seq: 0, round: 0, undid: null },
    tickedAt: null, reputAt: null, wakeAt: 0,
    lastD: null, lastRes: null, cpDiff: null, forged: null, attested: null, pendingAttest: null, scan: null, view: null, told: null, check: null, checks: new Map(),
    missingAt: new Map(), opened: new Map(), seedOutAt: null, askedFor: null, witness: new Map(), witnessVer: 0, lost: null,
    decidedTo: null, shortAt: null, chainClose: new Map(), replaced: null, houseClose: new Map(), gone: new Map(),
  };
}

/** Whether the incarnation table st holds the state of is over, the switch
 *  having named another page-signed one of its game after it (casinoDoc
 *  switchLeft), even if it carries a FAIR ONLY hint now. A name that is no such
 *  incarnation takes nobody's place: a FAIR ONLY hint, one nothing opened, one
 *  that has ended, one of the table's other game (a peer's doing: nothing this
 *  table can play; beside a live game the incarnation waits under it, its felts
 *  held: casinoDoc otherGameStands), junk, none. Nor on a doc holding part of an update
 *  (casinoWhole): the switch it reads may be one a parked write has since
 *  moved, and seeds let go of on that reading cannot be had back. The one test
 *  of over for the frames: tableOf and the compaction duty replace the state by
 *  it, and putSwitchBack puts nothing back for it. */
function isOver(st: TableState): boolean {
  return casinoWhole(st.t) && switchLeft(st.t, st.inc);
}

/** Table st's incarnation is over (isOver), a game played or not: nothing of it
 *  will be revealed now, so its seeds are let go of, and the state this page
 *  keeps for the table is the incarnation the switch named after it, made
 *  afresh (casinoDoc switchLeftFor). Played a game meanwhile or not, it is
 *  served as any state is (tableOf resumes it if a game was played since the
 *  table was last served). The one place that does it, for a table in the room's
 *  list (tableOf) and for one out of it (compactDuty). When that incarnation has
 *  ended since, nothing takes this one's place: the state goes with the seeds,
 *  having nothing left to serve (putSwitchBack refuses an incarnation that is
 *  over all the same: it would put the switch back on one whose stakes are
 *  free and whose seeds are gone). */
function supersede(st: TableState): void {
  letGo(st, () => false);
  const next = switchLeftFor(st.t, st.inc);
  if (next === null) {
    tables.delete(st.t);
    return;
  }
  tables.set(st.t, newTable(st.t, next));
}

/** A state served again, its waits started afresh, as after a wake: no duty of
 *  it ran while the table played another incarnation (or since this page was
 *  bound; a FAIR ONLY game left had only the few of serveLeftGames), so a timer
 *  whose wait spanned that starts again (or a close seen before would have its
 *  grace long past, and the first page to reveal would forfeit the players
 *  whose pages hadn't yet), and what was built on those waits is built again
 *  (clock.gen): a betting view cached expired, with the fold unchanged, would
 *  close on the old deadline, and the scan keeps the idle time it took from the
 *  first-seen ones. */
function resumeWaits(st: TableState): void {
  forgetWaits(st);
  st.wakeAt = clock.last ?? Date.now();
  clock.gen += 1;
}

/** 🔒 A look at table t while a FAIR ONLY game is played: a game defers a
 *  page-signed incarnation's duties, never its end nor the switch's moving.
 *  Once the switch has named another page-signed incarnation the doc holds
 *  (isOver), the one this page ran is over, its stakes freed (casinoDoc
 *  switchHoldsFelts) and its slips never to settle, so its state is replaced by
 *  the other's as it would be with no game, and nothing is put back for it when
 *  the game ends. Otherwise it waits as it is, and is served again, its waits
 *  started afresh, once the table plays it (tableOf). */
function passBy(t: string): void {
  const waits = tables.get(t);
  if (waits && isOver(waits)) supersede(waits);
}

/** Table t's state and fold result, when it is a computed table casinoDoc
 *  has a result for; given a game, only when the incarnation's name says
 *  that game (a craps name under a roulette table runs nothing here, nor a
 *  roulette one under a craps table: awayDuty ends it). 🔒 The game played
 *  (computedIncOf) is a FAIR ONLY one's when the table has one live: its state
 *  is its own (fairTables), and the other states of the table wait (passBy);
 *  every state is resumed once the game played moved to or from a game since it
 *  was last served. */
function tableOf(t: string, game?: GameName): { st: TableState; res: FoldResult } | null {
  if (!isComputedTable(t)) return null;
  const inc = computedIncOf(t)!;
  if (isFairOnlyInc(inc)) passBy(t);
  if (game !== undefined && gameOfInc(inc) !== game) return null;
  const res = computedFoldOf(t);
  if (!res) return null;
  let st: TableState | undefined;
  if (isFairOnlyInc(inc)) {
    const key = `${t}:${inc}`;
    st = fairTables.get(key);
    if (!st) fairTables.set(key, st = newTable(t, inc));
  } else {
    st = tables.get(t);
    if (!st || st.inc !== inc) {
      // (A new incarnation: nothing of the last one's will be revealed now.)
      if (st) letGo(st, () => false);
      tables.set(t, st = newTable(t, inc));
    }
  }
  // (Resumed after a move: the game the table plays went to or from a FAIR ONLY
  // one at this table since this page last served it, or since it was bound, and
  // no duty of this state ran meanwhile, bar the few a game left has
  // (serveLeftGames). The doc counts the moves (casinoDoc computedGameMovesOf),
  // so a table no frame looked at during the game, and a page whose first frame
  // comes after it, resume the same.)
  const moves = computedGameMovesOf(t);
  if (moves !== (servedMoves.get(t) ?? 0)) resumeWaits(st);
  servedMoves.set(t, moves);
  noteResult(st, res);
  return { st, res };
}

/** …and only a page-signed incarnation's: the switch API's (the house's
 *  switch-off and its refusals) is about the incarnation the switch names, and
 *  a game's end is its authority's. */
function ordinaryTableOf(t: string): { st: TableState; res: FoldResult } | null {
  const inc = computedIncOf(t);
  if (inc === null) return null;
  if (!isFairOnlyInc(inc)) return tableOf(t);
  // (A look at a game's table passes the states beside it by as tableOf does.)
  passBy(t);
  return null;
}

/** The fold's result now, noted (the state of a duty after another wrote). */
function resultOf(st: TableState): FoldResult | null {
  const res = computedFoldOf(st.t, st.inc);
  if (res) noteResult(st, res);
  return res;
}

/** The last decided round on the live session's chain, or null. */
function lastDecided(res: FoldResult): RoundView | null {
  for (let i = res.rounds.length - 1; i >= 0; i--) if (res.rounds[i].decided) return res.rounds[i];
  return null;
}

/** 🔁 A decided round's decider as a signature, matching a RedecideCandidate's
 *  `d`: 'r' for every reveal, else the deciding record's kind and hash. Tells
 *  this page's own decision of round u from the trimmer's (the L7 fix). */
function decisionSig(v: RoundView): string {
  if (v.decided === 'forfeit' && v.forfeit) return `f:${v.forfeit.hash}`;
  if (v.decided === 'house' && v.house) return `h:${v.house.hash}`;
  if (v.decided === 'void') return v.abandon ? `z:${v.abandon.hash}` : v.house ? `h:${v.house.hash}` : 'z:';
  return 'r';
}

/** 🔁 The round-u view's chosen candidate (redecide's first survivor in fold
 *  order), or null with no prior evidence or nothing reproducing the
 *  checkpoint: how the trimmer decided round u = res.base.u, re-derived from
 *  the copies and this page's own evidence (§6.2 C). */
function chosenRoundU(st: TableState, res: FoldResult): RedecideCandidate | null {
  if (res.base.u === 0) return null;
  // The first surviving candidate in the fold's own order (§6.2 C4): house
  // reveal; forfeit by rank; every reveal; void by abandon. Fold order is fixed
  // by the records themselves, never by which candidate the live session
  // happens to carry — so a validly-signed record replayed into the session
  // can't move the pick. On equal nets more than one candidate reproduces the
  // checkpoint; fold order picks among them and the chips are right either way
  // (C4, §6.4). The owner's signed d/o is bound to its own decision separately
  // (attestDuty), so a replay can't make it vouch for a pocket it didn't fold.
  return computedRedecide(st.t, st.inc)[0] ?? null;
}

/** Keep what the fold said that a trim takes away: the last decided round
 *  (the felt shows it through the trim), and, when the session moves on, by
 *  how much the checkpoint differs from what this page had folded; what
 *  this page kept of rounds the checkpoint covers goes.
 *
 *  🩹 A checkpoint that puts a restore in motion (a peer's rewind or jump,
 *  casinoDoc computedRestorePending) is counted as every build counts it,
 *  but is no trim here: what this page wrote and witnessed of the head's
 *  session stays (`forged`), for when the head is back, or for putting it
 *  back should that session go. The head back, what it wrote meanwhile
 *  goes; the table moved on from it instead (an honest trim that came in
 *  meanwhile), the move is the head's session's. (Which slips this page's
 *  closes leave out after such a move: casinoDoc noteDoubted.) */
function noteResult(st: TableState, res: FoldResult): void {
  const was = st.lastRes;
  // 🏛️ The gate reopening is no doc change, so an unchanged fold must still
  // retry a trim the gate held off (noteResult runs every frame).
  if (was === res) {
    retryPendingAttest(st);
    return;
  }
  const moved = was !== null && was.base.sid !== res.base.sid;
  if (forgedStands(st)) {
    if (moved) {
      const keys = new Set(st.mine.keys());
      st.forged ??= { sid: was!.base.sid, res: was!, mine: keys, on: res.base.sid, since: keys };
      st.forged.on = res.base.sid;
      st.forged.since = keys;
    }
  } else if (st.forged) {
    endForged(st, res);
  } else if (moved) {
    movedOn(st, was!, res);
  }
  // 🏛️ D2: the deed holder's page vouches for the trim it just folded (never
  // for a forgery a restore is undoing: forgedStands). It signs the checkpoint
  // only when every one of attestDuty's conditions holds.
  if (moved && !forgedStands(st)) attestDuty(st, was!, res);
  // A changed-but-not-moved fold (a fresh bet, say): no new trim to attest, but
  // the gate may have reopened for a held-off one.
  else retryPendingAttest(st);
  const D = lastDecided(res);
  // 🔁 L7 across a restore (§6.2 C): a forgery being undone (forgedStands → a
  // restore is pending) must not overwrite this page's record of the last
  // honest decided round. Were it to, a rewind/jump excursion whose decided
  // round sits at a different round or close would clobber st.lastD, and once
  // the honest checkpoint is back — its round u trimmed, so no decided round in
  // the session — the round-u view would have neither a chain verdict nor a
  // matching st.lastD, and the L7 reconciliation (the branch in build/
  // roundCheck keyed on st.lastD) would be skipped. Freezing st.lastD through
  // the excursion keeps the honest round-u verdict, so the restore is handled
  // by that same tested branch with the real on-chain timing (no reconstructed
  // view to perturb the betting/settled phase).
  if (D && !forgedStands(st)) st.lastD = D;
  st.lastRes = res;
  noteReplaced(st, res, moved);
  noteChanged(st, res, moved);
  // Every commitment this page has seen a reveal open stays burned for it,
  // the reveal gone or not (a peer's delete, a trim): its seed is out.
  let fresh: Set<string> | null = null;
  for (const c of res.revealedCommits) if (!st.burned.has(c)) (fresh ??= new Set()).add(c);
  if (fresh) {
    const sc = scanOf(st, res);
    for (const [r, byPid] of sc.slips) {
      for (const keys of byPid.values()) {
        for (const key of keys) {
          const s = st.slipOf(sc.ses?.get(key));
          if (s && fresh.has(s.c)) st.burned.set(s.c, r);
        }
      }
    }
  }
}

/** 🏛️ D2: the deed holder's page vouches for the checkpoint `res` folds from
 *  (P = the doc's `sum:`, which this fold's session opens) by writing a signed
 *  `hs:` over it — but only when it is sure of it, by every condition of design
 *  §6.3. On any failure it writes nothing and forgets its chain (st.attested).
 *  Not a hot path: once per trim this page folds, about a signature's worth. */
function attestDuty(st: TableState, was: FoldResult, res: FoldResult, carriedPlayed = 0): void {
  // 🔒 None at a FAIR ONLY game: its checkpoints are its house's, resolved by
  // its authority (S3), and there is no `hs:` over them to write.
  if (isFairOnlyInc(st.inc)) return;
  if (!holdsDeed()) {
    st.attested = null;
    st.pendingAttest = null;
    return;
  }
  const now = clock.last ?? Date.now();
  // The highest round this page ever saw decided on the session `was` folds,
  // kept even after a peer deleted the round's records (playedTo → st.decidedTo).
  // A trim below it drops a settled round (condition 7); carried across a
  // hearing-gate retry so a session change can't erase the evidence.
  const played = Math.max(playedTo(st, was), carriedPlayed);
  // A page that hasn't heard the room for a minute can't vouch (its view may
  // be stale): keep the trim to retry once hearing recovers (noteResult), and
  // don't forget the chain. A newer trim replaces this pending one.
  if (!heardThrough(now - IDLE_MS, now)) {
    st.pendingAttest = { was, res, played };
    return;
  }
  st.pendingAttest = null;
  const P = computedCheckpointOf(st.t, st.inc);
  if (!P) {
    st.attested = null;
    return;
  }
  // The doc's checkpoint raced ahead of what this fold read: wait for the fold
  // of it, keeping the chain (nextSid leaves k and g out).
  if (nextSid(st.ctx, P) !== res.base.sid) return;
  const fail = (): void => {
    st.attested = null;
  };
  // 1. P trims the session this page folded.
  if (P.b !== was.base.sid) return fail();
  // 2. `was` has round P.u decided, with the close P names (covered).
  const at = was.rounds.find((v) => v.decided !== null && v.r === P.u && v.close === P.l);
  if (!at) return fail();
  // 3. The checkpoint's nets and craps carry are what this page folded.
  const diff = checkpointDiff(was, res);
  if (diff.nets !== 0n || diff.carry !== 0n) return fail();
  // 4. At a house table, P's `h` is `was.required` — the commitment the trimmed
  //    session's first round must name, which accounts for a step-down that
  //    lifted it (both absent counts as equal). Not the deciding reveal's own
  //    commitment (at.house.rec.c): after a step-down that would reject an
  //    honest trim omitting `h` and pass a forged one keeping the retired
  //    commitment. No step-down it saw past u lifted it either.
  if ((P.h ?? null) !== (was.required ?? null)) return fail();
  if (was.rounds.some((v) => v.r > P.u && v.house !== undefined && v.house.rec.x.length === 0)) return fail();
  // 5. P isn't an end, or it is this page's own (a switch-off or compaction it
  //    wrote: endedByMe; never a cheat's `e:1` carrying this page's key).
  if (res.base.ended && !endedByMe.has(res.base.sid)) return fail();
  // 6. Round u's verdicts were all checked, and the doc was whole.
  if (was.pending || !casinoWhole(st.t)) return fail();
  // 7. (B10) no round past P.u was decided — not on `was`'s chain now, nor one
  //    this page ever saw decided whose records a peer has since deleted
  //    (played): an honest trim cuts at the last decided round, so a later one
  //    is a premature cut, a race, or a forger dropping a settled round.
  if (played > P.u || was.rounds.some((v) => v.decided !== null && v.r > P.u)) return fail();
  // How round u was decided, when this page is sure (§6.3 D2 "d and o"). The
  // round-u view (§6.2 C) runs first; the deed holder signs its chosen
  // candidate's decider and pocket only when that candidate is this page's own
  // decided round (`at`) and the trim carried its copies (D1). Bound to the fold
  // this page authenticated — not to which records the live session now holds —
  // so a validly-signed record replayed into the session can't make it vouch
  // for a pocket it didn't fold. When the fold-order pick differs from its own
  // decision (it is itself the L7 victim, or a peer's equal-nets decider sorts
  // first), it signs no d/o; a recovering page then shows no pocket (C5) rather
  // than a possibly-substituted one. A void signs the decider with no pocket.
  // With no copies (a v0.50 trimmer), it falls back to its own house reveal, the
  // one decision no unseen record can beat; otherwise it omits both.
  let decided: { d: string; o?: number | [number, number] } | undefined;
  const chosen = chosenRoundU(st, res);
  if (chosen && chosen.copied && chosen.d === decisionSig(at)) {
    if (chosen.view.decided === 'void') decided = { d: chosen.d };
    else {
      const o = st.game === 'craps' ? chosen.view.craps?.dice : chosen.view.pocket;
      decided = o !== null && o !== undefined ? { d: chosen.d, o } : { d: chosen.d };
    }
  } else if (at.decided === 'house' && at.house) {
    const o = st.game === 'craps' ? at.craps?.dice : at.pocket;
    if (o !== null && o !== undefined) decided = { d: `h:${at.house.hash}`, o };
  }
  // `a`: how far back the checker has folded every round itself. Consecutive
  // attestations chain (the new P trims the session the last one opened); else
  // it starts at this base's u (a base of `g` gives 0).
  const a = st.attested && st.attested.sid === P.b ? st.attested.a : was.base.u;
  const body = {
    v: 1 as const,
    b: P.b,
    u: P.u,
    l: P.l,
    n: P.n,
    ...(P.e !== undefined ? { e: P.e } : {}),
    ...(P.s !== undefined ? { s: P.s } : {}),
    ...(P.h !== undefined ? { h: P.h } : {}),
    ...(decided !== undefined ? { d: decided.d, ...(decided.o !== undefined ? { o: decided.o } : {}) } : {}),
    a,
    k: getIdentityPub(),
  };
  const rec: HouseSum = signed(st.ctx, 'hsum', body);
  writeHouseSum(st.t, st.inc, rec);
  st.attested = { sid: res.base.sid, a };
}

/** 🏛️ Retry a trim whose attestation the hearing gate held off (st.pendingAttest),
 *  now that another fold has run. Cleared first so a stale one (the doc moved
 *  past it, or a restore is in motion) doesn't retry forever: attestDuty re-keeps
 *  it only while the gate is still shut and the checkpoint still current. */
function retryPendingAttest(st: TableState): void {
  if (!st.pendingAttest || forgedStands(st)) return;
  const pending = st.pendingAttest;
  st.pendingAttest = null;
  attestDuty(st, pending.was, pending.res, pending.played);
}

/** 🏛️ D2 for an end this page itself just wrote (switchComputedOff,
 *  migrateComputed, compactDuty): the deed holder vouches for the end
 *  checkpoint `cp` by an `hs:` over it, so F4 (houseSumTrigger 'end') can put
 *  it back if the ended table is turned live again. Gated on room hearing like
 *  a trim (an isolated page's local quiet is not the room's: its end may be
 *  stale). It vouches for a real decided round the end kept (attestDuty's
 *  condition 2, 7, 6), or a base a prior attestation already vouched for (a
 *  trim then an immediate end, so `was.rounds` is empty); the hs:'s digest
 *  fields mirror `cp`, so it checks the very checkpoint (nextSid leaves k and g
 *  out). `was` is the fold the end was taken from, `prior` the page's last
 *  attestation (its base coverage, and to carry its `a` on), `now` this page's
 *  clock (the hearing gate), `played` the highest round it ever saw decided on
 *  `was` (B10, as the trim attestation's condition 7). */
function attestEnd(ctx: FoldCtx, t: string, inc: string, was: FoldResult, cp: Checkpoint, prior: { sid: string; a: number } | null, now: number, played: number): void {
  if (!holdsDeed() || cp.e !== 1) return;
  // An end this page can't back with recent room hearing isn't vouched for: an
  // isolated page must not sign a stale end that F4 would restore over the
  // room's higher live head. No retry — the table is ending; a legit end from a
  // briefly-deaf owner simply goes undefended, the safe direction (as pre-6a-2).
  if (!heardThrough(now - IDLE_MS, now)) return;
  // The end keeps a real round this page folded, or — a trim this page just
  // signed then ended with no round played, so was.rounds is empty — a prior
  // attestation already vouched for the base the end sits on (its digest opened
  // this session, and the end's u/l are that base's). An unverified base is
  // still refused.
  const atBase = prior !== null && prior.sid === cp.b
    && cp.u === was.base.u && cp.l === (was.base.l ?? NO_CLOSE);
  if (!atBase && !was.rounds.some((v) => v.decided !== null && v.r === cp.u && v.close === cp.l)) return;
  // 🏛️ (B10 on the end path) no round past cp.u was decided — not on `was`'s
  // chain now, nor one this page saw decided whose records a peer has since
  // deleted (played → st.decidedTo). Holds even when atBase: an end below a
  // settled round would drop its payouts, and F4 would then restore that end.
  if (played > cp.u || was.rounds.some((v) => v.decided !== null && v.r > cp.u)) return;
  if (was.pending || !casinoWhole(t)) return;
  const a = prior && prior.sid === cp.b ? prior.a : was.base.u;
  const body = {
    v: 1 as const,
    b: cp.b,
    u: cp.u,
    l: cp.l,
    n: cp.n,
    e: 1 as const,
    ...(cp.s !== undefined ? { s: cp.s } : {}),
    ...(cp.h !== undefined ? { h: cp.h } : {}),
    a,
    k: getIdentityPub(),
  };
  writeHouseSum(t, inc, signed(ctx, 'hsum', body));
}

/** Whether the checkpoint table st counts puts a restore in motion. */
function forgedStands(st: TableState): boolean {
  return computedRestorePending(st.t, st.inc);
}

/** 🩹 The forged checkpoint gone: the head back, what this page wrote
 *  meanwhile goes (its seeds kept: the same forged checkpoint may be
 *  written again, and a close of that session then freezes its slips);
 *  else the table moved on from the head's session. What this page wrote
 *  since into the session that now stands goes on. */
function endForged(st: TableState, res: FoldResult): void {
  const f = st.forged!;
  st.forged = null;
  // 🩹 A felt the player queued while the forgery stood was composed against
  // the forged view, so drop it: flushDuty must never write it into the
  // restored session (the window is still open, so it is re-placed on the true
  // view). Only the forged-ending path clears it here; a plain move keeps the
  // round-after felt through movedOn's own r <= u rule.
  st.pending = null;
  if (res.base.sid === f.sid) {
    letGo(st, (_m, key) => f.mine.has(key), () => false);
    return;
  }
  const since = res.base.sid === f.on ? new Set([...st.mine.keys()].filter((key) => !f.since.has(key))) : null;
  movedOn(st, f.res, res, since, true);
}

/** How the checkpoint that opened `res`'s session stands against what this
 *  page had folded in `was` (TableState.cpDiff). */
function cpDiffOf(st: TableState, was: FoldResult, res: FoldResult): NonNullable<TableState['cpDiff']> {
  const u = res.base.u;
  const at = was.rounds.find((v) => v.decided && v.r === u);
  if (!at && isFairOnlyInc(st.inc) && u > 0 && u === was.base.u) return cpDiffAgain(st, was, res);
  const d = checkpointDiff(was, res);
  const own = at ? { d: decisionSig(at), o: (at.craps ? at.craps.dice : at.pocket) ?? null } : null;
  let kept: NonNullable<TableState['cpDiff']>['at'] = null;
  if (at) {
    const expect = new Map(was.base.n);
    for (const v of was.rounds) {
      if (!v.decided || v.r > u) continue;
      for (const [pid, x] of v.deltas) expect.set(pid, (expect.get(pid) ?? 0n) + x);
    }
    kept = { u, close: at.close, expect, carry: at.craps ? at.craps.sOut : null };
  }
  return { sid: res.base.sid, chips: clampSafe(d.nets + d.carry), nets: clampSafe(d.nets), carry: d.carry > 0n, covered: d.covered, own, at: kept };
}

/** 🔒 A game's next checkpoint at the round the page already counts from (a
 *  house's sweep, or the end of a game with no round decided since): the
 *  round is out of the session, so it stands against what this page kept of
 *  it when the last checkpoint came (its close, its count, how it was
 *  decided, at craps the table it had after it), or, on a page that never compared that one (it came to the game
 *  after), against that checkpoint itself, with no outcome to compare. A
 *  page that had not seen the round decided still has not. */
function cpDiffAgain(st: TableState, was: FoldResult, res: FoldResult): NonNullable<TableState['cpDiff']> {
  const prior = st.cpDiff && st.cpDiff.sid === was.base.sid ? st.cpDiff : null;
  const sid = res.base.sid;
  if (prior && !prior.at) return { sid, chips: 0, nets: 0, carry: false, covered: 'unseen', own: null, at: null };
  const craps = st.game === 'craps';
  const kept = prior?.at ?? { u: was.base.u, close: was.base.l ?? NO_CLOSE, expect: was.base.n, carry: craps ? was.base.state as CrapsCarry : null };
  let diff = 0n;
  for (const pid of new Set([...kept.expect.keys(), ...res.base.n.keys()])) {
    const x = (res.base.n.get(pid) ?? 0n) - (kept.expect.get(pid) ?? 0n);
    diff += x < 0n ? -x : x;
  }
  const carry = craps && kept.carry ? carryDiff(kept.carry, res.base.state as CrapsCarry) : 0n;
  return { sid, chips: clampSafe(diff + carry), nets: clampSafe(diff), carry: carry > 0n, covered: kept.close === res.base.l ? 'same' : 'split', own: prior?.own ?? null, at: kept };
}

/** 🔒 How the checkpoint that ended a FAIR ONLY game this page played stood
 *  against what the page had folded (by `t:inc`), kept past the game's state
 *  (which goes with the game) for the ⚙ card; display only. The newest
 *  ENDED_DIFFS_MAX, and of this binding. */
const endedDiffs = new Map<string, NonNullable<TableState['cpDiff']>>();
const ENDED_DIFFS_MAX = 64;

/** Note game state `st`'s end for the card before the state goes. */
function noteEndedDiff(key: string, st: TableState): void {
  const res = computedFoldOf(st.t, st.inc);
  if (!res || !res.base.ended) return;
  const d = st.cpDiff && st.cpDiff.sid === res.base.sid ? st.cpDiff
    : st.lastRes && st.lastRes.base.sid !== res.base.sid ? cpDiffOf(st, st.lastRes, res) : null;
  if (!d) return;
  endedDiffs.delete(key);
  endedDiffs.set(key, d);
  for (const old of endedDiffs.keys()) {
    if (endedDiffs.size <= ENDED_DIFFS_MAX) break;
    endedDiffs.delete(old);
  }
}

/** The session moved on from `was`'s to `res`'s (a trim): by how much the
 *  checkpoint differs from what this page had folded, and what this page
 *  kept of the rounds it covers goes (noteResult); but for `since`, what it
 *  wrote into `res`'s session since (endForged). */
function movedOn(st: TableState, was: FoldResult, res: FoldResult, since: ReadonlySet<string> | null = null, fromForged = false): void {
  st.cpDiff = cpDiffOf(st, was, res);
  const u = res.base.u;
  for (const key of [...st.seen.keys()]) if ((parseKey(key)?.r ?? 0) <= u) st.seen.delete(key);
  for (const [id, e] of [...st.decided]) if (e.r < u) st.decided.delete(id);
  for (const [h, e] of [...st.opened]) if (e.r <= u) st.opened.delete(h);
  if (st.pending && st.pending.r <= u) st.pending = null;
  st.missingAt.clear();
  st.seedOutAt = null;
  st.askedFor = null;
  // What a checkpoint covers is final, and what the next session doesn't
  // hold of the rounds it saw past it is void (below): no copy of any of
  // it goes into the next session, nor is a stand-down timed from it.
  if (st.witness.size > 0) {
    st.witness.clear();
    st.witnessVer += 1;
  }
  // Of what this page wrote, only its felt for the round after the
  // checkpoint goes on, and only if this page never saw that round closed
  // or the session holds it (the trim's copy): anything else is of a round
  // the checkpoint covers, or of one this page saw played past it that the
  // room didn't keep (the other side of a split, or a trim that hadn't
  // heard of it: void, its stakes back), and put back it would only be
  // played again. Closed: on the chain as this page last read it, or
  // decided on it at any time since the last checkpoint (playedTo) — a
  // peer's delete may have taken the round off the chain before the trim
  // came, and its seeds are out all the same.
  //
  // (Their seeds go only for the rounds the checkpoint covers: the session
  // moved from may come back, the lower of two rival trims restored over
  // by the page that counted the higher, and a close of it then freezes
  // them. The seed store holds 256. An earlier build forgot them all.)
  const lastClosed = Math.max(was.rounds.length > 0 ? was.rounds[was.rounds.length - 1].r : was.base.u, playedTo(st, was));
  const ses = computedSessionForWrite(st.t, st.inc);
  // 🩹 The "round after, never seen closed" keep is for a plain trim, where
  // this page's own round-(u+1) slip was composed against the session that
  // the trim carried forward. Ending a forgery is not that: the round-(u+1)
  // slip was composed against the forged view, so it is kept only where the
  // surviving session actually holds it (`ses`) or this page wrote it there
  // since (`since`) — never reput into the honest session on `m.r > lastClosed`
  // alone, which would copy the forged slip across.
  letGo(st, (m, key) => since?.has(key) === true || (m.r === u + 1 && (ses?.has(key) === true || (!fromForged && m.r > lastClosed))), (r) => !computedRecoveryOn() || r <= u);
  // So too this page's window and fling: kept for the round after the
  // checkpoint if this page never saw it closed, else of a round the room
  // may not have kept, whose number the chain plays again. Kept, the
  // window would end betting on that round at once, and the fling would
  // close it at W with no fling offered its shooter.
  if (st.window && (st.window.r !== u + 1 || st.window.r <= lastClosed)) st.window = null;
  if (st.flung && (st.flung.r !== u + 1 || st.flung.r <= lastClosed)) st.flung = null;
  // The round the checkpoint kept, as this page last read it, if it did,
  // and its verdict: what the felt and the card show through the trim,
  // even once this page decided a round past it that the room didn't keep.
  const kept = was.rounds.find((v) => v.decided !== null && v.r === u && v.close === res.base.l);
  if (kept) st.lastD = kept;
  const check = res.base.l !== null ? st.checks.get(res.base.l) : undefined;
  st.checks.clear();
  if (check) st.checks.set(res.base.l!, check);
}

/** 🎲 Note an earlier roll on the chain that came to something else since
 *  this page last saw it (a late seed, a better forfeit, the other side of
 *  a split): one before the last decided roll, whose dice, the table it
 *  handed on or its wins and losses changed. The rolls after it paid again
 *  on their own dice; a slip of this page's player on one of them that was
 *  built on the table as it stood, and no longer is, had its changes undone
 *  (`undid`: the first and last such roll; a ride slip, which changed
 *  nothing, had none). For the table's notice. A session change starts the
 *  record afresh. */
function noteChanged(st: TableState, res: FoldResult, moved: boolean): void {
  if (st.game !== 'craps') return;
  if (moved) st.rolled.clear();
  const me = getPlayerId();
  const D = lastDecided(res);
  const on = new Set<number>();
  let first: number | null = null;
  const undid: number[] = [];
  let sc: Scan | null = null;
  for (const v of res.rounds) {
    if (!v.decided || !v.craps) continue;
    on.add(v.r);
    const o = v.craps.sOut;
    const key = JSON.stringify([
      v.craps.dice, o.p, o.h ?? null, o.a ?? null, o.i ?? 0, Object.keys(o.w).sort().map((pid) => [pid, own(o.w, pid)]),
      [...v.deltas].map(([pid, d]) => `${pid}:${d}`).sort(),
    ]);
    const basis = v.craps.fates.get(me) === 'basis' && !rodeAsBuilt(frozenSlip(sc ??= scanOf(st, res), v, me));
    const was = st.rolled.get(v.r);
    st.rolled.set(v.r, { key, basis });
    if (!was) continue;
    if (first === null && was.key !== key && D !== null && v.r < D.r) first = v.r;
    else if (first !== null && basis && !was.basis) undid.push(v.r);
  }
  for (const r of [...st.rolled.keys()]) if (!on.has(r)) st.rolled.delete(r);
  if (first !== null) {
    st.changed = { seq: st.changed.seq + 1, round: first, undid: undid.length > 0 ? [undid[0], undid[undid.length - 1]] : null };
  }
}

/** 🎲 Whether a craps slip changed nothing on the table it was built on:
 *  its felt is the one its stamp names (a ride slip, which a seated rider's
 *  page writes each roll). The stamp hides the point it was built on, so
 *  any point. No slip: not known to (a change, as the fold's fate says). */
function rodeAsBuilt(rec: AnySlipRec | null): boolean {
  if (!rec) return false;
  const s = rec as CrapsSlipRec;
  const w: Record<string, CrapsBet[]> = Object.create(null);
  w[s.p] = s.b;
  return [...CARRY_POINTS].some((p) => basisOf({ p, w }, s.p) === s.o);
}

/** Note which close decides each round on the chain, and a round whose
 *  close this page saw decide it is replaced by one this page watched come
 *  in (watchedClose) after a seed that opens one of its frozen slips: a
 *  close no honest page writes (a closer stands down once a seed of the
 *  round is out), but the documented lever of a modified game, which
 *  outgrows the chain with a round it chose knowing the seeds. Flagged on
 *  the ⚙ card only. A session change starts the record afresh (what a
 *  checkpoint covers is final); the flag stays. */
function noteReplaced(st: TableState, res: FoldResult, moved: boolean): void {
  if (moved) {
    st.chainClose.clear();
    st.houseClose.clear();
    st.gone.clear();
  }
  let sc: Scan | null = null;
  for (const v of res.rounds) {
    if (!v.decided) continue;
    if (v.decided === 'house' && !st.houseClose.has(v.r)) st.houseClose.set(v.r, v.close);
    const was = st.chainClose.get(v.r);
    st.chainClose.set(v.r, v.close);
    if (was === undefined || was === v.close || !watchedClose(st, v)) continue;
    const closeAt = computedSeenAt(st.t, `c:${v.r}:${v.close}`, st.inc)!;
    sc ??= scanOf(st, res);
    for (const pid of v.revealed) {
      const slip = frozenSlip(sc, v, pid);
      const out = slip !== null && (sc.reveals.get(v.r)?.get(pid) ?? []).some((key) => {
        const x = asReveal(sc!.ses?.get(key));
        const at = computedSeenAt(st.t, key, st.inc);
        return x !== null && at !== undefined && at < closeAt && revealKey(x) === key && slipCommit(st.ctx, x.r, x.p, x.s) === slip.c;
      });
      if (out) {
        st.replaced = v.r;
        break;
      }
    }
  }
}

/** Σ |checkpoint net − what `was` had for the rounds it covers| over every
 *  player (`nets`); 0 when `was` hadn't folded as far as the checkpoint goes
 *  (this page can't tell). At craps also what the checkpoint hands on
 *  against the table's state this page had after round u (`carry`:
 *  carryDiff). */
function checkpointDiff(was: FoldResult, res: FoldResult): { nets: bigint; carry: bigint; covered: 'unseen' | 'split' | 'same' } {
  const u = res.base.u;
  const at = was.rounds.find((v) => v.decided && v.r === u);
  // 🏛️ (E) Whether this page can check the checkpoint: it saw round u decided
  // (covered), and with the close the checkpoint names — else a silent 0 hid a
  // page that never saw the round (unseen) or a fork (split, the forged `l`).
  if (!at) return { nets: 0n, carry: 0n, covered: 'unseen' };
  const covered = at.close === res.base.l ? 'same' : 'split';
  const expect = new Map(was.base.n);
  for (const v of was.rounds) {
    if (!v.decided || v.r > u) continue;
    for (const [pid, d] of v.deltas) expect.set(pid, (expect.get(pid) ?? 0n) + d);
  }
  let diff = 0n;
  for (const pid of new Set([...expect.keys(), ...res.base.n.keys()])) {
    const d = (res.base.n.get(pid) ?? 0n) - (expect.get(pid) ?? 0n);
    diff += d < 0n ? -d : d;
  }
  return { nets: diff, carry: at.craps ? carryDiff(at.craps.sOut, res.base.state as CrapsCarry) : 0n, covered };
}

/** By how many chips two craps states' riding bets differ, spot by spot;
 *  at least one when only the point or the dice's hands differ. */
function carryDiff(a: CrapsCarry, b: CrapsCarry): bigint {
  let d = 0n;
  for (const pid of new Set([...Object.keys(a.w), ...Object.keys(b.w)])) {
    const x = new Map(own(a.w, pid).map((e) => [spotKey(e), e.amount]));
    const y = new Map(own(b.w, pid).map((e) => [spotKey(e), e.amount]));
    for (const k of new Set([...x.keys(), ...y.keys()])) d += BigInt(Math.abs((x.get(k) ?? 0) - (y.get(k) ?? 0)));
  }
  return d === 0n && (a.p !== b.p || a.h !== b.h || a.a !== b.a || a.i !== b.i) ? 1n : d;
}

/** Let go of what this page wrote that `keep` doesn't keep, and of the seeds
 *  behind those slips but a kept one's (a slip's versions share one) of the
 *  rounds `forget` gives up: nothing will reveal them now, and the seed
 *  store holds 256. */
function letGo(st: TableState, keep: (m: Mine, key: string) => boolean, forget: (r: number) => boolean = () => true): void {
  const me = getPlayerId();
  const gone = new Map<string, number>();
  for (const [key, m] of [...st.mine]) {
    if (keep(m, key)) continue;
    st.mine.delete(key);
    if (m.kind === 's' && forget(m.r)) gone.set((m.rec as AnySlipRec).c, m.r);
  }
  for (const m of st.mine.values()) if (m.kind === 's') gone.delete((m.rec as AnySlipRec).c);
  for (const [c, r] of gone) forgetSeed(c, seedCtx(st, r, me));
}


function clampSafe(n: bigint): number {
  const max = BigInt(Number.MAX_SAFE_INTEGER);
  return Number(n > max ? max : n < -max ? -max : n);
}

// ── 🔎 Reading the session ───────────────────────────────────────────────────

function pushIn<K>(m: Map<K, string[]>, k: K, key: string): void {
  const list = m.get(k);
  if (list) list.push(key);
  else m.set(k, [key]);
}

/** The live session's keys, sorted into kinds (one walk per fold result:
 *  any change to the session's keys is a new result). */
function scanOf(st: TableState, res: FoldResult): Scan {
  if (st.scan && st.scan.res === res && st.scan.gen === clock.gen) return st.scan;
  const ses = computedSessionForWrite(st.t, st.inc);
  const sc: Scan = {
    res, gen: clock.gen, ses, slipOf: st.slipOf,
    slips: new Map(), reveals: new Map(), closes: new Map(), forfeits: new Map(), abandons: new Map(), houses: new Map(), joins: new Map(),
  };
  if (ses) {
    for (const key of ses.keys()) {
      const pk = parseKey(key);
      if (!pk) continue;
      if (pk.kind === 's' || pk.kind === 'x') {
        const at = pk.kind === 's' ? sc.slips : sc.reveals;
        let byPid = at.get(pk.r);
        if (!byPid) at.set(pk.r, byPid = new Map());
        pushIn(byPid, pk.pid!, key);
      } else {
        const at = pk.kind === 'c' ? sc.closes : pk.kind === 'f' ? sc.forfeits : pk.kind === 'z' ? sc.abandons
          : pk.kind === 'h' ? sc.houses : sc.joins;
        pushIn(at, pk.r, key);
      }
    }
  }
  st.scan = sc;
  return sc;
}

/** When this page first saw the newest record in the session (null for an
 *  empty one): the table is idle from then on. Every record counts, of any
 *  kind, a rival's or one that reads invalid alike: a session growing is not
 *  an idle one. */
function lastSeenOf(st: TableState, sc: Scan, now: number): number | null {
  if (sc.last !== undefined) return sc.last;
  let last: number | null = null;
  const take = (keys: readonly string[]): void => {
    for (const key of keys) {
      const at = seen(st, key, now);
      if (last === null || at > last) last = at;
    }
  };
  for (const at of [sc.slips, sc.reveals]) for (const byPid of at.values()) for (const keys of byPid.values()) take(keys);
  for (const at of [sc.closes, sc.forfeits, sc.abandons, sc.houses, sc.joins]) for (const keys of at.values()) take(keys);
  sc.last = last;
  return last;
}

/** The slip a round froze for `pid`, as the session holds it. */
function frozenSlip(sc: Scan, round: RoundView, pid: string): AnySlipRec | null {
  const hash = round.frozen[pid];
  return hash === undefined ? null : sc.slipOf(sc.ses?.get(`s:${round.r}:${pid}:${hash}`));
}

/** When this page first saw, for each frozen bettor whose seed has been in
 *  (round.revealed, now or on an earlier look), the reveal that opens their
 *  frozen slip — the one the fold counts (under its own key: one seed, one
 *  record, one key); a junk reveal beside it counts for nothing, nor
 *  stretches a grace. Kept once seen (a wake starts it again, as every
 *  first-seen time; a trim lets it go): a seed seen in time stays in time
 *  when a peer deletes it just as a forfeit falls due — the forfeit names
 *  it, and counts once its author puts it back. Looked at once per scan. */
function revealsSeen(st: TableState, sc: Scan, round: RoundView, now: number): Map<string, number> {
  let e = st.opened.get(round.close);
  if (!e) st.opened.set(round.close, e = { r: round.r, at: new Map(), sc: null });
  if (e.sc === sc) return e.at;
  e.sc = sc;
  const byPid = sc.reveals.get(round.r);
  for (const pid of round.revealed) {
    if (e.at.has(pid)) continue;
    const slip = frozenSlip(sc, round, pid);
    if (!slip) continue;
    for (const key of byPid?.get(pid) ?? []) {
      const x = asReveal(sc.ses!.get(key));
      if (!x || revealKey(x) !== key || slipCommit(st.ctx, x.r, x.p, x.s) !== slip.c) continue;
      e.at.set(pid, seen(st, key, now));
      break;
    }
  }
  return e.at;
}

/**
 * How long a close's seeds are waited for: REVEAL_GRACE_MS, stretched by
 * each seed seen inside it to GRACE_PAD_MS past that seed, GRACE_MAX_MS at
 * most. A seed seen once the grace has run out stretches nothing, so the
 * grace never reopens: a forfeit written at its end counted what it could.
 */
function graceOf(closeSeen: number, times: Iterable<number>): number {
  let grace = REVEAL_GRACE_MS;
  for (const at of [...times].sort((a, b) => a - b)) {
    if (at - closeSeen > grace) break;
    grace = Math.min(GRACE_MAX_MS, Math.max(grace, at - closeSeen + GRACE_PAD_MS));
  }
  return grace;
}

/** The frozen bettors of `round` a forfeit written now counts: those whose
 *  seed this page saw by the end of the grace, and always its writer. */
function countedBy(round: RoundView, times: ReadonlyMap<string, number>, until: number, me: string): string[] {
  return round.present.filter((pid) => pid === me || (times.get(pid) ?? Infinity) <= until);
}

/** This page's place for a duty among `pubs` (deduplicated), by dutyRank:
 *  the number of pubs when it isn't among them. */
function placeOf(duty: Duty, ctx: FoldCtx, r: number, pubs: Iterable<string>, pub: string, memo?: Map<string, string>): number {
  const rank = (k: string): string => {
    if (!memo) return dutyRank(duty, ctx, r, k);
    const key = `${duty}|${ctx.room}|${ctx.t}|${ctx.inc}|${r}|${k}`;
    let v = memo.get(key);
    if (v === undefined) {
      if (memo.size >= RANKS_KEPT) memo.clear();
      memo.set(key, v = dutyRank(duty, ctx, r, k));
    }
    return v;
  };
  const ranked = [...new Set(pubs)].map((k) => [rank(k), k] as const).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  const i = ranked.findIndex(([, k]) => k === pub);
  return i < 0 ? ranked.length : i;
}

const RANKS_KEPT = 16_384;

/** The pubs that signed a round's present frozen slips. */
function frozenPubs(sc: Scan, round: RoundView): string[] {
  const out: string[] = [];
  for (const pid of round.present) {
    const s = frozenSlip(sc, round, pid);
    if (s) out.push(s.k);
  }
  return out;
}

/** Whether the session holds a record of `kind` at round r that this
 *  page's key signed and that `matches` (one of mine: the doc's word, so a
 *  reload knows too). A record: in its shape, of round r, under its own key,
 *  signed by `pub` (signedByMe). Junk that only carries the pub, or a record
 *  in shape that another key signed, is nobody's: taken for this page's own,
 *  one cheap write per pub would stand a duty down for good, and the table
 *  with it. */
function signedIn<R extends { r: number; k: string; g: string }>(
  st: TableState, sc: Scan, kind: 'close' | 'forfeit' | 'abandon', read: (v: unknown) => R | null,
  keys: Map<number, string[]>, r: number, pub: string, matches: (rec: R) => boolean,
): boolean {
  for (const key of keys.get(r) ?? []) {
    const v = sc.ses?.get(key);
    const rec = read(v);
    if (rec && rec.r === r && rec.k === pub && matches(rec) && signedByMe(st, kind, key, v as object, rec)) return true;
  }
  return false;
}

/** By session value: whether this page's key signed it (signedByMe). */
const ownSigned = new WeakMap<object, boolean>();

/** Whether this page's key signed `rec`, the value `v` under `key`: one this
 *  page wrote, or one that hashes to its key and whose signature by this
 *  page's pub checks out (casinoDoc's verdict when it has one, else this
 *  page signs the body again: an Ed25519 signature is deterministic, so its
 *  own key gives the same one). Once per value. */
function signedByMe(st: TableState, kind: SignedKind, key: string, v: object, rec: { k: string; g: string }): boolean {
  const m = st.mine.get(key);
  if (m && (m.rec === v || canon(v) === m.bytes)) return true;
  let ok = ownSigned.get(v);
  if (ok === undefined) {
    const h = parseKey(key)?.h;
    ok = h !== undefined && recHash(rec) === h
      && (computedVerdictOf(st.t, st.inc, h) ?? signIdentity(signBytes(kind, st.ctx, rec)) === rec.g);
    ownSigned.set(v, ok);
  }
  return ok;
}

/** Whether the slip `s` under `key` of incarnation `inc` of table `t` is a
 *  checked one: it hashes to its key (`keyOf`, the incarnation's game's)
 *  and its signature checked out (casinoDoc's verdict: the fold checks what
 *  it counts, and this page's own records are marked). */
function checkedSlip(t: string, inc: string, key: string, s: AnySlipRec, keyOf: (rec: unknown) => string | null): boolean {
  const h = parseKey(key)?.h;
  return h !== undefined && computedVerdictOf(t, inc, h) === true && keyOf(s) === key;
}

/** The pubs of every checked slip in table st's session, of any round and
 *  any version (one a close left out too), once per scan. */
function checkedSlipPubs(st: TableState, sc: Scan): Set<string> {
  if (sc.slipPubs) return sc.slipPubs;
  const out = new Set<string>();
  for (const byPid of sc.slips.values()) {
    for (const keys of byPid.values()) {
      for (const key of keys) {
        const s = st.slipOf(sc.ses?.get(key));
        if (s && !out.has(s.k) && checkedSlip(st.t, st.inc, key, s, st.keyOf)) out.add(s.k);
      }
    }
  }
  sc.slipPubs = out;
  return out;
}

/** Whether a seed of the open round o is out: a reveal of round o in the
 *  session opens one of the round's slips, a checked one signed by its
 *  player's pinned key — some close this page hasn't seen froze it. A reveal
 *  that opens nothing, or only junk, proves nothing, nor does a slip
 *  carrying another round's commitment (a revealed one is anyone's to copy):
 *  taken for proof, any of them would stall the table for anyone who wrote
 *  one. Once per scan. */
function seedOut(st: TableState, sc: Scan, o: number): boolean {
  if (sc.seedOut !== undefined) return sc.seedOut;
  sc.seedOut = false;
  const opened = new Set<string>();
  for (const [pid, keys] of sc.reveals.get(o) ?? []) {
    for (const key of keys) {
      const x = asReveal(sc.ses?.get(key));
      if (x && x.r === o && x.p === pid && revealKey(x) === key) opened.add(slipCommit(st.ctx, o, pid, x.s));
    }
  }
  if (opened.size === 0) return false;
  for (const [pid, keys] of sc.slips.get(o) ?? []) {
    const pin = keyFor(pid);
    for (const key of keys) {
      const s = st.slipOf(sc.ses?.get(key));
      if (s && opened.has(s.c) && s.k === pin && checkedSlip(st.t, st.inc, key, s, st.keyOf)) return (sc.seedOut = true);
    }
  }
  return false;
}

/** A commitment no close of this page's may freeze: a reveal in the session
 *  opens it, or this page revealed it or saw it revealed. */
function burnedCommit(st: TableState, res: FoldResult, c: string): boolean {
  return res.revealedCommits.has(c) || st.burned.has(c);
}

/** The context this page's seed for round r opens under (slipCommit's bytes). */
function seedCtx(st: TableState, r: number, me: string): TableSeedContext {
  return { room: st.ctx.room, table: seedTable(st.ctx), round: r, party: me, house: '' };
}

// ── 🎡 Phases and the view ───────────────────────────────────────────────────

/** A computed table's state in the shape the felt draws a PR 1 table's in,
 *  plus its incarnation and the wheel's spin key: `<round>:<pocket>` of the
 *  last decided round once its result may show, '' otherwise. The wheel
 *  spins again only when the key changes, so an honest rival close with the
 *  same pocket spins nothing, and a rewritten round does. */
export interface ComputedRouletteState extends RouletteTableState {
  inc: string;
  spinKey: string;
  /** 🔁 The L7 fix: when the shown round was re-decided from the trim's copies
   *  (the round-u view), the decider the trimmer used, which this page saw
   *  decided another way — the felt notes it was decided this way though this
   *  page didn't see it. Absent when this page's own view stands. */
  unseen?: Decision;
}

/**
 * When the result of decided round D shows on this page: when it saw D
 * decided (the latest first-seen of the records that decided it: the close,
 * each counted slip and seed, the forfeit, abandon or house reveal), or for
 * a round a forfeit decided, not before the grace on this page's clock and
 * a second more. Kept per close and decision; for D taken out of the
 * session by a trim (`onChain` false), what was kept, or now.
 */
function showStart(st: TableState, sc: Scan, D: RoundView, onChain: boolean, now: number): number {
  const id = `${D.close}|${D.decided}`;
  let e = st.decided.get(id);
  if (!e) {
    let at = now;
    if (onChain) {
      const opened = revealsSeen(st, sc, D, now);
      at = seen(st, `c:${D.r}:${D.close}`, now);
      for (const pid of D.counted) {
        at = Math.max(at, seen(st, `s:${D.r}:${pid}:${D.frozen[pid]}`, now), opened.get(pid) ?? at);
      }
      if (D.forfeit) at = Math.max(at, seen(st, `f:${D.r}:${D.forfeit.hash}`, now));
      if (D.abandon) at = Math.max(at, seen(st, `z:${D.r}:${D.abandon.hash}`, now));
      if (D.house) at = Math.max(at, seen(st, `h:${D.r}:${D.house.hash}`, now));
    }
    st.decided.set(id, e = { r: D.r, at });
  }
  if (D.decided !== 'forfeit') return e.at;
  if (onChain) {
    const closeSeen = seen(st, `c:${D.r}:${D.close}`, now);
    const grace = graceOf(closeSeen, revealsSeen(st, sc, D, now).values());
    e.show = Math.max(e.at, closeSeen + grace + RESULT_AFTER_GRACE_MS);
  }
  return e.show ?? e.at;
}

/** When round o's betting window started on this page: the first chip seen
 *  (a version with something on it, signed by its player's pinned key; from
 *  a re-arm on, only one seen since), or the end of the last round's show if
 *  later. Null before any chip: the window isn't armed. At craps a goodbye
 *  never starts one, nor does any version of a player whose latest one on
 *  the roll is a goodbye: a page leaving opens no roll (and a re-arm because
 *  everyone on the roll left isn't followed by a window the goodbye that
 *  made it opens, or a version before it that came in with it). */
function windowStart(st: TableState, sc: Scan, o: number, showEnd: number, now: number): number | null {
  const from = st.rearm && st.rearm.r === o ? st.rearm.at : -Infinity;
  const craps = st.game === 'craps' && o === sc.res.open;
  let first = Infinity;
  for (const [pid, keys] of sc.slips.get(o) ?? []) {
    if (craps && (sc.res.felts.get(pid)?.rec as CrapsSlipRec | undefined)?.l === 1) continue;
    const pin = keyFor(pid);
    for (const key of keys) {
      const s = st.slipOf(sc.ses?.get(key));
      if (!s || s.b.length === 0 || s.k !== pin || (s as CrapsSlipRec).l === 1) continue;
      const at = seen(st, key, now);
      if (at >= from && at < first) first = at;
    }
  }
  return first === Infinity ? null : Math.max(first, showEnd);
}

/**
 * When round o's window started on this page: the first start windowStart
 * gave for the round, kept (st.window) so a version that left the session
 * (a trim copies only latest versions) or one counted later at its arrival
 * stamp doesn't move it; but never before the end of the show on screen
 * (`showEnd`), so a late rewrite of the round before, shown again, gives
 * every player a full window after it. A re-arm clears what was kept
 * (build), and so does a wake. It is open for the round's own bet time
 * (croupier setBetTime), on a page that comes in while it runs too; one that
 * is armed again, for the owner's as it is by then.
 */
function windowOf(st: TableState, sc: Scan, o: number, showEnd: number, now: number): number | null {
  const w = st.window;
  if (w && w.r === o) return Math.max(w.at, showEnd);
  const at = windowStart(st, sc, o, showEnd, now);
  if (at !== null) {
    const again = st.rearm?.r === o;
    st.window = { r: o, at, ms: st.game === 'craps' ? CRAPS_BET_WINDOW_MS : betWindowMs(st.t, again ? undefined : { inc: st.inc, r: o }) };
  }
  return at;
}

function payoutsOf(D: RoundView): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [pid, paid] of D.payouts) if (paid > 0n) out[pid] = clampSafe(paid);
  return out;
}

function build(st: TableState, res: FoldResult, now: number): ViewEntry {
  const sc = scanOf(st, res);
  const chain = lastDecided(res);
  // (Past a trim, the round the checkpoint kept, if this page saw it: not
  // one it saw decided at that round on the other side of a split, which
  // the checkpoint dropped. The close is all the checkpoint names of it.)
  let D = chain ?? (st.lastD && st.lastD.r === res.base.u && st.lastD.close === res.base.l ? st.lastD : null);
  const onChain = chain !== null;
  // 🔁 The L7 fix (§6.2 C): a page that saw the round the checkpoint kept
  // decided one way (every reveal, say) but whose trimmer decided it another
  // (a forfeit it never saw) used to keep showing its own result. Now the
  // round-u view re-derives the trimmer's decision from the copies and, when
  // it differs, shows it — the felt notes the round was decided a way this
  // page didn't see (unseen). Only while this page's own view of round u
  // stands (not once the chain moved past it).
  let unseen: Decision | undefined;
  if (!onChain && D && D.r === res.base.u) {
    const chosen = chosenRoundU(st, res);
    if (chosen && chosen.d !== decisionSig(D)) { D = chosen.view; unseen = chosen.view.decided ?? undefined; }
  }
  // The ⚙ card's verdict on D while its records are in the session: a trim
  // that takes them away leaves it (roundCheck), the card opened or not.
  if (onChain) checkOf(st, res, now);
  const show = D ? showStart(st, sc, D, onChain, now) : 0;
  // A forfeit's result waits out every page's grace.
  const held = D !== null && D.decided === 'forfeit' && now < show;
  if (st.game === 'craps') return buildCraps(st, res, sc, D, onChain, show, held, now, unseen);
  let phase: RouletteTableState['phase'];
  let round: number;
  let holding: RoundView | null = null;
  let validUntil = Infinity;
  let deadline: number | undefined;
  if (res.tip) {
    phase = 'closing';
    round = res.tip.r;
    holding = res.tip;
  } else if (D && held) {
    phase = 'closing';
    round = D.r;
    holding = D;
    validUntil = show;
  } else if (D && now < show + SHOW_MS) {
    phase = 'settled';
    round = D.r;
    validUntil = show + SHOW_MS;
  } else {
    phase = 'betting';
    round = res.open;
    const showEnd = D ? show + SHOW_MS : 0;
    let start = windowOf(st, sc, round, showEnd, now);
    // Run out with every chip taken down: arm again on the next one, as an
    // owner-run table opens a fresh round after an empty one.
    if (start !== null && now >= start + st.window!.ms && ![...res.felts.values()].some((s) => s.rec.b.length > 0)) {
      st.rearm = { r: round, at: now };
      st.window = null;
      start = windowOf(st, sc, round, showEnd, now);
    }
    if (start !== null) {
      deadline = start + st.window!.ms;
      if (now < deadline) validUntil = deadline;
    }
  }
  const settled = phase === 'settled' && D !== null;
  const view: ComputedRouletteState = {
    kind: 'roulette',
    phase,
    round,
    result: settled ? D!.pocket : null,
    resultAt: settled ? show : 0,
    payouts: settled ? payoutsOf(D!) : null,
    ...(deadline !== undefined ? { phaseDeadline: deadline } : {}),
    ...(settled && D!.decided === 'void' ? { voided: true } : {}),
    ...(settled && unseen ? { unseen } : {}),
    inc: st.inc,
    spinKey: D && D.pocket !== null && !held ? `${D.r}:${D.pocket}` : '',
  };
  const key = `${phase}|${round}|${deadline ?? ''}|${view.spinKey}|${view.unseen ?? ''}`;
  return { res, gen: clock.gen, builtAt: now, validUntil, view, key, firstKey: key, D, onChain, holding };
}

/** Table st's view at `now`: the cached one while the fold result and the
 *  clock generation are the same and no phase boundary has passed. */
function viewOf(st: TableState, res: FoldResult, now: number): ViewEntry {
  const e = st.view;
  if (e && e.res === res && e.gen === clock.gen && now >= e.builtAt && now < e.validUntil) return e;
  const next = build(st, res, now);
  if (e && e.res === res) next.firstKey = e.firstKey;
  st.view = next;
  return next;
}

/**
 * The state of computed table `t` on this page's clock, shaped as a
 * RouletteTableState (plus `inc` and `spinKey`): null when t isn't a
 * computed table or casinoDoc has counted nothing of it yet. Cached: O(1)
 * until the fold moves or the next phase boundary passes.
 */
export function readComputedRoulette(t: string, now = Date.now()): ComputedRouletteState | null {
  lookAtClock(now);
  const at = tableOf(t, 'roulette');
  return at ? viewOf(at.st, at.res, now).view as ComputedRouletteState : null;
}

/**
 * Each bettor's chips on the felt of round `round` as this page shows them:
 * while closing, the felts the close froze (the tip's, or a forfeit's round
 * while its result waits); while betting, each player's latest felt with
 * something on it; while settled, none (the felt reads empty, as an
 * owner-run table's does). Empty for any other round.
 */
export function readComputedBets(t: string, round: number, now = Date.now()): Record<string, RouletteBet[]> {
  lookAtClock(now);
  const at = tableOf(t, 'roulette');
  if (!at) return {};
  const e = viewOf(at.st, at.res, now);
  if (e.view.round !== round) return {};
  if (!e.bets) {
    const out: Record<string, RouletteBet[]> = {};
    if (e.view.phase === 'closing' && e.holding) {
      const sc = scanOf(at.st, e.res);
      for (const pid of e.holding.present) {
        const s = frozenSlip(sc, e.holding, pid);
        if (s) out[pid] = rouletteFelt(s);
      }
    } else if (e.view.phase === 'betting') {
      for (const [pid, s] of e.res.felts) if (s.rec.b.length > 0) out[pid] = rouletteFelt(s.rec);
    }
    e.bets = out;
  }
  return e.bets as Record<string, RouletteBet[]>;
}

/** Player `me`'s chips on round `round`'s felt (readComputedBets), with the
 *  felt this page holds back to write (the coalescing) laid over it. */
export function readMyComputedBets(t: string, me: string, round: number, now = Date.now()): RouletteBet[] {
  const bets = readComputedBets(t, round, now);
  const st = stateOf(t);
  const p = st?.pending;
  if (p && p.r === round && me === getPlayerId() && st!.view?.view.phase === 'betting' && st!.view.view.round === round) {
    return p.felt as RouletteBet[];
  }
  return bets[me] ?? [];
}

// ── 🎲 The craps table's phases and view ─────────────────────────────────────

/** What the holder's latest version on the roll says during the wait for
 *  the throw (display only: no turn reads it): a goodbye ('gone'); none,
 *  with riding bets ('absent': gone between rolls, or their page asleep);
 *  none and no riding bets, or an empty felt ('none': no bet down); chips
 *  and no stand ('away'); chips at a stand ('here'). */
export type ShooterSlip = 'gone' | 'absent' | 'none' | 'away' | 'here';

/**
 * A computed craps table's state in the shape the felt draws a PR 1 craps
 * table's in (phase, roll, point, dice, the shooter while one throws), plus
 * its incarnation and the dice's roll key: `<roll>:<d1><d2>` of the last
 * decided roll once its result may show, '' otherwise (the dice land again
 * only when it changes, so an honest rival close with the same dice moves
 * nothing, and a rewritten roll does). And what the table's own lines read.
 */
export interface ComputedCrapsState extends CrapsTableState {
  inc: string;
  rollKey: string;
  /** With the roll key, the record that decided its roll: the forfeit's
   *  hash, else the close's (a void has no faces, so no key). A roll held
   *  again for a forfeit's show that comes back on the decision whose faces
   *  already landed (a wake shows the last roll again) flies nothing; a new
   *  decision of it flies, even on the same faces. '' with no key. */
  rollBy: string;
  /** Who holds the dice now (absent: the stickman's hand). */
  holder?: string;
  /** The holder was counted at their stand on the last roll that had dice:
   *  the roll waits for their throw. */
  shooterInPlay: boolean;
  /** During the wait for the throw: the holder's latest version on the roll
   *  (ShooterSlip), and whether it says no bet down. */
  shooterSlip?: ShooterSlip;
  shooterNoBet?: boolean;
  /** Closing with no close in, on a page with no felt of its own on the
   *  roll, once every close turn has passed: when betting opens again (the
   *  re-arm after a crash, a hidden tab or a dead link). */
  stallUntil?: number;
  /** The end of the show before this roll's window (0 with none): a throw
   *  from before a re-show of the last roll doesn't play after it. */
  showEnd: number;
  /** When this page last took this roll back to betting (a re-arm), if it
   *  did: a throw seen by then doesn't play once the roll closes again. */
  rearmAt?: number;
  /** Settled: pid → won (or lost, negative) this roll, for pids with a bet
   *  decided on it; the pids whose only decided bets pushed; who holds the
   *  dice after the roll. */
  amounts?: Record<string, number>;
  pushes?: string[];
  shooterAfter?: string;
  /** Settled: who held the dice before the roll (absent: the stickman), and
   *  the point before it (null: a come-out). */
  holderBefore?: string;
  pointBefore?: number | null;
  /** How many players have bets riding on the table as it shows: into the
   *  roll on screen while one is held, else into the next. */
  riders: number;
  /** 🔁 The L7 fix: when the shown roll was re-decided from the trim's copies
   *  (the round-u view), the decider the trimmer used, which this page saw
   *  decided another way. Absent when this page's own view stands. */
  unseen?: Decision;
}

/** The view of a craps incarnation (build, after its common part: the last
 *  decided roll D, when its result shows, whether a forfeit holds it). The
 *  same phases as roulette's, with the craps beats, then, once the window
 *  runs out, the wait for the throw while the holder is in play, and the
 *  re-arms that let a roll everyone left, or one nobody closes, take bets
 *  again. */
function buildCraps(
  st: TableState, res: FoldResult, sc: Scan, D: RoundView | null, onChain: boolean, show: number, held: boolean, now: number,
  unseen?: Decision,
): ViewEntry {
  const me = getPlayerId();
  const carry = res.carry as CrapsCarry;
  const showEnd = D ? show + CRAPS_SHOW_MS : 0;
  // (A fling of this page's made before the show on screen ends came before
  // a re-show of the roll before: the shooter throws again.)
  if (st.flung && st.flung.at < showEnd) st.flung = null;
  let phase: CrapsTableState['phase'];
  let round: number;
  let holding: RoundView | null = null;
  let validUntil = Infinity;
  let deadline: number | undefined;
  let point: number | null = carry.p === 0 ? null : carry.p;
  let holder = carry.h;
  let inPlay = carry.i === 1;
  let shooter: string | undefined;
  let shooterSlip: ShooterSlip | undefined;
  let stallUntil: number | undefined;
  let betEnd: number | undefined;
  if (res.tip) {
    phase = 'closing';
    round = res.tip.r;
    holding = res.tip;
  } else if (D && held) {
    // (The roll before its result: the point and the dice's holder as they
    // stood when it was thrown.)
    phase = 'closing';
    round = D.r;
    holding = D;
    validUntil = show;
    point = D.craps?.pointBefore ?? null;
    holder = D.craps?.sIn.h;
    inPlay = D.craps?.sIn.i === 1;
  } else if (D && now < showEnd) {
    phase = 'settled';
    round = D.r;
    validUntil = showEnd;
  } else {
    round = res.open;
    const waits = carry.h !== undefined && carry.i === 1;
    // (A close of the roll still being checked: no tip yet, but no more
    // turns, and no wait.)
    const closeIn = res.openCloses.some((c) => c.state !== 'invalid');
    const chips = [...res.felts.values()].filter((s) => s.rec.b.length > 0);
    const mine = res.felts.get(me);
    const ownChips = mine !== undefined && mine.rec.b.length > 0 && (mine.rec as CrapsSlipRec).l !== 1;
    const n = new Set(chips.map((s) => s.rec.k)).size;
    // W: the end of betting; then the wait; `stall`, once every ordinary
    // close turn has passed.
    const timesOf = (start: number): { W: number; stall: number } => {
      const W = start + st.window!.ms;
      return { W, stall: (waits ? W + CRAPS_SHOOTER_MS : W) + (n + 1) * STAGGER_MS };
    };
    let start = windowOf(st, sc, round, showEnd, now);
    if (start !== null) {
      const { W, stall } = timesOf(start);
      // Run out with every chip taken down (roulette's rule); everyone with
      // chips on the roll has said goodbye (at once: the window lets go of
      // the gone); or, on a page with no felt of its own, nobody closed it
      // well past every turn (the bettors' pages crashed, hid or lost their
      // link), so a newcomer can bet.
      if ((now >= W && chips.length === 0)
        || (chips.length > 0 && chips.every((s) => (s.rec as CrapsSlipRec).l === 1))
        || (!ownChips && !closeIn && now >= stall + GRACE_MAX_MS)) {
        st.rearm = { r: round, at: now };
        st.window = null;
        start = windowOf(st, sc, round, showEnd, now);
      }
    }
    if (start === null) {
      phase = 'betting';
    } else {
      const { W, stall } = timesOf(start);
      const end = W + CRAPS_SHOOTER_MS;
      betEnd = W;
      if (now < W) {
        phase = 'betting';
        deadline = W;
      } else if (waits && !closeIn && now < end) {
        // The wait for the throw. No fling offered on the holder's own page
        // while their player has no felt of their own down (the stickman
        // throws when it ends): the wait itself is the room's.
        phase = 'closing';
        deadline = end;
        shooter = carry.h === me && !ownChips ? undefined : carry.h;
        const hl = res.felts.get(carry.h!);
        const rec = hl?.rec as CrapsSlipRec | undefined;
        shooterSlip = !rec ? (own(carry.w, carry.h!).length > 0 ? 'absent' : 'none')
          : rec.l === 1 ? 'gone' : rec.b.length === 0 ? 'none' : rec.t === undefined ? 'away' : 'here';
      } else {
        phase = 'closing';
        if (!ownChips && !closeIn && now >= stall) stallUntil = stall + GRACE_MAX_MS;
      }
      for (const at of [W, end, stall, stall + GRACE_MAX_MS]) if (at > now && at < validUntil) validUntil = at;
    }
  }
  const settled = phase === 'settled' && D !== null;
  const roll = D?.craps;
  const dice = settled && roll?.dice ? roll.dice : null;
  const view: ComputedCrapsState = {
    kind: 'craps',
    phase,
    round,
    point: settled ? roll?.pointAfter ?? null : point,
    dice,
    result: dice ? dice[0] + dice[1] : null,
    resultAt: settled ? show : 0,
    payouts: settled ? payoutsOf(D!) : null,
    ...(settled && roll?.sevenOut ? { sevenOut: true } : {}),
    ...(settled && D!.decided === 'void' ? { voided: true } : {}),
    ...(settled && unseen ? { unseen } : {}),
    ...(deadline !== undefined ? { phaseDeadline: deadline } : {}),
    ...(phase === 'betting' && holder !== undefined ? { shooter: holder } : shooter !== undefined ? { shooter } : {}),
    inc: st.inc,
    rollKey: D && roll?.dice && !held ? `${D.r}:${roll.dice[0]}${roll.dice[1]}` : '',
    rollBy: D && roll?.dice && !held ? D.forfeit?.hash ?? D.close : '',
    ...(holder !== undefined ? { holder } : {}),
    shooterInPlay: inPlay,
    ...(shooterSlip !== undefined ? { shooterSlip, shooterNoBet: shooterSlip === 'none' } : {}),
    ...(stallUntil !== undefined ? { stallUntil } : {}),
    showEnd,
    ...(st.rearm?.r === round ? { rearmAt: st.rearm.at } : {}),
    ...(settled && roll ? {
      amounts: amountsOf(roll.amounts),
      pushes: [...roll.pushes].sort(),
      ...(roll.sOut.h !== undefined ? { shooterAfter: roll.sOut.h } : {}),
      ...(roll.sIn.h !== undefined ? { holderBefore: roll.sIn.h } : {}),
      pointBefore: roll.pointBefore,
    } : {}),
    riders: Object.keys((holding === D && roll ? roll.sIn : carry).w).length,
  };
  const key = `${phase}|${round}|${deadline ?? ''}|${view.rollKey}|${view.shooter ?? ''}|${stallUntil ?? ''}|${view.unseen ?? ''}`;
  return { res, gen: clock.gen, builtAt: now, validUntil, view, key, firstKey: key, D, onChain, holding, ...(betEnd !== undefined ? { betEnd } : {}) };
}

function amountsOf(m: ReadonlyMap<string, bigint>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [pid, n] of m) out[pid] = clampSafe(n);
  return out;
}

/**
 * The state of computed craps table `t` on this page's clock, shaped as a
 * CrapsTableState (ComputedCrapsState): null when t isn't a computed craps
 * table or casinoDoc has counted nothing of it yet. Cached, as roulette's.
 */
export function readComputedCraps(t: string, now = Date.now()): ComputedCrapsState | null {
  lookAtClock(now);
  const at = tableOf(t, 'craps');
  return at ? viewOf(at.st, at.res, now).view as ComputedCrapsState : null;
}

/** The felt pid's latest version on the open roll stands for while no close
 *  is in: its own when its stamp matches and the table rules allow the
 *  change, else the riding bets (computedCraps standingOf's rule). */
function standingFelt(carry: CrapsCarry, pid: string, s: SlipInfo | undefined): CrapsBet[] {
  const C = own(carry.w, pid);
  const rec = s?.rec as CrapsSlipRec | undefined;
  return rec && rec.o === basisOf(carry, pid) && changeOk(C, rec.b, carry.p === 0 ? null : carry.p) ? rec.b : C;
}

/**
 * Each player's chips on computed craps table `t`'s felt for roll `round`
 * as this page shows them: while betting, during the wait for the throw and
 * while nobody has closed the roll, each player's standing felt (their
 * latest version's if it was built on the table as it stands, else their
 * riding bets) and every rider with no version at their riding bets; while
 * a close holds the roll (the tip, or a forfeit's roll before its result),
 * each player's felt as the roll plays it; while settled, what rides on.
 * Empty for any other roll.
 */
export function readComputedCrapsBets(t: string, round: number, now = Date.now()): Record<string, CrapsBet[]> {
  lookAtClock(now);
  const at = tableOf(t, 'craps');
  if (!at) return {};
  const e = viewOf(at.st, at.res, now);
  if (e.view.round !== round) return {};
  if (!e.bets) {
    const out: Record<string, CrapsBet[]> = {};
    const carry = e.res.carry as CrapsCarry;
    const roll = e.holding?.craps;
    if (e.holding && roll) {
      const sc = scanOf(at.st, e.res);
      for (const [pid, fate] of roll.fates) {
        const s = fate === 'ok' ? frozenSlip(sc, e.holding, pid) : null;
        const B = s ? s.b as CrapsBet[] : own(roll.sIn.w, pid);
        if (B.length > 0) out[pid] = B;
      }
    } else if (e.view.phase === 'settled') {
      for (const pid of Object.keys(carry.w)) out[pid] = own(carry.w, pid);
    } else {
      for (const pid of new Set([...Object.keys(carry.w), ...e.res.felts.keys()])) {
        const B = standingFelt(carry, pid, e.res.felts.get(pid));
        if (B.length > 0) out[pid] = B;
      }
    }
    e.bets = out;
  }
  return e.bets as Record<string, CrapsBet[]>;
}

/**
 * Player `me`'s felt on computed craps table `t`'s roll `round`, and the
 * stamp a change of it is built on (basisOf the table as this page has it):
 * the felt this page holds back to write when it was built on that state
 * and betting is open on the roll (a held felt never goes once betting
 * ends, so it isn't shown then), else the felt readComputedCrapsBets shows.
 * A write passes the stamp back (writeComputedCrapsSlip): a felt built
 * before the roll before changed is refused, not written over the new one.
 */
export function readMyComputedCrapsBets(t: string, me: string, round: number, now = Date.now()): { felt: CrapsBet[]; basis: string } {
  const bets = readComputedCrapsBets(t, round, now);
  const st = stateOf(t);
  const carry = (st?.lastRes?.carry as CrapsCarry | undefined) ?? EMPTY_CARRY;
  const basis = basisOf(carry, me);
  const p = st?.pending;
  const v = st?.view?.view;
  if (p && p.r === round && p.basis === basis && me === getPlayerId() && v?.phase === 'betting' && v.round === round) {
    return { felt: p.felt as CrapsBet[], basis };
  }
  return { felt: bets[me] ?? [], basis };
}

/** What became of this page's player's slip in a decided round: frozen (it
 *  played, or a void handed it back), left out (the close didn't take the
 *  felt they had chips on, or named one the room never had: chips back),
 *  late (its seed came after the grace: forfeited), forfeited (no seed at
 *  all). A felt taken down before the close is none of these. */
export type MySlipFate = 'frozen' | 'left-out' | 'late' | 'forfeited';

/** What the ⚙ card says of the last decided round: how it was decided,
 *  whose seeds counted, and what this page saw that the room should know. */
export interface ComputedRoundCheck {
  round: number;
  decided: Decision;
  /** Seeds counted, of the bettors the close froze. */
  counted: number;
  of: number;
  /** Frozen bettors whose slip the room never had (never staked). */
  missing: string[];
  /** The forfeit's writer, as this page knows the key (display only). */
  forfeitBy: string | null;
  /** This page's player's slip, or null with none in the round. */
  mine: MySlipFate | null;
  /** 🚩 Bettors a forfeit left out whose seed this page saw in the grace. */
  dropped: string[];
  /** 🏠 Whether the round was a Fair one (its close named a house
   *  commitment); `decided` is 'house' when the house's reveal decided it. */
  fair: boolean;
  /** 🚩 Bettors the house's reveal left out whose seed this page saw in the
   *  grace, before it saw the house's reveal. */
  houseDropped: string[];
  /** A Fair round an abandon voided, no house reveal listing its close
   *  (this page has): the house never revealed its seed. */
  houseVoid: boolean;
  /** A Fair round an abandon voided while the house's reveal listing it
   *  waited on seeds this page never had: those bettors (sorted). The house
   *  revealed; the round went void for want of theirs. */
  houseWaited: string[];
  /** 🚩 Bettors whose frozen slip a key other than their pinned one signed. */
  pinMismatch: string[];
  /** 🚩 Chips by which the checkpoint opening this session differs from what
   *  this page had folded of those rounds (0: it agrees, or can't tell); at
   *  craps its riding bets too, spot by spot, and one for a point or a
   *  holder that differs. */
  checkpointDiff: number;
  /** 🚩 The last round this page saw decided and then replaced by a close
   *  that came after its seeds were out (noteReplaced); absent for none. */
  replaced?: number;
  /** 🚩 At craps: players whose slip broke a table rule on the roll (its
   *  changes didn't apply). A slip built on a table that changed under it,
   *  or a newcomer at a full table, is no rule broken. */
  illegal?: string[];
  /** At craps, on a roll a forfeit decided: the other bettors the close
   *  froze whose seed didn't count (it never came, or came late), sorted. A
   *  rider who adds nothing can hold its seed back once it has seen the
   *  others' and have the forfeit draw again without it: the card names
   *  them. */
  uncounted?: string[];
  /** At craps: the roll as it went (no dice on a void), the point after it
   *  and whether it sevened out; how many players' bets rode on it with no
   *  slip of theirs frozen, so no seed of theirs in the dice; this page's
   *  player's part (crapsMine: the chips they added and lost, whether they
   *  added any); and the checkpoint's difference split, the nets by chips
   *  and whether the table it hands on differs (riding bets, point, the
   *  dice's hands). */
  roll?: { dice: [number, number] | null; pointBefore: number | null; pointAfter: number | null; sevenOut: boolean };
  unseeded?: number;
  mineLost?: number;
  mineAdded?: boolean;
  checkpointNets?: number;
  checkpointCarry?: boolean;
  /** 🏛️ (E) How this page stands to check the checkpoint the live session
   *  opened from: 'unseen' (it never saw round u decided), 'split' (it saw
   *  round u decided with another close — a fork or forged `l`), 'same' (same
   *  close: the nets/carry lines mean something). Absent when no trim this
   *  page folded set it. */
  covered?: 'unseen' | 'split' | 'same';
  /** 🔁 Set when a trim decided this round a way this page never saw (the L7
   *  fix): the trimmer's decision (matching the felt). The other fields then
   *  describe that decision — the one the copies carry — not this page's own
   *  remembered verdict, and the card notes the round decided unseen. */
  unseen?: Decision;
}

/** At craps: the checkpoint's difference split (ComputedRoundCheck). */
const cpPartsOf = (st: TableState, res: FoldResult): { checkpointNets?: number; checkpointCarry?: boolean } => {
  if (st.game !== 'craps') return {};
  const d = st.cpDiff && st.cpDiff.sid === res.base.sid ? st.cpDiff : null;
  return { checkpointNets: d?.nets ?? 0, checkpointCarry: d?.carry ?? false };
};

const replacedOf = (st: TableState): { replaced?: number } => (st.replaced !== null ? { replaced: st.replaced } : {});

/** The craps fields of decided roll D's check (ComputedRoundCheck). */
function crapsCheck(st: TableState, sc: Scan, res: FoldResult, D: RoundView, me: string): Partial<ComputedRoundCheck> {
  const roll = D.craps!;
  const mine = crapsMine(st, sc, D, me, getIdentityPub());
  return {
    illegal: [...roll.fates].filter(([, f]) => f === 'illegal').map(([pid]) => pid).sort(),
    uncounted: D.decided === 'forfeit' || D.decided === 'house' ? D.present.filter((pid) => pid !== me && !D.counted.includes(pid)) : [],
    roll: { dice: roll.dice, pointBefore: roll.pointBefore, pointAfter: roll.pointAfter, sevenOut: roll.sevenOut },
    unseeded: [...roll.fates.values()].filter((f) => f === 'rider').length,
    mineLost: mine.lost,
    mineAdded: mine.added,
    ...cpPartsOf(st, res),
  };
}

/** 🔁 The ⚙ card for round u after a trim decided it a way this page never
 *  saw (L7): the cached verdict `base` — this page's own observations of the
 *  close (checkpointDiff, pinMismatch, replaced) kept — with the decision
 *  facts rebuilt from the chosen round-u view `v` (the trimmer's, matching the
 *  felt), the timing flags this page can't claim against an unseen record
 *  dropped, and the round noted unseen. */
function l7Check(base: ComputedRoundCheck, v: RoundView): ComputedRoundCheck {
  const me = getPlayerId();
  const F = v.forfeit?.rec;
  const mine: MySlipFate | null = v.present.includes(me)
    ? v.decided === 'void' || v.counted.includes(me) ? 'frozen' : v.revealed.includes(me) ? 'late' : 'forfeited'
    : base.mine; // left-out is the close's doing, not the decision's
  return {
    ...base,
    decided: v.decided!,
    counted: v.counted.length,
    of: Object.keys(v.frozen).length,
    missing: v.missing,
    forfeitBy: F ? v.present.find((pid) => keyFor(pid) === F.k) ?? null : null,
    mine,
    dropped: [],
    houseDropped: [],
    fair: v.closeRec.h !== undefined,
    houseVoid: v.decided === 'void' && v.closeRec.h !== undefined && v.house === undefined && v.houseWaits === undefined,
    houseWaited: v.decided === 'void' ? v.houseWaits ?? [] : [],
    unseen: v.decided ?? undefined,
    ...l7Craps(v, me),
  };
}

/** 🔁 The craps fields of an L7 round-u card, from the chosen view `v`: the
 *  roll as the trimmer's decision had it, all derivable from the view. This
 *  page's `mineAdded` stays as `base` had it (whether it put chips on during
 *  the roll is its own doing, frozen by the close, not the decision's); only
 *  `mineLost` follows the decided roll. */
function l7Craps(v: RoundView, me: string): Partial<ComputedRoundCheck> {
  if (!v.craps) return {};
  const roll = v.craps;
  return {
    illegal: [...roll.fates].filter(([, f]) => f === 'illegal').map(([pid]) => pid).sort(),
    uncounted: v.decided === 'forfeit' || v.decided === 'house' ? v.present.filter((pid) => pid !== me && !v.counted.includes(pid)) : [],
    roll: { dice: roll.dice, pointBefore: roll.pointBefore, pointAfter: roll.pointAfter, sevenOut: roll.sevenOut },
    unseeded: [...roll.fates.values()].filter((f) => f === 'rider').length,
    mineLost: clampSafe(roll.lost.get(me) ?? 0n),
  };
}

function roundCheck(st: TableState, res: FoldResult, now: number): ComputedRoundCheck | null {
  const D = lastDecided(res);
  const cp = st.cpDiff && st.cpDiff.sid === res.base.sid ? st.cpDiff : null;
  const diff = cp?.chips ?? 0;
  const coveredOf: { covered?: 'unseen' | 'split' | 'same' } = cp ? { covered: cp.covered } : {};
  if (!D) {
    // A trim took the round out of the session: what this page said of it,
    // if it is the round the checkpoint kept.
    const kept = res.base.l !== null ? st.checks.get(res.base.l) : undefined;
    if (kept?.round !== res.base.u) return null;
    const base: ComputedRoundCheck = { ...kept, checkpointDiff: diff, ...replacedOf(st), ...cpPartsOf(st, res), ...coveredOf };
    // 🔁 L7: the trim may have decided round u a way this page never saw. When
    // the round-u view's chosen candidate differs from this page's own verdict
    // (st.lastD, as the felt compares it), show the trimmer's decision here too
    // — matching the felt — rather than the stale cached verdict.
    const own = st.lastD && st.lastD.r === res.base.u && st.lastD.close === res.base.l ? st.lastD : null;
    if (!own) return base;
    const chosen = chosenRoundU(st, res);
    return chosen && chosen.d !== decisionSig(own) ? l7Check(base, chosen.view) : base;
  }
  const sc = scanOf(st, res);
  const me = getPlayerId();
  const F = D.forfeit?.rec;
  let mine: MySlipFate | null = null;
  if (D.present.includes(me)) {
    mine = D.decided === 'void' || D.counted.includes(me) ? 'frozen' : D.revealed.includes(me) ? 'late' : 'forfeited';
  } else if (D.frozen[me] !== undefined || (latestOwnSlip(st, sc, D.r, me, getIdentityPub())?.b.length ?? 0) > 0) {
    // (Left out: the close named a slip of theirs the room never had, or
    // left out the felt they had down. Not a felt they took down before it:
    // a close freezes felts with chips on, and theirs had none.)
    mine = 'left-out';
  }
  let dropped: string[] = [];
  let houseDropped: string[] = [];
  // Only of a close stamped as it came (not before a wake: a load stamps it
  // with everything else) and seen before the forfeit, or the house's
  // reveal: otherwise every seed reads as seen with it, in time or not. (Of
  // the house's, only a seed seen before its reveal: one that crossed it on
  // the way counts nothing, and the house can't have had it.)
  const closeAt = computedSeenAt(st.t, `c:${D.r}:${D.close}`, st.inc);
  const H = D.decided === 'house' ? D.house : undefined;
  if ((F || H) && closeAt !== undefined && closeAt > clock.realFrom) {
    const closeSeen = seen(st, `c:${D.r}:${D.close}`, now);
    const byAt = F ? seen(st, `f:${D.r}:${D.forfeit!.hash}`, now) : seen(st, `h:${D.r}:${H!.hash}`, now);
    if (closeSeen < byAt) {
      const times = revealsSeen(st, sc, D, now);
      const until = closeSeen + graceOf(closeSeen, times.values());
      const inTime = (pid: string): boolean => (times.get(pid) ?? Infinity) <= until;
      if (F) dropped = D.present.filter((pid) => !F.n.includes(pid) && inTime(pid));
      else houseDropped = D.present.filter((pid) => !D.counted.includes(pid) && inTime(pid) && times.get(pid)! < byAt);
    }
  }
  const pinMismatch = D.present.filter((pid) => {
    const pin = keyFor(pid);
    const s = frozenSlip(sc, D, pid);
    return pin !== undefined && s !== null && s.k !== pin;
  });
  const out: ComputedRoundCheck = {
    round: D.r,
    decided: D.decided!,
    counted: D.counted.length,
    of: Object.keys(D.frozen).length,
    missing: D.missing,
    forfeitBy: F ? D.present.find((pid) => keyFor(pid) === F.k) ?? null : null,
    mine,
    dropped,
    fair: D.closeRec.h !== undefined,
    houseDropped,
    houseVoid: D.decided === 'void' && D.closeRec.h !== undefined && D.house === undefined && D.houseWaits === undefined,
    houseWaited: D.decided === 'void' ? D.houseWaits ?? [] : [],
    pinMismatch,
    checkpointDiff: diff,
    ...replacedOf(st),
    ...(D.craps ? crapsCheck(st, sc, res, D, me) : {}),
    ...coveredOf,
  };
  // 🔁 L7 across a restore (§6.2 C): don't cache a forgery's check over this
  // page's honest one while a restore is pending (forgedStands). A populated
  // rewind — a replay whose session decides the checkpoint's close another way
  // (full reveals over the trimmer's forfeit, say) — folds that close here, and
  // caching it would clobber the honest check keyed by the same close; once the
  // head is back, roundCheck reads this cache as `kept` and the ⚙ card would
  // show the forgery's verdict while the felt (built from the preserved
  // st.lastD) shows the honest one. The live card still returns `out` during
  // the excursion; only the cache the restore reads back is protected (the twin
  // of the st.lastD freeze in noteResult).
  if (!forgedStands(st)) st.checks.set(D.close, out);
  return out;
}

/**
 * The ⚙ card's verdict on computed table `t`'s last decided round (null for
 * none): how it was decided, seeds counted n of m, who was missing, the
 * forfeit's writer, what became of this page's slip, and the flags — a
 * forfeit dropped a seed this page saw in time, a frozen slip isn't signed
 * by its player's pinned key, the checkpoint differs from what this page saw,
 * a round this page saw decided was replaced after its seeds were out.
 */
export function computedRoundCheck(t: string, now = Date.now()): ComputedRoundCheck | null {
  lookAtClock(now);
  const at = tableOf(t);
  return at ? checkOf(at.st, at.res, now) : null;
}

/** Table st's round check for fold result `res`, once per result and clock
 *  generation. */
function checkOf(st: TableState, res: FoldResult, now: number): ComputedRoundCheck | null {
  if (!st.check || st.check.res !== res || st.check.gen !== clock.gen) {
    st.check = { res, gen: clock.gen, out: roundCheck(st, res, now) };
  }
  return st.check.out;
}

/** 🏛️ The ⚙ card's checkpoint readout for computed table `t` (design §6.2
 *  D + E), null for one this page doesn't track: the owner-check label (who
 *  checked the checkpoint the live session opened from, L-0..L-7, display
 *  only), that checkpoint's round, and how this page stands to check it
 *  itself (`covered`: unseen / split / same, or null when no trim this page
 *  folded set it). Shown on every page, round decided or not. */
export interface ComputedCheckpointView {
  label: string | null;
  round: number;
  covered: 'unseen' | 'split' | 'same' | null;
  /** 🏛️ Whether this page has stood down from putting the owner-signed
   *  checkpoint back (B12: a run of worse overwrites it reads as a disagreement
   *  over the owner's key). The ⚙ card shows PAGES DISAGREE while it holds. */
  backedOff: boolean;
}
export function computedCheckpointView(t: string, now = Date.now()): ComputedCheckpointView | null {
  lookAtClock(now);
  // (🔒 A game's checkpoints are its house's, resolved by its authority, with
  // no owner-signed `hs:` to label or back off from: the card's lines at a
  // game are PR 6c-4c's.)
  const at = ordinaryTableOf(t);
  if (!at) return null;
  const { st, res } = at;
  const cp = st.cpDiff && st.cpDiff.sid === res.base.sid ? st.cpDiff : null;
  return {
    label: checkpointLabelOf(st.t, st.inc, res.base.sid, res.base.u),
    round: res.base.u,
    covered: cp?.covered ?? null,
    backedOff: houseSumBackedOff(st.t, st.inc, now),
  };
}

// ── ✍️ Writing ───────────────────────────────────────────────────────────────

/** Sign `body` (k already this page's pub) for the table and incarnation of `ctx`. */
function signed<T extends { k: string }>(ctx: FoldCtx, kind: SignedKind, body: T): T & { g: string } {
  return { ...body, g: signIdentity(signBytes(kind, ctx, body)) };
}

/** Write one record into the live session (looked up afresh: a trim replaces
 *  it), in a transaction of its own, and keep it to put back. A record this
 *  page signed is marked checked first, so the recount never checks it. */
function put(st: TableState, key: string, rec: object, r: number, isSigned: boolean): boolean {
  const ses = computedSessionForWrite(st.t, st.inc);
  const pk = parseKey(key);
  if (!ses || !pk) return false;
  if (isSigned) markComputedVerdict(st.t, pk.h, st.inc);
  transactCasino(() => ses.set(key, rec));
  st.mine.set(key, { r, kind: pk.kind, rec, bytes: canon(rec)! });
  return true;
}

/** Whether `ses` holds this page's record m under `key`, byte for byte. */
function holds(ses: Session, key: string, m: { rec: object; bytes: string }): boolean {
  const v = ses.get(key);
  return v === m.rec || (v !== undefined && canon(v) === m.bytes);
}

/** A craps slip's fields besides its felt: the stamp of the table it was
 *  built on, the stand its page stands at (none: that page has no table
 *  session there), and the goodbye mark. */
interface CrapsExtra {
  o: string;
  t?: number;
  l?: 1;
}

/** A craps slip's own fields, as a re-commit writes them again: only the
 *  seed, the commitment and the version change. Nothing at roulette. */
function extraOf(st: TableState, rec: AnySlipRec): CrapsExtra | undefined {
  if (st.game !== 'craps') return undefined;
  const c = rec as CrapsSlipRec;
  return { o: c.o, t: c.t, l: c.l };
}

/** Write a version of this page's player's felt on round o: the commitment
 *  of their latest one when this page holds its seed and it isn't burned
 *  (unless `fresh`), else a new seed's; v one past every version of theirs
 *  the session holds (another tab's too, under the same key: the felt the
 *  fold counts is the highest checked one), and past every one this page
 *  wrote (a trim may have taken them out of the session: a version put back
 *  later must not read as newer than this one). At craps with `extra`, the
 *  slip's other fields, signed with the felt (a craps slip without them is
 *  no slip: its key reads null, and nothing is written). */
function writeSlip(
  st: TableState, res: FoldResult, o: number, felt: RouletteBet[] | CrapsBet[], fresh: boolean, now: number, extra?: CrapsExtra,
): boolean {
  const ses = computedSessionForWrite(st.t, st.inc);
  if (!ses) return false;
  const me = getPlayerId();
  const pub = getIdentityPub();
  const cur = res.felts.get(me);
  let c: string | null = null;
  if (!fresh && cur && !burnedCommit(st, res, cur.rec.c) && seedFor(cur.rec.c, seedCtx(st, o, me)) !== null) c = cur.rec.c;
  if (c === null) {
    const seed = randomSeedHex();
    c = slipCommit(st.ctx, o, me, seed);
    keepSeed(c, seed);
  }
  // Only checked versions under this page's key: a version someone else
  // signed under this pid, or junk carrying this page's pub, can't push v
  // past the safe range and stop every write.
  let v = cur && cur.rec.r === o ? cur.rec.v : 0;
  for (const m of st.mine.values()) if (m.kind === 's' && m.r === o && (m.rec as AnySlipRec).v > v) v = (m.rec as AnySlipRec).v;
  const more = extra
    ? { o: extra.o, ...(extra.t !== undefined ? { t: extra.t } : {}), ...(extra.l === 1 ? { l: 1 as const } : {}) }
    : {};
  const rec = signed(st.ctx, 'slip', { r: o, p: me, v: v + 1, b: felt, ...more, c, k: pub });
  const key = st.keyOf(rec);
  if (!key || !put(st, key, rec, o, true)) return false;
  st.lastSlip = { r: o, at: now };
  return true;
}

/** Whether a felt goes at once: the round's first from this page, past the
 *  coalescing since the last, or inside the last second of the window. */
function slipDue(st: TableState, o: number, deadline: number | undefined, now: number): boolean {
  const last = st.lastSlip;
  return !last || last.r !== o || now < last.at || now - last.at >= COALESCE_MS
    || (deadline !== undefined && now >= deadline - FLUSH_BEFORE_MS);
}

/** The same felt, of either game (a craps felt is canonical, one spelling). */
const sameFelt = (a: readonly (RouletteBet | CrapsBet)[], b: readonly (RouletteBet | CrapsBet)[]): boolean => canon(a) === canon(b);

/** A roulette slip's felt: the fold reads a roulette incarnation's slips
 *  with asSlip, so every felt these roulette paths see is a roulette one. */
const rouletteFelt = (rec: AnySlipRec): RouletteBet[] => rec.b as RouletteBet[];

/** The felt in the exact shape a slip carries: {type, amount}, plus `pick`
 *  for the bets that have one. Throws on anything a slip can't carry. */
function cleanFelt(felt: readonly RouletteBet[]): RouletteBet[] {
  if (!Array.isArray(felt) || felt.length > MAX_SLIP_BETS) throw new TypeError('writeComputedSlip: not a felt');
  return felt.map((b) => {
    if (!isRouletteBet(b)) throw new TypeError('writeComputedSlip: not a roulette bet');
    return b.type === 'straight' || b.type === 'dozen' || b.type === 'column'
      ? { type: b.type, pick: b.pick, amount: b.amount }
      : { type: b.type, amount: b.amount };
  });
}

/** Why `felt` may not go down for this page's player now, or null: a felt
 *  with chips when 31 other players have some on and this one has none
 *  ('full'), or more chips than they have past what their felt holds
 *  ('chips': readChips already takes that hold off). */
function refusal(res: FoldResult, me: string, felt: readonly RouletteBet[], holding: boolean): 'full' | 'chips' | null {
  const stake = felt.reduce((n, b) => n + b.amount, 0);
  if (stake > 0 && !holding) {
    let others = 0;
    for (const [pid, s] of res.felts) if (pid !== me && s.rec.b.length > 0) others += 1;
    if (others >= MAX_FROZEN) return 'full';
  }
  return stake - Number(res.held.get(me) ?? 0n) > readChips(me) ? 'chips' : null;
}

/** …and at craps, a change the table rules don't allow now ('rules'), or
 *  one built before the roll before changed ('changed': the felt it was
 *  built on is gone, so nothing of it is written); and chips from a
 *  newcomer at a table holding MAX_TABLE_PIDS players ('crowded': no close
 *  freezes them, until the table is switched off and on). */
export type ComputedSlipWrite = 'ok' | 'reconnecting' | 'closed' | 'full' | 'chips' | 'rules' | 'changed' | 'crowded';

/**
 * Put this page's player's whole felt down on computed table `t`'s open
 * round (an empty felt takes everything down). 'reconnecting' while the page
 * may not act on the table (asleep, a doc holding part of an update,
 * signatures to check, no live session to write into: a felt answered 'ok'
 * is written or held), 'closed' outside betting, 'full' and 'chips' as the
 * owner-run table refuses. The first felt of a round goes at once; changes
 * within COALESCE_MS of the last go as one version when the tick flushes
 * them (readMyComputedBets shows them meanwhile), and at once in the last
 * second of the window. Throws on a felt a slip can't carry.
 */
export function writeComputedSlip(t: string, felt: readonly RouletteBet[], now = Date.now()): ComputedSlipWrite {
  lookAtClock(now);
  if (!tablesAwake(now) || !casinoWhole(t) || !computedSettled(t)) return 'reconnecting';
  // (Not a computed roulette table, or nothing counted of it yet: nothing
  // to write to.)
  const at = tableOf(t, 'roulette');
  if (!at) return 'reconnecting';
  const { st, res } = at;
  const e = viewOf(st, res, now);
  if (e.view.phase !== 'betting') return 'closed';
  const o = e.view.round;
  const clean = cleanFelt(felt);
  // (A peer deleted the session, or junk sits in its place: neither this
  // felt nor a held one would land.)
  if (!computedSessionForWrite(t)) return 'reconnecting';
  const me = getPlayerId();
  const cur = res.felts.get(me);
  if (clean.length > 0 && crowdedOut(t, me)) return 'crowded';
  // A place at a full table is a written felt with chips on it: a held one
  // isn't on the table yet (the flush asks again).
  const refused = refusal(res, me, clean, (cur?.rec.b.length ?? 0) > 0);
  if (refused) return refused;
  if (!slipDue(st, o, e.view.phaseDeadline, now)) {
    st.pending = { r: o, felt: clean };
    return 'ok';
  }
  st.pending = null;
  if (!sameFelt(cur ? rouletteFelt(cur.rec) : [], clean) && !writeSlip(st, res, o, clean, false, now)) return 'reconnecting';
  return 'ok';
}

/** A list of chips (a bet a chip, as the felt draws them) as the canonical
 *  felt a craps slip carries: summed per spot, sorted. Throws on anything a
 *  slip can't carry. */
function cleanCrapsFelt(perChip: readonly CrapsBet[]): CrapsBet[] {
  if (!Array.isArray(perChip) || perChip.length > MAX_BETS_PER_PLAYER) throw new TypeError('writeComputedCrapsSlip: not a felt');
  for (const b of perChip) if (!isCrapsBet(b)) throw new TypeError('writeComputedCrapsSlip: not a craps bet');
  const felt = canonFelt(perChip);
  if (!isCanonFelt(felt)) throw new TypeError('writeComputedCrapsSlip: more than a slip can carry');
  return felt;
}

/** Why craps felt `felt` may not go down for this page's player now, or
 *  null: chips from a newcomer (no riding bets, and no felt with chips on
 *  the roll yet) when the table has no place left as the fold counts it —
 *  every rider at the start of the roll, gone ones and ones who took
 *  everything down since included, and every other newcomer with chips on
 *  it ('full'); or more chips than they have past what the felt holds now
 *  ('chips': readChips already takes that hold off). */
function crapsRefusal(res: FoldResult, me: string, felt: readonly CrapsBet[]): 'full' | 'chips' | null {
  const carry = res.carry as CrapsCarry;
  const stake = feltSum(felt);
  const cur = res.felts.get(me);
  if (stake > 0 && own(carry.w, me).length === 0 && !(cur && cur.rec.b.length > 0)) {
    let n = Object.keys(carry.w).length;
    for (const [pid, s] of res.felts) if (pid !== me && own(carry.w, pid).length === 0 && s.rec.b.length > 0) n += 1;
    if (n >= MAX_RIDERS) return 'full';
  }
  return stake - Number(res.held.get(me) ?? 0n) > readChips(me) ? 'chips' : null;
}

/** Whether `cur` (this page's player's latest version on the roll) already
 *  says `felt`, built on `basis`, at `stand`: nothing to write. */
function crapsSlipStands(cur: SlipInfo | undefined, felt: readonly CrapsBet[], basis: string, stand: number | undefined): boolean {
  const rec = cur?.rec as CrapsSlipRec | undefined;
  return rec !== undefined && rec.o === basis && rec.l !== 1 && rec.t === stand && sameFelt(rec.b, felt);
}

/**
 * Put this page's player's whole felt down on computed craps table `t`'s
 * open roll, as a list of chips (canonicalised here), built on `basis`
 * (readMyComputedCrapsBets: the table as this page had it when the change
 * was made). 'changed' when the roll before changed since (a late seed, a
 * rewritten roll: the felt it was built on is gone); 'rules' for a change
 * the table rules don't allow now (a contract bet taken down, a line bet
 * with a point on); else as writeComputedSlip, the stand this page's table
 * session stands at signed in with it (none off the table).
 */
export function writeComputedCrapsSlip(t: string, perChip: readonly CrapsBet[], basis: string, now = Date.now()): ComputedSlipWrite {
  lookAtClock(now);
  if (!tablesAwake(now) || !casinoWhole(t) || !computedSettled(t)) return 'reconnecting';
  const at = tableOf(t, 'craps');
  if (!at) return 'reconnecting';
  const { st, res } = at;
  const e = viewOf(st, res, now);
  // (A page that said goodbye writes nothing more: leaveComputedTables.)
  if (e.view.phase !== 'betting' || st.left) return 'closed';
  const o = e.view.round;
  const clean = cleanCrapsFelt(perChip);
  const me = getPlayerId();
  const carry = res.carry as CrapsCarry;
  if (basis !== basisOf(carry, me)) return 'changed';
  if (!changeOk(own(carry.w, me), clean, carry.p === 0 ? null : carry.p)) return 'rules';
  if (!computedSessionForWrite(t)) return 'reconnecting';
  if (feltSum(clean) > 0 && own(carry.w, me).length === 0 && crowdedOut(t, me)) return 'crowded';
  const refused = crapsRefusal(res, me, clean);
  if (refused) return refused;
  if (!slipDue(st, o, e.view.phaseDeadline, now)) {
    st.pending = { r: o, felt: clean, basis };
    st.changes += 1;
    return 'ok';
  }
  st.pending = null;
  const stand = localStandOf(t, me);
  if (!crapsSlipStands(res.felts.get(me), clean, basis, stand)) {
    if (!writeSlip(st, res, o, clean, false, now, { o: basis, t: stand })) return 'reconnecting';
    st.changes += 1;
  }
  return 'ok';
}

// ── 🧹 Duties ─────────────────────────────────────────────────────────────────

/** A table World passes the computed duties: its id and its game (a bare id
 *  is a roulette table's, as World passed them before craps). */
export type ComputedTableRef = string | { id: string; game: GameName };

/**
 * Move computed tables `tables` along from this page (world.ts calls it
 * every frame with the room's tables; each table runs at most every
 * TICK_MS): a switch a peer took away put back first (every frame), then its
 * reveals as soon as the room's state is in, then, on a whole doc, awake and
 * with every signature checked, the held felt, the riding bets (at craps),
 * a burned commitment renewed, the close, an ask for a seed still missing, a
 * forfeit, an answer to a forfeit, an abandon, the re-put and the trim, each
 * in its turn; the end of a computed table no longer among them, or whose
 * incarnation's name says another game than the table's (awayDuty:
 * `tables` are all the room's tables of the games World passes, with their
 * games); and the compaction of any ended incarnation, of these tables or
 * not. A phase this page's clock alone moved on tells the table's listeners
 * once.
 *
 * 🔒 A table that plays a FAIR ONLY game (computedIncOf) runs these duties on
 * the game's own state (fairTables). The page-signed incarnation's state beside
 * it waits as it is (passBy), and is served again, its waits started afresh,
 * once the table plays it (tableOf). At a game no page trims or vouches for the
 * checkpoints (they are its house's), a close needs a house commitment to name
 * and waits while the game is paused (closePaused), and an abandon is a
 * bettor's alone. The state of a game is let go with the game (compactDuty).
 */
export function tickComputedTables(tables: Iterable<ComputedTableRef>, now = Date.now()): void {
  lookAtClock(now);
  // (The hearing's read too: a clock gone back is a deaf spell, seen though
  // no duty asks before the clock comes round again.)
  noteClockRead(now);
  const inRoom = new Map<string, GameName>();
  for (const ref of tables) {
    const t = typeof ref === 'string' ? ref : ref.id;
    const game = typeof ref === 'string' ? 'roulette' : ref.game;
    inRoom.set(t, game);
    putSwitchBack(t, now);
    const at = tableOf(t, game);
    if (!at) continue;
    const { st } = at;
    if (st.tickedAt !== null && now >= st.tickedAt && now - st.tickedAt < TICK_MS) continue;
    st.tickedAt = now;
    tickTable(st, now);
    tellPhase(st, now);
  }
  serveLeftGames(now);
  // A live table out of the room ends; ended incarnations, whatever tables
  // were passed (a removed one isn't), are compacted.
  awayDuty(inRoom, now);
  compactDuty(getIdentityPub(), now);
  recoverDuty(getIdentityPub(), now);
  fairKeepDuty(getIdentityPub(), now);
  fairTidyDuty(getIdentityPub(), now);
  fairCompactDuty(getIdentityPub(), now);
  fairEndDuty(getIdentityPub(), now);
  fairOffDuty(getIdentityPub(), now);
  adoptDuty(now);
  houseDuty(now);
}

/**
 * 🔒 Serve the live FAIR ONLY games this page keeps a state of that the pass
 * over the tables did not: a game its table has left (S9 moved the table to
 * another game of the deed holder's, or of the switch's hint), and a game whose
 * table is not among those passed as a table of its game: taken out of the
 * room's layout (a removal has no part in a game, S7, and the pages put the
 * table of the game played back: fairKeepDuty), or standing there as a table
 * of the other game.
 * What the page put into such a game reaches a decision all the same: its
 * seeds are revealed, its close written while its house is heard (closePaused)
 * and its abandon (houseAway), its put-backs go, its notes are kept. A round
 * in flight does not wait for a record of the room's layout that any peer can
 * delete: with the game unserved while its table is out, no page would reveal,
 * and the first page served again would forfeit the others on graces that ran
 * out meanwhile.
 * Not what would start something for the player where no table plays the game
 * (tickTable side): the held felt, the riders' bets, the phase the table's
 * listeners are told of, which is the game played's at a table in the room.
 * Only a state that exists is served: a page serves a game it has played at
 * the table, and one it has not, or that it was bound after the table left, it
 * does not (a state is made at a look at a table that plays the game:
 * tableOf). A game that has ended is let go of by compaction, as before. Nor a
 * game the page has nothing in (nothingAtStake): a table's hint can name many
 * games in turn, and the page would pay for the gates of each at every frame
 * for no duty. The state the pass over the tables served is not due here (its
 * tick is TICK_MS old at the most), so no game is asked of S9: what a pass
 * costs a state that is not due is a comparison.
 */
function serveLeftGames(now: number): void {
  if (fairTables.size === 0) return;
  const me = getPlayerId();
  for (const st of [...fairTables.values()]) {
    if (st.tickedAt !== null && now >= st.tickedAt && now - st.tickedAt < TICK_MS) continue;
    if (computedResolutionOf(st.t, st.inc)?.live !== true) continue;
    if (nothingAtStake(st, me)) continue;
    st.tickedAt = now;
    tickTable(st, now, true);
  }
}

/** Whether the page has nothing in the game of state `st` that a duty would go on
 *  with: no record it wrote or keeps a copy of, and its player has no felt on the
 *  open round (undecided: being played or closed). Every duty of a game the table
 *  has left is its player's (their seed, their close, their abandon, what they put
 *  back and the copies they keep), so a page that only looked at the game has
 *  none. The felt may be a record of the player's other tab: the page has written
 *  nothing, and the tab that did may be gone. A round decided asks no more of a
 *  page that wrote nothing in it and kept no copy: what its player's other tab
 *  wrote there and a peer deleted is put back once the table plays the game
 *  again. Read from the fold directly: noticing a result is the duties'. */
function nothingAtStake(st: TableState, me: string): boolean {
  if (st.mine.size > 0 || st.witness.size > 0) return false;
  const res = computedFoldOf(st.t, st.inc);
  return res === null || !res.felts.has(me);
}

/**
 * 🚪 End a computed table that is out of the room's tables (`inRoom`) while
 * its switch is still on, or whose incarnation's name says another game
 * than the table it is under (no duty runs on it: tableOf), as its removal
 * would have ended it (casinoDoc
 * writeComputedGone: its `gone:` mark, its switch deleted), once this page
 * has seen it so for AWAY_MS, awake, its room's state in, its doc whole and
 * checked all the while (a wake, a frame that isn't, or the table back in
 * the room starts the wait again). A removal ends the table on every page
 * that runs it (clearTableKeys), but only there: a page that wasn't in the
 * room then, or joined after, never does, and an earlier build's removal
 * leaves the switch (it knows nothing of it), as does a switch-on at the
 * moment of a removal, the removal's delete reaching a key not written yet.
 * Left so, the incarnation would read live for good on every page that came
 * later: its open felts holding their players' chips, casino-wide, with no
 * table left to take them down at, nor anything for compaction to end. Once
 * it ends, they hold nothing, its decided nets count on, and compaction
 * finalises its sessions in turn. The wait covers the room's layout
 * catching up after a join (World's tables are the layout's), and the
 * moment between a removal and its teardown on the page removing it. Every
 * page writes the same few keys, and only until one of them lands. Not on a
 * frame whose doc was bound afresh since this page looked at its clock.
 * Where the name is another game's and the table is in the room's list, the
 * write that ends it also puts the switch back on the incarnation this page
 * runs, if it runs one (putSwitchBack): that incarnation waited beside a
 * live game with its stakes held under the name (casinoDoc otherGameStands),
 * and a switch bare for the length of a frame would have freed them.
 */
function awayDuty(inRoom: ReadonlyMap<string, GameName>, now: number): void {
  if (casinoDocEpoch() !== clock.epoch) return;
  away.clear();
  const watching = new Set<string>();
  const ready = tablesAwake(now);
  for (const { t, inc } of computedLiveTables()) {
    if (inRoom.get(t) === gameOfInc(inc)) continue;
    const key = `${t}:${inc}`;
    away.add(key);
    if (!ready || !casinoWhole(t) || !computedSettled(t)) continue;
    watching.add(key);
    let at = awayAt.get(key);
    if (at === undefined || at > now) awayAt.set(key, at = now);
    if (now - at < AWAY_MS) continue;
    // (A table in the room's list: the switch goes back to the incarnation this page runs in the same write,
    // as its next frame would put it back (putSwitchBack), or no look at the doc between the two would find
    // the switch bare and the stakes of that incarnation free, held as they were under the name just ended.
    // At a table out of the list no page puts it back, and the incarnation is compacted instead.)
    if (transactCasino(() => {
      if (!writeComputedGone(t, inc)) return false;
      if (inRoom.has(t)) putSwitchBack(t, now);
      return true;
    })) away.delete(key);
  }
  for (const key of [...awayAt.keys()]) if (!watching.has(key)) awayAt.delete(key);
}

/**
 * 🔀 Put back the switch of the incarnation this page runs at table `t` when
 * a peer has taken it away (or written junk, or a name the doc holds nothing
 * of, in its place) with nothing having ended the incarnation: no build does
 * that (the house's switch-off and a removal end it as the switch goes), and
 * while it lasts no page runs any duty there (tableOf), its reveals and
 * forfeits among them. A delete around a close would hold an honest seed
 * back past its grace (forfeited), or spare a withholder's stake (no forfeit
 * comes, and compaction voids the round). So every page that ran it puts it
 * back on its next frame (the same bytes from each), before any duty and
 * before compaction looks; on a whole doc, awake (casinoDoc
 * putComputedSwitchBack has the rest). A switch naming another incarnation
 * the doc holds records of stays: two of the house's pages switching on at
 * once, on docs that disagreed on the table's removals, name two, and the
 * doc keeps one (the other is compacted). Not one this page's own count has
 * the switch leave for another (isOver): that one is over for good, whatever
 * the switch names by the time of the frame (a hint at a name no game stands
 * behind, the end of the one it was left for), and the frame replaces its
 * state instead; its stakes are free by then, and held again by a put-back
 * they would be locked for chips the page's players have spent, or for slips
 * the pages that let go of its seeds can no longer settle. Of the tables
 * passed only: a removed one is ended, and this page runs it no more.
 */
function putSwitchBack(t: string, now: number): void {
  const st = tables.get(t);
  if (!st || switchIncOf(t) === st.inc || isOver(st) || !tablesAwake(now) || !casinoWhole(t)) return;
  transactCasino(() => putComputedSwitchBack(t, st.inc));
}

function tickTable(st: TableState, now: number, side = false): void {
  // Nothing at all before the room's state is in: the doc may be the room
  // cache's copy, and a seed revealed for a close the room has since
  // dropped is a seed out for nothing.
  if (!roomStateIn(now)) return;
  const me = getPlayerId();
  const pub = getIdentityPub();
  revealDuty(st, me, now);
  noteMissing(st, now);
  if (!casinoWhole(st.t) || !tablesAwake(now) || !computedSettled(st.t)) return;
  // 🩹 While a peer's rewind or jump stands, in its restore's wait, nothing
  // of the head's session goes into the session it opens, nor does a trim
  // build on it, nor does what this page saw played of the head's session
  // give way to the forged one's (noteChain: put back over a deleted
  // session, the head's rounds are held until they come back); the rest
  // plays on, as on every build (noteResult). Gated on the LIVE trigger
  // (forgedStands → computedRestorePending), not st.forged: a rewind read
  // before this table's first fold had a `was` to move from leaves st.forged
  // null though the restore is pending, and the duties must still stand off
  // the forged session. st.forged carries only the what-this-page-wrote
  // bookkeeping; the live trigger decides whether the forgery stands.
  const forged = forgedStands(st);
  // (First: what a round rests on is kept before any duty reads it lost.)
  if (!forged) noteChain(st, now);
  if (!forged) noteWitness(st, me, now);
  // (🔒 A game the table has left starts nothing new for the player: no felt
  // held back goes, no riding bets are put down for a roll it plays no more.)
  if (!side) {
    flushDuty(st, me, now);
    rideDuty(st, me, now);
  }
  recommitDuty(st, me, now);
  noteSeedOut(st, now);
  closeDuty(st, me, pub, now);
  askDuty(st, me, now);
  forfeitDuty(st, me, pub, now);
  answerDuty(st, me, pub, now);
  abandonDuty(st, me, pub, now);
  if (forged) return;
  reputDuty(st, me, now);
  witnessDuty(st, pub, now);
  // (The incarnation is live, and the table among those passed: tableOf.)
  trimDuty(st, pub, now);
}

/** Tell table st's listeners once of a phase this page's clock moved on: the
 *  view now against the one they were told of (the first built for this
 *  fold result, which casinoDoc told them of; or the last this told them). */
function tellPhase(st: TableState, now: number): void {
  const res = resultOf(st);
  if (!res) return;
  const e = viewOf(st, res, now);
  if (!st.told || st.told.res !== res) st.told = { res, key: e.firstKey };
  if (e.key === st.told.key) return;
  st.told.key = e.key;
  notifyCasinoView(st.t);
}

/** 3. Reveal the seed behind every slip of this page's player a chosen close
 *  froze, decided or not, once and as soon as this page holds it: the round
 *  can't be counted without it, and a page that holds it back forfeits. The
 *  commitment is burned from then on. Runs on a partial doc too (the record
 *  is looked for in the session itself, so a stale count writes it once),
 *  and again whenever the session lacks it, deleted or written over. Not
 *  for a round an abandon voided whose close this page didn't watch come in
 *  hearing the room (voidHolds); nor, back from a sleep or a load, for an
 *  undecided round the room may have voided meanwhile (wakeHolds). */
function revealDuty(st: TableState, me: string, now: number): void {
  const res = resultOf(st);
  const ses = computedSessionForWrite(st.t, st.inc);
  if (!res || !ses) return;
  const sc = scanOf(st, res);
  for (const round of res.rounds) {
    if (!round.present.includes(me)) continue;
    if (round.decided === 'void' && voidHolds(st, round, now)) continue;
    if (wakeHolds(st, round, me, now)) continue;
    const slip = frozenSlip(sc, round, me);
    const seed = slip && seedFor(slip.c, seedCtx(st, round.r, me));
    if (!slip || !seed) continue;
    st.burned.set(slip.c, round.r);
    if (round.revealed.includes(me)) continue;
    const rec: RevealRec = { r: round.r, p: me, s: seed };
    const key = revealKey(rec);
    // (In the session already, uncounted: a count that's stale. Anything
    // else under its key — a peer's junk — is no reveal: it goes again.)
    if (!key || holds(ses, key, { rec, bytes: canon(rec)! })) continue;
    put(st, key, rec, round.r, false);
  }
}

/** Whether this page has heard the room without a break from
 *  TABLE_LEASE_LAPSE_MS before `at` (when it saw a close) to now
 *  (roomHearing heardThrough). Not across a deaf spell since; nor when the
 *  spell ended less than that before the close came: its link back, the
 *  room's ticks come at once and its doc catches up a moment later (a
 *  resync), the close in that catch-up all at once with the seeds, the
 *  forfeit or the void that followed it, every one of them read as just
 *  come — as on a doc that slept, which waits out the same lapse (croupier
 *  tablesAwake). What the page saw "in time" of such a close is no count of
 *  the room's. Always true while nothing wired the hearing. */
function heardAround(at: number, now: number): boolean {
  return heardThrough(at - TABLE_LEASE_LAPSE_MS, now);
}

/** Whether this page watched round's close come in (watchedClose) hearing
 *  the room around it (heardAround): one that came with the catch-up as its
 *  link came back after a deaf spell came all at once with what followed it
 *  (its seeds, its void), as one that came as the page woke. */
function watchedLive(st: TableState, round: RoundView, now: number): boolean {
  const raw = computedSeenAt(st.t, `c:${round.r}:${round.close}`, st.inc);
  return raw !== undefined && watchedClose(st, round) && heardAround(raw, now);
}

/**
 * Whether the void of `round` holds this page's seed back: always, the
 * round's close one this page didn't watch come in hearing the room
 * (watchedLive: back from a sleep or a load, or its link back after a deaf
 * spell, as no forfeit of its own goes for it: forfeitDuty). Its seed comes
 * late, and with every other frozen bettor's in (each gone before its
 * reveal, all back now, or out before the void reached them), the reveals
 * would beat the void every page has shown, and the round would pay out
 * long after its stakes went back. Which seed would make the set whole no
 * page back can tell: another's may be on its way to it, or written on a doc
 * the void hadn't reached yet. Holding back only that one, and the rest each
 * in its turn (STAGGER_MS apart), lost the race to slower links: two back at
 * once on a 2-3 s handshake each put theirs out before the other's came
 * (stale-cache, SIM_SEED=800). So none goes, and the void stands. (What it
 * gives up: a griefer's abandon at once voids a round, and a bettor back
 * within the grace, its seed in time for the forfeit that a page that
 * watched the close writes, is dropped by that forfeit; a page that watched
 * the close still reveals its seed, void or not.)
 */
function voidHolds(st: TableState, round: RoundView, now: number): boolean {
  return !watchedLive(st, round, now);
}

/**
 * Whether this page holds its seed back for an undecided round whose close
 * it didn't watch come in (watchedClose: back from a sleep or a load), as
 * the room may have voided the round meanwhile: in a room of two, the page
 * left awake heard nobody and forfeited nothing (forfeitDuty's
 * heardAround), and its abandon is the round's end. A seed that reaches
 * the room after that void would beat it (every reveal in beats an abandon)
 * and pay out a round whose stakes went back long before.
 *
 * While the page waits out the lapse after a wake (croupier tablesAwake),
 * its doc catching up: the seed of a close it first saw ABANDON_MS ago or
 * more (a second's slack aside, on its own clock). A younger close can't
 * have been voided yet, and its seed goes at once, as before (in a grace
 * still running it may count in time) — but not, for a round it slept
 * through with another player's stake in it, while it hears nobody
 * (heardThrough): a seed written then reaches the room only as its link
 * comes back, however long that takes (a laptop's lid opened: the page runs
 * at once, its node's link to the room dials again), maybe after the void.
 * And past the lapse, such a round's older close waits until this page has
 * heard the room for as long again (its link back later than its wake: the
 * doc catches up from then). By then the void is in, if there is one, and
 * voidHolds decides; a round still undecided gets the seed. Hearing nobody
 * for good (every other page gone), the round ends by this page's own
 * abandon, ABANDON_MS from its wake. A round only this page's player bets
 * in waits for no hearing: nobody else's chips are in it, and in a room of
 * one nobody else voids it.
 */
function wakeHolds(st: TableState, round: RoundView, me: string, now: number): boolean {
  if (round.decided !== null || watchedClose(st, round)) return false;
  const raw = computedSeenAt(st.t, `c:${round.r}:${round.close}`, st.inc);
  if (raw === undefined) return false;
  const old = now - raw >= ABANDON_MS - TABLE_CLOCK_SLACK_MS;
  if (old && !tablesAwake(now)) return true;
  // (At craps a rider's riding bets are in the roll, slip or none.)
  const riders = round.craps ? Object.keys(round.craps.sIn.w) : [];
  if (raw >= clock.wakeAt || (!round.present.some((pid) => pid !== me) && !riders.some((pid) => pid !== me))) return false;
  return !heardThrough(old ? now - TABLE_LEASE_LAPSE_MS : now, now);
}

/** Whether table st reads betting on its open round now (the view: a show
 *  restarted by a wake holds writes back too). */
function bettingOn(st: TableState, res: FoldResult, now: number): ViewEntry | null {
  const e = viewOf(st, res, now);
  return !res.tip && e.view.phase === 'betting' && e.view.round === res.open ? e : null;
}

/**
 * At craps: W, the end of betting on the open roll, while its window has
 * started and no close of it is in, whatever the view's phase (betting, the
 * wait for the throw, or closing after it); else null. The close, the
 * re-commit and the burned re-put run under it: past W they are the roll's
 * only way to close (a close deleted after its seeds went out closes afresh
 * on fresh seeds then too). W is the view's own (betEnd), so after a re-show
 * of the roll before the turns move with the screen; during the re-show the
 * view shows that roll, and the gate is shut.
 */
function crapsDutyOn(st: TableState, res: FoldResult, now: number): number | null {
  if (res.tip) return null;
  const e = viewOf(st, res, now);
  return e.view.round === res.open && st.window?.r === res.open && e.betEnd !== undefined ? e.betEnd : null;
}

/** Whether the re-commit's and the burned re-put's gate is open: betting at
 *  roulette, crapsDutyOn at craps. */
function recommitOn(st: TableState, res: FoldResult, now: number): boolean {
  return st.game === 'craps' ? crapsDutyOn(st, res, now) !== null : bettingOn(st, res, now) !== null;
}

/** 🎲 Tell this page's player that a change of the roll before undid their
 *  changes on round `o`: once for the changes this page took since it last
 *  said so, so a held one it dropped and a sent one written over later are
 *  one notice, through any number of rewrites. A version this page didn't
 *  write (`theirs`, its key: from before a reload with no goodbye, or
 *  another tab's) is told once, whatever this page took. */
function noteUndone(st: TableState, o: number, theirs?: string): void {
  for (const [k, r] of st.toldOver) if (r < o) st.toldOver.delete(k);
  const other = theirs !== undefined && !st.toldOver.has(theirs);
  if (st.changes <= st.changesTold && !other) return;
  if (other) st.toldOver.set(theirs, o);
  st.changesTold = st.changes;
  // (One that comes as the page leaves is said once it is back: said now,
  // it would flash on a page going into the back-forward cache.)
  if (st.left) {
    st.undoneAway = true;
    return;
  }
  st.undone += 1;
  notifyCasinoView(st.t);
}

/** 🎲 A version of the player's on round o taken on as this page's own (put
 *  back from a goodbye, or written again): its changes are the player's from
 *  here, for the table's notice (noteUndone), and a version this page didn't
 *  write (`theirs`, its key) is told of by them, not again on its own. */
function tookOn(st: TableState, o: number, theirs?: string): void {
  st.changes += 1;
  if (theirs !== undefined) st.toldOver.set(theirs, o);
}

/** 1. Write the felt the coalescing held back, once COALESCE_MS have passed
 *  since the last, or in the window's last second; one for a round that has
 *  moved on is dropped, as is one the chip check now refuses. */
function flushDuty(st: TableState, me: string, now: number): void {
  const p = st.pending;
  const res = resultOf(st);
  if (!p || !res || st.left) return;
  if (res.tip || res.open !== p.r) {
    st.pending = null;
    // (The close came first, and froze the felt before it: too late.)
    const closed = res.rounds.find((v) => v.r === p.r);
    if (closed) {
      const frozen = closed.present.includes(me) ? frozenSlip(scanOf(st, res), closed, me)?.b ?? [] : [];
      if (!sameFelt(frozen, p.felt)) {
        st.lateFelt = { r: p.r, frozen: closed.frozen[me] ?? '' };
        st.lateAdded = closed.craps !== undefined && addedOver(p.felt as CrapsBet[], own(closed.craps.sIn.w, me)) > 0;
        if (st.view) st.view.mine = undefined;
      }
    }
    return;
  }
  if (st.game === 'craps' && p.basis !== basisOf(res.carry as CrapsCarry, me)) {
    // (The roll before changed under it: a late seed, a rewritten roll. It
    // never went in, and built on the old table it would play as nothing.
    // A stand rewrite held back undid no change of the player's: its felt
    // went in, and rideDuty writes it again as the riding bets.)
    st.pending = null;
    if (!p.ride) noteUndone(st, p.r);
    return;
  }
  const e = bettingOn(st, res, now);
  if (!e || !slipDue(st, p.r, e.view.phaseDeadline, now)) return;
  st.pending = null;
  const cur = res.felts.get(me);
  if (st.game === 'craps') {
    // The stand as it is now: a felt held back goes with it (a shooter's
    // last chips, flushed in the window's last second, count them there).
    const felt = p.felt as CrapsBet[];
    const stand = localStandOf(st.t, me);
    if (crapsSlipStands(cur, felt, p.basis!, stand) || crapsRefusal(res, me, felt) !== null) return;
    writeSlip(st, res, p.r, felt, false, now, { o: p.basis!, t: stand });
    return;
  }
  const felt = p.felt as RouletteBet[];
  if (sameFelt(cur ? rouletteFelt(cur.rec) : [], felt)) return;
  if (refusal(res, me, felt, (cur?.rec.b.length ?? 0) > 0) !== null) return;
  writeSlip(st, res, p.r, felt, false, now);
}

/**
 * 1b. At craps: keep this page's player's felt on the open roll true to the
 * table, while no close is in. Only from a page at the table (its table
 * session stands at a stand), or for a roll someone else plays (another
 * player's latest version has chips and isn't a goodbye): a rider off the
 * table joins only those. Never once this page has said goodbye.
 * - A goodbye of this player's, whoever wrote it, goes at once, whatever the
 *   view shows (the show, betting, the wait, closing after it): this page
 *   is here, so it no longer holds. Written again as its own felt when its
 *   stamp is current (its take-downs stand), else the riding bets, with this
 *   page's stand. No chip moves: either is already set aside.
 * - While betting: a rider with no version on the roll puts their riding
 *   bets down (the ride slip), so their seed counts and their stand with it;
 *   a version built on a table that has since changed goes again as the
 *   riding bets, under the current stamp.
 * - While betting or past it (crapsDutyOn): a version without this page's
 *   stand goes again with it, felt and stamp unchanged (held back with the
 *   coalescing while betting; at once after), so a shooter back at their
 *   stand during the wait is counted there. A page with no stand never takes
 *   one off.
 * A version this page didn't write (its player's other tab did) waits
 * GRACE_MAX_MS from when this page first saw it before it is written over,
 * so two tabs don't take turns rewriting each other's. Nothing on a roll
 * this page saw decided, open again only because a peer's delete took a
 * record it rests on (as the re-commit): its versions were played, and go
 * back with the roll's put-back.
 */
function rideDuty(st: TableState, me: string, now: number): void {
  if (st.game !== 'craps' || st.left) return;
  const res = resultOf(st);
  if (!res || res.tip || res.open <= playedTo(st, res)) return;
  const o = res.open;
  const stand = localStandOf(st.t, me);
  const others = [...res.felts.values()].some((s) => s.rec.p !== me && s.rec.b.length > 0 && (s.rec as CrapsSlipRec).l !== 1);
  if (stand === undefined && !others) return;
  const carry = res.carry as CrapsCarry;
  const C = own(carry.w, me);
  const basis = basisOf(carry, me);
  const latest = res.felts.get(me);
  const rec = latest?.rec as CrapsSlipRec | undefined;
  const ours = (s: SlipInfo): boolean => st.mine.has(s.key) || now >= seen(st, s.key, now) + GRACE_MAX_MS;
  if (rec && rec.l === 1) {
    // (A goodbye's changes put back are its player's again, for the table's
    // notice; one on a table that is no more gives way to the riding bets,
    // its changes undone: noteUndone.)
    const theirs = st.mine.has(latest!.key) ? undefined : latest!.key;
    if (!writeSlip(st, res, o, rec.o === basis ? rec.b : C, false, now, { o: basis, t: stand }) || rodeAsBuilt(rec)) return;
    if (rec.o === basis) tookOn(st, o, theirs);
    else if (!sameFelt(rec.b, C)) noteUndone(st, o, theirs);
    return;
  }
  const e = bettingOn(st, res, now);
  if (e) {
    if (!rec) {
      if (C.length > 0) writeSlip(st, res, o, C, false, now, { o: basis, t: stand });
      return;
    }
    if (rec.o !== basis) {
      // (Built on the table before the roll before changed under it: it
      // plays as nothing, so the riding bets go in its place. A change of
      // the player's it carried is undone, and the table says so, as for a
      // held one: flushDuty.)
      const theirs = st.mine.has(latest!.key) ? undefined : latest!.key;
      if (ours(latest!) && writeSlip(st, res, o, C, false, now, { o: basis, t: stand }) && !rodeAsBuilt(rec) && !sameFelt(rec.b, C)) {
        noteUndone(st, o, theirs);
      }
      return;
    }
  }
  if (stand === undefined || !rec || rec.t === stand || (!e && crapsDutyOn(st, res, now) === null)) return;
  // (While betting a held change goes with the stand: flushDuty. Past it a
  // held felt never goes, so it no longer holds the stand back: a page whose
  // frames stopped across W with one held is counted at its stand from its
  // first tick of the wait. The held felt stays, so a close that froze the
  // felt before it is too late for it.)
  if (e && st.pending && st.pending.r === o) return;
  if (!ours(latest!)) return;
  // (A change in a version this page didn't write is its own from here,
  // for the table's notice: noteUndone.)
  const adopted = !st.mine.has(latest!.key) && !rodeAsBuilt(rec);
  if (e && !slipDue(st, o, e.view.phaseDeadline, now)) {
    st.pending = { r: o, felt: rec.b, basis: rec.o, ride: true };
    if (adopted) tookOn(st, o, latest!.key);
    return;
  }
  if (writeSlip(st, res, o, rec.b, false, now, { o: rec.o, t: stand }) && adopted) tookOn(st, o, latest!.key);
}

/** 2. A felt of this page's player on the open round whose commitment is out
 *  (revealed for a close that didn't stand) goes again under a fresh seed:
 *  frozen again, its seed would be known before betting ends. Not on a
 *  round this page saw decided (noteChain), open again only because a
 *  peer's delete took a record it rests on: that felt was played, and goes
 *  back with the round (its witnesses' put-back) or nowhere (a trim past
 *  it voids it, and this page lets go of it: noteResult); under a fresh
 *  seed it would only be played again, by the re-close, or by the next
 *  session it was copied into. */
function recommitDuty(st: TableState, me: string, now: number): void {
  const res = resultOf(st);
  if (!res || st.left || res.open <= playedTo(st, res) || !recommitOn(st, res, now)) return;
  const cur = res.felts.get(me);
  if (!cur || !feltCounts(st, res, cur) || !burnedCommit(st, res, cur.rec.c)) return;
  // (At craps with its own stamp, stand and goodbye mark: a felt built on an
  // older table stays one, and plays as the riding bets. One this page
  // didn't write is its own from here, for the table's notice.)
  const adopted = st.game === 'craps' && !st.mine.has(cur.key) && !rodeAsBuilt(cur.rec);
  if (writeSlip(st, res, res.open, cur.rec.b as RouletteBet[] | CrapsBet[], true, now, extraOf(st, cur.rec)) && adopted) tookOn(st, res.open, cur.key);
}

/** Whether a felt of the open round is anything to freeze: chips on it, or
 *  at craps an empty one over riding bets (everything taken down). */
function feltCounts(st: TableState, res: FoldResult, s: SlipInfo): boolean {
  return s.rec.b.length > 0 || (st.game === 'craps' && own((res.carry as CrapsCarry).w, s.rec.p).length > 0);
}

/** When this page first saw the open round's close stand down for a seed
 *  out (seedOut, no tip, no close of the round in), on its clock: the
 *  stand-down's start, kept for that round (a close put back and deleted
 *  again doesn't start it over), and gone with every first-seen time on a
 *  wake or a clock gone back, and on a session change. Only while this page
 *  could close (the close duty's gates): its wait is a wait it watched. */
function noteSeedOut(st: TableState, now: number): void {
  const res = resultOf(st);
  if (!res) return;
  const o = res.open;
  if (st.seedOutAt && st.seedOutAt.r !== o) st.seedOutAt = null;
  if (st.seedOutAt || res.tip || res.openCloses.some((c) => c.state !== 'invalid')) return;
  if (seedOut(st, scanOf(st, res), o)) st.seedOutAt = { r: o, at: now };
}

/**
 * 4. Close the open round's betting, in this page's turn among the players
 * with chips on it (dutyRank), the table's bet time after the window started.
 * Stands down for a close of the round already in (valid, or still being
 * checked), or a close this page's key already signed on this parent and
 * naming what it would name now (in the doc, so a reload knows: signedIn); and
 * for a seed of the round
 * already out (some close this page hasn't seen froze it: seedOut), until
 * ABANDON_MS after this page first saw it so (seedOutAt): a close deleted
 * after its seeds went out, by a peer, with its author gone, would else
 * hold the round and every felt on it for good. The round then closes
 * afresh, in the same turns: no commitment that is out is frozen again (its
 * player's felt goes under a fresh seed first: the re-commit), so the seeds
 * that came for the deleted close open nothing this one froze, and it
 * decides on fresh ones. Should the deleted close come back (its author
 * back, or a witness's copy), the fold picks one of the two by its chain
 * rule, and chips may move once: the split a delete makes, as a cut-off
 * room's. Freezes each player's latest felt with chips on it, but no burned
 * commitment, at most MAX_FROZEN, its own always, the rest earliest seen
 * first, and no newcomer the table has no room left for (MAX_TABLE_PIDS
 * players, at a FAIR ONLY game MAX_TABLE_PID_BYTES of their ids too): this
 * page's own player is counted first, then the rest in that order, so the close
 * stays within what the fold takes of a chain (S6 e) and a table near the
 * caps closes with as many newcomers as fit. Its turn moves back for a felt
 * of its own that changed late, or that its player's other tab wrote (closeDue).
 *
 * At craps it runs whenever the roll's window has started and no close is
 * in (crapsDutyOn), W the end of betting; its turns while the roll waits
 * for the throw are crapsCloseDue's. It also freezes an empty felt over
 * riding bets (a rider who took everything down), but no goodbye that only
 * rides, nor one built on a table that has since changed: either plays as
 * the riding bets anyway, and its page, gone, would never send its seed.
 *
 * At a house table it names the house commitment the round asks for (the
 * fold's `required`), else the first of the house's join records for it
 * (`joins`), else none (a Friendly round). A close in already, Friendly or
 * Fair, stands it down as any close does: none is written to take a round
 * the house joined late from one already closed Friendly (the house reveals
 * for no close of a round another close of names nothing: house.rs).
 *
 * 🔒 At a FAIR ONLY game no round is Friendly, and a close that names nothing
 * is invalid (S6 a): with no commitment to name (no join of the round yet, or
 * the house stepped down) it writes none, and the bets stay on the felt. Nor
 * while the game is paused (closePaused, design §8.4 P3).
 *
 * A close of its own on this parent that names a commitment the house has
 * since stepped down (the fold refuses it) does not stand the page down, at a
 * house table as at a game: it writes another for the same round, naming the
 * join that follows (at a house table with none, a Friendly one; at a game
 * none, until a join is in).
 */
function closeDuty(st: TableState, me: string, pub: string, now: number): void {
  const res = resultOf(st);
  if (!res) return;
  const h = res.required ?? res.joins[0]?.rec.c;
  const fair = isFairOnlyInc(st.inc);
  if (fair && (h === undefined || closePaused(st, res, h, now))) return;
  const craps = st.game === 'craps';
  const deadline = craps ? crapsDutyOn(st, res, now) ?? undefined : bettingOn(st, res, now)?.view.phaseDeadline;
  if (deadline === undefined) return;
  const o = res.open;
  const own = res.felts.get(me);
  if (!own || own.rec.b.length === 0 || burnedCommit(st, res, own.rec.c)) return;
  if (res.openCloses.some((c) => c.state !== 'invalid')) return;
  // (A table holding MAX_TABLE_PIDS players freezes no newcomer: its next
  // checkpoint couldn't carry them all. This page's own player either.)
  if (crowdedOut(st.t, me, st.inc)) return;
  const sc = scanOf(st, res);
  // (A close of its own on this parent stands it down only if it names what a
  // close would name now. One the fold refused because the house stepped the
  // commitment it names down is no such close: the round would hold for good,
  // its page writing no other. A close refused for the caps names the same
  // commitment, and is not written again.)
  if (signedIn<CloseRec>(st, sc, 'close', asClose, sc.closes, o, pub, (c) => c.q === res.parent && c.h === h)) return;
  const staked = [...res.felts.values()].filter((s) => s.rec.b.length > 0);
  const pubs = staked.map((s) => s.rec.k);
  const idx = placeOf('close', st.ctx, o, pubs, pub);
  const n = new Set(pubs).size;
  const due = craps ? crapsCloseDue(st, res, own, pubs, deadline, idx, n, me, pub, now) : closeDue(st, own, deadline, idx, n, now);
  if (now < due) return;
  // (Seen just now, as this tick noted it: noteSeedOut.)
  if (seedOut(st, sc, o) && now < (st.seedOutAt?.at ?? now) + ABANDON_MS + idx * STAGGER_MS) return;
  const others = (craps ? [...res.felts.values()].filter((s) => crapsFreezable(res.carry as CrapsCarry, s)) : staked)
    .filter((s) => s.rec.p !== me && !burnedCommit(st, res, s.rec.c) && !computedSlipDoubted(st.t, s.hash, st.inc))
    .map((s) => ({ s, at: seen(st, s.key, now) }))
    .sort((a, b) => a.at - b.at || (a.s.rec.p < b.s.rec.p ? -1 : 1));
  // (Newcomers are counted as they go in, this page's own player first: the
  // table has room for them together, and the fold refuses a close whose chain
  // passes the caps (S6 e) however each fits alone. Such a close would hold the
  // round: its page writes no other (signedIn), and the pages that see the
  // table as this one does would each write the same.)
  const room = pidRoomOf(st.t, st.inc);
  if (room) pidTaken(room, me);
  const f: Record<string, string> = { [me]: own.hash };
  for (const { s } of others) {
    if (Object.keys(f).length >= MAX_FROZEN) break;
    if (room && !pidTaken(room, s.rec.p)) continue;
    f[s.rec.p] = s.hash;
  }
  const rec = signed(st.ctx, 'close', { r: o, q: res.parent, f, ...(h !== undefined ? { h } : {}), k: pub });
  const key = closeKey(rec);
  if (key) put(st, key, rec, o, true);
}

/**
 * 🔒 Whether a FAIR ONLY game pauses its closes (design §8.4 P3). No page
 * trims a game (trimDuty), so its house's trim is what makes room, and a
 * session nobody trims must not grow without end. Closes wait while
 * - a fin stands (S5): the game is ending, the house decides or voids the
 *   round in flight and joins no more;
 * - the open round is past the rounds a session may hold (MAX_HELD_ROUNDS): a
 *   close for it is invalid (S6 b);
 * - the session's kept bytes pass PAUSE_BYTES, or the room's games' together
 *   ROOM_BYTES. Kept bytes only, and not the open round's felts that no close
 *   froze (feltBytes): junk can't pause a table (the house sweeps it), nor a
 *   few long felts the table's strangers put down on the round that is open.
 * - the house whose commitment the close would name (`h`) is not heard
 *   (houseAway): only that house holds the seed behind it, so a close written
 *   while it is away is a round nobody reveals for. Unless another house
 *   of the game is heard (computedStandInHeard, PR 6c-5d-2: one the deed holder
 *   pins that is the game's for the open round, or one that joined the open
 *   round): then the close is written
 *   to be voided. No house reveals for it, a bettor's abandon voids it after
 *   HOUSE_HEARD_MS (abandonWait), the void lifts the commitment, and the
 *   house heard joins the round after: one round lost, and the table plays
 *   on. (The committing house back in time reveals, and the round counts.) A
 *   house the page can't tell, or that is none of the
 *   game's for the open round any more (a hand-over moved the game to a
 *   holder whose houses it is not), is no pause: the close that names it is
 *   voided by an abandon, and the round after is the houses' that are, the
 *   abandon waiting the longer.
 * The bets themselves, the reveals and an abandon go on: the bets stay on the
 * felt.
 */
function closePaused(st: TableState, res: FoldResult, h: string, now: number): boolean {
  return fairClosePaused(
    res.keptBytes - res.feltBytes, computedFairOnlyBytes(), res.open - res.base.u, (computedResolutionOf(st.t, st.inc)?.fin ?? null) !== null,
  ) || (houseAway(st, h, now) && !computedStandInHeard(st.t, st.inc, h, now));
}

/** closePaused's rule on its own inputs: the session's kept bytes, the room's
 *  games' together, how many rounds the open one is past the base (a session
 *  holds MAX_HELD_ROUNDS), and whether a fin stands. */
export function fairClosePaused(kept: number, room: number, ahead: number, fin: boolean): boolean {
  return kept >= PAUSE_BYTES || room >= ROOM_BYTES || ahead > MAX_HELD_ROUNDS || fin;
}

/**
 * Whether this page knows the house whose commitment `h` a close of table st's
 * open round names and has not heard it for HOUSE_HEARD_MS (casinoDoc).
 * - At a FAIR ONLY game, `h` is the one required after the last round
 *   decided (its house reveal carried it), or a join of the open round
 *   (computedCommitHouse): the one house that can reveal for the close,
 *   whoever delegated it. A page that can't tell which house it is hears none,
 *   and the round is not held for it.
 * - At a house table it is the room's house: any one of the deed holder's.
 */
function houseAway(st: TableState, h: string, now: number): boolean {
  if (!isFairOnlyInc(st.inc)) return !houseOnline(now);
  const house = computedCommitHouse(st.t, st.inc, h);
  return house !== undefined && !houseHeardFrom(house, now);
}

/**
 * When this page's close of the open round falls due: in its turn among the
 * felts with chips on (`idx` of `n` pubs), STAGGER_MS apart from the
 * window's deadline — unless the felt it would freeze for its player (`own`)
 * came late, or isn't its own. Every page ranks the felts it sees, so a peer
 * that hadn't heard a felt come (or change) by its own turn reads the table
 * without it, and may be first in that view; two closes of one round then
 * freeze two felts, each decided as its seeds come in, and the one shown
 * first is rewritten when the other, better ranked, decides too. So:
 * - a felt this page saw last change STAGGER_MS or less before its turn, or
 *   after it (taken down and put back at the deadline: the view reads
 *   betting until a close comes), gives its turn away: after every other
 *   page's turn, and STAGGER_MS past the change at least. A close a peer
 *   wrote meanwhile from the felts as they were reaches this page first, and
 *   it stands down; the felt missed the close, and holds nothing.
 * - a felt this page didn't write (its player's other tab did: one key, so
 *   one turn, and each tab freezes the felt as it last heard it) is that
 *   tab's to close, from the newest view of it: this page closes only once
 *   GRACE_MAX_MS more have passed with no close in (that tab gone, or a link
 *   slower than any grace waits for).
 */
function closeDue(st: TableState, own: { key: string }, deadline: number, idx: number, n: number, now: number): number {
  const turn = deadline + idx * STAGGER_MS;
  const changed = seen(st, own.key, now);
  const mine = st.mine.has(own.key);
  if (mine && changed <= turn - STAGGER_MS) return turn;
  const after = Math.max(deadline + (n + idx) * STAGGER_MS, changed + STAGGER_MS);
  return mine ? after : after + GRACE_MAX_MS;
}

/** Whether a close at craps freezes `s`, another player's latest version on
 *  the open roll: chips on it, or an empty one over riding bets; not a
 *  goodbye built on a table that has since changed, nor one that only
 *  rides (its felt is its riding bets), as either plays as them anyway. */
function crapsFreezable(carry: CrapsCarry, s: SlipInfo): boolean {
  const rec = s.rec as CrapsSlipRec;
  const C = own(carry.w, rec.p);
  if (rec.b.length === 0 && C.length === 0) return false;
  return !(rec.l === 1 && (rec.o !== basisOf(carry, rec.p) || sameFelt(rec.b, C)));
}

/**
 * When this page's close of the open craps roll falls due (`W` the end of
 * betting, `idx` this page's place among the `pubs` with chips on the roll,
 * `n` of them). With nobody in play to throw it, closeDue's rule from W.
 * While the roll waits for the holder's throw (they were counted at their
 * stand on the last roll), up to D = W + CRAPS_SHOOTER_MS:
 * - the holder's own page closes at its own fling (noteComputedFling, never
 *   the throw record), or at D with none; and no sooner than STAGGER_MS
 *   after its own felt last changed, so a close never freezes a felt the
 *   others haven't heard. A change it first saw within STAGGER_MS of D, or
 *   after D, gives its turn away to every other page's (they close first,
 *   from what they heard): a late stand rewrite can't race them. A felt its
 *   player's other tab wrote, GRACE_MAX_MS later, as closeDue.
 * - every other page closes only once the wait is over: from D, one turn
 *   after the holder's, in its place among the other pubs, with closeDue's
 *   rules for a felt of its own that changed late or isn't its own.
 */
function crapsCloseDue(
  st: TableState, res: FoldResult, own: SlipInfo, pubs: string[], W: number, idx: number, n: number, me: string, pub: string, now: number,
): number {
  const carry = res.carry as CrapsCarry;
  if (carry.h === undefined || carry.i !== 1) return closeDue(st, own, W, idx, n, now);
  const D = W + CRAPS_SHOOTER_MS;
  if (me === carry.h) {
    const T = st.flung && st.flung.r === res.open ? Math.max(W, st.flung.at) : D;
    const changed = seen(st, own.key, now);
    const turn = changed <= D - STAGGER_MS
      ? Math.max(T, changed + STAGGER_MS)
      : Math.max(D + n * STAGGER_MS, changed + STAGGER_MS);
    return st.mine.has(own.key) ? turn : turn + GRACE_MAX_MS;
  }
  const hl = res.felts.get(carry.h);
  const holderPub = hl && hl.rec.b.length > 0 ? hl.rec.k : null;
  const after = placeOf('close', st.ctx, res.open, pubs.filter((k) => k !== holderPub), pub);
  return closeDue(st, own, D, 1 + after, n, now);
}

/**
 * 4b. Ask the room, once per close, for what this page is missing, when a
 * frozen bettor's seed (or slip) still isn't in ASK_AHEAD_MS before the
 * least grace runs out on this page's clock (REVEAL_GRACE_MS from when it
 * saw the close): the tip undecided (so a seed or a slip is missing: with
 * every one in, the reveals decide it), this page's player frozen in it
 * with their seed in. An update lost on its way here (a message dropped, a
 * link that blinked) comes back before the forfeit falls due — one that
 * would drop the seed, and beat the full set every page that had it showed.
 * casinoDoc's resync, under casinoWhole's rate limit (askRoomForMissing):
 * one ask serves both, and held back by a recent one, this one goes once
 * that lapses, still once per close; but not held back by one from before
 * the close came, which brought none of its seeds. Harmless when the seed
 * is only being withheld: the room has nothing to send. Asked whether this
 * page hears the room or not: an ask that reaches nobody brings nothing.
 */
function askDuty(st: TableState, me: string, now: number): void {
  const tip = resultOf(st)?.tip;
  if (!tip || st.askedFor === tip.close || !tip.present.includes(me) || !tip.revealed.includes(me)) return;
  const closeSeen = seen(st, `c:${tip.r}:${tip.close}`, now);
  if (now < closeSeen + REVEAL_GRACE_MS - ASK_AHEAD_MS) return;
  if (askRoomForMissing(now, closeSeen)) st.askedFor = tip.close;
}

/** This page's forfeit of `round`'s close, written now: n the bettors whose
 *  seed it saw in the grace, itself always. */
function writeForfeit(st: TableState, round: RoundView, n: string[], pub: string): void {
  const rec = signed(st.ctx, 'forfeit', { r: round.r, x: round.close, n, k: pub });
  const key = forfeitKey(rec);
  if (key) put(st, key, rec, round.r, true);
}

/**
 * 5. Forfeit the seeds that didn't come: for the undecided tip, and for a
 * round an abandon voided (any valid forfeit beats an abandon, so one
 * written early, by anyone, can't stop it) whose close this page watched
 * come in (watchedClose: back from a sleep or a load, the void stands — its
 * stakes are back, and a seed that came minutes late is no seed in time),
 * when this page's player is frozen in it with their seed in. Due at the end
 * of the grace on this page's clock plus its turn among the frozen bettors
 * (dutyRank); counts the seeds this page saw by then, there now or not.
 * Not when every seed is in with nothing missing (the reveals decide it),
 * nor twice for one close, nor for a round whose result this page showed
 * that reads otherwise only because a peer deleted what it rests on
 * (heldBack): decided again, it might count fewer seeds than it did, and a
 * forfeit outlives the put-back (it beats the reveals). Nor from a page that
 * hasn't heard the room all the way from the close to now (heardAround: a
 * silence of HEARD_GAP_MS since, or now, or one that ended just before the
 * close came, which came with the room's catch-up): the seeds it missed may
 * be its own link's loss, and its forfeit, landing as the link comes back,
 * would beat the full set every other page showed. The pages that heard
 * the room forfeit what truly didn't come; with none, the abandon voids the
 * round. Never of a Fair round (its close names a house commitment): only
 * the house's reveal decides one, counting the seeds it saw (computedFold
 * THE HOUSE), and a forfeit there decides nothing.
 */
function forfeitDuty(st: TableState, me: string, pub: string, now: number): void {
  const res = resultOf(st);
  if (!res) return;
  const sc = scanOf(st, res);
  for (const round of res.rounds) {
    if (round.decided !== null && round.decided !== 'void') continue;
    if (round.closeRec.h !== undefined) continue;
    if (!round.present.includes(me) || !round.revealed.includes(me)) continue;
    if (round.missing.length === 0 && round.revealed.length === round.present.length) continue;
    if (round.decided === 'void' && !watchedClose(st, round)) continue;
    if (heldBack(st, res, round.close, now)) continue;
    if (signedIn<ForfeitRec>(st, sc, 'forfeit', asForfeit, sc.forfeits, round.r, pub, (f) => f.x === round.close)) continue;
    const closeSeen = seen(st, `c:${round.r}:${round.close}`, now);
    const times = revealsSeen(st, sc, round, now);
    const until = closeSeen + graceOf(closeSeen, times.values());
    const idx = placeOf('forfeit', st.ctx, round.r, frozenPubs(sc, round), pub);
    if (now < until + idx * STAGGER_MS) continue;
    if (!heardAround(closeSeen, now)) continue;
    writeForfeit(st, round, countedBy(round, times, until, me), pub);
  }
}

/** 5b. Answer a forfeit that left out a seed this page saw in the grace,
 *  when its writer ranks after this page's player: this page's own forfeit
 *  with the fuller count — the forfeit's seeds and the ones it dropped —
 *  which then ranks first. Only when that count has this page's own seed in
 *  it (the forfeit counted it, or it was seen in time): a seed that came
 *  late would choose, the result known, whether it counts. Only of a close
 *  this page watched come in, and saw before the forfeit (watchedClose): a
 *  page back from a sleep or a load, or one that heard the close, its seeds
 *  and the forfeit all at once, can't tell a seed in time from one minutes
 *  late. Once the grace on this page's clock is over (its count is final),
 *  once per close. Not to a forfeit that decides a round this page showed
 *  only because a peer deleted the one that decided it (heldBack): that one
 *  goes back, and an answer to the other could outrank it. Nor from a page
 *  that hasn't heard the room all the way from the close (heardAround, as
 *  the forfeit): across a deaf spell, or of a close that came with the
 *  catch-up after one (its own seed with it, late in the room: lone-stall,
 *  SIM_SEED=3000), its count of seeds seen in time is no count of the
 *  room's. */
function answerDuty(st: TableState, me: string, pub: string, now: number): void {
  const res = resultOf(st);
  if (!res) return;
  const sc = scanOf(st, res);
  for (const round of res.rounds) {
    const F = round.decided === 'forfeit' ? round.forfeit?.rec : undefined;
    if (!F || F.k === pub) continue;
    if (dutyRank('forfeit', st.ctx, round.r, F.k) <= dutyRank('forfeit', st.ctx, round.r, pub)) continue;
    if (heldBack(st, res, round.close, now)) continue;
    if (signedIn<ForfeitRec>(st, sc, 'forfeit', asForfeit, sc.forfeits, round.r, pub, (f) => f.x === round.close)) continue;
    if (!watchedClose(st, round)) continue;
    const closeSeen = seen(st, `c:${round.r}:${round.close}`, now);
    if (closeSeen >= seen(st, `f:${round.r}:${round.forfeit!.hash}`, now)) continue;
    const times = revealsSeen(st, sc, round, now);
    const until = closeSeen + graceOf(closeSeen, times.values());
    if (now < until) continue;
    const dropped = round.present.filter((pid) => !F.n.includes(pid) && (times.get(pid) ?? Infinity) <= until);
    if (dropped.length === 0) continue;
    const n = [...new Set([...F.n, ...dropped])].sort();
    if (n.includes(me) && heardAround(closeSeen, now)) writeForfeit(st, round, n, pub);
  }
}

/**
 * 6. Void the tip when nothing has decided it ABANDON_MS after this page saw
 * its close (every frozen bettor who could forfeit has gone): any page with
 * a record in the session or a seat at the table, in its turn among the
 * pubs of the session's checked slips (any round, any version: one a close
 * left out too) and the seated players' pinned keys (last when it is among
 * neither). Once per close. Not while a record the round rests on that this
 * page keeps a copy of is gone (heldBack: a round it showed that reads
 * undecided only because a peer deleted what it rests on, or a tip whose
 * frozen slip went): the copy goes back in a few seconds, and voided
 * meanwhile, the result shown would read void and back, and the abandon
 * would stay in the session to void the round at the next delete. Nor, on
 * a page that keeps no copy of it (it only watched the round), while the
 * chain falls short of a round it saw decided (noteChain), MISSING_WAIT_MS
 * at most, as the trim waits: the round's witnesses put it back meanwhile.
 * A Fair tip (its close names a house commitment) waits for the house as
 * long, or only HOUSE_HEARD_MS once this page hasn't heard the house for
 * that long (abandonWait): the house has gone, and the round is voided
 * sooner. Its next round is joinable, and Friendly while no house joins it.
 *
 * 🔒 At a FAIR ONLY game an abandon counts only from the key of a present
 * frozen slip of the close it names (S6 d), so only such a page writes one,
 * and takes its turn among those pages alone: a record of any other would
 * count for nothing, and a flood of slips signed by strangers would push the
 * bettors' turns out. (That is every round there: its close names the house.)
 */
function abandonDuty(st: TableState, me: string, pub: string, now: number): void {
  const res = resultOf(st);
  const tip = res?.tip;
  if (!res || !tip) return;
  const closeSeen = seen(st, `c:${tip.r}:${tip.close}`, now);
  if (now < closeSeen + (tip.closeRec.h !== undefined ? HOUSE_HEARD_MS : ABANDON_MS)) return;
  const sc = scanOf(st, res);
  const bettors = isFairOnlyInc(st.inc) ? frozenPubs(sc, tip) : null;
  if (bettors) {
    if (!bettors.includes(pub)) return;
  } else {
    let wrote = false;
    for (const m of st.mine.values()) if (m.r > res.base.u) wrote = true;
    if (!wrote && readSeat(st.t, me) === null) return;
  }
  if (heldBack(st, res, tip.close, now)) return;
  if (st.shortAt !== null && now - st.shortAt < MISSING_WAIT_MS) return;
  if (signedIn<AbandonRec>(st, sc, 'abandon', asAbandon, sc.abandons, tip.r, pub, (z) => z.x === tip.close)) return;
  const pubs = new Set(bettors ?? checkedSlipPubs(st, sc));
  if (!bettors) {
    for (const pid of Object.keys(readSeats(st.t))) {
      const k = keyFor(pid);
      if (k) pubs.add(k);
    }
  }
  const idx = placeOf('abandon', st.ctx, tip.r, pubs, pub);
  if (now < closeSeen + abandonWait(st, tip, now) + idx * STAGGER_MS) return;
  const rec = signed(st.ctx, 'abandon', { r: tip.r, x: tip.close, k: pub });
  const key = abandonKey(rec);
  if (key) put(st, key, rec, tip.r, true);
}

/** How long after its close the abandon waits to void tip: ABANDON_MS, or
 *  at a Fair round HOUSE_HEARD_MS while this page hasn't heard the house for
 *  that long (houseAway: the room's house at a house table; at a FAIR ONLY game
 *  the house whose commitment the close names, and none this page can't tell) —
 *  unless the house's reveal of the close is in, as the fold counts it
 *  (verified, a house's: RoundView houseWaits): it waits on a seed it counted,
 *  which the room has (one this page hasn't heard yet), and voided meanwhile
 *  the round would read void, then decided as the seed came. A forged one
 *  holds nothing. */
function abandonWait(st: TableState, tip: RoundView, now: number): number {
  const h = tip.closeRec.h;
  if (h === undefined || tip.houseWaits !== undefined || !houseAway(st, h, now)) return ABANDON_MS;
  return HOUSE_HEARD_MS;
}

/**
 * 7. Every REPUT_MS: put back, byte for byte, each record this page wrote
 * for a round past the checkpoint that the live session has lost (a peer's
 * delete or junk written over it, a write at the moment of a trim). Of its
 * slips, only the ones that still matter: its latest version of the round,
 * or one frozen by a close on the chain as the fold reads it now, or open
 * there (of a round off the chain because a record before it is gone too,
 * the slip waits for the chain to come back, then goes at the next beat); a
 * latest version whose seed is out goes again under a fresh seed instead
 * (as the re-commit writes it), while its round takes bets: put back as it
 * was, a close that never saw the seed could freeze it (a trim leaves its
 * reveal behind). But not of a round this page saw decided (the
 * re-commit's rule: it was played). What a checkpoint covers was let go of
 * as it came (noteResult), seeds and all.
 */
function reputDuty(st: TableState, me: string, now: number): void {
  if (st.reputAt !== null && now >= st.reputAt && now - st.reputAt < REPUT_MS) return;
  st.reputAt = now;
  const res = resultOf(st);
  const ses = computedSessionForWrite(st.t, st.inc);
  if (!res || !ses) return;
  const u = res.base.u;
  for (const [c, r] of [...st.burned]) if (r <= u) st.burned.delete(c);
  const latest = new Map<number, { v: number; key: string }>();
  for (const [key, m] of st.mine) {
    if (m.kind !== 's') continue;
    const v = (m.rec as AnySlipRec).v;
    const best = latest.get(m.r);
    if (!best || v > best.v || (v === best.v && key > best.key)) latest.set(m.r, { v, key });
  }
  const frozen = new Set<string>();
  for (const round of res.rounds) if (round.frozen[me] !== undefined) frozen.add(`s:${round.r}:${me}:${round.frozen[me]}`);
  for (const c of res.openCloses) if (c.rec.f[me] !== undefined) frozen.add(`s:${c.rec.r}:${me}:${c.rec.f[me]}`);
  for (const [key, m] of [...st.mine]) {
    // (Missing, or written over: junk under its key holds nothing of it.)
    if (holds(ses, key, m)) continue;
    if (m.kind === 's' && !frozen.has(key)) {
      if (latest.get(m.r)?.key !== key) continue;
      const slip = m.rec as AnySlipRec;
      if (burnedCommit(st, res, slip.c)) {
        // (At craps, as the re-commit: its own stamp, stand and mark; never
        // once this page has said goodbye.)
        if (m.r === res.open && m.r > playedTo(st, res) && !st.left && recommitOn(st, res, now)) {
          writeSlip(st, res, m.r, slip.b as RouletteBet[] | CrapsBet[], true, now, extraOf(st, slip));
        }
        continue;
      }
    }
    put(st, key, m.rec, m.r, m.kind !== 'x');
  }
}

// ── 👁 Witnesses ─────────────────────────────────────────────────────────────

/** Whether `ses` holds `copy` under `key`, byte for byte. The same bytes
 *  in a fresh value (another page's put-back, decoded here) are the record
 *  too: the copy takes that value, so the next look is a reference's. */
function heldIn(ses: Session, key: string, copy: Copy): boolean {
  const v = ses.get(key);
  if (v === copy.v) return true;
  if (v === undefined) return false;
  copy.bytes ??= canon(copy.v)!;
  if (canon(v) !== copy.bytes) return false;
  copy.v = v as object;
  return true;
}

/** Copy into `w` the value under `key` when it is the record the key names
 *  (`rec`: its kind's shape, under its own key). Inside the duties' gates
 *  the count is the doc as it is, so a counted key holds what was counted;
 *  looked at all the same, as junk is no record to put back, nor to mark
 *  checked. Whether `w` has it now. */
function keepCopy(w: Witnessed, ses: Session, key: string, rec: (v: unknown) => string | null): boolean {
  if (w.copies.has(key)) return true;
  const v = ses.get(key);
  if (rec(v) !== key) return false;
  w.copies.set(key, { v: v as object, missingAt: null });
  return true;
}

const closeOf = (v: unknown): string | null => { const c = asClose(v); return c && closeKey(c); };
const forfeitOf = (v: unknown): string | null => { const f = asForfeit(v); return f && forfeitKey(f); };
const abandonOf = (v: unknown): string | null => { const z = asAbandon(v); return z && abandonKey(z); };
const houseRevealOf = (v: unknown): string | null => { const x = asHouseReveal(v); return x && houseRevealKey(x); };
const houseJoinOf = (v: unknown): string | null => { const o = asHouseCommit(v); return o && houseCommitKey(o); };

/**
 * Keep a witness copy of what each round this page's player is frozen in
 * rests on, as the session held it (so only what the fold counted): each
 * present bettor's frozen slip from the round's close on, decided or not —
 * the close fixed it, and nothing the table decides moves past it, while
 * lost it takes its bettor out of the round (unstaked, its seed uncounted)
 * or undoes a forfeit that counted it, which no page writes twice (the
 * abandon would void it); and once the round's result has shown here
 * (showStart), the rest: the close, the seed the fold counts for each
 * revealed bettor (the one revealsSeen finds: under its own key, opening the
 * frozen slip), and the forfeit, abandon or house reveal that decided it; at
 * a house table also the house records its close rests on, as the fold
 * counted them (RoundView restsOn: the join it names, the step-down that
 * lifted the commitment its parent asked for, or both): verified, a house's,
 * so a forged copy of one is never what goes back. Its own records
 * among them too: what goes back of those is its own re-put's (witnessDuty
 * skips them), but a round missing one is a round a delete moved all the
 * same (heldBack). Copies only gather: a record the round rested on that a
 * delete took away still goes back, though the round reads otherwise
 * without it. Only the decider changes hands, and only from one still in
 * the session (a better forfeit came, or a forfeit beat the void): one gone
 * is why the round reads otherwise, and it stays to go back. Not the close
 * of a round still closing, nor a seed or a decider before its result shows
 * (a forfeit's hold): until then the table decides it, deletes and all (a
 * close deleted with its seeds out closes afresh; a seed gone moves the
 * forfeit, and an answer may follow), and a copy would bring back what it
 * moved past.
 */
function noteWitness(st: TableState, me: string, now: number): void {
  const res = resultOf(st);
  if (!res) return;
  let sc: Scan | null = null;
  for (const round of res.rounds) {
    if (!round.present.includes(me)) continue;
    sc ??= scanOf(st, res);
    const ses = sc.ses;
    if (!ses) return;
    let w = st.witness.get(round.close);
    const shown = round.decided !== null && now >= showStart(st, sc, round, true, now);
    const decider = !shown ? null
      : round.forfeit ? `f:${round.r}:${round.forfeit.hash}` : round.abandon ? `z:${round.r}:${round.abandon.hash}`
      : round.house ? `h:${round.r}:${round.house.hash}` : null;
    const noted = shown ? `${round.decided}|${round.present.length}|${round.revealed.length}|${decider ?? ''}` : `-|${round.present.length}`;
    if (w && w.noted === noted) continue;
    if (!w) st.witness.set(round.close, w = { r: round.r, pubs: new Set(), copies: new Map(), decider: null, noted: '' });
    const had = { size: w.copies.size, decider: w.decider };
    let whole = true;
    for (const pid of round.present) {
      const key = `s:${round.r}:${pid}:${round.frozen[pid]}`;
      if (keepCopy(w, ses, key, st.keyOf)) w.pubs.add((w.copies.get(key)!.v as AnySlipRec).k);
      else whole = false;
    }
    if (shown) {
      if (!keepCopy(w, ses, `c:${round.r}:${round.close}`, closeOf)) whole = false;
      for (const key of round.restsOn ?? []) if (!keepCopy(w, ses, key, key[0] === 'h' ? houseRevealOf : houseJoinOf)) whole = false;
      for (const pid of round.revealed) {
        const keys = sc.reveals.get(round.r)?.get(pid) ?? [];
        if (keys.some((key) => w!.copies.has(key))) continue;
        const slip = w.copies.get(`s:${round.r}:${pid}:${round.frozen[pid]}`)?.v as AnySlipRec | undefined;
        const key = slip && keys.find((k) => {
          const x = asReveal(ses.get(k));
          return x !== null && revealKey(x) === k && slipCommit(st.ctx, x.r, x.p, x.s) === slip.c;
        });
        if (!key || !keepCopy(w, ses, key, (v) => { const x = asReveal(v); return x && revealKey(x); })) whole = false;
      }
      if (decider !== null && decider !== w.decider) {
        const old = w.decider === null ? undefined : w.copies.get(w.decider);
        if (!old || heldIn(ses, w.decider!, old)) {
          if (keepCopy(w, ses, decider, decider[0] === 'f' ? forfeitOf : decider[0] === 'z' ? abandonOf : houseRevealOf)) {
            if (w.decider !== null) w.copies.delete(w.decider);
            w.decider = decider;
          } else {
            whole = false;
          }
        }
      }
    }
    if (w.copies.size !== had.size || w.decider !== had.decider) st.witnessVer += 1;
    // (A record not found as counted is looked for again next time.)
    if (whole) w.noted = noted;
  }
}

/** Note the last round this page has seen decided on the live session's
 *  chain (inside the duties' gates: the doc whole, every signature checked),
 *  and when it first saw the chain fall short of it since. Without a delete
 *  it never does — records only come, and a rival chain takes the table only
 *  by outgrowing this one — so a round this page saw played has lost a
 *  record it rests on, and its witnesses put it back in their turns: until
 *  then no trim makes the shorter chain final (trimDuty), MISSING_WAIT_MS at
 *  most, and no felt of the round goes again (the re-commit). Timed on this
 *  page's clock (a wake starts it again); a session of its own (the next
 *  one starts from its checkpoint's round). */
function noteChain(st: TableState, now: number): void {
  const res = resultOf(st);
  if (!res) return;
  const to = lastDecided(res)?.r ?? res.base.u;
  if (to >= playedTo(st, res)) {
    st.decidedTo = { sid: res.base.sid, r: to };
    st.shortAt = null;
  } else {
    st.shortAt ??= now;
  }
}

/** The last round this page saw decided on the chain of the session `res`
 *  reads (noteChain), or its checkpoint's. */
function playedTo(st: TableState, res: FoldResult): number {
  return st.decidedTo !== null && st.decidedTo.sid === res.base.sid ? st.decidedTo.r : res.base.u;
}

/** By close: the keys of the witness copies the live session has lost, or
 *  holds junk in the place of, each timed from when this page first saw it
 *  so (on its clock; a wake starts it again). Once per fold result: inside
 *  the duties' gates the session can't lose or regain a record without the
 *  fold moving. */
function witnessLost(st: TableState, res: FoldResult, now: number): Map<string, string[]> {
  const was = st.lost;
  if (was && was.res === res && was.gen === clock.gen && was.ver === st.witnessVer) return was.out;
  const ses = computedSessionForWrite(st.t, st.inc);
  const out = new Map<string, string[]>();
  for (const [close, w] of st.witness) {
    for (const [key, copy] of w.copies) {
      if (ses && heldIn(ses, key, copy)) {
        copy.missingAt = null;
        continue;
      }
      copy.missingAt ??= now;
      pushIn(out, close, key);
    }
  }
  st.lost = { res, gen: clock.gen, ver: st.witnessVer, out };
  return out;
}

/** Whether this page holds back from deciding `close`'s round again: it
 *  showed its result, and the session has lost a record it rests on, which
 *  goes back (its author's re-put, or a witness's). */
function heldBack(st: TableState, res: FoldResult, close: string, now: number): boolean {
  return witnessLost(st, res, now).has(close);
}

/**
 * 7b. Put back, byte for byte, each witness copy the live session has lost
 * (a peer's delete, or junk over it), in this page's turn: REPUT_MS and
 * (1 + its place) × STAGGER_MS after it first saw it missing, its place
 * among the round's bettors by dutyRank('forfeit') — so the author, who
 * puts back its own within REPUT_MS, goes first, and the witnesses take
 * turns after (each stands down once one's write is in: it is held again).
 * Marked checked first, as the fold checked it when it counted it. Not a
 * record of its own (its re-put's), and only into the session it saw the
 * record in (a session change lets every copy go: noteResult). Every tick,
 * not on the re-put's beat: a turn is a tick late at most. With nothing
 * lost, a round off the chain that the chain has run past lost to a rival
 * chain outright (no delete moved it: none of what this page keeps is
 * missing), or to a close of its round made afresh (its own close, never
 * kept while it was closing, deleted with its seeds out), and its copies
 * go; a round off the chain because one before it
 * is gone, or for as long as anything this page keeps is, keeps them. Its
 * own records aside, there: they go back by its re-put, which lets go of
 * one the chain has stopped resting on (a burned felt off it), and copies
 * kept for one that never comes back would hold every trim back for good.
 */
function witnessDuty(st: TableState, pub: string, now: number): void {
  const res = resultOf(st);
  const ses = computedSessionForWrite(st.t, st.inc);
  if (!res || !ses || st.witness.size === 0) return;
  const lost = witnessLost(st, res, now);
  if (![...lost.values()].some((keys) => keys.some((key) => !st.mine.has(key)))) {
    const on = new Set(res.rounds.map((v) => v.close));
    for (const [close, w] of [...st.witness]) {
      if (on.has(close) || res.open <= w.r) continue;
      st.witness.delete(close);
      st.witnessVer += 1;
    }
    return;
  }
  // (A record two rival rounds rest on goes once.)
  const done = new Set<string>();
  for (const [close, keys] of lost) {
    const w = st.witness.get(close)!;
    const turn = REPUT_MS + (1 + placeOf('forfeit', st.ctx, w.r, w.pubs, pub)) * STAGGER_MS;
    for (const key of keys) {
      const copy = w.copies.get(key)!;
      if (done.has(key) || st.mine.has(key) || now < copy.missingAt! + turn) continue;
      const pk = parseKey(key)!;
      if (pk.kind !== 'x') markComputedVerdict(st.t, pk.h, st.inc);
      transactCasino(() => ses.set(key, copy.v));
      done.add(key);
    }
  }
}

/**
 * 8. Trim the session to a checkpoint, once its last decided round D shows
 * here, nothing is closed past it (no tip: a valid close for the open round
 * is the tip or decided, one still being checked leaves the table unsettled,
 * and one that reads invalid is junk the trim drops), and every frozen slip
 * of the session's rounds is in or has been missing MISSING_WAIT_MS — when
 * the session is long (TRIM_ROUNDS), heavy (TRIM_BYTES, or ROOM_MIN_BYTES
 * while the room's sessions pass ROOM_BYTES) or idle (IDLE_MS). In turn
 * among D's frozen bettors (dutyRank), from a second after this page saw D
 * decided; a page none of them is on only after TRIM_FALLBACK_MS idle. The
 * checkpoint holds the nets as the fold reads them, so on every page that
 * agreed nothing moves; the open round's felts go into the next session byte
 * for byte (at a house table with the house's join records of it, and the
 * checkpoint names the commitment the open round must name: `h`, the fold's
 * `required`), but not one whose seed this page knows is out: in the next
 * session its reveal is gone, and a page that never saw it would freeze it
 * (its player puts the felt back under a fresh seed: the re-put). Two pages
 * trimming the same rounds write the same checkpoint but for its signer, so
 * they open the same session (nextSid leaves k and g out). Not while a
 * record a round rests on whose result this page showed is gone from the
 * session (witnessLost): trimmed then, the round would be final without it
 * (a close deleted, the round before it trimmed to, and the round itself
 * void), where its witness puts it back in a few seconds. Nor, for
 * MISSING_WAIT_MS, while the chain reads short of a round this page saw
 * decided (noteChain), copies or none: a page that only watched the round
 * keeps none, and trimmed by it the round would be void for good while its
 * witnesses wait their turns; if none of them is left by then, nobody can
 * put it back. And "idle" only from a page that has heard the room for all
 * of IDLE_MS (roomHearing heardThrough), the fallback's turn too: no record
 * in for a minute on a page whose link stalled, or that runs on the room
 * cache's copy with the room not answering (croupier ROOM_STATE_WAIT_MS),
 * is its own silence, not the table's. Its checkpoint would be the only one
 * (the room, busy, trims nothing on idle), so it would win the split, and
 * every round the room decided meanwhile would void as the link came back.
 * The rounds and the bytes are pressure of records this page holds, deaf or
 * not (a room of one hears nobody, and still trims on them).
 *
 * 🔒 Never at a FAIR ONLY game (design §8.4 P1): its checkpoints are its
 * house's, and a page's would be one no authority signed. The game pauses its
 * closes instead while its session is heavy or long (closePaused).
 */
function trimDuty(st: TableState, pub: string, now: number): void {
  if (isFairOnlyInc(st.inc)) return;
  // (Again: a round this tick's duties decided is seen missing now.)
  noteMissing(st, now);
  const res = resultOf(st);
  if (!res || res.tip) return;
  if (witnessLost(st, res, now).size > 0) return;
  if (st.shortAt !== null && now - st.shortAt < MISSING_WAIT_MS) return;
  if (missingWaits(st, res, now)) return;
  const D = lastDecided(res);
  if (!D) return;
  const sc = scanOf(st, res);
  // (Neither turn comes before D shows: the fallback's wait runs from the
  // last record, and D's show starts at most a grace after its close.)
  const show = showStart(st, sc, D, true, now);
  const last = lastSeenOf(st, sc, now) ?? now;
  const heard = heardThrough(now - IDLE_MS, now);
  // (At craps a seven-out too, once the hand has run long: every bet on it
  // resolved, so its checkpoint is small, and no late change reaches back
  // past the hand.)
  const pressed = D.r - res.base.u >= TRIM_ROUNDS
    || res.rawBytes >= TRIM_BYTES
    || (res.rawBytes >= ROOM_MIN_BYTES && computedRoomBytes() >= ROOM_BYTES)
    || (D.craps?.sevenOut === true && D.r - res.base.u >= TRIM_SEVEN_OUT_MIN)
    || (now - last >= IDLE_MS && heard);
  if (!pressed) return;
  const pubs = frozenPubs(sc, D);
  if (pubs.includes(pub)) {
    const seenDecided = st.decided.get(`${D.close}|${D.decided}`)!.at;
    const idx = placeOf('trim', st.ctx, D.r, pubs, pub);
    if (now < Math.max(show, seenDecided + TRIM_AFTER_DECIDED_MS) + idx * STAGGER_MS) return;
  } else if (now - last < TRIM_FALLBACK_MS || !heard) {
    return;
  }
  const n = netsOf(res);
  if (Object.keys(n).length > MAX_CHECKPOINT_PIDS) return;
  // (At craps with the table's state after D: the point, every bet riding,
  // the dice's holder. The open felts' stamps were made from it, so they
  // stay current in the next session.)
  const carried = st.game === 'craps' ? { s: res.carry as CrapsCarry } : {};
  // (At a house table with the commitment the next round must name, and
  // the house's join records of it: the next session's first round asks
  // what this one's open round did.)
  const house = res.required !== null ? { h: res.required } : {};
  const cp: Checkpoint = signed(st.ctx, 'sum', { v: 1 as const, b: res.base.sid, u: D.r, l: D.close, n, ...carried, ...house, k: pub });
  const copies: [string, unknown][] = [];
  for (const s of res.felts.values()) if (!burnedCommit(st, res, s.rec.c)) copies.push([s.key, sc.ses?.get(s.key)]);
  for (const j of res.joins) {
    const v = sc.ses?.get(`o:${res.open}:${j.hash}`);
    if (v !== undefined) copies.push([`o:${res.open}:${j.hash}`, v]);
  }
  // 🔁 The L7 fix (§6.1 b): also copy round D's deciding record and the
  // reveals it counted, byte for byte, so a page that saw round D decided
  // another way can re-decide it from this evidence in the next session (the
  // round-u view). Invisible to a v0.50 fold, which walks from u+1 and never
  // reads a round-D record.
  for (const key of D.deciderCopies ?? []) {
    const v = sc.ses?.get(key);
    if (v !== undefined) copies.push([key, v]);
  }
  // Refused if the checkpoint moved on meanwhile (another page's trim). What
  // it covers is let go of, seeds and all, as the page next reads the table
  // (noteResult: tellPhase, right after).
  writeCheckpointAndTrim(st.t, st.inc, cp, copies);
}

/** When this page first saw each frozen slip missing from a decided round
 *  of table st, for the trim's wait: timed from the room's state in, asleep
 *  or awake (a wake starts it again, as every timer), whatever else holds
 *  the trim back meanwhile. One time for each slip, and none kept for a slip
 *  the fold does not read missing now (it came back, or its round is off
 *  the chain): no wait that began for one loss stands in for the next. */
function noteMissing(st: TableState, now: number): void {
  const res = resultOf(st);
  if (!res) return;
  const gone = new Set<string>();
  for (const round of res.rounds) {
    if (round.decided) for (const pid of round.missing) gone.add(`${round.close}:${pid}`);
  }
  for (const id of [...st.missingAt.keys()]) if (!gone.has(id)) st.missingAt.delete(id);
  for (const id of gone) if (!st.missingAt.has(id)) st.missingAt.set(id, now);
}

/** Whether a trim of table st, folded as `res`, still waits for a frozen
 *  slip: one missing from a decided round for less than MISSING_WAIT_MS as
 *  this page noted it (noteMissing), or not noted yet. */
function missingWaits(st: TableState, res: FoldResult, now: number): boolean {
  for (const round of res.rounds) {
    for (const pid of round.missing) {
      const at = st.missingAt.get(`${round.close}:${pid}`);
      if (at === undefined || now - at < MISSING_WAIT_MS) return true;
    }
  }
  return false;
}

/** A fold's nets as a checkpoint carries them: decimal (the fold has
 *  dropped the zeros). */
function netsOf(res: FoldResult): Record<string, string> {
  const n: Record<string, string> = {};
  for (const [pid, net] of res.nets) n[pid] = net.toString();
  return n;
}

/** By fold result: sessionPubs. */
const sessionPubsOf = new WeakMap<FoldResult, Set<string>>();

/** The pubs that signed an ended incarnation's checked slips: the open
 *  round's felts, and every checked slip its session holds, of any round
 *  and any version (one a close left out too). Once per fold result. */
function sessionPubs(e: EndedComputed): Set<string> {
  let out = sessionPubsOf.get(e.res);
  if (out) return out;
  out = new Set<string>();
  for (const s of e.res.felts.values()) out.add(s.rec.k);
  const read = asSlipFor(e);
  const keyOf = slipKeyFor(e);
  for (const key of e.session?.keys() ?? []) {
    if (parseKey(key)?.kind !== 's') continue;
    const s = read(e.session!.get(key));
    if (s && !out.has(s.k) && checkedSlip(e.t, e.inc, key, s, keyOf)) out.add(s.k);
  }
  sessionPubsOf.set(e.res, out);
  return out;
}

/**
 * 9. Compact an ended incarnation (removed, switched off or over, its
 * sessions still in the doc): a final checkpoint saying it ended, its nets
 * the fold's (they go on counting, as a removed table's book does), and
 * every session map of it gone, in one transaction (finalizeComputed). Due
 * COMPACT_MS after this page first saw it ended, in turn (dutyRank) among
 * the pubs of its checked slips; a page with none of them, after
 * COMPACT_FALLBACK_MS (a wake starts the wait again, as it does every
 * other). An incarnation whose checkpoint already says it ended only loses
 * its maps (a session someone opened after the end). Ended incarnations come
 * from casinoDoc, not the tables passed in: a removed table isn't among
 * them. And what this page wrote for an incarnation that is over is let go
 * of, seeds and all, on every page: one ended for good (computedIncEnded),
 * or one the switch has left for another page-signed incarnation (isOver; a game played
 * changes nothing of that: it defers a page-signed incarnation's duties and
 * leaves its state to wait to the end, its own or the game's, while the
 * switch names the game or none, but not once the switch has moved to
 * another incarnation; the pages that ran it put the switch back when the game
 * ends (putSwitchBack), and with none left it is an abandoned one, compacted,
 * its open round void). Not one whose switch is
 * only missing (a peer's delete, put back a second later, ends nothing until
 * compaction makes it final), nor anything on a frame whose doc was bound
 * afresh since this page looked at its clock (leaving the room destroys the
 * doc, and the next read binds an empty one): the seeds behind its open felts
 * are what it reveals when the incarnation goes on.
 */
function compactDuty(pub: string, now: number): void {
  if (compactedAt !== null && now >= compactedAt && now - compactedAt < TICK_MS) return;
  compactedAt = now;
  // (Of another binding: the next look at the clock starts afresh.)
  if (casinoDocEpoch() !== clock.epoch) return;
  // What this page wrote for an incarnation that is over goes, seeds and
  // all: no duty runs for it now, so nothing of it will be revealed. (A
  // switch naming an incarnation that has ended is a lost one, as a missing
  // switch is: computedSwitchLost. It is put back, and the seeds go only if
  // the incarnation ends.) 🔒 By the switch (as this page counted it) and the ends
  // the doc holds, not the game the table plays (computedIncOf): while a FAIR ONLY game is played, the page-signed
  // incarnation the switch still names is only waiting, its frozen slips
  // still to reveal when the game ends or the deed moves, and a FAIR ONLY name
  // in the switch (a live game's, or a dead hint put back over) is a hint, not
  // another incarnation taking this one's place. A page-signed incarnation the
  // doc holds is (isOver: not a name nothing opened, which the page that ran
  // this one puts the switch back over once it is awake): this one is over, its
  // stakes freed (casinoDoc switchHoldsFelts) and nothing of it to settle, a
  // game played or not, and a hint that comes after doesn't undo it. Its state
  // is the other's from here (none if that has ended since), at a table out of
  // the room's list as at one in it (tableOf), even with no slip of this page's
  // to let go of: the state this page keeps for the table is the incarnation
  // the switch left it for, not a stale one (and the put-back, going by isOver,
  // puts nothing back on the one left). One that has ended too (its
  // `gone:` mark came with the write that moved the switch, as the house's
  // migration writes them (migrateComputed), or after it) is no exception: its seeds go and the
  // other's state takes its place, or nothing does if that has ended since, as
  // in the room's list (tableOf).
  for (const st of [...tables.values()]) {
    if (!casinoWhole(st.t)) continue;
    if (isOver(st)) {
      supersede(st);
      continue;
    }
    if (computedIncEnded(st.t, st.inc)) letGo(st, () => false);
  }
  // 🔒 A FAIR ONLY game's state goes with the game, and only then: its end is
  // its base's alone (S7), whichever game the table plays now, and a game not
  // played is waiting (the deed may move back to it), so the switch's name
  // supersedes nothing of it.
  for (const [key, st] of [...fairTables]) {
    if (!casinoWhole(st.t) || !computedIncEnded(st.t, st.inc)) continue;
    letGo(st, () => false);
    noteEndedDiff(key, st);
    fairTables.delete(key);
  }
  // (Timed from when this page saw it ended, or woke: asleep or not.)
  const awake = tablesAwake(now);
  const listed = new Set<string>();
  for (const e of computedEndedIncs()) {
    const key = `${e.t}:${e.inc}`;
    listed.add(key);
    let at = endedAt.get(key);
    if (at === undefined) endedAt.set(key, at = now);
    // (Nor on a rewind or a jump a peer wrote over its checkpoint: the end
    // would make it final. The recovery duty puts the head back first.)
    if (!awake || !casinoWhole(e.t) || !computedSettled(e.t) || computedRestorePending(e.t, e.inc)) continue;
    const ctx: FoldCtx = { room: casinoRoomId(), t: e.t, inc: e.inc };
    const pubs = sessionPubs(e);
    const idx = placeOf('trim', ctx, e.res.open, pubs, pub);
    if (now < at + (idx < pubs.size ? COMPACT_MS + idx * STAGGER_MS : COMPACT_FALLBACK_MS)) continue;
    let cp: Checkpoint | null = null;
    if (!e.res.base.ended) {
      const D = lastDecided(e.res);
      const u = D ? D.r : Math.max(1, e.res.base.u);
      const l = D ? D.close : e.res.base.l ?? NO_CLOSE;
      cp = signed(ctx, 'sum', { v: 1 as const, b: e.res.base.sid, u, l, n: netsOf(e.res), e: 1 as const, k: pub });
    }
    if (cp) endedByMe.add(nextSid(ctx, cp));
    finalizeComputed(e.t, e.inc, cp);
    // 🏛️ D2: vouch for the end this page just wrote, so F4 can put it back if
    // the ended table is turned live again (only a freshly written end: an end
    // already in the doc was vouched for when it was written). The table's
    // state carries the base a prior trim attestation covered (so a trim then
    // an immediate end is still vouched for) and the highest round it saw
    // decided (B10, so an end dropping a settled round is refused).
    const est = tables.get(e.t);
    if (cp) attestEnd(ctx, e.t, e.inc, e.res, cp, est?.attested ?? null, now, est ? playedTo(est, e.res) : e.res.base.u);
  }
  for (const key of [...endedAt.keys()]) if (!listed.has(key)) endedAt.delete(key);
}

// ── 🩹 Recovery ──────────────────────────────────────────────────────────────

/** What the recovery duty waits out at one incarnation, on this page's
 *  clock (by `<tableId>:<inc>`). */
interface Recovering {
  /** The restore trigger in motion, and when this page first saw one in
   *  motion since the doc was last calm (ComputedRecovery calm: found calm
   *  so many times before). */
  trigger: RecoveryTrigger | null;
  at: number;
  calm: number;
  /** When this page first saw the session its base opens missing (D5), and
   *  a session it counted from lost (D6). */
  missingAt: number | null;
  lostAt: number | null;
  /** The value this page last put back, while the doc may still hold it,
   *  and when; how many of its restores in a row were written over by
   *  values that put one in motion again, and when the last was
   *  (computedContested). */
  wrote: object | null;
  wroteAt: number | null;
  overwrites: number;
  overAt: number | null;
}
const recovering = new Map<string, Recovering>();
/** When the recovery duty last looked (at most every TICK_MS). */
let recoveredAt: number | null = null;

/**
 * 11. 🩹 Put back what a peer deleted or rewound of a computed incarnation,
 * of every one this page tracks (ended ones too: an ended one's checkpoint
 * holds the nets that go on counting), on an awake page with the room's
 * state in and its doc whole (no build deletes a checkpoint or a session
 * with nothing in its place, nor writes one back, nor rewinds one):
 * - **Restore** (casinoDoc restoreComputedCheckpoint): this page's head,
 *   byte for byte — or 🏛️ the owner-signed checkpoint, when that is the
 *   higher by round (casinoDoc restoreTargetOf) — when the doc's checkpoint
 *   is gone or junk (at once, in turn), or rewound below it, or jumped past
 *   where any session reaches, or live where the owner's checkpoint is an
 *   end (RESTORE_WAIT_MS on, in turn). Turns go by dutyRank('restore') among
 *   the incarnation's keys (ComputedRecovery pubs), STAGGER_MS apart; a page
 *   with none of them waits OUTSIDER_WAIT_MS more. Never over an end, nor
 *   over an extension of the head (no page can tell one from an honest
 *   trim). The page counts from its head meanwhile (casinoDoc heldBase).
 * - **Reopen** (reopenComputedSession): the session the base opens, when its
 *   map is missing, OPEN_WAIT_MS on, in turn (dutyRank('open')), with the
 *   room heard all the while: the records' authors and witnesses put them
 *   back into it (reputDuty, witnessDuty).
 * - **Give up** (giveUpComputed): the rounds of a session this page counted
 *   from, deleted for GIVE_UP_MS with the room heard all the while: it reads
 *   the incarnation as a page that never counted them does.
 * A wake, a frame that isn't ready, or another trigger starts its wait
 * again. Not on a frame whose doc was bound afresh since this page looked
 * at its clock. No signature waits on any of it: what is put back is what
 * this page counted, or an empty map.
 */
function recoverDuty(pub: string, now: number): void {
  if (!computedRecoveryOn()) return;
  if (recoveredAt !== null && now >= recoveredAt && now - recoveredAt < TICK_MS) return;
  recoveredAt = now;
  if (casinoDocEpoch() !== clock.epoch) return;
  const ready = roomStateIn(now) && tablesAwake(now) && casinoWhole();
  const listed = new Set<string>();
  for (const r of computedRecoveries()) {
    const key = `${r.t}:${r.inc}`;
    listed.add(key);
    let w = recovering.get(key);
    if (!w) recovering.set(key, w = { trigger: null, at: now, calm: r.calm, missingAt: null, lostAt: null, wrote: null, wroteAt: null, overwrites: 0, overAt: null });
    if (!ready) {
      w.trigger = null;
      w.missingAt = null;
      w.lostAt = null;
      continue;
    }
    restoreStep(w, r, pub, now);
    reopenStep(w, r, pub, now);
    giveUpStep(w, r, now);
  }
  for (const key of [...recovering.keys()]) if (!listed.has(key)) recovering.delete(key);
}

/** This page's turn for a duty among an incarnation's keys: STAGGER_MS a
 *  place (RECOVERY_PLACES at most), and OUTSIDER_WAIT_MS more for a page
 *  with none of them. */
function turnOf(duty: Duty, r: { ctx: FoldCtx; pubs: string[] }, round: number, pub: string): number {
  const idx = placeOf(duty, r.ctx, round, r.pubs, pub, recoveryRanks);
  return Math.min(idx, RECOVERY_PLACES) * STAGGER_MS + (idx >= r.pubs.length ? OUTSIDER_WAIT_MS : 0);
}
/** The recovery duties' ranks, by duty, incarnation, round and key: the
 *  duty looks every tick, at up to MAX_TABLE_PIDS keys, while a wait runs. */
const recoveryRanks = new Map<string, string>();

function restoreStep(w: Recovering, r: ComputedRecovery, pub: string, now: number): void {
  // This page's last restore written over by a value that puts one in
  // motion again: a peer writing a rewind or a jump over it, in a row
  // unless CONTESTED_CALM_MS passed since the last (computedContested).
  // (Once this page's head moves on, its last restore is behind it. Junk or
  // a delete over it isn't counted: no page writes either, and the first in
  // turn puts the head back at once each time.)
  if (w.wrote !== null && w.wrote !== r.head) w.wrote = null;
  if (w.wrote !== null && (r.trigger === 'rewind' || r.trigger === 'jump' || r.trigger === 'end')) {
    w.wrote = null;
    if (w.overAt === null || w.overAt > now || now - w.overAt > CONTESTED_CALM_MS) w.overwrites = 0;
    w.overwrites += 1;
    w.overAt = now;
  }
  // 🩹 An unseen head that keeps losing the contest — this page's restore of
  // it written over again and again by a rewind or a jump it can't classify,
  // the room backing that rival — gives way to it, converging a page that
  // took its head at load after a partition the firmAt window couldn't cover
  // (no fixed timeout can). Only an UNSEEN head gives way (giveWayComputed
  // self-gates on `seen`): a page grounded in its head defends it against a
  // cheat and flies the 🚩 instead. Gated on hearing the room now, so stale
  // cached forgeries this page can't yet see the room answer don't count.
  if (w.overwrites >= CONTESTED_COUNT && w.overAt !== null && now - w.overAt <= CONTESTED_CALM_MS
      && heardThrough(now - RESTORE_WAIT_MS, now) && giveWayComputed(r.t, r.inc)) {
    w.trigger = null;
    w.wrote = null;
    w.overwrites = 0;
    w.overAt = null;
    return;
  }
  if (r.trigger === null || r.head === null) {
    w.trigger = null;
    return;
  }
  // (A restore in motion keeps its wait until the doc is calm again,
  // whatever triggers it meanwhile: values written again and again, rewinds
  // and jumps of any bytes in turn, start nothing afresh. The doc calm since,
  // though this page never looked then, or this page's clock back: they do.)
  if (w.trigger === null || w.at > now || w.calm !== r.calm) {
    w.at = now;
    w.calm = r.calm;
  }
  w.trigger = r.trigger;
  const due = r.trigger === 'junk'
    ? Math.max(w.at + turnOf('restore', r, r.headU, pub), w.wroteAt !== null && w.wroteAt <= now ? w.wroteAt + JUNK_GAP_MS : -Infinity)
    : w.at + RESTORE_WAIT_MS + turnOf('restore', r, r.headU, pub);
  if (now < due) return;
  const head = r.head;
  if (transactCasino(() => restoreComputedCheckpoint(r.t, r.inc, head))) {
    w.wrote = head;
    w.wroteAt = now;
    w.trigger = null;
  }
}

function reopenStep(w: Recovering, r: ComputedRecovery, pub: string, now: number): void {
  if (!r.live || !r.sessionMissing || r.trigger !== null) {
    w.missingAt = null;
    return;
  }
  if (w.missingAt === null || w.missingAt > now) w.missingAt = now;
  if (now < w.missingAt + OPEN_WAIT_MS + turnOf('open', r, r.u, pub) || !heardThrough(now - OPEN_WAIT_MS, now)) return;
  if (transactCasino(() => reopenComputedSession(r.t, r.inc))) w.missingAt = null;
}

function giveUpStep(w: Recovering, r: ComputedRecovery, now: number): void {
  if (!r.lost) {
    w.lostAt = null;
    return;
  }
  if (w.lostAt === null || w.lostAt > now) w.lostAt = now;
  if (now - w.lostAt < GIVE_UP_MS || !heardThrough(now - GIVE_UP_MS, now)) return;
  if (giveUpComputed(r.t, r.inc)) w.lostAt = null;
}

/** What the put-back duty of a FAIR ONLY game's records waits out, on this
 *  page's clock (by `<tableId>:<inc>`). */
interface Keeping {
  t: string;
  inc: string;
  /** Since when this page sees records of the game missing with none put back
   *  meanwhile (null: none missing), and the map of its live session (null: not
   *  missing). */
  at: number | null;
  missingAt: number | null;
  /** The session that wait is for, and casinoDoc's count of the changes of the
   *  keys of the game's sessions as this page last read it (FairOnlyRecovery
   *  sid, sesMoves): a map that came and went since, or another session to
   *  open, is a wait of its own. */
  sid: string | null;
  sesMoves: number;
  /** Since when this page sees the game's table out of the room's layout
   *  (null: it is not), and casinoDoc's counts of the changes of the layout's
   *  key of it and of the times it went out, as this page last read them
   *  (FairOnlyRecovery tableMoves, tableOuts): a table that came back and went
   *  since, or was another game's meanwhile, is a wait of its own. */
  tableAt: number | null;
  tableMoves: number;
  tableOuts: number;
  /** casinoDoc computedFairOnlyReturns of the game as this page last read it,
   *  and when it read each put-back since (its own and other pages'), within
   *  CONTESTED_CALM_MS. Whether it read one while it did not stand down, since
   *  it last began to (`fresh`): no stand-down begins without. */
  seen: number;
  back: number[];
  fresh: boolean;
  /** This page's last put-back of the game (JUNK_GAP_MS; null: none). */
  wroteAt: number | null;
  /** It puts none back until then (KEEP_BACKOFF_MS; 0: it does not stand down.
   *  One that is over is forgotten at this page's first look past its end). */
  until: number;
}
const keeping = new Map<string, Keeping>();
/** When the put-back duty last looked (at most every TICK_MS). */
let keptAt: number | null = null;

/**
 * 12. 🔒 Put back what a peer deleted, or wrote junk over, of the records a
 * FAIR ONLY game stands on (design §8.4 P2), of every game this page holds
 * something of: the checkpoint it counts the game from (an ended game's too:
 * its nets stand on it), and while the game is live the transfers of its
 * chain, the end order standing and the delegations of its houses (casinoDoc
 * computedFairOnlyRecoveries has which, and when one is missing). The page
 * counts from what it holds meanwhile, so nothing waits on this: it is for the
 * pages that come later, which can count nothing of a game whose base the doc
 * lacks. And of the game its table plays, what makes the table play it for a
 * page that comes later: the table's switch (P4) and the table in the room's
 * layout (P5).
 * - **The records**: at once, in turn (dutyRank('restore') among the signers of
 *   the game's staked felts, STAGGER_MS a place; a page with no felt there
 *   OUTSIDER_WAIT_MS later; the turns start again each time the records come
 *   back and go), JUNK_GAP_MS after this page's last put-back of the game at
 *   the earliest. Every page writes the values the doc held, under the keys it
 *   held them at. After CONTESTED_COUNT put-backs within CONTESTED_CALM_MS
 *   that did not last, whichever pages made them (casinoDoc counts every
 *   put-back the page's doc sees, computedFairOnlyReturns), none for
 *   KEEP_BACKOFF_MS: the room stands down together. The put-backs a page reads
 *   while it stands down count toward the next stand-down, so that pages whose
 *   stand-downs end a little apart stand down together again, but one of the
 *   CONTESTED_COUNT is read while it does not: after a stand-down the records
 *   are put back once at the least before the next begins, by the page whose
 *   turn it is if by no one else, whatever a peer wrote and deleted meanwhile.
 *   A stand-down that is over is forgotten at the page's first look past its
 *   end, whatever the page does at that look (standOver).
 * - **The table's switch**, naming another incarnation or none while the table
 *   plays the game (S9's choice among the table's live games, to which the
 *   switch is a hint: casinoDoc computedIncOf): one more record, written with
 *   the others in the same write and by the same turns. Not while the table is
 *   out of the layout.
 * - **The table**, out of the room's layout while the game it plays is live
 *   and no end order stands (the game's authority takes a table out by ending
 *   the game): as this page last saw it placed, the switch with it in one
 *   write, OPEN_WAIT_MS on, in the turns of the records after that, with the
 *   room heard all the while, JUNK_GAP_MS after this page's last put-back of
 *   the game at the earliest. The wait is one disappearance's: a table that
 *   came back and went, an end order that stood meanwhile, or the table
 *   playing another game meanwhile starts it again, between two looks of the
 *   page as well (casinoDoc counts the times the table went out: tableOuts).
 *   One stand-down for all a page puts back of a game: a table or a switch
 *   that comes back is a put-back counted as a record's is, the records' and
 *   the table's each by itself (a table that stays out hides no put-back of
 *   the records), so CONTESTED_COUNT is of put-backs of the game, and a page
 *   that finds something of it lacking after the last of them stands down.
 * - **The live session's map**, gone with the game live: an empty one
 *   OPEN_WAIT_MS on, in turn (dutyRank('open')), with the room heard all the
 *   while, as at a page-signed table (recoverDuty: two pages that made one at
 *   the same moment would lose the records put into one of them); the records'
 *   authors and witnesses put them back into it (reputDuty, witnessDuty).
 * On an awake page with the room's state in and its doc whole; a frame that
 * isn't starts the waits again. A clock gone back to before a wait began starts
 * it from there; one gone back by less leaves the wait running on this page's
 * clock, so the page writes that much later and in its turn still (a wait
 * started again would end somewhere among the turns after it), and one gone
 * back by TABLE_CLOCK_SLACK_MS or more is a wake (croupier tablesAwake), whose
 * lapse starts the waits again. Not on a frame whose doc was bound afresh
 * since this page looked at its clock. Nothing is signed, and nothing is given
 * up: a page holds what it counted for as long as it is bound.
 */
function fairKeepDuty(pub: string, now: number): void {
  if (keptAt !== null && now >= keptAt && now - keptAt < TICK_MS) return;
  keptAt = now;
  if (casinoDocEpoch() !== clock.epoch) return;
  const games = computedFairOnlyRecoveries();
  // (No game lacks anything, and none did of late: nothing to ask this page's
  // clock or its doc about. A room with no FAIR ONLY game stops here.)
  if (games.length === 0 && keeping.size === 0) return;
  const ready = roomStateIn(now) && tablesAwake(now) && casinoWhole();
  const listed = new Set<string>();
  for (const r of games) {
    const key = `${r.t}:${r.inc}`;
    listed.add(key);
    let w = keeping.get(key);
    // (What came back before this page first saw the game lacking is not counted: when is not known.)
    if (!w) keeping.set(key, w = { t: r.t, inc: r.inc, at: null, missingAt: null, sid: r.sid, sesMoves: r.sesMoves, tableAt: null, tableMoves: r.tableMoves, tableOuts: r.tableOuts, seen: r.returns, back: [], fresh: false, wroteAt: null, until: 0 });
    const came = noteReturns(w, r.returns, now);
    const over = standOver(w, now);
    if (!ready) {
      w.at = null;
      w.missingAt = null;
      w.tableAt = null;
      continue;
    }
    if (came) w.at = null;
    keepStep(w, r, pub, now, over);
    tableStep(w, r, pub, now, over);
    openStep(w, r, pub, now);
  }
  // (A game with nothing missing is not listed: its waits are over, and what
  // is left of it is how often its records came back of late.)
  for (const [key, w] of [...keeping]) {
    if (listed.has(key)) continue;
    // (The put-backs of late that keep the game in mind keep no stand-down
    // that is over for a clock gone back to bring back: standOver.)
    noteReturns(w, computedFairOnlyReturns(w.t, w.inc), now);
    standOver(w, now);
    w.at = null;
    w.missingAt = null;
    w.tableAt = null;
    if (w.back.length === 0 && w.until === 0) keeping.delete(key);
  }
}

/** Count the put-backs of the game since this page last read them (`returns`:
 *  casinoDoc computedFairOnlyReturns), each as of now: a look is TICK_MS after
 *  the one before at the most on an awake page. Whether there was one. No more
 *  than CONTESTED_COUNT of a look are kept: more say nothing more. And let go
 *  of the ones read CONTESTED_CALM_MS ago or more, and of the ones stamped
 *  after now (the clock went back: how long ago they were read is not known).
 *  At every look, whatever the page does at it: a page that is not ready, one
 *  that stands down, and one whose game lacks only its session's map read
 *  their clock here too, and one stamped after now that was let be until the
 *  clock had caught up with it would count again then, as if just read. The ones
 *  read while this page stands down are counted like the others (a page whose
 *  stand-down ends a little after another's reads that one's put-backs before
 *  its own is over, and stands down with it again), but begin no stand-down by
 *  themselves, `fresh`: what a peer writes and deletes in the last minute of a
 *  stand-down begins the next no sooner than a put-back made after it. */
function noteReturns(w: Keeping, returns: number, now: number): boolean {
  w.back = w.back.filter((at) => at <= now && now - at < CONTESTED_CALM_MS);
  const came = returns - w.seen;
  w.seen = returns;
  for (let i = 0; i < Math.min(came, CONTESTED_COUNT); i++) w.back.push(now);
  if (came > 0 && now >= w.until) w.fresh = true;
  return came > 0;
}

/** Forget a stand-down that is over: when it ended, or null (none is over at
 *  this look). At this page's first look past its end, whatever the page does
 *  at that look and whatever the game lacks then, as the put-backs counted are
 *  let go of (noteReturns): a page that is not ready reads its clock here too
 *  (it slept through the end, say, and waits out the lapse of its waking), and
 *  an end left in mind there would stand the page down again when its clock
 *  went back to before it, with nothing put back that did not last. */
function standOver(w: Keeping, now: number): number | null {
  if (w.until === 0 || now < w.until) return null;
  const over = w.until;
  w.until = 0;
  return over;
}

/** Since when this page has seen forged records in a game, by game: the tidy
 *  duty's turns run from there. */
const tidying = new Map<string, number>();
/** When the tidy duty last looked (at most every TICK_MS). */
let tidiedAt: number | null = null;

/**
 * 🔒 8b. Delete the forged records of the room's FAIR ONLY games (design §8.4
 * P7, PR 6c-4b-3a): a checkpoint or a transfer whose signature fails under the
 * key it claims (casinoDoc computedFairOnlyForged). Anyone can write one, each
 * costs every page that resolves the game a check, and enough of them in the
 * holder's way hold the game's answer off (computedFairOnlyAuth
 * MAX_FORGED_XFS), and the room's spending with it: deleted, the next
 * resolution goes on past them.
 * At once, in turn (tidyTurn: dutyRank('restore') among the signers of the
 * game's staked felts, STAGGER_MS a place, and a page with no felt there in
 * one of TIDY_OUTSIDER_TURNS turns after them, by its own rank: no long wait
 * for an outsider as the put-backs have, since two pages that delete the same
 * keys at once cost a few bytes and a game with no felt down must not wait;
 * the turns run from this page's first sight of forged records in the game,
 * until it sees none), then at every look
 * (TICK_MS), FORGED_DELETE_MAX a write: a resolution lists no more than it
 * walked past, so a flood goes a look's worth at a time. No stand-down: a peer
 * that keeps writing them is answered for as long as it does, a delete for
 * each write, since the room cannot spend while they stand. On an awake page
 * with the room's state in and its doc whole. Nothing is signed.
 */
function fairTidyDuty(pub: string, now: number): void {
  if (tidiedAt !== null && now >= tidiedAt && now - tidiedAt < TICK_MS) return;
  tidiedAt = now;
  if (casinoDocEpoch() !== clock.epoch) return;
  const games = computedFairOnlyForged();
  if (games.length === 0 && tidying.size === 0) return;
  const ready = roomStateIn(now) && tablesAwake(now) && casinoWhole();
  const listed = new Set<string>();
  for (const r of games) {
    const key = `${r.t}:${r.inc}`;
    listed.add(key);
    let at = tidying.get(key);
    // (Not ready, or a clock gone back: the turns start again.)
    if (at === undefined || at > now || !ready) tidying.set(key, at = now);
    if (!ready || now < at + tidyTurn(r, pub)) continue;
    deleteFairOnlyForged(r.t, r.inc);
  }
  for (const key of [...tidying.keys()]) if (!listed.has(key)) tidying.delete(key);
}

/** Since when this page has seen an ended game with records left, by game:
 *  the compaction's wait and turns run from there. */
const fairEndedAt = new Map<string, number>();
/** When the game compaction duty last looked (at most every TICK_MS). */
let fairCompactedAt: number | null = null;

/**
 * 🔒 9b. Compact the room's ended FAIR ONLY games (design §8.4 P6, PR
 * 6c-4b-3b): once a game's base is a checkpoint that ends it, and that
 * checkpoint stands by itself (casinoDoc computedFairOnlyEnded: it carries its
 * end order, its house's delegation and the transfers of its chain), what the
 * doc holds of the game beside it goes: the maps of its sessions, its other
 * checkpoints, its transfers under their own keys, its end order. The nets
 * stand on the end checkpoint, which the pages go on putting back
 * (fairKeepDuty), and a page that comes later reads the game from it alone.
 * COMPACT_MS after this page first saw the game ended with something left, in
 * one of TIDY_OUTSIDER_TURNS turns by its own rank (compactTurn: an ended game
 * counts no felt, so no page has a stake to go first by, and two pages that
 * delete the same keys at once cost a few bytes), then at every look,
 * COMPACT_DELETE_MAX keys a write. A record of the game that comes after (a
 * page that lagged puts back a checkpoint the room has moved on from, once; a
 * peer writes a session's map) starts the wait again and goes the same way.
 * On an awake page with the room's state in and its doc whole, and with no
 * check of the game waiting. Nothing is signed: the game's end is its
 * holder's to write (fairEndDuty), never compaction's.
 */
function fairCompactDuty(pub: string, now: number): void {
  if (fairCompactedAt !== null && now >= fairCompactedAt && now - fairCompactedAt < TICK_MS) return;
  fairCompactedAt = now;
  if (casinoDocEpoch() !== clock.epoch) return;
  const games = computedFairOnlyEnded();
  if (games.length === 0 && fairEndedAt.size === 0) return;
  const ready = roomStateIn(now) && tablesAwake(now) && casinoWhole();
  const listed = new Set<string>();
  for (const r of games) {
    const key = `${r.t}:${r.inc}`;
    listed.add(key);
    let at = fairEndedAt.get(key);
    // (Not ready, or a clock gone back: the wait starts again.)
    if (at === undefined || at > now || !ready) fairEndedAt.set(key, at = now);
    if (!ready || now < at + COMPACT_MS + compactTurn(r, pub)) continue;
    // (The last of it gone: what is written under the game's keys after this
    // waits its own COMPACT_MS, were it written before this page looks again.)
    if (compactFairOnly(r.t, r.inc) >= r.left) fairEndedAt.delete(key);
  }
  for (const key of [...fairEndedAt.keys()]) if (!listed.has(key)) fairEndedAt.delete(key);
}

/** This page's turn to compact an ended game: one of TIDY_OUTSIDER_TURNS,
 *  STAGGER_MS apart, which its own rank for the duty at the end's round picks. */
function compactTurn(r: FairOnlyEnded, pub: string): number {
  return (parseInt(dutyRank('restore', r.ctx, r.u, pub).slice(0, 2), 16) % TIDY_OUTSIDER_TURNS) * STAGGER_MS;
}

/** How many turns the pages with no felt at a game share for its tidying. */
export const TIDY_OUTSIDER_TURNS = 4;

/** This page's turn to delete a game's forged records: its place among the
 *  signers of the game's staked felts (STAGGER_MS a place, RECOVERY_PLACES at
 *  most), or for a page that is none of them one of TIDY_OUTSIDER_TURNS turns
 *  after them, which its own rank for the duty picks. */
function tidyTurn(r: FairOnlyForged, pub: string): number {
  const idx = placeOf('restore', r.ctx, r.u, r.pubs, pub, recoveryRanks);
  const places = Math.min(idx, RECOVERY_PLACES);
  if (idx < r.pubs.length) return places * STAGGER_MS;
  return (places + parseInt(dutyRank('restore', r.ctx, r.u, pub).slice(0, 2), 16) % TIDY_OUTSIDER_TURNS) * STAGGER_MS;
}

function keepStep(w: Keeping, r: FairOnlyRecovery, pub: string, now: number, over: number | null): void {
  // (A clock gone back leaves no stand-down longer than one.)
  if (w.until > now + KEEP_BACKOFF_MS) w.until = now + KEEP_BACKOFF_MS;
  if (r.missing === 0) {
    w.at = null;
    return;
  }
  if (w.at === null || w.at > now) w.at = now;
  // (The turns of a room that stood down start when it is over: every page's wait ran out meanwhile.)
  if (over !== null && w.at < over) w.at = over;
  if (standsDown(w, r, now)) return;
  if (now < w.at + turnOf('restore', r, r.u, pub)) return;
  if (w.wroteAt !== null && w.wroteAt <= now && now < w.wroteAt + JUNK_GAP_MS) return;
  if (putBackFairOnlyRecords(r.t, r.inc) > 0) w.wroteAt = now;
}

/** Whether this page puts nothing of the game back now: it stands down
 *  (KEEP_BACKOFF_MS), from now on when CONTESTED_COUNT put-backs of the game
 *  within CONTESTED_CALM_MS did not last, one of them at the least read while
 *  it did not stand down (the look that finds the game lacking again), or from
 *  before. One stand-down for all the page puts back of a game: its records,
 *  the table's switch and the table. */
function standsDown(w: Keeping, r: FairOnlyRecovery, now: number): boolean {
  if (now < w.until) return true;
  // (What was counted is let go of where a stand-down begins. None of it would
  // be counted past one as it is: a stand-down is longer than
  // CONTESTED_CALM_MS, and noteReturns lets go at every look.)
  if (w.fresh && w.back.length >= CONTESTED_COUNT) {
    w.until = now + KEEP_BACKOFF_MS;
    w.back = [];
    w.fresh = false;
    notifyCasinoView(r.t);
    return true;
  }
  return false;
}

/** The game's table, out of the room's layout (design §8.4 P5): put back, and
 *  the switch with it, OPEN_WAIT_MS on, in the turns of the records after
 *  that, with the room heard all the while (the game's end may be on its way:
 *  its authority takes a table out by ending the game), JUNK_GAP_MS after this
 *  page's last put-back of the game, and not while the room stands down. The
 *  wait is one disappearance's: the layout's key of the table changed
 *  (tableMoves), or the table was not out for the game at some count since this
 *  page last looked (tableOuts: it stood there, it played another game, an end
 *  order stood), between two looks of this page as well, and the wait starts
 *  again. */
function tableStep(w: Keeping, r: FairOnlyRecovery, pub: string, now: number, over: number | null): void {
  if (w.tableMoves !== r.tableMoves || w.tableOuts !== r.tableOuts) {
    w.tableMoves = r.tableMoves;
    w.tableOuts = r.tableOuts;
    w.tableAt = null;
  }
  if (!r.tableMissing) {
    w.tableAt = null;
    return;
  }
  if (w.tableAt === null || w.tableAt > now) w.tableAt = now;
  // (After a stand-down the turns start when it is over, as the records' do.)
  if (over !== null && w.tableAt + OPEN_WAIT_MS < over) w.tableAt = over - OPEN_WAIT_MS;
  if (standsDown(w, r, now)) return;
  if (now < w.tableAt + OPEN_WAIT_MS + turnOf('restore', r, r.u, pub) || !heardThrough(now - OPEN_WAIT_MS, now)) return;
  if (w.wroteAt !== null && w.wroteAt <= now && now < w.wroteAt + JUNK_GAP_MS) return;
  if (putBackFairOnlyTable(r.t, r.inc)) w.wroteAt = now;
}

function openStep(w: Keeping, r: FairOnlyRecovery, pub: string, now: number): void {
  // (Each disappearance has its own wait, and each session: a map another page
  // opened that a peer deleted before this page's next look was there and went,
  // and a base that opens another session has another map to wait for. A wait
  // that ran on through either would end out of its turn, beside the page whose
  // turn it is, and of two maps made at once the doc keeps one. The moves are
  // of the keys of all the game's sessions, casinoDoc sesMoves: the wait is
  // for the game's sessions at rest.)
  if (w.sid !== r.sid || w.sesMoves !== r.sesMoves) {
    w.sid = r.sid;
    w.sesMoves = r.sesMoves;
    w.missingAt = null;
  }
  if (!r.sessionMissing) {
    w.missingAt = null;
    return;
  }
  if (w.missingAt === null || w.missingAt > now) w.missingAt = now;
  if (now < w.missingAt + OPEN_WAIT_MS + turnOf('open', r, r.u, pub) || !heardThrough(now - OPEN_WAIT_MS, now)) return;
  // (The session this page waited for, as it read it at this look: the
  // put-back just made may have had a check made that names another base.)
  if (reopenFairOnlySession(r.t, r.inc, { sid: r.sid, sesMoves: r.sesMoves })) w.missingAt = null;
}

/** 🚩 Whether this page's restores of table `t`'s checkpoint keep being
 *  written over: CONTESTED_COUNT in a row, the last CONTESTED_CALM_MS ago at
 *  most. It goes on putting the head back all the same. 🔒 At a FAIR ONLY game:
 *  whether the put-backs of the game's records did not last, its own or
 *  another page's, and it has stood down from them (KEEP_BACKOFF_MS). */
export function computedContested(t: string, now = Date.now()): boolean {
  const inc = computedIncOf(t);
  if (inc === null) return false;
  const k = keeping.get(`${t}:${inc}`);
  if (k && now < k.until && k.until - now <= KEEP_BACKOFF_MS) return true;
  const w = recovering.get(`${t}:${inc}`);
  return !!w && w.overAt !== null && w.overwrites >= CONTESTED_COUNT && w.overAt <= now && now - w.overAt <= CONTESTED_CALM_MS;
}

/** What table `t`'s players take of the room a close has for them: how many
 *  there are (computedTablePids) and the bytes of their ids, against
 *  MAX_TABLE_PIDS players and (a FAIR ONLY game's closes only, S6 e)
 *  MAX_TABLE_PID_BYTES of ids. `taken` grows as a close freezes newcomers. */
interface PidRoom {
  has: ReadonlySet<string>;
  count: number;
  bytes: number;
  maxBytes: number;
}

/** The room table `t` has for players now, or null when this page counts none
 *  (it holds no base: computedRecoveryOn). */
function pidRoomOf(t: string, inc: string | null = computedIncOf(t)): PidRoom | null {
  if (!computedRecoveryOn()) return null;
  const has = computedTablePids(t, inc);
  return { has, count: has.size, bytes: computedTablePidBytes(t, inc), maxBytes: inc !== null && isFairOnlyInc(inc) ? MAX_TABLE_PID_BYTES : Infinity };
}

/** Whether pid `p` has a place at the table: it plays there, or the players
 *  and their ids' bytes would stay under the caps with it as one more. */
function pidFits(room: PidRoom, p: string): boolean {
  return room.has.has(p) || (room.count < MAX_TABLE_PIDS && room.bytes + utf8Length(p) <= room.maxBytes);
}

/** …and takes the place: a close freezing `p` counts it, newcomers after it
 *  fit what is left. False (and nothing taken) when it has none. */
function pidTaken(room: PidRoom, p: string): boolean {
  if (room.has.has(p)) return true;
  if (!pidFits(room, p)) return false;
  room.count += 1;
  room.bytes += utf8Length(p);
  return true;
}

/** Whether pid `me` would join table `t` (its game `inc`, the one played by
 *  default) as a newcomer it has no place for (MAX_TABLE_PIDS: computedTablePids;
 *  and at a FAIR ONLY game their ids' bytes, MAX_TABLE_PID_BYTES). */
function crowdedOut(t: string, me: string, inc: string | null = computedIncOf(t)): boolean {
  const room = pidRoomOf(t, inc);
  return room !== null && !pidFits(room, me);
}

// ── 🏠 The house ─────────────────────────────────────────────────────────────

/** The house key of this page's own node (its fingerprint's `house`:
 *  main.ts setLocalHouse), or null without one. */
let localHouse: string | null = null;
/** When the house duty last looked (at most every REPUT_MS). */
let houseDutyAt: number | null = null;

/** 🏠 The house key this page's own node answers with (ssf-p2p-node's
 *  fingerprint `house`), or null: main.ts, on every fingerprint read. A
 *  key not in base64url's 43 characters reads as none. */
export function setLocalHouse(pub: string | null): void {
  localHouse = typeof pub === 'string' && isPub(pub) ? pub : null;
}

/** 🔒 What this page's own node says its fold serves (its fingerprint's
 *  `house_fold`: main.ts setLocalHouseFold), or null for a node that says
 *  nothing of one, or no node. */
let localFold: HouseFold | null = null;

/** 🔒 What the fold of this page's own node serves (nodeFingerprint
 *  parseHouseFold), or null: main.ts, on every fingerprint read, beside the
 *  house key. A table moves to a FAIR ONLY game only where the node that will
 *  be its house says it runs them (nodeRunsFairOnly). */
export function setLocalHouseFold(fold: HouseFold | null): void {
  localFold = fold;
}

/** 🔒 Whether this page's own node says its house serves no FAIR ONLY game
 *  (main.ts setLocalFairOnlyStopped). */
let localFairOnlyStopped = false;
/** When fairOffDuty last looked (at most every TICK_MS). */
let offLookedAt: number | null = null;

/** 🔒 Whether this page's own node says its house serves no FAIR ONLY game
 *  (its fingerprint's `fair_only`, nodeFingerprint parseFairOnly): its switch
 *  off, by its owner's word in the SpacePhone's Network settings or by its
 *  environment, or something in the way (`unable`: a build without the fold,
 *  the fold turned off or stopped for good). main.ts, on every fingerprint
 *  read; false for a node that says nothing of the switch (older than it).
 *  Its house has then said its last word at the games it served (a step-down
 *  there, at the turn or as the fold stopped, or at the node's stop before a
 *  start that found it so), and a house that stepped down at a game's round
 *  never joins it again: this page ends the ones its key holds there
 *  (fairOffDuty). */
export function setLocalFairOnlyStopped(stopped: boolean): void {
  localFairOnlyStopped = stopped;
}

/** Whether this page's node says it runs FAIR ONLY games of this build's
 *  rules (design §8.1): its fold names both letters, `p` and `q`, and this
 *  build's rules version, and is not off. A node says so only while its house
 *  serves FAIR ONLY games: its switch on (as it starts, until its owner turns
 *  it off in the SpacePhone's Network settings, fairOnlySwitch.ts) and nothing
 *  in the way (the node's fair_only_switch.rs `advertise`); otherwise it folds
 *  `r` and `d` alone, in shadow, and nothing is offered. */
function nodeRunsFairOnly(): boolean {
  const f = localFold;
  return f !== null && f.off !== true && f.letters.includes('p') && f.letters.includes('q') && f.rv.includes(FAIR_ONLY_RV);
}

/**
 * 10. The house's room records: every REPUT_MS, on an awake page with its
 * doc whole, each page puts back what it counted of them that the doc lost
 * (casinoDoc putBackHouseRecords: the delegations, each table's newest Fair
 * setting), so a peer's delete can't take the house away; and the page of
 * the room's deed holder (holdsDeed) delegates its own node's house key
 * (`hk:<house>`, computedHouse) while the doc doesn't hold that delegation
 * as it signed it. That node is the house from then on: it commits to a
 * seed for each round of the room's house tables set Fair (house.rs), and a
 * close names it (closeDuty). A deed holder with no node of its own (a
 * browser alone) delegates nothing, and its tables play Friendly.
 */
function houseDuty(now: number): void {
  if (houseDutyAt !== null && now >= houseDutyAt && now - houseDutyAt < REPUT_MS) return;
  houseDutyAt = now;
  if (!tablesAwake(now) || !casinoWhole()) return;
  putBackHouseRecords(now);
  // (Held, or its check waiting: it is read again REPUT_MS on.)
  if (localHouse === null || !holdsDeed() || delegationHeld(localHouse) !== false) return;
  const body = { v: 1 as const, h: localHouse, k: getIdentityPub() };
  writeDelegation({ ...body, g: signIdentity(roomSignBytes('hkey', casinoRoomId(), '', body)) });
}

/** What setComputedFairness did: 'ok', or 'owner' from a page that isn't
 *  the deed holder's, or 'reconnecting' on a doc not whole. */
export type ComputedFairnessResult = 'ok' | 'owner' | 'reconnecting';

/**
 * 🏠 The deed holder sets house table `t` Fair (the house adds its seed while
 * it is online) or Friendly (seeds from the players only): its signed
 * setting (`hf:<t>`, computedHouse), ordered past the newest one this page
 * has seen. The house reads it (it steps down from a table set Friendly,
 * and joins one set Fair again); the fold never does. The ⚙ card's FAIRNESS.
 */
export function setComputedFairness(t: string, mode: 'fair' | 'friendly', now = Date.now()): ComputedFairnessResult {
  if (!holdsDeed()) return 'owner';
  if (!casinoWhole(t)) return 'reconnecting';
  const body = { v: 1 as const, m: mode === 'friendly' ? 1 as const : 0 as const, s: Math.max(Math.floor(now), fairSettingSeq(t) + 1), k: getIdentityPub() };
  writeFairSetting(t, { ...body, g: signIdentity(roomSignBytes('hfair', casinoRoomId(), t, body)) });
  return 'ok';
}

/** What the ⚙ card and the plaque show of the house at table t (null at a
 *  table PR 2–4 opened, which no house plays): whether the room has a house
 *  at all (`setUp`: a delegation this page counted), whether it is heard now
 *  (`online`), the owner's setting (`fairness`), whether this page may set
 *  it (`canSet`: the deed holder's), whether the open round is a Fair one
 *  (`openFair`: its close names a house commitment; before the close, one
 *  must name the commitment the last round carried, or will name a house
 *  join of this round), and what a Fair round closed and undecided waits on
 *  (`waiting`): 'house' once every bettor's seed is in, 'offline' when no
 *  house is heard (nobody can reveal its seed: an abandon will void the
 *  round, and the next one runs Friendly); null otherwise. */
export interface ComputedHouseState {
  setUp: boolean;
  online: boolean;
  fairness: 'fair' | 'friendly';
  canSet: boolean;
  openFair: boolean;
  waiting: 'house' | 'offline' | null;
}

export function computedHouseState(t: string, now = Date.now()): ComputedHouseState | null {
  const inc = computedIncOf(t);
  // (🔒 A FAIR ONLY game has its own house and no setting to run without it:
  // computedFairOnlyView.)
  if (inc === null || !houseRules(inc) || isFairOnlyInc(inc)) return null;
  const res = computedFoldOf(t);
  const tip = res?.tip ?? null;
  const online = houseOnline(now);
  const openFair = tip ? tip.closeRec.h !== undefined : res !== null && (res.required !== null || res.joins.length > 0);
  const waiting = !tip || tip.closeRec.h === undefined ? null
    : !online ? 'offline'
      : tip.revealed.length === tip.present.length ? 'house' : null;
  return { setUp: houseSetUp(), online, fairness: readFairSetting(t), canSet: holdsDeed(), openFair, waiting };
}

/** 🔒 What the ⚙ card, the plaque and the felt show of the FAIR ONLY game
 *  table t plays (design §8.3 "Display at p/q", §8.4 "The paused felt"; PR
 *  6c-4c). Display only: nothing counts by it.
 *  - `game`: the game its name is of (`p` roulette, `q` craps).
 *  - `newer`: the game's rules are a version this build does not know, and
 *    nothing of it counts here (UPDATE TO PLAY THIS TABLE).
 *  - `checking`: a check of the game's records waits, so the rest can change.
 *  - `holder`, `holderPid`: the key that holds the game (the chain's last)
 *    and the player this page pinned to it; `mine` when it is this page's.
 *  - `deedPid`: set when the deed names another holder than the game's: the
 *    player the room names its owner (null: none).
 *  - `ended`: the game has ended (its base ends it) and the switch still
 *    names it.
 *  - `waits`: why no round closes now (closePaused): 'ending' an end order
 *    stands; 'house' the house whose commitment the close would name is not
 *    heard and no other house of the game is, or no house has joined;
 *    'full' the session, or the room's games together, hold all they may
 *    until the house trims. Null: rounds close.
 *  - `waiting`: what a round closed and undecided waits on, as at a house
 *    table (ComputedHouseState): 'house' once every bettor's seed is in,
 *    'offline' when its house is not heard (an abandon will void it). Null
 *    once the house's reveal is in and only a bettor's seed is missing.
 *  - `heard`: the house the round at hand depends on is one this page can
 *    tell and has heard lately: the one whose commitment the next close
 *    would name, or the closed round's close names. Not the same as rounds
 *    closing: a close goes ahead on a commitment whose house the page cannot
 *    tell (a hand-over moved the game from its holder), to be voided.
 *  - `round`, `o`: the round the checkpoint the page counts from is at, and
 *    that round's outcome as the checkpoint signs it (a pocket, or the dice;
 *    null: it carries none).
 *  - `moved`: the table's game moved during this visit to the game shown
 *    (casinoDoc computedGameMovedOf).
 *  - `checkpoint`: how the house's checkpoint the page counts from stands
 *    against what this page had folded of the session it closed (set once
 *    this page saw the session move on to it; display only, the signed
 *    record is the evidence): `covered` as at any table ('unseen' this page
 *    had not seen its round decided and cannot check it, 'split' it names
 *    another close for that round, 'same'); and for 'same', `chips` by how
 *    many its nets differ, `carry` at craps whether the table it hands on
 *    differs, and `counted` the outcome this page counted when the
 *    checkpoint signs another under the same decider (null: the same, or
 *    nothing to compare; a round the house decided by a record this page
 *    did not count by is shown as the house signs it).
 *  `checking` is true while the resolution or the game's fold still has
 *  records to check (no chip of the game is spent meanwhile).
 *  Null at a table that plays no FAIR ONLY game, and for a name the switch
 *  carries that no game stands behind (never opened, or not yet here). */
export interface ComputedFairOnlyView {
  inc: string;
  game: GameName;
  newer: boolean;
  checking: boolean;
  holder: string | null;
  holderPid: string | null;
  mine: boolean;
  deedPid?: string | null;
  ended: boolean;
  waits: 'ending' | 'house' | 'full' | null;
  waiting: 'house' | 'offline' | null;
  heard: boolean;
  round: number;
  o: number | [number, number] | null;
  moved: boolean;
  checkpoint?: { covered: 'unseen' | 'split' | 'same'; chips: number; carry: boolean; counted: number | [number, number] | null };
}

/** 🔒 A game's checkpoint against what this page had folded (the view's
 *  `checkpoint`): only of the checkpoint the fold now counts from, and only
 *  on a page that saw the session move on to it (or, of the checkpoint that
 *  ended the game, that played the game until then). Reads, creates nothing. */
function fairOnlyCheckpointOf(t: string, inc: string, ck: Parameters<typeof nextSid3>[1] & { d?: string; o?: number | [number, number] }): ComputedFairOnlyView['checkpoint'] {
  const d = fairTables.get(`${t}:${inc}`)?.cpDiff ?? endedDiffs.get(`${t}:${inc}`);
  const base = computedFoldOf(t, inc)?.base;
  // (Of the checkpoint the view shows, and no other: the fold can be one
  // checkpoint behind the resolution, at the same round even (a sweep), and
  // what was compared with that one says nothing of this one.)
  if (!d || !base || base.u === 0 || d.sid !== base.sid || nextSid3({ room: casinoRoomId(), t, inc }, ck) !== base.sid) return undefined;
  const same = d.covered === 'same';
  const signs = same && d.own !== null && d.own.o !== null && ck.o !== undefined && ck.d === d.own.d && String(ck.o) !== String(d.own.o);
  // (The checkpoint that ends a game hands no table on: the bets that rode are
  // released, which is no disagreement.)
  return { covered: d.covered, chips: same ? d.nets : 0, carry: same && d.carry && !base.ended, counted: signs ? d.own!.o : null };
}

export function computedFairOnlyView(t: string, now = Date.now()): ComputedFairOnlyView | null {
  const inc = computedIncOf(t);
  if (inc === null || !isFairOnlyInc(inc)) return null;
  lookAtClock(now);
  const resolved = computedResolutionOf(t, inc);
  // (A name the switch carries with no game behind it: nothing opened it, or
  // nothing of it has reached this page. The table is owner-run meanwhile and
  // its card keeps the owner's rows. A game still being checked, or one whose
  // rules this build does not know, is shown.)
  if (!resolved || (resolved.base === null && !resolved.pending && !resolved.newer)) return null;
  const holder = resolved.holder ?? null;
  const deed = computedDeedHolder();
  const view: ComputedFairOnlyView = {
    inc,
    game: gameOfInc(inc),
    newer: resolved.newer,
    checking: resolved.pending || (computedFoldOf(t, inc)?.pending ?? false),
    holder,
    holderPid: holder === null ? null : computedPlayerOfKey(holder) ?? null,
    mine: holder !== null && holder === getIdentityPub(),
    ended: resolved.base !== null && !resolved.live,
    waits: null,
    waiting: null,
    heard: false,
    round: resolved.base?.ck.u ?? 0,
    o: resolved.base?.ck.o ?? null,
    moved: computedGameMovedOf(t)?.to === inc,
  };
  // (A key still to show up names nobody yet: no line for it.)
  if (holder !== null && deed.key !== undefined && deed.key !== holder) view.deedPid = deed.pid;
  const against = (): void => {
    const cp = resolved.base ? fairOnlyCheckpointOf(t, inc, resolved.base.ck) : undefined;
    if (cp) view.checkpoint = cp;
  };
  if (!resolved.live) {
    against();
    return view;
  }
  const at = tableOf(t);
  against();
  if (!at) return view;
  const { st, res } = at;
  const tip = res.tip;
  const h = tip ? tip.closeRec.h : res.required ?? res.joins[0]?.rec.c;
  const house = h === undefined ? undefined : computedCommitHouse(st.t, st.inc, h);
  view.heard = house !== undefined && houseHeardFrom(house, now);
  if (tip) {
    // (The house's reveal is in and waits on a bettor's seed it counted: the
    // round needs nothing more of the house, heard or not; abandonWait.)
    if (h !== undefined && tip.houseWaits === undefined) {
      view.waiting = houseAway(st, h, now) ? 'offline' : tip.revealed.length === tip.present.length ? 'house' : null;
    }
    return view;
  }
  if (resolved.fin !== null) view.waits = 'ending';
  else if (fairClosePaused(res.keptBytes - res.feltBytes, computedFairOnlyBytes(), res.open - res.base.u, false)) view.waits = 'full';
  else if (h === undefined || (houseAway(st, h, now) && !computedStandInHeard(st.t, st.inc, h, now))) view.waits = 'house';
  return view;
}

/** The final checkpoint of the page-signed incarnation `at` runs, as this page
 *  signs one to end it (the house's switch-off, a migration, the opening of a
 *  FAIR ONLY game over it): at the last round its fold decided, or its base's,
 *  with the fold's nets, which count on. Noted as an end this page wrote
 *  (endedByMe). */
function finalOf(at: { st: TableState; res: FoldResult }): Checkpoint {
  const { st, res } = at;
  const D = lastDecided(res);
  const u = D ? D.r : Math.max(1, res.base.u);
  const l = D ? D.close : res.base.l ?? NO_CLOSE;
  const cp: Checkpoint = signed(st.ctx, 'sum', { v: 1 as const, b: res.base.sid, u, l, n: netsOf(res), e: 1 as const, k: getIdentityPub() });
  endedByMe.add(nextSid(st.ctx, cp));
  return cp;
}

/**
 * 🏠 Move a table PR 2–4 opened (a `c` or `k` name: no house plays it) onto
 * a house table, once the room has a house (casinoDoc houseSetUp) and the
 * table is quiet: betting with no chip held (nothing on any felt, nothing
 * riding), no close in, the last result shown. In ONE transaction the old
 * incarnation ends as a switch-off ends it (its final checkpoint: its nets
 * count on, finalizeComputed) and the house table opens under the name
 * every page computes alike (computedIncFor: `r` or `d`). The house's
 * choice of owner-run play is untouched (the table stays computed). The
 * driving page's, with the automatic switch-on (autoSwitchComputed). True
 * when it moved the table. Like every entry that serves a table, it looks at
 * the page's clock first (`now`), once it gets as far as the table: serving
 * the state again after a game takes the time from it (tableOf).
 */
function migrateComputed(t: string, game: GameName, now: number): boolean {
  const inc = computedIncOf(t);
  if (inc === null || houseRules(inc) || gameOfInc(inc) !== game || !houseSetUp() || switchGate(t, now)) return false;
  lookAtClock(now);
  const at = tableOf(t, game);
  if (!at) return false;
  const { st, res } = at;
  if (res.tip || res.held.size > 0 || res.openCloses.some((c) => c.state !== 'invalid')) return false;
  const e = viewOf(st, res, now);
  if (e.view.phase !== 'betting' || e.holding !== null) return false;
  const cp = finalOf(at);
  return transactCasino(() => {
    if (!finalizeComputed(t, st.inc, cp)) return false;
    // 🏛️ D2: vouch for the end before the house table opens (F4 put-back).
    attestEnd(st.ctx, t, st.inc, res, cp, st.attested, now, playedTo(st, res));
    writeComputedOn(t, computedIncFor(t, game));
    return true;
  });
}

/** Whether compaction has an ended incarnation to finalise (computedEndedIncs:
 *  its sessions still in the doc), the room's tables or none: a removed
 *  table's is, after the room's last table goes; or one still to end, its
 *  table out of the room at this page's last tick (awayDuty), compacted
 *  after. World marks its frames as running tables while there is one
 *  (croupier noteTablesRunning), as it does while the room has a table: a
 *  page that stops marking them reads as asleep a lapse later (tablesAwake),
 *  for good, and both duties wait for an awake page. Only asked in a room
 *  with no table (World's frame), and never throws out of it (a throw is the
 *  computed tick's to tell: it reads the same). */
export function computedCompactionPending(): boolean {
  try {
    return away.size > 0 || computedEndedIncs().length > 0;
  } catch {
    return false;
  }
}

/** 🔒 Whether a FAIR ONLY game has work owed that no table of the room
 *  carries: something of it for the put-back duty to look at (casinoDoc
 *  computedFairOnlyChecking: a game the doc lacks a record, the switch, the
 *  table or the session's map of stays there until it is whole, through a
 *  stand-down too, whose end the page must be awake at), or a live game this
 *  page has something at stake in (serveLeftGames: its seed to reveal, its
 *  close, its abandon, what it puts back), or a game this page holds with an
 *  end order standing (fairEndDuty: its end), or a game with forged records to
 *  delete (fairTidyDuty). All are an awake page's, and with
 *  the room's last table out World would mark no frame: the page would read as
 *  asleep a lapse on, and for good. (Without this term the table went back by
 *  the first page in turn alone, OPEN_WAIT_MS on and a second before the
 *  lapse: no later turn came, no page without a felt wrote, nothing ran after
 *  a stand-down, and no round in flight was served past the lapse.) Only asked
 *  in a room with no table (tableFrame), and never throws out of World's
 *  frame. What it costs with no game tracked is a set's size, twice. */
export function computedFairOnlyPending(): boolean {
  try {
    if (computedFairOnlyChecking() > 0) return true;
    // (A game this key holds whose end order stands: its end is this page's
    // to write once its round is decided, fairEndDuty, a felt of its player
    // in the round or none, and with its table taken out of the room there
    // may be no other table to keep the page awake for it.)
    if (computedGamesEnding(getIdentityPub()).length > 0) return true;
    // (A game with forged records to delete, fairTidyDuty: past
    // MAX_FORGED_XFS of them its answer waits until they are gone, and the
    // casino's spending with it, computedSettled.)
    if (computedFairOnlyForged().length > 0) return true;
    // (An ended game with records left to compact, fairCompactDuty.)
    if (computedFairOnlyEnded().length > 0) return true;
    if (fairTables.size === 0) return false;
    const me = getPlayerId();
    for (const st of fairTables.values()) {
      if (computedResolutionOf(st.t, st.inc)?.live === true && !nothingAtStake(st, me)) return true;
    }
    return false;
  } catch {
    return false;
  }
}

/** Whether a frame of this page is one that runs tables, which World marks
 *  (croupier noteTablesRunning: a page that stops marking reads as asleep a
 *  lapse later, tablesAwake, and every duty here is an awake page's): the room
 *  has a table (`tables` of them), or work waits that no table carries: an
 *  ended incarnation to compact or one to end (computedCompactionPending), a
 *  recovery owed (casinoDoc computedRecoveryPending), a FAIR ONLY game's
 *  put-backs or its round in flight (computedFairOnlyPending). One place for
 *  World's frame and the specs' (computedPageKit frame, computedSim), so a
 *  spec's page sleeps where the app's does. */
export function tableFrame(tables: number): boolean {
  return tables > 0 || computedCompactionPending() || computedRecoveryPending() || computedFairOnlyPending();
}

// ── 🔀 The switch ────────────────────────────────────────────────────────────

/** 🧪 The dev flag as a spec sets it (null: read the page's own). */
let enabledForTests: boolean | null = null;

/** 🧪 Set the dev flag for a spec (null: the page's own again). */
export function setComputedTablesEnabledForTests(on: boolean | null): void {
  enabledForTests = on;
}

/** The dev flag as this page's address or storage sets it: `?computed=1`
 *  or `localStorage['ssf-dev-computed'] = '1'` on, `0` off (the address
 *  first), null where neither says (or a spec's setting). */
function devFlag(): boolean | null {
  if (enabledForTests !== null) return enabledForTests;
  try {
    const search = typeof window !== 'undefined' ? window.location?.search : undefined;
    const v = typeof search === 'string' ? new URLSearchParams(search).get('computed') : null;
    if (v === '0' || v === '1') return v === '1';
  } catch {
    /* no address to read */
  }
  try {
    const v = typeof localStorage !== 'undefined' ? localStorage.getItem('ssf-dev-computed') : null;
    if (v === '0' || v === '1') return v === '1';
  } catch {
    /* storage blocked: no flag there */
  }
  return null;
}

/** The dev flag: may this page's house switch a table to computed, and
 *  does its driving page switch the room's tables on by itself
 *  (autoSwitchComputed)? On unless turned off (devFlag: `0`). It gates only
 *  who may switch: a table switched already runs on every page of this
 *  build, flag or not. In a venture room the ⚙ card offers the way on only
 *  with the flag turned on by hand (computedSwitchState). */
export function computedTablesEnabled(): boolean {
  return devFlag() ?? true;
}

/** How often the driving page tries a table's switch by itself, at most. */
const AUTO_SWITCH_MS = 1_000;
const autoTriedAt = new Map<string, number>();

/**
 * 🔀 Tables run computed by default: the house's driving page (world
 * updateCroupier) switches each owner-run roulette and craps table on by
 * itself, as the ⚙ card's RUN WITHOUT THE OWNER would, once the switch may
 * go (switchComputedOn's own refusals: a round under way, a point on or a
 * come bet on a number, an earlier build driving the room, a page asleep or
 * not whole, a computed incarnation's switch taken away). Not with the dev
 * flag off, not at a table the house switched back (ownerRunChosen), and
 * not while a settled round's result shows: the switch goes where the
 * robot would open the next window (its deadline passed), so the wheel's
 * ball lands and the dice stop on every page first. At craps nor over a
 * window's bets or a don't come bet on its number (crapsBetsWait). At most
 * every AUTO_SWITCH_MS a table. True when it switched the table on. A table
 * already computed under a name PR 2–4 gave it, it moves onto a house table
 * once the room has a house (migrateComputed).
 */
export function autoSwitchComputed(t: string, game: GameName, now = Date.now()): boolean {
  if (!computedTablesEnabled() || ownerRunChosen(t)) return false;
  if (!isComputedTable(t) && resultShowing(t, game, now)) return false;
  const at = autoTriedAt.get(t);
  if (at !== undefined && now >= at && now - at < AUTO_SWITCH_MS) return false;
  autoTriedAt.set(t, now);
  if (isComputedTable(t)) return migrateComputed(t, game, now);
  if (game === 'craps' && crapsBetsWait(t)) return false;
  return switchComputedOn(t, game, now) === 'ok';
}

/** At craps, bets the automatic switch leaves up where the house's own
 *  press (after its warning) would hand them back, nobody having chosen
 *  it: a window's once any is down (the roll goes on: the switch comes at
 *  a show's end, as at roulette), and a don't come bet on its number,
 *  which stands in its player's favour (the switch waits for it to win or
 *  lose). */
function crapsBetsWait(t: string): boolean {
  const lists = Object.values(readAllCrapsBets(t));
  if (readCrapsTableState(t)?.phase === 'betting' && lists.length > 0) return true;
  return lists.some((bets) => bets.some((b) => b.type === 'dontcome' && b.pick !== undefined));
}

/** Whether owner-run table t shows a settled round's result still: until
 *  the deadline the robot opens the next window at (croupier
 *  tickAutoCroupier, crapsCroupier tickAutoStickman: the robot arms it on
 *  this page's clock first, timerOnThisClock). */
function resultShowing(t: string, game: GameName, now: number): boolean {
  const s = game === 'craps' ? readCrapsTableState(t) : readTableState(t);
  return s?.phase === 'settled' && !(s.phaseDeadline != null && now >= s.phaseDeadline);
}

/** Why the house's switch can't go now: this page asleep or waiting out a
 *  wake ('asleep'), its doc holding part of an update or signatures to check
 *  ('reconnecting'), a round under way ('busy'), an earlier build driving
 *  the room's tables ('old-build'), the table's records another game's
 *  ('craps': the other game's state up under its id, or a computed name for
 *  the other game), or at craps contract bets on the felt ('contract': a
 *  point on or a come bet on a number, before a switch-on; riding, before a
 *  switch-off, which a second press makes anyway). */
export type ComputedSwitchRefusal = 'asleep' | 'reconnecting' | 'busy' | 'old-build' | 'craps' | 'contract';
export type ComputedSwitchResult = 'ok' | ComputedSwitchRefusal;

const SWITCH_RECONNECTING = 'RECONNECTING — TRY AGAIN IN A MOMENT';

/** What the ⚙ card says of a refused switch-on. */
export const SWITCH_ON_REFUSED: Readonly<Record<ComputedSwitchRefusal, string>> = {
  asleep: SWITCH_RECONNECTING,
  reconnecting: SWITCH_RECONNECTING,
  busy: 'FINISH THIS ROUND FIRST',
  'old-build': "AN OLDER VERSION OF THE GAME RUNS THIS ROOM'S TABLES — UPDATE IT FIRST",
  craps: 'ONLY A ROULETTE TABLE CAN RUN WITHOUT THE OWNER',
  contract: 'WAIT FOR A COME-OUT WITH NO COME BETS ON A NUMBER',
};

/** …and of a refused switch-off (a round under way: its spin first). */
export const SWITCH_OFF_REFUSED: Readonly<Record<ComputedSwitchRefusal, string>> = {
  ...SWITCH_ON_REFUSED,
  busy: 'WAIT FOR THE SPIN TO FINISH',
  contract: 'PASS LINE AND COME BETS STILL RIDE — PRESS AGAIN TO HAND THEM BACK AND SWITCH',
};

/** …at a craps table: a roll, not a round or a spin. */
export const CRAPS_SWITCH_ON_REFUSED: Readonly<Record<ComputedSwitchRefusal, string>> = {
  ...SWITCH_ON_REFUSED,
  busy: 'FINISH THIS ROLL FIRST',
  craps: "THIS TABLE'S RECORDS ARE ANOTHER GAME'S",
};
export const CRAPS_SWITCH_OFF_REFUSED: Readonly<Record<ComputedSwitchRefusal, string>> = {
  ...SWITCH_OFF_REFUSED,
  busy: 'WAIT FOR THE ROLL TO FINISH',
  craps: "THIS TABLE'S RECORDS ARE ANOTHER GAME'S",
};

/** What the ⚙ card says before a switch-on: the room's default is Fair, and
 *  a computed table isn't. */
export const SWITCH_ON_CONFIRM = 'THIS TABLE WILL RUN FRIENDLY: SEEDS FROM THE PLAYERS ONLY';
/** …and at craps beside it: the switch takes every bet down. */
export const CRAPS_SWITCH_ON_CONFIRM = 'BETS ON THE FELT GO BACK TO THEIR PLAYERS';

/** Whether this page may switch anything now: awake, its doc whole, every
 *  computed table's signatures checked (as a spend waits: computedSettled). */
function switchGate(t: string, now: number): ComputedSwitchRefusal | null {
  if (!tablesAwake(now)) return 'asleep';
  if (!casinoWhole(t) || !computedSettled()) return 'reconnecting';
  // 🩹 (Nor while a peer's rewind or jump stands, in its restore's wait: an
  // end, or a migration's, would make the forged checkpoint final, as a
  // trim would, and nothing restores an end.)
  if (computedRestorePending(t)) return 'reconnecting';
  return null;
}

/** Why owner-run table t can't be switched on now, or null. Quiet at
 *  roulette: no round up, or one settled, or one betting with no list on it
 *  (a SPIN pressed is a closing round: never quiet). At craps: no roll up,
 *  or one betting or settled on a come-out ('busy' for a roll closing, its
 *  settle in flight; 'contract' for a point on, unless no felt has a bet),
 *  with no come bet on a number on any felt; the bets on it go back. Not
 *  where the table's records are the other game's, nor while a build older
 *  than the game's least drives the room's tables, nor while a computed
 *  incarnation of the table is live with its switch taken away
 *  ('reconnecting': it comes back). */
function onRefusal(t: string, game: GameName, now: number): ComputedSwitchRefusal | null {
  if (game === 'roulette' ? readCrapsTableState(t) !== null : readTableState(t) !== null) return 'craps';
  const inc = computedIncOf(t);
  if (inc !== null && isComputedTable(t) && gameOfInc(inc) !== game) return 'craps';
  const gate = switchGate(t, now);
  if (gate) return gate;
  // (A computed incarnation still live whose switch a peer took away: a
  // page that ran it puts it back by its next frame, putSwitchBack. A
  // switch-on now would end that incarnation, its open round void.)
  if (computedSwitchLost(t)) return 'reconnecting';
  if (leaseIsOldBuild(now, COMPUTED_MIN_BUILD[game])) return 'old-build';
  if (game === 'craps') {
    const c = readCrapsTableState(t);
    if (c?.phase === 'closing') return 'busy';
    const lists = Object.values(readAllCrapsBets(t));
    // (A point on with nothing on the felt holds nothing back: the computed
    // table starts on a come-out.)
    if (c && c.point !== null && lists.length > 0) return 'contract';
    return lists.some((bets) => bets.some((b) => b.type === 'come' && b.pick !== undefined)) ? 'contract' : null;
  }
  const s = readTableState(t);
  const quiet = s === null || s.phase === 'settled' || (s.phase === 'betting' && Object.keys(readAllBets(t, s.round)).length === 0);
  return quiet ? null : 'busy';
}

/** Whether a craps state's riding bets hold a contract bet: a pass with a
 *  point on, or a come bet on a number. */
function contractRides(carry: CrapsCarry): boolean {
  for (const pid of Object.keys(carry.w)) {
    for (const b of own(carry.w, pid)) {
      if ((b.type === 'pass' && carry.p !== 0) || (b.type === 'come' && b.pick !== undefined)) return true;
    }
  }
  return false;
}

/** Why computed table t can't be switched off now, or null: not while a
 *  close of the open round is in (its seeds would go out for nothing), nor
 *  while a forfeit's result waits: the view reads closing for both (the tip,
 *  or the hold before the result's show). A close of the open round that
 *  checks out is the tip, or decided (then the round is no longer open);
 *  one still being checked leaves the table unsettled (the gate); one that
 *  reads invalid is junk, which holds nothing back. A switch whose
 *  incarnation a whole, checked doc holds nothing of (no session, no
 *  checkpoint: tableOf finds no count) has no round under way either: no
 *  build writes one so (the switch-on writes its first session with it, in
 *  one update, and a doc holding part of one isn't whole), so it is a peer's
 *  forgery, and it goes. Waiting for a session that never comes would leave
 *  the table with nobody to run it, the robot standing down for good. */
function offRefusal(t: string, now: number, again = false): ComputedSwitchRefusal | null {
  const gate = switchGate(t, now);
  if (gate) return gate;
  // (🔒 The incarnation the switch names, not a game the table plays: a game
  // is ended by its authority.)
  const at = ordinaryTableOf(t);
  if (!at) return null;
  const e = viewOf(at.st, at.res, now);
  if (e.holding !== null) return 'busy';
  if (at.st.game !== 'craps') return null;
  // At craps: during the wait for the throw while the holder's page can
  // still close the roll at its fling (their latest version on it has chips
  // and isn't a goodbye), so a press from a page whose link lags doesn't
  // finalise without a roll other pages already show. Once the wait is over,
  // or with the holder gone, it goes, so a table a gone shooter holds is
  // still freed. Then contract bets riding warn first: the second press
  // hands them back with the rest.
  const view = e.view as ComputedCrapsState;
  if (view.phase === 'closing' && view.phaseDeadline !== undefined && (view.shooterSlip === 'here' || view.shooterSlip === 'away')) {
    return 'busy';
  }
  return !again && contractRides(at.res.carry as CrapsCarry) ? 'contract' : null;
}

/**
 * 🔀 The house switches roulette table `t` to computed (the ⚙ card, after
 * its confirmation): in ONE transaction, the owner-run incarnation ends as a
 * removal ends it (refundAndClear: its lists stop holding, what an earlier
 * build's took is refunded, its book counts on; the house's settings for the
 * table stay, hidden while it is computed, for when it is owner-run again:
 * keepConfig), and the computed one starts under a name every page computes
 * alike (computedIncFor: two of the house's pages pressing at once open one
 * table), with its first session. Refused while the owner-run table has a
 * round under way, while an earlier build drives the room's tables (it would
 * go on opening owner-run rounds on this one), and on a page asleep or not
 * whole. At craps also while a point is on or a come bet sits on a number
 * (contract bets: they can't come down), and the bets on the felt go back to
 * their players, as a take-down would; its name is a craps one (`k…`), so
 * every page plays it as craps. 'ok' for a table that is computed already.
 * It clears the house's choice of owner-run play (ownerRunChosen).
 */
export function switchComputedOn(t: string, game: GameName = 'roulette', now = Date.now()): ComputedSwitchResult {
  lookAtClock(now);
  const refused = onRefusal(t, game, now);
  if (refused) return refused;
  if (isComputedTable(t)) return 'ok';
  transactCasino(() => {
    refundAndClear(t, 'local', { keepConfig: true });
    writeComputedOn(t, computedIncFor(t, game));
    writeOwnerRunChosen(t, false);
  });
  return 'ok';
}

/**
 * 🔀 The house switches computed table `t` back to owner-run: in ONE
 * transaction, the incarnation's final checkpoint (it ended; its nets the
 * fold's, which go on counting), every session map of it gone, its `gone:`
 * mark (finalizeComputed), and the switch. Open felts stop holding (their
 * chips are back), and the robot opens the table's next round on a fresh
 * owner-run incarnation (tableIncFor counts the new mark). Refused while a
 * round is under way (a close in, or a result still to show), and on a page
 * asleep or not whole. 'ok' for a table that isn't computed. A switch whose
 * incarnation the doc holds nothing of (a peer's forgery) only goes, marked
 * ended. At craps (offRefusal) not during the wait for the throw while the
 * holder can still throw; and while contract bets ride, only on the second
 * press (`again`): every riding bet goes back, the final checkpoint carrying
 * none of them. It marks the house's choice (ownerRunChosen), so the driving
 * page doesn't switch the table on again by itself (autoSwitchComputed).
 */
export function switchComputedOff(t: string, now = Date.now(), again = false): ComputedSwitchResult {
  lookAtClock(now);
  if (!isComputedTable(t)) return 'ok';
  const refused = offRefusal(t, now, again);
  if (refused) return refused;
  const at = ordinaryTableOf(t);
  if (!at) {
    // (Nothing of it to finalise: the switch goes, its incarnation marked
    // ended, so a session of it turning up later is compacted as a removed
    // table's is, its nets counted, nothing held.)
    transactCasino(() => {
      writeComputedOff(t);
      writeOwnerRunChosen(t, true);
    });
    return 'ok';
  }
  const { st, res } = at;
  const cp = finalOf(at);
  const done = transactCasino(() => {
    if (!finalizeComputed(t, st.inc, cp)) return false;
    // 🏛️ D2: vouch for the end before the table goes owner-run (F4 put-back).
    attestEnd(st.ctx, t, st.inc, res, cp, st.attested, now, playedTo(st, res));
    writeComputedOff(t);
    writeOwnerRunChosen(t, true);
    return true;
  });
  return done ? 'ok' : 'reconnecting';
}

// ── 🔒 Opening a FAIR ONLY game ──────────────────────────────────────────────

/** Why this page is offered no FAIR ONLY table at all (design §8.1): it does
 *  not hold the room's deed ('owner'), computed tables are turned off on it
 *  ('off': the dev flag), the room does not hold its own node's house key as
 *  this page delegated it ('no-house': no node, as on a Mac, or the delegation
 *  not written or not checked yet; the design's houseSetUp, asked of the house
 *  the game's root will name), or that node does not say it runs FAIR ONLY
 *  games ('no-engine': nodeRunsFairOnly). */
export type FairOnlyOfferRefusal = 'owner' | 'off' | 'no-house' | 'no-engine';

/** Why FAIR ONLY is not offered on this page, or, where it is, the delegation
 *  of this page's node's house that the offer stands on: the one the root of a
 *  game opened on it names (switchFairOnlyOn). */
function fairOnlyOffer(): FairOnlyOfferRefusal | DelegationRec {
  if (!holdsDeed()) return 'owner';
  if (!computedTablesEnabled()) return 'off';
  const dl = localHouse === null ? null : delegationOf(localHouse);
  if (dl === null) return 'no-house';
  return nodeRunsFairOnly() ? dl : 'no-engine';
}

/** Why FAIR ONLY is not offered on this page, or null where it is: the ⚙
 *  card's to ask before it shows the choice, and the opening's first check. */
export function fairOnlyOfferRefusal(): FairOnlyOfferRefusal | null {
  const offer = fairOnlyOffer();
  return typeof offer === 'string' ? offer : null;
}

/** Why a table can't move to a FAIR ONLY game now: what the house's switch
 *  refuses for (ComputedSwitchRefusal: 'craps' here is a computed name of the
 *  other game under the table), no offer on this page (FairOnlyOfferRefusal),
 *  the table playing no house table ('not-house': owner-run, or a name PR 2–4
 *  opened, which the driving page moves onto a house table first), the table
 *  playing a FAIR ONLY game another key holds ('theirs': that game is its
 *  holder's to end), or no house of the room heard ('house-away': round 1 needs
 *  its join). */
export type FairOnlyOnRefusal = ComputedSwitchRefusal | FairOnlyOfferRefusal | 'not-house' | 'theirs' | 'house-away';
export type FairOnlyOnResult = 'ok' | FairOnlyOnRefusal;

/**
 * 🔒 The room's owner moves house table `t` to a FAIR ONLY game (design §8.7;
 * the ⚙ card's FAIR ONLY · THE TABLE WAITS FOR THE HOUSE): in ONE transaction the house table's incarnation ends as a switch-off
 * ends it (its final checkpoint with the fold's nets, which count on; its
 * sessions gone; its `gone:` mark; the deed holder's attestation of the end),
 * and the game opens: a name no other game has (its inputs this page's key,
 * 16 random hex, this build's rules version and this page's clock:
 * faironlyInc), its root checkpoint signed by this page's key and naming its
 * node's house by the delegation the room holds, the empty session the root
 * opens, and the switch. Every page then plays the game (S9: the deed
 * holder's); round 1 waits for the house's join, the root carrying no
 * commitment.
 *
 * Refused (nothing written) where FAIR ONLY is not offered on this page
 * (fairOnlyOfferRefusal), on a page asleep or not whole, at a table that plays
 * no house table of `game`, while an earlier build than HOUSE_ONLY_MIN_BUILD
 * drives the room's tables (it reads the switch as none, and would run
 * owner-run rounds there), while no house of the room is heard, and while the
 * house table has a round under way as its switch-off would be refused
 * (offRefusal: a close in or a result's hold; at craps the wait for the throw,
 * and contract bets riding until the second press, `again`, which hands them
 * back with the rest), or its last result still shows. Bets on an open round
 * go back to their players, as at a switch-off. 'ok' with nothing written at a
 * table where this page's key holds a live game of `game` already. The ⚙
 * card's SET FAIR ONLY calls it, after its question (casinoTableSession).
 */
export function switchFairOnlyOn(t: string, game: GameName = 'roulette', now = Date.now(), again = false): FairOnlyOnResult {
  lookAtClock(now);
  const dl = fairOnlyOffer();
  if (typeof dl === 'string') return dl;
  const gate = switchGate(t, now);
  if (gate) return gate;
  const me = getIdentityPub();
  if (computedGamesHeldBy(t, me).some((held) => gameOfInc(held) === game)) return 'ok';
  const inc = computedIncOf(t);
  if (inc === null || !isComputedTable(t)) return 'not-house';
  if (gameOfInc(inc) !== game) return 'craps';
  if (isFairOnlyInc(inc)) return 'theirs';
  if (!houseRules(inc)) return 'not-house';
  if (leaseIsOldBuild(now, HOUSE_ONLY_MIN_BUILD)) return 'old-build';
  if (!houseOnline(now)) return 'house-away';
  const refused = offRefusal(t, now, again);
  if (refused) return refused;
  // (The incarnation the switch names, when the doc holds anything of it: one
  // it holds nothing of, a peer's forgery, is only marked ended.)
  const at = ordinaryTableOf(t);
  // Nor while its last result shows: the ball lands and the dice stop on
  // every page first, as the automatic switch and a migration wait for them.
  if (at && viewOf(at.st, at.res, now).view.phase === 'settled') return 'busy';
  const letter = game === 'craps' ? 'q' : 'p';
  const room = casinoRoomId();
  const name = { rv: FAIR_ONLY_RV, ok: me, j: randomSeedHex().slice(0, 16), ts: Math.floor(now) };
  const ctx: FoldCtx = { room, t, inc: faironlyInc(letter, room, t, name) };
  const root = sealCk(ctx, {
    v: 1, ...name, b: 'g', u: 0, l: NO_CLOSE, n: {}, ...(letter === 'q' ? { s: { p: 0, w: {} } } : {}), dl, k: me,
  }, signIdentity);
  const end = at ? { ...at, cp: finalOf(at) } : null;
  const done = transactCasino(() => {
    if (!writeFairOnlyOn(t, root, end ? { inc: end.st.inc, cp: end.cp } : undefined)) return false;
    // 🏛️ D2: vouch for the end, as a switch-off does (F4 put-back).
    if (end) attestEnd(end.st.ctx, t, end.st.inc, end.res, end.cp, end.st.attested, now, playedTo(end.st, end.res));
    return true;
  });
  return done ? 'ok' : 'reconnecting';
}

// ── 🔒 Ending a FAIR ONLY game ───────────────────────────────────────────────

/** How long the page that holds a game waits, an end order standing and no
 *  round in flight, before it writes the game's end itself (fairEndDuty): the
 *  time its house has to write it first (design §8.5 N6), which a house that
 *  is away never does. */
export const FAIR_END_WAIT_MS = 5_000;

/** Why a FAIR ONLY game is not ended at a press: a switch's reasons that
 *  apply ('asleep', 'reconnecting', and at craps 'contract': bets ride, and a
 *  second press ends the game all the same), or the game is another key's
 *  ('theirs': only the page that holds a game ends it). */
export type FairOnlyOffRefusal = 'asleep' | 'reconnecting' | 'contract' | 'theirs';
/** 'ok': the game is ended, or this page holds none of `game` at the table.
 *  'ending': the end order stands and a round is in flight; the end follows
 *  when it is decided or void. */
export type FairOnlyOffResult = 'ok' | 'ending' | FairOnlyOffRefusal;

/** Whether no round of the game folded as `res` is in flight: no close of the
 *  open round is in (valid, or still to be checked), so nothing waits for a
 *  house reveal or an abandon. */
function fairQuiet(res: FoldResult): boolean {
  return res.tip === null && res.openCloses.every((c) => c.state === 'invalid');
}

/** Whether an end of game `inc` at table `t`, folded as `res`, would count
 *  every round this page knows was decided, as it was decided. An end is a
 *  trim that is final, so it holds back as this page's own trim of a
 *  page-signed table does (trimDuty), on what the page noted as it served the
 *  game: not while a record a round rests on that this page showed is gone
 *  from the session (witnessLost), not for MISSING_WAIT_MS while the chain
 *  reads short of a round this page saw decided (noteChain), and not while a
 *  decided round's frozen slip is missing, for as long. A bettor who deletes
 *  their own frozen slip on seeing the result takes the round off the chain
 *  (the closer's) or themselves out of its count (another's): ended then,
 *  the bet would be theirs again and the winners unpaid. The pages that
 *  showed the round put the slip back in their turns, within seconds. A page
 *  that never looked at the game notes what the fold reads missing from its
 *  first look here, and waits as long. One wait for each thing gone
 *  (`st.gone`), noted whenever this is asked, a round in flight or not, and
 *  forgotten once the thing is no longer so, whatever else holds the end
 *  back at that look: the same loss again, or another in its place, waits
 *  MISSING_WAIT_MS afresh. */
function fairSound(t: string, inc: string, res: FoldResult, now: number): boolean {
  // (A game this page holds and has not served since it loaded, the table
  // playing another: its state begins here, so the waits below run out, and
  // goes with the game as any state does.)
  const key = `${t}:${inc}`;
  let st = fairTables.get(key);
  if (!st) fairTables.set(key, st = newTable(t, inc));
  if (!forgedStands(st)) noteChain(st, now);
  // What is gone now, each thing by what it is. (Noted and forgotten on every
  // look, one that a lost witness copy holds back too: a wait kept through
  // such a look would stand for a loss that was mended meanwhile, and run out
  // on the next one.)
  const gone = new Set<string>();
  if (st.shortAt !== null) gone.add(`short:${lastDecided(res)?.r ?? res.base.u}`);
  for (const v of res.rounds) {
    if (!v.decided) continue;
    // (A round the house decided that reads decided under another close: the
    // chain is as long, and short of the round all the same.)
    const saw = st.houseClose.get(v.r);
    if (saw !== undefined && saw !== v.close) gone.add(`swap:${v.r}:${v.close}`);
    for (const pid of v.missing) gone.add(`slip:${v.close}:${pid}`);
  }
  for (const id of [...st.gone.keys()]) if (!gone.has(id)) st.gone.delete(id);
  let waits = false;
  for (const id of gone) {
    let since = st.gone.get(id);
    if (since === undefined || since > now) st.gone.set(id, since = now);
    if (now - since < MISSING_WAIT_MS) waits = true;
  }
  return witnessLost(st, res, now).size === 0 && !waits;
}

/** The transfers that brought a FAIR ONLY game to its holder, in order (the
 *  chain's steps): what a checkpoint the holder's key signs must carry as `x`
 *  to speak for the holder (S1). Not the base's `x`: after a hand-over the
 *  base can still be the seller's checkpoint of the same round, which carries
 *  one transfer fewer than the buyer's records must. */
function transfersOf(resolved: Resolution): XferRec[] {
  return resolved.chain.slice(1).map((h) => h.step!.xf);
}

/** Whether an end this page's key signs for the game folded as `res` over
 *  base `B` would be at a round its holder holds (S1): the round of the last
 *  decided round, or the base's, is not under the round the holder took the
 *  game at. After a hand-over it can be: the game taken at a round in flight
 *  that is not decided yet, or on a page that has the transfer and not yet
 *  the rounds under it. An end there would count on no page, so none is
 *  written: the end order stands and the end waits for the round. */
function fairEndReaches(resolved: Resolution, B: CkRec, res: FoldResult): boolean {
  return Math.max(B.u, lastDecided(res)?.r ?? 0) >= resolved.chain[resolved.chain.length - 1].from;
}

/** The ended checkpoint of a game at base `B` folded as `res`, quiet, under
 *  end order `fin`, as the page that holds the game signs it (design §8.6, and
 *  §8.5 N6 for the form): at the last round its fold decided past the base, or
 *  at the base's with the base's `l`/`d`/`o`; the session it closes the live
 *  one either way; the fold's nets, which count on; no carry, no commitment
 *  and no sweep count (an end plays nothing on, so every bet riding at craps
 *  is its player's again); the transfers that brought the game to this key. */
function fairEndOf(ctx: FoldCtx, B: CkRec, res: FoldResult, fin: FinRec, x: XferRec[]): { key: string; value: CkRec } {
  const D = lastDecided(res);
  const at = D && D.r > B.u
    ? {
        u: D.r, l: D.close, d: D.house ? `h:${D.house.hash}` : `z:${D.abandon!.hash}`,
        // (A round a house reveal voided, counting nobody, has no outcome.)
        ...(D.decided === 'house' ? { o: (gameOfInc(ctx.inc) === 'craps' ? D.craps!.dice : D.pocket) as number | [number, number] } : {}),
      }
    : { u: B.u, l: B.l, ...(B.d !== undefined ? { d: B.d } : {}), ...(B.o !== undefined ? { o: B.o } : {}) };
  return sealCk(ctx, {
    v: 1, ok: B.ok, j: B.j, rv: B.rv, ts: B.ts, b: res.base.sid, ...at, n: netsOf(res), e: 1, f: fin,
    ...(x.length > 0 ? { x } : {}), k: getIdentityPub(),
  }, signIdentity);
}

/**
 * 🔒 The page that holds FAIR ONLY game of `game` at table `t` ends it (design
 * §8.6; the ⚙ card's way back): each one its key holds
 * there, where it holds more than one, in the one write, 'ok' once all are
 * over and 'ending' while any waits for its round. Only the game's holder
 * can: the end order is signed by this page's key, and counts on every page
 * only from an owner-level key that holds the game (S5).
 * - **No round in flight** (no close of the open round in): ONE transaction
 *   with the end order (`fin:`), the ended checkpoint this key signs at the
 *   last decided round with the fold's nets, and the switch taken away where
 *   it names the game (writeFairOnlyEnd). The game is over on every page that
 *   hears it: felts on the open round stop holding, a bet riding at craps is
 *   its player's again, the nets count on.
 * - **A round in flight**, or a decided round short of a record it rests on
 *   (fairSound): the end order alone ('ending'). Pages stop closing
 *   (closePaused), the house reveals for the close that is in or a bettor's
 *   abandon voids it, and the end follows: the house's (N6), or this page's
 *   FAIR_END_WAIT_MS after the table went quiet (fairEndDuty).
 * It marks the house's choice of owner-run play (ownerRunChosen), as a
 * switch-off does, so the driving page does not switch the table on again by
 * itself. Refused (nothing written) on a page asleep or not whole, while the
 * game's records are still being checked, at craps while contract bets ride
 * until the second press (`again`), and for a game another key holds. 'ok'
 * with nothing written where this page holds no live game of `game` at `t`.
 * The ⚙ card's END FAIR ONLY calls it, on the page that holds the game, and
 * so does that page's removal of the table.
 */
export function switchFairOnlyOff(t: string, game: GameName = 'roulette', now = Date.now(), again = false): FairOnlyOffResult {
  lookAtClock(now);
  const gate = switchGate(t, now);
  if (gate === 'asleep' || gate === 'reconnecting') return gate;
  const me = getIdentityPub();
  // (Every game of `game` this key holds at the table: two of the holder's
  // pages pressing at once open one each (switchFairOnlyOn), the table plays
  // the one its switch names, and with that one ended it would play the
  // other. The table is to leave them all, so all are ended, in one write.)
  const held = computedGamesHeldBy(t, me).filter((inc) => gameOfInc(inc) === game);
  if (held.length === 0) {
    const played = computedIncOf(t);
    return played !== null && isFairOnlyInc(played) && gameOfInc(played) === game && isComputedTable(t) ? 'theirs' : 'ok';
  }
  const games: { inc: string; fin: FinRec | null; base: CkRec; res: FoldResult; x: XferRec[]; reaches: boolean }[] = [];
  for (const inc of held) {
    const resolved = computedResolutionOf(t, inc);
    const res = computedFoldOf(t, inc);
    if (!resolved || resolved.pending || !resolved.base || !res || res.pending) return 'reconnecting';
    games.push({ inc, fin: resolved.fin, base: resolved.base.ck, res, x: transfersOf(resolved), reaches: fairEndReaches(resolved, resolved.base.ck, res) });
  }
  if (game === 'craps' && !again && games.some((g) => contractRides(g.res.carry as CrapsCarry))) return 'contract';
  const writes = games.map((g) => {
    const ctx: FoldCtx = { room: casinoRoomId(), t, inc: g.inc };
    const fin = g.fin ?? sealFin(ctx, me, signIdentity).value;
    // (Sound first: what it notes is noted with a round in flight too, so a
    // wait that began for one loss does not stand in for the next.)
    const sound = fairSound(t, g.inc, g.res, now);
    const end = fairQuiet(g.res) && sound && g.reaches ? fairEndOf(ctx, g.base, g.res, fin, g.x) : null;
    return { inc: g.inc, fin: g.fin === null ? fin : null, end };
  });
  // (A game whose order stands and whose end waits has nothing to write.)
  const owed = writes.filter((w) => w.fin !== null || w.end !== null);
  const done = transactCasino(() => {
    let all = true;
    let any = false;
    for (const w of owed) {
      if (writeFairOnlyEnd(t, w.inc, w.fin, w.end)) any = true;
      else all = false;
    }
    if (any) writeOwnerRunChosen(t, true);
    return all;
  });
  return !done ? 'reconnecting' : writes.every((w) => w.end !== null) ? 'ok' : 'ending';
}

/**
 * 🔒 The page that holds a FAIR ONLY game of `game` at table `t` takes the
 * table out of the room (design §8.6, B14.3): the game ends with its table,
 * as a press of the switch ends it (switchFairOnlyOff, a second press: bets
 * that ride a craps point go back with the end), in the removal's own
 * transaction (croupier closeTable and crapsCroupier closeCrapsTable call it
 * first, through croupier's localClosing). Quiet, the end order and the ended
 * checkpoint; with a round in flight the end order alone, and the end follows
 * (the house's, or fairEndDuty's). Either way the order stands as the table
 * goes, so no page puts the table back (casinoDoc fairOnlyTableOut).
 *
 * Only that page's removal: a page that holds no game at the table writes
 * nothing here, and the pages put the table back (P5). So too where the press
 * is refused ('asleep', 'reconnecting'): the table goes from this page's room
 * and comes back with the game still on.
 */
export function endFairOnlyAtRemoval(t: string, game: GameName, now = Date.now()): FairOnlyOffResult {
  return switchFairOnlyOff(t, game, now, true);
}
setLocalClosing((t, game) => { endFairOnlyAtRemoval(t, game); });

/** By `<tableId>:<inc>:<nonce>`: the hand-overs this page has written (one
 *  write each: a transfer every page refuses is not written again and again). */
const adoptTried = new Set<string>();
/** When adoptDuty last looked (at most every TICK_MS). */
let adoptLookedAt: number | null = null;

/** How many offers one look may check the signature of (offerSigned). */
export const ADOPT_CHECKS_PER_LOOK = 2;
/** The most verdicts kept (a peer's flood of forged offers fills it: emptied then, and checked afresh). */
let adoptVerdictsMax = 4_096;
/** 🧪 Set the most verdicts kept (a spec's flood need not be thousands). */
export function setAdoptVerdictsMaxForTests(n = 4_096): void {
  adoptVerdictsMax = n;
}
/** By an offer's bytes (maker, signed bytes' hash and signature): whether its maker signed it. */
const offerVerdicts = new Map<string, boolean>();
/** The checks the look under way has left. */
let adoptChecksLeft = ADOPT_CHECKS_PER_LOOK;

/** Whether deed offer `o` carries its maker's signature: checked once (a
 *  forged one costs one check, not one a look), and at most
 *  ADOPT_CHECKS_PER_LOOK new ones a look, so a peer's flood of offers its
 *  maker never signed cannot hold this page's frames. Undefined for one the
 *  look has no check left for: a later look's. */
function offerSigned(o: DeedOffer): boolean | undefined {
  const id = recHash(o);
  if (id === null) return false;
  const known = offerVerdicts.get(id);
  if (known !== undefined) return known;
  if (adoptChecksLeft <= 0) return undefined;
  adoptChecksLeft--;
  const { sig, ...unsigned } = o;
  const ok = verifyIdentityStrict(o.makerPub, offerSignBytes(unsigned as Omit<TransferOffer, 'sig'>), sig);
  if (offerVerdicts.size >= adoptVerdictsMax) offerVerdicts.clear();
  offerVerdicts.set(id, ok);
  return ok;
}

/** By `<tableId>:<inc>`: the nonce of the offer a look last asked the
 *  signature of for that game (signedAmong). */
const adoptCursors = new Map<string, string>();
/** How many looks have had a game to ask for (the game a look begins with). */
let adoptLooks = 0;

/** Of offers `could` (sorted by nonce), one its maker signed, or null: the
 *  one being redeemed (`mine`, checked by the redemption), else one already
 *  found signed, else the first found so of those asked now. The asking goes
 *  round from where the last look stopped for the game (adoptCursors), not from the first
 *  each time: the verdicts kept are bounded, and a flood of forged offers
 *  larger than the bound would otherwise have every look spend its checks on
 *  the same first few again, never reaching a good offer behind them. */
function signedAmong(game: string, could: DeedOffer[], mine: DeedOffer | null): DeedOffer | null {
  if (mine && could.includes(mine)) return mine;
  const known = could.find((c) => { const id = recHash(c); return id !== null && offerVerdicts.get(id) === true; });
  if (known) return known;
  const cursor = adoptCursors.get(game) ?? '';
  const at = could.findIndex((c) => c.nonce > cursor);
  const round = at < 0 ? could : [...could.slice(at), ...could.slice(0, at)];
  for (const c of round) {
    const v = offerSigned(c);
    if (v === undefined) return null;
    adoptCursors.set(game, c.nonce);
    if (v) return c;
  }
  return null;
}

/**
 * 🔒 The FAIR ONLY games of the room move to this page's key with the deed
 * (design §8.7, deed handover). For each live game whose holder made a deed
 * offer out to this key, ONE write (writeFairOnlyAdoption): the transfer
 * (`xf:`: the offer, the round the game changes hands at, this key, signed by
 * it) and, where the base stands at that round, the adoption: the base's
 * content signed by this key with the transfer added to the chain's. The
 * round is the last decided one, or the one in flight (the design has the
 * base's: but the rounds a house decided since the base count only while its
 * delegator holds the game for them, and would be undone). With rounds since
 * the base, or the base the opening root (its opener's alone to sign), the
 * transfer alone moves the game, and the base stays the seller's. Every page then reads this key as the game's holder from that
 * round on (S2); the live session is the one it was, so felts, a round in
 * flight and the nets go on. The seller's house, which sees the transfer,
 * reveals nothing past that round and stops joining; the game waits for a
 * house of this key's (the simulations' and the node's half).
 *
 * `redeeming` is the offer this page is redeeming now (offers
 * redeemDeedOffer, inside its transaction, which has checked it): it counts
 * whoever this page read as the deed's holder a moment ago. Without it, the
 * offers the doc holds for this key (`do:`, left by whoever settled the deed)
 * count, and only while this page reads its own key as the deed's holder: a
 * buyer whose page was not the one that settled, or could not check the game
 * then, moves it on a later look (adoptDuty).
 *
 * An offer moves a game only if its maker holds it, it was made after the
 * game opened (the resolver's skew, OFFER_SKEW_MS), its nonce is new to the
 * game's chain and its maker signed it. A game is left as it is, for a later
 * look, wherever an end would be refused (switchGate: asleep, the room's
 * state not in, part of an update, records being checked, a restore's wait),
 * while a close of the open round is still to be checked, and while a
 * decided round is short of a record it rests on (fairSound). A game
 * handed over as often as a chain can be long (MAX_TRANSFERS) stays its
 * holder's: nothing is written. Where the seller's end order stands, this
 * key's own goes in with the transfer (an order stands only from the game's
 * holder, S5), so the end goes on and this page writes it (fairEndDuty).
 * Each look begins with the next game, and asks each game's offers round
 * from where it stopped for that game. Returns how many games it moved.
 */
export function adoptFairOnlyGames(now = Date.now(), redeeming?: TransferOffer): number {
  lookAtClock(now);
  const me = getIdentityPub();
  const theirs = computedFairOnlyGames().filter((g) => g.holder !== me);
  if (theirs.length === 0) return 0;
  const room = casinoRoomId();
  const mine = redeeming !== undefined ? asDeedOffer(definedOffer(redeeming), room) : null;
  if (redeeming === undefined && !deedHeldBy(me)) return 0;
  const offers = (mine ? [mine] : redeeming === undefined ? deedOffersTo(me) : []).filter((o) => o.toPub === me);
  if (offers.length === 0) return 0;
  adoptChecksLeft = ADOPT_CHECKS_PER_LOOK;
  for (const key of [...adoptCursors.keys()]) if (!theirs.some((g) => `${g.t}:${g.inc}` === key)) adoptCursors.delete(key);
  // (Each look begins with the next game: the checks are the look's, and a
  // flood of forged offers for one game, larger than the verdicts kept, would
  // otherwise have every look spend them there and never ask for the next.)
  const first = adoptLooks++ % theirs.length;
  let moved = 0;
  for (const { t, inc, holder } of [...theirs.slice(first), ...theirs.slice(0, first)]) {
    // As an end is gated (switchGate): the transfer fixes the round the
    // seller's house counts up to, for good. Not on a page asleep or whose
    // room's state is not in (a cached doc may be rounds behind the room, and
    // the rounds decided since would lose their house), nor on a doc that
    // holds part of an update, nor while records are being checked or a
    // peer's rewind stands in its restore's wait.
    if (switchGate(t, now) !== null) continue;
    const resolved = computedResolutionOf(t, inc);
    const res = computedFoldOf(t, inc);
    if (!resolved || resolved.pending || !resolved.base || !resolved.name || !res || res.pending) continue;
    // A game handed over as often as a chain can be long (MAX_TRANSFERS): no
    // page follows a transfer more, and an adoption with one more would read
    // as no checkpoint. Nothing is written: the game stays its holder's.
    if (resolved.chain.length > MAX_TRANSFERS) continue;
    // A close of the open round still to be checked: whether a round is in
    // flight is not known yet.
    if (res.tip === null && res.openCloses.some((c) => c.state !== 'invalid')) continue;
    const used = new Set(resolved.chain.map((h) => h.step?.xf.o.nonce));
    const name = resolved.name;
    const could = offers.filter((c) => c.makerPub === holder && c.issuedAt >= name.ts - OFFER_SKEW_MS && !used.has(c.nonce)
      && !adoptTried.has(`${t}:${inc}:${c.nonce}`));
    const o = signedAmong(`${t}:${inc}`, could, mine);
    if (!o) continue;
    // Nor while a decided round is short of a record it rests on (fairSound,
    // as an end waits): a bettor who deletes a frozen slip takes the round
    // off the chain this page reads, the transfer would be at an earlier
    // round, and the slip put back could not give the round its house again.
    if (!fairSound(t, inc, res, now)) continue;
    const ctx: FoldCtx = { room, t, inc };
    const B = resolved.base.ck;
    // The round the game changes hands at: the last this page reads decided,
    // or the one in flight. The seller's key holds the game up to it, so the
    // reveals of the seller's house that decided the rounds since the base
    // count on (a house counts for the rounds its delegator held, S2), the
    // seller's house may still trim them, and the round in flight is its to
    // reveal. At the base's own round they would all read undecided again.
    // (Never under the round the seller took the game at: a page that has the
    // transfer before the rounds under it would write one no page counts.)
    const from = resolved.chain[resolved.chain.length - 1].from;
    const u = Math.max(Math.max(B.u, lastDecided(res)?.r ?? 0) + (res.tip !== null ? 1 : 0), from);
    const xf = sealXf(ctx, { v: 1, o, u, k: me }, signIdentity);
    // (The base's content: all of it but who signed, who delegated the signer and the chain.)
    const { g: _g, dl: _dl, x: _x, k: _k, ...content } = B;
    // The adoption only where the base is at that round, and is no opening root
    // (a root is its opener's alone to sign, S0): this key holds the game from
    // round `u` on, and can sign nothing under it.
    const adoption = B.b === 'g' || B.u !== u ? null : sealCk(ctx, { ...content, x: [...transfersOf(resolved), xf.value], k: me }, signIdentity);
    // An end order standing is the seller's, and stands no more once the game
    // is this key's (S5): the end it ordered goes on under this key's own
    // order, in the same write, and this page writes the end (fairEndDuty).
    const fin = resolved.fin !== null ? sealFin(ctx, me, signIdentity).value : null;
    adoptTried.add(`${t}:${inc}:${o.nonce}`);
    if (writeFairOnlyAdoption(t, inc, xf, adoption, fin)) moved++;
    else adoptTried.delete(`${t}:${inc}:${o.nonce}`);
  }
  return moved;
}
setDeedRedeemed((o) => { adoptFairOnlyGames(Date.now(), o); });

/** 🔒 The tick's look for games to move to this key (adoptFairOnlyGames): at
 *  most every TICK_MS. */
function adoptDuty(now: number): void {
  if (adoptLookedAt !== null && now >= adoptLookedAt && now - adoptLookedAt < TICK_MS) return;
  adoptLookedAt = now;
  adoptFairOnlyGames(now);
}

/** By `<tableId>:<inc>`: when this page first saw the game quiet under an end
 *  order, on its clock (fairEndDuty). */
const endingSince = new Map<string, number>();
/** When fairEndDuty last looked (at most every TICK_MS). */
let endLookedAt: number | null = null;

/**
 * 🔒 The end of a game whose end order stands, written by the page that holds
 * the game when its house has not (design §8.6: a press mid-round leaves the
 * end order alone, and a house that is away writes no end). Once no round is
 * in flight and has not been for FAIR_END_WAIT_MS on this page's clock (a
 * close that comes in meanwhile starts the wait again: the house reveals for
 * it, or a bettor's abandon voids it), the ended checkpoint and the switch, as
 * a press on a quiet table writes them. A decided round short of a record it
 * rests on holds the end as it holds a press (fairSound). On an awake page
 * with its doc whole and the game's records checked; a frame that isn't
 * starts the wait again, and fairSound's waits with it, as does a clock gone
 * back to before it began.
 */
function fairEndDuty(pub: string, now: number): void {
  if (endLookedAt !== null && now >= endLookedAt && now - endLookedAt < TICK_MS) return;
  endLookedAt = now;
  const ending = computedGamesEnding(pub);
  const listed = new Set<string>();
  const looked = new Set<string>();
  for (const { t, inc } of ending) {
    const key = `${t}:${inc}`;
    listed.add(key);
    const resolved = computedResolutionOf(t, inc);
    const res = computedFoldOf(t, inc);
    const checked = tablesAwake(now) && casinoWhole(t) && computedSettled()
      && !!resolved && !resolved.pending && !!resolved.base && !!resolved.fin && !!res && !res.pending;
    // (Sound before quiet, as the press: noted with a round in flight too.)
    if (checked) looked.add(key);
    const sound = checked && fairSound(t, inc, res!, now);
    const ready = sound && fairQuiet(res!) && fairEndReaches(resolved!, resolved!.base!.ck, res!);
    if (!ready) {
      endingSince.delete(key);
      continue;
    }
    const since = endingSince.get(key);
    if (since === undefined || since > now) {
      endingSince.set(key, now);
      continue;
    }
    if (now - since < FAIR_END_WAIT_MS) continue;
    const end = fairEndOf({ room: casinoRoomId(), t, inc }, resolved!.base!.ck, res!, resolved!.fin!, transfersOf(resolved!));
    transactCasino(() => writeFairOnlyEnd(t, inc, null, end));
    endingSince.delete(key);
  }
  for (const key of [...endingSince.keys()]) if (!listed.has(key)) endingSince.delete(key);
  // 🔒 A wait stands only through looks that read its thing gone (fairSound):
  // where this one could not check a game (asleep, the doc holding part of
  // an update, its records still being checked, no end order read), what was
  // gone may have come back and gone again unseen, so its waits begin again.
  for (const [key, st] of fairTables) if (st.gone.size > 0 && !looked.has(key)) st.gone.clear();
}

/**
 * 🔒 The end order of each live FAIR ONLY game this page's key holds whose
 * house is this page's own node's, once that node says its house serves no
 * FAIR ONLY game (setLocalFairOnlyStopped; the switch's CONFIRM in the
 * SpacePhone's Network settings warns of it, and its STOPPED note says so).
 * The node's house has said its last word at the games (ssf-p2p-node house.rs
 * `games_last_word`: the round whose seeds were in revealed, the commitment
 * nobody closed on lifted) and serves them no more, so a game left on would
 * only stand: no round can be played at it, and its felts would hold until
 * someone ended it. With the order standing the
 * pages close no more, and this page writes the end once the table has been
 * quiet FAIR_END_WAIT_MS (fairEndDuty), a round still in flight voided first
 * by its bettors' abandon. The order alone, as a press mid-round writes it
 * (switchFairOnlyOff): the end is fairEndDuty's. Nor the house's choice of
 * owner-run play: the table goes back to what the room runs by default.
 * Asked again at each look while the node says off, for a game whose order
 * could not be written (a page asleep or not whole, records still being
 * checked) or whose order the doc has lost. A game whose house this page
 * cannot tell yet (its delegation's check put off) waits for a later look.
 */
function fairOffDuty(pub: string, now: number): void {
  if (!localFairOnlyStopped || localHouse === null) return;
  if (offLookedAt !== null && now >= offLookedAt && now - offLookedAt < TICK_MS) return;
  offLookedAt = now;
  const house = localHouse;
  for (const { t, inc, holder } of computedFairOnlyGames()) {
    if (holder !== pub || switchGate(t, now) !== null) continue;
    const resolved = computedResolutionOf(t, inc);
    if (!resolved || resolved.pending || !resolved.base || resolved.fin !== null) continue;
    // (A round of its holder's, the first past the one it took the game at: after a hand-over the base, and the
    // round after it, can still be the seller's, and so their house's. Every round past it is the holder's alike.)
    const from = resolved.chain[resolved.chain.length - 1].from;
    if (resolved.houseAt(house, from + 1) !== true) continue;
    const fin = sealFin({ room: casinoRoomId(), t, inc }, pub, signIdentity).value;
    transactCasino(() => writeFairOnlyEnd(t, inc, fin, null));
  }
}

/** What the ⚙ card shows of the switch: the row at all (`show`: the house,
 *  with the dev flag, or without it on a table that is computed now), which
 *  way it is (`on`), whether a press would go now (`can`), and if not, why
 *  (`reason`, the card's words). At craps a switch-off with contract bets
 *  riding can go, its reason the warning its first press gives. */
export interface ComputedSwitchState {
  show: boolean;
  on: boolean;
  can: boolean;
  reason?: string;
}

/** The ⚙ card's switch row (ComputedSwitchState). The dev flag gates only
 *  the way on: a table that is computed shows the house the way back flag
 *  or not. A table runs computed on every page of this build once its
 *  switch is on, whoever wrote it, and a peer can write one (a forgery
 *  naming nothing the doc holds: the robot stands down, and no felt goes
 *  down); a house without the flag, shown no row, could only take the table
 *  out of the room and put it back. In a venture room (every shareholder the
 *  house, no page driving the tables: canRunCroupier) the way on shows only
 *  with the flag turned on by hand: no table lease is written there, so an
 *  earlier build's shareholder driving the tables by hand can't be told
 *  (leaseIsOldBuild), and would go on opening owner-run rounds on the
 *  table. */
export function computedSwitchState(t: string, game: 'craps' | 'roulette', house: boolean, now = Date.now()): ComputedSwitchState {
  // (Under any game's name: a name for the other game, forged or a peer's,
  // is the house's to take away too.)
  const on = isComputedTable(t);
  const show = house && (on || (canRunCroupier() ? computedTablesEnabled() : devFlag() === true));
  if (!show) return { show, on, can: false };
  lookAtClock(now);
  const refused = on ? offRefusal(t, now) : onRefusal(t, game, now);
  const words = game === 'craps' ? (on ? CRAPS_SWITCH_OFF_REFUSED : CRAPS_SWITCH_ON_REFUSED) : (on ? SWITCH_OFF_REFUSED : SWITCH_ON_REFUSED);
  if (!refused) return { show, on, can: true };
  return { show, on, can: on && refused === 'contract', reason: words[refused] };
}

/** Whether an earlier build drives computed table `t` too: an owner-run
 *  round (a roll, at craps) is up on it (that build's lease holder opened
 *  it; this build's sweeps it once its driver has gone, croupier
 *  sweepLegacyRound). */
export function computedOldBuildDriving(t: string): boolean {
  if (!isComputedTable(t)) return false;
  return gameOfInc(computedIncOf(t)!) === 'craps' ? readCrapsTableState(t) !== null : readTableState(t) !== null;
}

// ── 🙋 This page's player at the table ───────────────────────────────────────

/** What became of this page's player's felt in the round the table shows
 *  (the one closing, or the one whose result shows), for the status bar. */
export interface ComputedMine {
  round: number;
  /** A close froze a felt of theirs in it, and the room has that felt. */
  frozen: boolean;
  /** …and their seed is in. */
  revealed: boolean;
  /** The close left out the felt they had chips on (written, or held back
   *  to go), or named one the room never had: it holds nothing, its chips
   *  are back. */
  leftOut: boolean;
  /** They put down a later felt than the one the close froze (a version
   *  that crossed the close on its way): the close had the earlier bets. */
  tooLate: boolean;
  /** At craps: how the roll took their felt (computedCraps RollFate), when
   *  they had one on it or bets riding; and, for a felt built on another
   *  table ('basis'), whether it changed anything there (its changes were
   *  undone: a ride slip had none). */
  fate?: RollFate;
  undone?: boolean;
  /** At craps (crapsMine): the chips they added on the roll and lost to a
   *  late or missing seed; whether their felt on it added chips over what
   *  rode in, a felt the close left out included; whether they had bets
   *  riding into it. */
  lost?: number;
  added?: boolean;
  riding?: boolean;
}

/** This page's player's part in craps roll R (ComputedMine's craps fields). */
function crapsMine(st: TableState, sc: Scan, R: RoundView, me: string, pub: string): { lost: number; added: boolean; riding: boolean } {
  const roll = R.craps!;
  const C = own(roll.sIn.w, me);
  const lost = clampSafe(roll.lost.get(me) ?? 0n);
  const B = R.present.includes(me) ? frozenSlip(sc, R, me)?.b : latestOwnSlip(st, sc, R.r, me, pub)?.b;
  const added = lost > 0 || (B !== undefined && addedOver(B as CrapsBet[], C) > 0) || (lateFor(st, R, me) && st.lateAdded);
  return { lost, added, riding: C.length > 0 };
}

/** Whether round R's close is the one a felt of this page's held back came
 *  too late for (lateFelt): it froze the same slip of this page's. */
const lateFor = (st: TableState, R: RoundView, me: string): boolean => st.lateFelt?.r === R.r && (R.frozen[me] ?? '') === st.lateFelt.frozen;

function mineIn(st: TableState, res: FoldResult, R: RoundView): ComputedMine {
  const me = getPlayerId();
  const pub = getIdentityPub();
  const sc = scanOf(st, res);
  const frozenHash = R.frozen[me];
  const frozen = R.present.includes(me);
  const v0 = frozen ? frozenSlip(sc, R, me)?.v ?? 0 : 0;
  let later = false;
  if (frozen) {
    for (const key of sc.slips.get(R.r)?.get(me) ?? []) {
      const s = st.slipOf(sc.ses?.get(key));
      if (!s || s.k !== pub || !checkedSlip(st.t, st.inc, key, s, st.keyOf)) continue;
      if (s.v > v0 && parseKey(key)?.h !== frozenHash) later = true;
    }
  }
  // Left out only with chips down: the latest felt (a close freezes each
  // player's latest with chips on it), or one held back that the close
  // came before. A felt taken down before the close missed nothing.
  const staked = !frozen && (latestOwnSlip(st, sc, R.r, me, pub)?.b.length ?? 0) > 0;
  const fate = R.craps?.fates.get(me);
  return {
    round: R.r,
    frozen,
    revealed: frozen && R.revealed.includes(me),
    leftOut: !frozen && (frozenHash !== undefined || staked || lateFor(st, R, me)),
    tooLate: frozen && (later || lateFor(st, R, me)),
    ...(fate !== undefined ? { fate } : {}),
    ...(fate === 'basis' ? { undone: !rodeAsBuilt(frozenSlip(sc, R, me)) } : {}),
    ...(R.craps ? crapsMine(st, sc, R, me, pub) : {}),
  };
}

/** This page's player's latest felt of round r in the session: the version
 *  with the highest v (then hash), as the fold reads a felt, of those
 *  checked and signed by this page's key; null for none. */
function latestOwnSlip(st: TableState, sc: Scan, r: number, me: string, pub: string): AnySlipRec | null {
  let best: { s: AnySlipRec; h: string } | null = null;
  for (const key of sc.slips.get(r)?.get(me) ?? []) {
    const s = st.slipOf(sc.ses?.get(key));
    if (!s || s.k !== pub || !checkedSlip(st.t, st.inc, key, s, st.keyOf)) continue;
    const h = parseKey(key)!.h;
    if (!best || s.v > best.s.v || (s.v === best.s.v && h > best.h)) best = { s, h };
  }
  return best?.s ?? null;
}

/** This page's player's part in the round computed table `t` shows (null
 *  while it takes bets, or when it isn't one). Once per view. */
export function computedMine(t: string, now = Date.now()): ComputedMine | null {
  lookAtClock(now);
  const at = tableOf(t);
  if (!at) return null;
  const e = viewOf(at.st, at.res, now);
  const R = e.view.phase === 'closing' ? e.holding : e.view.phase === 'settled' && e.onChain ? e.D : null;
  if (!R) return null;
  if (e.mine === undefined || e.mine.round !== R.r) e.mine = mineIn(at.st, e.res, R);
  return e.mine;
}

/** 🎲 This page's own fling for roll `round` of computed craps table `t`,
 *  with the seed it wrote in the throw record (the table session's two
 *  fling paths call it): the holder's page closes the roll at it, and its
 *  view offers no fling again for that roll. Never the throw record, which
 *  anyone can write. */
export function noteComputedFling(t: string, round: number, seed: number, now = Date.now()): void {
  lookAtClock(now);
  const st = stateOf(t);
  if (!st || st.game !== 'craps' || computedIncOf(t) !== st.inc) return;
  st.flung = { r: round, at: now, seed };
}

/** This page's own fling at computed craps table `t` (noteComputedFling),
 *  or null: its roll and seed. A re-show of the roll before forgets one made
 *  before it (the view, built here when the table moved), as do a wake
 *  and a checkpoint (noteResult). */
export function computedFlungFor(t: string, now = Date.now()): { r: number; seed: number } | null {
  lookAtClock(now);
  const at = tableOf(t, 'craps');
  if (!at) return null;
  viewOf(at.st, at.res, now);
  const f = at.st.flung;
  return f ? { r: f.r, seed: f.seed } : null;
}

/** 🎲 The last earlier roll of computed craps table `t` this page saw
 *  change (noteChanged), counted: seq 0 for none. */
export function computedRollChange(t: string): { seq: number; round: number; undid: [number, number] | null } {
  return stateOf(t)?.changed ?? { seq: 0, round: 0, undid: null };
}

/** 🎲 How many held changes this page has dropped at computed craps table
 *  `t` because the roll before changed under them (THE LAST ROLL CHANGED:
 *  the table's notice, once per change). */
export function computedUndoneCount(t: string): number {
  return stateOf(t)?.undone ?? 0;
}

/** The last round of computed table `t`'s live chain that is decided (its
 *  checkpoint's, with none since), or null: a round this page showed decided
 *  past it is undone (a delete took what it rests on, or the room kept the
 *  other side of a split). So is one it showed decided at the checkpoint's
 *  round that the checkpoint didn't keep (the other side of a split): the
 *  checkpoint's round is then not counted. With `game`, null too while
 *  the switch names the other game's incarnation (as every per-frame read:
 *  a game-blind read there would let go of this page's state for the live
 *  one, its seeds among it, for the other's). Like every read that serves a
 *  table, it looks at the page's clock first (`now`): serving the state again
 *  after a game takes the time from it (tableOf). */
export function computedDecidedTo(t: string, game?: GameName, now = Date.now()): number | null {
  lookAtClock(now);
  const at = tableOf(t, game);
  if (!at) return null;
  const D = lastDecided(at.res);
  if (D) return D.r;
  const { u, l } = at.res.base;
  return at.st.lastD && at.st.lastD.r === u && at.st.lastD.close !== l ? u - 1 : u;
}

/** 🎲 The close of roll `round` of computed craps table `t` this page saw
 *  first (its arrival stamp, computedSeenAt, and hash), of those the fold
 *  doesn't hold invalid: the roll's close on the chain once it is decided,
 *  else every close of the open roll naming its parent. Null for none. A
 *  dice throw counts as before the close when its stamp is no later
 *  (computedThrowSeenAt: one update stamps both alike). */
export function computedCrapsClose(t: string, round: number, now = Date.now()): { at: number; hash: string } | null {
  lookAtClock(now);
  const at = tableOf(t, 'craps');
  if (!at) return null;
  const { res } = at;
  const hashes = round === res.open
    ? res.openCloses.filter((c) => c.state !== 'invalid').map((c) => c.hash)
    : res.rounds.filter((v) => v.r === round).map((v) => v.close);
  let best: { at: number; hash: string } | null = null;
  for (const hash of hashes) {
    const seenAt = computedSeenAt(t, `c:${round}:${hash}`);
    if (seenAt !== undefined && (!best || seenAt < best.at)) best = { at: seenAt, hash };
  }
  return best;
}

/** 🎲 The players with bets riding on computed craps table `t` whose key
 *  this room has never shown (no players-map entry has carried one): a
 *  rider who left before this page came, or one a modified page made up to
 *  fill the table. Display only, in pid order. */
export function computedUnknownRiders(t: string, now = Date.now()): string[] {
  lookAtClock(now);
  const at = tableOf(t, 'craps');
  if (!at) return [];
  return Object.keys((at.res.carry as CrapsCarry).w).filter((pid) => keyFor(pid) === undefined).sort();
}

/** 🎲 Where this page's player stands at computed craps table `t`: its
 *  incarnation, the last roll decided on the chain, their net in it (the
 *  fold's, across trims), and whether they have bets riding. For the
 *  table's "while you were away" (page-local: a reload forgets it). */
export function computedTally(t: string, now = Date.now()): { inc: string; roll: number; net: number; riding: boolean } | null {
  lookAtClock(now);
  const at = tableOf(t, 'craps');
  if (!at) return null;
  const me = getPlayerId();
  return {
    inc: at.st.inc,
    roll: lastDecided(at.res)?.r ?? at.res.base.u,
    net: clampSafe(at.res.nets.get(me) ?? 0n),
    riding: own((at.res.carry as CrapsCarry).w, me).length > 0,
  };
}

// ── 🚪 Leaving ───────────────────────────────────────────────────────────────

/**
 * Take this page's felt down from every computed table it has chips on, as
 * the page leaves the room (main.ts leaveRoomNow, before the doc goes) or
 * closes (pagehide): best effort, a refusal left as it is (a round closing
 * holds the felt it froze; a page that may not write now writes nothing). A
 * felt left behind is frozen by the next close, and with this page gone
 * nobody reveals its seed: the round's forfeit takes it. So it does for a
 * tab closed with no pagehide (a crash, a killed browser): leaving mid-round
 * forfeits the stake. Only this page's felt: the one it wrote that the
 * table counts now, or one it holds back to write. Its player's other tab
 * (same player, same key) may have put the felt down, and that tab is still
 * at the table, its seed with it: an empty version over it would take the
 * bet away from under it.
 */
export function leaveComputedTables(now = Date.now()): void {
  const me = getPlayerId();
  for (const st of [...allStates()]) {
    if (computedIncOf(st.t) !== st.inc || !isComputedTable(st.t)) continue;
    if (st.game === 'craps') {
      leaveCraps(st, me, now);
      continue;
    }
    const held = computedFoldOf(st.t, st.inc)?.felts.get(me);
    // (Nothing waits for a flush now, nor is one held to go later: the page
    // won't tick here again. A felt held back was never on the table.)
    st.pending = null;
    if (!held || held.rec.b.length === 0 || !st.mine.has(held.key)) continue;
    st.lastSlip = null;
    try {
      writeComputedSlip(st.t, [], now);
    } catch {
      /* best effort */
    }
  }
}

/**
 * Say goodbye at craps table st: the riding bets can't come down (a pass on
 * its point, a come bet on a number), and a rider's bets play on whether or
 * not their page is there, so leaving writes a goodbye (`l: 1`) instead of
 * an empty felt — the felt as it was before this roll's new chips (they go
 * back: minPerSpot of the latest felt and the riding bets), or the riding
 * bets themselves when the latest felt was built on a table that has since
 * changed; and no stand. Written even when it only rides: the mark is what
 * lets the window let go of the gone (build), and a close leaves out a
 * goodbye that only rides. From then on this page writes no slip at the
 * table (st.left) while its frames run on for the leave's last writes, so it
 * can't undo its own goodbye. Only over a version this page wrote (another
 * tab of its player's is still at the table, its seed with it), and not
 * while a close of the roll is in (it holds what it froze).
 */
function leaveCraps(st: TableState, me: string, now: number): void {
  st.left = true;
  st.pending = null;
  if (!tablesAwake(now) || !casinoWhole(st.t) || !computedSettled(st.t)) return;
  const res = computedFoldOf(st.t, st.inc);
  const latest = res?.felts.get(me);
  const rec = latest?.rec as CrapsSlipRec | undefined;
  if (!res || !latest || !rec || !st.mine.has(latest.key) || rec.l === 1) return;
  if (res.tip || res.openCloses.some((c) => c.state !== 'invalid')) return;
  const carry = res.carry as CrapsCarry;
  const C = own(carry.w, me);
  if (rec.b.length === 0 && C.length === 0) return;
  const basis = basisOf(carry, me);
  st.lastSlip = null;
  // (One built on a table that is no more goes as the riding bets, its
  // changes undone, as rideDuty would have written them after the show: not
  // on a roll this page saw played, open again only by a peer's delete.)
  if (res.open > playedTo(st, res) && rec.o !== basis && !rodeAsBuilt(rec) && !sameFelt(rec.b, C)) noteUndone(st, res.open);
  try {
    writeSlip(st, res, res.open, rec.o === basis ? minPerSpot(rec.b, C) : C, false, now, { o: basis, l: 1 });
  } catch {
    /* best effort */
  }
}

/** Back in the room without a new binding (the back-forward cache): this
 *  page's goodbyes no longer hold, and its slip writers run again (rideDuty
 *  writes each goodbye again as the felt it was); changes undone as it left
 *  are said now (noteUndone). */
export function backAtComputedTables(): void {
  for (const st of allStates()) {
    st.left = false;
    if (!st.undoneAway) continue;
    st.undoneAway = false;
    st.undone += 1;
    notifyCasinoView(st.t);
  }
}

// Best effort on page close: the write may not flush.
if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('pagehide', () => leaveComputedTables());
  window.addEventListener('pageshow', (e) => {
    if ((e as PageTransitionEvent).persisted) backAtComputedTables();
  });
}
