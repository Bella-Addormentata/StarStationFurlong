/**
 * 🧪⛓️ For the tests of what players pay each other (pay.ts): a chain, and a node on it for each
 * wallet, which answers as the real one does (chia_pay.rs). No app code imports it.
 */

import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils';
import { TESTNET11, type ChiaNetworkId } from './chiaNetwork';
import { NETWORK_FEE, setPayLane, type PayAsk, type PayLane, type SaleAsked, type SaleWord } from './pay';

const hashOf = (...of: unknown[]): string => bytesToHex(sha256(utf8ToBytes(of.join('|'))));

/** The sale key of a wallet for a room. */
export const saleKeyOf = (wallet: string, room: string): string => (hashOf('key', wallet, room) + hashOf('more', wallet, room)).slice(0, 96);

/** What a node sends back. */
export const payloadOf = (answer: object): string => btoa(JSON.stringify(answer));

/** So many blocks after it is signed a payment has run out. */
const GOOD_FOR = 64;

export class TestChain {
  height = 1000;
  /** What each wallet holds, in mojos. */
  readonly has = new Map<string, number>();
  /** What the nodes were asked, in order. */
  readonly asked: { wallet: string; room: string; ask: PayAsk }[] = [];
  /** What a node says to the next request of this kind, in place of its answer; null: nothing. */
  readonly instead = new Map<PayAsk['op'], object | null>();
  /** The payments that are on it, or on their way there. */
  readonly sales = new Map<string, { wallet: string; key: string; amount: number; word: SaleWord; moved: boolean }>();
  private readonly signed = new Map<string, { wallet: string; key: string; sale: SaleAsked }>();

  constructor(readonly net: ChiaNetworkId = 'testnet11') {}

  /** The node that this wallet is on. */
  node(wallet: string): PayLane {
    return { net: () => TESTNET11, ask: async (room, ask) => this.answer(wallet, room, ask) };
  }

  /** The player with this wallet is at the game now. */
  play(wallet: string): void {
    setPayLane(this.node(wallet));
  }

  /** All that is on its way arrives, or never does. */
  settle(word: SaleWord = 'paid'): void {
    for (const sale of this.sales.values()) if (sale.word === 'waiting' || sale.word === 'landing') sale.word = word;
  }

  private answer(wallet: string, room: string, ask: PayAsk): string | null {
    this.asked.push({ wallet, room, ask });
    if (this.instead.has(ask.op)) {
      const says = this.instead.get(ask.op);
      this.instead.delete(ask.op);
      return says ? payloadOf({ op: ask.op, net: this.net, ...says }) : null;
    }
    return payloadOf({ op: ask.op, net: this.net, ...this.does(wallet, room, ask) });
  }

  /** So much, less the fee for each coin, goes to this wallet. */
  private moves(to: string, sales: number, sum: number): object {
    const fee = NETWORK_FEE * sales;
    this.has.set(to, (this.has.get(to) ?? 0) + sum - fee);
    return { ok: true, moved: { sales, amount: sum - fee, fee, coin: hashOf('moved', to, sum, this.height) } };
  }

  private does(wallet: string, room: string, ask: PayAsk): object {
    const has = this.has.get(wallet) ?? 0;
    const own = saleKeyOf(wallet, room);
    switch (ask.op) {
      case 'key':
        return { ok: true, key: own };
      case 'sign': {
        if (has === 0) return { ok: false, why: 'empty', error: 'the wallet is empty' };
        if (has < ask.amount + NETWORK_FEE) return { ok: false, why: 'short', error: 'not enough', reach: Math.max(0, has - NETWORK_FEE) };
        const sale: SaleAsked = { n: ask.n, coin: hashOf(wallet, ask.key, ask.n, ask.amount, this.signed.size, this.height), amount: ask.amount, ends: this.height + GOOD_FOR };
        this.signed.set(sale.coin, { wallet, key: ask.key, sale });
        return { ok: true, signed: { ...sale, fee: NETWORK_FEE } };
      }
      case 'send': {
        const ready = this.signed.get(ask.coin);
        this.signed.delete(ask.coin);
        if (!ready) return { ok: false, why: 'unknown', error: 'there is no such payment' };
        this.has.set(wallet, has - ready.sale.amount - NETWORK_FEE);
        this.sales.set(ask.coin, { wallet, key: ready.key, amount: ready.sale.amount, word: 'waiting', moved: false });
        return { ok: true };
      }
      case 'drop':
        this.signed.delete(ask.coin);
        return { ok: true };
      case 'look':
        return {
          ok: true,
          sales: ask.sales.map(({ coin, amount, ends }) => {
            const it = this.sales.get(coin);
            if (!it) return { coin, word: this.height >= ends ? 'gone' : 'waiting' };
            return it.key !== (ask.key ?? own) || it.amount !== amount ? { coin, word: 'other' } : { coin, word: it.word, ...(it.moved && { moved: true }) };
          }),
        };
      case 'collect': {
        const theirs = ask.sales.map(({ coin }) => this.sales.get(coin)).filter((it) => it?.key === own && it.word !== 'waiting' && !it.moved);
        if (theirs.length === 0) return { ok: false, why: 'empty', error: 'there is nothing to collect right now' };
        for (const it of theirs) it!.moved = true;
        return this.moves(wallet, theirs.length, theirs.reduce((sum, it) => sum + it!.amount, 0));
      }
      case 'return': {
        const it = this.sales.get(ask.sales[0].coin);
        if (it?.key !== own || it.word === 'waiting') return { ok: false, why: 'refused', error: 'that sale was not paid to this wallet' };
        if (it.moved) this.has.set(wallet, has - it.amount); // out of the wallet, where it was collected
        it.moved = true;
        return this.moves(it.wallet, 1, it.amount);
      }
    }
  }
}
