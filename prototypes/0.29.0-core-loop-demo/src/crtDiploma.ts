/**
 * 📜 TYPE's page for a diploma on the computer desk (diplomas.ts): whom it is for, in which skill, and up to which level, which is no more than the player
 * has reached in it themselves. They sign it as it is printed.
 *
 * What it says is pinned by diplomas.test.ts.
 */

import { button, el, pane } from './crtCad';
import { mountPeople } from './crtPeople';
import { press } from './crtPhotos';
import { inkName, mountSheet, type SheetPage, type SheetPageDeps } from './crtPoster';
import type { Named } from './crates';
import { DEGREES } from './diplomas';
import { diplomaDraft, diplomaNow, keepDiploma, type DiplomaDraft } from './diplomasHere';
import { INKS } from './posters';
import { SKILLS } from './skills';
import { skillLevel } from './skillsHere';

export const NOBODY_TO_SIGN_FOR = 'NOBODY YET. IT CAN BE FOR WHOEVER IS IN THIS ROOM, AND FOR YOUR CONTACTS.';
/** What it says in the middle for as long as there is none. `level`: the player's own. */
export const noDiplomaWords = ({ to, level: of }: Pick<DiplomaDraft, 'to' | 'level'>, level: number): string => {
  if (level < DEGREES[0].level) return `YOU SIGN FOR OTHERS FROM LEVEL ${DEGREES[0].level} ON, UP TO THE LEVEL THAT YOU REACHED YOURSELF. YOU ARE AT ${level}.`;
  return level < of ? `YOU ARE AT ${level} YOURSELF, SO THAT IS AS FAR AS YOU CAN SIGN.` : to ? '' : 'PICK WHOM IT IS FOR. YOUR NAME IS UNDER IT, AND YOUR KEY SIGNS IT.';
};

export function mountDiplomaPage({ changed, told }: SheetPageDeps, people: () => readonly Named[]): SheetPage {
  const change = (part: Partial<DiplomaDraft>): void => {
    if (!keepDiploma({ ...diplomaDraft(), ...part })) told('THIS BROWSER CAN KEEP NOTHING');
    changed();
  };
  const head = el('span', 'crtt-to');
  const { list, show: showPeople } = mountPeople(people, NOBODY_TO_SIGN_FOR, (to) => change({ to }));
  const [skills, degrees, inks] = [el('div', 'crtt-list'), el('div', 'crtt-list'), el('div', 'crtt-list')];
  const inSkill = SKILLS.map(({ skill, name }) => ({ skill, name, b: button('', () => change({ skill })) }));
  const upTo = DEGREES.map(({ level, name }) => ({ level, b: button(`${level}: ${name}`, () => change({ level })) }));
  const inked = INKS.map((ink) => ({ ink, b: button(inkName(ink), () => change({ ink })) }));
  skills.append(...inSkill.map(({ b }) => b));
  degrees.append(...upTo.map(({ b }) => b));
  inks.append(...inked.map(({ b }) => b));
  const { sheet, show } = mountSheet();
  return {
    file: [head],
    left: [pane('WHOM IS IT FOR', list), pane('IN WHAT, AND YOUR LEVEL', skills), pane('THEY REACHED LEVEL', degrees), pane('INK', inks)],
    sheet,
    refresh() {
      let draft = diplomaDraft();
      const to = showPeople(draft.to);
      // (They go by another name since.)
      if (to?.name !== draft.to?.name) keepDiploma(draft = { ...draft, to });
      const level = skillLevel(draft.skill);
      head.textContent = draft.to ? `A DIPLOMA FOR ${draft.to.name.toUpperCase()}` : 'A DIPLOMA';
      for (const { skill, name, b } of inSkill) {
        b.textContent = `${name} ${skillLevel(skill)}`;
        press(b, skill === draft.skill);
      }
      for (const { level: of, b } of upTo) {
        b.disabled = of > level;
        press(b, of === draft.level);
      }
      for (const { ink, b } of inked) press(b, ink === draft.ink);
      show(diplomaNow(draft), noDiplomaWords(draft, level));
    },
    unmount() {},
  };
}
