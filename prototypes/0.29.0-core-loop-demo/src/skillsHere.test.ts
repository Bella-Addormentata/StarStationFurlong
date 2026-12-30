// skillsHere.ts tests: what a player gets better at, how that is kept, and that it goes along to their other computers.

import { beforeEach, describe, expect, it, vi } from 'vitest';

/** What each computer keeps; `at` is the one that is played on now. */
const computers = new Map<string, Map<string, string>>();
let at = 'desktop';
const here = (): Map<string, string> => {
  if (!computers.has(at)) computers.set(at, new Map());
  return computers.get(at)!;
};
vi.stubGlobal('localStorage', {
  getItem: (k: string) => here().get(k) ?? null,
  setItem: (k: string, v: string) => void here().set(k, v),
  removeItem: (k: string) => void here().delete(k),
});
vi.mock('./identity', async (original) => ({ ...(await original<typeof import('./identity')>()), getPlayerId: () => `player at the ${at}` }));

import { getIdentityPub, importRecoveryKey } from './keypair';
import { noMaterials } from './moduleBuild';
import { myThings, sayThing, thingId } from './myThings';
import { listThingsHere } from './myThingsHere';
import { nameOwner } from './playersHere';
import { ROBOT } from './recipes';
import { NO_TOOLS } from './tools';
import { TOP, piecesFor } from './skills';
import { begun, countFromBefore, learn, learnMetal, onSkillUp, oreSaved, piecesHere, piecesOf, skillLevel, skillLine } from './skillsHere';

const NOW = 20_800 * 24 * 3_600_000;
const seed = (fill: number): string => Buffer.alloc(32, fill).toString('base64url');
const kept = (): unknown => JSON.parse(here().get('ssf-skills') ?? 'null');

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: NOW });
  computers.clear();
  at = 'desktop';
  importRecoveryKey(seed(1));
  return () => vi.useRealTimers();
});

describe('what a player gets better at', () => {
  it('goes up with every piece, says when that is a level, and is kept', () => {
    expect([skillLevel('assembly'), kept()]).toEqual([0, null]);
    expect(learn('assembly', 6, 30)).toBe(6);
    // (Ten pieces lead to 10, and from there on each level takes two.)
    expect([learn('assembly', 5, 30), learn('assembly', 1, 30), learn('assembly', 0, 30)]).toEqual([10, 11, null]);
    expect([piecesOf('assembly'), skillLevel('metalwork'), kept()]).toEqual([12, 0, { metalwork: 0, assembly: 12, tailoring: 0, electronics: 0, saved: 0 }]);
    // What is easy to make teaches only so far, and takes nothing away.
    expect([learn('assembly', 1000, 30), learn('assembly', 1000, 20), skillLevel('assembly'), learn('assembly', 1000, TOP), piecesOf('assembly')]).toEqual([30, null, 30, 100, piecesFor(TOP)]);
    expect(skillLine('assembly', 11)).toBe('📈 ASSEMBLY 11');
  });

  it('⚒️ keeps what is saved up towards the next piece that costs no ore', () => {
    expect([learnMetal({ ...noMaterials(), beam: 3 }, 0.4), oreSaved()]).toEqual([3, 0.4]);
    learn('assembly', 1, 30);
    expect([oreSaved(), piecesOf('metalwork')]).toEqual([0.4, 3]);
    // Beams teach up to 40, and plates further.
    learnMetal({ ...noMaterials(), beam: 5000 }, 0);
    expect(skillLevel('metalwork')).toBe(40);
    learnMetal({ ...noMaterials(), plate: 5000 }, 0);
    expect(skillLevel('metalwork')).toBe(70);
  });

  it('⚒️ counts what they made at workshops before there were skills', () => {
    const made = { home: { beam: 20, insulation: 4, copper: 10, plate: 0 }, ship: { ...noMaterials(), beam: 6 } };
    here().set('ssf-ore-pack', JSON.stringify({ iron: 1, id: 'p', made }));
    expect([piecesOf('metalwork'), piecesOf('assembly')]).toEqual([40, 0]);
    // It is counted once: from the first thing that they make now on, this is kept on its own.
    countFromBefore();
    here().set('ssf-ore-pack', JSON.stringify({ iron: 1, id: 'p', made: { ...made, ship: { ...noMaterials(), beam: 7 } } }));
    learnMetal({ ...noMaterials(), beam: 1 }, 0);
    countFromBefore();
    expect(piecesOf('metalwork')).toBe(41);
  });

  it('is nothing where what is kept makes no sense, or cannot be kept', () => {
    for (const junk of ['{', '3', '[]', '{"metalwork":-4,"assembly":"9","saved":7}', '{"metalwork":null,"assembly":1e999}']) {
      here().set('ssf-skills', junk);
      expect([piecesOf('metalwork'), piecesOf('assembly'), oreSaved() < 1], junk).toEqual([0, 0, true]);
    }
    const set = vi.spyOn(here(), 'set').mockImplementation(() => { throw new Error('quota'); });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    expect(() => learn('assembly', 1, 30)).not.toThrow();
    set.mockRestore();
    warn.mockRestore();
  });

  it('is each player’s own, of those who play in one browser', () => {
    nameOwner();
    learn('assembly', 5, 30);
    importRecoveryKey(seed(2));
    expect(piecesOf('assembly')).toBe(0);
    learn('assembly', 2, 30);
    importRecoveryKey(seed(1));
    expect(piecesOf('assembly')).toBe(5);
  });
});

