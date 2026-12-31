/** 📡 The rooms that build a module near whoever is outside in a space suit (siteRooms.ts). */
import { beforeEach, expect, it, vi } from 'vitest';
import * as Y from 'yjs';

const atlas = vi.hoisted(() => ({ poses: [] as unknown[], all: {} as Record<string, unknown> }));
vi.mock('./stationAtlas', async (real) => ({ ...await real<object>(), atlasLayout: () => atlas.poses, readAtlas: () => atlas.all }));

import { bindDoorLayoutDoc, writeDoorLayout } from './doorLayoutDoc';
import { MAX_GATE_ROOMS, type GateLink, type GateRoom } from './gateLink';
import { sitesIn } from './handFitHere';
import { bindModuleBuildDoc, startModuleBuild } from './moduleBuildDoc';
import { buildSteps } from './moduleSize';
import { installSiteLine, roomsToCall, siteRooms } from './siteRooms';
import type { AtlasPose } from './stationAtlas';

const pose = (roomId: string, x: number, z = 0, over: Partial<AtlasPose> = {}): AtlasPose =>
  ({ roomId, name: roomId.toUpperCase(), x, z, rotY: 0, dims: { cols: 1, rows: 1 }, hops: 1, seed: `ssf://${roomId}`, ...over }) as AtlasPose;
const ids = (rooms: readonly GateRoom[]): string[] => rooms.map(({ roomId }) => roomId);
const HATCH = { x: 0, z: 3 };

/** A line that has some rooms on it. */
function lineTo(docs: Record<string, Y.Doc>) {
  const wanted: string[][] = [];
  const link = {
    wake: vi.fn(), want: (rooms: readonly GateRoom[]) => void wanted.push(ids(rooms)), doc: (id: string) => docs[id] ?? null,
    write: vi.fn(async (id: string, change: (doc: Y.Doc) => boolean) => change(docs[id])),
  };
  installSiteLine({ link: link as unknown as GateLink, pass: () => undefined });
  return { link, wanted };
}
function builder(id: string): Y.Doc {
  const doc = new Y.Doc();
  bindDoorLayoutDoc(doc);
  writeDoorLayout({ id: 'd:0000000a', wall: 'y-', lateral: 1, size: 'large', enabled: true });
  bindModuleBuildDoc(doc, id);
  expect(startModuleBuild({
    kind: 'new', roomId: 'module-new', name: 'Lab', dims: { cols: 1, rows: 1 }, doorId: 'd:0000000a', steps: buildSteps({ cols: 1, rows: 1 }),
    pairing: { paired: true, connectedRoomAddress: 'ssf://room#room=module-new', farDoor: 'd:1', farWall: 'x-', farLateral: 0 },
  }, 1000)).toBeNull();
  return doc;
}

beforeEach(() => {
  atlas.poses = [];
  atlas.all = {};
  installSiteLine(null);
});

it('calls those that build something first, then the nearest, and none that is far off or that there is no pass for', () => {
  const poses = [pose('next', 8), pose('two', 16, 0, { hops: 2 }), pose('three', 24, 0, { hops: 3 }), pose('far', 90, 0, { hops: 9 }), pose('shut', 8, 8, { seed: '' })];
  const call = (builds: string[]) => ids(roomsToCall(poses, HATCH, (id) => builds.includes(id), ({ seed }) => seed || undefined));
  expect(call([])).toEqual(['next', 'two', 'three']);
  expect(call(['three', 'far', 'shut'])).toEqual(['three', 'next', 'two']);
  const many = Array.from({ length: 9 }, (_, i) => pose(`m${i}`, i));
  expect(roomsToCall(many, HATCH, () => false, ({ seed }) => seed)).toHaveLength(MAX_GATE_ROOMS);
});

it('🏗️ has the build of a room next door, where that is and what door it hangs on, and hangs up in the end', () => {
  const next = builder('next');
  const { link, wanted } = lineTo({ next });
  bindModuleBuildDoc(new Y.Doc(), 'lock');
  atlas.poses = [pose('next', -9.2, 0, { rotY: Math.PI }), pose('quiet', 9)];
  atlas.all = { next: { name: 'NEXT', builds: [{ kind: 'new' }] } };
  const rooms = siteRooms('lock', HATCH);
  expect([link.wake.mock.calls.length, wanted]).toEqual([1, [['next', 'quiet']]]);
  // (The other doesn't answer yet.)
  const [here, there, ...more] = rooms.now();
  expect([here.room, here.tell, there.room, there.name, more]).toEqual(['lock', undefined, 'next', 'NEXT', []]);
  const [build] = sitesIn(there.doc);
  expect(there.door(build.record.doorId)).toEqual({ wall: 'y-', lateral: 1, half: { halfX: 3, halfZ: 3 } });
  expect(there.door('d:00000bad')).toBeNull();
  expect(there.at).toMatchObject({ x: -9.2, rotY: Math.PI });
  // What was fitted there before is told once, however often one looks.
  rooms.now();
  expect(link.write).toHaveBeenCalledTimes(1);
  there.tell!((doc) => void doc.getMap('moduleBuild').set('x', 1));
  expect(next.getMap('moduleBuild').get('x')).toBe(1);
  rooms.close();
  expect(wanted.at(-1)).toEqual([]);
});

it('🪢 has a room on the line that a hose goes to, however far off that is', () => {
  const { wanted } = lineTo({});
  bindModuleBuildDoc(new Y.Doc(), 'lock');
  atlas.poses = [...Array.from({ length: 5 }, (_, i) => pose(`m${i}`, 5 + i)), pose('far', 90)];
  const rooms = siteRooms('lock', HATCH);
  rooms.call(['lock', 'far']);
  rooms.call(['far']);
  rooms.call(['m4']);
  expect(wanted).toEqual([['m0', 'm1', 'm2', 'm3'], ['far', 'm0', 'm1', 'm2'], ['m4', 'far', 'm0', 'm1']]);
});

it('without a line there is the own room alone', () => {
  bindModuleBuildDoc(new Y.Doc(), 'lock');
  atlas.poses = [pose('next', 8)];
  const rooms = siteRooms('lock', HATCH);
  expect(rooms.now().map(({ room }) => room)).toEqual(['lock']);
  expect(() => rooms.close()).not.toThrow();
});
