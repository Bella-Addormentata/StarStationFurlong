/**
 * 🛰️ When a game asks again for what its room holds (roomAsk.ts): often at
 * first, and then on until somebody who has the room has answered.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { ASK_FIRST_MS, ASK_OFTEN_FOR_MS, ASK_OFTEN_MS, ASK_SELDOM_MS, roomAsk, type RoomAsk } from './roomAsk';

/** The questions of a game that comes into a room, in ms after it did, until
 *  it asks no more or `until`. `room` is what it knows of it at a time. */
function asks(room: (since: number) => Omit<RoomAsk, 'since'>, until = 120_000): { at: number[]; over: number | null } {
  const at: number[] = [];
  let since = ASK_FIRST_MS;
  while (since <= until) {
    const { ask, next } = roomAsk({ since, ...room(since) });
    if (ask) at.push(since);
    if (next === null) return { at, over: since };
    since += next;
  }
  return { at, over: null };
}

describe('asking for the room', () => {
  it('ends as soon as somebody who has the room has answered', () => {
    const room = (since: number) => ({ arrived: since >= 4_000, hasOwner: since >= 4_000, fromCache: false });
    expect(asks(room)).toEqual({ at: [ASK_FIRST_MS, ASK_FIRST_MS + ASK_OFTEN_MS], over: ASK_FIRST_MS + 2 * ASK_OFTEN_MS });
  });

  it('goes on where the room is only a copy, more seldom after the first half minute, until its owner is back', () => {
    // Everybody who had been aboard was off as the rider came in: the node's
    // copy names the owner at once. The owner's computer is back after a minute and a half.
    const back = 95_000;
    const { at, over } = asks((since) => ({ arrived: since >= back, hasOwner: true, fromCache: false }));
    const often = at.filter((t) => t < ASK_OFTEN_FOR_MS);
    expect(often).toHaveLength(Math.ceil((ASK_OFTEN_FOR_MS - ASK_FIRST_MS) / ASK_OFTEN_MS));
    const seldom = at.slice(often.length);
    expect(seldom.length).toBeGreaterThan(4);
    for (let i = 1; i < seldom.length; i++) expect(seldom[i] - seldom[i - 1]).toBe(ASK_SELDOM_MS);
    // The last question is one that the owner's computer hears.
    expect(over! - back).toBeLessThanOrEqual(ASK_SELDOM_MS);
    // And with nobody ever back, it still asks an hour later.
    expect(asks(() => ({ arrived: false, hasOwner: true, fromCache: false }), 3_600_000).over).toBeNull();
  });

  it('is within the minute in which a node knows a question for the next one of the same asking', () => {
    const node = readFileSync(fileURLToPath(new URL('../ssf-p2p-node/src/main.rs', import.meta.url)), 'utf8');
    const within = /const PAGE_ASKS_AGAIN: [^=]+= std::time::Duration::from_secs\((\d+)\)\.\.std::time::Duration::from_secs\((\d+)\);/.exec(node)!;
    for (const every of [ASK_OFTEN_MS, ASK_SELDOM_MS]) {
      expect(every).toBeGreaterThan(Number(within[1]) * 1000);
      expect(every).toBeLessThan(Number(within[2]) * 1000);
    }
  });

  it('asks over the whole first half minute where the room was filled from this browser’s copy', () => {
    const { at, over } = asks(() => ({ arrived: true, hasOwner: true, fromCache: true }));
    expect(at.at(-1)).toBeGreaterThan(ASK_OFTEN_FOR_MS - 2 * ASK_OFTEN_MS);
    expect(over! - ASK_OFTEN_FOR_MS).toBeLessThan(ASK_OFTEN_MS);
  });

  it('goes on in a room of this computer’s that has nobody on record yet', () => {
    expect(roomAsk({ since: 5_000, arrived: true, hasOwner: false, fromCache: false })).toEqual({ ask: true, next: ASK_OFTEN_MS });
  });
});
