// machineRackPanel.ts tests: what a rack for machines says, slot by slot, and which buttons it has
// for whom.

import { describe, expect, it } from 'vitest';
import type { Held } from './arms';
import { notDownWords } from './armsBar';
import { machineRackHtml, slotsName } from './machineRackPanel';
import type { MachineIn, MachineRackState } from './machineRackPanel';
import { BAYS, fitsFrom, placesFrom, placesOf } from './racks';

const FULL: MachineRackState = { page: 'slots', has: new Map(), free: () => [], held: null, why: null, quote: '', edits: true, onFloor: [], stays: null, station: '', refused: '' };
/** A rack with these in it, by the lowest slot. */
const rack = (has: Array<[number, string, string]>, over: Partial<MachineRackState> = {}): string => {
  const all = has.map(([no, id, kind]) => [no, { id, kind }] as [number, MachineIn]);
  const taken = new Set(all.flatMap(([no, { kind }]) => placesFrom(no, kind)));
  return machineRackHtml({ ...FULL, has: new Map(all), free: (kind) => BAYS.filter((no) => fitsFrom(no, kind) && !placesFrom(no, kind).some((one) => taken.has(one))), ...over });
};
const words = (html: string): string => html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
const buttons = (html: string): string[] => [...html.matchAll(/data-press="([^"]*)"/g)].map(([, what]) => what);
const jack = (load: Held): Held => ({ kind: 'pallet-jack', load });

