/**
 * 🤝 LET FRIENDS FIND ME in the SpacePhone's ACCESS: when it is offered, what
 * it says before CONFIRM, how a CONFIRM runs the wallet's turn and LIST ME's
 * in their order, and main.ts's, roomPasses.ts's and index.html's wiring.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { BACKUP_IDLE, BACKUP_WINDOW_LABEL, bankBackupView } from './bankBackup';
import { turnSsfWallet, type TurnResult } from './bankWallet';
import { MAINNET, TESTNET11 } from './chiaNetwork';
import {
  FIND_ME_ASKED_KEY, FIND_ME_ASK_AGAIN_MS, FIND_ME_BUTTON_ID, FIND_ME_EDGE, FIND_ME_HINT, FIND_ME_LATER_ID, FIND_ME_LEFT_OFF, FIND_ME_NOT_CONFIRMED, FIND_ME_PANEL_ID, FIND_ME_READ_AGAIN_MS, FIND_ME_READS,
  FIND_ME_WALLET_UNKNOWN, FIND_ME_WALLET_UNSEEN,
  findMeAsked, findMeDone, findMeEndHint, findMeFailureStands, findMeFailureText, findMeLater, findMeLeft, findMeListFailed, findMeListFailedAfterWallet, findMeListUnknown, findMeNeeds,
  findMeOffer, findMeRoom, findMeScrollTop, findMeView, findMeWalletFailed, findMeWarning, findMeWordsLeft,
  invitesByCard, letFriendsFindMe, markFindMeAsked, wordsOwed, type FindMeFailure, type FindMeRoom, type FindMeRoomNow, type FindMeStep, type FindMeUi, type FindMeWords,
} from './findMe';
import { turnListMe, type ListMeTarget } from './listMe';
import { NATIVE_BACKUP_ANSWERS } from './nativeShell';
import type { ChiaListing, ChiaWalletSwitch, LocalFingerprint } from './nodeFingerprint';

const BASE: LocalFingerprint = { hex: '00'.repeat(32), base64: 'A'.repeat(43) + '=', port: 4443, iroh_node_id: 'node-a', chia_net: MAINNET };
const FOR_MAINNET: ListMeTarget = { net: 'mainnet', node: 'node-a' };
/** LIST ME as a newcomer's node has it where the coins are real: off, and never chosen. */
const NEVER_CHOSEN: ChiaListing = { on: false, chosen: false, dish: true };
const LISTED: ChiaListing = { on: true, chosen: true, dish: true };
/** No wallet yet, on a node the desktop app started: it can make one and show its words. */
const NO_WALLET: ChiaWalletSwitch = { state: 'ready', mnemonic: true, backup: 'native' };
const WALLET_ON: ChiaWalletSwitch = { state: 'on', mnemonic: true, stays: true, backup: 'native' };
/** The same, its 24 words written down and marked saved. */
const SAVED: ChiaWalletSwitch = { ...WALLET_ON, backed_up: true };
/** Where ACCESS says that a wallet's words are shown. */
const IN_BANK = "OPEN BACKUP WINDOW in the SpacePhone's 🏦 BANK";
const fp = (over: Partial<LocalFingerprint> = {}): LocalFingerprint => ({ ...BASE, chia_listing: NEVER_CHOSEN, chia_wallet: NO_WALLET, ...over });

const IDLE: FindMeUi = { app: true, offered: true, armed: false, turning: null, failed: null };
/** A failure whose words are given. */
const failed = (over: Partial<FindMeFailure> = {}): FindMeFailure => ({ at: 'listing', madeWallet: false, error: 'why', ...over });
const NONE = { text: null, warning: null, error: null, button: null, later: false };
const OFFER = { act: 'arm', label: 'LET FRIENDS FIND ME', danger: false, busy: false };
const CONFIRM = { act: 'confirm', label: '⚠ CONFIRM', danger: true, busy: false };

/** The game's name aside, a text that calls a player's machine anything but their computer. */
const otherNames = (text: string): RegExpMatchArray | null => text.replace(/Star Station/g, '').match(/station|\bnode\b|\bhost\b/i);

describe('invitesByCard', () => {
  const card = { nodeId: 'host', ck: 'Y2s=', kxPk: 'ab', issuedAt: 100, sig: 'ff' };

  it('is a pass that carries the contact card of one of its computers', () => {
    expect(invitesByCard({ memberHints: [{ irohNodeId: 'host', nodeCard: card }] })).toBe(true);
    expect(invitesByCard({ memberHints: [{ irohNodeId: 'other' }, { irohNodeId: 'host', nodeCard: card }] })).toBe(true);
  });

  it('is not a pass to a public room, which carries none, nor one whose card is for another computer or cannot be read', () => {
    expect(invitesByCard(null)).toBe(false);
    expect(invitesByCard(undefined)).toBe(false);
    expect(invitesByCard({})).toBe(false);
    expect(invitesByCard({ memberHints: [] })).toBe(false);
    expect(invitesByCard({ memberHints: [{ irohNodeId: 'host' }] })).toBe(false);
    expect(invitesByCard({ memberHints: [{ irohNodeId: 'other', nodeCard: card }] })).toBe(false);
    expect(invitesByCard({ memberHints: [{ irohNodeId: 'host', nodeCard: { ...card, sig: '' } }] })).toBe(false);
  });
});

describe('findMeRoom', () => {
  /** A room the player asked for by a private invite, which has had its time and gave no answer. */
  const room = (roomId: string, over: Partial<FindMeRoom> = {}): FindMeRoom => ({ roomId, asked: 100, late: true, answered: false, home: false, shares: true, byCard: () => true, ...over });

  it('is the room the player asked for last among those that had their time and gave no answer', () => {
    expect(findMeRoom(null, [])).toBeNull();
    expect(findMeRoom(null, [room('a')])).toBe('a');
    expect(findMeRoom(null, [room('a', { asked: 100 }), room('b', { asked: 300 }), room('c', { asked: 200 })])).toBe('b');
    // An invite pasted later that is still loading, or has answered, takes it from none before it.
    expect(findMeRoom(null, [room('a', { asked: 100 }), room('b', { asked: 300, late: false })])).toBe('a');
    expect(findMeRoom(null, [room('a', { asked: 100 }), room('b', { asked: 300, answered: true })])).toBe('a');
  });

  it('is none that the player did not ask for, that is their home, or where a knock could not help', () => {
    const not: Partial<FindMeRoom>[] = [{ asked: null }, { late: false }, { answered: true }, { home: true }, { shares: false }, { byCard: () => false }];
    for (const over of not) expect(findMeRoom(null, [room('a', over)]), JSON.stringify(over)).toBeNull();
    for (const over of not) expect(findMeRoom(null, [room('a', { ...over }), room('b', { asked: 1 })]), JSON.stringify(over)).toBe('b');
  });

  it('stays with the room it stands for while a knock could help there, whatever is asked for after it', () => {
    const others = [room('b', { asked: 300 })];
    expect(findMeRoom('a', [room('a'), ...others])).toBe('a');
    // Its wait began anew (the player went to another room), or their half hour is over: it stands all the same.
    expect(findMeRoom('a', [room('a', { late: false }), ...others])).toBe('a');
    expect(findMeRoom('a', [room('a', { asked: null }), ...others])).toBe('a');
  });

  it('goes on to another such room when that one answered, lost its pass or its Share Card, and is over with none left', () => {
    for (const over of [{ answered: true }, { shares: false }, { byCard: () => false }]) {
      expect(findMeRoom('a', [room('a', over), room('b')]), JSON.stringify(over)).toBe('b');
      expect(findMeRoom('a', [room('a', over), room('b', { late: false })]), JSON.stringify(over)).toBeNull();
    }
    expect(findMeRoom('a', [room('b')])).toBe('b');
    expect(findMeRoom('a', [])).toBeNull();
  });

  it('reads the pass of no room that is out of the question anyway', () => {
    const read: string[] = [];
    const watched = (roomId: string, over: Partial<FindMeRoom> = {}): FindMeRoom => room(roomId, { byCard: () => { read.push(roomId); return true; }, ...over });
    findMeRoom(null, [watched('a', { asked: null }), watched('b', { late: false }), watched('c', { answered: true }), watched('d', { shares: false }), watched('e', { home: true }), watched('f')]);
    expect(read).toEqual(['f']);
  });
});

describe('findMeNeeds', () => {
  it('is the wallet and LIST ME for a newcomer in the desktop app, and LIST ME alone beside a wallet that is on', () => {
    expect(findMeNeeds(fp(), true)).toBe('wallet');
    expect(findMeNeeds(fp({ chia_wallet: WALLET_ON }), true)).toBe('listing');
    // A wallet that is on needs no window: LIST ME is offered in a browser page too.
    expect(findMeNeeds(fp({ chia_wallet: WALLET_ON }), false)).toBe('listing');
    expect(findMeNeeds(fp({ chia_wallet: { state: 'on' } }), false)).toBe('listing');
    // The environment holding the listing off leaves the knocks, which are what the invite needs.
    expect(findMeNeeds(fp({ chia_listing: { ...NEVER_CHOSEN, held: true } }), true)).toBe('wallet');
  });

  it('is nothing while no node answers, on a test network, on a network the page does not know, and with Chia off', () => {
    for (const none of [null, undefined]) expect(findMeNeeds(none, true)).toBeNull();
    expect(findMeNeeds(fp({ chia_net: TESTNET11 }), true)).toBeNull();
    expect(findMeNeeds(fp({ chia_net: TESTNET11, chia_wallet: WALLET_ON }), true)).toBeNull();
    expect(findMeNeeds(fp({ chia_net: null }), true)).toBeNull();
    expect(findMeNeeds(fp({ chia_net: undefined }), true)).toBeNull();
    expect(findMeNeeds(fp({ chia_lane: { off: true, source: 'setting', setting: 'off' } }), true)).toBeNull();
    expect(findMeNeeds(fp({ chia_lane: { off: false, setting: 'on' } }), true)).toBe('wallet');
  });

  it('is nothing once the player chose, and for a LIST ME switch that is on, damaged or not there', () => {
    expect(findMeNeeds(fp({ chia_listing: LISTED }), true)).toBeNull();
    // Turned off by the player: it stays off.
    expect(findMeNeeds(fp({ chia_listing: { on: false, chosen: true, dish: true } }), true)).toBeNull();
    expect(findMeNeeds(fp({ chia_listing: { on: false, chosen: false, damaged: true, dish: true } }), true)).toBeNull();
    // An older node, or a build that only reads the chain.
    expect(findMeNeeds(fp({ chia_listing: undefined }), true)).toBeNull();
    expect(findMeNeeds(fp({ chia_wallet: undefined }), true)).toBeNull();
    for (const chia_wallet of [WALLET_ON, NO_WALLET]) expect(findMeNeeds(fp({ chia_listing: LISTED, chia_wallet }), true)).toBeNull();
  });

  it('makes no wallet that this step should not bring on by itself', () => {
    const not: ChiaWalletSwitch[] = [
      { state: 'unbuilt' },
      { state: 'off', backup: 'native' },
      // One from before, switched off: the Bank turns it back on, under its own words.
      { ...NO_WALLET, seed: true },
      // A raw key from before the 24 words: turning on retires it.
      { ...NO_WALLET, legacy: true },
      // An older node, whose key cannot be written down.
      { state: 'ready', backup: 'native' },
      // No desktop app channel to the node: nothing here can show the words.
      { state: 'ready', mnemonic: true },
      { state: 'ready', mnemonic: true, backup: 'page' },
      { state: 'ready', mnemonic: true, backup: 'none' },
    ];
    for (const chia_wallet of not) expect(findMeNeeds(fp({ chia_wallet }), true), JSON.stringify(chia_wallet)).toBeNull();
    // Nor from a page outside the desktop app, whose window it is.
    expect(findMeNeeds(fp(), false)).toBeNull();
  });
});

