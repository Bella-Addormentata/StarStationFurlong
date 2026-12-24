// 🤝 LET FRIENDS FIND ME in the SpacePhone's 🚪 ACCESS (the timing review of
// 2026-12-22; the owner's word of 2026-12-23: "Sure, please study your
// suggestions further then implement").
//
// A private invite carries the contact card of the computer that made it.
// When no direct path to that computer opens, the player's own can still
// knock on it through Chia: the other reads the knock and calls back. On a
// network whose coins are real money a knock is written only while LIST ME
// is on (listMe.ts) and an SSF wallet is on (bankWallet.ts), and a newcomer
// has neither: LIST ME starts off there, and no wallet is made until the
// player says so. The two switches are in two other apps of the phone, and
// nothing at the door said that they are what is missing.
//
// So when a room of the player's list that they asked for by a private invite
// has not answered (roomPasses.ts ends its wait after 25 s, the node keeps
// trying; a room they jumped into is given as long), ACCESS offers both in one
// step: LET FRIENDS FIND ME, then ⚠ CONFIRM under one warning that says of
// each of the two what the Bank's CREATE and LIST ME say of it, in fewer
// words. Nothing is turned on before that CONFIRM, the answer is asked for
// once on this computer (NOT NOW is an answer), and both switches stay where
// they were, to turn off again.
//
// It is offered only where it can do the whole of it: on a network of real
// coins, to a player who never chose for or against LIST ME, with a wallet
// that is on already or one the desktop app can make and show the 24 words
// of in its own window (the app is asked first), for a room where their
// Share Card is on, without which the node knocks on nobody there. Everything
// else is the Bank's and the Network rows' to say: a wallet from before that
// is switched off, one the node's environment holds off, an older node, Chia
// off on this computer.
//
// This module decides when the offer stands, for which room, and what it
// says, and runs the two turns in their order, so all of it is tested without
// main.ts. The requests themselves are bankWallet.ts's and listMe.ts's.

import { backupMode, BACKUP_WINDOW_LABEL, BACKUP_WINDOW_LINES } from './bankBackup';
import { mintsOnlyInApp, type TurnResult } from './bankWallet';
import type { ChiaNetwork } from './chiaNetwork';
import { listMeStands, type ListMeTarget } from './listMe';
import type { NativeBackupAnswer } from './nativeShell';
import type { LocalFingerprint } from './nodeFingerprint';
import { memberCardsOf } from './network/roomCap';

/** The offer's panel in ACCESS, its switch and its NOT NOW. One button from
 *  LET FRIENDS FIND ME to CONFIRM to the turn, so focus stays on it. */
export const FIND_ME_PANEL_ID = 'access-find-me';
export const FIND_ME_BUTTON_ID = 'find-me-switch';
export const FIND_ME_LATER_ID = 'find-me-later';

/** Where the player's answer is kept, in this computer's own storage: the
 *  offer is made once, whatever the answer was. */
export const FIND_ME_ASKED_KEY = 'ssf-find-me-asked';

/** What the offer would turn on: an SSF wallet and LIST ME, or LIST ME
 *  alone beside a wallet that is on already. */
export type FindMeNeeds = 'wallet' | 'listing';

/** The step of a turn in flight: the wallet being made, then LIST ME. */
export type FindMeStep = 'wallet' | 'listing';

/** Whether a pass is a private invite: it carries the contact card of at
 *  least one of its room's computers, which is what a knock is sealed to.
 *  A pass to a public room carries none. */
export function invitesByCard(boot: { memberHints?: Parameters<typeof memberCardsOf>[0] } | null | undefined): boolean {
  return memberCardsOf(boot?.memberHints).length > 0;
}

