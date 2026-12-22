import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import {
  WELCOME_FIRST_WAIT_MS,
  WELCOME_PENDING_KEY,
  WELCOME_SEEK_CAP_MS,
  bootRoute,
  bootYields,
  clearWelcomePending,
  markWelcomePending,
  recoverLostLink,
  seekWelcome,
  seekingWelcome,
  startRetryDelayMs,
  welcomeArrivedLine,
  welcomeMarked,
  welcomeNodeLostLine,
  welcomePassAddedLine,
  welcomePassToKeep,
  welcomeRecordWithHeld,
  welcomeRetryLine,
  welcomeSeekDelayMs,
  welcomeStateHere,
  welcomeStillWaitingLine,
  welcomeWaitingLine,
} from './welcomeOnly';
import type { BootFacts, MarkStore, PassCodec, WelcomeFacts, WelcomeSeekDeps } from './welcomeOnly';

const WELCOME = 'home-aaaaaaaaaaaa';
const HOME = 'home-bbbbbbbbbbbb';
const OTHER = 'home-cccccccccccc';

function memoryStore(): MarkStore & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => void map.set(k, v),
    removeItem: (k) => void map.delete(k),
  };
}

const throwingStore: MarkStore = {
  getItem: () => {
    throw new Error('privacy mode');
  },
  setItem: () => {
    throw new Error('privacy mode');
  },
  removeItem: () => {
    throw new Error('privacy mode');
  },
};

const facts = (over: Partial<WelcomeFacts> = {}): WelcomeFacts => ({
  welcomeRoomId: WELCOME,
  homeRoomId: HOME,
  firstRun: false,
  marked: false,
  reached: false,
  nowhere: false,
  ...over,
});

describe('welcome only: who is still on the way to the welcome room', () => {
  it('a first run is seeking, and stays so on later starts by the saved mark', () => {
    expect(seekingWelcome(facts({ firstRun: true }))).toBe(true);
    // The identity is stored during the first run: the second start is no
    // first run, and only the mark says it never arrived.
    expect(seekingWelcome(facts({ marked: true }))).toBe(true);
    expect(seekingWelcome(facts({ firstRun: true, marked: true }))).toBe(true);
  });

  it('an install from before, with no mark, is a returning one', () => {
    expect(seekingWelcome(facts())).toBe(false);
  });

  it('a returning player with no room to go back to and no module sets out again', () => {
    expect(seekingWelcome(facts({ nowhere: true }))).toBe(true);
    // This page was there, and went on to the room of their other computer,
    // which did not answer.
    expect(seekingWelcome(facts({ nowhere: true, reached: true }))).toBe(true);
  });

  it('ends with arrival, for the rest of the page too', () => {
    expect(seekingWelcome(facts({ firstRun: true, reached: true }))).toBe(false);
    expect(seekingWelcome(facts({ marked: true, reached: true }))).toBe(false);
  });

  it('never for the welcome room’s own host, or a build that ships no welcome link', () => {
    expect(seekingWelcome(facts({ firstRun: true, marked: true, nowhere: true, homeRoomId: WELCOME }))).toBe(false);
    expect(seekingWelcome(facts({ firstRun: true, marked: true, nowhere: true, welcomeRoomId: '' }))).toBe(false);
  });
});

describe('welcome only: what counts as arriving', () => {
  it('is the room’s own owner and name in the replica, both', () => {
    const doc = new Y.Doc();
    const roomInfo = doc.getMap('roomInfo');
    expect(welcomeStateHere(roomInfo)).toBe(false);
    roomInfo.set('name', 'SSF-WELCOME');
    expect(welcomeStateHere(roomInfo)).toBe(false);
    roomInfo.set('owner', 'player-1');
    expect(welcomeStateHere(roomInfo)).toBe(true);
  });

  it('arrives by a sync from a holder, and not from another install that is still waiting', () => {
    const host = new Y.Doc();
    host.getMap('roomInfo').set('owner', 'player-1');
    host.getMap('roomInfo').set('name', 'SSF-WELCOME');
    const waiting = new Y.Doc();
    waiting.getMap('players').set('newcomer-2', { name: 'B' });
    const mine = new Y.Doc();
    // Linked to the other newcomer: its replica merges, and brings no room.
    Y.applyUpdate(mine, Y.encodeStateAsUpdate(waiting));
    expect(mine.getMap('players').size).toBe(1);
    expect(welcomeStateHere(mine.getMap('roomInfo'))).toBe(false);
    Y.applyUpdate(mine, Y.encodeStateAsUpdate(host));
    expect(welcomeStateHere(mine.getMap('roomInfo'))).toBe(true);
  });
});

