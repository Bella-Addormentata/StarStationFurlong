/**
 * 📔 TYPE's page for a story or a photo album on the computer desk (stories.ts): the player writes it page by page, with a picture from the CAMERA of their
 * phone on some of them. Several of them are kept at a time (storiesHere.ts). Printed it is a bundle of pages, and a workbench binds it.
 *
 * What it says is pinned by stories.test.ts.
 */

import { MAX_TITLE, plainTitle } from './books';
import { inLines } from './coverPaint';
import { button, el, nameInput, pane } from './crtCad';
import { AMBER, type CrtScreenSurface } from './crtDeskScreen';
import { mountPhotos, press } from './crtPhotos';
import { ON_SCREEN, type SheetPage, type SheetPageDeps } from './crtPoster';
import { mountWriting } from './crtWriting';
import { howLong } from './letters';
import { PIXEL_ADVANCE, PIXEL_LINE, drawPixelText } from './pixelFont';
import { MAX_PAGE, MOST_PAGES, MOST_PICTURES, picturesIn } from './stories';
import { MOST_STORIES, beginStory, draftTitle, dropStory, emptyPage, isEmptyPage, keepStory, openStory, stories, storyDraft, type PageDraft, type StoryDraft } from './storiesHere';
import { paintPhoto } from './storyPaint';

/** The page that they are at: what it is called, and where it was last. (In another window they may have put it somewhere else, or taken it out.) */
let at = { id: 0, no: 0 };
function pageNow({ pages }: StoryDraft): number {
  const no = pages.findIndex(({ id }) => id === at.id);
  return no < 0 ? Math.min(at.no, pages.length - 1) : no;
}

/** What the button of a page says: how it begins. */
export function pageButton(page: PageDraft, no: number): string {
  const words = page.text.trim().split(/\s+/).slice(0, 4).join(' ');
  return `${no + 1} · ${page.picture ? '▣ ' : ''}${words || (page.picture ? 'A PICTURE' : 'EMPTY')}`.toUpperCase();
}
/** What there is to say under it. */
export function storyWords({ pages }: StoryDraft, no: number): string {
  const left = MAX_PAGE - howLong(pages[no].text);
  const empty = pages.filter(isEmptyPage).length;
  return [
    `PAGE ${no + 1} OF ${pages.length}.`, left === 0 ? 'IT IS FULL.' : `ROOM FOR ${left} MORE ${left === 1 ? 'LETTER' : 'LETTERS'}.`,
    ...(empty === pages.length ? ['WRITE UP HERE, OR PICK A PICTURE.'] : empty > 0 ? [`${empty === 1 ? 'AN EMPTY PAGE IS' : 'EMPTY PAGES ARE'} LEFT OUT WHEN IT IS PRINTED.`] : []),
  ].join(' ');
}
export const NO_MORE_PICTURES = `NO MORE THAN ${MOST_PICTURES} PICTURES GO INTO ONE BOOK`;
export const SURE = 'PRESS AGAIN, AND ALL THAT YOU WROTE IN IT IS GONE';

/** It on the desk's tube in the room: the page that they are at. */
export function paintStoryOnTube(ctx: CrtScreenSurface, rect: { x: number; y: number; w: number; h: number }): void {
  const draft = storyDraft();
  const no = pageNow(draft);
  const { text, picture } = draft.pages[no];
  const [cols, rows] = [Math.floor((rect.w - 8) / PIXEL_ADVANCE), Math.floor((rect.h - 6) / PIXEL_LINE)];
  const all = [draftTitle(draft), `PAGE ${no + 1}`, '', ...(picture ? ['▣'] : []), ...text.split('\n')].flatMap((line) => (line ? inLines(line, cols, 99) : ['']));
  all.slice(-rows).forEach((line, i) => drawPixelText(ctx, line, rect.x + 4, rect.y + 3 + i * PIXEL_LINE, i === 0 && all.length <= rows ? AMBER.white : AMBER.hot));
}

