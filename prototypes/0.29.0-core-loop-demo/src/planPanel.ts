/**
 * 📐 What the PACK page of the phone (packApp.ts) says to whoever is about to build a room from its blueprint (blueprintsHere.ts), and has built it.
 *
 * Pure: strings in, HTML out. Pinned by blueprints.test.ts.
 */

import { recipeFor } from './benchRecipes';
import { countOf, piecesWords, sizeWords, type Blueprint } from './blueprints';
import type { Fitted } from './blueprintsHere';
import type { PageKind } from './bookKinds';
import { escapeHtml as esc } from './htmlEscape';
import { PANEL_BAD, panelChip, panelChips, panelLine } from './machinePanel';
import { listed } from './ore';

/** "a storage trunk and 2 × bookshelf" */
const madeWords = (toMake: Fitted['toMake']): string => listed([...toMake].map(([kind, many]) => {
  const name = recipeFor(kind)?.name ?? kind;
  return many === 1 ? name : `${many} × ${name.replace(/^an? /, '')}`;
}));
const isAre = (many: number, one: string, more: string): string => `${many} ${many === 1 ? one : more}`;

export const planLines = (plan: Blueprint): string[] => [panelLine(`<b>${esc(plan.title)}</b>`, 'color:#e0e2ee;'), panelLine(`A room of ${sizeWords(plan.half)} with ${piecesWords(countOf(plan))}. Whoever has this builds the same in a room that they may edit.`)];

/** What would be built here, before they say yes. */
export function fitLines(plan: Blueprint, { items, there, noRoom, toMake, unknown }: Fitted): string[] {
  const many = countOf(plan);
  return [
    items.length === many ? `All ${many} pieces have room here.` : items.length === 0 ? 'Nothing of it can be built here.' : `${items.length} of its ${many} pieces can be built here.`,
    ...(there > 0 ? [`${isAre(there, 'stands', 'stand')} here already.`] : []),
    ...(noRoom > 0 ? [`${isAre(noRoom, 'has', 'have')} no room here, or would be in somebody’s way: step aside or make room, and press it again.`] : []),
    ...(toMake.size > 0 ? [`These take building materials, so they are left for you to make: ${madeWords(toMake)}. The blueprint shows where they stand.`] : []),
    ...(unknown > 0 ? [`${isAre(unknown, 'is', 'are')} of a kind that your game does not know yet.`] : []),
    ...(items.length > 0 ? ['Nothing that is in this room goes away.'] : []),
  ];
}
/** On the card of one: a button, and then what comes of it. */
export const planChip = (kind: PageKind, asks: boolean): string => panelChip('BUILD IT HERE', `plan:${kind}`, asks);
export const planAsks = (kind: PageKind, plan: Blueprint, fitted: Fitted | null, why: string): string => [
  ...(fitted ? fitLines(plan, fitted).map((line) => panelLine(esc(line))) : []),
  fitted && fitted.items.length > 0 ? panelChips([panelChip(`YES, BUILD ${fitted.items.length === 1 ? 'IT' : `ALL ${fitted.items.length}`}`, `build:${kind}`), panelChip('NOT NOW', `plan:${kind}`)]) : '',
  why ? panelLine(why, PANEL_BAD) : '',
].join('');

export const buildRefusal = (why: 'not yours' | 'coming'): string => (why === 'coming' ? 'This room is still coming in: try again in a moment.' : 'Only who may edit this room can build in it.');
/** …and once it stands. */
export const builtWords = (plan: Blueprint, { items, toMake }: Pick<Fitted, 'items' | 'toMake'>): string =>
  `📐 ${piecesWords(items.length)} ${items.length === 1 ? 'stands' : 'stand'} here now, as in “${plan.title}”.${toMake.size > 0 ? ` Left for you to make: ${madeWords(toMake)}.` : ''} In EDIT ROOM you move them.`;
