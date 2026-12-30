/** Several games in one test, each with the market's board of its own: a copy of the code, a browser
 *  that keeps things, a clock that may be wrong, and a node that holds the board and hears from the
 *  others' in whatever order the test has it. For marketBoard.test.ts and marketRandom.test.ts. */

import { AsyncLocalStorage, AsyncResource } from 'node:async_hooks';
import { vi } from 'vitest';
import * as Y from 'yjs';

type MarketBoard = typeof import('./marketBoard');

/** The game that whatever runs now belongs to, timers and all. */
const now = new AsyncLocalStorage<Game>();

const START = 1_800_000_000_000;
const real = { localStorage: globalThis.localStorage };

/** From here on time stands still until `pass` is called, and each game sees what its own browser
 *  keeps. */
export function beginGames(): void {
  vi.useFakeTimers({ now: START });
  // (That the furniture of an empty room overlaps is of no interest here.)
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  for (const name of ['setTimeout', 'setInterval'] as const) {
    const plain = globalThis[name] as (fn: () => void, ms?: number) => unknown;
    vi.stubGlobal(name, (fn: () => void, ms?: number) => plain(AsyncResource.bind(fn), ms));
  }
  const clock = Date.now.bind(Date);
  vi.spyOn(Date, 'now').mockImplementation(() => clock() + (now.getStore()?.ahead ?? 0));
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, get: () => now.getStore()?.browser });
}
/** All that comes by chance is drawn from these numbers in [0, 1) from here on, so that it is the same
 *  each time: who gets which key, what a listing is called, and which of two who write at once is first. */
export function chanceIs(next: () => number, from = 0): void {
  chance = next;
  vi.setSystemTime(START + from);
  vi.spyOn(crypto, 'getRandomValues').mockImplementation((into) => {
    const bytes = new Uint8Array((into as Uint8Array).buffer, (into as Uint8Array).byteOffset, (into as Uint8Array).byteLength);
    bytes.forEach((_, i) => { bytes[i] = Math.floor(next() * 256); });
    return into;
  });
}
let chance: (() => number) | null = null;
export const newDoc = (): Y.Doc => Object.assign(new Y.Doc(), chance && { clientID: Math.floor(chance() * 2 ** 31) });

export function endGames(): void {
  chance = null;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, writable: true, value: real.localStorage });
}

/** Let so many ms go by. */
export async function pass(ms: number): Promise<void> {
  await vi.advanceTimersByTimeAsync(ms);
}

/** Let so much time go by at once, days as well: what is due every few seconds is so once after that. */
export async function skip(ms: number): Promise<void> {
  vi.setSystemTime(vi.getMockedSystemTime()!.getTime() + ms);
  await pass(0);
}

function browserOf(kept: Map<string, string>): Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> {
  return { getItem: (key) => kept.get(key) ?? null, setItem: (key, text) => void kept.set(key, text), removeItem: (key) => void kept.delete(key) };
}

export class Game {
  /** How far its clock is ahead, ms. */
  ahead = 0;
  readonly kept = new Map<string, string>();
  readonly browser = browserOf(this.kept);
  /** What its node has of the board. */
  node = newDoc();
  /** What it has written that some of the others are still to hear, by who they are. */
  readonly mail = new Map<Game, Uint8Array[]>();
  /** Where the link to its node goes, while the board is open. */
  drop: (() => void) | null = null;
  market!: MarketBoard;

  private constructor(readonly name: string) {}

  /** A new one, of a new player, or of the `same` one at another computer. `also`: what else there is to
   *  have of its copy of the code. */
  static async make(name: string, others: readonly Game[] = [], same?: Game, also?: () => Promise<void>): Promise<Game> {
    const game = new Game(name);
    for (const [key, text] of same?.kept ?? []) if (!['ssf-market-mine', 'ssf-market-untold', 'ssf-market-shares'].includes(key)) game.kept.set(key, text);
    vi.resetModules();
    await game.run(async () => {
      // (One after the other: the keys are of the same copy of the code as the board.)
      game.market = await import('./marketBoard');
      const { getIdentityPub } = await import('./keypair');
      game.key = getIdentityPub();
      await also?.();
    });
    for (const other of others) {
      game.mail.set(other, []);
      other.mail.set(game, []);
    }
    game.plug();
    return game;
  }
  key = '';

  run<T>(fn: () => T): T {
    return now.run(this, fn);
  }

  /** What anybody writes at its node goes out to the others. */
  private plug(): void {
    this.node.on('update', (update: Uint8Array, from: unknown) => {
      if (from !== 'mail') for (const waits of this.mail.values()) waits.push(update);
    });
    this.run(() => {
      this.market.initMarketBoard({ resolve: (boot) => Promise.resolve(boot), myName: () => this.name, hints: () => [] });
      this.market.setBoardTransport(() => this.open());
    });
  }

  private open(): ReturnType<Parameters<MarketBoard['setBoardTransport']>[0] & object> {
    const page = newDoc();
    const { node } = this;
    Y.applyUpdate(page, Y.encodeStateAsUpdate(node), 'node');
    const up = (update: Uint8Array, from: unknown): void => { if (from !== 'node') Y.applyUpdate(node, update, 'page'); };
    // (Whoever wrote there: what comes of it on this page is this game's.)
    const down = (update: Uint8Array, from: unknown): void => { if (from !== 'page') this.run(() => Y.applyUpdate(page, update, 'node')); };
    page.on('update', up);
    node.on('update', down);
    const off = (): void => {
      page.off('update', up);
      node.off('update', down);
    };
    const lost = new Promise<void>((resolve) => {
      this.drop = () => {
        off();
        resolve();
      };
    });
    return Promise.resolve({ doc: page, lost, close: async () => off() });
  }

  /** Hear one thing that another game wrote, whichever of those it hasn't heard. */
  hear(from: Game, which = 0): void {
    const [update] = from.mail.get(this)!.splice(which, 1);
    if (update) this.take(update);
  }
  take(update: Uint8Array): void {
    this.run(() => Y.applyUpdate(this.node, update, 'mail'));
  }

  /** Its node lost what it had, and gets it from this one. */
  startAnew(from: Game): void {
    this.run(() => this.market.closeBoard());
    this.node = newDoc();
    this.plug();
    this.meet(from);
  }

  /** It is linked with this one again, and gets all that is there. */
  meet(from: Game): void {
    this.take(Y.encodeStateAsUpdate(from.node));
  }

  /** What goods went for. */
  get sales(): Y.Map<unknown> {
    return this.node.getMap('sales');
  }
  get entries(): Y.Map<unknown> {
    return this.node.getMap('entries');
  }

  /** The page is loaded again: what is only in its memory is gone. */
  reload(): void {
    this.run(() => {
      this.market.resetMarketBoardForTest();
      this.market.initMarketBoard({ resolve: (boot) => Promise.resolve(boot), myName: () => this.name, hints: () => [] });
      this.market.setBoardTransport(() => this.open());
    });
  }
}

/** Every game hears all that the others wrote, until nobody has any more to say. */
export async function allHear(games: readonly Game[]): Promise<void> {
  for (let quiet = 0; quiet < 3; ) {
    let heard = false;
    for (const to of games) {
      for (const from of games) {
        while (from !== to && from.mail.get(to)!.length) {
          to.hear(from);
          heard = true;
        }
      }
    }
    quiet = heard ? 0 : quiet + 1;
    await pass(16_000);
  }
}
