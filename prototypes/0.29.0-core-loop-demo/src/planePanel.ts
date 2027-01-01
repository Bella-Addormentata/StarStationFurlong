/**
 * ✈️ What the PACK page of the phone (packApp.ts) says of paper planes (planes.ts): one button, and then the pages that one can be folded out of.
 *
 * Pure: strings in, HTML out. Pinned by planesHere.test.ts.
 */

import { PAPER, type PageKind } from './bookKinds';
import { outRefusal } from './cratePanel';
import { escapeHtml as esc } from './htmlEscape';
import { PANEL_BAD, panelChip, panelChips, panelLine } from './machinePanel';
import { MOST_PLANES } from './planes';
import type { NotThrown } from './planesHere';

export interface OwnPages {
  /** All that can be folded, and what each is called. */
  all: ReadonlyArray<{ kind: PageKind; title: string }>;
  /** They pressed the button, and say which one now. */
  picks: boolean;
  /** Why the last one wasn't thrown. */
  refused: string;
}
export const throwRefusal = (why: NotThrown): string => (why === 'gone' ? 'It is not in your pack any more.' : why === 'unsaved' ? 'This browser can keep nothing, so it stays in your pack.'
  : why === 'heavy' ? 'The ship can carry nothing more, not even a sheet of paper.' : why === 'many' ? `${MOST_PLANES} paper planes lie on the floor here. Pick some of them up first.`
    : why === 'no floor' ? 'There is no room for it to fly where your fox looks. Turn around.' : outRefusal(why, 'paper plane'));

export function planePart({ all, picks, refused }: OwnPages): string {
  if (all.length === 0) return refused ? panelLine(refused, PANEL_BAD) : '';
  return [
    panelChips([panelChip('✈️ FOLD A PAPER PLANE', 'fold', picks)]),
    picks ? panelLine('Out of which page? It flies where your fox looks, and whoever picks it up has the page.') + panelChips(all.map(({ kind, title }) => panelChip(kind === PAPER ? 'A BLANK PAGE' : esc(title.toUpperCase()), `throw:${kind}`))) : '',
    refused ? panelLine(refused, PANEL_BAD) : '',
  ].join('');
}
