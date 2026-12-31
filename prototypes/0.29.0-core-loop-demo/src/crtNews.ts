/**
 * 📰 TYPE's page for a newspaper on the computer desk (news.ts): what it is called, the headline, a story and a picture. The prices on the MARKET and
 * the jobs that somebody pays for come onto it by themselves (newsHere.ts), and are on it as they are when it is printed.
 *
 * What it says is pinned by news.test.ts.
 */

import { button, el, nameInput, pane } from './crtCad';
import { mountPhotos } from './crtPhotos';
import { mountSheet, type SheetPage, type SheetPageDeps } from './crtPoster';
import { boardWords, wantBoard } from './marketBoard';
import { MAX_HEAD, MAX_PAPER, MAX_STORY, type News } from './news';
import { NOTHING, keepNews, newsDraft, newsNow, plainHead, plainPaper, type NewsDraft } from './newsHere';

const count = (n: number, one: string): string => `${n > 0 ? n : 'NO'} ${one}${n === 1 ? '' : 'S'}`;
/** What came onto it by itself. `board`: what the board says of itself while it isn't all there. */
export const filledWords = ({ market, jobs }: Pick<News, 'market' | 'jobs'>, board: string): string =>
  (market.length + jobs.length === 0 && board ? board : `${count(market.length, 'PRICE')} AND ${count(jobs.length, 'JOB')} FROM THE MARKET ${market.length + jobs.length === 1 ? 'IS' : 'ARE'} ON IT BY NOW.${board ? ` ${board}` : ''}`);

export function mountNewsPage({ changed, told, done }: SheetPageDeps): SheetPage {
  const change = (part: Partial<NewsDraft>): void => {
    if (!keepNews({ ...newsDraft(), ...part })) told('THIS BROWSER CAN KEEP NOTHING');
    changed();
  };
  const name = nameInput('What the paper is called', MAX_PAPER, (title) => change({ title }), done);
  const head = nameInput('The headline', MAX_HEAD, (to) => change({ head: to }), done);
  name.style.cssText = 'flex: 1 1 8em; width: 0; text-transform: none;';
  head.style.cssText = 'flex: 2 1 12em; width: 0; text-transform: none;';
  const story = el('textarea');
  Object.assign(story, { maxLength: MAX_STORY, rows: 7, spellcheck: false, placeholder: 'WHAT HAPPENED?' });
  story.setAttribute('aria-label', 'The story');
  story.addEventListener('input', () => change({ story: story.value }));
  story.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key !== 'Escape') return;
    e.preventDefault();
    done();
  });
  const photos = mountPhotos({ pick: change, told, is: newsDraft });
  // (The paper is called the same tomorrow.)
  const anew = button('A NEW ONE', () => {
    photos.forget();
    change({ ...NOTHING, title: newsDraft().title, picture: undefined, photo: undefined });
    head.focus({ preventScroll: true });
  });
  const filled = el('span', 'crtd-dim');
  const { sheet, show } = mountSheet();
  return {
    file: [name, head, anew],
    left: [pane('STORY', story), pane('PICTURE', photos.list), pane('PRICES AND JOBS', filled)],
    sheet,
    refresh() {
      wantBoard();
      const [draft, now] = [newsDraft(), newsNow()];
      [name.placeholder, head.placeholder] = [plainPaper().toUpperCase(), plainHead().toUpperCase()];
      for (const [input, is] of [[name, draft.title], [head, draft.head], [story, draft.story]] as const) if (document.activeElement !== input) input.value = is;
      photos.refresh(draft);
      filled.textContent = filledWords(now, boardWords());
      show(now);
    },
    unmount: () => photos.unmount(),
  };
}
