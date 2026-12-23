/**
 * 🧍🧍 A computer that more than one player plays on: each finds their own
 * contacts, rooms, offers and chips there, and nobody else's.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const stored = new Map<string, string>();
/** So many more writes go through, and then storage is full. */
let room = Infinity;
vi.stubGlobal('localStorage', {
  getItem: (k: string) => stored.get(k) ?? null,
  setItem: (k: string, v: string) => {
    if (room-- <= 0) throw new Error('QuotaExceededError');
    stored.set(k, v);
  },
  removeItem: (k: string) => void stored.delete(k),
});

const [KIM, ROBIN, SAM] = [1, 2, 3].map((n) => Buffer.alloc(32, n).toString('base64url'));

/** The game as it starts, with this much room left in storage. */
async function start(left = Infinity) {
  vi.resetModules();
  room = left;
  const { settlePlayer, takesOver, thingsAreOf } = await import('./playersHere');
  const { getPlayerId } = await import('./identity');
  const { getIdentityPub, hasStoredIdentity, importRecoveryKey } = await import('./keypair');
  settlePlayer();
  /** What a restore does (main.ts becomePlayer). */
  const load = (recoveryKey: string, over: { newcomer?: true } = {}): void => {
    const leaves = hasStoredIdentity() ? getIdentityPub() : null;
    importRecoveryKey(recoveryKey);
    takesOver(getIdentityPub(), leaves, over.newcomer ?? false);
  };
  return { getPlayerId, load, me: getIdentityPub, mine: () => thingsAreOf(getIdentityPub()) };
}
/** A contact stands for all that this is about. */
const contacts = (): string | null => stored.get('ssf-contacts') ?? null;

beforeEach(() => {
  stored.clear();
  room = Infinity;
});

const KINDS = ['contacts', 'room-passes', 'offers-made', 'my-things'];
const all = (): (string | undefined)[] => KINDS.map((what) => stored.get(`ssf-${what}`));