describe('🔩 something that is begun', () => {
  it('takes less time by who is good at it, and comes out broken less often', () => {
    const [none, half] = [0.999, 0.2];
    expect([begun(ROBOT, NO_TOOLS, null, none), begun(ROBOT, NO_TOOLS, null, half), begun(ROBOT, NO_TOOLS, null, 0.3)]).toEqual([{ hours: 8 }, { hours: 8, broken: true }, { hours: 8 }]);
    learn('assembly', piecesFor(15), TOP);
    expect([begun(ROBOT, NO_TOOLS, null, half).broken, begun(ROBOT, NO_TOOLS, null, 0.1).broken]).toEqual([undefined, true]);
    learn('assembly', 1000, TOP);
    expect([begun(ROBOT, NO_TOOLS, null, 0).broken, begun(ROBOT, NO_TOOLS, null, 0).hours.toFixed(3)]).toEqual([undefined, '5.333']);
    // 🔌 Of motors one more comes out instead, now and then, and none is broken.
    const motors = { hours: 6, level: 0, gives: 2 };
    expect(begun(motors, NO_TOOLS, null, 0)).toEqual({ hours: 6, gives: 2 });
    learn('electronics', 1000, TOP);
    expect([begun(motors, NO_TOOLS, null, 0.39), begun(motors, NO_TOOLS, null, 0.41)]).toEqual([{ hours: 4, gives: 3 }, { hours: 4, gives: 2 }]);
    // What never comes out broken doesn't by a beginner either.
    computers.clear();
    importRecoveryKey(seed(3));
    expect(begun({ hours: 2, level: 0 }, NO_TOOLS, null, 0)).toEqual({ hours: 2 });
  });

  it('🔧 is done sooner with a driver, later with a multitool, and comes out broken half as often with a gauge', () => {
    expect([begun(ROBOT, new Set(['driver']), null, 0.999), begun(ROBOT, new Set(['multitool']), 'wrench', 0.999), begun(ROBOT, new Set(['wrench', 'multitool']), 'wrench', 0.999)].map(({ hours }) => hours.toFixed(2))).toEqual(['5.33', '12.00', '8.00']);
    expect([0.2, 0.16, 0.14].map((luck) => begun(ROBOT, new Set(['gauge']), null, luck).broken)).toEqual([undefined, undefined, true]);
  });
});

describe('the player’s other computers', () => {
  const deps = { decode: () => null, isWelcome: () => false, file: () => undefined, now: () => NOW } as unknown as Parameters<typeof listThingsHere>[0];
  const skills = (): unknown => ({ thing: thingId('skills', `player at the ${at}`), pieces: piecesHere() });
  const told = () => myThings(getIdentityPub(), NOW).filter(({ thing }) => thing.startsWith('skills:'));

  it('count together, each what was made on it, and none of it twice', () => {
    learn('assembly', 7, 30);
    sayThing(getIdentityPub(), skills() as never, NOW);
    at = 'laptop';
    importRecoveryKey(seed(1));
    learn('assembly', 4, 30);
    sayThing(getIdentityPub(), skills() as never, NOW);
    expect(told()).toMatchObject([{ thing: 'skills:player at the laptop', pieces: { metalwork: 0, assembly: 4 } }]);
    // (As the list has them, whichever way that came here.)
    sayThing(getIdentityPub(), { thing: 'skills:player at the desktop', pieces: { metalwork: 2, assembly: 7 } } as never, NOW);
    expect([piecesOf('assembly'), piecesHere().assembly, skillLevel('assembly'), piecesOf('metalwork')]).toEqual([11, 4, 10, 2]);
    // What they make here goes on from the sum, and only that is this computer's own.
    expect(learn('assembly', 1, 30)).toBe(11);
    expect(piecesHere().assembly).toBe(5);
  });

  it('hear of it as a game starts, and at every level', () => {
    learn('metalwork', 3, 40);
    listThingsHere(deps);
    expect(told()).toMatchObject([{ thing: 'skills:player at the desktop', pieces: { metalwork: 3, assembly: 0 } }]);
    const up = vi.fn();
    const off = onSkillUp(up);
    learn('metalwork', 1, 40);
    learn('metalwork', 0, 40);
    off();
    learn('metalwork', 1, 40);
    expect(up).toHaveBeenCalledTimes(1);
    // Who has made nothing says nothing.
    computers.clear();
    importRecoveryKey(seed(1));
    listThingsHere(deps);
    expect(told()).toEqual([]);
  });

  it('give a computer back what it lost', () => {
    learn('assembly', 7, 30);
    listThingsHere(deps);
    here().delete('ssf-skills');
    expect([piecesOf('assembly'), learn('assembly', 1, 30), piecesOf('assembly')]).toEqual([7, 8, 8]);
  });
});
