/** 🪢 What goes through an open hose between two modules by itself (hoseFlow.ts), and by whose game. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';

const player = vi.hoisted(() => ({ me: { key: 'ann-key', name: 'Ann' } }));
vi.mock('./identity', () => ({ getPlayerId: () => player.me.name, getPlayerName: () => player.me.name }));
vi.mock('./keypair', () => ({ getIdentityPub: () => player.me.key, hasStoredIdentity: () => true }));
vi.mock('./armsTab', () => ({ hasArms: () => true }));

import { settleCrates } from './cratesHere';
import { buildDoorPairing } from './doorsDoc';
import * as ferryDoc from './ferryDoc';
import { bo, build, co2Is, docOf, each, enter, game, passTo, play, playTanks, waterTankFor } from './gasCanTestKit';
import { dockChain } from './adapter';
import type { GateLinkState } from './gateLink';
import { A_STROKE, EVERY_MS, REST_MS, createHoseFlow, type HoseFlow } from './hoseFlow';
import type { Carries, Hose } from './hoseLine';
import { hoseRecordsIn, noteHoses } from './hosesDoc';
import { noteIceFuel } from './iceFuelDoc';
import { writeFuelLevel } from './shipDoc';
import { harvestIntoAtlas } from './stationAtlas';
import { tanksThere, tellTanks } from './tanksTold';
import { noteMelted } from './waterDoc';

playTanks(player);

const T = 1_766_000_000_000;
const hose = (over: Partial<Hose> = {}): Hose =>
  ({ id: 'hose-1', at: T, by: { key: 'ann-key', name: 'Ann' }, ends: [{ room: 'station', port: 1 }, { room: 'ferry', port: 2 }], carries: 'fuel', to: 1, ...over });
/** The lines of a game, whose nodes have whatever is written there at once. */
const lines = () => {
  const is = { wanted: [] as string[], calls: [] as string[], mute: false, cut: false };
  const doc = (id: string): Y.Doc | null => (is.wanted.includes(id) && !is.mute ? docOf(id) : null);
  return {
    is,
    want: (rooms: ReadonlyArray<{ roomId: string }>) => { is.wanted = rooms.map(({ roomId }) => roomId); is.calls.push(...is.wanted); },
    state: (id: string): GateLinkState => (doc(id) ? 'open' : 'connecting') as GateLinkState,
    doc,
    write: async (id: string, change: (d: Y.Doc) => boolean) => { if (!doc(id) || is.cut) return false; change(docOf(id)); return true; },
  };
};
type Game = { line: ReturnType<typeof lines>; flow: HoseFlow; who: { key: string; name: string } };
let isIn = true;
const newGame = (who = player.me, random = 0): Game => {
  const line = lines();
  return { line, who, flow: createHoseFlow({ isIn: () => isIn, passFor: (id) => (id === 'nowhere' ? undefined : passTo(id)), link: line as never, random: () => random }) };
};
let now = 0;
const settle = async (): Promise<void> => { for (let i = 0; i < 40; i++) await Promise.resolve(); };
async function seconds(n: number, ...games: Game[]): Promise<void> {
  for (let i = 0; i < n; i++) {
    now += 1000;
    for (const one of games) {
      play(one.who);
      one.flow.tend(now);
      await settle();
    }
  }
}
const beyond = (id: string, kind: string): number => tanksThere(docOf(id))!.find((one) => one.kind === kind)?.has ?? -1;
/** A game that is in there says what the tanks have. */
const look = (id: string): void => { enter(id); tellTanks(true, false, 0, () => 0); };
const both = (is: Hose): void => { for (const { room } of is.ends) noteHoses(docOf(room), [is], T); };
const go = (id: string): void => { enter(id); stand(); };
/** The ferry is at the station's gate, or joined to it. */
const stand = (joined = false): void => {
  const door = (doorId: string, to: string, farDoor: string) =>
    ({ doorId, targetSeed: buildDoorPairing(passTo(to)).connectedRoomAddress, farDoor, transient: !joined, ...(!joined && { segments: dockChain() }) }) as never;
  harvestIntoAtlas({ roomId: 'ferry', name: 'ferry', dims: { cols: 2, rows: 2 }, doors: [door('west', 'station', 'east')] });
  harvestIntoAtlas({ roomId: 'station', name: 'station', dims: { cols: 2, rows: 2 }, doors: [door('east', 'ferry', 'west')] });
};
let one: Game;

beforeEach(() => {
  isIn = true;
  now = 0;
  writeFuelLevel(40, 300);
  look('ferry');
  build('station', { engine: 9 });
  noteIceFuel('Zoe', 700);
  look('station');
  stand();
  one = newGame();
});