describe('welcome only: the saved mark', () => {
  it('is saved, read and removed under one key', () => {
    const store = memoryStore();
    expect(welcomeMarked(store)).toBe(false);
    markWelcomePending(store);
    expect(store.map.get(WELCOME_PENDING_KEY)).toBe('1');
    expect(welcomeMarked(store)).toBe(true);
    clearWelcomePending(store);
    expect(store.map.has(WELCOME_PENDING_KEY)).toBe(false);
    expect(welcomeMarked(store)).toBe(false);
  });

  it('reads as absent, and never throws, where storage is closed', () => {
    for (const store of [throwingStore, null, undefined]) {
      expect(() => markWelcomePending(store)).not.toThrow();
      expect(() => clearWelcomePending(store)).not.toThrow();
      expect(welcomeMarked(store)).toBe(false);
    }
  });

  it('only its own value counts', () => {
    const store = memoryStore();
    store.setItem(WELCOME_PENDING_KEY, 'true');
    expect(welcomeMarked(store)).toBe(false);
  });
});

describe('welcome only: where a boot goes', () => {
  const OWN = { roomId: HOME, own: true };
  const at = (roomId: string) => ({ roomId, own: false });
  const route = (over: Partial<BootFacts> = {}) =>
    bootRoute({ seeking: false, welcomeRoomId: WELCOME, overrideRoomId: null, last: null, boundRoomId: null, ...over });

  it('a newcomer docks at the welcome room, and Retry-node docks there again', () => {
    for (const last of [null, at(WELCOME)]) {
      expect(route({ seeking: true, last })).toBe('dock');
      expect(route({ seeking: true, last, overrideRoomId: WELCOME })).toBe('dock');
    }
  });

  it('every other start goes back to the room the player was last in', () => {
    // A newcomer who came by a friend's link was last in the friend's room.
    for (const seeking of [false, true]) {
      expect(route({ seeking, last: at(OTHER) })).toBe('resume');
      expect(route({ seeking, last: OWN })).toBe('home');
    }
    expect(route({ last: at(WELCOME) })).toBe('resume');
  });

  it('a start that could not open that room goes there again: Retry-node, and the retry by itself', () => {
    expect(route({ last: at(OTHER), overrideRoomId: OTHER })).toBe('resume');
    expect(route({ seeking: true, last: at(OTHER), overrideRoomId: OTHER })).toBe('resume');
  });

  it('an explicit link to another room wins for that start, seeking or not', () => {
    for (const seeking of [false, true]) {
      for (const last of [null, at('home-dddddddddddd'), OWN]) {
        expect(route({ seeking, last, overrideRoomId: OTHER })).toBe('explicit');
      }
    }
    // A returning install that pastes the welcome pass joins it like any pass.
    expect(route({ last: at(OTHER), overrideRoomId: WELCOME })).toBe('explicit');
    // By a link or a door to their own module: joined, and never claimed anew.
    expect(route({ last: OWN, overrideRoomId: HOME })).toBe('explicit');
  });

  it('a player on their way home goes there first, newcomer\'s mark or last room or not (#79)', () => {
    const DEN = 'room-home';
    for (const seeking of [false, true]) {
      for (const last of [null, at(OTHER), OWN]) {
        const f = { seeking, last, boundRoomId: DEN };
        expect(route(f)).toBe('bound');
        // Retry-node on the way: the override is the way home's own.
        expect(route({ ...f, overrideRoomId: DEN })).toBe('bound');
        // A link to another room is still followed.
        expect(route({ ...f, overrideRoomId: OTHER })).toBe('explicit');
      }
    }
  });

  it('opens a module of the player\'s own only where they were last there, or no build or host has a welcome room to go to', () => {
    for (const seeking of [false, true]) {
      for (const overrideRoomId of [null, WELCOME, OTHER]) {
        for (const last of [null, at(WELCOME), at(OTHER)]) {
          // Not seeking with no room to go back to: only that host and that build.
          const alone = !seeking && last === null && overrideRoomId === null;
          expect(route({ seeking, overrideRoomId, last }) === 'home').toBe(alone);
        }
      }
    }
    expect(route({ welcomeRoomId: '' })).toBe('home');
  });

  it('no start makes a module, whatever the page has seen before it', () => {
    const either = [false, true];
    for (const firstRun of either) for (const marked of either) for (const reached of either) {
      for (const last of [null, at(WELCOME), at(OTHER)]) {
        const seeking = seekingWelcome(facts({ firstRun, marked, reached, nowhere: last === null }));
        expect(route({ seeking, last })).toBe(last === null || (seeking && last.roomId === WELCOME) ? 'dock' : 'resume');
      }
    }
  });
});