/** A room of the player's list, as the offer sees it. */
export interface FindMeRoom {
  roomId: string;
  /** When the player last asked for it (roomAsked.ts), or null where they do
   *  not wait for it. */
  asked: number | null;
  /** It has had its time to answer: the list gave it up for now, or the
   *  player has waited in it for as long. */
  late: boolean;
  /** It has answered: READY in the list, or here around the player. */
  answered: boolean;
  /** The player's own home, whose silence has words of its own (vatTrip.ts). */
  home: boolean;
  /** Their Share Card is on there. Off, the node knocks on nobody for it. */
  shares: boolean;
  /** Its pass is a private invite ([`invitesByCard`]). Asked last: it reads
   *  the pass. */
  byCard(): boolean;
}

/** The room the offer stands for, out of the player's list. The one it
 *  stands for already (`standing`) keeps it for as long as a knock could help
 *  there, a wait that began anew included. Otherwise it goes to the room they
 *  asked for last among those that have had their time: an invite pasted
 *  meanwhile, or a room entered, takes it from none of them. None: there is
 *  nothing to offer it for, and one that stood goes. */
export function findMeRoom(standing: string | null, rooms: readonly FindMeRoom[]): string | null {
  const helps = (r: FindMeRoom): boolean => !r.answered && r.shares && r.byCard();
  const now = rooms.find((r) => r.roomId === standing);
  if (now && helps(now)) return now.roomId;
  let room: string | null = null;
  let last = -Infinity;
  for (const r of rooms) {
    if (r.asked === null || r.asked <= last || !r.late || r.home || !helps(r)) continue;
    room = r.roomId;
    last = r.asked;
  }
  return room;
}

/** What the offer would turn on for the node that answers, or none where it
 *  is not offered. `shell`: the page runs in the desktop app, and the app has
 *  said that its window can show a new wallet's 24 words (main.ts asks it
 *  before the offer is made).
 *
 *  None on a test network (LIST ME starts on there, and the node keeps a
 *  wallet by itself), with Chia off on this computer, and on a network or
 *  from a node this page cannot read. None once the player chose: a LIST ME
 *  that is on needs nothing, and one they turned off stays off. None for a
 *  switch that could not be read, which the Network rows mend. And none for
 *  a wallet that this step should not bring on by itself: one from before
 *  that is switched off, a raw key from before the 24 words, one the node's
 *  environment holds off, a build that only reads the chain, an older node,
 *  or a new one with no desktop app to show its words. */
export function findMeNeeds(fp: LocalFingerprint | null | undefined, shell: boolean): FindMeNeeds | null {
  if (!fp) return null;
  const net = fp.chia_net;
  const listing = fp.chia_listing;
  const w = fp.chia_wallet;
  if (!net || net.test || fp.chia_lane?.off || !listing || !w) return null;
  if (listing.on || listing.chosen || listing.damaged) return null;
  if (w.state === 'on') return 'listing';
  if (w.state !== 'ready' || w.seed || w.legacy || w.mnemonic !== true) return null;
  if (!shell || mintsOnlyInApp(net, w)) return null;
  return 'wallet';
}

/** A turn in flight: what was confirmed, and the step it is at. */
export interface FindMeTurn {
  needs: FindMeNeeds;
  step: FindMeStep;
}

/** A turn that did not finish: the step it ended at, whether this step made
 *  an SSF wallet (or the node answered that it did), and what there is to
 *  say. `unknown`: no node answered afterwards, so what came on is not known,
 *  which is over once one answers again. `late`: the page gave up waiting for
 *  the wallet's turn, and the node may still finish it. */
export interface FindMeFailure {
  at: FindMeStep;
  madeWallet: boolean;
  error: string;
  unknown?: true;
  late?: true;
}

/** Whether the words of a turn that did not finish still hold for the node
 *  that answers now: not once LIST ME is on there, whoever turned it on; not
 *  that the wallet could not be made, beside one that is on; and not that it
 *  is unknown what came on. */
export function findMeFailureStands(failed: FindMeFailure, fp: LocalFingerprint): boolean {
  if (failed.unknown || fp.chia_listing?.on) return false;
  return !(failed.at === 'wallet' && fp.chia_wallet?.state === 'on');
}

/** The page's own part: the offer stands for a room, CONFIRM is armed, a
 *  turn is in flight, and the last turn's failure. `app`: the page runs in
 *  the desktop app, whatever the app has said of a new wallet's words. */
