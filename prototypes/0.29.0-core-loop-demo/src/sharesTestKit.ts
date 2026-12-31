/**
 * 🧪⛓️ For the tests of companies whose shares are on Chia: a chain, and a node on it for each wallet, which answers as
 * the real one does (ssf-p2p-node/src/chia_shares/desk.rs, and chia_offer/desk.rs, parts_desk.rs and splash.rs where
 * shares are for sale). And Splash programs beside the nodes that have one, all linked with each other. No app code imports
 * it.
 */

import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils';
import type { OfferAsk, OffersLane, OfferWord, Trade } from './chiaOffers';
import type { Company } from './companyBook';
import { UNITS, markBytes, nameOf, type Answer, type Answers, type Question } from './companyOnChia';
import type { Line } from './companyLines';
import { verifyIdentity } from './keypair';
import { payloadOf } from './payTestKit';
import type { SharesAsk, SharesLane } from './shares';

const NET = 'testnet11';
const hashOf = (...of: unknown[]): string => bytesToHex(sha256(utf8ToBytes(of.join('|'))));

/** What a wallet's key is, and where its coins lie. */
const keyOf = (wallet: string): string => (hashOf('key', wallet) + hashOf('more', wallet)).slice(0, 96);
const homeOfKey = (key: string): string => hashOf('home', key);
export const homeOf = (wallet: string): string => homeOfKey(keyOf(wallet));
const addressOf = (home: string): string => `txch1${home}`;
const wordOf = (key: string, company: string, who: string): string => [1, 2, 3].map((part) => hashOf(part, key, company, who)).join('');
/** This wallet's word that `who` speaks for the shares of `company` in it. */
export const proofOf = (wallet: string, company: string, who: string): { net: string; key: string; word: string } => ({ net: NET, key: keyOf(wallet), word: wordOf(keyOf(wallet), company, who) });

const [MARK_FEE, SEND_FEE] = [200_000_000, 300_000_000];
/** So many blocks after it was sent something has run out. */
const GOOD_FOR = 64;

/** A tiny coin that names a line of a company's book. */
interface Left {
  height: number;
  at: number;
  company: string;
  line: string;
  sig: string;
  /** The address of the wallet that left it. */
  from: string;
  /** …with shares, under this name, for these addresses. */
  made?: { asset: string; code: string; hands: string };
}
interface Waits {
  wallet: string;
  what: string;
  until: number;
  /** So many of the wallet's units go out by it. */
  units?: number;
  lands: () => void;
}
/** What a wallet has signed for whoever comes first. (Its end is in seconds here, as the nodes tell it. Of one that somebody
 *  signed with another program it can be Infinity.) */
export interface Offered extends Trade {
  id: string;
  text: string;
  wallet: string;
  /** So much of what it gives lies still for it. */
  holds: number;
  /** What was bought of it: all at once, unless it is a lot. */
  parts: { amount: number; cost: number; fee: number; by: string; coin: string; height: number; at: number }[];
  /** Its seller took it back, in this block. */
  back?: number;
}
/** A Splash program on somebody's computer: at this port, and linked with so many others. (Without that it doesn't tell.) */
export interface Splash {
  port: number;
  peers?: number;
  /** Why it takes nothing. */
  no?: string;
}
/** One block, and what was there before it. */
interface Block {
  height: number;
  at: number;
  landing: Waits[];
  moves: number;
  left: number;
  offers: { one: Offered; parts: number; back?: number }[];
}
/** What the network takes for taking one, for a part of a lot that somebody has bought from, and for taking one's own
 *  back. */
const [TAKE_FEE, PART_FEE, BACK_FEE] = [600_000_000, 700_000_000, 300_000_000];
/** Paid so many blocks after it was taken, and ended for good so many seconds after its end. */
const [PAID, ENDED] = [6, 600];
/** (No letter that a text of the real ones lacks.) */
const textOf = (id: string, kind = 'offer1'): string => `${kind}${(id + hashOf('text', id)).replace(/1/g, 'q').replace(/b/g, 'p')}`;
/** What is left of it. */
export const leftOf = ({ give, parts }: Offered): number => give.amount - parts.reduce((sum, { amount }) => sum + amount, 0);
/** Does that lie on the chain by itself? There, then. */
export const isApart = (one: Offered): boolean => one.least !== undefined && one.parts.length > 0 && one.back === undefined && leftOf(one) > 0;
const restOf = ({ id, parts }: Offered): string => hashOf('rest', id, ...parts.map(({ coin }) => coin));
const homeOfLot = ({ id }: Offered): string => hashOf('lot', id);
type Reply = Record<string, unknown> & { ok: boolean };
const no = (why: string, error: string, more: object = {}): Reply => ({ ok: false, why, error, ...more });
const handsText = (hands: readonly { to: string; shares: number }[]): string => hands.map(({ to, shares }) => `${to}:${shares}`).sort().join();

