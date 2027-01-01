/**
 * 🫧 Air across a station, and what it takes of the power (stationAir.ts).
 */
import { describe, expect, it } from 'vitest';

const store = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => { store.set(k, v); },
  removeItem: (k: string) => { store.delete(k); },
};

import { PLAYERS_COUNT_MS, SERVED_W, STRAIN_W, type AirNews } from './air';
import { airAndPowerAt } from './stationAir';
import type { AtlasDoor, AtlasEntry } from './stationAtlas';

const NOW = 1e12;
const DIMS = { cols: 2, rows: 2 };
const PAIR = { oxygen: 4, scrubs: 4 };
const to = (targetRoomId: string, farDoor: string, ship = false): AtlasDoor => ({ targetRoomId, targetSeed: '', farDoor, ...(ship && { transient: true }) }) as AtlasDoor;
/** A standard module that uses 6 kW and makes 16. */
const room = (roomId: string, air: Partial<AirNews> | null = null, doors: Record<string, AtlasDoor> = {}, power: object = {}): AtlasEntry => ({
  roomId, name: roomId, doors, lastSeen: NOW, dims: DIMS,
  power: { use: 6000, make: 16000, at: NOW, ...(air && { air: { builtIn: 2, oxygen: 0, scrubs: 0, plants: 0, players: 0, ...air } }), ...power },
});
/** …that nobody has been in yet. */
const unheard = (entry: AtlasEntry): AtlasEntry => ({ ...entry, power: undefined });
const atlasOf = (...rooms: AtlasEntry[]): Record<string, AtlasEntry> => Object.fromEntries(rooms.map((r) => [r.roomId, r]));
const at = (atlas: Record<string, AtlasEntry>, roomId: string, players: number, now = NOW) => airAndPowerAt(atlas, roomId, DIMS, players, now);

/** Two modules joined for good. */
const pair = (hub: Partial<AirNews> | null, lab: Partial<AirNews> | null, labPower = {}) => atlasOf(
  room('hub', hub, { n: to('lab', 's') }), room('lab', lab, { s: to('hub', 'n') }, labPower),
);

