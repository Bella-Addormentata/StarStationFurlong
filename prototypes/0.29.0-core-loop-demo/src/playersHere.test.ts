/**
 * 🧍🧍 A computer that more than one player plays on: each finds their own
 * contacts, rooms, offers and chips there, and nobody else's.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { RoomBootstrap } from './network/protocol';

const stored = new Map<string, string>();
/** Is storage full? What is there can be written over then, and nothing added. */
let full = false;
vi.stubGlobal('localStorage', {
  getItem: (k: string) => stored.get(k) ?? null,
  setItem: (k: string, v: string) => {
    if (full && v.length > (stored.get(k) ?? '').length) throw new Error('QuotaExceededError');
    stored.set(k, v);
  },
  removeItem: (k: string) => void stored.delete(k),
});
/** What every open window hears of a change that another one made in storage. */
const windows: ((event: { key: string; oldValue: string | null; newValue: string | null }) => void)[] = [];
vi.stubGlobal('window', { location: { search: '' }, addEventListener: (kind: string, hear: (typeof windows)[number]) => void (kind === 'storage' && windows.push(hear)) });
// No room answers here.
vi.mock('./network/NetworkProvider', () => ({
  NetworkProvider: class {
    markPassPrefetch(): void {}
    setAwaitedProbe(): void {}
    connect = (): Promise<void> => new Promise(() => {});
    async disconnect(): Promise<void> {}
  },
}));

const [KIM, ROBIN, SAM] = [1, 2, 3].map((n) => Buffer.alloc(32, n).toString('base64url'));
const NOW = 20_800 * 24 * 3_600_000;
const pass = (roomId: string): string => btoa(JSON.stringify({ v: 2, roomId, roomKeyB64: 'k', wtUrl: '', certHashesB64: [], memberHints: [] }));
const decode = (seed: string): RoomBootstrap => JSON.parse(atob(seed)) as RoomBootstrap;

/** The game as it starts, in a window of its own: one from before stays open. */
async function start() {
  vi.resetModules();
  const [players, contacts, passes, offers, things, keeper, { getPlayerId }, { getIdentityPub: me, exportRecoveryKey, hasStoredIdentity, importRecoveryKey }] = await Promise.all([
    import('./playersHere'), import('./contacts'), import('./roomPasses'), import('./offers'), import('./myThings'), import('./lastRoomKeeper'), import('./identity'), import('./keypair'),
  ]);
  players.nameOwner();
  let startsAgain = false;
  players.onGoneAlong(() => { startsAgain = true; });
  const hears = windows.at(-1)!;
  const open = (): void => {
    contacts.initContacts({ myName: () => 'Me', myHints: () => null });
    passes.initRoomPasses({ decode, resolve: async (boot) => boot });
  };
  return {
    contacts, open, getPlayerId, me, exportRecoveryKey, takenOver: players.takenOver, hears, startsAgain: () => startsAgain,
    /** They copied their backup, or loaded it here. */
    hasOthers: () => keeper.otherComputers(me()) !== null,
    copies: () => keeper.expectOthers(me(), { copied: NOW }),
    /** What a restore does (main.ts becomePlayer). */
    load(recoveryKey: string, over: { newcomer?: true } = {}): void {
      const leaves = hasStoredIdentity() ? me() : null;
      const before = stored.get('ssf-things-of') ?? null;
      importRecoveryKey(recoveryKey);
      players.takesOver(me(), leaves, over.newcomer ?? false);
      keeper.expectOthers(me(), { heard: NOW });
      const after = stored.get('ssf-things-of') ?? null;
      if (after !== before) for (const hear of windows) if (hear !== hears) hear({ key: 'ssf-things-of', oldValue: before, newValue: after });
    },
    /** The player gets to know somebody, their room and so on. */
    meets(who: string): void {
      contacts.putContact({ pub: who, name: who, friend: false, addedAt: NOW });
      passes.addPass(pass(`${who}'s room`));
      offers.recordOfferMade(offers.makeOffer({ kind: 'deed', roomId: `for ${who}`, roomName: '' }, 'Me', {}));
      things.sayThing(me(), { thing: `room:${who}'s room`, name: who }, NOW);
    },
    has: (): string[][] => [
      contacts.listContacts().map((c) => c.name), passes.listPasses().map((p) => p.roomId.split("'")[0]),
      offers.offersMade().map(({ offer }) => (offer.asset as { roomId: string }).roomId.slice(4)).reverse(),
      things.myThings(me(), NOW).map((t) => t.name!).sort(),
    ],
  };
}
/** …with the player who is here, in their room. */
const next = async (): Promise<Awaited<ReturnType<typeof start>>> => {
  const game = await start();
  game.open();
  return game;
};
/** All of it is of these. */
const all = (...who: string[]): string[][] => [who, who, who, who];

