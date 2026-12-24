/**
 * 🌱 What the panel of a plant rack says (plantRackPanel.ts).
 */
import { describe, expect, it } from 'vitest';
import { rackPanelHtml, type RackState } from './plantRackPanel';
import type { Sown } from './plants';

const HOUR = 3_600_000;
const now = 1e12;
const since = (tomatoes: number, basil: number, lettuce: number): Sown => ({ tomatoes: now - tomatoes * HOUR, basil: now - basil * HOUR, lettuce: now - lettuce * HOUR });
const rack = (over: Partial<RackState> = {}): RackState => ({ wants: 0, sown: since(5, 5, 5), ice: 0, refused: '', ...over });
const words = (over: Partial<RackState> = {}): string => rackPanelHtml(rack(over), now).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
const buttons = (over: Partial<RackState> = {}): string[] => [...rackPanelHtml(rack(over), now).matchAll(/data-press="([^"]*)"/g)].map(([, what]) => what);
const LIGHTS = 'Its lights take 1.5 kW, also while the station is short of power. The plants grow while you are away, they never die, and what is picked grows again.';

it('dry, it says where the ice is, and with some in the pack it has a button', () => {
  const dry = { wants: 1, sown: {} };
  expect(words(dry)).toBe(`🌱 PLANT RACK With water its plants make air for 1 more player. It is dry. One ice is all it takes: the water goes round and round. Ice is dug at the Silent Ring. Bring it here in your pack. ${LIGHTS}`);
  expect(words({ ...dry, ice: 7 })).toContain('round and round. PUT IN 1 ICE Its lights');
  expect([buttons({ ...dry, ice: 7 }), buttons(dry)]).toEqual([[''], []]);
  expect(words({ ...dry, ice: 7, refused: 'Not now.' })).toContain('PUT IN 1 ICE Not now.');
});

it('with older ones still dry, all they lack comes first', () => {
  expect(words({ wants: 3, sown: {}, ice: 2 })).toContain('It takes 3 ice, as the racks put in before it get theirs first: the water goes round and round. PUT IN 2 ICE');
});

it('with water, it says how far each shelf is, and what is ripe can be picked', () => {
  expect(words()).toBe(`🌱 PLANT RACK Its plants make air for 1 more player. TOMATOES ripe in 19 h BASIL ripe in 5 h LETTUCE ripe PICK AND EAT THE LETTUCE ${LIGHTS}`);
  expect(rackPanelHtml(rack(), now)).toMatch(/width:20\.8%.*width:50\.0%.*width:100\.0%/s);
  expect(buttons()).toEqual(['pick:lettuce']);
  expect(buttons({ sown: since(90, 90, 90) })).toEqual(['pick:tomatoes', 'pick:basil', 'pick:lettuce']);
  expect(words({ refused: 'Not now.' })).toContain('PICK AND EAT THE LETTUCE Not now. Its lights');
  // (Just in: nobody has noted yet that they are sown.)
  expect(words({ sown: {} })).toBe(`🌱 PLANT RACK Its plants make air for 1 more player. ${LIGHTS}`);
});

describe('CO₂', () => {
  it('is given out of the tanks outside, as much as makes the next ones ripe', () => {
    expect(words({ co2: 12 })).toContain('There are 12 CO₂ in the tanks outside. Each puts all that still grows here an hour ahead. GIVE 5 CO₂: BASIL IS RIPE Its lights');
    expect(buttons({ co2: 12 })).toEqual(['pick:lettuce', 'co2']);
    expect(words({ co2: 20, sown: since(6, 10, 4) })).toContain('GIVE 18 CO₂: TOMATOES ARE RIPE');
    expect(words({ co2: 20, sown: since(6, 7, 1) })).toContain('GIVE 3 CO₂: BASIL AND LETTUCE ARE RIPE');
  });

  it('or as much as there is', () => {
    expect(words({ co2: 3 })).toContain('GIVE 3 CO₂: 3 HOURS AHEAD');
    expect(words({ co2: 1 })).toContain('There is 1 CO₂ in the tanks outside. Each puts all that still grows here an hour ahead. GIVE 1 CO₂: AN HOUR AHEAD');
  });

  it('without any, it says where it comes from', () => {
    expect(words({ co2: 0 })).toContain('There is no CO₂ in the tanks outside. An air scrubber fills them with what the players on the station breathe out.');
    expect(words({ co2: null })).toContain('With a CO₂ tank outside they can grow faster: what one player breathes out in an hour puts them an hour ahead.');
    for (const co2 of [0, null]) expect(buttons({ co2 })).toEqual(['pick:lettuce']);
  });

  it('nothing about it while that is not known, and where nothing grows', () => {
    expect(words({ co2: undefined })).not.toContain('CO₂');
    for (const co2 of [12, 0, null]) for (const sown of [{}, since(24, 10, 4)]) expect(words({ co2, sown })).not.toContain('CO₂');
  });
});