export class SharesChain {
  height = 1_000;
  /** The time in the last block. */
  at = 0;
  /** What each wallet holds, in mojos: a whole coin where nothing is said. */
  readonly has = new Map<string, number>();
  /** What the nodes were asked, in order. */
  readonly asked: { wallet: string; ask: SharesAsk }[] = [];
  /** What a node says to the next requests of this kind, in place of its answer; null: nothing. `unheard`: it does what it
   *  is asked to, and its answer never arrives. */
  readonly instead = new Map<SharesAsk['op'], (object | null | 'unheard')[]>();
  /** The addresses at which there is so much that nobody can count it. */
  readonly flooded = new Set<string>();
  /** What was sent, and is in no block yet. */
  waits: Waits[] = [];
  /** All marks, in the order of their blocks. */
  readonly left: Left[] = [];
  /** What was signed for somebody to take, by its text. */
  readonly offers = new Map<string, Offered>();
  /** The texts that their sellers' nodes have lost, and others that they wrote for what is left of those. */
  private readonly lost = new Set<string>();
  private readonly again = new Map<string, Offered>();
  /** What the nodes were asked about those, in order, and what one says to the next of a kind in place of its answer. */
  readonly askedOf: { wallet: string; ask: OfferAsk }[] = [];
  readonly insteadOf = new Map<OfferAsk['op'], (object | null | 'unheard')[]>();
  /** The texts about which the chain gives no answer just now (null), or says that it doesn't know the seller's coins. */
  readonly unknown = new Map<string, null | 'unknown'>();
  /** The wallets in which all units of a kind are in one piece. */
  readonly inOne = new Set<string>();
  /** The Splash programs that run, by the wallet of the node beside them, … */
  readonly splashes = new Map<string, Splash>();
  /** …all that was told to everybody outside of the game, in order, … */
  readonly outside: string[] = [];
  /** …where the nodes say that they take in what their Splash program hears, … */
  hook = 'http://127.0.0.1:8080/api/splash';
  /** …and what each node heard of that: the last one first, and how many in all. */
  private readonly ears = new Map<string, { offers: { text: string; at: number }[]; count: number; last?: number }>();
  private readonly moves: { height: number; asset: string; from: string; to: string; units: number }[] = [];
  private coins = 0;

  /** `isSigned`: another way to look at a player's signature. */
  constructor(private readonly now: () => number = Date.now, private readonly isSigned: (by: string, bytes: Uint8Array, sig: string) => boolean = verifyIdentity) {}

  /** So many more blocks. What was sent is in the first of them. */
  block(blocks = 1): void {
    for (let nth = 0; nth < blocks; nth += 1) {
      const landing = this.waits.filter(({ until }) => this.height < until);
      const offers = [...this.offers.values()].map((one) => ({ one, parts: one.parts.length, back: one.back }));
      this.blocks.push({ height: this.height, at: this.at, landing, moves: this.moves.length, left: this.left.length, offers });
      this.height += 1;
      this.at = this.now();
      this.waits = [];
      for (const { lands } of landing) lands();
    }
  }
  private readonly blocks: Block[] = [];
  /** The last blocks are undone. What was sent for them waits for the next one, in the order that `sort` puts it in: of two
   *  who want the same the other one can be first then. */
  undo(blocks = 1, sort = (all: Waits[]): Waits[] => all): void {
    for (const { height, at, landing, moves, left, offers } of this.blocks.splice(-blocks).reverse()) {
      [this.height, this.at, this.moves.length, this.left.length] = [height, at, moves, left];
      for (const { one, parts, back } of offers) {
        one.back = back;
        for (const { by, cost, fee } of one.parts.splice(parts)) {
          this.has.set(by, this.has.get(by)! + cost + fee);
          this.has.set(one.wallet, this.has.get(one.wallet)! - cost);
        }
      }
      this.waits.unshift(...landing);
    }
    this.waits = sort(this.waits);
  }
  /** Another chain, just like this one, but nothing is for sale there. */
  copy(): SharesChain {
    const other = new SharesChain(this.now, this.isSigned);
    [other.height, other.at] = [this.height, this.at];
    other.left.push(...this.left);
    other.moves.push(...this.moves);
    return other;
  }
  /** Nothing of this kind ever arrives. */
  lose(what = ''): void {
    this.waits = this.waits.filter((one) => what && !one.what.startsWith(what));
  }