describe('welcome only: the pace of the asks', () => {
  it('starts at the first wait, doubles, and holds at the cap', () => {
    expect([0, 1, 2, 3, 4, 5, 50].map(welcomeSeekDelayMs)).toEqual([
      30_000, 60_000, 120_000, 240_000, 300_000, 300_000, 300_000,
    ]);
    expect(welcomeSeekDelayMs(0)).toBe(WELCOME_FIRST_WAIT_MS);
    expect(welcomeSeekDelayMs(1e9)).toBe(WELCOME_SEEK_CAP_MS);
  });

  it('a round that is no round waits the first wait', () => {
    for (const round of [-1, Number.NaN, Number.NEGATIVE_INFINITY]) {
      expect(welcomeSeekDelayMs(round)).toBe(WELCOME_FIRST_WAIT_MS);
    }
    expect(welcomeSeekDelayMs(Number.POSITIVE_INFINITY)).toBe(WELCOME_FIRST_WAIT_MS);
    expect(welcomeSeekDelayMs(2.9)).toBe(120_000);
  });

  it('a start that finds no node looks again soon, for about a minute, then at the same pace', () => {
    expect([0, 1, 5, 6, 7, 50].map((round) => startRetryDelayMs(round, false))).toEqual([
      4_000, 4_000, 4_000, 30_000, 60_000, 300_000,
    ]);
    // A node that answers and did not take the join is not asked that often.
    expect([0, 1, 2].map((round) => startRetryDelayMs(round, true))).toEqual([30_000, 60_000, 120_000]);
  });
});

describe('welcome only: what the player is told', () => {
  it('names the room, says the computer keeps trying, and never offers a module of their own as the way out', () => {
    const waiting = welcomeWaitingLine('SSF-WELCOME');
    expect(waiting).toContain('SSF-WELCOME has not answered yet');
    expect(waiting).toContain('Your computer keeps trying');
    for (const line of [waiting, welcomeStillWaitingLine('SSF-WELCOME'), welcomeRetryLine('SSF-WELCOME'), welcomeNodeLostLine('SSF-WELCOME')]) {
      expect(line).toContain('SSF-WELCOME');
      expect(line).not.toMatch(/your own module|booting|station node/i);
    }
    expect(welcomeRetryLine('SSF-WELCOME')).toContain('tries again by itself');
    // A node that went away is the player's own, and is said so: no claim that anything keeps trying meanwhile.
    expect(welcomeNodeLostLine('SSF-WELCOME')).toContain("Your computer's own node stopped answering");
    expect(welcomeNodeLostLine('SSF-WELCOME')).not.toMatch(/keeps trying/);
  });

  it('on arrival says how a room of one’s own is made: by asking', () => {
    expect(welcomeArrivedLine('SSF-WELCOME')).toBe(
      "🛰️ Welcome aboard SSF-WELCOME. Any door's keypad can PROVISION NEW MODULE when you want a room of your own.",
    );
  });
});