describe('findMeOffer and findMeWarning', () => {
  it('says why it is offered, and what the button does', () => {
    const wallet = findMeOffer('wallet');
    const listing = findMeOffer('listing');
    for (const text of [wallet, listing]) {
      expect(text).toContain('A room you asked for has not answered yet.');
      expect(text).toContain('Your computer keeps trying, and it can also knock on that computer through Chia, so that it calls yours back.');
      expect(otherNames(text)).toBeNull();
    }
    expect(wallet).toContain('A knock is written only once you have an SSF wallet and LIST ME is on. LET FRIENDS FIND ME sets up both in one step.');
    expect(listing).toContain('A knock is written only while LIST ME is on. LET FRIENDS FIND ME turns it on.');
    expect(listing).not.toContain('wallet');
  });

  it('says before CONFIRM what a new wallet is, as the CREATE of the Bank does', () => {
    const text = findMeWarning(MAINNET, 'wallet');
    const parts = text.split('\n');
    // A paragraph for each of the two, the question before them and the way back after.
    expect(parts).toHaveLength(4);
    expect(parts[0]).toBe('Let friends find you on Chia mainnet? This turns two things on.');
    expect(parts[1]).toBe('1. An SSF wallet: your computer makes a new key from 24 words, keeps them on this computer, and opens a window with the words for you to write down. Whoever has those words has the wallet. It starts empty and needs no coin.');
    expect(parts[2].startsWith('2. LIST ME: your computer writes its Phone Book listing ')).toBe(true);
    expect(parts[3]).toBe('Turn LIST ME off again in ⚙️ SETTINGS → 🌐 NETWORK, the wallet in 🏦 BANK. Tap CONFIRM.');
    expect(otherNames(text)).toBeNull();
  });

  it('says before CONFIRM what LIST ME writes and shows, as its own switch does', () => {
    for (const needs of ['wallet', 'listing'] as const) {
      const text = findMeWarning(MAINNET, needs);
      expect(text).toContain('your computer writes its Phone Book listing on the chain about once a week, and a knock on a computer it cannot reach, as for this invite.');
      expect(text).toContain('Each is from a key of its own, paid by the lobby dish and never by your SSF wallet.');
      expect(text).toContain('Only holders of your contact card, and a computer yours knocks on, can read your addresses.');
      expect(text).toContain('Anyone can see that some Star Station computer wrote, and when; the Chia full nodes your computer talks to see its IP address; and what is written stays on the chain.');
      expect(text).not.toContain('SSF_CHIA_FINDABLE');
      expect(text.endsWith('Tap CONFIRM.')).toBe(true);
      // It names no address to pay into, and asks for no coin.
      expect(text).not.toMatch(/xch1|txch1|send|donat/i);
    }
    const listing = findMeWarning(MAINNET, 'listing');
    expect(listing.startsWith('Let friends find you on Chia mainnet? This turns LIST ME on: your computer writes ')).toBe(true);
    expect(listing.endsWith('\nTurn it off again in ⚙️ SETTINGS → 🌐 NETWORK. Tap CONFIRM.')).toBe(true);
    expect(listing).not.toContain('24 words');
    expect(otherNames(listing)).toBeNull();
  });

  it('says that only the knocks are written where the environment holds the listing off', () => {
    for (const needs of ['wallet', 'listing'] as const) {
      expect(findMeWarning(MAINNET, needs, true)).toContain("While SSF_CHIA_FINDABLE=0 in your computer's environment holds its listing off, only the knocks are written.");
      expect(findMeWarning(MAINNET, needs, false)).toBe(findMeWarning(MAINNET, needs));
    }
  });

  it('stays short enough to stand on the phone whole with its switch', () => {
    // About 46 signs to a line and 23 lines beside the header and the buttons (measured in the browser): a longer one opens with CONFIRM out of sight.
    const lines = (text: string): number => text.split('\n').reduce((n, part) => n + Math.ceil(part.length / 44), 0);
    expect(lines(findMeWarning(MAINNET, 'wallet'))).toBeLessThanOrEqual(22);
    expect(lines(findMeWarning(MAINNET, 'listing'))).toBeLessThanOrEqual(22);
  });
});

describe('findMeView', () => {
  it('shows nothing until an invite went unanswered, whatever else is so', () => {
    for (const node of [fp(), fp({ chia_wallet: WALLET_ON }), null]) {
      expect(findMeView(node, true, { app: true, offered: false, armed: true, turning: { needs: 'wallet', step: 'wallet' }, failed: failed() })).toEqual(NONE);
    }
  });

  it('offers the step, then CONFIRM under its warning, with NOT NOW beside both', () => {
    for (const [node, needs] of [[fp(), 'wallet'], [fp({ chia_wallet: SAVED }), 'listing']] as const) {
      expect(findMeView(node, true, IDLE)).toEqual({ text: findMeOffer(needs), warning: null, error: null, button: OFFER, later: true });
      // Under CONFIRM the warning stands in the offer text's place: the two together are taller than the phone's screen.
      expect(findMeView(node, true, { ...IDLE, armed: true })).toEqual({ text: null, warning: findMeWarning(MAINNET, needs), error: null, button: CONFIRM, later: true });
    }
    const held = findMeView(fp({ chia_listing: { ...NEVER_CHOSEN, held: true } }), true, { ...IDLE, armed: true });
    expect(held.warning).toBe(findMeWarning(MAINNET, 'wallet', true));
  });

  it("shows the last turn's failure beside the offer, and beside CONFIRM", () => {
    expect(findMeView(fp(), true, { ...IDLE, failed: failed() })).toEqual({ text: findMeOffer('wallet'), warning: null, error: 'why', button: OFFER, later: true });
    expect(findMeView(fp(), true, { ...IDLE, armed: true, failed: failed() }).error).toBe('why');
    // A wallet that turn made: the offer beside it asks for its words, so the failure does not ask again.
    const made = findMeView(fp({ chia_wallet: WALLET_ON }), true, { ...IDLE, failed: failed({ madeWallet: true }) });
    expect(made.error).toBe('why');
    expect(made.text).toBe(findMeOffer('listing', true));
  });

  it("asks for a wallet's words for as long as it is on and they are not marked saved, whatever became of the turn that made it", () => {
    const owed = `${findMeOffer('listing')} Your SSF wallet's 24 words still want writing down: ${IN_BANK}.`;
    expect(findMeOffer('listing', true)).toBe(owed);
    const on = fp({ chia_wallet: WALLET_ON });
    // No failure is left once the wallet of a turn that was given up came on after all, and the app is not asked about words any more
    // (`shell`): what counts is that the page runs in it.
    for (const shell of [true, false]) {
      expect(findMeView(on, shell, IDLE).text).toBe(owed);
      expect(findMeView(on, shell, { ...IDLE, failed: failed() }).text).toBe(owed);
      expect(findMeView(on, shell, { ...IDLE, turning: { needs: 'listing', step: 'listing' } }).text).toBe(owed);
    }
    // Marked saved, or with no window here that could show them: no word of them.
    expect(findMeView(fp({ chia_wallet: SAVED }), true, IDLE).text).toBe(findMeOffer('listing'));
    expect(findMeView(on, false, { ...IDLE, app: false }).text).toBe(findMeOffer('listing'));
    expect(findMeView(fp({ chia_wallet: { ...WALLET_ON, backup: 'none' } }), false, IDLE).text).toBe(findMeOffer('listing'));
    // Of a wallet that is still to be made there are none to write down.
    expect(findMeOffer('wallet', true)).toBe(findMeOffer('wallet'));
  });

  it('shows nothing where the offer does not stand for the node that answers, a failure included', () => {
    const not: (LocalFingerprint | null)[] = [null, fp({ chia_net: TESTNET11 }), fp({ chia_listing: LISTED }), fp({ chia_wallet: { state: 'off' } })];
    for (const node of not) {
      expect(findMeView(node, true, { ...IDLE, armed: true, failed: failed() })).toEqual(NONE);
    }
    // No desktop app: no wallet is made, so none is offered.
    expect(findMeView(fp(), false, IDLE)).toEqual(NONE);
  });

  it('keeps an inert button while a turn is in flight, whatever the fingerprint reads meanwhile', () => {
    const steps: [FindMeStep, string][] = [['wallet', 'MAKING YOUR WALLET…'], ['listing', 'LISTING…']];
    // The wallet the turn has just made, LIST ME already on, the node away: the panel stays under the turn.
    for (const node of [fp(), fp({ chia_wallet: WALLET_ON }), fp({ chia_wallet: WALLET_ON, chia_listing: LISTED }), null]) {
      for (const [step, label] of steps) {
        expect(findMeView(node, true, { app: true, offered: true, armed: true, turning: { needs: 'wallet', step }, failed: failed() })).toEqual({
          text: findMeOffer('wallet'), warning: null, error: null, button: { act: 'confirm', label, danger: false, busy: true }, later: false,
        });
      }
    }
    expect(findMeView(fp({ chia_wallet: SAVED }), true, { ...IDLE, turning: { needs: 'listing', step: 'listing' } }).text).toBe(findMeOffer('listing'));
  });
});

describe('findMeScrollTop', () => {
  it('shows a panel that fits whole, in the middle of the view', () => {
    // 180 high in a view of 384: 102 above it, where the feedback line is, and 102 below.
    expect(findMeScrollTop(900, 180, 384)).toBe(798);
    expect(findMeScrollTop(900, 181, 384)).toBe(799);
    // One exactly as high as the view starts at the view's top.
    expect(findMeScrollTop(900, 384, 384)).toBe(900);
  });

  it('shows a panel taller than the view from its top, so a warning is read from its start', () => {
    expect(FIND_ME_EDGE).toBe(6);
    expect(findMeScrollTop(900, 385, 384)).toBe(894);
    expect(findMeScrollTop(900, 480, 384)).toBe(894);
  });

  it('never asks for less than the top of the view', () => {
    expect(findMeScrollTop(40, 180, 384)).toBe(0);
    expect(findMeScrollTop(2, 480, 384)).toBe(0);
  });
});

describe('the answer, kept on this computer', () => {
  it('is asked once: an answer kept is found again', () => {
    const kept = new Map<string, string>();
    const store = { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) };
    expect(findMeAsked(store)).toBe(false);
    markFindMeAsked(store);
    expect(kept.get(FIND_ME_ASKED_KEY)).toBe('1');
    expect(FIND_ME_ASKED_KEY).toBe('ssf-find-me-asked');
    expect(findMeAsked(store)).toBe(true);
    // Another value under the key is no answer.
    kept.set(FIND_ME_ASKED_KEY, 'yes');
    expect(findMeAsked(store)).toBe(false);
  });

  it('counts a storage that cannot be read as not asked, and keeps nothing in one that refuses the write', () => {
    const refuses = {
      getItem: (): string | null => { throw new Error('denied'); },
      setItem: (): void => { throw new Error('quota'); },
    };
    expect(findMeAsked(refuses)).toBe(false);
    expect(() => markFindMeAsked(refuses)).not.toThrow();
    for (const none of [null, undefined]) {
      expect(findMeAsked(none)).toBe(false);
      expect(() => markFindMeAsked(none)).not.toThrow();
    }
  });
});