  /** How many units lie at this address, after that block. */
  held(asset: string, home: string, at = this.height): number {
    return this.moves.reduce((sum, move) => (move.asset !== asset || move.height > at ? sum : sum + (move.to === home ? move.units : 0) - (move.from === home ? move.units : 0)), 0);
  }
  /** …of which so many lie in nothing that this wallet has for sale, and are not on their way out of it. */
  private free(asset: string, wallet: string): number {
    const lie = [...this.offers.values()].filter((one) => one.wallet === wallet && one.give.asset === asset && this.wordOn(one) === 'open' && !isApart(one));
    const go = this.waits.filter((one) => one.wallet === wallet && one.what === `send ${asset}`);
    return Math.max(0, this.held(asset, homeOf(wallet)) - lie.reduce((sum, { holds }) => sum + holds, 0) - go.reduce((sum, { units = 0 }) => sum + units, 0));
  }
  /** Units go from one wallet to another one, in the next block. (An offer that somebody took does that too.) */
  move(asset: string, from: string, to: string, units: number): void {
    this.waits.push({
      wallet: from, what: `move ${asset}`, until: this.height + GOOD_FOR,
      lands: () => {
        if (this.held(asset, homeOf(from)) >= units) this.moves.push({ height: this.height, asset, from: homeOf(from), to: homeOf(to), units });
      },
    });
  }

  /** The way to the node that has this wallet. ('' for a node without one.) */
  lane(wallet: string): SharesLane {
    return async (ask) => {
      const [says, ...more] = this.instead.get(ask.op) ?? [];
      if (says !== undefined) {
        if (says === 'unheard') this.answer(wallet, ask);
        else this.asked.push({ wallet, ask });
        this.instead.set(ask.op, more);
        return says && says !== 'unheard' ? payloadOf({ op: ask.op, net: NET, ...says }) : null;
      }
      return payloadOf({ op: ask.op, net: NET, ...this.answer(wallet, ask) });
    };
  }
  /** …and to what it does for trades. */
  trades(wallet: string): OffersLane {
    return async (ask) => {
      const [says, ...more] = this.insteadOf.get(ask.op) ?? [];
      if (says !== undefined) {
        if (says === 'unheard') this.trade(wallet, ask);
        else this.askedOf.push({ wallet, ask });
        this.insteadOf.set(ask.op, more);
        return says && says !== 'unheard' ? payloadOf({ op: ask.op, net: NET, ...says }) : null;
      }
      return payloadOf({ op: ask.op, net: NET, ...this.trade(wallet, ask) });
    };
  }

