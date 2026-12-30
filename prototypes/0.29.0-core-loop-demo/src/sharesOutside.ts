/**
 * 📣 Shares for sale outside of the game as well, and what is for sale there: by way of Splash
 * (https://github.com/dexie-space/splash), a program of its own that the player runs beside the game. Such programs hand
 * Chia's offers from one computer to the next, with no server between them, and any wallet can listen there. The player's
 * node talks to theirs, at a port of this very computer (splash.rs in ssf-p2p-node).
 *
 * Out goes what the player says, sale by sale (sharesHere.ts), and nothing without that. Splash keeps nothing: it tells
 * those who are linked with it right then. So each of them is handed over again and again, for as long as somebody can
 * buy it and the player's game runs. That the program took it doesn't say that anybody heard.
 *
 * What comes in can be by anybody. The node reads it as strictly as anything else, and tells of what gives the shares of
 * companies that this game has the book of: whose shares they are is said in there alone, and never by an offer.
 *
 * 🛑 On Chia's test network only, as all trades in shares are.
 *
 * Pinned by sharesOutside.test.ts.
 */

import { MOST_HEARD_OF, askOffers, type Outside, type SplashSeen } from './chiaOffers';
import { storageOf } from './playersHere';

// ── Where the program is ─────────────────────────────────────────────────────

const [PORT_KEY, FRIEND_KEY] = ['ssf-splash-port', 'ssf-splash-friend'];
const storage = storageOf();
/** (The one after it is where it tells how many others it is linked with.) */
export const isPort = (n: number): boolean => Number.isInteger(n) && n >= 1 && n < 65_535;
/** …as Splash's own instructions have it. */
const USUAL_PORT = 4000;

let port: number | null = null;
export function splashPort(): number {
  if (port === null) {
    const kept = Number(storage.getItem(PORT_KEY));
    port = isPort(kept) ? kept : USUAL_PORT;
  }
  return port;
}
export function setSplashPort(to: number): void {
  if (!isPort(to) || to === splashPort()) return;
  port = to;
  write(PORT_KEY, String(to));
  // What was said of the other one is no longer so.
  [program, trouble] = [null, null];
  telling.clear();
}
function write(key: string, value: string): void {
  try {
    storage.setItem(key, value);
  } catch {
    /* full, or off: for this session only */
  }
}

/** Where the Splash of somebody else is: a new one begins with that. (It goes into a line that the player types into their
 *  computer. So it is an address and nothing else, whoever they have it from.) */
export const isSplashAddress = (text: string): boolean =>
  /^\/(ip4\/[0-9.]{7,15}|ip6\/[0-9a-fA-F:.]{2,45}|dns[46]?\/[0-9A-Za-z.-]{1,253})\/tcp\/[0-9]{1,5}\/p2p\/[1-9A-HJ-NP-Za-km-z]{40,64}$/.test(text);
let friend: string | null = null;
/** '' where the player named none. */
export const splashFriend = (): string => (friend ??= [storage.getItem(FRIEND_KEY) ?? ''].find(isSplashAddress) ?? '');
export function setSplashFriend(to: string): void {
  if (to !== '' && !isSplashAddress(to)) return;
  friend = to;
  write(FRIEND_KEY, to);
}

/** A Splash program has to be told of another one, and Chia's test network has no list of any. Whoever is the first names
 *  this one, which is none, and waits for others to name theirs. */
const NOBODY = '/ip4/127.0.0.1/tcp/9/p2p/12D3KooWQYhTNQdmr3ArTeUHRYzFg94BKyTkoWBDWez9kSCVe2Xo';
/** Where the player's own can be reached by others, if their router lets that in. */
export const SPLASH_LISTENS_AT = 11_511;
/** What the player types to start it. `hook`: where their node takes in what it hears. */
export const splashCommand = (hook: string): string => [
  'splash --testnet', `--listen-offer-submission 127.0.0.1:${splashPort()}`, `--listen-metrics 127.0.0.1:${splashPort() + 1}`, `--offer-hook ${hook}`,
  `--listen-address /ip4/0.0.0.0/tcp/${SPLASH_LISTENS_AT}`, '--identity-file splash-identity.json', `--known-peer ${splashFriend() || NOBODY}`,
].join(' ');

// ── Out ──────────────────────────────────────────────────────────────────────

/** How it goes with one of the player's that is shown outside. */
export interface Told {
  /** So often it was handed over to somebody, and when the last time. */
  times: number;
  at?: number;
  /** Why nobody outside hears of it just now: no program answers, it is linked with nobody yet, or it didn't take it, for
   *  the reason in `words`. */
  why?: 'nosplash' | 'alone' | 'refused';
  words?: string;
}
interface Telling extends Pick<Told, 'times' | 'at' | 'words'> {
  /** It is handed over again so long after then. */
  tried: number;
  wait: number;
}
const telling = new Map<string, Telling>();
/** Why nothing reaches anybody just now, whichever it is, and when that was so last. */
let trouble: { why: 'nosplash' | 'alone'; at: number } | null = null;