export interface FindMeUi {
  app: boolean;
  offered: boolean;
  armed: boolean;
  turning: FindMeTurn | null;
  failed: FindMeFailure | null;
}

/** What the switch does when tapped: `arm` shows the warning and CONFIRM,
 *  `confirm` turns both on. */
export type FindMeAct = 'arm' | 'confirm';

export interface FindMeView {
  /** Why it is offered and what it does. None under CONFIRM, where the
   *  warning stands in its place: the player read it before the tap, and
   *  the two together are taller than the phone's screen. */
  text: string | null;
  /** What it turns on and what that shows the world, before CONFIRM. */
  warning: string | null;
  /** Why the last turn failed. */
  error: string | null;
  /** The switch. None: the panel is not shown. `busy` marks it inert while
   *  a turn is in flight (it keeps focus, unlike `disabled`). */
  button: { act: FindMeAct; label: string; danger: boolean; busy: boolean } | null;
  /** Whether NOT NOW stands beside it: not while a turn is in flight. */
  later: boolean;
}

const LIST_ME_WHERE = '⚙️ SETTINGS → 🌐 NETWORK';
const BANK = '🏦 BANK';
const WALLET_WHERE = `the SpacePhone's ${BANK}`;
/** The one control that shows a wallet's 24 words here, and where it is. */
const WORDS_WHERE = `${BACKUP_WINDOW_LABEL} in ${WALLET_WHERE}`;

/** Whether the SSF wallet that is on has 24 words the player has not marked
 *  saved, and the Bank has the button that shows them (bankBackup.ts
 *  `backupMode`): the page runs in the desktop app (`shell`), and the app
 *  started the node. For a node it did not start the Bank has no such button,
 *  and says itself what to do. */
export function wordsOwed(fp: LocalFingerprint | null | undefined, shell: boolean): boolean {
  const w = fp?.chia_wallet;
  return w?.state === 'on' && w.mnemonic === true && w.backed_up !== true && backupMode(fp, shell) === 'native';
}

/** A reason in this app's own words. The node, the Bank and LIST ME say
 *  "your station node"; here that is the node on the player's computer, the
 *  station being the one they are all in. The full stop goes: the sentence
 *  around it has one. */
const plainly = (why: string): string =>
  why
    .replace(/\b(your|this) station node\b/gi, (said) => (/^[A-Z]/.test(said) ? 'The node on your computer' : 'the node on your computer'))
    .replace(/\bstation node\b/gi, 'node')
    .replace(/[\s.]+$/, '');

/** Why the offer stands, and what the button does. `owed`: an SSF wallet is
 *  on whose 24 words want writing down ([`wordsOwed`]), as after a turn that
 *  made it and went no further, or one that ran on after the page had given
 *  it up: said here, by what the node holds, for as long as it is so. */
export function findMeOffer(needs: FindMeNeeds, owed = false): string {
  const reach = 'A room you asked for has not answered yet. The computer that invited you may sit behind a router that yours cannot get through by itself. Your computer keeps trying, and it can also knock on that computer through Chia, so that it calls yours back.';
  return needs === 'wallet'
    ? `${reach} A knock is written only once you have an SSF wallet and LIST ME is on. LET FRIENDS FIND ME sets up both in one step.`
    : `${reach} A knock is written only while LIST ME is on. LET FRIENDS FIND ME turns it on.${owed ? wordsLine('owed') : ''}`;
}

/** What LIST ME writes and shows: what its own warning says (listMe.ts
 *  `listMeWarning`) for a network of real coins, in fewer words. */
const listed = (held: boolean): string =>
  `your computer writes its Phone Book listing on the chain about once a week, and a knock on a computer it cannot reach, as for this invite. Each is from a key of its own, paid by the lobby dish and never by your SSF wallet. Only holders of your contact card, and a computer yours knocks on, can read your addresses. Anyone can see that some Star Station computer wrote, and when; the Chia full nodes your computer talks to see its IP address; and what is written stays on the chain.${
    held ? " While SSF_CHIA_FINDABLE=0 in your computer's environment holds its listing off, only the knocks are written." : ''
  }`;

