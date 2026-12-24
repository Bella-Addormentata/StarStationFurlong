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

import { CROWD_COUNTS_MS, SERVED_W, STRAIN_W, type AirNews } from './air';
import { airAndPowerAt } from './stationAir';
import type { AtlasDoor, AtlasEntry } from './stationAtlas';

const NOW = 1e12;
const DIMS = { cols: 2, rows: 2 };
const PAIR = { oxygen: 4, scrubs: 4 };
const to = (targetRoomId: string, farDoor: string, ship = false): AtlasDoor => ({ targetRoomId, targetSeed: '', farDoor, ...(ship && { transient: true }) }) as AtlasDoor;
/** A module that uses 6 kW and makes 16. */
const room = (roomId: string, air: Partial<AirNews> | null = null, doors: Record<string, AtlasDoor> = {}, power: object = {}): AtlasEntry => ({
  roomId, name: roomId, doors, lastSeen: NOW,
  power: { use: 6000, make: 16000, at: NOW, ...(air && { air: { oxygen: 0, scrubs: 0, extra: 0, ...air } }), ...power },
});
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
      expect(air).toEqual({ players, enoughFor: 2, builtIn: 2, oxygen: 0, scrubs: 0, lack: 0, takes: 0 });
      expect(power).toMatchObject({ use: 6000, make: 16000, short: 0 });
    }
  });

  it('five are three too many, and life support works harder for each of them', () => {
    const { air, power } = at(atlasOf(room('hub')), 'hub', 5);
    expect(air).toMatchObject({ enoughFor: 2, lack: 3, takes: 3 * STRAIN_W });
    expect(power).toMatchObject({ use: 6000 + 3 * STRAIN_W, short: 0 });
    // …until there is not enough for the rest.
    expect(at(atlasOf(room('hub')), 'hub', 2 + 6).power).toMatchObject({ use: 18_000, short: 2000 });
  });

  it('the two machines make it enough for four more, at less than half the power', () => {
    const atlas = atlasOf(room('hub', PAIR));
    expect(at(atlas, 'hub', 1).air).toEqual({ players: 1, enoughFor: 6, builtIn: 2, ...PAIR, lack: 0, takes: 0 });
    expect(at(atlas, 'hub', 6).air).toMatchObject({ enoughFor: 6, lack: 0, takes: 4 * SERVED_W });
    expect(at(atlas, 'hub', 6).power).toMatchObject({ use: 6000 + 4 * SERVED_W });
    expect(at(atlas, 'hub', 8).air).toMatchObject({ enoughFor: 6, lack: 2, takes: 4 * SERVED_W + 2 * STRAIN_W });
  });

  it('one of them without the other helps nobody', () => {
    for (const half of [{ oxygen: 8 }, { scrubs: 8 }]) {
      expect(at(atlasOf(room('hub', half)), 'hub', 1).air).toMatchObject({ enoughFor: 2, ...half });
      expect(at(atlasOf(room('hub', half)), 'hub', 4).air).toMatchObject({ enoughFor: 2, lack: 2, takes: 2 * STRAIN_W });
    }
  });

  it('goes by who is here now, not by what was told of it', () => {
    expect(at(atlasOf(room('hub', { extra: 5 })), 'hub', 2).air).toMatchObject({ lack: 0, takes: 0 });
  });

  it('is not known for a room the atlas lacks, nor for one that has said nothing of itself yet', () => {
    expect(at({}, 'hub', 3)).toEqual({ air: null, power: null });
    expect(at({}, 'constructor', 3)).toEqual({ air: null, power: null });
    expect(at(atlasOf({ roomId: 'hub', name: 'hub', doors: {}, lastSeen: NOW }), 'hub', 3)).toMatchObject({ air: null, power: { use: 0 } });
  });
});

describe('a station', () => {
  it('the machines serve every module, and what a module comes with stays its own', () => {
    expect(at(pair(null, PAIR), 'hub', 5).air).toMatchObject({ enoughFor: 6, lack: 0, takes: 3 * SERVED_W });
    expect(at(pair(null, null), 'hub', 4).air).toMatchObject({ enoughFor: 2, lack: 2 });
    // One machine in each will do.
    expect(at(pair({ oxygen: 4 }, { scrubs: 4 }), 'hub', 5).air).toMatchObject({ enoughFor: 6, lack: 0 });
  });

  it('two crowds share them, and every game finds the same', () => {
    const atlas = pair({ ...PAIR, extra: 3 }, { extra: 2 });
    const [hub, lab] = [at(atlas, 'hub', 5), at(atlas, 'lab', 4)];
    expect(hub.air).toMatchObject({ enoughFor: 4, lack: 1, takes: 2 * SERVED_W + STRAIN_W });
    expect(lab.air).toMatchObject({ enoughFor: 4, lack: 0, takes: 2 * SERVED_W });
    const use = 12_000 + 4 * SERVED_W + STRAIN_W;
    for (const { power } of [hub, lab]) expect(power).toMatchObject({ use });
  });

  it('a crowd next door is a strain on the power here too, for as long as that word counts', () => {
    const atlas = pair(null, { extra: 8 });
    expect(at(atlas, 'hub', 1).air).toMatchObject({ enoughFor: 2, lack: 0, takes: 0 });
    expect(at(atlas, 'hub', 1).power).toMatchObject({ use: 12_000 + 8 * STRAIN_W });
    expect(at(atlas, 'hub', 1, NOW + CROWD_COUNTS_MS).power).toMatchObject({ use: 12_000 });
    expect(at(pair(null, { extra: 8 }, { at: undefined }), 'hub', 1).power).toMatchObject({ use: 12_000 });
  });

  it('machines go on giving air however old the word on them is', () => {
    expect(at(pair(null, PAIR), 'hub', 5, NOW + 1e9).air).toMatchObject({ enoughFor: 6 });
  });
});

describe('over a dock', () => {
  const docked = (hub: Partial<AirNews> | null, ship: Partial<AirNews> | null, hubPower = {}) => atlasOf(
    room('hub', hub, { e: to('ship', 'w', true) }, hubPower), room('ship', ship, { w: to('hub', 'e', true) }),
  );

  it('a crowded ship gets what the station has to spare, its shore power switched off or not', () => {
    for (const power of [{}, { shoreOff: ['e'] }]) {
      expect(at(docked(PAIR, null, power), 'ship', 5).air).toMatchObject({ enoughFor: 5, lack: 0, takes: 3 * SERVED_W });
    }
    // Seen from the station there is as much less.
    expect(at(docked(PAIR, { extra: 3 }), 'hub', 1).air).toMatchObject({ enoughFor: 3, lack: 0 });
  });

  it('…and no more than that', () => {
    expect(at(docked({ ...PAIR, extra: 3 }, null), 'ship', 5).air).toMatchObject({ enoughFor: 3, lack: 2, takes: SERVED_W + 2 * STRAIN_W });
  });

  it('what the crowd on the ship takes is the ship\'s to find, and shore power helps', () => {
    const { power } = at(docked(null, null), 'ship', 2 + 6);
    expect(power).toMatchObject({ use: 6000 + 6 * STRAIN_W, make: 16_000, comes: 2000, short: 0 });
  });
});