describe('welcome only: the seek of one welcome-room session (seekWelcome)', () => {
  /** A session whose waits the test ends by hand: `tick()` lets the wait under way time out. */
  function session() {
    const waits: number[] = [];
    const said: string[] = [];
    let asks = 0;
    let endWait: () => void = () => {};
    let loseLink: () => void = () => {};
    const state = { arrived: false, current: true };
    const deps: WelcomeSeekDeps = {
      name: 'SSF-WELCOME',
      wait: (ms) => {
        waits.push(ms);
        return new Promise<void>((resolve) => (endWait = resolve));
      },
      linkLost: new Promise<void>((resolve) => (loseLink = resolve)),
      ask: () => void asks++,
      arrived: () => state.arrived,
      current: () => state.current,
      say: (line) => void said.push(line),
    };
    const flush = async () => {
      for (let i = 0; i < 5; i++) await Promise.resolve();
    };
    return {
      deps, waits, said, state,
      asks: () => asks,
      tick: async () => { endWait(); await flush(); },
      loseLink: async () => { loseLink(); await flush(); },
      flush,
    };
  }

  it('waits the first wait without asking, says the room has not answered, then asks at the pace for as long as it takes', async () => {
    const s = session();
    const end = seekWelcome(s.deps);
    await s.flush();
    expect(s.waits).toEqual([30_000]);
    expect(s.asks()).toBe(0); // the join was the first ask
    expect(s.said).toEqual([]);
    await s.tick();
    expect(s.said).toEqual([welcomeWaitingLine('SSF-WELCOME')]);
    expect(s.asks()).toBe(1);
    for (let i = 0; i < 6; i++) await s.tick();
    expect(s.waits).toEqual([30_000, 60_000, 120_000, 240_000, 300_000, 300_000, 300_000, 300_000]);
    expect(s.asks()).toBe(7); // one ask before every wait but the first
    expect(s.said.slice(1)).toEqual(Array(6).fill(welcomeStillWaitingLine('SSF-WELCOME')));
    s.state.arrived = true;
    await s.tick();
    await expect(end).resolves.toBe('arrived');
    expect(s.said).toHaveLength(7); // nothing more is said by the seek: the arrival has its own line
  });

  it('ends at once on arrival, whenever in a wait it comes', async () => {
    const s = session();
    const end = seekWelcome(s.deps);
    await s.flush();
    s.state.arrived = true;
    await s.tick(); // the wait resolves on the state landing
    await expect(end).resolves.toBe('arrived');
    expect(s.asks()).toBe(0);
    expect(s.said).toEqual([]);
  });

  it('ends silently when the session is no longer the live one', async () => {
    const s = session();
    const end = seekWelcome(s.deps);
    await s.tick();
    s.state.current = false; // the player followed a link, or Retry-node docked afresh
    await s.tick();
    await expect(end).resolves.toBe('superseded');
    expect(s.asks()).toBe(1);
    expect(s.said).toEqual([welcomeWaitingLine('SSF-WELCOME')]);
  });

  it('stops asking the moment the link to the player\'s own node is lost, mid-wait', async () => {
    const s = session();
    const end = seekWelcome(s.deps);
    await s.tick();
    await s.tick();
    expect(s.asks()).toBe(2);
    await s.loseLink(); // no wait has to time out first
    await expect(end).resolves.toBe('link-lost');
    expect(s.asks()).toBe(2); // a closed link is not asked again
    expect(s.said).toEqual([welcomeWaitingLine('SSF-WELCOME'), welcomeStillWaitingLine('SSF-WELCOME')]);
  });

  it('an arrival or a newer session counts before a lost link', async () => {
    const a = session();
    const endA = seekWelcome(a.deps);
    await a.flush();
    a.state.arrived = true;
    await a.loseLink();
    await expect(endA).resolves.toBe('arrived');

    const b = session();
    const endB = seekWelcome(b.deps);
    await b.flush();
    b.state.current = false; // our own leave closed that link: nothing to dock afresh for
    await b.loseLink();
    await expect(endB).resolves.toBe('superseded');
  });
});