/** What CONFIRM turns on and what that shows the world, a paragraph for
 *  each (index-inline.css keeps the line breaks). It carries what the
 *  Bank's CREATE says of a new wallet (bankWallet.ts) and what LIST ME says
 *  of the listing and the knocks (listMe.ts), and where each is turned off
 *  again, short enough to stand on the phone's screen whole with its
 *  switch. `held`: the node's environment holds the listing off
 *  (`SSF_CHIA_FINDABLE=0`), so only the knocks are written. */
export function findMeWarning(net: ChiaNetwork, needs: FindMeNeeds, held = false): string {
  const ask = `Let friends find you on ${net.name}? This turns`;
  if (needs === 'listing') {
    return `${ask} LIST ME on: ${listed(held)}\nTurn it off again in ${LIST_ME_WHERE}. Tap CONFIRM.`;
  }
  return [
    `${ask} two things on.`,
    '1. An SSF wallet: your computer makes a new key from 24 words, keeps them on this computer, and opens a window with the words for you to write down. Whoever has those words has the wallet. It starts empty and needs no coin.',
    `2. LIST ME: ${listed(held)}`,
    `Turn LIST ME off again in ${LIST_ME_WHERE}, the wallet in ${BANK}. Tap CONFIRM.`,
  ].join('\n');
}

const NONE: FindMeView = { text: null, warning: null, error: null, button: null, later: false };

/** What the panel under ACCESS's feedback line shows. Nothing while no
 *  invite went unanswered, and nothing where the offer does not stand for
 *  the node that answers ([`findMeNeeds`]). A turn in flight keeps its busy
 *  button whatever the fingerprint reads meanwhile: the wallet it has just
 *  made must not take the panel from under the second step. */
export function findMeView(fp: LocalFingerprint | null | undefined, shell: boolean, ui: FindMeUi): FindMeView {
  if (!ui.offered) return NONE;
  const owed = wordsOwed(fp, ui.app);
  if (ui.turning) {
    return {
      text: findMeOffer(ui.turning.needs, owed),
      warning: null,
      error: null,
      button: { act: 'confirm', label: ui.turning.step === 'wallet' ? 'MAKING YOUR WALLET…' : 'LISTING…', danger: false, busy: true },
      later: false,
    };
  }
  const needs = findMeNeeds(fp, shell);
  const net = fp?.chia_net;
  if (!needs || !net) return NONE;
  const error = ui.failed?.error ?? null;
  if (ui.armed) {
    return {
      text: null,
      warning: findMeWarning(net, needs, fp?.chia_listing?.held === true),
      error,
      button: { act: 'confirm', label: '⚠ CONFIRM', danger: true, busy: false },
      later: true,
    };
  }
  return { text: findMeOffer(needs, owed), warning: null, error, button: { act: 'arm', label: 'LET FRIENDS FIND ME', danger: false, busy: false }, later: true };
}

/** The strip of ACCESS left above a panel that is shown from its top. */
export const FIND_ME_EDGE = 6;

/** Where ACCESS scrolls to for the offer. `top` and `height` are the
 *  panel's within the view's content, `view` is the height of the view
 *  itself. A panel that fits is shown whole, in the middle, with the
 *  feedback line above it; one that does not, as CONFIRM's warning may not,
 *  is shown from its top, so the warning is read from its start down to the
 *  switch. The view's own scroll takes the answer and clamps it. */
export function findMeScrollTop(top: number, height: number, view: number): number {
  const fits = height <= view;
  return Math.max(0, Math.round(fits ? top - (view - height) / 2 : top - FIND_ME_EDGE));
}

/** Whether the player answered the offer before on this computer. A
 *  storage that cannot be read counts as not asked. */
export function findMeAsked(store: Pick<Storage, 'getItem'> | null | undefined): boolean {
  try {
    return store?.getItem(FIND_ME_ASKED_KEY) === '1';
  } catch {
    return false;
  }
}