beforeEach(() => {
  windows.length = 0;
  stored.clear();
  full = false;
});

describe('what is on this computer', () => {
  it('waits for a player until they are back, and another one has their own meanwhile', async () => {
    (await start()).load(KIM);
    let game = await next();
    const kim = game.getPlayerId();
    game.meets('Ann');
    expect(game.has()).toEqual(all('Ann'));
    game.load(ROBIN);
    game = await next();
    const robin = game.getPlayerId();
    expect(robin).not.toBe(kim);
    expect(game.has()).toEqual(all());
    game.meets('Ben');
    game.load(SAM);
    game = await next();
    expect(game.has()).toEqual(all());
    expect([kim, robin]).not.toContain(game.getPlayerId());
    for (const [player, id, met] of [[KIM, kim, 'Ann'], [ROBIN, robin, 'Ben'], [KIM, kim, 'Ann']] as const) {
      game.load(player);
      game = await next();
      expect([game.getPlayerId(), game.has()]).toEqual([id, all(met)]);
    }
  });

  it('goes along with a newcomer who loads their backup, once they looked around for a while', async () => {
    let game = await start();
    game.me(); // the key a newcomer gets
    game.open();
    const id = game.getPlayerId();
    game.meets('Ann');
    game.load(KIM, { newcomer: true });
    game = await next();
    // (The list is one of a player's by their key, and they have it from elsewhere.)
    expect([game.getPlayerId(), game.has()]).toEqual([id, [['Ann'], ['Ann'], ['Ann'], []]]);
    // …or before they were anybody.
    stored.clear();
    game = await start();
    const nobody = game.getPlayerId();
    game.load(KIM);
    game = await next();
    expect(game.getPlayerId()).toBe(nobody);
  });

  it('stays with a newcomer who copied their backup before another player loaded theirs, all in one go', async () => {
    let game = await start();
    const theirs = game.exportRecoveryKey();
    game.open();
    const id = game.getPlayerId();
    game.meets('Ann');
    game.load(KIM);
    game = await next();
    expect([game.getPlayerId() === id, game.has()]).toEqual([false, all()]);
    game.load(theirs);
    game = await next();
    expect([game.getPlayerId(), game.has()]).toEqual([id, all('Ann')]);
  });

  it('is there again for one who was taken for a newcomer, but not the id: the chips under it went along', async () => {
    (await start()).load(ROBIN);
    let game = await next();
    const id = game.getPlayerId();
    game.meets('Ann');
    game.load(KIM, { newcomer: true });
    game = await next();
    game.meets('Ben');
    expect(game.getPlayerId()).toBe(id);
    game.load(ROBIN);
    game = await next();
    expect(game.has()).toEqual([['Ann'], ['Ann'], ['Ann'], []]);
    const another = game.getPlayerId();
    expect(another).not.toBe(id);
    game.load(KIM);
    game = await next();
    expect([game.getPlayerId(), game.has()[0]]).toEqual([id, ['Ann', 'Ben']]);
    game.load(ROBIN);
    expect((await next()).getPlayerId()).toBe(another);
  });

  it('is a player\'s own again, whatever a newcomer had here in between', async () => {
    (await start()).load(KIM);
    let game = await next();
    game.meets('Ann');
    game.load(ROBIN);
    game = await next();
    const robin = game.getPlayerId();
    game.meets('Ben');
    // Nor does it go along with one who comes back to things of their own.
    game.load(KIM, { newcomer: true });
    game = await next();
    expect(game.has()).toEqual(all('Ann'));
    game.load(ROBIN, { newcomer: true });
    game = await next();
    expect([game.getPlayerId(), game.has()]).toEqual([robin, all('Ben')]);
    game.load(KIM);
    expect((await next()).has()).toEqual(all('Ann'));
  });

  it('stays whose it is through two changes of player before the game starts anew', async () => {
    (await start()).load(KIM);
    let game = await next();
    game.meets('Ann');
    game.load(ROBIN);
    game.load(SAM, { newcomer: true });
    game = await next();
    expect(game.has()).toEqual(all());
    game.load(ROBIN);
    game = await next();
    expect(game.has()).toEqual(all());
    game.load(KIM);
    expect((await next()).has()).toEqual(all('Ann'));
  });

  it('is nobody else\'s where storage is full: nothing has to be moved', async () => {
    (await start()).load(KIM);
    let game = await next();
    game.meets('Ann');
    full = true;
    game.load(ROBIN);
    game = await next();
    expect(game.has()).toEqual(all());
    // What Robin does then is gone with the page, as ever.
    game.meets('Ben');
    game.load(KIM);
    expect((await next()).has()).toEqual(all('Ann'));
    // A newcomer's stays with them then, where nobody can be named.
    stored.clear();
    full = false;
    game = await start();
    game.me();
    game.open();
    game.meets('Cleo');
    full = true;
    game.load(SAM, { newcomer: true });
    expect(stored.has('ssf-things-of')).toBe(false);
    full = false;
    expect((await next()).has()[0]).toEqual(['Cleo']);
  });

  it('is written down as theirs by a window that is still open with the one who left', async () => {
    (await start()).load(KIM);
    const [one, other] = [await next(), await next()];
    one.meets('Ann');
    one.load(ROBIN);
    const robin = await next();
    robin.meets('Ben');
    other.meets('Cleo');
    expect(robin.has()).toEqual(all('Ben'));
    expect((await next()).has()).toEqual(all('Ben'));
    robin.load(KIM);
    expect((await next()).has()[0]).toEqual(['Cleo']); // as that window had them
    // A newcomer's, too, who was nobody yet as these were opened.
    stored.clear();
    const [first, second] = [await start(), await start()];
    for (const window of [first, second]) window.open();
    expect(first.me()).toBe(second.me());
    first.meets('Ann');
    first.load(ROBIN, { newcomer: true });
    const owner = await next();
    second.contacts.putContact({ pub: 'x', name: 'Dee', friend: false, addedAt: NOW });
    expect([owner.has()[0], (await next()).has()[0]]).toEqual([['Ann'], ['Ann']]);
  });

  it('is not a newcomer\'s any more in their other window, where it went along: that one starts again too', async () => {
    for (const named of [false, true]) {
      stored.clear();
      windows.length = 0;
      (await start()).me();
      if (!named) stored.delete('ssf-things-of');
      const [one, other] = [await start(), await start()];
      if (!named) stored.delete('ssf-things-of'); // storage was full
      one.load(KIM, { newcomer: true });
      expect([one.startsAgain(), other.startsAgain(), other.takenOver()]).toEqual([false, true, true]);
    }
    // One whose player's things went nowhere goes on: Kim's, where somebody else's went along.
    const [one, other] = [await next(), await next()];
    one.load(ROBIN);
    const robin = await next();
    stored.set('ssf-things-of', robin.me());
    robin.load(SAM, { newcomer: true });
    for (const [key, newValue] of [['ssf-room-passes', '[]'], ['ssf-things-of', null], ['ssf-things-of', other.me()]] as const) other.hears({ key, oldValue: other.me(), newValue });
    expect(other.startsAgain()).toBe(false);
  });

  it('is not a newcomer\'s where they copied their backup, whoever loaded theirs since', async () => {
    const first = await next();
    first.me();
    first.copies();
    const [one, other] = [await next(), await next()];
    expect(other.hasOthers()).toBe(true);
    one.load(KIM);
    expect([one.hasOthers(), other.hasOthers()]).toEqual([true, true]);
    const kim = await next();
    kim.load(other.exportRecoveryKey());
    expect((await next()).hasOthers()).toBe(true);
  });

  it('is not the next one\'s in the moment before the game starts again', async () => {
    (await start()).load(KIM);
    const game = await next();
    game.meets('Ann');
    const { followChanges } = await import('./myThingsHere');
    let said = 0;
    followChanges({ decode, isWelcome: () => false, file: () => {}, said: () => void said++, now: () => NOW });
    game.contacts.setFriend('Ann', true);
    expect([game.takenOver(), said]).toEqual([false, 1]);
    game.load(ROBIN);
    game.contacts.setFriend('Ann', false);
    game.contacts.removeContact('Ann');
    expect([game.takenOver(), said]).toEqual([true, 1]);
    const robin = await next();
    expect([robin.takenOver(), robin.has()]).toEqual([false, all()]);
    robin.load(KIM);
    expect((await next()).has()[0]).toEqual([]); // it was Kim's word
  });

  it('is left alone in every other start, and mints nobody a key', async () => {
    let game = await start();
    game.getPlayerId();
    expect([...stored.keys()]).toEqual(['ssf-player-id']);
    game.me();
    game.open();
    game.meets('Ann');
    game = await next();
    game.meets('Ben');
    game = await next();
    expect(game.has()).toEqual(all('Ann', 'Ben'));
    expect([...stored.keys()].filter((name) => name.includes('@'))).toEqual([]);
    expect(stored.get('ssf-things-of')).toBe(game.me());
  });
});

