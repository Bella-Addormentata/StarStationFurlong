/**
 * ⛓️🖋 What a player does with the shares of a company on Chia: they say that theirs go there, make all of them, send some
 * on, show that the ones in their wallet are theirs, and have it there that something is decided.
 *
 * Each of these first asks the player's node what it takes, and then the player. Only then is anything signed or sent: the
 * line in the company's book before what goes out to Chia, as that names the line. What is signed is in companyBook.ts,
 * what the node does in shares.ts, and the buttons are in companyView.ts.
 *
 * Pinned by companyMoves.test.ts.
 */

import { SHARES, goToChia, lineId, makeShares, sayDecided, speakFor, type Company, type Line, type Me, type OfWallet, type Written } from './companyBook';
import { companyBook, sign } from './companyBooks';
import { mineOf, sentOff } from './companyChain';
import { GOES_FOR, ON_ITS_WAY, UNITS, markBytes, type Wait } from './companyOnChia';
import type { ChiaNetwork } from './chiaNetwork';
import { getIdentityPub, signIdentity } from './keypair';
import { listed } from './ore';
import { coinsOf, paysOn } from './pay';
import { askShares, noWords, sharesWords, type SharesAsk, type SharesReply } from './shares';

/** What came of it. */
export interface Done {
  say: string;
  /** …as they wanted it. */
  isDone?: true;
  /** Is there no more need to say so? */
  isOver?: () => boolean;
}
/** …or what to ask them before, and what is done once they are sure. */
export type Move = Done | { ask: string; go: () => Promise<Done> };

const me = (): Me => ({ key: getIdentityPub(), now: Date.now() });
const CHANGED = 'Something has changed in its book meanwhile. Look at it again.';
const CANT_TELL = "This game can't tell just now how its shares stand on Chia.";
const onWay = (isOne: boolean): string => `${isOne ? 'is on its' : 'are on their'} way to Chia. That takes a few minutes, and half an hour at most.`;

/** The node's answer, or in words why it does nothing. */
async function node(ask: SharesAsk, net: ChiaNetwork, isSending = false): Promise<SharesReply | string> {
  const reply = await askShares(ask);
  return reply.ok ? reply : noWords(reply, net, isSending);
}
/** …where it was to send something. Without an answer nobody knows whether it did. */
const NO_ANSWER = 'Your node gave no answer, so it may have gone out or not. Try it again if nothing comes of it: it never goes out twice.';
const NOT_READ = 'Your node answers in a way that this game doesn\'t know. One of the two is out of date.';
/** No more than that, as people read it. */
const coins = (mojos: number, net: ChiaNetwork): string => coinsOf(Math.ceil(mojos / 1e7) * 1e7, net);

/** When this game last sent something out by these lines, and if that went wrong, why. */
const tries = new Map<string, { at: number; why?: string }>();
export const whyNot = (line: string): string | undefined => tries.get(line)?.why;
/** Somebody signed this for Chia to name. Can it still be on its way there, as far as this game knows? */
export function isOnItsWay({ line, at }: { line: string; at: number }, now = Date.now()): boolean {
  const last = tries.get(line);
  return last?.why === undefined && now - Math.max(at, last?.at ?? 0) < ON_ITS_WAY;
}
/** Something goes out to Chia that names this line. (The node sends no two that name the same one, as long as it runs.) */
async function sendOut(co: string, line: string, ask: SharesAsk, net: ChiaNetwork, done: Done): Promise<Done> {
  sentOff(co);
  const reply = await askShares(ask);
  const why = reply.ok ? undefined : reply.why === 'silent' ? NO_ANSWER : noWords(reply, net);
  tries.set(line, { at: Date.now(), ...(why && { why }) });
  return why ? { say: why } : done;
}

/** The player's wallet, with its word that the shares of this company in it are theirs. */
async function myWallet(company: string, net: ChiaNetwork): Promise<(OfWallet & { home: string }) | string> {
  const reply = await node({ op: 'prove', company, who: getIdentityPub() }, net);
  if (typeof reply === 'string') return reply;
  return reply.proof ? { net: net.id, key: reply.proof.key, word: reply.proof.sig, home: reply.proof.to } : NOT_READ;
}
const SHOWS = 'Whoever has its book can see which wallet is yours then, and all that it does on Chia.';

/** The player's shares go to their wallet on Chia, as soon as everybody's do. (Whoever founded the company and has all of
 *  them makes them at once.) `called`: what somebody is called, by their key. */