  answer(wallet: string, ask: SharesAsk): Reply {
    this.asked.push({ wallet, ask });
    const mine = ['check', 'found', 'have', 'weigh', 'send', 'ready', 'decide', 'prove'].includes(ask.op);
    if (mine && !wallet) return no('off', 'this node has no wallet');
    const home = homeOf(wallet);
    switch (ask.op) {
      case 'check':
      case 'found': {
        const { company, line, by, sig, code, hands } = ask;
        const bad = this.badPlan(ask);
        if (bad) return bad;
        if (!this.isSigned(by, markBytes(NET, company, line), sig)) return no('refused', 'the player has not signed it');
        if (this.founding(ask)) return no('refused', 'the shares of this company are made already');
        if (this.first(code)) return no('taken', `another company's shares go by the name ${code} already`);
        if (this.waits.some((one) => one.wallet === wallet && one.what === `found ${company}`)) return no('busy', 'the shares of this company are being made already');
        const fee = 400_000_000 + 20_000_000 * hands.reduce((sum, { shares }) => sum + Math.ceil(Math.log2(shares + 1)), 0);
        const cost = { fee, total: fee + 100_000 + 3 };
        const pays = this.pay(wallet, cost.total, ask.op === 'found' ? ask.fee : undefined, fee);
        if (pays) return pays;
        if (ask.op === 'check') return { ok: true, cost };
        const asset = hashOf('asset', wallet, this.coins += 1);
        this.waits.push({
          wallet, what: `found ${company}`, until: this.height + GOOD_FOR,
          lands: () => {
            this.left.push({ height: this.height, at: this.at, company, line, sig, from: home, made: { asset, code, hands: handsText(hands) } });
            for (const { to, shares } of hands) this.moves.push({ height: this.height, asset, from: '', to, units: shares * UNITS });
          },
        });
        return { ok: true, sent: { asset, amount: 100 * UNITS, fee } };
      }
      case 'founded': {
        const bad = this.badPlan(ask);
        return bad ?? { ok: true, height: this.height, founding: this.founded(this.founding(ask)), first: this.founded(this.first(ask.code)) };
      }
      case 'code':
        return /^[A-Z]{3,5}$/.test(ask.code) && ask.code !== 'BEAM' ? { ok: true, height: this.height, first: this.founded(this.first(ask.code)) } : no('refused', 'a short name is three to five letters, A to Z, and none that goods or coins have');
      case 'have':
        return { ok: true, home, address: addressOf(home), have: ask.assets.map((asset) => ({ units: this.held(asset, home), free: this.free(asset, wallet) })) };
      case 'held':
        return { ok: true, height: ask.at ?? this.height, held: ask.homes.map((one) => this.held(ask.asset, one, ask.at)) };
      case 'was':
        return { ok: true, height: this.height, was: ask.homes.map((one, i) => (ask.ats[i] > this.height || this.flooded.has(one) ? null : this.held(ask.asset, one, ask.ats[i]))) };
      case 'sales': {
        const sold = [...this.offers.values()].flatMap(({ give, want, parts }) => (give.asset === ask.asset && !want.asset ? parts.map(({ height, at, amount, cost }) => ({ height, at: Math.floor(at / 1000), units: amount, price: cost })) : []));
        return { ok: true, height: this.height, sales: sold.sort((one, other) => other.height - one.height) };
      }
      case 'weigh':
      case 'send': {
        const { asset, amount } = ask;
        const to = ask.to.replace(/^txch1/, '');
        if (!/^[0-9a-f]{64}$/.test(to)) return no('refused', `${JSON.stringify(ask.to)} is no address on testnet11`);
        if (to === home) return no('refused', "that is this wallet's own address");
        if (!this.held(asset, home)) return no('empty', 'your wallet holds none of these units');
        const has = this.free(asset, wallet);
        if (!has) return no('busy', 'all of them lie in an offer');
        if (has < amount) return no('short', `your wallet can hand over ${has} of these units right now`, { reach: has });
        const pays = this.pay(wallet, SEND_FEE, ask.op === 'send' ? ask.fee : undefined, SEND_FEE);
        if (pays) return pays;
        if (ask.op === 'weigh') return { ok: true, cost: { fee: SEND_FEE, total: SEND_FEE } };
        this.waits.push({
          wallet, what: `send ${asset}`, until: this.height + GOOD_FOR, units: amount,
          lands: () => {
            if (this.held(asset, home) >= amount) this.moves.push({ height: this.height, asset, from: home, to, units: amount });
          },
        });
        return { ok: true, sent: { asset, amount, fee: SEND_FEE } };
      }
      case 'ready':
      case 'decide': {
        const { company, line, by, sig, asset } = ask;
        if (!this.isSigned(by, markBytes(NET, company, line), sig)) return no('refused', 'the player has not signed it');
        if (this.decision(ask)) return no('refused', 'this is decided already');
        if (this.waits.some((one) => one.wallet === wallet && one.what === `decide ${line}`)) return no('busy', 'this is being decided already');
        if (this.held(asset, home) < UNITS) return no('refused', 'only a wallet with a share in it can say that');
        const cost = { fee: MARK_FEE, total: MARK_FEE + 3 };
        const pays = this.pay(wallet, cost.total, ask.op === 'decide' ? ask.fee : undefined, MARK_FEE);
        if (pays) return pays;
        if (ask.op === 'decide') this.waits.push({ wallet, what: `decide ${line}`, until: this.height + GOOD_FOR, lands: () => void this.left.push({ height: this.height, at: this.at, company, line, sig, from: home }) });
        return { ok: true, cost };
      }
      case 'decided': {
        const there = this.decision(ask);
        return { ok: true, height: this.height, ...(there && { mark: this.marked(there, ask.asset), held: ask.homes.map((one) => this.held(ask.asset, one, there.height)) }) };
      }
      case 'marks': {
        const all = this.left.filter((one) => one.company === ask.company && (one.made ? this.isBy(one, ask.by) : ask.asset !== undefined && this.held(ask.asset, one.from, one.height) >= UNITS));
        const each = all.filter((one, i) => all.findIndex(({ line, made }) => line === one.line && !made === !one.made) === i);
        return { ok: true, height: this.height, marks: each.map((one) => this.marked(one, ask.asset)) };
      }
      case 'prove':
        return { ok: true, proof: { key: keyOf(wallet), sig: wordOf(keyOf(wallet), ask.company, ask.who), to: home } };
      case 'proven':
        return { ok: true, proven: ask.claims.map(({ who, key, sig }) => (sig === wordOf(key, ask.company, who) ? homeOfKey(key) : null)) };
    }
  }

  // ── What is for sale ──

  /** The computer with this wallet is gone, and the texts of its offers with it, and the Splash program. By the wallet alone
   *  its next node finds only what is left of lots, and writes another text for that. */
  loseTexts(wallet: string): void {
    this.splashes.delete(wallet);
    this.ears.delete(wallet);
    for (const one of this.offers.values()) {
      if (one.wallet !== wallet) continue;
      this.lost.add(one.text);
      if (isApart(one)) this.again.set(textOf(hashOf('again', one.id), 'partial1'), one);
    }
  }

