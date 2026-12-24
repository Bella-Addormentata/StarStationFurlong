/**
 * 🤝 LET FRIENDS FIND ME in the SpacePhone's ACCESS: when it is offered, what
 * it says before CONFIRM, how a CONFIRM runs the wallet's turn and LIST ME's
 * in their order, and main.ts's, roomPasses.ts's and index.html's wiring.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { TurnResult } from './bankWallet';
import { MAINNET, TESTNET11 } from './chiaNetwork';
import {
  FIND_ME_ASKED_KEY, FIND_ME_BUTTON_ID, FIND_ME_EDGE, FIND_ME_HINT, FIND_ME_LATER, FIND_ME_LATER_ID, FIND_ME_NOT_CONFIRMED, FIND_ME_PANEL_ID, FIND_ME_WALLET_UNSEEN,
  findMeAsked, findMeDone, findMeEndHint, findMeListFailed, findMeListFailedAfterWallet, findMeNeeds, findMeOffer, findMeScrollTop, findMeView, findMeWalletFailed,
  findMeWarning,
  invitesByCard, letFriendsFindMe, markFindMeAsked, type FindMeStep, type FindMeUi,
} from './findMe';
import type { ListMeTarget } from './listMe';
import type { ChiaListing, ChiaWalletSwitch, LocalFingerprint } from './nodeFingerprint';

const BASE: LocalFingerprint = { hex: '00'.repeat(32), base64: 'A'.repeat(43) + '=', port: 4443, iroh_node_id: 'node-a', chia_net: MAINNET };
const FOR_MAINNET: ListMeTarget = { net: 'mainnet', node: 'node-a' };
/** LIST ME as a newcomer's node has it where the coins are real: off, and never chosen. */
const NEVER_CHOSEN: ChiaListing = { on: false, chosen: false, dish: true };
const LISTED: ChiaListing = { on: true, chosen: true, dish: true };
/** No wallet yet, on a node the desktop app started: it can make one and show its words. */
const NO_WALLET: ChiaWalletSwitch = { state: 'ready', mnemonic: true, backup: 'native' };
const WALLET_ON: ChiaWalletSwitch = { state: 'on', mnemonic: true, stays: true, backup: 'native' };
const fp = (over: Partial<LocalFingerprint> = {}): LocalFingerprint => ({ ...BASE, chia_listing: NEVER_CHOSEN, chia_wallet: NO_WALLET, ...over });