/** Keep the player's answer, so the offer is not made again here. A storage
 *  that refuses the write keeps nothing: the page's own memory holds for
 *  the run. */
export function markFindMeAsked(store: Pick<Storage, 'setItem'> | null | undefined): void {
  try {
    store?.setItem(FIND_ME_ASKED_KEY, '1');
  } catch {
    // privacy mode, a full quota: asked again in another run
  }
}

/** The page's refusal of a CONFIRM that stands for nothing: the node that
 *  answers is not the one whose warning was read, or the offer no longer
 *  stands for it. Like every line of a failure it names no button of the
 *  offer: while the offer stands they are right under the line, and once it
 *  is gone the line is ACCESS's to keep, with no such button. */
export const FIND_ME_NOT_CONFIRMED = 'That was not confirmed for the node that answers now and its network, or it is no longer needed: nothing was turned on.';

/** The page's own words for a request that never reached the node. */
const NO_ANSWER = 'the node on your computer could not be reached';

/** LIST ME was not asked for, and is as it was: off as a rule, but the player
 *  may have turned it on in the Network rows while the wallet's turn ran. */
export const findMeWalletFailed = (why: string): string => `Your SSF wallet could not be made: ${plainly(why)}. LIST ME was left as it was.`;
/** The node answered that the wallet is on, and its fingerprint does not
 *  show one: LIST ME is not asked for, and the Bank says what is there. */
export const FIND_ME_WALLET_UNSEEN = `Your computer answered that it made the SSF wallet, but it does not show one on now, so LIST ME was left as it was. Look in ${WALLET_WHERE}: if a wallet is on there, write down its 24 words (${BACKUP_WINDOW_LABEL}). LIST ME's switch is in ${LIST_ME_WHERE}.`;
/** No node answered after the wallet's turn, or none in time for the page
 *  (`late`): it may have made one, or be making one still. */
export const FIND_ME_WALLET_UNKNOWN = `It is not known yet whether your SSF wallet was made, so LIST ME was left as it was. Look in ${WALLET_WHERE} in a minute: if a wallet is on there, write down its 24 words (${BACKUP_WINDOW_LABEL}).`;
export const findMeListFailed = (why: string): string => `LIST ME could not be turned on: ${plainly(why)}.`;
/** The wallet came on and LIST ME did not: the wallet stays, and its words
 *  want writing down ([`findMeFailureText`]). */
export const findMeListFailedAfterWallet = (why: string): string =>
  `Your SSF wallet is made, but LIST ME could not be turned on: ${plainly(why)}. Turn it on in ${LIST_ME_WHERE}.`;
/** LIST ME was turned on and off again elsewhere while the wallet was being
 *  made: the player's own word on it, so it is not turned on. */
export const FIND_ME_LEFT_OFF = `Your SSF wallet is made. LIST ME was turned off in ${LIST_ME_WHERE} meanwhile, so it was left off.`;
/** No node answered after LIST ME's turn: it may be on. */
export const findMeListUnknown = (madeWallet: boolean): string =>
  `Your computer stopped answering, so it is not known yet whether LIST ME came on: look in ${LIST_ME_WHERE} in a minute.${madeWallet ? ` Your SSF wallet is made: write down its 24 words (${WORDS_WHERE}).` : ''}`;

/** Where a wallet's 24 words stand as ACCESS speaks of them. `none`: this
 *  step made no wallet, and there is nothing to say. `owed`: it made none,
 *  and the words of the one that is on are not marked saved ([`wordsOwed`]),
 *  as after a first try that ended with the wallet. `open`: the desktop
 *  app's window with a new wallet's words is out. `bank`: the player opens
 *  it from the Bank. Otherwise what the window answered, once it closed or
 *  would not open (nativeShell.ts). */
export type FindMeWords = 'none' | 'owed' | 'open' | 'bank' | NativeBackupAnswer;