describe('welcome only: after the link to the player\'s own node is lost (recoverLostLink)', () => {
  /** One lost session: what was done, in order, and a swap to end by hand. */
  function lost(over: { current?: boolean; swapping?: boolean; leaveFails?: boolean } = {}) {
    const did: string[] = [];
    const state = { current: over.current ?? true };
    let endSwap: () => void = () => {};
    const swap = over.swapping ? new Promise<void>((resolve) => (endSwap = resolve)) : Promise.resolve();
    const done = recoverLostLink({
      swapEnded: () => swap,
      current: () => state.current,
      leave: async () => {
        did.push('leave');
        if (over.leaveFails) throw new Error('leave failed');
      },
      retry: () => void did.push('retry'),
    });
    return { did, state, endSwap: () => endSwap(), done };
  }

  it('leaves the dead session, then arms the retry', async () => {
    const s = lost();
    await s.done;
    expect(s.did).toEqual(['leave', 'retry']);
  });

  it('waits a room swap out, and leaves the dead session the swap ended in', async () => {
    const s = lost({ swapping: true });
    await Promise.resolve();
    await Promise.resolve();
    expect(s.did).toEqual([]); // the swap owns the session: nothing is torn down under it
    s.endSwap(); // it finished, the session whose link closed still the live one
    await s.done;
    expect(s.did).toEqual(['leave', 'retry']);
  });

  it('leaves nothing when the swap put another session in its place, and still arms the retry', async () => {
    const s = lost({ swapping: true });
    s.state.current = false; // the swap failed on the closed link and restored or stranded by itself
    s.endSwap();
    await s.done;
    expect(s.did).toEqual(['retry']);
  });

  it('arms the retry even when the leave fails', async () => {
    const s = lost({ leaveFails: true });
    await expect(s.done).rejects.toThrow('leave failed');
    expect(s.did).toEqual(['leave', 'retry']);
  });
});

