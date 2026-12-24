/**
 * ⚡ Which craps and roulette tables play their round to its end when the
 * power goes (casinoTableSession tableRoundOn): one with chips down, closed,
 * or with its result still on its way on this page.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';

vi.stubGlobal('window', { location: { search: '' }, addEventListener: () => undefined, removeEventListener: () => undefined });

const {
  bindCasinoDoc, writeCrapsTableState, writeMyBets, writeMyCrapsBets, writeMySeat, writeTableState,
} = await import('./casinoDoc');
const { casinoTablesFrame, tableRoundOn } = await import('./casinoTableSession');
const { FURNITURE } = await import('./furniture');
type CasinoTableVisualHandle = import('./casinoTable3d').CasinoTableVisualHandle;

const ME = 'player-a';

/** A table on whose pieces the spec says what moves. */
function drawn(game: 'craps' | 'roulette') {
  const moves = { wheel: false, dice: 'rest', paying: false };
  const does: Record<PropertyKey, unknown> = {
    game, halfX: 1, halfZ: 0.5,
    wheelSpinning: () => moves.wheel,
    wheelSpin: () => { moves.wheel = true; },
    diceState: () => moves.dice,
    payingMe: () => moves.paying,
  };
  const h = new Proxy(does, { get: (t, key) => (key in t ? t[key] : () => undefined) }) as unknown as CasinoTableVisualHandle;
  const id = `round-on-${game}`;
  const kind = game === 'craps' ? 'craps-table' as const : 'roulette-table' as const;
  if (!FURNITURE.some((i) => i.id === id)) FURNITURE.push({ id, kind, pos: { x: 0, z: 0 }, rot: 0, movable: true });
  /** Is a round on, once the page has drawn the table's state? */
  const on = (): boolean => {
    casinoTablesFrame(1 / 60, new Map([[id, h]]));
    return tableRoundOn(id, h);
  };
  return { id, moves, on };
}

beforeEach(() => {
  bindCasinoDoc(new Y.Doc());
});

describe('roulette', () => {
  const put = (id: string, phase: 'betting' | 'closing' | 'settled', result: number | null = null): void => writeTableState(id, {
    kind: 'roulette', phase, round: 4, result, resultAt: result === null ? 0 : Date.now(), payouts: null,
  });

  it('from the first chip down until the ball lies still', () => {
    const { id, moves, on } = drawn('roulette');
    expect(on()).toBe(false);
    put(id, 'betting');
    expect(on()).toBe(false);
    writeMySeat(id, ME, { stand: 0, angle: 0, at: Date.now() });
    writeMyBets(id, ME, 4, [{ type: 'red', amount: 5 }]);
    expect(on()).toBe(true);
    put(id, 'closing');
    expect(on()).toBe(true);
    put(id, 'settled', 7);
    expect(on()).toBe(true);
    expect(moves.wheel).toBe(true);
    moves.wheel = false;
    expect(on()).toBe(false);
  });
});

describe('craps', () => {
  const put = (id: string, phase: 'betting' | 'closing' | 'settled', dice: [number, number] | null = null): void => writeCrapsTableState(id, {
    kind: 'craps', phase, round: 3, point: null, dice, result: null, resultAt: dice ? Date.now() : 0, payouts: null,
  });

  it('from the first chip down until the dice lie still and the chips are paid', () => {
    const { id, moves, on } = drawn('craps');
    put(id, 'betting');
    expect(on()).toBe(false);
    writeMySeat(id, ME, { stand: 0, angle: 0, at: Date.now() });
    writeMyCrapsBets(id, ME, [{ type: 'pass', amount: 10 }]);
    expect(on()).toBe(true);
    put(id, 'closing');
    expect(on()).toBe(true);
    moves.dice = 'flying';
    put(id, 'settled', [3, 4]);
    expect(on()).toBe(true);
    moves.dice = 'rest';
    moves.paying = true;
    expect(on()).toBe(true);
    moves.paying = false;
    expect(on()).toBe(false);
  });
});
