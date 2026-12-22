/**
 * 🎯 The gate the pilot picked (gatePick.ts), in the ship's own room. What an
 * arrival does with it is shipArrival.test.ts.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { readGatePick, writeGatePick, type GatePick } from './gatePick';
import { MAX_FLIGHT_AHEAD_MS, bindShipDoc } from './shipDoc';
import { portableStationId } from './stationDirectory';

const NOW = 1_800_000_000_000;
const pick = (over: Partial<GatePick> = {}): GatePick => ({
  station: 'high-orbit', roomId: 'high-gates', doorId: 'east', gate: 2, wall: 'x+', lateral: 1, at: NOW, ...over,
});

let doc: Y.Doc;
const stored = () => doc.getMap('ship').get('gatePick') as Record<string, unknown> | undefined;
beforeEach(() => {
  doc = new Y.Doc();
  bindShipDoc(doc);
});

describe('the pilot\'s pick', () => {
  it('is kept in the ship\'s room, for its own station alone', () => {
    expect(readGatePick('high-orbit', NOW)).toBeNull();
    expect(writeGatePick(pick())).toBe(true);
    expect(readGatePick('high-orbit', NOW)).toEqual(pick());
    expect(readGatePick('furlong-station', NOW)).toBeNull();
    // Another pick takes its place, and none is none.
    expect(writeGatePick(pick({ doorId: 'west', gate: 3 }))).toBe(true);
    expect(readGatePick('high-orbit', NOW)?.doorId).toBe('west');
    expect(writeGatePick(null)).toBe(true);
    expect(stored()).toBeUndefined();
    expect(writeGatePick(null)).toBe(true);
  });

  it('names its station as every game knows it, and never a pass to the gate', () => {
    writeGatePick({ ...pick(), address: 'ssf://room?seed=SECRET#room=high-gates' } as GatePick);
    expect(stored()?.station).toBe(portableStationId('high-orbit'));
    expect(JSON.stringify(stored())).not.toContain('SECRET');
  });

  it('is dropped once it is older than any flight', () => {
    writeGatePick(pick());
    expect(readGatePick('high-orbit', NOW + MAX_FLIGHT_AHEAD_MS)).not.toBeNull();
    expect(readGatePick('high-orbit', NOW + MAX_FLIGHT_AHEAD_MS + 1)).toBeNull();
    expect(readGatePick('high-orbit', NOW - MAX_FLIGHT_AHEAD_MS - 1)).toBeNull();
  });

  it('is nothing when the ship\'s room holds junk, and junk is not written', () => {
    for (const bad of [
      null, 'gate 2', [], {}, { ...pick(), roomId: '' }, { ...pick(), roomId: 'r'.repeat(129) }, { ...pick(), doorId: '' },
      { ...pick(), gate: 0 }, { ...pick(), gate: 1.5 }, { ...pick(), wall: 'up' }, { ...pick(), lateral: 99 }, { ...pick(), at: 'now' },
    ]) {
      doc.getMap('ship').set('gatePick', bad);
      expect(readGatePick('high-orbit', NOW), JSON.stringify(bad)).toBeNull();
      if (bad && !Array.isArray(bad) && typeof bad === 'object') expect(writeGatePick(bad as GatePick)).toBe(false);
    }
  });
});