  /** Everybody outside of the game hears of this offer: all whose Splash program is linked with others. */
  tell(text: string, from = ''): void {
    this.outside.push(text);
    for (const [wallet, { peers }] of this.splashes) {
      if (wallet === from || peers === 0) continue;
      const { offers = [], count = 0 } = this.ears.get(wallet) ?? {};
      const at = Math.floor(this.now() / 1000);
      this.ears.set(wallet, { offers: [{ text, at }, ...offers.filter((one) => one.text !== text)], count: count + 1, last: at });
    }
  }
  /** Somebody who doesn't play has some for sale, with a program of their own. */
  sellOutside(wallet: string, asset: string, units: number, price: number, { ends = Infinity, least }: { ends?: number; least?: number } = {}): string {
    const id = hashOf('offer', wallet, this.coins += 1);
    const text = textOf(id, least === undefined ? 'offer1' : 'partial1');
    this.offers.set(text, { id, text, wallet, give: { asset, amount: units }, want: { amount: price }, ends, holds: units, parts: [], ...(least !== undefined && { least }) });
    this.tell(text);
    return text;
  }
  /** All that this node has heard. */
  heardBy = (wallet: string): string[] => (this.ears.get(wallet)?.offers ?? []).map(({ text }) => text);
  /** What the node finds at this port. */
  private splashAt(wallet: string, port: number): object {
    const [is, { count = 0, last } = {}] = [this.splashes.get(wallet), this.ears.get(wallet)];
    const runs = is?.port === port;
    return { runs, ...(runs && is.peers !== undefined && { peers: is.peers }), hook: this.hook, heard: count, ...(last !== undefined && { last }) };
  }

  /** What this text leads to. */
  offerOf = (text: string): Offered | undefined => this.offers.get(text) ?? this.again.get(text);
  /** What became of it. */
  private wordOn(one: Offered): OfferWord {
    const { parts, back, ends, least } = one;
    if (parts.length && !leftOf(one)) return this.isPaid(parts.at(-1)!) ? 'paid' : 'landing';
    if (back !== undefined && least !== undefined && parts.length) return 'back';
    return this.now() / 1000 >= ends + ENDED ? 'ended' : back !== undefined ? 'back' : 'open';
  }
  private isPaid = ({ height }: { height: number }): boolean => this.height >= height + PAID;
  private isMoving = ({ text }: Offered, wallet: string): boolean => this.waits.some((one) => one.wallet === wallet && [`take ${text}`, `back ${text}`].includes(one.what));
  /** Why nobody can take it any more, or its seller can't take it back. */
  private gone(one: Offered, isOwn = false): Reply | null {
    const word = this.wordOn(one);
    if (word === 'open' && one.ends >= this.now() / 1000 + 120) return null;
    if (isOwn && isApart(one)) return null;
    return no('gone', word === 'back' ? 'whoever made this offer has taken it back' : word === 'open' || word === 'ended' ? 'this offer has ended' : one.least === undefined ? 'somebody has taken this offer' : 'all of it has been bought');
  }
  /** Why nobody can have just so much of it. */
  private noPart(one: Offered, units: number): Reply | null {
    const [left, least] = [leftOf(one), one.least ?? one.give.amount];
    if (units < least) return no('refused', `a buyer takes ${least} at least`);
    return units === left || left - units >= least ? null : no('fewer', `only ${left} are left`, { reach: left });
  }