const MINUTE = 60_000;
/** Again after so many minutes, and then every so often: who wasn't there the last time can be there by now. */
const AGAIN_MIN = [2, 4, 8, 16, 30];
/** …but soon after one in capitals: the Sage wallet, for one, knows no offer in parts by those. */
const again = (times: number): number => AGAIN_MIN[times % 2 ? 0 : Math.min(times / 2, AGAIN_MIN.length - 1)] * MINUTE;
/** …or where it came to nothing. */
const RETRY_MS = MINUTE;

export function shownOutside(text: string): Told {
  const { times, at, words } = telling.get(text) ?? { times: 0 };
  const why = trouble?.why ?? (words === undefined ? undefined : 'refused');
  return { times, ...(at !== undefined && { at }), ...(why && { why }), ...(why === 'refused' && { words }) };
}

/** Splash passes no text on that it still has in mind, and where nothing else goes by it has the last ones in mind for good.
 *  In capitals an offer is another text, and by the rules of Bech32 the same offer: each of the two makes it forget the
 *  other, a minute after that one. */
const otherwise = (text: string, times: number): string => (times % 2 ? text.toUpperCase() : text);

async function show(text: string, now: number): Promise<boolean> {
  const to = splashPort();
  const { ok, why, error = '', splash } = await askOffers({ op: 'show', text: otherwise(text, shownOutside(text).times), port: to });
  if (!ok && why !== 'nosplash' && why !== 'refused') return false;
  if (to !== splashPort()) return true; // (that was another program)
  if (splash) found(splash, now);
  else trouble = why === 'nosplash' ? { why, at: now } : null;
  if (trouble) return true; // (it is handed over as soon as that is over)
  const { times, at } = telling.get(text) ?? { times: 0 };
  telling.set(text, ok ? { times: times + 1, at: now, tried: now, wait: again(times) } : { times, at, words: error, tried: now, wait: RETRY_MS });
  return true;
}

// ── The program ──────────────────────────────────────────────────────────────

/** What the node found there last. */
let program: { at: number; is: SplashSeen } | null = null;
let programWanted = -Infinity;
/** Is it there, and what came in from it? For as long as somebody asks: undefined until the node has looked, and null where
 *  that says nothing. */
export function splashNow(now = Date.now()): SplashSeen | null | undefined {
  if (!isLookedAt(programWanted, now)) program = null; // (nobody begins with what was so a while ago)
  programWanted = now;
  return program?.is ?? (isMute ? null : undefined);
}
let isMute = false;

function found(is: SplashSeen, now: number): void {
  program = { at: now, is };
  trouble = !is.runs ? { why: 'nosplash', at: now } : is.peers === 0 ? { why: 'alone', at: now } : null;
}
async function look(now: number): Promise<boolean> {
  const at = splashPort();
  const { splash } = await askOffers({ op: 'splash', port: at });
  isMute = splash === undefined;
  if (splash && at === splashPort()) found(splash, now);
  return splash !== undefined;
}

// ── In ───────────────────────────────────────────────────────────────────────

let offers: readonly Outside[] = [];
let offersWanted = -Infinity;
/** When the node was asked for them, and for those of which shares. */
let [heardAt, heardOf] = [-Infinity, ''];
/** What there is outside, as far as the node has heard, the latest first. For as long as somebody asks. */
export function outsideNow(now = Date.now()): readonly Outside[] {
  offersWanted = now;
  return offers;
}
async function hear(assets: readonly string[], now: number): Promise<boolean> {
  const { ok, why, outside = [] } = await askOffers({ op: 'heard', assets });
  if (!ok && why !== 'refused') return false;
  [offers, heardAt, heardOf] = [outside, now, assets.join()]; // (an older node knows nothing of all this)
  return true;
}

// ── Once a second ────────────────────────────────────────────────────────────

const [LOOK_MS, HEAR_MS] = [5_000, 20_000];
/** What somebody asked for counts for so long. */
const SHOWN_MS = 3_000;
const isLookedAt = (at: number, now: number): boolean => Math.abs(now - at) < SHOWN_MS;
const isDue = (at: number, every: number, now: number): boolean => Math.abs(now - at) >= every;

/** The next thing to ask the node for about all this, if any: it says whether there was an answer. `texts`: what the player
 *  shows outside. `assets`: the shares that this game knows. */
export function nextOutside(now: number, texts: readonly string[], assets: () => readonly string[]): (() => Promise<boolean>) | null {
  for (const text of telling.keys()) if (!texts.includes(text)) telling.delete(text);
  // (What stands in the way of one of them does so for all: then one is enough to find out.)
  const text = trouble && !isDue(trouble.at, RETRY_MS, now) ? undefined : texts.find((one) => !telling.has(one) || isDue(telling.get(one)!.tried, telling.get(one)!.wait, now));
  if (text !== undefined) return () => show(text, now);
  if (isLookedAt(programWanted, now) && (!program || isDue(program.at, LOOK_MS, now))) return () => look(now);
  if (!isLookedAt(offersWanted, now)) return null;
  const those = assets().slice(0, MOST_HEARD_OF);
  return those.length && (heardOf !== those.join() || isDue(heardAt, HEAR_MS, now)) ? () => hear(those, now) : null;
}

export function forgetOutsideForTest(): void {
  [port, friend, program, trouble, isMute, offers] = [null, null, null, null, false, []];
  [programWanted, offersWanted, heardAt, heardOf] = [-Infinity, -Infinity, -Infinity, ''];
  telling.clear();
}