export async function goThere(co: string, code: string, called: (key: string) => string): Promise<Move> {
  const [company, net] = [companyBook(co), paysOn()];
  if (!company || !net) return { say: CANT_TELL };
  const goes = (wallet: OfWallet, now = Date.now()) => goToChia(companyBook(co) ?? company, { ...me(), now }, code, wallet);
  const could = goes({ net: net.id, key: '', word: '' });
  if ('error' in could) return { say: could.error };
  const name = await node({ op: 'code', code }, net);
  if (typeof name === 'string') return { say: name };
  if (name.first) return { say: noWords({ ok: false, why: 'taken' }, net) };
  const wallet = await myWallet(co, net);
  if (typeof wallet === 'string') return { say: wallet };
  const { home, ...word } = wallet;
  const written = goes(word);
  if ('error' in written) return { say: written.error };
  const mine = company.shares.get(getIdentityPub()) ?? 0;
  if (company.founder === getIdentityPub() && mine === SHARES) {
    const first = lineId(written.line);
    const { at } = written.line;
    const moved: Written<Line> = { line: { v: 1, k: 'moved', co, by: getIdentityPub(), at, of: [first] } };
    return make(company, net, { code, hands: [[home, SHARES]], line: lineId(moved.line), unsigned: [written, moved], isStill: () => isSame(goes(word, at), written) }, called);
  }
  return {
    ask: `Shall your ${sharesWords(mine)} of ${company.name} go to your wallet on Chia's test network, as ${code}, as soon as everybody's do? Until then, for ${GOES_FOR / DAY} days at most, you can't give them away or say yes with them. ${SHOWS}`,
    async go() {
      const done = sign<Line>(goes(word));
      return 'error' in done ? { say: done.error } : { say: "Yours go there as soon as everybody's do.", isDone: true };
    },
  };
}
const DAY = 24 * 60 * 60_000;
const isSame = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/** Whoever founded it makes all of them, now that everybody signed that theirs go there. (Or again, by the same line, where
 *  that never got anywhere.) */
export async function makeThem(co: string, called: (key: string) => string): Promise<Move> {
  const [company, net] = [companyBook(co), paysOn()];
  if (!company || !net) return { say: CANT_TELL };
  const at = Date.now();
  const how = () => makeShares(companyBook(co) ?? company, { ...me(), now: at });
  const written = how();
  if ('error' in written) return { say: written.error };
  const { code, moved, homes } = company.moving!;
  const again = moved?.line;
  return make(company, net, {
    code, hands: homes!, line: again ?? lineId(written.line), unsigned: again ? [] : [written],
    isStill: () => isSame(how(), written) && companyBook(co)?.moving?.moved?.line === again,
  }, called);
}

interface Making {
  code: string;
  hands: readonly (readonly [home: string, shares: number])[];
  /** The founder's line that Chia is to name, … */
  line: string;
  /** …and what is still to be signed before that. */
  unsigned: readonly Written<Line>[];
  /** Is it still what they were asked? */
  isStill: () => boolean;
}
async function make({ id: company, name, shares }: Company, net: ChiaNetwork, { code, hands, line, unsigned, isStill }: Making, called: (key: string) => string): Promise<Move> {
  const what = { company, line, by: getIdentityPub(), sig: signIdentity(markBytes(net.id, company, line)), code, hands: hands.map(([to, count]) => ({ to, shares: count })) };
  const can = await node({ op: 'check', ...what }, net);
  if (typeof can === 'string') return { say: can };
  if (!can.cost) return { say: NOT_READ };
  const { fee, total } = can.cost;
  const whose = shares.size > 1 ? ` They go to ${listed([...shares].map(([key, count]) => `${called(key)} (${count})`))}.` : ` ${SHOWS}`;
  return {
    ask: `Make the ${SHARES} shares of ${name} on Chia's test network, as ${code}? It takes ${coins(total, net)} out of your wallet, and nobody can undo it.${whose}`,
    async go() {
      if (!isStill()) return { say: CHANGED };
      for (const one of unsigned) {
        const done = sign<Line>(one);
        if ('error' in done) return { say: done.error };
      }
      return sendOut(company, line, { op: 'found', ...what, fee }, net, { say: `The shares ${onWay(false)}`, isDone: true, isOver: () => companyBook(company)?.chia !== undefined });
    },
  };
}

/** So many shares may have gone out, as the node gave no answer, when the wallet held so many units. */
const unsure = new Map<string, { at: number; had: number | undefined; shares: number }>();

/** Some of the shares in the player's wallet go to another one. `to`: the key of somebody whose wallet the book has, or the
 *  address of any. */