export function mountStoryPage({ changed, told, done }: SheetPageDeps): SheetPage {
  const NOTHING_KEPT = 'THIS BROWSER CAN KEEP NOTHING';
  const change = (part: Partial<Omit<StoryDraft, 'id'>>): boolean => {
    const kept = keepStory(part);
    if (!kept) told(NOTHING_KEPT);
    changed();
    return kept;
  };
  /** The story that is on the screen, and the page of it. (In another window they may have thrown it away.) */
  let shows = ((draft) => ({ story: draft.id, page: draft.pages[pageNow(draft)].id }))(storyDraft());
  const isShown = (draft = storyDraft()): boolean => shows.story === draft.id && draft.pages.some(({ id }) => id === shows.page);
  const changePage = (part: Partial<PageDraft>): void => {
    const draft = storyDraft();
    if (!isShown(draft)) return again();
    change({ pages: draft.pages.map((page) => (page.id === shows.page ? { ...page, ...part } : page)) });
  };
  /** What takes away what they wrote they press twice. */
  let asked: { b: HTMLElement; until: number } | null = null;
  /** Another page, or another story, is on the screen, even if they are writing. */
  const turn = (to: number): void => {
    const draft = storyDraft();
    const no = Math.min(to, draft.pages.length - 1);
    const page = draft.pages[no];
    at = { id: page.id, no };
    shows = { story: draft.id, page: page.id };
    asked = null;
    told('');
    photos.forget();
    title.value = draft.title;
    show(page.text, true);
    changed();
  };
  /** What was on the screen is gone: what is in its place. */
  const again = (): void => turn(storyDraft().id === shows.story ? pageNow(storyDraft()) : 0);

  const title = nameInput('What it is called', MAX_TITLE, (to) => (isShown() ? change({ title: to }) : again()), () => text.focus({ preventScroll: true }));
  // (It is on the cover as it is written here.)
  title.style.cssText = 'flex: 1 1 8em; width: 0; max-width: 20em; text-transform: none;';
  const anew = button('A NEW ONE', () => {
    if (!beginStory()) return told(stories().length >= MOST_STORIES ? `NO MORE THAN ${MOST_STORIES} AT A TIME. THROW ONE AWAY FIRST` : NOTHING_KEPT);
    turn(0);
    title.focus({ preventScroll: true });
  });

  // ── The sheet ──
  const sheet = el('div', 'crtt-write');
  const [photo, foot] = [el('canvas', 'crtt-photo'), el('div', 'crtt-foot')];
  photo.setAttribute('role', 'img');
  photo.setAttribute('aria-label', 'The picture on this page');
  const { text, show } = mountWriting('What is on this page', MAX_PAGE, (says) => changePage({ text: says }), done);
  sheet.append(photo, text, foot);

  // ── What there is to choose ──
  const [own, pages] = [el('div', 'crtt-list'), el('div', 'crtt-list')];
  /** Buttons that stay the same ones for as long as nothing about them changes. */
  const shown = new Map<HTMLElement, string>();
  function fill(list: HTMLElement, all: ReadonlyArray<{ key: number; says: string; on: boolean; go(): void }>): void {
    const now = JSON.stringify(all);
    if (shown.get(list) === now) return;
    shown.set(list, now);
    const had = list.contains(document.activeElement) ? [...list.children].indexOf(document.activeElement!) : -1;
    list.replaceChildren(...all.map(({ says, on, go }) => {
      const b = button(says, go);
      press(b, on);
      return b;
    }));
    (list.children[Math.min(had, all.length - 1)] as HTMLElement | undefined)?.focus({ preventScroll: true });
  }
  const more = button('+ ANOTHER PAGE', () => {
    if (!isShown()) return again();
    const draft = storyDraft();
    const no = pageNow(draft);
    if (draft.pages.length >= MOST_PAGES) return;
    if (!change({ pages: [...draft.pages.slice(0, no + 1), emptyPage(), ...draft.pages.slice(no + 1)] })) return;
    turn(no + 1);
    text.focus({ preventScroll: true });
  });
  const move = (by: number): void => {
    if (!isShown()) return again();
    const draft = storyDraft();
    const [no, all] = [pageNow(draft), [...draft.pages]];
    if (!all[no + by]) return;
    [all[no], all[no + by]] = [all[no + by], all[no]];
    if (change({ pages: all })) turn(no + by);
  };
  const [up, down] = [button('MOVE IT UP', () => move(-1)), button('MOVE IT DOWN', () => move(1))];
  const out = button('TAKE IT OUT', () => {
    if (!isShown()) return again();
    const draft = storyDraft();
    const no = pageNow(draft);
    if (!isEmptyPage(draft.pages[no]) && !sure(out)) return;
    if (change({ pages: draft.pages.length === 1 ? [emptyPage()] : draft.pages.filter((_, i) => i !== no) })) turn(Math.max(0, no - (no === draft.pages.length - 1 ? 1 : 0)));
  });
  const drop = button('THROW IT ALL AWAY', () => {
    if (!isShown()) return again();
    if (!sure(drop)) return;
    if (dropStory()) turn(0);
    else told(NOTHING_KEPT);
  });
  function sure(b: HTMLElement): boolean {
    const is = asked?.b === b && Date.now() < asked.until;
    asked = is ? null : { b, until: Date.now() + 5_000 };
    if (!is) told(SURE);
    return is;
  }
  const photos = mountPhotos({
    told,
    is: () => storyDraft().pages[pageNow(storyDraft())],
    pick(to) {
      if (!isShown()) return again();
      const draft = storyDraft();
      const no = pageNow(draft);
      if (to.picture && !draft.pages[no].picture && picturesIn(draft.pages) >= MOST_PICTURES) return told(NO_MORE_PICTURES);
      changePage(to);
    },
  });

  let painted = '';
  return {
    file: [title, anew],
    left: [pane('PAGES', pages, more), pane('PICTURE ON IT', photos.list), pane('THIS PAGE', up, down, out), pane('WHAT YOU ARE WRITING', own, drop)],
    sheet,
    refresh() {
      const draft = storyDraft();
      if (!isShown(draft)) return again();
      const no = pageNow(draft);
      const page = draft.pages[no];
      if (document.activeElement !== title && title.value !== draft.title) title.value = draft.title;
      title.placeholder = plainTitle({ what: 'story', pages: draft.pages });
      show(page.text);
      fill(pages, draft.pages.map((one, i) => ({ key: i, says: pageButton(one, i), on: i === no, go: () => turn(i) })));
      fill(own, stories().map((one) => ({ key: one.id, says: draftTitle(one).toUpperCase(), on: one.id === draft.id, go: () => { openStory(one.id); turn(0); } })));
      more.disabled = draft.pages.length >= MOST_PAGES;
      [up.disabled, down.disabled] = [no === 0, no === draft.pages.length - 1];
      photos.refresh(page);
      photo.style.display = page.picture ? '' : 'none';
      if (page.picture && page.picture !== painted) paintPhoto(photo, painted = page.picture, ON_SCREEN);
      foot.textContent = storyWords(draft, no);
    },
    unmount: () => photos.unmount(),
  };
}
