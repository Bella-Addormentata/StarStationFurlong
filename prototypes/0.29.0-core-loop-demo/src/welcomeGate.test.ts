/**
 * 🚏 The gate that the official station gets (welcomeGate.ts): at which door, only once, and only
 * where it has none.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import type { DoorWall } from './doorLayoutDoc';
import { autoFerryGatesIn, dockPortsIn, gateAccessIn, takesGuestsIn } from './doorPolicy';
import { buildDoorPairing } from './doorsDoc';
import { bindModuleBuildDoc, startModuleBuild } from './moduleBuildDoc';
import { buildSteps } from './moduleSize';
import { giveWelcomeGate } from './welcomeGate';

const everywhere = (): boolean => true;
const seedOf = (roomId: string): string => btoa(JSON.stringify({ roomId }));

let doc: Y.Doc;
const door = (id: string, wall: DoorWall): void => { doc.getMap('doorLayout').set(id, { id, wall, lateral: 0, placed: true }); };
const join = (id: string): void => { doc.getMap('doors').set(id, buildDoorPairing(seedOf('module-1d4f29'), {})); };
const policy = (id: string, over: Record<string, unknown>): void => { doc.getMap('doorPolicy').set(id, { passage: 'public', construction: 'owner', ...over }); };
const gates = (): string[] => dockPortsIn(doc).map(({ doorId }) => doorId);

/** SSF-WELCOME as the game ships it: four doors, and the station behind the north one. */
beforeEach(() => {
  doc = new Y.Doc();
  door('north', 'y-');
  door('east', 'x+');
  door('south', 'y+');
  door('west', 'x-');
  join('north');
});

describe('the gate of the welcome center', () => {
  it('is across from the way to the station, open to every ship, and ferries stop there', () => {
    expect(giveWelcomeGate(doc, everywhere)).toBe(true);
    expect(gates()).toEqual(['south']);
    expect(autoFerryGatesIn(doc)?.map(({ doorId }) => doorId)).toEqual(['south']);
    expect(gateAccessIn(doc, 'south').access).toBe('open');
    expect(takesGuestsIn(doc, 'south')).toBe(true);
  });

  it('is fitted once, and stays off once its owner takes it off', () => {
    giveWelcomeGate(doc, everywhere);
    expect(giveWelcomeGate(doc, everywhere)).toBe(false);
    expect(gates()).toEqual(['south']);
    policy('south', {});
    expect(giveWelcomeGate(doc, everywhere)).toBe(false);
    expect(gates()).toEqual([]);
  });

  it('is not needed where there is one, not even once that is gone', () => {
    policy('west', { adapter: true, gate: 4 });
    expect(giveWelcomeGate(doc, everywhere)).toBe(false);
    expect(gates()).toEqual(['west']);
    expect(autoFerryGatesIn(doc)).toEqual([]);
    policy('west', {});
    expect(giveWelcomeGate(doc, everywhere)).toBe(false);
    expect(gates()).toEqual([]);
  });

  it('takes a door that leads nowhere, that is for everybody, and where a ship has space', () => {
    join('south');
    policy('east', { passage: 'owner' });
    expect(giveWelcomeGate(doc, (id) => id !== 'west')).toBe(false);
    expect(gates()).toEqual([]);
    // Another time there is one.
    expect(giveWelcomeGate(doc, everywhere)).toBe(true);
    expect(gates()).toEqual(['west']);
  });

  it('leaves a door alone that robots are building at', () => {
    bindModuleBuildDoc(doc);
    startModuleBuild({ kind: 'new', roomId: 'module-hall', name: 'Hall', dims: { cols: 2, rows: 2 }, doorId: 'south', pairing: buildDoorPairing(seedOf('module-hall'), {}), steps: buildSteps() });
    giveWelcomeGate(doc, everywhere);
    expect(gates()).toEqual(['east']);
  });

  it('knows the four doors of a module from before they could be moved', () => {
    doc = new Y.Doc();
    join('north');
    expect(giveWelcomeGate(doc, everywhere)).toBe(true);
    expect(gates()).toEqual(['south']);
  });

  it('is fitted by its owner\'s game only', () => {
    const main = readFileSync(fileURLToPath(new URL('./main.ts', import.meta.url)), 'utf8');
    expect(main.match(/giveWelcomeGate\(/g)).toHaveLength(1);
    expect(main).toContain('if (roomId === DEFAULT_STATION.welcomeRoomId && isLocalHelmCommander()) {\n    giveWelcomeGate(sync.doc,');
  });
});