describe('welcome only: the pass an arrival keeps in MY ROOMS (welcomePassToKeep)', () => {
  interface Boot {
    roomId: string;
    routes: string[];
  }
  /** A pass here is `room|route,route`. */
  const codec: PassCodec<Boot> = {
    decode: (pass) => {
      const [roomId, routes] = pass.split('|');
      return roomId && routes !== undefined ? { roomId, routes: routes.split(',').filter(Boolean) } : null;
    },
    encode: (boot) => `${boot.roomId}|${boot.routes.join(',')}`,
    withRoutes: (held, extra) => ({ ...held, routes: [...new Set([...held.routes, ...extra.routes])] }),
  };
  const BUNDLED = `${WELCOME}|host`;

  it('is the bundled link when the player has no pass of their own to the room', () => {
    expect(welcomePassToKeep(null, BUNDLED, codec)).toBe(BUNDLED);
    expect(welcomePassToKeep(undefined, BUNDLED, codec)).toBe(BUNDLED);
    expect(welcomePassToKeep('', BUNDLED, codec)).toBe(BUNDLED);
  });

  it('keeps the player\'s own pass, its holder first, with the bundled routes beside it', () => {
    expect(welcomePassToKeep(`${WELCOME}|friend`, BUNDLED, codec)).toBe(`${WELCOME}|friend,host`);
  });

  it('leaves the bundled link as it is when that is the pass the player holds', () => {
    let encoded = 0;
    const counting: PassCodec<Boot> = { ...codec, encode: (b) => (encoded++, codec.encode(b)) };
    expect(welcomePassToKeep(BUNDLED, BUNDLED, counting)).toBe(BUNDLED);
    expect(encoded).toBe(0);
  });

  it('is the bundled link when the player\'s pass is unreadable or names another room', () => {
    expect(welcomePassToKeep('junk', BUNDLED, codec)).toBe(BUNDLED);
    expect(welcomePassToKeep(`${OTHER}|friend`, BUNDLED, codec)).toBe(BUNDLED);
  });

  it('leaves the player\'s pass as it is when it cannot be rewritten', () => {
    const failing: PassCodec<Boot> = {
      ...codec,
      encode: () => {
        throw new Error('not Latin-1');
      },
    };
    expect(welcomePassToKeep(`${WELCOME}|friend`, BUNDLED, failing)).toBe(`${WELCOME}|friend`);
  });

  // Review round 3: a still-seeking install with a pass saved before opens the
  // page with a fresh one. The docking uses the fresh pass's holder, and the
  // filing must not drop it for the saved pass alone.
  it('keeps both of the player\'s passes: the one the page was opened with leads, the saved one and the bundled ride beside it', () => {
    expect(welcomePassToKeep([`${WELCOME}|fresh`, `${WELCOME}|saved`], BUNDLED, codec)).toBe(`${WELCOME}|fresh,saved,host`);
    // One of the two alone is as before.
    expect(welcomePassToKeep([null, `${WELCOME}|saved`], BUNDLED, codec)).toBe(`${WELCOME}|saved,host`);
    expect(welcomePassToKeep([`${WELCOME}|fresh`, null], BUNDLED, codec)).toBe(`${WELCOME}|fresh,host`);
    expect(welcomePassToKeep([null, undefined, ''], BUNDLED, codec)).toBe(BUNDLED);
  });

  it('of two passes, one that is unreadable, names another room, or is the bundled link adds nothing and takes nothing', () => {
    expect(welcomePassToKeep(['junk', `${WELCOME}|saved`], BUNDLED, codec)).toBe(`${WELCOME}|saved,host`);
    expect(welcomePassToKeep([`${OTHER}|elsewhere`, `${WELCOME}|saved`], BUNDLED, codec)).toBe(`${WELCOME}|saved,host`);
    expect(welcomePassToKeep([`${WELCOME}|fresh`, `${OTHER}|elsewhere`], BUNDLED, codec)).toBe(`${WELCOME}|fresh,host`);
    expect(welcomePassToKeep([BUNDLED, `${WELCOME}|saved`], BUNDLED, codec)).toBe(`${WELCOME}|saved,host`);
    expect(welcomePassToKeep(['junk', `${OTHER}|elsewhere`], BUNDLED, codec)).toBe(BUNDLED);
  });

  it('of two passes that cannot be rewritten, the leading one stays as it is', () => {
    const failing: PassCodec<Boot> = {
      ...codec,
      encode: () => {
        throw new Error('not Latin-1');
      },
    };
    expect(welcomePassToKeep([`${WELCOME}|fresh`, `${WELCOME}|saved`], BUNDLED, failing)).toBe(`${WELCOME}|fresh`);
  });
});

