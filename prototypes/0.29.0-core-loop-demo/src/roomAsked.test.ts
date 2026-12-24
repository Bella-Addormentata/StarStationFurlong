/** 🚪 The rooms the player has just asked for: waited for for half an hour, or until they are in the room and it is here, and no others. */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { RoomAsks, WAITED_FOR_MS, playerAskedAt, playerAskedFor, playerIsIn, playerWaitsFor } from './roomAsked';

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

  it('are over once either clock says so: the one that runs on in sleep, or the one that is never set back', () => {
    const start = { wall: 5_000_000, steady: 1_000 };
    const at = { ...start };
    const minutes = (wall: number, steady: number): void => {
      at.wall = start.wall + wall * 60_000;
      at.steady = start.steady + steady * 60_000;
    };
    const asked = (): RoomAsks => {
      minutes(0, 0);
      const asks = new RoomAsks(() => at.wall, () => at.steady);
      asks.ask('far-room');
      return asks;
    };
    // The computer slept: only the wall clock went on.
    let asks = asked();
    minutes(29, 1);
    expect(asks.waitsFor('far-room')).toBe(true);
    minutes(8 * 60, 1);
    expect(asks.waitsFor('far-room')).toBe(false);
    // The wall clock was put right by two minutes, one minute after the ask: still waited for, for half an hour.
    asks = asked();
    minutes(-1, 1);
    expect(asks.waitsFor('far-room')).toBe(true);
    minutes(27, 29);
    expect(asks.waitsFor('far-room')).toBe(true);
    minutes(28, 30);
    expect(asks.waitsFor('far-room')).toBe(false);
    // Set back by five hours, it gets to the ask again five hours later: over, whether or not anybody looked meanwhile.
    for (const looks of [true, false]) {
      asks = asked();
      minutes(-290, 10);
      if (looks) expect(asks.waitsFor('far-room')).toBe(true);
      minutes(1, 301);
      expect(asks.waitsFor('far-room')).toBe(false);
    }
  });

  it('are not waited for any more once the player is in and the room is here', () => {
    let now = 1_000_000;
    const asks = new RoomAsks(() => now);
    asks.ask('far-room');
    asks.ask('other-room');
    now += 60_000;
    asks.answered('far-room');
    expect([asks.waitsFor('far-room'), asks.waitsFor('other-room')]).toEqual([false, true]);
    asks.answered('never-asked-for');
    // Asked for again, it is waited for again.
    now += 60_000;
    asks.ask('far-room');
    expect(asks.waitsFor('far-room')).toBe(true);
  });

  it('say when each was asked for, for as long as it is waited for', () => {
    let wall = 1_700_000_000_000;
    let steady = 1_000;
    const asks = new RoomAsks(() => wall, () => steady);
    const pass = (ms: number): void => {
      wall += ms;
      steady += ms;
    };
    expect(asks.askedAt('far-room')).toBeNull();
    asks.ask('far-room');
    pass(4_000);
    asks.ask('other-room');
    pass(1_000);
    // By the steady clock, whatever happened to the other one since.
    wall -= 3_000;
    expect([asks.askedAt('far-room'), asks.askedAt('other-room')]).toEqual([1_000, 5_000]);
    asks.ask('far-room'); // asked again: from the later ask
    expect(asks.askedAt('far-room')).toBe(6_000);
    pass(WAITED_FOR_MS - 1_000);
    expect([asks.askedAt('far-room'), asks.askedAt('other-room')]).toEqual([6_000, null]);
    // Answered, it is waited for no more.
    asks.answered('far-room');
    expect(asks.askedAt('far-room')).toBeNull();
  });

  it("are kept for the page by one list, which a room the game warms by itself is not on", () => {
    expect(playerWaitsFor('warmed-by-the-game')).toBe(false);
    const before = performance.now();
    playerAskedFor('pasted-by-the-player');
    expect(playerWaitsFor('pasted-by-the-player')).toBe(true);
    expect(playerAskedAt('pasted-by-the-player')).toBeGreaterThanOrEqual(before);
    expect(playerAskedAt('pasted-by-the-player')).toBeLessThanOrEqual(performance.now());
    expect(playerWaitsFor('warmed-by-the-game')).toBe(false);
    expect(playerAskedAt('warmed-by-the-game')).toBeNull();
    playerIsIn('pasted-by-the-player');
    expect(playerWaitsFor('pasted-by-the-player')).toBe(false);
    expect(playerAskedAt('pasted-by-the-player')).toBeNull();
  });

  it('reach the node from the room the player stands in too, which no pasted pass warms or joins', () => {
    const main = readFileSync(fileURLToPath(new URL('./main.ts', import.meta.url)), 'utf8');
    // Every room that is waited for goes through the one ask: a pasted pass, the phone's look for the home, and a room that
    // LET FRIENDS FIND ME has turned LIST ME on for.
    expect(main).toContain('const roomWait = new RoomWait(askForRoom);');
    const at = main.indexOf('function askForRoom(roomId: string): void {');
    expect(at).toBeGreaterThan(0);
    const ask = main.slice(at, main.indexOf('\n}\n', at));
    // Asked first, so that the cap the active session then sends says so (it reads the ask as it is called:
    // NetworkProvider.test.ts). Then, where the room itself is here already, the ask is answered: nothing
    // else would end it, the session having looked for the room once, at the join.
    const steps = [
      'playerAskedFor(roomId);',
      'if (activeBootstrap?.roomId !== roomId) return;',
      'void networkProvider.refreshRoomCap();',
      'if (yjsSync?.roomId === roomId && roomIsHere(yjsSync)) playerIsIn(roomId);',
    ].map((step) => ask.indexOf(step));
    expect(steps[0]).toBeGreaterThan(0);
    expect([...steps].sort((a, b) => a - b)).toEqual(steps);
  });

  it('are asked for by the player\'s own acts alone, and answered by the room itself', () => {
    const main = readFileSync(fileURLToPath(new URL('./main.ts', import.meta.url)), 'utf8');
    const lines = main.split('\n').map((line) => line.trim()).filter((line) => /\bplayerAskedFor\(/.test(line));
    expect(lines).toEqual([
      // START AT HOME, for a home that was not made on this computer.
      'if (home && !roomHostedHere(home.roomId)) playerAskedFor(home.roomId);',
      // The invite link the page was opened with.
      'playerAskedFor(imported.roomId);',
      // A pasted pass, the SpacePhone's look for the home, and LET FRIENDS FIND ME once LIST ME is on (askForRoom).
      'playerAskedFor(roomId);',
      // JUMP into a room that is not ready: where it is, the player is in at once.
      'if (e.state !== "ready") playerAskedFor(e.roomId);',
    ]);
    const home = main.indexOf('goHome: () => {');
    expect(home).toBeGreaterThan(0);
    // Before the start that joins the room, whose cap then says so.
    const way = main.slice(home, main.indexOf('goAhead: () => {', home));
    expect(way.indexOf('playerAskedFor(home.roomId);')).toBeGreaterThan(0);
    expect(way.indexOf('void startAfresh();')).toBeGreaterThan(way.indexOf('playerAskedFor(home.roomId);'));
    // Said by the session of the room the player stands in, once the room itself is here.
    const here = main.indexOf('onRoomHere(sync, () => {\n    if (yjsSync !== sync || !activeBootstrap) return;');
    expect(here).toBeGreaterThan(0);
    expect(main.slice(here, main.indexOf('\n  });\n', here))).toContain('playerIsIn(activeBootstrap.roomId);');
    // And at an ask made in the room, where it is here already (askForRoom, above).
    expect(main.split('playerIsIn(').length - 1).toBe(2);
  });
});