describe('a module by itself', () => {
  it('has air for two, and one or two take nothing more for it', () => {
    for (const players of [1, 2]) {
      const { air, power } = at(atlasOf(room('hub')), 'hub', players);
      expect(air).toEqual({ players, here: players, modules: 1, enoughFor: 2, builtIn: 2, plants: 0, machines: 0, lack: 0, scarcer: null, takes: 0, takesHere: 0 });
      expect(power).toMatchObject({ use: 6000, make: 16000, short: 0 });
    }
  });

  it('five are three too many, and life support works harder for each of them', () => {
    const { air, power } = at(atlasOf(room('hub')), 'hub', 5);
    expect(air).toMatchObject({ enoughFor: 2, lack: 3, takes: 3 * STRAIN_W, takesHere: 3 * STRAIN_W });
    expect(power).toMatchObject({ use: 6000 + 3 * STRAIN_W, short: 0 });
    // …until there is not enough for the rest.
    expect(at(atlasOf(room('hub')), 'hub', 2 + 6).power).toMatchObject({ use: 18_000, short: 2000 });
  });

  it('a fuel cell makes the power a crowd takes, of what is in the tank by then', () => {
    const hub = room('hub', { players: 8 }, {}, { fuelCells: 10_000, split: 0, tank: 10_000 });
    hub.hydrogen = { held: 5000, hold: 10_000, rate: 2000, at: NOW };
    const { power } = at(atlasOf(hub), 'hub', 2 + 6, NOW + 3_600_000);
    expect(power).toMatchObject({ use: 18_000, short: 0, hydrogen: { held: 7000, gives: 2000 } });
  });

  it('the two machines make it enough for four more, at less than half the power', () => {
    const atlas = atlasOf(room('hub', PAIR));
    expect(at(atlas, 'hub', 1).air).toMatchObject({ enoughFor: 6, builtIn: 2, machines: 4, lack: 0, takes: 0 });
    expect(at(atlas, 'hub', 6).air).toMatchObject({ enoughFor: 6, lack: 0, takes: 4 * SERVED_W });
    expect(at(atlas, 'hub', 6).power).toMatchObject({ use: 6000 + 4 * SERVED_W });
    expect(at(atlas, 'hub', 8).air).toMatchObject({ enoughFor: 6, lack: 2, scarcer: null, takes: 4 * SERVED_W + 2 * STRAIN_W });
  });

  it('one of them without the other helps nobody, and it is known which is missing', () => {
    for (const [half, scarcer] of [[{ oxygen: 8 }, 'scrubs'], [{ scrubs: 8 }, 'oxygen']] as const) {
      expect(at(atlasOf(room('hub', half)), 'hub', 1).air).toMatchObject({ enoughFor: 2, machines: 0, scarcer });
      expect(at(atlasOf(room('hub', half)), 'hub', 4).air).toMatchObject({ enoughFor: 2, lack: 2, scarcer, takes: 2 * STRAIN_W });
    }
  });

  it('plants make air for more without taking any power for it, and the machines come after them', () => {
    const plants = { oxygen: 2, scrubs: 2, plants: 2 };
    expect(at(atlasOf(room('hub', plants)), 'hub', 4).air).toMatchObject({ enoughFor: 4, builtIn: 2, plants: 2, machines: 0, lack: 0, takes: 0 });
    expect(at(atlasOf(room('hub', plants)), 'hub', 5).air).toMatchObject({ lack: 1, takes: STRAIN_W });
    const both = { oxygen: 6, scrubs: 6, plants: 2 };
    expect(at(atlasOf(room('hub', both)), 'hub', 5).air).toMatchObject({ enoughFor: 8, plants: 2, machines: 4, takes: SERVED_W });
    // A scrubber alone is still short of its other half.
    expect(at(atlasOf(room('hub', { oxygen: 1, scrubs: 5, plants: 1 })), 'hub', 1).air).toMatchObject({ enoughFor: 3, plants: 1, machines: 0, scarcer: 'oxygen' });
    // Those of all the modules count.
    expect(at(pair(plants, plants), 'hub', 8).air).toMatchObject({ enoughFor: 8, builtIn: 4, plants: 4, takes: 0 });
  });

  it('goes by its size and who is here now, not by what was told of it', () => {
    expect(at(atlasOf(room('hub', { players: 5 })), 'hub', 2).air).toMatchObject({ players: 2, lack: 0, takes: 0 });
    expect(airAndPowerAt(atlasOf(room('hub')), 'hub', { cols: 3, rows: 3 }, 4, NOW).air).toMatchObject({ enoughFor: 4, builtIn: 4, lack: 0 });
  });

  it('is not known for a room the atlas lacks, nor for one that has said nothing of itself yet', () => {
    expect(at({}, 'hub', 3)).toEqual({ air: null, power: null });
    expect(at({}, 'constructor', 3)).toEqual({ air: null, power: null });
    expect(at(atlasOf(unheard(room('hub'))), 'hub', 3)).toMatchObject({ air: null, power: { use: 0 } });
  });
});

describe('a station', () => {
  it('its modules share what they come with, also one nobody has been in for long', () => {
    expect(at(pair(null, null), 'hub', 4).air).toMatchObject({ players: 4, here: 4, modules: 2, enoughFor: 4, builtIn: 4, lack: 0, takes: 0 });
    const atlas = pair(null, null);
    atlas.lab = unheard(atlas.lab);
    expect(at(atlas, 'hub', 4).air).toMatchObject({ enoughFor: 4, lack: 0 });
    atlas.lab.dims = { cols: 2, rows: 5 };
    expect(at(atlas, 'hub', 4).air).toMatchObject({ enoughFor: 7, builtIn: 7 });
    delete atlas.lab.dims;
    expect(at(atlas, 'hub', 4).air).toMatchObject({ enoughFor: 4, builtIn: 4 });
  });

  it('what a module says of itself goes over the size the station had it at', () => {
    // (Made longer since, with its new size not heard of yet.)
    expect(at(pair(null, { builtIn: 5 }), 'hub', 4).air).toMatchObject({ enoughFor: 7, builtIn: 7 });
  });

  it('it is for the players in all of them together', () => {
    expect(at(pair(null, { players: 2 }), 'hub', 2).air).toMatchObject({ players: 4, here: 2, enoughFor: 4, lack: 0 });
    expect(at(pair(null, { players: 3 }), 'hub', 2).air).toMatchObject({ players: 5, here: 2, enoughFor: 4, lack: 1, takes: STRAIN_W });
  });

  it('and so are the machines, one in each module too', () => {
    expect(at(pair(null, PAIR), 'hub', 7).air).toMatchObject({ enoughFor: 8, lack: 0, takes: 3 * SERVED_W });
    expect(at(pair({ oxygen: 4 }, { scrubs: 4 }), 'hub', 7).air).toMatchObject({ enoughFor: 8, machines: 4, lack: 0 });
  });

  it('every game finds the same, and what a crowd takes falls on the fullest module', () => {
    const atlas = pair({ ...PAIR, players: 5 }, { players: 4 });
    const [hub, lab] = [at(atlas, 'hub', 5), at(atlas, 'lab', 4)];
    const takes = 4 * SERVED_W + STRAIN_W;
    expect(hub.air).toMatchObject({ players: 9, enoughFor: 8, lack: 1, takes, takesHere: takes });
    expect(lab.air).toEqual({ ...hub.air, here: 4, takesHere: 0 });
    for (const { power } of [hub, lab]) expect(power).toMatchObject({ use: 12_000 + takes });
  });

  it('a crowd next door counts for as long as the word on it does', () => {
    const atlas = pair(null, { players: 9 });
    expect(at(atlas, 'hub', 1).air).toMatchObject({ players: 10, enoughFor: 4, lack: 6, takesHere: 0 });
    expect(at(atlas, 'hub', 1).power).toMatchObject({ use: 12_000 + 6 * STRAIN_W });
    expect(at(atlas, 'hub', 1, NOW + PLAYERS_COUNT_MS).air).toMatchObject({ players: 1, lack: 0, takes: 0 });
    expect(at(pair(null, { players: 9 }, { at: undefined }), 'hub', 1).power).toMatchObject({ use: 12_000 });
  });

  it('machines go on giving air however old the word on them is', () => {
    expect(at(pair(null, PAIR), 'hub', 5, NOW + 1e9).air).toMatchObject({ enoughFor: 8 });
  });
});

