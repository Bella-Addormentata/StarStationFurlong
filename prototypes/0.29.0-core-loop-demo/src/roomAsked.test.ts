/** 🚪 The rooms the player has just asked for: waited for for half an hour, and no others. */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { RoomAsks, WAITED_FOR_MS, playerAskedAt, playerAskedFor, playerWaitsFor } from './roomAsked';

describe('the rooms the player has just asked for', () => {
  it('are waited for for half an hour from the ask, each by its own', () => {
    let now = 1_000_000;
    const asks = new RoomAsks(() => now);
    expect(asks.waitsFor('far-room')).toBe(false); // never asked for
    asks.ask('far-room');
    expect(asks.waitsFor('far-room')).toBe(true);
    expect(asks.waitsFor('other-room')).toBe(false);
    now += 10 * 60_000;
    asks.ask('other-room');
    now += WAITED_FOR_MS - 10 * 60_000 - 1;
    expect([asks.waitsFor('far-room'), asks.waitsFor('other-room')]).toEqual([true, true]);
    now += 1; // half an hour after the first ask, to the millisecond
    expect([asks.waitsFor('far-room'), asks.waitsFor('other-room')]).toEqual([false, true]);
    now += 10 * 60_000;
    expect(asks.waitsFor('other-room')).toBe(false);
    // A later ask for a third room brings neither of them back.
    asks.ask('third-room');
    expect([asks.waitsFor('far-room'), asks.waitsFor('other-room'), asks.waitsFor('third-room')]).toEqual([false, false, true]);
  });

  it('count from the later ask when a room is asked for again', () => {
    let now = 0;
    const asks = new RoomAsks(() => now);
    asks.ask('far-room');
    now = WAITED_FOR_MS - 1;
    asks.ask('far-room'); // the pass pasted again
    now = WAITED_FOR_MS + 60_000;
    expect(asks.waitsFor('far-room')).toBe(true);
    now = 2 * WAITED_FOR_MS - 1;
    expect(asks.waitsFor('far-room')).toBe(false);
  });

  it('are not waited for on a clock that was set back since the ask', () => {
    let now = 5_000_000;
    const asks = new RoomAsks(() => now);
    asks.ask('far-room');
    now = 4_000_000;
    expect(asks.waitsFor('far-room')).toBe(false);
    // And it is forgotten: the clock coming back does not bring the ask back.
    now = 5_000_001;
    expect(asks.waitsFor('far-room')).toBe(false);
    // Forgotten too by an ask for another room while the clock stood back;
    // that one counts from the clock it was asked on.
    asks.ask('far-room');
    now = 4_000_000;
    asks.ask('other-room');
    now = 5_000_002;
    expect([asks.waitsFor('far-room'), asks.waitsFor('other-room')]).toEqual([false, true]);
  });

  it('say when each was asked for, for as long as it is waited for', () => {
    let now = 1_000;
    const asks = new RoomAsks(() => now);
    expect(asks.askedAt('far-room')).toBeNull();
    asks.ask('far-room');
    now = 5_000;
    asks.ask('other-room');
    now = 6_000;
    expect([asks.askedAt('far-room'), asks.askedAt('other-room')]).toEqual([1_000, 5_000]);
    asks.ask('far-room'); // asked again: from the later ask
    expect(asks.askedAt('far-room')).toBe(6_000);
    now = 5_000 + WAITED_FOR_MS;
    expect([asks.askedAt('far-room'), asks.askedAt('other-room')]).toEqual([6_000, null]);
  });

  it("are kept for the page by one list, which a room the game warms by itself is not on", () => {
    expect(playerWaitsFor('warmed-by-the-game')).toBe(false);
    const before = Date.now();
    playerAskedFor('pasted-by-the-player');
    expect(playerWaitsFor('pasted-by-the-player')).toBe(true);
    expect(playerAskedAt('pasted-by-the-player')).toBeGreaterThanOrEqual(before);
    expect(playerAskedAt('pasted-by-the-player')).toBeLessThanOrEqual(Date.now());
    expect(playerWaitsFor('warmed-by-the-game')).toBe(false);
    expect(playerAskedAt('warmed-by-the-game')).toBeNull();
  });

  it('reach the node from the room the player stands in too, which no pasted pass warms or joins', () => {
    const main = readFileSync(fileURLToPath(new URL('./main.ts', import.meta.url)), 'utf8');
    // Every room that is waited for goes through the one ask: a pasted pass, and the phone's look for the home.
    expect(main).toContain('const roomWait = new RoomWait(askForRoom);');
    const at = main.indexOf('function askForRoom(roomId: string): void {');
    expect(at).toBeGreaterThan(0);
    const ask = main.slice(at, main.indexOf('\n}\n', at));
    // Asked first, so that the cap the active session then sends says so.
    const asked = ask.indexOf('playerAskedFor(roomId);');
    const cap = ask.indexOf('if (activeBootstrap?.roomId !== roomId) return;\n  void networkProvider.refreshRoomCap();');
    expect(asked).toBeGreaterThan(0);
    expect(cap).toBeGreaterThan(asked);
  });
});
