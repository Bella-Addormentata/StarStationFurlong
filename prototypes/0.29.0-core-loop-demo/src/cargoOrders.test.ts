import { describe, expect, it } from 'vitest';
import { LOADS, LONGEST, LONGEST_CHOICES, UNLOADS, asCargoOrders, comesOff, isWanted, loadOf, longestOf, longestWords, ordersWords, unloadOf, withOrders } from './cargoOrders';
import type { CargoStop } from './cargoOrders';
import type { CrateLabel, Place } from './crates';

const label = (room?: string, came = false): CrateLabel => ({
  by: { key: 'ann', name: 'Ann' }, at: 1, opens: [],
  ...(room && { to: { station: `st-${room}`, room, name: room, at: 2 } }), ...(came && { came: { key: 'bo', name: 'Bo' } }),
});
const stop = (roomId: string, orders: Partial<CargoStop> = {}): CargoStop => ({ berth: { roomId }, ...orders });
const isIn = ({ berth }: CargoStop, { room }: Place): boolean => berth!.roomId === room;

describe('the orders of a stop', () => {
  it('are standard where a route says nothing, or something that this version does not know', () => {
    for (const none of [undefined, null, 7, {}, { unload: 'half', load: 'WAIT', longest: 'long' }]) {
      const orders = asCargoOrders(none);
      expect(orders).toEqual({});
      expect([unloadOf(orders), loadOf(orders), longestOf(orders)]).toEqual(['here', 'waiting', LONGEST]);
    }
  });

  it('keep what is not standard, and a longest wait only where the ferry waits', () => {
    expect(asCargoOrders({ unload: 'pass', load: 'full', longest: 600 })).toEqual({ unload: 'pass', load: 'full', longest: 600 });
    expect(asCargoOrders({ unload: 'here', load: 'none', longest: 600 })).toEqual({ load: 'none' });
    expect(asCargoOrders({ load: 'full', longest: LONGEST })).toEqual({ load: 'full' });
    expect(asCargoOrders({ load: 'full', longest: 1e12 }).longest).toBe(24 * 3600);
    expect(asCargoOrders({ load: 'full', longest: -5 }).longest).toBe(60);
  });

  it('take the place of those that a stop had', () => {
    const was = { ...stop('a', { unload: 'all', load: 'full', longest: 600 }), waitSecs: 60 };
    expect(withOrders(was, { load: 'none' })).toEqual({ berth: { roomId: 'a' }, waitSecs: 60, load: 'none' });
  });
});

describe('which crates that is', () => {
  it('sets down here what is sent here, or all of it, or nothing', () => {
    const off = (unload: CargoStop['unload'], one: CrateLabel): boolean => comesOff(one, stop('a', { unload }), isIn);
    expect(UNLOADS.map((unload) => off(unload, label('a')))).toEqual([true, true, true, false]);
    expect(UNLOADS.map((unload) => off(unload, label('b')))).toEqual([false, true, true, false]);
    expect(UNLOADS.map((unload) => off(unload, label()))).toEqual([false, true, true, false]);
  });

  it('takes along what is sent to one of the next stops, unless nothing is unloaded there', () => {
    expect(isWanted(label('c'), [stop('b'), stop('c')], isIn)).toBe(true);
    expect(isWanted(label('c'), [stop('b', { unload: 'all' })], isIn)).toBe(false);
    expect(isWanted(label('c'), [stop('b'), stop('c', { unload: 'none' })], isIn)).toBe(false);
  });

  it('takes one without an address along where one of the next stops unloads everything', () => {
    for (const one of [label(), label('a', true)]) {
      expect(isWanted(one, [stop('b'), stop('c')], isIn)).toBe(false);
      expect(isWanted(one, [stop('b'), stop('c', { unload: 'all' })], isIn)).toBe(true);
      expect(isWanted(one, [stop('b', { unload: 'pass' })], isIn)).toBe(true);
    }
  });
});

describe('in words', () => {
  it('says what is not standard', () => {
    expect(ordersWords({})).toBe('');
    expect(ordersWords({ unload: 'all', load: 'none' })).toBe('unload everything · leave empty');
    expect(ordersWords({ unload: 'pass', load: 'full' })).toBe('unload and pass on · wait until full, 1 h at most');
    expect(ordersWords({ unload: 'none' })).toBe('unload nothing');
    expect(LONGEST_CHOICES.map(longestWords)).toEqual(['10 min', '30 min', '1 h', '3 h', '12 h']);
    expect(LOADS).toHaveLength(4);
  });
});