describe('what ACCESS says afterwards', () => {
  const ENDS: FindMeRoomNow[] = ['listed', 'inside', 'ready', 'here', 'gone'];
  const WORDS: FindMeWords[] = ['none', 'owed', 'open', 'bank', ...NATIVE_BACKUP_ANSWERS, 'unavailable'];

  it('says what is on, where the words are, and what happens next', () => {
    // The knock is read by a computer whose own player has been in that room since the game was started there: its node reads a
    // room's knocks by a cap of this run (chia_watch.rs, chia_rooms.rs `may_use_cards`).
    const next = 'Your computer knocks on that room through Chia once its direct tries have run out. If whoever invited you has the game running, and has been in that room since they started it, that usually takes ten to twenty minutes, so keep yours open: when the room answers it reads READY under ROOMS, and ENTER takes you in.';
    expect(findMeDone(MAINNET, 'listed')).toBe(`LIST ME is on for Chia mainnet. ${next}`);
    // The window does not show the words again once they are marked saved, so nothing here promises that it does.
    expect(findMeDone(MAINNET, 'listed', 'open')).toBe(
      `Your SSF wallet is made and LIST ME is on for Chia mainnet. Write down the 24 words in the window that opened. Once you mark them saved there, they are not shown again; until then, ${IN_BANK} opens it again. ${next}`,
    );
    expect(findMeDone(MAINNET, 'listed', 'bank')).toBe(`Your SSF wallet is made and LIST ME is on for Chia mainnet. Write down the wallet's 24 words: ${IN_BANK}. ${next}`);
    // LIST ME turned on beside a wallet of an earlier try, whose words are not marked saved: made by no step of now.
    expect(findMeDone(MAINNET, 'listed', 'owed')).toBe(`LIST ME is on for Chia mainnet. Your SSF wallet's 24 words still want writing down: ${IN_BANK}. ${next}`);
    // A player who jumped into the room has no ENTER to tap.
    const inside = findMeDone(MAINNET, 'inside');
    expect(inside.endsWith('so keep yours open: when the room answers, it comes up around you.')).toBe(true);
    expect(inside).not.toMatch(/READY|ENTER/);
  });

  it('promises no knock for a room that answered while the turn ran, or whose pass went', () => {
    expect(findMeDone(MAINNET, 'ready')).toBe('LIST ME is on for Chia mainnet. The room you asked for has answered meanwhile: it reads READY under ROOMS, and ENTER takes you in.');
    expect(findMeDone(MAINNET, 'here')).toBe('LIST ME is on for Chia mainnet. The room you asked for has answered meanwhile.');
    expect(findMeDone(MAINNET, 'gone')).toBe('LIST ME is on for Chia mainnet.');
    for (const room of ['ready', 'here', 'gone'] as const) {
      for (const words of WORDS) expect(findMeDone(MAINNET, room, words)).not.toMatch(/knocks on/);
      expect(findMeDone(MAINNET, room, 'bank')).toContain(`Write down the wallet's 24 words: ${IN_BANK}.`);
    }
  });

  it("goes by what the app's window answered: marked saved, closed without that, or not opened at all", () => {
    for (const saved of ['saved', 'already_saved'] as const) {
      expect(findMeDone(MAINNET, 'gone', saved)).toBe('Your SSF wallet is made and LIST ME is on for Chia mainnet. Its 24 words are marked saved.');
    }
    expect(findMeDone(MAINNET, 'gone', 'closed')).toBe(findMeDone(MAINNET, 'gone', 'bank'));
    // The app's reason, in this app's words, and where the words can be asked for again.
    expect(findMeDone(MAINNET, 'gone', 'no_channel')).toBe(
      `Your SSF wallet is made and LIST ME is on for Chia mainnet. The desktop app did not start the node on your computer, so it cannot show the 24 words. Stop the other node and restart Star Station. The wallet's 24 words still want writing down: ${IN_BANK}.`,
    );
    expect(findMeDone(MAINNET, 'gone', 'other_network')).toContain('The node on your computer runs on another Chia network than this app, so the app does not show its 24 words.');
    for (const words of ['no_channel', 'other_network', 'not_on', 'turning', 'busy', 'unavailable'] as const) {
      const said = findMeDone(MAINNET, 'gone', words);
      expect(said, words).toContain(`The wallet's 24 words still want writing down: ${IN_BANK}.`);
      expect(said, words).not.toMatch(/window that opened/);
    }
  });

  it("calls the player's machine their computer, and names the Bank's control by its own name", () => {
    expect(IN_BANK.startsWith(BACKUP_WINDOW_LABEL)).toBe(true);
    for (const room of ENDS) {
      for (const words of WORDS) {
        const said = findMeDone(MAINNET, room, words);
        // "The node on your computer" is what the app's own reasons are about.
        expect(otherNames(said.replace(/\bnode on your computer\b|\bthe other node\b/gi, '')), `${room} ${words}`).toBeNull();
        expect(said).not.toMatch(/\bBACK UP\b|\.\.|  /);
      }
    }
  });

  it('says after NOT NOW what stays off and where both are turned on, and names a wallet that a turn left on', () => {
    // Not that nothing was turned on: a wallet's turn that the page gave up may still be running in the node.
    const neither = "LIST ME stays off, and this is not offered again. Its switch is in ⚙️ SETTINGS → 🌐 NETWORK, the SSF wallet's in the SpacePhone's 🏦 BANK.";
    for (const shell of [true, false]) {
      expect(findMeLater(fp(), shell)).toBe(neither);
      expect(findMeLater(null, shell)).toBe(neither);
    }
    const listMe = 'LIST ME stays off, and this is not offered again. Its switch is in ⚙️ SETTINGS → 🌐 NETWORK.';
    expect(findMeLater(fp({ chia_wallet: WALLET_ON }), true)).toBe(`${listMe} Your SSF wallet is on: write down its 24 words (${IN_BANK}).`);
    // Written down already, or with nothing here that could show them: no word of them.
    expect(findMeLater(fp({ chia_wallet: { ...WALLET_ON, backed_up: true } }), true)).toBe(listMe);
    expect(findMeLater(fp({ chia_wallet: { state: 'on' } }), true)).toBe(listMe);
    expect(findMeLater(fp({ chia_wallet: WALLET_ON }), false)).toBe(listMe);
    // A wallet's turn that may still have made one, or be making it: its words are asked for beside where to look.
    const maybe = `${neither} If a wallet is on there, write down its 24 words (OPEN BACKUP WINDOW).`;
    for (const over of [{ late: true }, { unknown: true }, { madeWallet: true }] as const) {
      expect(findMeLater(fp(), true, failed({ at: 'wallet', ...over })), JSON.stringify(over)).toBe(maybe);
      expect(findMeLater(fp({ chia_wallet: SAVED }), true, failed({ at: 'wallet', ...over }))).toBe(listMe);
    }
    // One that could not be made, and LIST ME's turn, leave none to look for.
    for (const none of [null, failed({ at: 'wallet' }), failed({ at: 'listing' }), failed({ at: 'listing', unknown: true })]) expect(findMeLater(fp(), true, none)).toBe(neither);
    // The same question decides what is said when LIST ME came on beside a wallet that this step did not make.
    expect([fp({ chia_wallet: WALLET_ON }), fp({ chia_wallet: { ...WALLET_ON, backed_up: true } }), fp(), null].map((now) => wordsOwed(now, true))).toEqual([true, false, false, false]);
    expect(wordsOwed(fp({ chia_wallet: WALLET_ON }), false)).toBe(false);
    // A node the app did not start: the Bank has no OPEN BACKUP WINDOW for it, so none is named.
    const chia_address = 'xch1' + 'qpzry9x8gf2tvdw0s3jn54khce6mua7l'.repeat(2).slice(0, 58);
    const window = (now: LocalFingerprint) => bankBackupView(now, BACKUP_IDLE, 'app', true)?.window;
    expect(window(fp({ chia_wallet: WALLET_ON, chia_address }))).toEqual({ label: BACKUP_WINDOW_LABEL, busy: false });
    for (const backup of ['none', undefined] as const) {
      const elsewhere = fp({ chia_wallet: { ...WALLET_ON, backup }, chia_address });
      expect(window(elsewhere)).toBeNull();
      expect(wordsOwed(elsewhere, true)).toBe(false);
      expect(findMeLater(elsewhere, true)).toBe(listMe);
    }
  });

  it('words each failure by what is on now and what is still to do', () => {
    expect(findMeWalletFailed('why')).toBe('Your SSF wallet could not be made: why. LIST ME was left as it was.');
    expect(findMeListFailed('why')).toBe('LIST ME could not be turned on: why.');
    expect(findMeListFailedAfterWallet('why')).toBe('Your SSF wallet is made, but LIST ME could not be turned on: why. Turn it on in ⚙️ SETTINGS → 🌐 NETWORK.');
    expect(FIND_ME_WALLET_UNSEEN).toBe("Your computer answered that it made the SSF wallet, but it does not show one on now, so LIST ME was left as it was. Look in the SpacePhone's 🏦 BANK: if a wallet is on there, write down its 24 words (OPEN BACKUP WINDOW). LIST ME's switch is in ⚙️ SETTINGS → 🌐 NETWORK.");
    // The player may have turned LIST ME on by hand while the wallet's turn ran: none of the three says that it is off.
    for (const line of [findMeWalletFailed('why'), FIND_ME_WALLET_UNSEEN, FIND_ME_WALLET_UNKNOWN]) {
      expect(line).toContain('LIST ME was left as it was.');
      expect(line).not.toMatch(/left off|turn LIST ME on/);
    }
    expect(FIND_ME_NOT_CONFIRMED).toContain('nothing was turned on');
    // None names a button of the offer: the line outlives the panel they stand in.
    for (const line of [FIND_ME_NOT_CONFIRMED, FIND_ME_LEFT_OFF, FIND_ME_WALLET_UNSEEN, FIND_ME_WALLET_UNKNOWN, findMeWalletFailed('why'), findMeListFailed('why'), findMeListFailedAfterWallet('why'), findMeListUnknown(true)]) {
      expect(line).not.toMatch(/LET FRIENDS FIND ME|NOT NOW|CONFIRM/);
    }
    // With no answer, or no node to ask, what came on is not known, and that is what is said.
    expect(FIND_ME_WALLET_UNKNOWN).toBe("It is not known yet whether your SSF wallet was made, so LIST ME was left as it was. Look in the SpacePhone's 🏦 BANK in a minute: if a wallet is on there, write down its 24 words (OPEN BACKUP WINDOW).");
    expect(findMeListUnknown(false)).toBe('Your computer stopped answering, so it is not known yet whether LIST ME came on: look in ⚙️ SETTINGS → 🌐 NETWORK in a minute.');
    expect(findMeListUnknown(true)).toBe(`${findMeListUnknown(false)} Your SSF wallet is made: write down its 24 words (${IN_BANK}).`);
  });

  it("asks for a wallet's words beside why LIST ME failed, until they are marked saved", () => {
    const made = failed({ madeWallet: true, error: findMeListFailedAfterWallet('why') });
    const on = fp({ chia_wallet: WALLET_ON });
    expect(findMeFailureText(made, on, true)).toBe(`${made.error} Write down the wallet's 24 words: ${IN_BANK}.`);
    expect(findMeFailureText(made, fp({ chia_wallet: { ...WALLET_ON, backed_up: true } }), true)).toBe(made.error);
    // Those of a wallet that was on before this step too: the panel asked for them until now.
    expect(findMeFailureText(failed({ error: 'why.' }), on, true)).toBe(`why. Your SSF wallet's 24 words still want writing down: ${IN_BANK}.`);
    expect(findMeFailureText(failed(), fp({ chia_wallet: SAVED }), true)).toBe('why');
    // No app to show them, no node: only why.
    expect(findMeFailureText(made, on, false)).toBe(made.error);
    expect(findMeFailureText(failed(), on, false)).toBe('why');
    expect(findMeFailureText(made, null, true)).toBe(made.error);
    // The words of a wallet the node does not show are asked for by that line itself.
    expect(findMeFailureText(failed({ at: 'wallet', madeWallet: true, error: FIND_ME_WALLET_UNSEEN }), fp(), true)).toBe(FIND_ME_WALLET_UNSEEN);
  });

  it('leaves the words of a wallet that is on to ACCESS when the offer goes by itself', () => {
    expect(findMeWordsLeft(fp({ chia_wallet: WALLET_ON }), true)).toBe(`Your SSF wallet is on: write down its 24 words (${IN_BANK}).`);
    // Saved, nothing here that could show them, no wallet, no node: nothing to say.
    for (const [now, shell] of [[fp({ chia_wallet: SAVED }), true], [fp({ chia_wallet: WALLET_ON }), false], [fp(), true], [null, true]] as const) expect(findMeWordsLeft(now, shell)).toBe('');
  });

  it('leaves it why the turn before failed too, for as long as that is news to the player', () => {
    const on = fp({ chia_wallet: WALLET_ON });
    const refused = failed({ madeWallet: true, error: findMeListFailedAfterWallet('why') });
    expect(findMeLeft(refused, false, on, true)).toBe(findMeFailureText(refused, on, true));
    expect(findMeLeft(null, false, on, true)).toBe(findMeWordsLeft(on, true));
    // LIST ME turned off by hand since: it is not to be turned on any more.
    expect(findMeLeft(refused, true, on, true)).toBe(findMeWordsLeft(on, true));
    // Off by hand while the wallet was being made, and left off for it: that is what the player is told.
    const leftOff = failed({ madeWallet: true, error: FIND_ME_LEFT_OFF });
    expect(findMeLeft(leftOff, true, on, true)).toBe(`${FIND_ME_LEFT_OFF} Write down the wallet's 24 words: ${IN_BANK}.`);
    expect(findMeLeft(leftOff, true, fp({ chia_wallet: SAVED }), true)).toBe(FIND_ME_LEFT_OFF);
  });

  it('says it anew without a failure that is over by then', () => {
    // CREATE in the Bank after a wallet's turn that was refused: once its words are marked saved, nothing says that it could not be made.
    const refused = failed({ at: 'wallet', error: findMeWalletFailed('why') });
    expect(findMeLeft(refused, false, fp({ chia_wallet: SAVED }), true, true)).toBe('');
    // At the first saying it is news, also beside a LIST ME that the player has turned on meanwhile.
    expect(findMeLeft(refused, false, fp({ chia_listing: LISTED }), true)).toBe(refused.error);
    // LIST ME is still off: why it could not be turned on holds. No node to ask: as it was.
    const list = failed({ madeWallet: true, error: findMeListFailedAfterWallet('why') });
    expect(findMeLeft(list, false, fp({ chia_wallet: SAVED }), true, true)).toBe(list.error);
    expect(findMeLeft(list, false, fp({ chia_wallet: SAVED, chia_listing: LISTED }), true, true)).toBe('');
    expect(findMeLeft(refused, false, null, true, true)).toBe(refused.error);
    // After NOT NOW: LIST ME turned on by hand since.
    expect(findMeLater(fp({ chia_wallet: SAVED, chia_listing: LISTED }), true)).toBe('LIST ME is on, and this is not offered again. Its switch is in ⚙️ SETTINGS → 🌐 NETWORK.');
  });

  it('forgets a failure once it is so no longer', () => {
    const wallet = failed({ at: 'wallet', error: findMeWalletFailed('why') });
    const listing = failed({ at: 'listing', madeWallet: true });
    expect(findMeFailureStands(wallet, fp())).toBe(true);
    expect(findMeFailureStands(listing, fp({ chia_wallet: WALLET_ON }))).toBe(true);
    // Put right by hand: LIST ME in the Network rows, the wallet in the Bank.
    for (const one of [wallet, listing]) expect(findMeFailureStands(one, fp({ chia_wallet: WALLET_ON, chia_listing: LISTED }))).toBe(false);
    expect(findMeFailureStands(wallet, fp({ chia_wallet: WALLET_ON }))).toBe(false);
    // Unknown only for as long as no node answers. A turn the page gave up is not over by that: it stands until the wallet is on.
    expect(findMeFailureStands(failed({ unknown: true }), fp())).toBe(false);
    const late = failed({ at: 'wallet', late: true });
    expect(findMeFailureStands(late, fp())).toBe(true);
    expect(findMeFailureStands(late, fp({ chia_wallet: WALLET_ON }))).toBe(false);
  });

  it("gives the two requests' own reasons in this app's words", async () => {
    const answers = (status: number, body: unknown) => (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;
    const refuses = (async () => { throw new TypeError('Failed to fetch'); }) as unknown as typeof fetch;
    const hangs = ((_: string, init: RequestInit) => new Promise((_ok, no) => init.signal?.addEventListener('abort', () => no(new Error('aborted'))))) as unknown as typeof fetch;
    const reasons: string[] = [];
    for (const [impl, ms] of [[refuses, 1000], [hangs, 5], [answers(404, {}), 1000], [answers(500, {}), 1000], [answers(409, { ok: false, error: 'Another station node answers here now.' }), 1000]] as const) {
      const wallet = await turnSsfWallet('http://127.0.0.1:8080', true, FOR_MAINNET, impl, ms);
      const list = await turnListMe('http://127.0.0.1:8080', true, FOR_MAINNET, impl, ms);
      for (const turned of [wallet, list]) if (!turned.ok) reasons.push(turned.error);
    }
    for (const turned of [await turnSsfWallet('', true), await turnListMe('', true, FOR_MAINNET)]) if (!turned.ok) reasons.push(turned.error);
    expect(reasons).toHaveLength(12);
    // They are the Bank's and the Network rows' own, which say "your station node".
    expect(reasons.filter((why) => /station node/i.test(why)).length).toBeGreaterThan(9);
    for (const why of reasons) {
      for (const said of [findMeWalletFailed(why), findMeListFailed(why), findMeListFailedAfterWallet(why)]) {
        expect(said, why).not.toMatch(/station node/i);
        expect(said, why).not.toContain('..');
        expect(said, why).toMatch(/the node on your computer|another node/i);
      }
    }
    expect(findMeWalletFailed('your station node could not be reached')).toBe('Your SSF wallet could not be made: the node on your computer could not be reached. LIST ME was left as it was.');
    expect(findMeListFailed('Another station node answers here now.')).toBe('LIST ME could not be turned on: Another node answers here now.');
  });

  it('has a hint for the room while ACCESS is out of sight', () => {
    expect(FIND_ME_HINT).toBe('A room you asked for has not answered yet. Open 🚪 ACCESS on your SpacePhone for a way to let it find you.');
    // The window with a new wallet's words opens only beside ACCESS, so out of its sight they are the Bank's to show.
    expect(findMeEndHint(true, 'bank')).toBe(`LIST ME is on. Write down your new SSF wallet's 24 words: ${IN_BANK}.`);
    // Beside a wallet that an earlier try had made.
    expect(findMeEndHint(true, 'owed')).toBe(`LIST ME is on. Your SSF wallet's 24 words still want writing down: ${IN_BANK}.`);
    expect(findMeEndHint(true, 'none')).toBe('LIST ME is on. Your computer can now knock through Chia on a room it cannot reach directly.');
    for (const words of ['none', 'owed', 'bank'] as const) {
      expect(findMeEndHint(false, words)).toBe('LET FRIENDS FIND ME did not finish. Open 🚪 ACCESS on your SpacePhone to see what happened.');
    }
  });
});

describe('letFriendsFindMe', () => {
  /** A node, and the page beside it. The two turns change what the node holds (`held`); the page has it (`now`) only once a read of the
   *  fingerprint has come back, some ticks later, so a turn that does not wait for its read goes by what was there before. */
  const world = (start: LocalFingerprint | null) => {
    const w = {
      held: start,
      now: start,
      asked: [] as string[],
      steps: [] as FindMeStep[],
      pauses: [] as number[],
      wallet: (async (): Promise<TurnResult> => {
        w.held = w.held && { ...w.held, chia_wallet: WALLET_ON };
        return { ok: true };
      }) as (target: ListMeTarget) => Promise<TurnResult>,
      list: (async (): Promise<TurnResult> => {
        w.held = w.held && { ...w.held, chia_listing: LISTED };
        return { ok: true };
      }) as (target: ListMeTarget) => Promise<TurnResult>,
      refresh: (async (): Promise<unknown> => {
        for (let tick = 0; tick < 5; tick++) await Promise.resolve();
        w.now = w.held;
        return w.now;
      }) as () => Promise<unknown>,
    };
    return w;
  };
  const run = (w: ReturnType<typeof world>, armedFor: ListMeTarget | null = FOR_MAINNET, shell = true) =>
    letFriendsFindMe({
      armedFor,
      shell,
      fingerprint: () => w.now,
      turnWallet: (target) => {
        w.asked.push(`wallet:${target.net}:${target.node}`);
        return w.wallet(target);
      },
      turnListMe: (target) => {
        w.asked.push(`list:${target.net}:${target.node}`);
        return w.list(target);
      },
      refresh: () => {
        w.asked.push('refresh');
        return w.refresh();
      },
      step: (step) => w.steps.push(step),
      pause: async (ms) => {
        w.pauses.push(ms);
      },
    });

  it('makes the wallet, then turns LIST ME on, reading the fingerprint again after each', async () => {
    const w = world(fp());
    expect(await run(w)).toEqual({ ok: true, madeWallet: true });
    expect(w.asked).toEqual(['wallet:mainnet:node-a', 'refresh', 'list:mainnet:node-a', 'refresh']);
    expect(w.steps).toEqual(['wallet', 'listing']);
    expect(w.pauses).toEqual([]);
  });

  it('turns LIST ME on alone beside a wallet that is on', async () => {
    const w = world(fp({ chia_wallet: WALLET_ON }));
    expect(await run(w)).toEqual({ ok: true, madeWallet: false });
    expect(w.asked).toEqual(['list:mainnet:node-a', 'refresh']);
    expect(w.steps).toEqual(['listing']);
  });

  it('turns nothing on for a CONFIRM that stands for nothing', async () => {
    // Not armed; armed on another node, or on this one's other network.
    for (const armedFor of [null, { net: 'mainnet', node: 'node-b' }, { net: 'testnet11', node: 'node-a' }]) {
      const w = world(fp());
      expect(await run(w, armedFor)).toEqual({ ok: false, at: 'wallet', madeWallet: false, error: FIND_ME_NOT_CONFIRMED });
      expect(w.asked).toEqual([]);
      expect(w.steps).toEqual([]);
    }
    // The offer no longer stands: LIST ME came on elsewhere, no node answers, no desktop app for a new wallet.
    for (const [node, shell] of [[fp({ chia_listing: LISTED }), true], [null, true], [fp(), false]] as const) {
      const w = world(node);
      expect(await run(w, FOR_MAINNET, shell)).toEqual({ ok: false, at: 'listing', madeWallet: false, error: FIND_ME_NOT_CONFIRMED });
      expect(w.asked).toEqual([]);
    }
  });

  it('leaves LIST ME off when the wallet could not be made', async () => {
    const w = world(fp());
    w.wallet = async () => ({ ok: false, error: 'the disk is full' });
    expect(await run(w)).toEqual({ ok: false, at: 'wallet', madeWallet: false, error: findMeWalletFailed('the disk is full') });
    expect(w.asked).toEqual(['wallet:mainnet:node-a', 'refresh']);
    expect(w.steps).toEqual(['wallet']);
    // A request that never reached the node is worded by the page.
    const lost = world(fp());
    lost.wallet = async () => { throw new TypeError('Failed to fetch'); };
    expect(await run(lost)).toEqual({ ok: false, at: 'wallet', madeWallet: false, error: findMeWalletFailed('the node on your computer could not be reached') });
    expect(lost.asked).toEqual(['wallet:mainnet:node-a', 'refresh']);
  });

  it('says that a wallet may be on the way where the node did not answer in time', async () => {
    const w = world(fp());
    w.wallet = async () => ({ ok: false, error: 'your station node did not answer in time', late: true });
    // Not that it could not be made: the node goes on with a turn the page gave up.
    expect(await run(w)).toEqual({ ok: false, at: 'wallet', madeWallet: false, error: FIND_ME_WALLET_UNKNOWN, late: true });
    expect(w.asked).toEqual(['wallet:mainnet:node-a', 'refresh']);
  });

  it('goes by what the node holds after the turn, not by what the request answered', async () => {
    // Timed out, and went through all the same: the wallet is on, so LIST ME follows.
    const slow = world(fp());
    slow.wallet = async () => {
      slow.held = fp({ chia_wallet: WALLET_ON });
      return { ok: false, error: 'your station node did not answer in time', late: true };
    };
    expect(await run(slow)).toEqual({ ok: true, madeWallet: true });
    expect(slow.asked).toEqual(['wallet:mainnet:node-a', 'refresh', 'list:mainnet:node-a', 'refresh']);
    // Answered yes, and shows no wallet: LIST ME is not asked for, and the Bank is named for the words.
    const unseen = world(fp());
    unseen.wallet = async () => ({ ok: true });
    expect(await run(unseen)).toEqual({ ok: false, at: 'wallet', madeWallet: true, error: FIND_ME_WALLET_UNSEEN });
    expect(unseen.asked).toEqual(['wallet:mainnet:node-a', 'refresh']);
    // Another node answers after the turn: its wallet is not the one confirmed for.
    const swapped = world(fp());
    swapped.wallet = async () => {
      swapped.held = fp({ iroh_node_id: 'node-b', chia_wallet: WALLET_ON });
      return { ok: true };
    };
    expect(await run(swapped)).toEqual({ ok: false, at: 'wallet', madeWallet: true, error: FIND_ME_WALLET_UNSEEN });
    expect(swapped.asked).toEqual(['wallet:mainnet:node-a', 'refresh']);
  });

  it("leaves LIST ME as the player turned it while the wallet was being made", async () => {
    // In the Network rows, whose switch is inert only while LIST ME's own request is out, or in another window.
    const meanwhile = (listing: ChiaListing) => {
      const w = world(fp());
      const make = w.wallet;
      w.wallet = async (target) => {
        w.held = fp({ chia_listing: listing });
        return make(target);
      };
      return w;
    };
    // On: there is nothing left to do.
    const on = meanwhile(LISTED);
    expect(await run(on)).toEqual({ ok: true, madeWallet: true });
    // On and off again: off is the last word.
    const off = meanwhile({ ...LISTED, on: false });
    expect(await run(off)).toEqual({ ok: false, at: 'listing', madeWallet: true, error: FIND_ME_LEFT_OFF });
    expect(FIND_ME_LEFT_OFF).toBe('Your SSF wallet is made. LIST ME was turned off in ⚙️ SETTINGS → 🌐 NETWORK meanwhile, so it was left off.');
    for (const w of [on, off]) {
      expect(w.asked).toEqual(['wallet:mainnet:node-a', 'refresh']);
      expect(w.steps).toEqual(['wallet']);
    }
  });

  it('says so when LIST ME did not come on, and that a wallet it made stays', async () => {
    const made = world(fp());
    made.list = async () => ({ ok: false, error: 'LIST ME was not confirmed' });
    expect(await run(made)).toEqual({ ok: false, at: 'listing', madeWallet: true, error: findMeListFailedAfterWallet('LIST ME was not confirmed') });
    const had = world(fp({ chia_wallet: WALLET_ON }));
    had.list = async () => ({ ok: false, error: 'LIST ME was not confirmed' });
    expect(await run(had)).toEqual({ ok: false, at: 'listing', madeWallet: false, error: findMeListFailed('LIST ME was not confirmed') });
    // A yes that the fingerprint does not bear out.
    const notSeen = { ok: false, at: 'listing', madeWallet: false, error: findMeListFailed('the node on your computer does not show it on') };
    const unseen = world(fp({ chia_wallet: WALLET_ON }));
    unseen.list = async () => ({ ok: true });
    expect(await run(unseen)).toEqual(notSeen);
    // Another node answers after LIST ME's turn, itself listed: that is not the one confirmed for.
    const swapped = world(fp({ chia_wallet: WALLET_ON }));
    swapped.list = async () => {
      swapped.held = fp({ iroh_node_id: 'node-b', chia_wallet: WALLET_ON, chia_listing: LISTED });
      return { ok: true };
    };
    expect(await run(swapped)).toEqual(notSeen);
    // A request that threw.
    const lost = world(fp({ chia_wallet: WALLET_ON }));
    lost.list = async () => { throw new TypeError('Failed to fetch'); };
    expect(await run(lost)).toEqual({ ok: false, at: 'listing', madeWallet: false, error: findMeListFailed('the node on your computer could not be reached') });
    // A no, and on all the same: it is on.
    const slow = world(fp({ chia_wallet: WALLET_ON }));
    slow.list = async () => {
      slow.held = fp({ chia_wallet: WALLET_ON, chia_listing: LISTED });
      return { ok: false, error: 'your station node did not answer in time' };
    };
    expect(await run(slow)).toEqual({ ok: true, madeWallet: false });
  });

  it('reads again while no node answers, and goes on once one does', async () => {
    expect(FIND_ME_READS).toBe(3);
    const w = world(fp());
    const read = w.refresh;
    let missed = 0;
    w.refresh = async () => {
      if (missed < 2) {
        missed++;
        w.now = null;
        return null;
      }
      return read();
    };
    expect(await run(w)).toEqual({ ok: true, madeWallet: true });
    expect(w.asked).toEqual(['wallet:mainnet:node-a', 'refresh', 'refresh', 'refresh', 'list:mainnet:node-a', 'refresh']);
    expect(w.pauses).toEqual([FIND_ME_READ_AGAIN_MS, FIND_ME_READ_AGAIN_MS]);
  });

  it('says that it is not known what came on where no node answers any more', async () => {
    const silent = (w: ReturnType<typeof world>) => async () => {
      w.now = null;
      return null;
    };
    // After the wallet's turn: LIST ME is not asked for.
    for (const answer of [{ ok: true }, { ok: false, error: 'your station node could not be reached' }] as TurnResult[]) {
      const w = world(fp());
      w.wallet = async () => answer;
      w.refresh = silent(w);
      expect(await run(w)).toEqual({ ok: false, at: 'wallet', madeWallet: answer.ok, error: FIND_ME_WALLET_UNKNOWN, unknown: true });
      expect(w.asked).toEqual(['wallet:mainnet:node-a', 'refresh', 'refresh', 'refresh']);
      expect(w.pauses).toHaveLength(2);
    }
    // After LIST ME's: with a wallet of this step's, or beside one that was on.
    const made = world(fp());
    made.list = async () => {
      made.refresh = silent(made);
      return { ok: true };
    };
    expect(await run(made)).toEqual({ ok: false, at: 'listing', madeWallet: true, error: findMeListUnknown(true), unknown: true });
    const had = world(fp({ chia_wallet: WALLET_ON }));
    had.list = async () => {
      had.refresh = silent(had);
      return { ok: false, error: 'your station node could not be reached' };
    };
    expect(await run(had)).toEqual({ ok: false, at: 'listing', madeWallet: false, error: findMeListUnknown(false), unknown: true });
  });

  it('never throws, a fingerprint read that fails included', async () => {
    const w = world(fp());
    w.refresh = async () => {
      w.now = w.held;
      throw new Error('no answer');
    };
    expect(await run(w)).toEqual({ ok: true, madeWallet: true });
    // And needs no step listener, nor a pause of the page's.
    const quiet = world(fp({ chia_wallet: WALLET_ON }));
    expect(await letFriendsFindMe({ armedFor: FOR_MAINNET, shell: true, fingerprint: () => quiet.now, turnWallet: quiet.wallet, turnListMe: quiet.list, refresh: quiet.refresh })).toEqual({ ok: true, madeWallet: false });
  });
});

describe('main.ts, roomPasses.ts and index.html wire LET FRIENDS FIND ME', () => {
  const read = (path: string): string => readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8');
  const main = read('./main.ts');
  const passes = read('./roomPasses.ts');
  const html = read('../index.html');
  const css = read('./index-inline.css');
  const body = (head: string, source = main): string => {
    const at = source.indexOf(head);
    expect(at, head).toBeGreaterThan(0);
    return source.slice(at, source.indexOf('\n}\n', at));
  };

  it('draws the panel from the node that answered, in both rounds of the fingerprint, and never with innerHTML', () => {
    const render = body('function renderFindMe(): void {');
    expect(render).toContain('const fp = localNodeLive ? localFingerprint : null;');
    expect(render).toContain('findMeView(fp, findMeShell(), { app: hasNativeShell(), offered: findMeFor !== null, armed: listMeStands(findMeArmed, fp), turning: findMeTurning, failed: findMeFailed });');
    // A tap is taken as fresh by when the switch last came to do something else.
    expect(render).toContain('const changed = (b?.act ?? null) !== findMeShownAct;\n  if (changed) {\n    findMeShownAct = b?.act ?? null;\n    findMeChangedAt = performance.now();\n  }');
    for (const id of ['find-me-text', 'find-me-warning', 'find-me-error']) expect(render).toContain(`line("${id}", `);
    // The panel goes by its switch: under CONFIRM the offer text gives way to the warning.
    expect(render).toContain('panel.hidden = !view.button;');
    expect(render).toContain('getElementById(FIND_ME_BUTTON_ID)');
    expect(render).toContain('getElementById(FIND_ME_LATER_ID)');
    expect(render).not.toContain('innerHTML');
    // An inert button keeps focus: aria-disabled, never disabled.
    expect(render).toContain('btn.setAttribute("aria-disabled", "true");');
    expect(render).not.toContain('.disabled');
    const refresh = body('async function refreshLocalFingerprint(');
    const gone = refresh.indexOf('renderPhoneBookIndicator(null);');
    const live = refresh.indexOf('renderPhoneBookIndicator(fingerprint);');
    expect(gone).toBeGreaterThan(0);
    expect(live).toBeGreaterThan(gone);
    expect(refresh.indexOf('renderFindMe();', gone)).toBeLessThan(live);
    expect(refresh.indexOf('renderFindMe();', live)).toBeGreaterThan(live);
    // A node that went leaves no CONFIRM armed for the next one, and no word of the app about it; one that answers as another node, or on another network, disarms it too.
    expect(refresh.slice(0, gone)).toContain('findMeArmed = null;\n      findMeApp = null;');
    const answers = refresh.slice(gone, live);
    expect(answers).toContain('if (!listMeStands(findMeArmed, fingerprint)) findMeArmed = null;');
    // What a turn failed at goes once it is so no longer, and an app that could not show the words is asked again.
    expect(answers).toContain('if (findMeFailed && !findMeFailureStands(findMeFailed, fingerprint)) findMeFailed = null;');
    expect(answers).toContain('if (findMeApp?.answer && findMeApp.answer !== "not_on") findMeApp = null;');
    // The offer is looked at with each fingerprint, once the panel is drawn from it.
    expect(refresh.slice(live)).toContain('renderFindMe();\n  considerFindMe();');
    expect(refresh.slice(0, live)).not.toContain('considerFindMe(');
  });

  it("hands an overtaken read of the fingerprint the newer one's answer, never the one from before a turn", () => {
    const refresh = body('async function refreshLocalFingerprint(');
    // Set before anything is awaited, so whoever is overtaken finds the newer one's.
    const own = refresh.indexOf('fingerprintDecided = new Promise<void>((done) => { decided = done; });');
    expect(own).toBeGreaterThan(refresh.indexOf('const gen = ++fingerprintProbeGen;'));
    expect(own).toBeLessThan(refresh.indexOf('await fetch('));
    // One that is overtaken hands on the newer one's word to whoever waits for its own, and settles with it.
    expect(refresh).toContain('if (gen !== fingerprintProbeGen) {\n    const newer = fingerprintDecided;\n    decided(newer);\n    await newer;\n    return localFingerprint;\n  }\n  decided();\n');
    expect(refresh.split('fingerprintProbeGen').length - 1).toBe(2);
    // Nothing is awaited after that, so what the newest one decides is there when the others go on.
    expect(refresh.slice(refresh.indexOf('\n  decided();\n'))).not.toContain('await ');
  });

  it('looks at every room of the list, whichever one is waited for just now', () => {
    const rooms = body('function findMeRooms(): FindMeRoom[] {');
    expect(rooms).toContain('return listPasses().map(({ roomId, seed }) => {');
    expect(rooms).toContain('const asked = playerAskedAt(roomId);');
    // No list gives up a room the player stands in: it has had its time after as long as a room of the list is given.
    expect(rooms).toContain('late: asked !== null && performance.now() - asked >= LOAD_TIMEOUT_MS && (state === "offline" || state === "current"),');
    expect(passes).toContain('export const LOAD_TIMEOUT_MS = 25_000;');
    expect(passes).toContain('const deadline = performance.now() + LOAD_TIMEOUT_MS;');
    // One that read READY for this ask has answered, though the player has just entered it and the new session's copy is still on its
    // way: no hint says over the room they stand in that it has not. Asked for anew it counts from there, by the time of the ask.
    expect(rooms).toContain('if (asked !== null && state === "ready") findMeReadyFor.set(roomId, asked);\n    return {');
    expect(rooms).toContain('answered: roomHasAnswered(roomId) || (asked !== null && findMeReadyFor.get(roomId) === asked),');
    expect(main).toContain('const findMeReadyFor = new Map<string, number>();');
    expect(rooms).toContain('home: roomId === home,');
    expect(rooms).toContain('const home = homeAtVat()?.roomId;');
    // Off, the node knocks on nobody for that room, and the pass a room is joined by is the one its card is read from.
    expect(rooms).toContain('shares: readShareCard(roomId),');
    expect(rooms).toContain('byCard: () => invitesByCard(decodeBootstrapInput(seed)),');
    // Being in a room is no answer from it: the room itself has to be here, and it has to be that room's session.
    const answered = body('function roomHasAnswered(roomId: string): boolean {');
    expect(answered).toContain('return state === "ready" || (state === "current" && yjsSync?.roomId === roomId && roomIsHere(yjsSync));');
  });

  it('offers it once, only where the step would do something, and with a hint where ACCESS is out of sight', () => {
    const consider = body('function considerFindMe(): void {');
    expect(consider).toContain('if (findMeTurning) return;');
    // The answer is read at every look: given in another window of the browser, it takes from here an offer that stands.
    expect(consider).toContain('const asked = findMeAnswered || findMeAsked(findMeStore());\n  if (findMeFor === null && (asked || ');
    const asked = consider.indexOf('if (findMeFor === null && (asked || !findMeNeeds(fp, hasNativeShell()))) return;');
    const room = consider.indexOf('const room = asked || chose ? null : findMeRoom(findMeFor, findMeRooms());');
    const app = consider.indexOf('if (room !== null && findMeNeeds(fp, hasNativeShell()) === "wallet") askAppForWords(fp);');
    const needs = consider.indexOf('if (room === null || !findMeNeeds(fp, findMeShell())) return;');
    const stands = consider.indexOf('findMeFor = room;');
    expect(asked).toBeGreaterThan(0);
    expect(room).toBeGreaterThan(asked);
    expect(app).toBeGreaterThan(room);
    expect(needs).toBeGreaterThan(app);
    expect(stands).toBeGreaterThan(needs);
    // Out of sight, a hint over the room says where it is, once: for an offer that is new, not for one that is handed on.
    expect(consider.slice(needs, consider.indexOf('if (room === findMeFor) return;'))).toContain('findMeFor = room;\n    renderFindMe();\n');
    expect(consider.slice(needs, consider.indexOf('if (room === findMeFor) return;'))).toContain('if (!accessViewOnScreen()) showHint(FIND_ME_HINT, 8000);\n    return;');
    expect(consider.split('showHint(FIND_ME_HINT').length - 1).toBe(1);
    // Offering turns nothing on.
    expect(consider).not.toMatch(/turnSsfWallet|turnListMe|turnFindMe|findMeArmed = listMeTarget/);
  });

  it('hands it on to another room as it stands, and drops it with no room left', () => {
    const consider = body('function considerFindMe(): void {');
    const on = consider.slice(consider.indexOf('if (room === findMeFor) return;'));
    // The CONFIRM being read and a failure stay with an offer that goes on; the panel is drawn either way.
    const gone = on.indexOf('if (room === null) {');
    expect(on.indexOf('findMeFor = room;')).toBeGreaterThan(0);
    expect(gone).toBeGreaterThan(on.indexOf('findMeFor = room;'));
    expect(on.slice(0, gone)).not.toMatch(/findMeArmed = |findMeFailed = /);
    // What the panel said that still holds is not lost with it: why a turn failed, and the words of a wallet that is on. The room that
    // answered may have put the phone away to take the player in, and the line is written over then: a hint over the room says it.
    expect(on.slice(gone)).toContain('const failed = findMeFailed;\n    findMeArmed = null;\n    findMeFailed = null;\n    const left = sayByNode((now, saved) => findMeLeft(failed, chose, now, hasNativeShell(), saved));\n    if (left && !accessViewOnScreen()) showHint(left, 8000);\n  }\n  renderFindMe();');
    // That is no answer: it may be offered for a later invite.
    expect(consider).not.toContain('markFindMeAsked');
    expect(consider).not.toContain('findMeAnswered = ');
  });

  it('takes LIST ME turned in the Network rows while it stands for an answer: on, for what CONFIRM does', () => {
    const consider = body('function considerFindMe(): void {');
    // On, with a wallet to write from: the room is asked for again, and ACCESS says what it says after a CONFIRM.
    const on = consider.indexOf('if (findMeFor !== null && listing?.on && fp?.chia_wallet?.state === "on") {');
    expect(on).toBeGreaterThan(consider.indexOf('if (findMeFor === null && (asked || '));
    expect(consider.slice(on, consider.indexOf('const chose = '))).toContain('const words: FindMeWords = wordsOwed(fp, hasNativeShell()) ? "owed" : "none";\n    findMeArmed = null;\n    findMeFailed = null;\n    findMeIsOn(findMeFor, fp.chia_net ?? null, words);\n    renderFindMe();\n    if (!accessViewOnScreen()) showHint(findMeEndHint(true, words), 8000);\n    return;\n  }');
    // Turned off again: the offer has nothing left to ask, and goes.
    expect(consider).toContain('const chose = listing?.chosen === true && !listing.on;\n  const room = asked || chose ? null : ');
    // On with no wallet yet that could write a knock: it stands on with nothing to show, and is answered once a wallet made in the Bank is on too.
    const early = fp({ chia_listing: LISTED });
    expect(findMeView(early, true, IDLE)).toEqual(NONE);
    expect(findMeView(early, true, { ...IDLE, armed: true, failed: failed() })).toEqual(NONE);
    // Neither is so while it could still be made.
    for (const wallet of [NO_WALLET, WALLET_ON]) {
      for (const listing of [LISTED, { ...LISTED, on: false }]) expect(findMeNeeds(fp({ chia_wallet: wallet, chia_listing: listing }), true)).toBeNull();
    }
  });

  it('looks again whenever something it goes by may have changed', () => {
    // The list, heard after the driver has said that the room gave no answer.
    const driver = main.indexOf('// Auto-enter driver: when the just-added pass finishes warming');
    const list = main.indexOf('subscribePasses(considerFindMe);');
    expect(driver).toBeGreaterThan(0);
    expect(list).toBeGreaterThan(driver);
    expect(main.slice(driver, list)).not.toMatch(/findMeFor|findMeNeeds/);
    // The session the player stands in, once the room itself is here.
    const here = main.indexOf('onRoomHere(sync, () => {\n    if (yjsSync !== sync || !activeBootstrap) return;');
    expect(here).toBeGreaterThan(0);
    expect(main.slice(here, main.indexOf('\n  });\n', here))).toContain('considerFindMe();');
    // Each ask, once that room has had its time: a paste, a JUMP. Counted from the ask, and a little over, so the clocks need not agree.
    expect(body('function considerFindMeInTime(): void {')).toContain('window.setTimeout(considerFindMe, LOAD_TIMEOUT_MS + 500);');
    expect(body('function askForRoom(roomId: string): void {')).toContain('playerAskedFor(roomId);\n  considerFindMeInTime();\n');
    expect(main).toContain('if (e.state !== "ready") playerAskedFor(e.roomId);\n      considerFindMeInTime();\n      void enterRoomFromPass(e.seed);');
    expect(main.split('considerFindMeInTime()').length - 1).toBe(3); // the function, and these two
    // Share Card, turned for the room the player is in.
    expect(main).toContain('if (roomId) setShareCard(roomId, on);\n      void networkProvider.refreshRoomCap();\n      considerFindMe();');
    // An answer given in another window of the browser: at once, not at this one's next look at the node.
    expect(main).toContain('subscribePasses(considerFindMe);\n  // An answer given in another window of the browser is one here as well.\n  window.addEventListener("storage", (e) => {\n    if (e.key === FIND_ME_ASKED_KEY) considerFindMeAfresh();\n  });');
    // By what the node says then: what was turned on there may be news here, where the last look at the node was up to a minute ago.
    expect(body('function considerFindMeAfresh(): void {')).toContain('void refreshLocalFingerprint().then(considerFindMe, considerFindMe);');
    expect(main.split('considerFindMeAfresh();').length - 1).toBe(2); // that, and a tap that comes before its word
    // And the app's answer, a turn's end and the fingerprint, below and above.
    expect(main.split('considerFindMe();').length - 1).toBe(5);
  });

  it('asks the desktop app whether it can show the words before it offers to make a wallet, and never while one may be on', () => {
    const ask = body('function askAppForWords(fp: LocalFingerprint | null): void {');
    expect(ask).toContain('if (!target || bankWalletTurning || (findMeApp && listMeStands(findMeApp.asked, fp))) return;');
    expect(ask).toContain('void openBackup().then((answer) => {\n    if (findMeApp !== asking) return;\n    asking.answer = answer;\n    renderFindMe();\n    considerFindMe();\n  });');
    // One caller, which has just read that the node has no wallet on: with one on, that command opens the window.
    expect(main.split('askAppForWords(').length - 1).toBe(2);
    expect(findMeNeeds(fp({ chia_wallet: WALLET_ON }), true)).not.toBe('wallet');
    // Only its one answer lets a wallet be made: no channel, another network, a window that is out, no answer yet, all make no offer.
    const shell = body('function findMeShell(): boolean {');
    expect(shell).toContain('return hasNativeShell() && findMeApp?.answer === "not_on" && listMeStands(findMeApp.asked, localNodeLive ? localFingerprint : null);');
    expect(NATIVE_BACKUP_ANSWERS).toContain('not_on');
    const turn = body('async function turnFindMe(): Promise<void> {');
    expect(turn).toContain('const shell = findMeShell();');
  });

  it('takes a fresh tap for CONFIRM, no held key, no tap while a turn is in flight, and none from a phone that is put away', () => {
    const at = main.indexOf('const findMeBtn = document.getElementById(FIND_ME_BUTTON_ID) as HTMLButtonElement | null;\n  if (findMeBtn) {');
    expect(at).toBeGreaterThan(0);
    const wiring = main.slice(at, main.indexOf('// Room access mode selector', at));
    const inert = wiring.indexOf('if (findMeBtn.getAttribute("aria-disabled") === "true") return;');
    const away = wiring.indexOf('if (!accessViewOnScreen()) {');
    const elsewhere = wiring.indexOf('if (findMeAsked(findMeStore())) {\n        considerFindMeAfresh();\n        return;\n      }');
    const fresh = wiring.indexOf('if (act !== "arm" && !freshTap((e as MouseEvent).detail, performance.now(), findMeChangedAt)) return;');
    const arm = wiring.indexOf('if (act === "arm") {');
    const confirm = wiring.indexOf('if (act === "confirm") void turnFindMe();');
    expect(inert).toBeGreaterThan(0);
    expect(away).toBeGreaterThan(inert);
    // Answered in another window of the browser: no CONFIRM is armed or taken here any more.
    expect(elsewhere).toBeGreaterThan(away);
    expect(fresh).toBeGreaterThan(elsewhere);
    expect(arm).toBeGreaterThan(fresh);
    expect(confirm).toBeGreaterThan(arm);
    // Put away, an armed CONFIRM is dropped with the tap, and nothing is asked of the node.
    expect(wiring.slice(away, fresh)).toContain('if (!accessViewOnScreen()) {\n        disarmFindMe();\n        return;\n      }');
    expect(wiring.slice(away, fresh)).not.toContain('turnFindMe');
    // Arming sends nothing.
    expect(wiring.slice(arm, confirm)).toContain('findMeArmed = listMeTarget(localNodeLive ? localFingerprint : null);');
    expect(wiring.slice(arm, confirm)).toContain('return;');
    expect(wiring.slice(arm, confirm)).not.toContain('turnFindMe');
    expect(wiring).toContain('if (laneKeyRepeat(e)) e.preventDefault();');
    // NOT NOW is an answer for good: taken only where it can be read, and from a tap that was meant for it.
    expect(wiring).toContain('document.getElementById(FIND_ME_LATER_ID)?.addEventListener("click", (e) => {\n    if (accessViewOnScreen() && freshTap((e as MouseEvent).detail, performance.now(), findMeChangedAt)) declineFindMe();\n  });');
    const decline = body('function declineFindMe(): void {');
    expect(decline).toContain('if (findMeTurning || findMeFor === null) return;');
    // The answer is kept, the offer goes with all that belongs to it, and what is said goes by what the node holds.
    expect(decline).toContain('const failed = findMeFailed;\n  findMeAnswered = true;\n  markFindMeAsked(findMeStore());\n  findMeFor = null;\n  findMeArmed = null;\n  findMeFailed = null;\n  renderFindMe();\n  sayByNode((now) => findMeLater(now, hasNativeShell(), failed));');
    expect(decline).not.toMatch(/turnSsfWallet|turnListMe|turnFindMe/);
  });

  it('drops an armed CONFIRM when the phone goes', () => {
    expect(body('function disarmFindMe(): void {')).toContain('if (findMeArmed === null) return;\n  findMeArmed = null;\n  renderFindMe();');
    // The pass auto-enter puts the phone away under the player: the focused control lets go and the CONFIRM is dropped, before the phone goes.
    const put = main.indexOf('const putPhoneAway = (): void => {');
    expect(put).toBeGreaterThan(0);
    const away = main.slice(put, main.indexOf('\n  };', put));
    const blur = away.indexOf('if (container && focused instanceof HTMLElement && container.contains(focused)) focused.blur();');
    const drop = away.indexOf('disarmFindMe();');
    expect(blur).toBeGreaterThan(0);
    expect(drop).toBeGreaterThan(blur);
    expect(away.indexOf('container?.classList.remove("active");')).toBeGreaterThan(drop);
    // Tab and the bezel: the same on the phone's own close.
    const toggle = main.indexOf('const togglePhone = (): void => {');
    expect(toggle).toBeGreaterThan(0);
    const closed = main.slice(toggle, main.indexOf('releasePhoneOpener();', toggle));
    expect(closed).toContain('focused.blur();');
    expect(closed).toContain('disarmFindMe();');
  });

  it('runs the two turns as the Bank and the Network rows do, and holds their switches meanwhile', () => {
    const turn = body('async function turnFindMe(): Promise<void> {');
    expect(turn).toContain('if (findMeTurning || bankWalletTurning || listMeTurning) return;');
    expect(turn).toContain('const armedFor = findMeArmed;');
    expect(turn.indexOf('const armedFor = findMeArmed;')).toBeLessThan(turn.indexOf('findMeArmed = null;'));
    expect(turn).toContain('const result = await letFriendsFindMe({');
    // The same two requests, to the same node.
    expect(turn).toContain('turnWallet: async (target) => {');
    expect(turn).toContain('return await turnSsfWallet(localNodeOrigin, true, target);');
    expect(turn).toContain('return await turnListMe(localNodeOrigin, true, target);');
    expect(turn).toContain('refresh: refreshLocalFingerprint,');
    expect(turn).toContain('fingerprint: () => (localNodeLive ? localFingerprint : null),');
    // Each switch is inert while its request is out, and free again whatever came of it.
    expect(turn).toContain('bankWalletTurning = true;\n      bankWalletArmed = false;\n      try {');
    expect(turn).toContain('} finally {\n        bankWalletTurning = false;\n        bankWalletChangedAt = performance.now();\n      }');
    expect(turn).toContain('listMeTurning = "on";\n      listMeArmed = null;\n      try {');
    expect(turn).toContain('} finally {\n        listMeTurning = null;\n      }');
    // The Bank's own turn and LIST ME's refuse a tap meanwhile.
    expect(body('async function turnBankWallet(on: boolean): Promise<void> {')).toContain('if (bankWalletTurning) return;');
    expect(body('async function turnListMeSwitch(on: boolean): Promise<void> {')).toContain('if (listMeTurning) return;');
  });

  it("opens the desktop app's window for a wallet it made, and asks for the room again once both are on", () => {
    const turn = body('async function turnFindMe(): Promise<void> {');
    // CONFIRM's settle time counts from the turn's end: the switch comes back under the finger that tapped it.
    expect(turn).toContain('findMeTurning = null;\n  findMeChangedAt = performance.now();');
    expect(turn).toContain('const opens = result.madeWallet && accessViewOnScreen() && backupMode(after, hasNativeShell()) === "native" && opensAfterTurnOn(before, after, bankBackupPage, hasNativeShell());');
    const ok = turn.slice(turn.indexOf('if (result.ok) {'), turn.indexOf('} else {\n    findMeFailed = result;'));
    expect(ok).toContain('findMeIsOn(roomId, net, words);');
    expect(turn).toContain('const words: FindMeWords = result.madeWallet ? (opens ? "open" : "bank") : wordsOwed(after, hasNativeShell()) ? "owed" : "none";');
    const isOn = body('function findMeIsOn(roomId: string, net: ChiaNetwork | null, words: FindMeWords): void {');
    expect(isOn).toContain('findMeAnswered = true;\n  markFindMeAsked(findMeStore());\n  findMeFor = null;');
    // By the session that warms the room, or by the one the player stands in; not where it has answered meanwhile or its pass is gone.
    expect(isOn).toContain('const ask = (): void => {\n    const now = findMeRoomNow(roomId);\n    if (now === "listed") askAgain(roomId);\n    else if (now === "inside") yjsSync?.resync();\n  };');
    expect(isOn).toContain('if (now === "listed" || now === "inside") {\n    askForRoom(roomId);\n    ask();\n    window.setTimeout(ask, FIND_ME_ASK_AGAIN_MS);\n  }');
    expect(isOn).toContain('if (!net) return;\n  sayOfFindMe(findMeDone(net, now, words), (answer) => {');
    // Said anew when the window closes, it does not say that LIST ME is on where the player has turned it off since.
    expect(isOn).toContain('const fp = localNodeLive ? localFingerprint : null;\n    return fp?.chia_listing?.on === false ? findMeWordsLeft(fp, hasNativeShell()) : findMeDone(net, findMeRoomNow(roomId), answer ?? "bank");\n  });');
    // The second ask comes after the longest dial of the node's own that ends without a knock.
    const hold = read('../ssf-p2p-node/src/chia_watch.rs').match(/pub const HOLD_WINDOW: Duration = Duration::from_secs\((\d+)\);/);
    expect(FIND_ME_ASK_AGAIN_MS).toBeGreaterThan(Number(hold![1]) * 1000);
    const roomNow = body('function findMeRoomNow(roomId: string): FindMeRoomNow {');
    expect(roomNow).toContain('if (passSeed(roomId) === null) return "gone";\n  const inside = passState(roomId) === "current";\n  if (roomHasAnswered(roomId)) return inside ? "here" : "ready";\n  return inside ? "inside" : "listed";');
    // Out of sight, a hint says how it ended.
    expect(turn).toContain('if (!accessViewOnScreen() && (result.ok || findMeFor !== null)) showHint(findMeEndHint(result.ok, words), 8000);');
    // It never asks the node for the words, nor marks them saved.
    expect(turn).not.toMatch(/api\/chia\/backup|backed_up|revealWords|markSaved/);
  });

  it("puts the window's own answer in the line ACCESS shows, where that line still stands", () => {
    const turn = body('async function turnFindMe(): Promise<void> {');
    const window = turn.indexOf('if (opens) await openBankBackupWindow();');
    expect(window).toBeGreaterThan(turn.indexOf('showHint(findMeEndHint('));
    // Whoever opened it: a wallet that the Bank's CREATE makes answers the offer too, where LIST ME was on first, and the Bank then opens
    // the window by itself. The line it leaves asks for the words, and would go on doing so once they are marked saved.
    const open = body('async function openBankBackupWindow(): Promise<NativeBackupAnswer | null> {');
    const answered = open.indexOf('const answer = await runBackupWindow({');
    expect(answered).toBeGreaterThan(0);
    expect(open.slice(answered)).toContain('if (findMeSaid && document.getElementById("access-feedback")?.textContent === findMeSaid.line) {\n    sayOfFindMe(findMeSaid.anew(answer), findMeSaid.anew);\n  }\n  return answer;');
    expect(body('function sayOfFindMe(line: string, anew: (answer: NativeBackupAnswer | null) => string): void {')).toContain('findMeSaid = { line, anew };\n  sayInAccess(line);');
    // The lines that go by what the node holds, after NOT NOW, a failed turn or an offer that went by itself, ask for the words as well.
    // Marked saved, they are asked for no more. A window that closed without that leaves the line as it stood: the node may be silent just
    // then, and a wallet that does not show asks for nothing.
    const byNode = body('function sayByNode(say: (fp: LocalFingerprint | null, saved: boolean) => string): string {');
    expect(byNode).toContain('const now = (saved: boolean): string => say(localNodeLive ? localFingerprint : null, saved);\n  const line = now(false);\n  let stands = line;\n  if (line) {\n    sayOfFindMe(line, (answer) => {\n      if (answer === "saved" || answer === "already_saved") stands = now(true);\n      return stands;\n    });\n  }\n  return line;');
    expect(main.split(/sayByNode\(\(now(?:, saved)?\) => /).length - 1).toBe(3);
    // Nothing of the offer's is said past them, or the window would not find it: the function, and its one call.
    expect(main.split('sayInAccess(').length - 1).toBe(2);
    const saved = fp({ chia_wallet: { ...WALLET_ON, backed_up: true } });
    const owed = failed({ madeWallet: true, error: FIND_ME_LEFT_OFF });
    for (const [asks, done] of [
      [findMeLater(fp({ chia_wallet: WALLET_ON }), true), findMeLater(saved, true)],
      ...[null, owed].map((one) => [findMeLeft(one, false, fp({ chia_wallet: WALLET_ON }), true), findMeLeft(one, false, saved, true, true)]),
      // These ask for the words themselves, of a wallet that was not known to be on. It is by now, so they are over.
      ...[
        failed({ at: 'wallet', madeWallet: true, error: FIND_ME_WALLET_UNSEEN }),
        failed({ at: 'wallet', late: true, error: FIND_ME_WALLET_UNKNOWN }),
        failed({ at: 'wallet', unknown: true, error: FIND_ME_WALLET_UNKNOWN }),
        failed({ unknown: true, madeWallet: true, error: findMeListUnknown(true) }),
      ].map((one) => [findMeLeft(one, false, null, true), findMeLeft(one, false, saved, true, true)]),
    ]) {
      expect(asks).toContain('24 words');
      expect(done).not.toContain('24 words');
    }
    expect(body('async function turnBankWallet(on: boolean): Promise<void> {')).toContain('if (native) void openBankBackupWindow();');
    expect(main.match(/\bopenBankBackupWindow\(\);/g)).toHaveLength(3);
  });

  it('says why a turn failed where the player can read it, and keeps the offer', () => {
    const turn = body('async function turnFindMe(): Promise<void> {');
    const failure = turn.slice(turn.indexOf('} else {\n    findMeFailed = result;'));
    const branch = failure.slice(0, failure.indexOf('\n  }\n'));
    // The panel does not stand for a node that is silent, or for one that has LIST ME on by now: ACCESS's own line says it then.
    const line = branch.indexOf('if (!findMeNeeds(after, findMeShell())) sayByNode((now, saved) => findMeLeft(result, false, now, hasNativeShell(), saved));');
    expect(line).toBeGreaterThan(0);
    // A failed turn is no answer, so the offer stays, unless the room answered while the turn ran, the turn's flag being down by then.
    expect(branch).not.toContain('markFindMeAsked');
    expect(branch).not.toContain('findMeAnswered');
    expect(branch.indexOf('considerFindMe();')).toBeGreaterThan(line);
    expect(turn.indexOf('findMeTurning = null;')).toBeLessThan(turn.indexOf('considerFindMe();'));
  });

  it('has the session take on the computers of another pass to the room the player stands in', () => {
    const paste = main.indexOf('// ADD PASS (issue #60 staged room-list)');
    expect(paste).toBeGreaterThan(0);
    const add = main.slice(paste, main.indexOf('// 🛰️ DEFAULT STATION (defaultStation.ts)', paste));
    // Before the ask, whose cap then carries their cards and goes by their key; then a handshake, whose record has the node dial them.
    // A session that has the room's own key by its deed keeps it, and so does one in a room of the player's own, whichever computer of
    // theirs made it, or in the welcome room, where no deed tells. Any other takes the pass's, also where the room is shown from the kept copy.
    expect(add).toContain('if (yjsSync && result.roomId === activeBootstrap?.roomId) {\n        const pass = decodeBootstrapInput(raw);\n        if (pass) activeBootstrap = networkProvider.takePassRoutes(pass, keepsRoomKey(result.roomId, activeBootstrap.roomKeyB64, pass.roomKeyB64)) ?? activeBootstrap;\n        // And so does a start tried again meanwhile (Retry-node, a lost link).\n        if (pendingBootstrapOverride?.roomId === result.roomId) pendingBootstrapOverride = activeBootstrap;\n        if (roomIsHere(yjsSync)) noteLastRoom(activeBootstrap, getDefaultRoomId());\n        yjsSync.resync();');
    // Asked for, and not waited for: a wait would bring them back once they have left by a door and the list's row reads READY.
    expect(add).toContain('roomWait.clear();\n        askForRoom(result.roomId);\n        setAccessFeedback(\n          roomIsHere(yjsSync)\n');
    expect(add.split('roomWait.forPass(result.roomId);')).toHaveLength(2);
    // With the same key there is none to keep, and the pass's computers come first: whoever made it is knocked on before the others.
    expect(body('function keepsRoomKey(roomId: string, roomKeyB64: string | undefined, passKeyB64: string | undefined): boolean {')).toContain('if (!passKeyB64 || passKeyB64 === roomKeyB64) return false;\n  return keyByDeed(roomId, roomKeyB64, passKeyB64, getIdentityPub()) ?? (roomHostedHere(roomId) || hasDeedHere(roomId) || roomId === DEFAULT_STATION.welcomeRoomId);');
    // The welcome room's own branch comes first: its passes are read by the record itself.
    expect(add.indexOf('result.roomId === DEFAULT_STATION.welcomeRoomId &&')).toBeGreaterThan(0);
    expect(add.indexOf('result.roomId === DEFAULT_STATION.welcomeRoomId &&')).toBeLessThan(add.indexOf('takePassRoutes('));
  });

  it('says that a room has not been reached where the node does not answer, and how to ask for it again: nothing keeps trying then', () => {
    const driver = main.slice(main.indexOf('// Auto-enter driver: when the just-added pass finishes warming'), main.indexOf('subscribePasses(considerFindMe);'));
    const silent = driver.indexOf('localNodeLive\n          ? `Couldn\'t reach that room yet: ');
    expect(silent).toBeGreaterThan(0);
    const [live, away] = driver.slice(silent).split('          : `');
    expect(live).toContain('your computer keeps trying: once it reads READY, ENTER takes you in.');
    // The welcome room may have been asked for by its own button, with no pass of it to paste. A pass to it that the player did paste may
    // name a friend's computer, which the button's own does not: that one is pasted again.
    expect(away).toContain('The node on your computer is not answering, so that room has not been reached. ` +\n            `It stays in your list: ${passSeed(rid) === DEFAULT_STATION.welcomeRoomLink ? `tap GO TO ${DEFAULT_STATION.name} again` : "paste its pass again"} once the node runs.`');
    expect(main).toContain('accessDefaultBtn.textContent = `🛰️ GO TO ${DEFAULT_STATION.name}`;');
  });

  it('starts each visit to ACCESS disarmed, with the offer in sight and its last failure still there', () => {
    const opened = main.indexOf('if (id === "access") {');
    expect(opened).toBeGreaterThan(0);
    const visit = main.slice(opened, main.indexOf('\n    }\n', opened));
    expect(visit).toContain('findMeArmed = null;\n      renderFindMe();\n      bringFindMeIntoView();');
    // The hint of a turn that ended out of sight sends the player here to read why.
    expect(visit).not.toContain('findMeFailed');
    // The view's own scroll, and nothing behind the phone: no scrollIntoView anywhere. By offsets, which a phone drawn at another scale keeps.
    const scroll = body('function bringFindMeIntoView(): void {');
    expect(scroll).toContain('if (!panel || !access || panel.hidden) return;');
    expect(scroll).toContain('const top = panel.offsetParent === access ? panel.offsetTop : panel.offsetTop - access.offsetTop;');
    expect(scroll).toContain('access.scrollTop = findMeScrollTop(top, panel.offsetHeight, access.clientHeight);');
    expect(scroll).not.toContain('getBoundingClientRect');
    expect(main).not.toContain('scrollIntoView');
    // Out of sight for the moment too, as a docked phone is while its player looks away: it is there when they look back.
    expect(body('function renderFindMe(): void {')).toContain('if (changed && b) bringFindMeIntoView();');
  });

  it('asks for a warmed room again by its cap and a resync, and for no other room', () => {
    const again = body('export function askAgain(roomId: string): void {', passes);
    expect(again).toContain('const pf = prefetches.get(roomId);\n  if (!pf) return;');
    expect(again).toContain('void pf.provider.refreshRoomCap().catch(');
    expect(again).toContain('pf.sync?.resync();');
  });

  it("stands under ACCESS's feedback line as one panel whose words main.ts writes", () => {
    // Announced: what CONFIRM did, and the 24 words to write down, are said in this line.
    const feedback = html.indexOf('<div id="access-feedback" role="status"></div>');
    const panel = html.indexOf(`<div class="phone-access-section" id="${FIND_ME_PANEL_ID}" hidden>`);
    expect(FIND_ME_PANEL_ID).toBe('access-find-me');
    expect(FIND_ME_BUTTON_ID).toBe('find-me-switch');
    expect(FIND_ME_LATER_ID).toBe('find-me-later');
    expect(feedback).toBeGreaterThan(0);
    expect(panel).toBeGreaterThan(feedback);
    const block = html.slice(panel, html.indexOf('</div>\n        </div>\n', panel));
    expect(block).toContain('<div class="phone-access-header">LET FRIENDS FIND ME</div>');
    expect(block).toContain('<div id="find-me-text"></div>');
    expect(block).toContain('<div id="find-me-warning" hidden></div>');
    expect(block).toContain('<div id="find-me-error" role="status" hidden></div>');
    expect(block).toContain(`<button type="button" id="${FIND_ME_BUTTON_ID}" aria-describedby="find-me-text find-me-warning"></button>`);
    expect(block).toContain(`<button type="button" id="${FIND_ME_LATER_ID}" aria-label="Not now: turn nothing on, and do not offer this again">NOT NOW</button>`);
    // It is inside the ACCESS view, and there is one of each in the page.
    const view = html.indexOf('<div id="phone-app-access" class="phone-app-view" tabindex="-1" data-stick-aside="list">');
    expect(view).toBeGreaterThan(0);
    expect(panel).toBeGreaterThan(view);
    for (const id of ['access-find-me', 'find-me-text', 'find-me-warning', 'find-me-error', 'find-me-switch', 'find-me-later']) {
      expect(html.split(`id="${id}"`).length - 1, id).toBe(1);
    }
    // The feedback line above it keeps the height of its words: shrunk to one line, the rest ran over the panel.
    const line = css.slice(css.indexOf('#access-feedback,\n      #contacts-feedback {'));
    expect(line.slice(0, line.indexOf('}'))).toContain('flex-shrink: 0;');
    // A section is a flex column, which would show a hidden one.
    for (const rule of ['#access-find-me[hidden],\n      #access-find-me [hidden] {\n        display: none;', '#find-me-warning {\n        color: #ffb300;\n        white-space: pre-line;', '#find-me-error {', '#find-me-switch[data-danger="true"] {', '#find-me-switch[aria-busy="true"] {']) {
      expect(css, rule).toContain(rule);
    }
  });
});