function wordsLine(words: FindMeWords): string {
  if (words === 'none') return '';
  if (words === 'owed') return ` Your SSF wallet's 24 words still want writing down: ${WORDS_WHERE}.`;
  if (words === 'open') return ` Write down the 24 words in the window that opened. Once you mark them saved there, they are not shown again; until then, ${WORDS_WHERE} opens it again.`;
  if (words === 'saved' || words === 'already_saved') return ' Its 24 words are marked saved.';
  if (words === 'bank' || words === 'closed') return ` Write down the wallet's 24 words: ${WORDS_WHERE}.`;
  return ` ${plainly(BACKUP_WINDOW_LINES[words])}. The wallet's 24 words still want writing down: ${WORDS_WHERE}.`;
}

/** What ACCESS's feedback line says of a turn that did not finish, once the
 *  panel is gone or does not stand: the words of the wallet that is on, made
 *  by it or before it, are asked for with it until they are marked saved. The
 *  panel shows the failure alone, since its offer asks for the words
 *  ([`findMeOffer`]). */
export function findMeFailureText(failed: FindMeFailure, fp: LocalFingerprint | null | undefined, shell: boolean): string {
  return failed.at === 'listing' && wordsOwed(fp, shell) ? `${failed.error}${wordsLine(failed.madeWallet ? 'bank' : 'owed')}` : failed.error;
}

/** What is left to say of an SSF wallet whose 24 words want writing down
 *  ([`wordsOwed`]) where the offer, which asked for them, stands no longer:
 *  after NOT NOW, and when it goes by itself, the room having answered, say.
 *  Nothing where none do. */
export function findMeWordsLeft(fp: LocalFingerprint | null | undefined, shell: boolean): string {
  return wordsOwed(fp, shell) ? `Your SSF wallet is on: write down its 24 words (${WORDS_WHERE}).` : '';
}

/** What the panel said that still holds when the offer goes by itself, the
 *  room having answered, say: why the turn before failed, with the words that
 *  want writing down, or those words alone. A LIST ME that could not be turned
 *  on is no news once the player has turned it off by hand (`chose`). That it
 *  was left off because they had is, and nothing else tells them. `saved`: it
 *  is said anew, the words being marked saved by now, and a failure that is over
 *  ([`findMeFailureStands`]) is not said again, as that it is not known whether
 *  a wallet was made. */
export function findMeLeft(failed: FindMeFailure | null, chose: boolean, fp: LocalFingerprint | null | undefined, shell: boolean, saved = false): string {
  const over = !!failed && saved && !!fp && !findMeFailureStands(failed, fp);
  return failed && !over && (!chose || failed.error === FIND_ME_LEFT_OFF) ? findMeFailureText(failed, fp, shell) : findMeWordsLeft(fp, shell);
}

/** Where the room of the invite stands when the turn is done: the list waits
 *  for it, the player waits in it, or it has answered meanwhile, there or
 *  around them. `gone`: its pass was removed. */
export type FindMeRoomNow = 'listed' | 'inside' | 'ready' | 'here' | 'gone';

const ROOM_NEXT: Record<FindMeRoomNow, string> = {
  listed: 'when the room answers it reads READY under ROOMS, and ENTER takes you in.',
  inside: 'when the room answers, it comes up around you.',
  ready: ' The room you asked for has answered meanwhile: it reads READY under ROOMS, and ENTER takes you in.',
  here: ' The room you asked for has answered meanwhile.',
  gone: '',
};

/** What ACCESS says once both are on. `words`: where the wallet's words
 *  stand, this step having made it or not ([`FindMeWords`]). The computer
 *  that is knocked on reads the knocks for the rooms its own player has been
 *  in since they started the game (chia_watch.rs, by each room's live cap). */
export function findMeDone(net: ChiaNetwork, room: FindMeRoomNow, words: FindMeWords = 'none'): string {
  const on = `${words === 'none' || words === 'owed' ? 'LIST ME is on' : 'Your SSF wallet is made and LIST ME is on'} for ${net.name}.${wordsLine(words)}`;
  if (room !== 'listed' && room !== 'inside') return `${on}${ROOM_NEXT[room]}`;
  return `${on} Your computer knocks on that room through Chia once its direct tries have run out. If whoever invited you has the game running, and has been in that room since they started it, that usually takes ten to twenty minutes, so keep yours open: ${ROOM_NEXT[room]}`;
}