const IDLE: FindMeUi = { offered: true, armed: false, turning: null, error: null };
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
      expect(text).toContain('That room has not answered yet.');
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
      expect(findMeView(node, true, { offered: false, armed: true, turning: { needs: 'wallet', step: 'wallet' }, error: 'x' })).toEqual(NONE);
    }
  });

  it('offers the step, then CONFIRM under its warning, with NOT NOW beside both', () => {
    for (const [node, needs] of [[fp(), 'wallet'], [fp({ chia_wallet: WALLET_ON }), 'listing']] as const) {
      expect(findMeView(node, true, IDLE)).toEqual({ text: findMeOffer(needs), warning: null, error: null, button: OFFER, later: true });
      // Under CONFIRM the warning stands in the offer text's place: the two together are taller than the phone's screen.
      expect(findMeView(node, true, { ...IDLE, armed: true })).toEqual({ text: null, warning: findMeWarning(MAINNET, needs), error: null, button: CONFIRM, later: true });
    }
    const held = findMeView(fp({ chia_listing: { ...NEVER_CHOSEN, held: true } }), true, { ...IDLE, armed: true });
    expect(held.warning).toBe(findMeWarning(MAINNET, 'wallet', true));
  });

  it("shows the last turn's failure beside the offer, and beside CONFIRM", () => {
    expect(findMeView(fp(), true, { ...IDLE, error: 'why' })).toEqual({ text: findMeOffer('wallet'), warning: null, error: 'why', button: OFFER, later: true });
    expect(findMeView(fp(), true, { ...IDLE, armed: true, error: 'why' }).error).toBe('why');
  });

  it('shows nothing where the offer does not stand for the node that answers, a failure included', () => {
    const not: (LocalFingerprint | null)[] = [null, fp({ chia_net: TESTNET11 }), fp({ chia_listing: LISTED }), fp({ chia_wallet: { state: 'off' } })];
    for (const node of not) {
      expect(findMeView(node, true, { ...IDLE, armed: true, error: 'why' })).toEqual(NONE);
    }
    // No desktop app: no wallet is made, so none is offered.
    expect(findMeView(fp(), false, IDLE)).toEqual(NONE);
  });

  it('keeps an inert button while a turn is in flight, whatever the fingerprint reads meanwhile', () => {
    const steps: [FindMeStep, string][] = [['wallet', 'MAKING YOUR WALLET…'], ['listing', 'LISTING…']];
    // The wallet the turn has just made, LIST ME already on, the node away: the panel stays under the turn.
    for (const node of [fp(), fp({ chia_wallet: WALLET_ON }), fp({ chia_wallet: WALLET_ON, chia_listing: LISTED }), null]) {
      for (const [step, label] of steps) {
        expect(findMeView(node, true, { offered: true, armed: true, turning: { needs: 'wallet', step }, error: 'old' })).toEqual({
          text: findMeOffer('wallet'), warning: null, error: null, button: { act: 'confirm', label, danger: false, busy: true }, later: false,
        });
      }
    }
    expect(findMeView(fp({ chia_wallet: WALLET_ON }), true, { ...IDLE, turning: { needs: 'listing', step: 'listing' } }).text).toBe(findMeOffer('listing'));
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
  it('says what is on, where the words are, and what happens next', () => {
    const next = 'Your computer knocks on that room through Chia once its direct tries have run out. If the computer that invited you is running the game, that usually takes ten to twenty minutes, so keep the game open: when the room answers it reads READY under ROOMS, and ENTER takes you in.';
    expect(findMeDone(MAINNET, { madeWallet: false })).toBe(`LIST ME is on for Chia mainnet. ${next}`);
    expect(findMeDone(MAINNET, { madeWallet: true, window: true })).toBe(
      `Your SSF wallet is made and LIST ME is on for Chia mainnet. Write down the 24 words in the window that opened; you find them again in the SpacePhone's 🏦 BANK under BACK UP. ${next}`,
    );
    expect(findMeDone(MAINNET, { madeWallet: true })).toBe(`Your SSF wallet is made and LIST ME is on for Chia mainnet. Write down the wallet's 24 words: the SpacePhone's 🏦 BANK, BACK UP. ${next}`);
    // A window is named only for a wallet this step made.
    expect(findMeDone(MAINNET, { madeWallet: false, window: true })).toBe(findMeDone(MAINNET, { madeWallet: false }));
    // A player who jumped into the room has no ENTER to tap.
    const inside = findMeDone(MAINNET, { madeWallet: false, inside: true });
    expect(inside.endsWith('so keep the game open: when the room answers, it comes up around you.')).toBe(true);
    expect(inside).not.toMatch(/READY|ENTER/);
    for (const made of [{ madeWallet: false }, { madeWallet: true }, { madeWallet: true, window: true }, { madeWallet: true, inside: true }]) {
      expect(otherNames(findMeDone(MAINNET, made))).toBeNull();
    }
  });

  it('says after NOT NOW that nothing was turned on, and where the two switches are', () => {
    expect(FIND_ME_LATER).toBe("Nothing was turned on, and this is not offered again. The two switches are where they were: LIST ME in ⚙️ SETTINGS → 🌐 NETWORK, the SSF wallet in the SpacePhone's 🏦 BANK.");
  });

  it('words each failure by what is on now and what is still to do', () => {
    expect(findMeWalletFailed('why')).toBe('Your SSF wallet could not be made: why. LIST ME was left off.');
    expect(findMeListFailed('why')).toBe('LIST ME could not be turned on: why.');
    expect(findMeListFailedAfterWallet('why')).toBe(
      "Your SSF wallet is made, but LIST ME could not be turned on: why. Write down the wallet's 24 words (the SpacePhone's 🏦 BANK, BACK UP), and turn LIST ME on in ⚙️ SETTINGS → 🌐 NETWORK.",
    );
    expect(FIND_ME_WALLET_UNSEEN).toContain('so LIST ME was left off');
    expect(FIND_ME_WALLET_UNSEEN).toContain('write down its 24 words (BACK UP)');
    expect(FIND_ME_NOT_CONFIRMED).toContain('nothing was turned on');
  });

  it('has a hint for the room while ACCESS is out of sight', () => {
    expect(FIND_ME_HINT).toBe('That room has not answered yet. Open 🚪 ACCESS on your SpacePhone for a way to let it find you.');
    expect(findMeEndHint(true, true)).toBe("LIST ME is on. Write down your new SSF wallet's 24 words: the SpacePhone's 🏦 BANK, BACK UP.");
    expect(findMeEndHint(true, false)).toBe('LIST ME is on. Your computer knocks on that room through Chia if it cannot reach it directly.');
    for (const madeWallet of [false, true]) {
      expect(findMeEndHint(false, madeWallet)).toBe('LET FRIENDS FIND ME did not finish. Open 🚪 ACCESS on your SpacePhone to see what happened.');
    }
  });
});

