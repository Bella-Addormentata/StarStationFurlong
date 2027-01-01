/**
 * 📇 What the PACK page of the phone (packApp.ts) says of business cards (cards.ts): whose each is, and the button that adds them to the contacts.
 *
 * Pure: strings in, HTML out. Pinned by cards.test.ts.
 */

import type { PageKind } from './bookKinds';
import type { BusinessCard } from './cards';
import { escapeHtml as esc } from './htmlEscape';
import { PANEL_BAD, panelChip, panelChips, panelLine, panelTitle } from './machinePanel';
import { sheetImage } from './posterPaint';

export interface OwnCard {
  kind: PageKind;
  card: BusinessCard;
  copies: number;
  /** Is it signed by whoever it says it is of? */
  genuine: boolean;
  /** Is it the player's own? */
  mine: boolean;
  /** What the player calls whom that key is of, if that is a contact of theirs. */
  known: string | null;
  /** They know somebody else by that name. */
  namesake: boolean;
}

function row({ kind, card: { by, title, line }, copies, genuine, mine, known, namesake }: OwnCard): string {
  const name = esc(by.name);
  const words = [`<b>${name}</b>${copies > 1 ? ` · ${copies} CARDS` : ''}`, ...(title ? [esc(title)] : []), ...(line ? [esc(line)] : [])].map((text) => panelLine(text));
  const chips: string[] = [];
  // (One that only says it is theirs is a forged one, as any other.)
  if (mine && genuine) words.push(panelLine('Your own, to give away.'));
  else {
    if (!genuine) words.push(panelLine(`It isn’t signed with the key of ${name}, so it isn’t theirs.`, PANEL_BAD));
    else if (known !== null) words.push(panelLine(`✓ One of your contacts${known === by.name ? '' : `, as ${esc(known)}`}.`, 'color:#2fe6a0;'));
    else {
      if (namesake) words.push(panelLine(`Take care: the ${name} among your contacts has another key than this one.`, PANEL_BAD));
      chips.push(panelChip(`ADD ${esc(by.name.toUpperCase())} TO YOUR CONTACTS`, `add:${kind}`));
    }
    if (!genuine || known !== null) chips.push(panelChip('THROW IT AWAY', `bin:${kind}`));
  }
  return `<div style="display:flex; gap:10px; align-items:flex-start;">${sheetImage(kind, 96)}<div style="flex:1 1 0; min-width:0; display:flex; flex-direction:column; gap:3px;">${words.join('')}${chips.length > 0 ? panelChips(chips) : ''}</div></div>`;
}

export function cardsPart(all: readonly OwnCard[]): string {
  if (all.length === 0) return '';
  // (Those first that they can still do something with.)
  const rank = ({ mine, genuine, known }: OwnCard): number => (mine && genuine ? 2 : known !== null ? 1 : 0);
  return panelTitle('📇 BUSINESS CARDS') + [...all].sort((a, b) => rank(a) - rank(b)).map(row).join('');
}
