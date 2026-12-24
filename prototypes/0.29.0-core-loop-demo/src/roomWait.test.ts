/** The room the player is taken into once it is here: who asked and how long it may take go with the room. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RoomWait } from './roomWait';

describe('RoomWait', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('ends a look for the home at its limit, once', () => {
    const wait = new RoomWait();
    const silent = vi.fn();
    wait.forHome('home', 30_000, silent);
    expect([wait.roomId, wait.forVat]).toEqual(['home', true]);
    vi.advanceTimersByTime(29_999);
    expect(silent).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(silent.mock.calls).toEqual([['home']]);
    // A late answer finds nobody waiting.
    expect([wait.roomId, wait.forVat]).toEqual([null, false]);
  });

  it('forgets the limit with the look', () => {
    const wait = new RoomWait();
    const silent = vi.fn();
    wait.forHome('home', 30_000, silent);
    wait.clear();
    expect(wait.roomId).toBeNull();
    // Asked again: the first look's limit does not cut the second short.
    vi.advanceTimersByTime(20_000);
    wait.forHome('home', 30_000, silent);
    vi.advanceTimersByTime(20_000);
    expect(silent).not.toHaveBeenCalled();
    expect(wait.roomId).toBe('home');
  });

  it('tells a trip that was looking something up that the player chose again', () => {
    const wait = new RoomWait();
    const pick = wait.picks;
    wait.clear(); // ENTER, JUMP and the holotable's BEAM INTO, with nothing waited for
    expect(wait.picks).not.toBe(pick);
  });

  it('ends a look at a door, and leaves a pasted pass be', () => {
    const wait = new RoomWait();
    wait.forHome('home', 30_000, vi.fn());
    expect(wait.endLook()).toBe(true);
    expect(wait.roomId).toBeNull();
    // Nothing waited for, but a trip may be looking something up.
    const pick = wait.picks;
    expect(wait.endLook()).toBe(false);
    expect(wait.picks).not.toBe(pick);
    wait.forPass('other');
    expect(wait.endLook()).toBe(false);
    expect(wait.roomId).toBe('other');
  });

  it("is a pasted pass's own, to the same room too", () => {
    const wait = new RoomWait();
    const silent = vi.fn();
    wait.forHome('home', 30_000, silent);
    wait.forPass('home');
    expect([wait.roomId, wait.forVat]).toEqual(['home', false]);
    vi.advanceTimersByTime(60_000);
    expect(silent).not.toHaveBeenCalled();
    expect(wait.roomId).toBe('home');
  });

  it('says which room the player asked for at each ask, and nothing when a wait is over', () => {
    const asked = vi.fn();
    const wait = new RoomWait(asked);
    wait.forPass('far-room');
    wait.forHome('home', 30_000, vi.fn());
    expect(asked.mock.calls).toEqual([['far-room'], ['home']]);
    // Given up, called off or entered: no ask, and the earlier one stands
    // with whoever keeps it (roomAsked.ts), since the player still wants in.
    vi.advanceTimersByTime(30_000);
    wait.clear();
    wait.endLook();
    expect(asked).toHaveBeenCalledTimes(2);
    // The same pass pasted again is asked for again.
    wait.forPass('far-room');
    expect(asked.mock.calls).toEqual([['far-room'], ['home'], ['far-room']]);
  });
});
