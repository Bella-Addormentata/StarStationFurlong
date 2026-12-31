/**
 * 🚪 An AIRLOCK HATCH in words: how much air there is, setting the pumps, and going outside (hatchUI.ts).
 *
 * Pure: strings in, HTML out. Pinned by hatchPanel.test.ts.
 */

import { LINES, MOST_LOCK, type Line, type NotPumped, type Phase } from './airlock';
import { escapeHtml as esc } from './htmlEscape';
import { PANEL_BAD, PANEL_GOOD, panelBar, panelButton, panelChip, panelChips, panelLine, panelTitle } from './machinePanel';
import { minutesWords } from './suit';

export interface HatchPanel {
  phase: Phase;
  /** How much air there is, 0 to 1, and how long until the pumps are done, s. */
  air: number;
  left: number;
  whyNot: NotPumped | null;
  /** The suit that the player is in: how long its air lasts, s, and how full its cylinders are, 0 to 1; null for none. */
  suit: { air: number; gas: number } | null;
  /** Something is in the player's arms. */
  arms: boolean;
  /** The ship that it is in stands on the moon, or is flying. */
  away: 'moon' | 'flying' | null;
  line: Line;
}

/** "Bo", "Bo and Cy", "Bo, Cy and Di" */
const listed = (names: readonly string[]): string => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`);

export function notPumpedWords(why: NotPumped): string {
  if (typeof why === 'object') {
    const them = why.without.filter(Boolean);
    const you = them.length < why.without.length;
    return [
      you ? 'You need a space suit on for that: one is put together on a SUIT STAND.' : '',
      them.length > 0 ? `${listed(them)} ${them.length === 1 ? 'has' : 'have'} no space suit on.` : '',
    ].filter(Boolean).join(' ');
  }
  return {
    big: `This module is too big for an airlock. The pumps manage one of ${Math.floor(MOST_LOCK)} × ${Math.floor(MOST_LOCK)} m, the smallest there is.`,
    vat: 'There is a CLONE VAT in this module. Nobody should come to life in an airlock: it has to go first.',
    power: 'There is too little power for the pumps.',
    coming: 'The room is still on its way.',
  }[why];
}

export const LINE_WORDS: Readonly<Record<Line, { name: string; says: string }>> = {
  rope: { name: '🪢 TETHER', says: 'A rope of 30 m holds you to the station. The air is that in your suit.' },
  hose: { name: '🌬️ AIR HOSE', says: 'A hose of 15 m: the station’s air never runs out.' },
  free: { name: '🚀 FREE', says: 'On nothing but your thrusters, up to 150 m away. Watch your air and your fuel.' },
};

export function hatchPanelHtml({ phase, air, left, whyNot, suit, arms, away, line }: HatchPanel): string {
  const never = whyNot === 'big' || whyNot === 'vat';
  const says = { air: 'This room is full of air. The hatch stays shut.', pumping: `The pumps take the air out: ${left} s. The inner doors are locked.`, space: 'There is no air in here, and the hatch is open. The inner doors are locked.', filling: `The air comes back: ${left} s.` }[phase];
  return [
    panelTitle('🚪 AIRLOCK HATCH'),
    panelBar('🌬️ AIR', `${Math.round(air * 100)}%`, air, air > 0.95 ? '#7be495' : air > 0 ? '#ffb23e' : '#ff5a3c'),
    never && phase === 'air' ? '' : panelLine(says),
    phase === 'air' || phase === 'filling'
      ? (whyNot ? panelLine(esc(notPumpedWords(whyNot)), PANEL_BAD) : panelButton('PUMP THE AIR OUT', 'out'))
      : panelButton('LET THE AIR IN', 'in'),
    phase !== 'space' || !suit ? '' : [
      panelLine(`Your suit has air for ${minutesWords(suit.air)}, and its cylinders are ${Math.round(suit.gas * 100)}% full.`, suit.gas > 0.1 ? PANEL_GOOD : PANEL_BAD),
      panelChips(LINES.map((one) => panelChip(LINE_WORDS[one].name, `line:${one}`, one === line))),
      panelLine(LINE_WORDS[line].says),
      away ? panelLine(away === 'moon' ? 'This ship stands on the moon, and the suit is made for flying. Go out once you are in space again.' : 'This ship is flying: you would be left behind. Go out once it has arrived.', PANEL_BAD)
        : suit.gas <= 0 && line === 'free' ? panelLine('Your thrusters have nothing to burn: fill the cylinders at the SUIT STAND, or go on a tether.', PANEL_BAD)
        : arms ? panelLine('Put down what you have in your arms first.', PANEL_BAD)
        : panelButton('GO OUTSIDE', 'go'),
    ].join(''),
  ].join('');
}