describe('a hose that is open', () => {
  it('carries fuel out of this module into the other a bit at a time, until there is no more room', async () => {
    both(hose());
    await seconds(4, one);
    expect([each(), beyond('ferry', 'oxygen')]).toEqual([[640, 640], 100]);
    await seconds(EVERY_MS / 1000, one);
    expect([each(), beyond('ferry', 'hydrogen')]).toEqual([[580, 580], 160]);
    await seconds(40, one);
    expect([each(), beyond('ferry', 'hydrogen')]).toEqual([[440, 440], 300]);
    // (Then it hangs up, and looks again later.)
    expect(one.line.is.wanted).toEqual([]);
    enter('ferry');
    settleCrates();
    expect(each()).toEqual([300, 300]);
  });
  it('carries it the other way as well, down to what stays there', async () => {
    both(hose({ to: 0, ends: [{ room: 'ferry', port: 2 }, { room: 'station', port: 1 }] }));
    go('ferry');
    await seconds(80, newGame());
    expect([each(), beyond('station', 'oxygen')]).toEqual([[300, 300], 440]);
    // (What came in may go out again, but not the last 100.)
    both(hose({ at: T + 1, to: 1, ends: [{ room: 'ferry', port: 2 }, { room: 'station', port: 1 }] }));
    look('ferry');
    stand();
    await seconds(80, newGame());
    expect([each(), beyond('station', 'oxygen')]).toEqual([[100, 100], 640]);
  });
  it('carries nothing while it is shut, while its other end is out of reach, or before the player is in', async () => {
    both(hose({ to: null }));
    await seconds(30, one);
    both(hose({ at: T + 1 }));
    isIn = false;
    await seconds(30, one);
    isIn = true;
    for (const id of ['station', 'ferry']) harvestIntoAtlas({ roomId: id, name: id, dims: { cols: 2, rows: 2 }, doors: [] });
    await seconds(30, one);
    expect([each(), one.line.is.calls]).toEqual([[700, 700], []]);
    stand();
    await seconds(5, one);
    expect(each()).toEqual([640, 640]);
  });
  it('carries nothing on a timetable, or a ship that is on its way', async () => {
    both(hose());
    const [rules, leaves] = [vi.spyOn(ferryDoc, 'routeRulesTanksIn').mockReturnValue(true), vi.spyOn(ferryDoc, 'moduleUnderWayIn').mockReturnValue(false)];
    await seconds(20, one);
    rules.mockReturnValue(false);
    leaves.mockReturnValue(true);
    await seconds(REST_MS / 1000 + 20, one);
    expect(each()).toEqual([700, 700]);
    leaves.mockReturnValue(false);
    await seconds(REST_MS / 1000 + 5, one);
    expect(each()[0]).toBeLessThan(700);
    rules.mockRestore();
    leaves.mockRestore();
  });
  it('isn’t waited for where nobody answers, or this game has no pass', async () => {
    both(hose());
    one.line.is.mute = true;
    await seconds(40, one);
    expect([each(), one.line.is.wanted]).toEqual([[700, 700], []]);
    one.line.is.mute = false;
    await seconds(REST_MS / 1000, one);
    expect(each()[0]).toBeLessThan(700);
  });
  it('brings over later what went out as the line was cut', async () => {
    both(hose());
    one.line.is.cut = true;
    await seconds(3, one);
    expect(each()).toEqual([640, 640]);
    enter('ferry');
    settleCrates();
    expect(each()).toEqual([100, 100]);
  });
  it('loses nothing where the pack can’t be kept', async () => {
    both(hose());
    game.full = true;
    await seconds(30, one);
    expect([each(), beyond('ferry', 'oxygen')]).toEqual([[700, 700], 40]);
  });
});

describe('water and CO₂', () => {
  const fill = (id: string, water: number, co2: number): void => {
    enter(id);
    waterTankFor(id);
    if (water > 0) noteMelted('Zoe', water);
    co2Is(co2 * 1000);
    look(id);
  };
  const through = async (carries: Carries): Promise<void> => {
    build('ferry', { co2: 60_000 });
    fill('ferry', 0, 0);
    build('station', { engine: 9, co2: 60_000 });
    fill('station', 40, 40);
    stand();
    both(hose({ carries }));
    await seconds(4, one);
  };
  it('💧 goes from tank to tank', async () => {
    await through('water');
    expect([beyond('ferry', 'water'), A_STROKE.water]).toEqual([5, 5]);
    await seconds(EVERY_MS / 1000, one);
    expect(beyond('ferry', 'water')).toBe(10);
  });
  it('🌫️ so does CO₂', async () => {
    await through('carbondioxide');
    expect(beyond('ferry', 'carbondioxide')).toBe(5);
  });
  it('🪢 all go at once through one that carries all three, as far as there is room for each', async () => {
    await through('all');
    expect(['water', 'carbondioxide'].map((kind) => beyond('ferry', kind))).toEqual([5, 5]);
    await seconds(EVERY_MS / 1000, one);
    expect(['water', 'carbondioxide', 'hydrogen'].map((kind) => beyond('ferry', kind))).toEqual([10, 10, beyond('ferry', 'oxygen')]);
  });
  it('stay where the two are joined for good, and so does the fuel: a hose for all three pumps nothing there', async () => {
    await through('all');
    const fuel = beyond('ferry', 'hydrogen');
    stand(true);
    await seconds(60, one);
    expect(['water', 'carbondioxide', 'hydrogen'].map((kind) => beyond('ferry', kind))).toEqual([5, 5, fuel]);
  });
  it('stay where the two are joined for good, as it is the same there', async () => {
    await through('water');
    stand(true);
    await seconds(60, one);
    expect(beyond('ferry', 'water')).toBe(5);
  });
});

describe('several games', () => {
  it('leave it to one of them, and take over when that stops', async () => {
    both(hose());
    const other = newGame(bo, 0.9);
    // (Each has their own map of the station.)
    play(bo);
    stand();
    await seconds(12, one, other);
    // (As much as one alone.)
    expect(each()).toEqual([580, 580]);
    expect(other.line.is.calls).toEqual([]);
    await seconds(40, other);
    expect(each()[0]).toBeLessThan(580);
    expect(hoseRecordsIn(docOf('station')).map(({ id }) => id)).toEqual(['hose-1']);
  });
});