  trade(wallet: string, ask: OfferAsk): Reply {
    this.askedOf.push({ wallet, ask });
    if (!wallet && !['check', 'splash', 'show', 'heard'].includes(ask.op) && !(ask.op === 'look' && ask.offers.length)) return no('off', 'this node has no wallet');
    const now = this.now() / 1000;
    const read = ({ give, want, ends, least }: Offered, text: string): object => ({ id: hashOf('id', text), give, want, ...(ends !== Infinity && { ends }), ...(least !== undefined && { least }) });
    if (ask.op === 'splash') return { ok: true, splash: this.splashAt(wallet, ask.port) };
    if (ask.op === 'show') {
      const text = ask.text.toLowerCase(); // (in capitals it is the same one)
      const [mine, is] = [this.offerOf(text), this.splashes.get(wallet)];
      if (mine?.wallet !== wallet || now >= mine.ends) return no('refused', 'only an offer of your own that still stands is shown outside of the game');
      if (is?.port !== ask.port) return no('nosplash', `no Splash program answers at port ${ask.port} of this computer`);
      if (is.no) return no('refused', `your Splash program did not take it: ${is.no}`);
      if (is.peers !== 0) this.tell(text, wallet);
      return { ok: true, splash: this.splashAt(wallet, ask.port) };
    }
    if (ask.op === 'heard') {
      if (ask.assets.length > 64) return no('refused', 'name 64 kinds of units at most');
      const all = (this.ears.get(wallet)?.offers ?? []).map(({ text, at }) => ({ is: this.offerOf(text), text, at }));
      return { ok: true, outside: all.flatMap(({ is, text, at }) => (is && is.wallet !== wallet && ask.assets.includes(is.give.asset!) && now < is.ends ? [{ ...read(is, text), text, at }] : [])) };
    }
    const costOf = ({ give, want }: Offered, units: number): number => (units * want.amount) / give.amount;
    const one = 'text' in ask ? this.offerOf(ask.text) : undefined;
    if ('text' in ask && !one) return no('refused', 'this is no offer');
    const nothing = 'text' in ask ? this.unknown.get(ask.text) : undefined;
    if (nothing !== undefined) return nothing ? no('gone', 'the chain does not know the coins of this offer') : no('silent', 'the chain gives no answer');
    switch (ask.op) {
      case 'weigh':
      case 'make': {
        const { give, want, ends, least } = ask;
        const asset = give.asset!;
        if (ends < now + 300 || ends > now + 7 * 24 * 60 * 60) return no('refused', 'an offer stands for 5 minutes at least and 7 days at most');
        if (!this.held(asset, homeOf(wallet))) return no('empty', 'your wallet holds none of these units');
        const free = this.free(asset, wallet);
        if (!free) return no('busy', 'all of them lie in an offer');
        if (free < give.amount) return no('short', `your wallet can hand over ${free} of these units right now`, { reach: free });
        if (least !== undefined && (least < 1 || least > give.amount || (least * want.amount) / give.amount < 1e9)) return no('refused', 'its smallest part costs 1000000000 mojos at least');
        const holds = this.inOne.has(wallet) ? free : give.amount;
        if (ask.op === 'weigh') return { ok: true, holds };
        if (holds > ask.holds) return no('other', `${holds} of it would lie still for it by now, more than you were shown`);
        const id = hashOf('offer', wallet, this.coins += 1);
        const made: Offered = { id, text: textOf(id, least === undefined ? 'offer1' : 'partial1'), wallet, give, want, ends, holds, parts: [], ...(least !== undefined && { least }) };
        this.offers.set(made.text, made);
        return { ok: true, holds, offer: { ...read(made, made.text), own: true, text: made.text } };
      }
      case 'check': {
        const isOwn = one!.wallet === wallet;
        const no_ = this.gone(one!, isOwn) ?? (!isOwn && ask.part ? this.noPart(one!, ask.part) : null);
        const lot = one!.least !== undefined && { left: leftOf(one!), ...(!isOwn && ask.part && { cost: costOf(one!, ask.part) }) };
        return no_ ?? { ok: true, offer: { ...read(one!, ask.text), ...(isOwn && { own: true }), fee: isOwn ? BACK_FEE : one!.parts.length ? PART_FEE : TAKE_FEE, ...lot } };
      }
      case 'take': {
        const { give, want, text, least, parts, wallet: seller } = one!;
        const [amount, cost] = [ask.give.amount, ask.want.amount];
        const isShown = ask.give.asset === give.asset && ask.want.asset === want.asset && cost === costOf(one!, amount) && (least !== undefined || amount === give.amount);
        if (!isShown) return no('other', 'this offer is not the one that you were shown');
        if (seller === wallet) return no('refused', 'this offer is your own: take it back instead');
        const [fee, has, after, rest] = [parts.length ? PART_FEE : TAKE_FEE, this.has.get(wallet) ?? 1e12, parts.length, restOf(one!)];
        const gone = this.gone(one!);
        if (!gone && this.isMoving(one!, wallet)) return no('busy', 'you are taking this offer already');
        const no_ = gone ?? this.noPart(one!, amount) ?? (!has ? no('empty', 'your wallet is empty') : has < cost + fee ? no('short', `your wallet can pay ${Math.max(0, has - fee)} mojos right now`, { reach: Math.max(0, has - fee) }) : null);
        if (no_) return no_;
        if (fee > ask.fee) return no('other', `the network takes ${fee} mojos for it by now, more than you were shown`);
        const coin = hashOf('part', text, this.coins += 1);
        this.waits.push({
          wallet, what: `take ${text}`, until: this.height + GOOD_FOR,
          lands: () => {
            // (Whoever bought a part before them has spent what they wanted to buy from.)
            if (restOf(one!) !== rest || one!.back !== undefined || this.at / 1000 >= one!.ends) return;
            const asset = give.asset!;
            // (Its seller may have bought them in a block that is undone.)
            if (!after && this.held(asset, homeOf(seller)) < give.amount) return;
            if (least !== undefined && !after) this.moves.push({ height: this.height, asset, from: homeOf(seller), to: homeOfLot(one!), units: give.amount });
            parts.push({ amount, cost, fee, by: wallet, coin, height: this.height, at: this.at });
            this.has.set(wallet, (this.has.get(wallet) ?? 1e12) - cost - fee);
            this.has.set(seller, (this.has.get(seller) ?? 1e12) + cost);
            this.moves.push({ height: this.height, asset, from: least === undefined ? homeOf(seller) : homeOfLot(one!), to: homeOf(wallet), units: amount });
          },
        });
        return { ok: true, sent: { ...give, amount, fee, coin, ...(least !== undefined && { after }) } };
      }
      case 'back': {
        const { give, text, holds } = one!;
        if (one!.wallet !== wallet) return no('refused', 'this offer is not yours');
        const gone = this.gone(one!, true);
        if (!gone && this.isMoving(one!, wallet)) return no('busy', 'you are taking this offer back already');
        const no_ = gone ?? this.pay(wallet, BACK_FEE, ask.fee, BACK_FEE);
        if (no_) return no_;
        const [rest, left] = [restOf(one!), leftOf(one!)];
        this.waits.push({
          wallet, what: `back ${text}`, until: this.height + GOOD_FOR,
          lands: () => {
            if (restOf(one!) !== rest) return;
            if (isApart(one!)) this.moves.push({ height: this.height, asset: give.asset!, from: homeOfLot(one!), to: homeOf(wallet), units: left });
            one!.back = this.height;
          },
        });
        return { ok: true, sent: { ...give, amount: isApart(one!) ? left : holds, fee: BACK_FEE } };
      }
      case 'look': {
        if (ask.offers.length > 32) return no('refused', 'no more than 32 at a time');
        const own = [...this.offers, ...this.again].filter(([text, other]) => other.wallet === wallet && !this.lost.has(text) && this.unknown.get(text) !== null);
        const all = ask.offers.length ? ask.offers.map((text) => [text, this.offerOf(text)] as const) : own;
        return {
          ok: true,
          seen: all.map(([text, other]) => {
            if (!other || this.unknown.get(text) === null) return null;
            if (this.unknown.has(text)) return { ...read(other, text), word: 'unknown', ...(other.least !== undefined && { left: other.give.amount, parts: [] }), ...(!ask.offers.length && { text }) };
            const { parts, least, back } = other;
            const word = this.wordOn(other);
            return {
              ...read(other, text), word, ...((word === 'back' ? !this.isPaid({ height: back! }) : (word === 'open' || isApart(other)) && this.isMoving(other, wallet)) && { moving: true }),
              ...(parts.length && !leftOf(other) && { height: parts.at(-1)!.height }), ...(parts.some(({ by }) => by === wallet) && { got: true }),
              ...(least !== undefined && {
                left: leftOf(other), ...(isApart(other) && { apart: restOf(other) }),
                parts: parts.map((one) => ({ amount: one.amount, cost: one.cost, height: one.height, ...(!this.isPaid(one) && { landing: true }), ...(one.by === wallet && { coin: one.coin }) })),
              }),
              ...(!ask.offers.length && { text }),
            };
          }),
        };
      }
    }
  }