describe('a rack for machines', () => {
  it('says what is in its slots from the top down, and which are free', () => {
    const html = rack([[0, 'a', 'air-scrubber'], [3, 'b', 'fuel-cell-small']], { station: '<i>AIR for 6 players</i>' });
    expect(words(html)).toBe('🗄️ MACHINE RACK A small machine takes one of its four slots, a medium one two, and a full-size one all of them.'
      + ' SLOT 4 SMALL FUEL CELL up to 5 kW MORE SLOT 3 free SLOTS 1 TO 2 AIR SCRUBBER carbon of 4 MORE ADD A MACHINE AIR for 6 players');
    expect(buttons(html)).toEqual(['of:b', 'of:a', 'page:add']);
    expect(words(rack([[0, 'a', 'electrolysis-full'], [4, 'b', 'fuel-cell-small']]))).toContain('them. ON TOP SMALL FUEL CELL up to 5 kW MORE SLOTS 1 TO 4 FULL-SIZE ELECTROLYSIS MACHINE oxygen for 8 MORE');
    expect(buttons(rack([[0, 'a', 'electrolysis-full']]))).toEqual(['of:a']);
  });

  it('is only to look at for who may not edit the room', () => {
    const html = rack([[0, 'a', 'air-scrubber']], { edits: false, stays: 'not yours' });
    expect([words(html).endsWith('Only who may edit this room puts machines in, or takes them out.'), buttons(html)]).toEqual([true, ['of:a']]);
    expect(buttons(rack([], { edits: false, page: 'add', onFloor: [{ id: 'c', kind: 'fuel-cell' }] }))).toEqual([]);
    expect(buttons(rack([[0, 'a', 'air-scrubber']], { edits: false, stays: 'not yours', page: { of: 'a' } }))).toEqual(['page:slots']);
  });

  it('takes what the player has with them, wherever that fits, with what the button said', () => {
    const small = rack([[0, 'a', 'fuel-cell']], { held: { kind: 'scrubber-small' }, quote: 'x' });
    expect([words(small).includes('✋ In your arms: a small air scrubber.'), buttons(small)]).toEqual([true, ['put:3:x', 'put:2:x', 'of:a', 'page:add']]);
    const medium = rack([[3, 'a', 'fuel-cell-small']], { held: jack({ kind: 'fuel-cell' }), quote: 'x' });
    expect([words(medium).includes('SLOT 3 free SLOT 2 free SLOT 1 free PUT IT IN SLOTS 1 TO 2'), buttons(medium)]).toEqual([true, ['of:a', 'put:0:x', 'page:add']]);
    const full = rack([[3, 'a', 'fuel-cell-small']], { held: jack({ kind: 'scrubber-full' }) });
    expect([words(full).includes('There is no room for that in this rack.'), buttons(full)]).toEqual([true, ['of:a', 'page:add']]);
    const why = rack([], { held: { kind: 'scrubber-small' }, why: 'not yours', edits: false });
    expect([words(why).includes(notDownWords('not yours')), buttons(why)]).toEqual([true, []]);
    // Anything else that they have is none of its business.
    expect(words(rack([], { held: { kind: 'parasol' } }))).not.toContain('In your arms');
  });

  it('offers a new one of each kind that there is room for, and those that stand about in the room', () => {
    const onFloor = [{ id: 'c', kind: 'fuel-cell' }, { id: 'd', kind: 'fuel-cell-full' }] as MachineIn[];
    const html = rack([[1, 'a', 'scrubber-small']], { page: 'add', onFloor });
    expect(buttons(html)).toEqual([
      'new:electrolysis-small:0', 'new:electrolysis-machine:2', 'new:scrubber-small:0', 'new:air-scrubber:2', 'new:fuel-cell-small:0', 'new:fuel-cell:2', 'move:2:c', 'page:slots']);
    expect(words(html)).toContain('🔋 FUEL CELL: POWER OF HYDROGEN SMALL 5 kW slot 1 MEDIUM 10 kW slots 3–4 FROM THE FLOOR OF THIS ROOM SLOTS 3 TO 4 FUEL CELL PUT IT IN BACK');
    expect(words(rack([], { page: 'add' }))).toContain('🫧 ELECTROLYSIS: OXYGEN SMALL for 2 slot 1 MEDIUM for 4 slots 1–2 FULL for 8 slots 1–4');
  });

  it('says what one of them does, and lets who may do that take it out, set it down or put it away', () => {
    const at = (kind: string, over: Partial<MachineRackState> = {}): string => rack([[0, 'a', kind]], { page: { of: 'a' }, ...over });
    expect(words(at('electrolysis-machine'))).toBe('🗄️ MACHINE RACK ELECTROLYSIS MACHINE · SLOTS 1 TO 2 Makes oxygen for 4 players, with a scrubber to go with it. It uses 500 W, and more for the players it is needed for. With power to spare it keeps hydrogen for fuel cells.'
      + ' MAKE FUEL OF ICE TAKE IT OUT SET IT ON THE FLOOR PUT IT AWAY BACK');
    expect(buttons(at('electrolysis-machine'))).toEqual(['go:a', 'take:a', 'down:a', 'away:a', 'page:slots']);
    expect(words(at('scrubber-full'))).toContain('Takes the carbon out of the air for 8 players, with an electrolysis machine to go with it. It uses 1,000 W,');
    expect(words(at('fuel-cell-small'))).toContain('Makes up to 5 kW out of the station’s hydrogen while power is short.');
    const big = at('scrubber-full', { stays: 'big' });
    expect([buttons(big), /too big|pallet jack/i.test(words(big))]).toEqual([['down:a', 'away:a', 'page:slots'], true]);
    // With that one gone it is about the rack again.
    expect(words(rack([], { page: { of: 'a' } }))).toContain('SLOT 4 free');
  });

  it('says why nothing came of a button', () => {
    expect(words(rack([], { refused: 'Somebody else was faster.' }))).toMatch(/Somebody else was faster\.$/);
  });

  it('names its slots', () => {
    expect([slotsName(3, 'fuel-cell-small'), slotsName(2, 'fuel-cell'), slotsName(0, 'fuel-cell-full'), slotsName(4, 'fuel-cell')]).toEqual(['SLOT 4', 'SLOTS 3 TO 4', 'SLOTS 1 TO 4', 'ON TOP']);
    expect(placesOf('fuel-cell-full')).toBe(4);
  });
});