/** What ACCESS says after NOT NOW, by what the node holds: a turn that ended
 *  half-way may have left a wallet on, whose words want writing down. Of a
 *  wallet that does not show on it says where it is turned on, and not that
 *  nothing was. Where the turn before NOT NOW (`failed`) may have made one
 *  all the same, or may be making one still, it asks for its words too. Said
 *  anew later, once those are marked saved, it finds LIST ME on where the player
 *  has turned it on by hand since. */
export function findMeLater(fp: LocalFingerprint | null | undefined, shell: boolean, failed: FindMeFailure | null = null): string {
  const listMe = `LIST ME ${fp?.chia_listing?.on ? 'is on' : 'stays off'}, and this is not offered again. Its switch is in ${LIST_ME_WHERE}`;
  if (fp?.chia_wallet?.state === 'on') return `${listMe}. ${findMeWordsLeft(fp, shell)}`.trimEnd();
  const maybe = failed?.at === 'wallet' && (failed.late || failed.unknown || failed.madeWallet);
  return `${listMe}, the SSF wallet's in ${WALLET_WHERE}.${maybe ? ` If a wallet is on there, write down its 24 words (${BACKUP_WINDOW_LABEL}).` : ''}`;
}

/** The hint shown over the room when the offer is made while ACCESS is not
 *  on screen. */
export const FIND_ME_HINT = 'A room you asked for has not answered yet. Open 🚪 ACCESS on your SpacePhone for a way to let it find you.';

/** The hint shown over the room when a turn ends while ACCESS is not on
 *  screen, where its line could not be read: a wallet's words want writing
 *  down (`words` as for [`findMeDone`]), and a turn that did not finish says
 *  why in ACCESS. */
export function findMeEndHint(ok: boolean, words: FindMeWords = 'none'): string {
  if (!ok) return 'LET FRIENDS FIND ME did not finish. Open 🚪 ACCESS on your SpacePhone to see what happened.';
  if (words === 'none') return 'LIST ME is on. Your computer can now knock through Chia on a room it cannot reach directly.';
  return words === 'owed' ? `LIST ME is on.${wordsLine(words)}` : `LIST ME is on. Write down your new SSF wallet's 24 words: ${WORDS_WHERE}.`;
}

/** When the room of the invite is asked for once more after LIST ME came on.
 *  A computer is dialed once at a time, so the ask at the turn's end starts no
 *  dial while the node dials that computer already. A dial that nobody answers
 *  ends in the knock all the same, whatever room it was begun for
 *  (`rooms_waiting_on` in the node's main.rs). Only the three minutes for which
 *  the node's watcher holds to an address it has read on the chain
 *  (`HOLD_WINDOW` in chia_watch.rs) end without one, so the second ask comes
 *  after those. */
export const FIND_ME_ASK_AGAIN_MS = 200_000;

/** How often, and how far apart, the fingerprint is read after a turn while
 *  no node answers: one read that was missed does not decide what is said. */
export const FIND_ME_READS = 3;
export const FIND_ME_READ_AGAIN_MS = 3_000;

/** What a CONFIRM needs from its page. `armedFor` is what the warning was
 *  read for; `turnWallet` and `turnListMe` are bankWallet.ts's and
 *  listMe.ts's requests to the node, each of which names it, so that no other
 *  node and no other network takes one; `refresh` reads the node's fingerprint
 *  again, which `fingerprint` then returns; `step` is told as each turn
 *  starts, for the button; `pause` waits between two reads. */
export interface FindMeDeps {
  armedFor: ListMeTarget | null;
  shell: boolean;
  fingerprint(): LocalFingerprint | null | undefined;
  turnWallet(target: ListMeTarget): Promise<TurnResult>;
  turnListMe(target: ListMeTarget): Promise<TurnResult>;
  refresh(): Promise<unknown>;
  step?(step: FindMeStep): void;
  pause?(ms: number): Promise<unknown>;
}