  /** A mark that somebody left without this game: any wallet, any line. */
  leave(mark: Omit<Left, 'height' | 'at'>): void {
    this.waits.push({ wallet: '', what: 'leave', until: this.height + GOOD_FOR, lands: () => void this.left.push({ ...mark, height: this.height, at: this.at }) });
  }

  private isBy = ({ company, line, sig }: Left, by: string): boolean => this.isSigned(by, markBytes(NET, company, line), sig);
  private badPlan({ code, hands }: { code: string; hands: readonly { to: string; shares: number }[] }): Reply | null {
    if (!/^[A-Z]{3,5}$/.test(code)) return no('refused', 'a short name is three to five letters, A to Z, and none that goods or coins have');
    if (new Set(hands.map(({ to }) => to)).size < hands.length) return no('refused', 'every address is named once');
    return hands.reduce((sum, { shares }) => sum + shares, 0) === 100 && hands.every(({ shares }) => shares >= 1) ? null : no('refused', 'all 100 shares go to somebody, and no more than those');
  }
  /** Takes it out of the wallet, unless it is only asked what it costs. */
  private pay(wallet: string, total: number, shown: number | undefined, fee: number): Reply | null {
    const has = this.has.get(wallet) ?? 1e12;
    if (!has) return no('empty', 'the wallet is empty');
    if (has < total) return no('short', `this takes one coin of ${total} mojos`, { reach: has });
    if (shown === undefined) return null;
    if (fee > shown) return no('other', `the network takes ${fee} mojos for it, more than you were shown`);
    this.has.set(wallet, has - total);
    return null;
  }
  private founding({ company, line, by, code, hands }: { company: string; line: string; by: string; code: string; hands: readonly { to: string; shares: number }[] }): Left | undefined {
    return this.left.find((one) => one.company === company && one.line === line && one.made?.code === code && one.made.hands === handsText(hands) && this.isBy(one, by));
  }
  private first = (code: string): Left | undefined => this.left.find(({ made }) => made?.code === code);
  private founded = (one: Left | undefined): object | undefined => one && { asset: one.made!.asset, height: one.height, at: Math.floor(one.at / 1000) };
  private decision = ({ company, line, by, asset }: { company: string; line: string; by: string; asset: string }): Left | undefined =>
    this.left.find((one) => one.company === company && one.line === line && !one.made && this.isBy(one, by) && this.held(asset, one.from, one.height) >= UNITS);
  private marked = ({ line, height, at, from, made }: Left, asset?: string): object =>
    ({ line, height, at: Math.floor(at / 1000), from, units: asset ? this.held(asset, from, height) : 0, ...(made && { asset: made.asset }) });
}