describe('over a dock', () => {
  const docked = (hub: Partial<AirNews> | null, ship: Partial<AirNews> | null, hubPower = {}) => atlasOf(
    room('hub', hub, { e: to('ship', 'w', true) }, hubPower), room('ship', ship, { w: to('hub', 'e', true) }),
  );

  it('a crowded ship gets what the station has to spare, its shore power switched off or not', () => {
    for (const power of [{}, { shoreOff: ['e'] }]) {
      expect(at(docked(PAIR, null, power), 'ship', 5).air).toMatchObject({ modules: 1, enoughFor: 8, builtIn: 2, plants: 0, machines: 0, lack: 0, takes: 3 * SERVED_W });
    }
    // Seen from the station there is as much less.
    expect(at(docked(PAIR, { players: 5 }), 'hub', 1).air).toMatchObject({ players: 1, enoughFor: 3, lack: 0 });
  });

  it('…and no more than that: whoever has the air uses it first', () => {
    const atlas = docked({ ...PAIR, players: 5 }, { players: 5 });
    expect(at(atlas, 'ship', 5).air).toMatchObject({ enoughFor: 3, lack: 2, takes: SERVED_W + 2 * STRAIN_W });
    expect(at(atlas, 'hub', 5).air).toMatchObject({ enoughFor: 5, lack: 0, takes: 3 * SERVED_W });
  });

  it('one machine on each side makes a pair, also with both sides crowded', () => {
    const atlas = docked({ oxygen: 4, players: 6 }, { scrubs: 4, players: 6 });
    const [hub, ship] = [at(atlas, 'hub', 6).air!, at(atlas, 'ship', 6).air!];
    expect(hub.lack + ship.lack).toBe(4);
    expect(hub.enoughFor + ship.enoughFor).toBe(8);
    expect(hub.scarcer).toBeNull();
  });

  it('what is missing is told of both sides together', () => {
    // The ship has a scrubber, and the station makes oxygen enough for twice as many.
    const atlas = docked({ oxygen: 8 }, { scrubs: 4, players: 9 });
    expect(at(atlas, 'ship', 9).air).toMatchObject({ enoughFor: 8, lack: 1, scarcer: 'scrubs' });
    expect(at(atlas, 'ship', 8).air).toMatchObject({ enoughFor: 8, lack: 0 });
  });

  it('two ships at one station have it from each other too, and one that has left gets nothing', () => {
    const atlas = atlasOf(
      room('hub', { players: 2 }, { e: to('ship', 'w', true), n: to('tug', 's', true) }),
      room('ship', null, { w: to('hub', 'e', true) }), room('tug', PAIR, { s: to('hub', 'n', true) }),
    );
    expect(at(atlas, 'ship', 8).air).toMatchObject({ enoughFor: 8, lack: 0 });
    atlas.ship.doors = {};
    expect(at(atlas, 'ship', 8).air).toMatchObject({ enoughFor: 2, lack: 6 });
  });

  it('what the crowd on the ship takes is the ship\'s to find, and shore power helps', () => {
    const { power } = at(docked({ players: 2 }, null), 'ship', 2 + 6);
    expect(power).toMatchObject({ use: 6000 + 6 * STRAIN_W, make: 16_000, comes: 2000, short: 0 });
  });
});