/** How a CONFIRM ended. `madeWallet`: this step brought an SSF wallet on,
 *  or the node answered that it did, whether or not LIST ME followed: its
 *  words want writing down. */
export type FindMeResult = { ok: true; madeWallet: boolean } | ({ ok: false } & FindMeFailure);

/** CONFIRM, start to end: the wallet first where there is none, then LIST
 *  ME, for the node and the network the warning was read for and no other.
 *  The fingerprint is read again after each turn, and what the node then
 *  holds decides, not what the request answered: a turn that timed out and
 *  went through all the same counts as done, and one that answered yes on
 *  another node does not. A node that does not answer is read again a few
 *  times, and one that stays silent leaves what came on unknown, and said
 *  so. LIST ME is not asked for unless the wallet is on, nor where the player
 *  has turned it themselves while the wallet was being made (in the Network
 *  rows, or in another window): on, there is nothing left to do, and off it
 *  stays off. Never throws. */
export async function letFriendsFindMe(d: FindMeDeps): Promise<FindMeResult> {
  const armedFor = d.armedFor;
  const needs = findMeNeeds(d.fingerprint(), d.shell);
  if (!needs || !armedFor || !listMeStands(armedFor, d.fingerprint())) {
    return { ok: false, at: needs ?? 'listing', madeWallet: false, error: FIND_ME_NOT_CONFIRMED };
  }
  const pause = d.pause ?? ((ms: number) => new Promise((done) => setTimeout(done, ms)));
  const reread = async (): Promise<LocalFingerprint | null | undefined> => {
    for (let reads = 1; ; reads++) {
      try {
        await d.refresh();
      } catch {
        // the next read, or the next fingerprint round
      }
      const fp = d.fingerprint();
      if (fp || reads >= FIND_ME_READS) return fp;
      await pause(FIND_ME_READ_AGAIN_MS);
    }
  };
  let madeWallet = false;
  if (needs === 'wallet') {
    d.step?.('wallet');
    let turned: TurnResult;
    try {
      turned = await d.turnWallet(armedFor);
    } catch {
      turned = { ok: false, error: NO_ANSWER };
    }
    const after = await reread();
    madeWallet = listMeStands(armedFor, after) && after?.chia_wallet?.state === 'on';
    if (!madeWallet) {
      if (!after) return { ok: false, at: 'wallet', madeWallet: turned.ok, error: FIND_ME_WALLET_UNKNOWN, unknown: true };
      // Given up by the page, and the node may still finish it: not that it
      // could not be made.
      if (!turned.ok && turned.late) return { ok: false, at: 'wallet', madeWallet: false, error: FIND_ME_WALLET_UNKNOWN, late: true };
      // A yes that the fingerprint does not bear out may still have made a
      // wallet: said so, and the page looks for its words to show.
      return { ok: false, at: 'wallet', madeWallet: turned.ok, error: turned.ok ? FIND_ME_WALLET_UNSEEN : findMeWalletFailed(turned.error) };
    }
    const listing = after?.chia_listing;
    if (listing?.on) return { ok: true, madeWallet };
    if (listing?.chosen) return { ok: false, at: 'listing', madeWallet, error: FIND_ME_LEFT_OFF };
  }
  d.step?.('listing');
  let turned: TurnResult;
  try {
    turned = await d.turnListMe(armedFor);
  } catch {
    turned = { ok: false, error: NO_ANSWER };
  }
  const after = await reread();
  if (listMeStands(armedFor, after) && after?.chia_listing?.on === true) return { ok: true, madeWallet };
  if (!after) return { ok: false, at: 'listing', madeWallet, error: findMeListUnknown(madeWallet), unknown: true };
  const why = turned.ok ? 'the node on your computer does not show it on' : turned.error;
  return { ok: false, at: 'listing', madeWallet, error: madeWallet ? findMeListFailedAfterWallet(why) : findMeListFailed(why) };
}