export async function sendOn(co: string, to: string, shares: number, called: (key: string) => string): Promise<Move> {
  const [company, net] = [companyBook(co), paysOn()];
  if (!company?.chia || company.unread || !net) return { say: CANT_TELL };
  const { asset, wallets } = company.chia;
  const theirs = wallets.find(({ who }) => who === to);
  if (!theirs && !to.startsWith(`${net.prefix}1`)) return { say: `Pick who gets them, or paste the address of their wallet. It begins with ${net.prefix}1, and they find it in the Bank.` };
  if (!Number.isInteger(shares) || shares < 1) return { say: 'Say how many, in whole shares.' };
  const what = { asset, to: theirs?.home ?? to, amount: shares * UNITS };
  const can = await node({ op: 'weigh', ...what }, net, true);
  if (typeof can === 'string') return { say: can };
  if (!can.cost) return { say: NOT_READ };
  const { fee } = can.cost;
  const last = unsure.get(co);
  const isUnsure = last !== undefined && Date.now() - last.at < ON_ITS_WAY && (last.had === undefined || (mineOf(co)?.units ?? last.had) === last.had);
  return {
    ask: `${isUnsure ? `⚠️ Your node gave no answer the last time, and may have sent ${sharesWords(last.shares)} already. ` : ''}Send ${sharesWords(shares)} of ${company.name} to ${theirs ? called(to) : `the wallet ${short(to)}`}? You can't take them back. It takes ${coins(fee, net)} out of your wallet.`,
    async go() {
      const had = mineOf(co)?.units;
      sentOff(co);
      const sent = await askShares({ op: 'send', ...what, fee });
      if (sent.why === 'silent') {
        unsure.set(co, { at: Date.now(), had, shares });
        return { say: `Your node gave no answer. It may have sent ${shares === 1 ? 'it' : 'them'} all the same: see in half an hour how many you have, before you send any again.`, isDone: true };
      }
      if (!sent.ok) return { say: noWords(sent, net, true) };
      return { say: `${sharesWords(shares)} ${onWay(shares === 1)}`, isDone: true, isOver: () => had !== undefined && (mineOf(co)?.units ?? had) !== had };
    },
  };
}
const short = (address: string): string => `${address.slice(0, 10)}…${address.slice(-6)}`;

/** The shares in the player's wallet are theirs: from then on they have a vote. `as`: what they are called. */
export async function showMine(co: string, as: string): Promise<Move> {
  const [company, net] = [companyBook(co), paysOn()];
  if (!company?.chia || company.unread || !net) return { say: CANT_TELL };
  const wallet = await myWallet(co, net);
  if (typeof wallet === 'string') return { say: wallet };
  const { home, ...word } = wallet;
  const there = await node({ op: 'held', asset: company.chia.asset, homes: [home] }, net);
  if (typeof there === 'string') return { say: there };
  const { held: [units] = [], height } = there;
  if (units === undefined || !height) return { say: NOT_READ };
  if (units < UNITS) return { say: 'It takes a whole share in your wallet, and there is none yet.' };
  return {
    ask: `Show the others that the ${sharesWords(units / UNITS)} of ${company.name} in your wallet ${units === UNITS ? 'is' : 'are'} yours? You have a vote with ${units === UNITS ? 'it' : 'them'} then. ${SHOWS}`,
    async go() {
      const done = sign<Line>(speakFor(companyBook(co) ?? company, me(), as, word, height));
      return 'error' in done ? { say: done.error } : { say: 'Your shares have a vote now.', isDone: true };
    },
  };
}

/** Enough have said yes: so it is decided from the moment that Chia has that. */
export async function haveDecided(co: string, question: string): Promise<Move> {
  const net = paysOn();
  const company = companyBook(co);
  const ask = company?.asks.find(({ id }) => id === question);
  if (!company || !ask || !net) return { say: CANT_TELL };
  const written = sayDecided(company, me(), ask);
  if ('error' in written) return { say: written.error };
  // (Where they said just that before, and Chia doesn't have it, it is that line again: so it never goes out twice.)
  const says = ({ by, yes, as }: Pick<Wait, 'by' | 'yes' | 'as'>): unknown => [by, yes, as];
  const again = ask.waits?.find((one) => isSame(says(one), says(written.line)))?.line;
  const line = again ?? lineId(written.line);
  const what = { company: co, line, by: getIdentityPub(), sig: signIdentity(markBytes(net.id, co, line)), asset: company.chia!.asset };
  const can = await node({ op: 'ready', ...what }, net);
  if (typeof can === 'string') return { say: can };
  if (!can.cost) return { say: NOT_READ };
  const { fee, total } = can.cost;
  return {
    ask: `Have it on Chia that this is decided? It counts from then on, if those who said yes still have ${ask.needs} shares at that moment. It takes ${coins(total, net)} out of your wallet.`,
    async go() {
      if (companyBook(co)?.asks.find(({ id }) => id === question)?.state !== 'open') return { say: CHANGED };
      const done = again ? { id: again } : sign<Line>(written);
      if ('error' in done) return { say: done.error };
      return sendOut(co, line, { op: 'decide', ...what, fee }, net, { say: `That ${onWay(true)}`, isDone: true, isOver: () => companyBook(co)?.asks.find(({ id }) => id === question)?.state !== 'open' });
    },
  };
}