describe('🌫️ the CO₂ of a station or a ship', () => {
  const HOUR = 3_600_000;
  const TANK = { co2Tank: 48_000 };
  const word = (held: number, rate = 0, hold = 48_000, time = NOW) => ({ held, hold, rate, at: time });
  const withWord = (entry: AtlasEntry, co2: unknown): AtlasEntry => ({ ...entry, co2 }) as AtlasEntry;

  it('is no matter where there is no tank for it', () => {
    expect(at(atlasOf(room('hub', PAIR)), 'hub', 3).air).not.toHaveProperty('co2');
  });

  it('goes into the tank as fast as the players aboard breathe it out, as far as there are scrubbers', () => {
    const atlas = atlasOf(room('hub', { scrubs: 4 }, {}, TANK));
    expect(at(atlas, 'hub', 3).air!.co2).toEqual({ rooms: ['hub'], tanks: [{ roomId: 'hub', hold: 48_000 }], held: 0, hold: 48_000, scrubs: 4, rate: 3000 });
    expect(at(atlas, 'hub', 9).air!.co2).toMatchObject({ scrubs: 4, rate: 4000 });
    // What the module comes with, and plants, put none in.
    expect(at(atlasOf(room('hub', { builtIn: 2, plants: 3, scrubs: 3, oxygen: 3 }, {}, TANK)), 'hub', 2).air!.co2).toMatchObject({ scrubs: 0, rate: 0 });
  });

  it('…and no more of it once the tank is full', () => {
    const hub = withWord(room('hub', { scrubs: 4 }, {}, TANK), word(47_990, 3000));
    expect(at(atlasOf(hub), 'hub', 3).air!.co2).toMatchObject({ held: 47_990, rate: 3000 });
    expect(at(atlasOf(hub), 'hub', 3, NOW + 60_000).air!.co2).toMatchObject({ held: 48_000, rate: 0 });
  });

  it('is that of all its modules together, wherever the scrubber stands and the players are', () => {
    const atlas = atlasOf(
      room('hub', { scrubs: 8, players: 2 }, { n: to('lab', 's'), e: to('ship', 'w', true) }),
      withWord(room('lab', { players: 3 }, { s: to('hub', 'n') }, TANK), word(6000)),
      withWord(room('ship', { players: 5, scrubs: 4 }, { w: to('hub', 'e', true) }, { co2Tank: 6000 }), word(1000, 0, 6000)),
    );
    for (const [roomId, here] of [['hub', 2], ['lab', 3]] as const) {
      expect(at(atlas, roomId, here).air!.co2).toMatchObject({ held: 6000, hold: 48_000, scrubs: 8, rate: 5000, tanks: [{ roomId: 'lab' }] });
    }
    // A docked ship has its own.
    expect(at(atlas, 'ship', 5).air!.co2).toMatchObject({ held: 1000, hold: 6000, scrubs: 4, rate: 4000, tanks: [{ roomId: 'ship' }] });
  });

  it('has nothing left of a tank that was taken off, and that is told', () => {
    const off = withWord(room('hub', { scrubs: 4 }), word(9000, 1000));
    expect(at(atlasOf(off), 'hub', 1).air!.co2).toEqual({ rooms: ['hub'], tanks: [{ roomId: 'hub', hold: 0, word: word(9000, 1000) }], held: 0, hold: 0, scrubs: 4, rate: 0 });
    expect(at(atlasOf(withWord(off, word(0, 0, 0))), 'hub', 1).air).not.toHaveProperty('co2');
    // (Of a module that has said nothing of itself nothing is known.)
    expect(at(atlasOf(room('hub', null, { n: to('lab', 's') }), withWord(unheard(room('lab', null, { s: to('hub', 'n') })), word(9000))), 'hub', 1).air).not.toHaveProperty('co2');
  });

  it('is not held up by a word that makes no sense', () => {
    const odd = withWord(room('hub', { plants: 1 }, {}, TANK), word(9000));
    expect(at(atlasOf(odd), 'hub', 2).air!.co2).toMatchObject({ held: 9000, scrubs: 0, rate: 0 });
    for (const co2 of ['full', { ...word(1), held: -5 }, null]) {
      expect(at(atlasOf(withWord(room('hub', {}, {}, TANK), co2)), 'hub', 1, NOW + HOUR).air!.co2).toMatchObject({ held: 0, hold: 48_000 });
    }
  });
});