describe('welcome only: a welcome-room session also asks the holders of the pass the player holds (welcomeRecordWithHeld)', () => {
  interface Boot {
    roomId: string;
    link: string;
    routes: string[];
  }
  const withRoutes = (held: Boot, extra: Boot): Boot => ({ ...held, routes: [...new Set([...held.routes, ...extra.routes])] });
  const record: Boot = { roomId: WELCOME, link: 'this computer', routes: ['host'] };

  it('adds the held pass\'s holders after the record\'s own, and leaves the record\'s link to the player\'s node as it is', () => {
    const held: Boot = { roomId: WELCOME, link: 'the minter', routes: ['friend', 'host'] };
    expect(welcomeRecordWithHeld(record, WELCOME, held, withRoutes)).toEqual({
      roomId: WELCOME,
      link: 'this computer',
      routes: ['host', 'friend'],
    });
    // The record handed in is not changed: the next handshake starts from it again.
    expect(record.routes).toEqual(['host']);
  });

  it('returns the very record when there is no readable pass to add', () => {
    expect(welcomeRecordWithHeld(record, WELCOME, null, withRoutes)).toBe(record);
    expect(welcomeRecordWithHeld(record, WELCOME, undefined, withRoutes)).toBe(record);
  });

  it('adds nothing from a pass to another room, and nothing to another room\'s record', () => {
    const elsewhere: Boot = { roomId: OTHER, link: 'the minter', routes: ['stranger'] };
    expect(welcomeRecordWithHeld(record, WELCOME, elsewhere, withRoutes)).toBe(record);
    const otherRecord: Boot = { roomId: OTHER, link: 'this computer', routes: ['owner'] };
    const held: Boot = { roomId: WELCOME, link: 'the minter', routes: ['friend'] };
    expect(welcomeRecordWithHeld(otherRecord, WELCOME, held, withRoutes)).toBe(otherRecord);
  });

  it('passes on no record, and does nothing in a build with no welcome room', () => {
    const held: Boot = { roomId: WELCOME, link: 'the minter', routes: ['friend'] };
    expect(welcomeRecordWithHeld(null, WELCOME, held, withRoutes)).toBeNull();
    const blank: Boot = { roomId: '', link: 'this computer', routes: [] };
    expect(welcomeRecordWithHeld(blank, '', { ...held, roomId: '' }, withRoutes)).toBe(blank);
  });
});

describe('welcome only: a boot that lost the session stands down (bootYields)', () => {
  it('goes on while the session count stands where the boot began and no room swap runs', () => {
    expect(bootYields(0, 0, false)).toBe(false);
    expect(bootYields(7, 7, false)).toBe(false);
  });

  it('stands down once any join or leave has moved the count: Retry-node, a pass the player followed, a second boot', () => {
    expect(bootYields(3, 4, false)).toBe(true);
    expect(bootYields(3, 9, false)).toBe(true);
  });

  it('stands down while a room swap is under way, whatever the count', () => {
    expect(bootYields(3, 3, true)).toBe(true);
    expect(bootYields(3, 4, true)).toBe(true);
  });

  it('stands down when a session is live although the count stands still: the boot began while that join was on its way', () => {
    // The docking's retry fires while a Retry-node's join is in flight: the
    // boot it starts reads that join's count as its own, and the join then
    // goes live with the count unmoved.
    expect(bootYields(5, 5, false, true)).toBe(true);
    expect(bootYields(5, 6, false, true)).toBe(true);
    expect(bootYields(5, 5, true, true)).toBe(true);
    // No session: the count and the swap decide, as before.
    expect(bootYields(5, 5, false, false)).toBe(false);
  });
});

describe('main.ts: a boot never joins on top of a live session', () => {
  const main = readFileSync(fileURLToPath(new URL('./main.ts', import.meta.url)), 'utf8');
  const start = main.indexOf('async function bootstrapNetworking() {');
  const body = main.slice(start, main.indexOf('\n}\n', start));

  it('tells its stand-down rule whether a session is live, and asks it last thing before its own join', () => {
    expect(start).toBeGreaterThan(0);
    expect(body).toContain('const yields = (): boolean => bootYields(bootEpoch, sessionEpoch, transitInProgress, yjsSync !== null);');
    // Nothing awaits between the last ask and the join: a join that goes
    // live cannot slip in between them.
    const join = body.indexOf('await joinRoom(');
    expect(join).toBeGreaterThan(0);
    const asked = body.lastIndexOf('if (yields()) {', join);
    expect(asked).toBeGreaterThan(0);
    expect(body.slice(asked, join)).not.toMatch(/await /);
    // After its own join the boot asks only for a failure from before it.
    expect(body.slice(join)).not.toMatch(/[^&] yields\(\)|\(yields\(\)\)/);
    expect(body.slice(join)).toContain('if (!joining && yields()) {');
  });
});