/** All that a game would know of Chia after it asked for everything there is to ask: what companyChain.ts comes to in the
 *  end, by a way of its own. `read`: reads the book by these answers. */
export function allAnswers(chain: SharesChain, co: string, lines: ReadonlyMap<string, Line>, now: number, read: (answers: Answers) => Company, wallet = ''): Answers {
  const said = new Map<string, Answer[Question['op']]>();
  let answers: Answers = { net: NET, said };
  const seconds = (of: object | undefined): { height: number; at: number } & Record<string, unknown> => ({ ...(of as { height: number; at: number }), at: (of as { at: number }).at * 1000 });
  for (let round = 0; round < 1_000; round += 1) {
    const { chia, founder, asked, mayBeThere } = read(answers);
    const asset = chia?.asset;
    if (mayBeThere && (!answers.marks || answers.marks.asset !== asset)) {
      const { marks } = chain.answer(wallet, { op: 'marks', company: co, by: founder, ...(asset && { asset }) }) as unknown as { marks: object[] };
      const all = marks.map((one) => seconds(one) as unknown as { line: string; height: number; at: number; asset?: string });
      answers = { ...answers, marks: { all: all.map(({ line, height, at, asset: made }) => ({ line, height, at, ...(made && { asset: made }) })), more: false, height: chain.height, at: now, ...(asset && { asset }) } };
      continue;
    }
    const homes = chia?.wallets.map(({ home }) => home) ?? [];
    const open = asked.filter((question) => !said.has(nameOf(question)));
    if (chia && (answers.held?.asset !== asset || homes.some((home) => !answers.held!.units.has(home)))) {
      answers = { ...answers, held: { asset: chia.asset, units: new Map(homes.map((home) => [home, chain.held(chia.asset, home)])), height: chain.height, at: now } };
      continue;
    }
    if (!open.length) return answers;
    for (const question of open) said.set(nameOf(question), answerTo(chain, co, founder, lines, question));
  }
  throw new Error('there is no end to what it asks');
}
function answerTo(chain: SharesChain, company: string, by: string, lines: ReadonlyMap<string, Line>, question: Question): Answer[Question['op']] {
  switch (question.op) {
    case 'proven': {
      const line = lines.get(question.line)!;
      if (line.k !== 'goes' && line.k !== 'speaks') return null;
      return (chain.answer('', { op: 'proven', company, claims: [{ who: line.by, key: line.key, sig: line.word }] }).proven as (string | null)[])[0];
    }
    case 'founded': {
      const { line, code, hands } = question;
      const { founding, first } = chain.answer('', { op: 'founded', company, line, by, code, hands: hands.map(([to, shares]) => ({ to, shares })) }) as unknown as { founding?: { asset: string; height: number; at: number }; first?: { asset: string } };
      return founding ? { ...founding, at: founding.at * 1000, isFirst: first?.asset === founding.asset } : null;
    }
    case 'held':
      return chain.held(question.asset, question.home, question.height);
    case 'decided': {
      const { mark, held } = chain.answer('', { op: 'decided', company, line: question.line, by: question.by, asset: question.asset, homes: question.homes }) as unknown as { mark?: { height: number; at: number }; held: number[] };
      return mark ? { height: mark.height, at: mark.at * 1000, units: held.reduce((sum, units) => sum + units, 0) } : null;
    }
  }
}
