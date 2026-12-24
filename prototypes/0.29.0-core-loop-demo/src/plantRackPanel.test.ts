/**
 * 🌱 What the panel of a plant rack says (plantRackPanel.ts).
 */
import { expect, it } from 'vitest';
import { rackPanelHtml, type RackState } from './plantRackPanel';

const HOUR = 3_600_000;
const now = 1e12;
const rack = (over: Partial<RackState> = {}): RackState => ({ wants: 0, sown: now - 5 * HOUR, ice: 0, refused: '', ...over });
const words = (over: Partial<RackState> = {}): string => rackPanelHtml(rack(over), now).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
const LIGHTS = 'Its lights take 1.5 kW, also while the station is short of power. The plants grow while you are away, and they never die.';

it('dry, it says where the ice is, and with some in the pack it has a button', () => {
  const dry = { wants: 1, sown: undefined };
  expect(words(dry)).toBe(`🌱 PLANT RACK With water its plants make air for 1 more player. It is dry. One ice is all it takes: the water goes round and round. Ice is dug at the Silent Ring. Bring it here in your pack. ${LIGHTS}`);
  expect(words({ ...dry, ice: 7 })).toContain('round and round. PUT IN 1 ICE Its lights');
  expect(rackPanelHtml(rack({ ...dry, ice: 7 }), now)).toContain('data-press');
  expect(rackPanelHtml(rack(dry), now)).not.toContain('data-press');
  expect(words({ ...dry, ice: 7, refused: 'Not now.' })).toContain('PUT IN 1 ICE Not now.');
});

it('with older ones still dry, all they lack comes first', () => {
  expect(words({ wants: 3, sown: undefined, ice: 2 })).toContain('It takes 3 ice, as the racks put in before it get theirs first: the water goes round and round. PUT IN 2 ICE');
});

it('with water, it says how far each shelf is', () => {
  expect(words()).toBe(`🌱 PLANT RACK Its plants make air for 1 more player. TOMATOES grown in 19 h BASIL grown in 5 h LETTUCE grown ${LIGHTS}`);
  expect(rackPanelHtml(rack(), now)).toMatch(/width:20\.8%.*width:50\.0%.*width:100\.0%/s);
  // (Just in: nobody has noted yet that they are sown.)
  expect(words({ sown: undefined })).toBe(`🌱 PLANT RACK Its plants make air for 1 more player. ${LIGHTS}`);
});