describe('welcome only: a pass to the welcome room added while standing in it (welcomePassAddedLine)', () => {
  it('while the room has not answered, says the pass is saved and its computers are asked now, and promises no entry', () => {
    const line = welcomePassAddedLine('SSF-WELCOME', true);
    expect(line).toContain('Pass saved');
    expect(line).toContain('SSF-WELCOME');
    expect(line).toContain('Your computer now asks the computers it names');
    expect(line).toContain('fills in by itself');
    expect(line).not.toMatch(/taken in|automatically|station/i);
  });

  it('once the room is here, says so and that the pass is saved', () => {
    const line = welcomePassAddedLine('SSF-WELCOME', false);
    expect(line).toBe('You are already aboard SSF-WELCOME. The pass is saved in MY ROOMS.');
  });
});

describe('main.ts: a boot that lost the session publishes no override', () => {
  const main = readFileSync(fileURLToPath(new URL('./main.ts', import.meta.url)), 'utf8');
  const start = main.indexOf('async function bootstrapNetworking() {');
  const body = main.slice(start, main.indexOf('\n}\n', start));

  it('asks whether it still owns the session between each look for the node and the override it then publishes', () => {
    expect(start).toBeGreaterThan(0);
    // The two places a boot publishes the pass it is about to dial: the
    // refreshed loopback override, and the docking's. A room swap publishes
    // its own (performRoomSwap), and a Retry-node goes where the override
    // says, so a boot that waited on the node asks before it writes, never
    // only after.
    const writes = [...body.matchAll(/pendingBootstrapOverride = boot;/g)].map((m) => m.index as number);
    expect(writes.length).toBe(2);
    for (const at of writes) {
      const before = body.slice(0, at);
      const lastAwait = before.lastIndexOf('await ');
      expect(lastAwait).toBeGreaterThan(0);
      const sinceAwait = before.slice(lastAwait);
      const asked = sinceAwait.indexOf('if (yields()) {');
      expect(asked, sinceAwait.slice(0, 80)).toBeGreaterThan(0);
      expect(sinceAwait.slice(asked, asked + 90)).toMatch(/if \(yields\(\)\) \{\s+standDown\(\);\s+return;/);
    }
    // The swap's own write, which those checks protect.
    expect(main).toContain('pendingBootstrapOverride = target;');
  });
});

describe('main.ts: a room swap that ends with no room at all', () => {
  const main = readFileSync(fileURLToPath(new URL('./main.ts', import.meta.url)), 'utf8');
  const start = main.indexOf('async function performRoomSwap(');
  const body = main.slice(start, main.indexOf('\n}\n', start));

  it('arms the start\'s retry, before the swap reports its failure', () => {
    expect(start).toBeGreaterThan(0);
    // Both ways a swap ends roomless: the departure room could not be
    // rejoined, or there was none.
    expect(body.match(/stranded = true;/g)).toHaveLength(2);
    const armed = body.indexOf('if (stranded) {');
    expect(armed).toBeGreaterThan(body.lastIndexOf('stranded = true;'));
    const report = body.indexOf('return stranded ? new StrandedOfflineError(failure.message) : failure;');
    expect(report).toBeGreaterThan(armed);
    const block = body.slice(armed, report);
    expect(block).toContain('scheduleWelcomeRetry();');
    // The line names the room the retry goes to.
    expect(block).toContain('if (welcomeDockFailures === 0) logToPhoneSystem(welcomeRetryLine(wayName()));');
  });

  it('is looked at again by the retry only once the swap is over and no session is live', () => {
    const at = main.indexOf('function scheduleWelcomeRetry(failed = true): void {');
    expect(at).toBeGreaterThan(0);
    const retry = main.slice(at, main.indexOf('\n}\n', at));
    expect(retry).toContain('if (yjsSync) return;');
    expect(retry).toMatch(/if \(transitInProgress\) \{\s+scheduleWelcomeRetry\(\);\s+return;/);
    expect(retry).toContain('void bootstrapNetworking();');
  });
});