describe('what is on this computer', () => {
  it('waits for a player until they are back, and another one has their own meanwhile', async () => {
    let game = await start();
    game.load(KIM);
    const kim = game.getPlayerId();
    for (const what of KINDS) stored.set(`ssf-${what}`, `Kim's ${what}`);
    stored.set('ssf-player-name', 'Kim');

    game.load(ROBIN);
    // Kim's until the game starts anew: nothing of it is said to be Robin's.
    expect([game.mine(), contacts()]).toEqual([false, "Kim's contacts"]);
    game = await start();
    const robin = game.getPlayerId();
    expect(robin).not.toBe(kim);
    expect([game.mine(), ...all()]).toEqual([true, undefined, undefined, undefined, undefined]);
    stored.set('ssf-contacts', "Robin's contacts");

    game.load(KIM);
    game = await start();
    expect([game.getPlayerId(), game.mine(), ...all()]).toEqual([kim, true, ...KINDS.map((what) => `Kim's ${what}`)]);
    game.load(ROBIN);
    game = await start();
    expect([game.getPlayerId(), ...all()]).toEqual([robin, "Robin's contacts", undefined, undefined, undefined]);
    // The rest is not kept apart by this.
    expect(stored.get('ssf-player-name')).toBe('Kim');
  });

  it('goes along with a newcomer who loads their backup, once they looked around for a while', async () => {
    let game = await start();
    game.me(); // the key a newcomer gets
    const id = game.getPlayerId();
    stored.set('ssf-contacts', 'met on the way');
    game.load(KIM, { newcomer: true });
    expect(game.mine()).toBe(true);
    game = await start();
    expect([game.getPlayerId(), contacts(), game.mine()]).toEqual([id, 'met on the way', true]);
    // …or before they were anybody.
    stored.clear();
    (await start()).load(KIM);
    stored.set('ssf-contacts', 'none yet');
    game = await start();
    expect([contacts(), game.mine()]).toEqual(['none yet', true]);
  });

  it('is there again for one who was taken for a newcomer, and had a backup after all', async () => {
    let game = await start();
    game.load(ROBIN);
    const robin = game.getPlayerId();
    stored.set('ssf-room-passes', "Robin's rooms");
    game.load(KIM, { newcomer: true });
    game = await start();
    stored.set('ssf-room-passes', "Robin's rooms and Kim's");
    game.load(ROBIN);
    game = await start();
    expect([stored.get('ssf-room-passes'), game.getPlayerId()]).toEqual(["Robin's rooms", robin]);
    game.load(KIM);
    await start();
    expect(stored.get('ssf-room-passes')).toBe("Robin's rooms and Kim's");
  });

  it('is a player\'s own again, whatever a newcomer had here in between', async () => {
    let game = await start();
    game.load(KIM);
    stored.set('ssf-contacts', "Kim's");
    game.load(ROBIN);
    game = await start();
    stored.set('ssf-contacts', "Robin's");
    game.load(KIM, { newcomer: true });
    await start();
    expect(contacts()).toBe("Kim's");
  });

  it('stays whose it is through two changes of player before the game starts anew', async () => {
    let game = await start();
    game.load(KIM);
    stored.set('ssf-contacts', "Kim's");
    game.load(ROBIN);
    game.load(SAM, { newcomer: true });
    game = await start();
    expect([contacts(), game.mine()]).toEqual([null, true]);
    game.load(ROBIN);
    game = await start();
    expect(contacts()).toBeNull();
    game.load(KIM);
    await start();
    await start();
    expect(contacts()).toBe("Kim's");
  });

  it('is changed over by the next start where storage was full in the middle of it', async () => {
    let game = await start();
    game.load(KIM);
    const kim = game.getPlayerId();
    stored.set('ssf-contacts', "Kim's");
    stored.set('ssf-room-passes', "Kim's rooms");
    game.load(ROBIN);
    game = await start(1);
    expect([contacts(), stored.get('ssf-room-passes')]).toEqual([null, "Kim's rooms"]);
    expect(game.mine()).toBe(false); // so none of what is left there is said to be theirs
    game = await start();
    expect(game.getPlayerId()).not.toBe(kim);
    expect([contacts(), stored.get('ssf-room-passes'), game.mine()]).toEqual([null, undefined, true]);
    game.load(KIM);
    game = await start();
    expect([game.getPlayerId(), contacts(), stored.get('ssf-room-passes')]).toEqual([kim, "Kim's", "Kim's rooms"]);
  });

  it('is left alone in every other start, and mints nobody a key', async () => {
    let game = await start();
    game.getPlayerId();
    expect([...stored.keys()]).toEqual(['ssf-player-id']);
    game.me();
    stored.set('ssf-contacts', 'theirs');
    game = await start();
    expect([contacts(), game.mine()]).toEqual(['theirs', true]);
  });

  it('is settled before a part of the game asks who the player is, as it is loaded', async () => {
    let game = await start();
    game.load(KIM);
    const kim = game.getPlayerId();
    game.load(ROBIN);
    vi.resetModules();
    const { getPlayerId } = await import('./identity');
    expect(getPlayerId()).not.toBe(kim);
    game = await start();
    expect(game.getPlayerId()).toBe(getPlayerId());
  });
});

describe('the game', () => {
  const main = readFileSync(fileURLToPath(new URL('./main.ts', import.meta.url)), 'utf8');
  const bodyOf = (from: string, to = '\n}\n'): string => main.slice(main.indexOf(from), main.indexOf(to, main.indexOf(from)));

  it('looks at who leaves while it still can, and reads nothing before it is settled whose it is', () => {
    const become = bodyOf('function becomePlayer(');
    // A backup of theirs, or a module: they may be back.
    const steps = ['const leaves = hasStoredIdentity() ? getIdentityPub() : null;', 'const newcomer = leaves !== null && !otherComputers(leaves) && myDeeds().length === 0;', 'importRecoveryKey(key)', 'takesOver(who.pub, leaves, newcomer);', 'expectOthers(who.pub'].map((step) => become.indexOf(step));
    expect(steps[0]).toBeGreaterThan(0);
    expect(steps).toEqual([...steps].sort((a, b) => a - b));
    const init = bodyOf('async function init() {');
    expect(init.indexOf('settlePlayer();')).toBeGreaterThan(0);
    expect(init.indexOf('settlePlayer();')).toBeLessThan(init.indexOf('await Promise.all(['));
  });
});