describe('the game', () => {
  const main = readFileSync(fileURLToPath(new URL('./main.ts', import.meta.url)), 'utf8');
  const bodyOf = (from: string, to = '\n}\n'): string => main.slice(main.indexOf(from), main.indexOf(to, main.indexOf(from)));

  it('looks at who leaves while it still can, and names whose the things here are with every start', () => {
    const become = bodyOf('function becomePlayer(');
    // A backup of theirs, or a module: they may be back.
    const steps = ['const leaves = hasStoredIdentity() ? getIdentityPub() : null;', 'const newcomer = leaves !== null && !otherComputers(leaves) && myDeeds().length === 0;', 'importRecoveryKey(key)', 'takesOver(who.pub, leaves, newcomer);', 'expectOthers(who.pub'].map((step) => become.indexOf(step));
    expect(steps[0]).toBeGreaterThan(0);
    expect(steps).toEqual([...steps].sort((a, b) => a - b));
    // (A page that closes writes down when its player was last in the room.)
    expect(bodyOf('async function init() {')).toMatch(/\n {2}nameOwner\(\);[^\n]*\n {2}onGoneAlong\(\(\) => \{\n {4}lastRoomKeeper\.stop\(\);[^\n]*\n {4}window\.location\.reload\(\);/);
  });

  it('writes no entry in a room with the id of the one who leaves and the key of the next', () => {
    const entry = bodyOf('function updateLocalPlayerEntry(');
    expect(entry.indexOf('if (!sync || takenOver()) return;')).toBeGreaterThan(0);
    expect(entry.indexOf('takenOver()')).toBeLessThan(entry.indexOf('getPlayerId()'));
  });
});
