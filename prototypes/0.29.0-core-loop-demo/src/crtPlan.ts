/**
 * 📐 TYPE's page for the blueprint of a room on the computer desk (blueprints.ts): the sheet in the middle is the room that the desk stands in, as it is now.
 *
 * What it says is pinned by blueprints.test.ts.
 */

import { MAX_PLAN, countOf, sizeWords, type Blueprint } from './blueprints';
import { drawUp, isToMake, keepPlan, planDraft, type NoPlan } from './blueprintsHere';
import { button, el, nameInput, pane } from './crtCad';
import { mountSheet, type SheetPage, type SheetPageDeps } from './crtPoster';

export const NO_PLAN: Readonly<Record<NoPlan, string>> = {
  'not yours': 'ONLY WHO MAY EDIT THIS ROOM CAN DRAW A BLUEPRINT OF IT.',
  coming: 'THIS ROOM IS STILL COMING IN.',
  empty: 'THERE IS NOTHING IN THIS ROOM TO DRAW YET.',
  many: 'THERE IS MORE IN THIS ROOM THAN FITS ON A BLUEPRINT.',
};
/** What is said of it beside the drawing. */
export function planFacts(plan: Blueprint): string[] {
  const made = plan.rows.filter(({ kind }) => isToMake(kind)).reduce((sum, { at }) => sum + at.length, 0);
  const many = countOf(plan);
  return [
    `${sizeWords(plan.half)}, ${many} ${many === 1 ? 'PIECE' : 'PIECES'}`.toUpperCase(),
    ...(made > 0 ? [`${made} OF THEM ${made === 1 ? 'IS' : 'ARE'} MADE AT A WORKBENCH. WHOEVER BUILDS THE ROOM SEES WHERE ${made === 1 ? 'IT STANDS' : 'THEY STAND'}, AND MAKES ${made === 1 ? 'IT' : 'THEM'}.`] : []),
  ];
}
export const LEFT_OUT = 'CRATES, KNITTED RUGS, POSTERS, DOORS, WINDOWS, TANKS AND ENGINES.';

export function mountPlanPage({ changed, told, done }: SheetPageDeps): SheetPage {
  const big = nameInput('What is on the blueprint', MAX_PLAN, (title) => {
    if (!keepPlan({ title })) told('THIS BROWSER CAN KEEP NOTHING');
    changed();
  }, done);
  big.placeholder = 'WHAT THE ROOM IS CALLED';
  big.style.cssText = 'flex: 2 1 12em; width: 0; text-transform: none;';
  const anew = button('ITS OWN NAME', () => {
    keepPlan({ title: '' });
    changed();
  });
  const facts = el('div', 'crtt-list');
  const { sheet, show } = mountSheet(NO_PLAN.coming);
  let shown = '';
  return {
    file: [big, anew], left: [pane('THIS ROOM', facts), pane('NOT ON IT', el('span', 'crtd-dim', LEFT_OUT))], sheet,
    refresh() {
      const draft = planDraft();
      if (document.activeElement !== big && big.value !== draft.title) big.value = draft.title;
      const plan = drawUp(draft);
      const words = typeof plan === 'string' ? [] : planFacts(plan);
      if (shown !== words.join()) {
        shown = words.join();
        facts.replaceChildren(...words.map((line) => el('span', undefined, line)));
      }
      show(typeof plan === 'string' ? null : plan, typeof plan === 'string' ? NO_PLAN[plan] : undefined);
    },
    unmount() {},
  };
}