describe('letFriendsFindMe', () => {
  /** A node whose fingerprint the two turns change, and a record of what was asked of it. */
  const world = (start: LocalFingerprint | null) => {
    const w = {
      now: start,
      asked: [] as string[],
      steps: [] as FindMeStep[],
      wallet: (async (): Promise<TurnResult> => {
        w.now = w.now && { ...w.now, chia_wallet: WALLET_ON };
        return { ok: true };
      }) as () => Promise<TurnResult>,
      list: (async (): Promise<TurnResult> => {
        w.now = w.now && { ...w.now, chia_listing: LISTED };
        return { ok: true };
      }) as (target: ListMeTarget) => Promise<TurnResult>,
      refresh: (async (): Promise<unknown> => undefined) as () => Promise<unknown>,
    };
    return w;
  };
  const run = (w: ReturnType<typeof world>, armedFor: ListMeTarget | null = FOR_MAINNET, shell = true) =>
    letFriendsFindMe({
      armedFor,
      shell,
      fingerprint: () => w.now,
      turnWallet: () => {
        w.asked.push('wallet');
        return w.wallet();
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
    });

  it('makes the wallet, then turns LIST ME on, reading the fingerprint again after each', async () => {
    const w = world(fp());
    expect(await run(w)).toEqual({ ok: true, madeWallet: true });
    expect(w.asked).toEqual(['wallet', 'refresh', 'list:mainnet:node-a', 'refresh']);
    expect(w.steps).toEqual(['wallet', 'listing']);
  });

  it('turns LIST ME on alone beside a wallet that is on', async () => {
    const w = world(fp({ chia_wallet: WALLET_ON }));
    expect(await run(w)).toEqual({ ok: true, madeWallet: false });
    expect(w.asked).toEqual(['list:mainnet:node-a', 'refresh']);
    expect(w.steps).toEqual(['listing']);
  });

  it('turns nothing on for a CONFIRM that stands for nothing', async () => {
    const refused = { ok: false, madeWallet: false, error: FIND_ME_NOT_CONFIRMED };
    // Not armed; armed on another node, or on this one's other network.
    for (const armedFor of [null, { net: 'mainnet', node: 'node-b' }, { net: 'testnet11', node: 'node-a' }]) {
      const w = world(fp());
      expect(await run(w, armedFor)).toEqual(refused);
      expect(w.asked).toEqual([]);
      expect(w.steps).toEqual([]);
    }
    // The offer no longer stands: LIST ME came on elsewhere, no node answers, no desktop app for a new wallet.
    for (const [node, shell] of [[fp({ chia_listing: LISTED }), true], [null, true], [fp(), false]] as const) {
      const w = world(node);
      expect(await run(w, FOR_MAINNET, shell)).toEqual(refused);
      expect(w.asked).toEqual([]);
    }
  });

  it('leaves LIST ME off when the wallet could not be made', async () => {
    const w = world(fp());
    w.wallet = async () => ({ ok: false, error: 'the disk is full' });
    expect(await run(w)).toEqual({ ok: false, madeWallet: false, error: findMeWalletFailed('the disk is full') });
    expect(w.asked).toEqual(['wallet', 'refresh']);
    expect(w.steps).toEqual(['wallet']);
    // A request that never reached the node is worded by the page.
    const lost = world(fp());
    lost.wallet = async () => { throw new TypeError('Failed to fetch'); };
    expect(await run(lost)).toEqual({ ok: false, madeWallet: false, error: findMeWalletFailed('the node on your computer could not be reached') });
    expect(lost.asked).toEqual(['wallet', 'refresh']);
  });

  it('goes by what the node holds after the turn, not by what the request answered', async () => {
    // Timed out, and went through all the same: the wallet is on, so LIST ME follows.
    const slow = world(fp());
    slow.wallet = async () => {
      slow.now = fp({ chia_wallet: WALLET_ON });
      return { ok: false, error: 'your station node did not answer in time' };
    };
    expect(await run(slow)).toEqual({ ok: true, madeWallet: true });
    expect(slow.asked).toEqual(['wallet', 'refresh', 'list:mainnet:node-a', 'refresh']);
    // Answered yes, and shows no wallet: LIST ME is not asked for, and the Bank is named for the words.
    const unseen = world(fp());
    unseen.wallet = async () => ({ ok: true });
    expect(await run(unseen)).toEqual({ ok: false, madeWallet: true, error: FIND_ME_WALLET_UNSEEN });
    expect(unseen.asked).toEqual(['wallet', 'refresh']);
    // Another node answers after the turn: its wallet is not the one confirmed for.
    const swapped = world(fp());
    swapped.wallet = async () => {
      swapped.now = fp({ iroh_node_id: 'node-b', chia_wallet: WALLET_ON });
      return { ok: true };
    };
    expect(await run(swapped)).toEqual({ ok: false, madeWallet: true, error: FIND_ME_WALLET_UNSEEN });
    expect(swapped.asked).toEqual(['wallet', 'refresh']);
  });

  it('says so when LIST ME did not come on, and that a wallet it made stays', async () => {
    const made = world(fp());
    made.list = async () => ({ ok: false, error: 'LIST ME was not confirmed' });
    expect(await run(made)).toEqual({ ok: false, madeWallet: true, error: findMeListFailedAfterWallet('LIST ME was not confirmed') });
    const had = world(fp({ chia_wallet: WALLET_ON }));
    had.list = async () => ({ ok: false, error: 'LIST ME was not confirmed' });
    expect(await run(had)).toEqual({ ok: false, madeWallet: false, error: findMeListFailed('LIST ME was not confirmed') });
    // A yes that the fingerprint does not bear out.
    const unseen = world(fp({ chia_wallet: WALLET_ON }));
    unseen.list = async () => ({ ok: true });
    expect(await run(unseen)).toEqual({ ok: false, madeWallet: false, error: findMeListFailed('the node on your computer does not show it on') });
    // A request that threw.
    const lost = world(fp({ chia_wallet: WALLET_ON }));
    lost.list = async () => { throw new TypeError('Failed to fetch'); };
    expect(await run(lost)).toEqual({ ok: false, madeWallet: false, error: findMeListFailed('the node on your computer could not be reached') });
    // A no, and on all the same: it is on.
    const slow = world(fp({ chia_wallet: WALLET_ON }));
    slow.list = async () => {
      slow.now = fp({ chia_wallet: WALLET_ON, chia_listing: LISTED });
      return { ok: false, error: 'your station node did not answer in time' };
    };
    expect(await run(slow)).toEqual({ ok: true, madeWallet: false });
  });

  it('never throws, a fingerprint read that fails included', async () => {
    const w = world(fp());
    w.refresh = async () => { throw new Error('no answer'); };
    expect(await run(w)).toEqual({ ok: true, madeWallet: true });
    // And needs no step listener.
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
    expect(render).toContain('findMeView(fp, hasNativeShell(), { offered: findMeFor !== null, armed: listMeStands(findMeArmed, fp), turning: findMeTurning, error: findMeError });');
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
    // A node that went leaves no CONFIRM armed for the next one, and one that answers as another node, or on another network, disarms it too.
    expect(refresh.slice(0, live)).toContain('findMeArmed = null;');
    expect(refresh.slice(gone)).toContain('if (!listMeStands(findMeArmed, fingerprint)) findMeArmed = null;');
  });

  it('offers it where a pasted private invite went unanswered, once, and only where the step would do something', () => {
    const driver = main.indexOf('// Auto-enter driver: when the just-added pass finishes warming');
    expect(driver).toBeGreaterThan(0);
    const auto = main.slice(driver, main.indexOf('subscribePasses(reconcileFindMe);', driver));
    // The player's own home that stays silent is another matter, with its own words.
    const vat = auto.indexOf('} else if (state === "offline" && forVat) {');
    const pasted = auto.indexOf('} else if (state === "offline") {');
    const current = auto.indexOf('} else if (state === "current") {');
    expect(vat).toBeGreaterThan(0);
    expect(pasted).toBeGreaterThan(vat);
    expect(current).toBeGreaterThan(pasted);
    expect(auto.slice(vat, pasted)).not.toContain('offerFindMe');
    expect(auto.slice(pasted, current)).toContain('offerFindMe(rid);');
    expect(auto.slice(pasted, current).indexOf('setAccessFeedback(')).toBeLessThan(auto.slice(pasted, current).indexOf('offerFindMe(rid);'));
    expect(main.split('offerFindMe(').length - 1).toBe(3); // the function, this call, and the one for a room the player stands in
    const offer = body('function offerFindMe(roomId: string): void {');
    const asked = offer.indexOf('if (findMeAnswered || findMeAsked(findMeStore())) return;');
    // A room that answered needs none, and one that is still loading is not given up yet.
    expect(offer).toContain('const state = passState(roomId);\n  if (state !== "offline" && (state !== "current" || roomHasAnswered(roomId))) return;');
    const card = offer.indexOf('if (!seed || !invitesByCard(decodeBootstrapInput(seed))) return;');
    const needs = offer.indexOf('if (!findMeNeeds(localNodeLive ? localFingerprint : null, hasNativeShell())) return;');
    const stands = offer.indexOf('findMeFor = roomId;');
    expect(asked).toBeGreaterThan(0);
    expect(card).toBeGreaterThan(asked);
    expect(needs).toBeGreaterThan(card);
    expect(stands).toBeGreaterThan(needs);
    expect(offer).toContain('const seed = passSeed(roomId);');
    // Out of sight, a hint over the room says where it is.
    expect(offer).toContain('if (!accessViewOnScreen()) showHint(FIND_ME_HINT, 8000);');
    // Offering turns nothing on.
    expect(offer).not.toMatch(/turnSsfWallet|turnListMe|turnFindMe|findMeArmed = listMeTarget/);
  });

  it('offers it too where the player stands in a room that has not answered: after a JUMP, or with its pass pasted again', () => {
    // No list gives that room up, so it is offered after as long as a room of the list is given.
    const inside = body('function offerFindMeInside(roomId: string): void {');
    expect(inside).toContain('window.setTimeout(() => offerFindMe(roomId), LOAD_TIMEOUT_MS);');
    expect(passes).toContain('export const LOAD_TIMEOUT_MS = 25_000;');
    expect(passes).toContain('const deadline = performance.now() + LOAD_TIMEOUT_MS;');
    expect(main).toContain('playerAskedFor(e.roomId);\n      offerFindMeInside(e.roomId);\n      void enterRoomFromPass(e.seed);');
    expect(body('function askForRoom(roomId: string): void {')).toContain('if (activeBootstrap?.roomId !== roomId) return;\n  void networkProvider.refreshRoomCap();\n  offerFindMeInside(roomId);');
    expect(main.split('offerFindMeInside(').length - 1).toBe(3); // the function, and these two
    // Being in a room is no answer from it: the room itself has to be here, and it has to be that room's session.
    const answered = body('function roomHasAnswered(roomId: string): boolean {');
    expect(answered).toContain('return state === "ready" || (state === "current" && yjsSync?.roomId === roomId && roomIsHere(yjsSync));');
  });

  it('drops the offer once its room answered or its pass is removed, and not under a turn', () => {
    const drop = body('function reconcileFindMe(): void {');
    expect(drop).toContain('if (findMeFor === null || findMeTurning) return;');
    expect(drop).toContain('if (passSeed(findMeFor) !== null && !roomHasAnswered(findMeFor)) return;');
    expect(drop).toContain('findMeFor = null;');
    expect(drop).toContain('findMeArmed = null;');
    // Heard from the list, and from the session the player stands in once the room itself is here.
    expect(main).toContain('subscribePasses(reconcileFindMe);');
    const here = main.indexOf('onRoomHere(sync, () => {\n    if (yjsSync !== sync || !activeBootstrap) return;');
    expect(here).toBeGreaterThan(0);
    expect(main.slice(here, main.indexOf('\n  });\n', here))).toContain('reconcileFindMe();');
    // A failure that still stands is not lost with the offer: it may name a wallet whose words want writing down.
    expect(drop.indexOf('if (findMeError) sayInAccess(findMeError);')).toBeGreaterThan(0);
    expect(drop.indexOf('if (findMeError) sayInAccess(findMeError);')).toBeLessThan(drop.indexOf('findMeError = null;'));
    // Dropping it is no answer: it may be offered for a later invite.
    expect(drop).not.toContain('markFindMeAsked');
    expect(drop).not.toContain('findMeAnswered');
  });

  it('takes a fresh tap for CONFIRM, no held key, no tap while a turn is in flight, and none from a phone that is put away', () => {
    const at = main.indexOf('const findMeBtn = document.getElementById(FIND_ME_BUTTON_ID) as HTMLButtonElement | null;\n  if (findMeBtn) {');
    expect(at).toBeGreaterThan(0);
    const wiring = main.slice(at, main.indexOf('// Room access mode selector', at));
    const inert = wiring.indexOf('if (findMeBtn.getAttribute("aria-disabled") === "true") return;');
    const away = wiring.indexOf('if (!accessViewOnScreen()) {');
    const fresh = wiring.indexOf('if (act !== "arm" && !freshTap((e as MouseEvent).detail, performance.now(), findMeChangedAt)) return;');
    const arm = wiring.indexOf('if (act === "arm") {');
    const confirm = wiring.indexOf('if (act === "confirm") void turnFindMe();');
    expect(inert).toBeGreaterThan(0);
    expect(away).toBeGreaterThan(inert);
    expect(fresh).toBeGreaterThan(away);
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
    // NOT NOW is an answer for good: taken only where it can be read.
    expect(wiring).toContain('document.getElementById(FIND_ME_LATER_ID)?.addEventListener("click", () => {\n    if (accessViewOnScreen()) declineFindMe();\n  });');
    const decline = body('function declineFindMe(): void {');
    expect(decline).toContain('if (findMeTurning || findMeFor === null) return;');
    expect(decline).toContain('markFindMeAsked(findMeStore());');
    expect(decline).toContain('sayInAccess(FIND_ME_LATER);');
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
    expect(turn).toContain('return await turnSsfWallet(localNodeOrigin, true);');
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
    expect(turn).toContain('const opens = result.madeWallet && accessViewOnScreen() && backupMode(after, shell) === "native" && opensAfterTurnOn(before, after, bankBackupPage, shell);');
    expect(turn).toContain('if (opens) void openBankBackupWindow();');
    const ok = turn.slice(turn.indexOf('if (result.ok) {'), turn.indexOf('} else {\n    findMeError = result.error;'));
    expect(ok).toContain('markFindMeAsked(findMeStore());');
    expect(ok).toContain('findMeFor = null;');
    // By the session that warms the room, or by the one the player stands in.
    expect(ok).toContain('const inside = passState(roomId) === "current";\n    askForRoom(roomId);\n    askAgain(roomId);\n    if (inside) yjsSync?.resync();');
    expect(ok).toContain('sayInAccess(findMeDone(after.chia_net, { madeWallet: result.madeWallet, window: opens, inside }));');
    // A turn that failed is no answer: the offer stays, with why.
    const failed = turn.slice(turn.indexOf('} else {\n    findMeError = result.error;'));
    expect(failed).not.toContain('markFindMeAsked');
    // A room that answered while the turn ran takes the offer with it, the turn's flag being down by then.
    expect(failed.slice(0, failed.indexOf('\n  }\n'))).toContain('reconcileFindMe();');
    expect(turn.indexOf('findMeTurning = null;')).toBeLessThan(turn.indexOf('reconcileFindMe();'));
    // Out of sight, a hint says how it ended.
    expect(turn).toContain('if (!accessViewOnScreen()) showHint(findMeEndHint(result.ok, result.madeWallet), 8000);');
    // It never asks the node for the words, nor marks them saved.
    expect(turn).not.toMatch(/api\/chia\/backup|backed_up|revealWords|markSaved/);
  });

  it('starts each visit to ACCESS disarmed, with the offer in sight and its last failure still there', () => {
    const opened = main.indexOf('if (id === "access") {');
    expect(opened).toBeGreaterThan(0);
    const visit = main.slice(opened, main.indexOf('\n    }\n', opened));
    expect(visit).toContain('findMeArmed = null;\n      renderFindMe();\n      bringFindMeIntoView();');
    // The hint of a turn that ended out of sight sends the player here to read why.
    expect(visit).not.toContain('findMeError');
    // The view's own scroll, and nothing behind the phone: no scrollIntoView anywhere. By offsets, which a phone drawn at another scale keeps.
    const scroll = body('function bringFindMeIntoView(): void {');
    expect(scroll).toContain('if (!panel || !access || panel.hidden) return;');
    expect(scroll).toContain('const top = panel.offsetParent === access ? panel.offsetTop : panel.offsetTop - access.offsetTop;');
    expect(scroll).toContain('access.scrollTop = findMeScrollTop(top, panel.offsetHeight, access.clientHeight);');
    expect(scroll).not.toContain('getBoundingClientRect');
    expect(main).not.toContain('scrollIntoView');
    expect(body('function renderFindMe(): void {')).toContain('if (changed && b && accessViewOnScreen()) bringFindMeIntoView();');
  });

  it('asks for a warmed room again by its cap and a resync, and for no other room', () => {
    const again = body('export function askAgain(roomId: string): void {', passes);
    expect(again).toContain('const pf = prefetches.get(roomId);\n  if (!pf) return;');
    expect(again).toContain('void pf.provider.refreshRoomCap().catch(');
    expect(again).toContain('pf.sync?.resync();');
  });

  it("stands under ACCESS's feedback line as one panel whose words main.ts writes", () => {
    const feedback = html.indexOf('<div id="access-feedback"></div>');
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
    const view = html.indexOf('<div id="phone-app-access" class="phone-app-view">');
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
