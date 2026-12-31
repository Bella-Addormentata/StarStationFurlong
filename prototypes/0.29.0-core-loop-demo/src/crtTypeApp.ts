/**
 * ⌨️ TYPE on the computer desk: the player writes a book there on something that they are good at, and prints it (Dorkmo, 2026-12-31: "Then
 * then the software might have a new program called Type. Then you might be shown options to write books for certain skills and at a what
 * level. … Then there might be a progress bar based on how high the skill or long the recipe. … Then you could print the books and bind
 * them at a workbench.").
 *
 * The book writes itself for as long as TYPE is open, and goes on from there the next time (writingHere.ts): the words that appear are in
 * bookTexts.ts. Whoever hits keys meanwhile helps it along a little. A PRINTER that stands on the desk (deskItems.ts) prints it, on paper out of
 * the player's pack, and the pages go back into that: a workbench binds them (bookBench.ts).
 *
 * What it says is pinned by crtTypeApp.test.ts.
 */

import { PAPER } from './bookKinds';
import { LEAST_LEVELS, MAX_TITLE, VOLUMES, kindOfBook, minutesWords, nameOfSkill, volumeOf, type Book, type VolumeNo } from './books';
import { typedOf } from './bookTexts';
import { button, el, ensureCadStyles, nameInput, pane, statusLine } from './crtCad';
import { inLines } from './coverPaint';
import { AMBER, type CrtScreenSurface } from './crtDeskScreen';
import { me } from './cratesHere';
import { mayUseDrawer, readDeskPlaces, stopPrinting, subscribeDeskGear, tellPrinting } from './deskGearDoc';
import { readPack, subscribePack, turnInto, withPack } from './orePack';
import { PIXEL_ADVANCE, PIXEL_LINE, drawPixelText } from './pixelFont';
import { createPrinterSound, type PrinterSound } from './printerSound';
import { SKILLS } from './skills';
import { skillLevel } from './skillsHere';
import { bestVolume, callIt, isWritten, manuscript, spanOf, writeOn, type Manuscript, type Which } from './writingHere';

export interface CrtTypeDeps {
  itemId: string;
  /** The picture changed: paint the tube again. */
  onPicture(): void;
  /** Show the desk from above, with its drawer open. */
  openDrawer(): void;
}
export interface CrtTypeApp {
  escape(): boolean;
  unmount(): void;
}

/** So often it writes on, ms. */
const TICK_MS = 500;
/** A browser that has put the page to sleep looks once a minute. A computer that slept for hours has written nothing. */
const GAP_MS = 90_000;
/** What a key adds that somebody hits, ms, and so many count in a second. */
const KEY_MS = 40;
const KEYS_A_SECOND = 5;
/** How long the printer takes, ms: to begin with, and for each stack of paper. */
export const printMs = (paper: number): number => 3_000 + 2_500 * paper;

/** What is on the screen stays there while the desk shows something else: which book that is, and whether it is being written. */
let on: Which | null = null;
let writes = false;

// ── In words ─────────────────────────────────────────────────────────────────

/** What the button of a volume says. */
export function volumeWords({ vol, goal, done, part }: Pick<Manuscript, 'vol' | 'goal' | 'done' | 'part'>): string {
  const how = goal === null ? `FROM LEVEL ${volumeOf(vol).from + LEAST_LEVELS}` : isWritten({ goal, done }) ? (goal < volumeOf(vol).to ? `✓ UP TO ${goal}` : '✓') : part > 0 ? `${Math.floor(100 * part)}%` : '';
  return `${vol} · ${spanOf(vol)}${how ? `, ${how}` : ''}`;
}

/** What there is to say of the book on the screen, under its page. */
export function pageWords(is: Manuscript, writing: boolean, level: number): string {
  const skill = nameOfSkill(is.skill);
  if (is.goal === null) return `YOU WRITE THIS ONE ONCE YOU ARE AT LEVEL ${volumeOf(is.vol).from + LEAST_LEVELS} IN ${skill}. YOU ARE AT ${level}.`;
  const helps = `IT HELPS UP TO LEVEL ${is.goal}`;
  if (isWritten(is)) return `ALL OF IT IS WRITTEN. ${helps}.${is.goal < volumeOf(is.vol).to ? ' GET BETTER, AND YOU CAN WRITE MORE.' : ''}`;
  const left = `${minutesWords(is.left).toUpperCase()} TO GO`;
  if (writing) return `${Math.floor(100 * is.part)}%, ${left}, WHILE YOU SIT HERE. HITTING KEYS HELPS A LITTLE.`;
  return is.done !== null ? `WRITTEN UP TO LEVEL ${is.done}. BY NOW YOU COULD WRITE UP TO ${is.goal}, ${left}.` : `${helps}. ${left}.`;
}

export type PrinterState = 'away' | 'locked' | 'ready';
/** What stands in the way of printing it, or '' for nothing. */
export function printerWords(printer: PrinterState, paper: number, is: Manuscript): string {
  const takes = volumeOf(is.vol).paper;
  if (printer !== 'ready') return printer === 'locked' ? 'IT IS IN THE DRAWER, AND THAT IS LOCKED' : 'IT IS IN THE DRAWER. PUT IT ON THE DESK';
  if (is.done === null) return 'THERE IS NOTHING TO PRINT YET';
  return paper < takes ? `THIS ONE TAKES ${stacks(takes)}. A WORKBENCH MAKES PAPER OF COTTON` : '';
}
const stacks = (n: number): string => `${n} STACK${n === 1 ? '' : 'S'} OF PAPER`;

/** TYPE on the desk's tube in the room: the page, and the bar under it. */
export function paintTypeOnTube(ctx: CrtScreenSurface, rect: { x: number; y: number; w: number; h: number }): void {
  const which = on ?? { skill: SKILLS[0].skill, vol: 1 as VolumeNo };
  const is = manuscript(which);
  const [cols, rows] = [Math.floor((rect.w - 8) / PIXEL_ADVANCE), Math.floor((rect.h - 14) / PIXEL_LINE)];
  const lines = (is.part > 0 ? typedOf(is, is.part) : is.title).split('\n').flatMap((line) => (line ? inLines(line, cols, 99) : ['']));
  lines.slice(-rows).forEach((line, i) => drawPixelText(ctx, line, rect.x + 4, rect.y + 3 + i * PIXEL_LINE, i === 0 && lines.length <= rows ? AMBER.white : AMBER.hot));
  ctx.fillStyle = AMBER.dim;
  ctx.fillRect(rect.x + 4, rect.y + rect.h - 8, rect.w - 8, 4);
  ctx.fillStyle = AMBER.white;
  ctx.fillRect(rect.x + 4, rect.y + rect.h - 8, Math.round((rect.w - 8) * is.part), 4);
}

// ── The window ───────────────────────────────────────────────────────────────

const CSS = `
.crtk.type { grid-template-columns: 198px minmax(0, 1fr) 224px; }
.crtk.type .crtk-field { flex-direction: column; align-items: stretch; justify-content: flex-start; cursor: text; }
.crtt-page { flex: 1; min-height: 0; overflow-y: auto; padding: 12px 16px; white-space: pre-wrap; line-height: 1.35; color: ${AMBER.hot}; scrollbar-width: thin; scrollbar-color: ${AMBER.dim} transparent; }
.crtt-foot { flex: none; padding: 8px 12px 10px; border-top: 1px solid ${AMBER.dim}; color: ${AMBER.white}; }
.crtt-bar { height: 12px; margin-bottom: 6px; border: 1px solid ${AMBER.mid}; }
.crtt-bar i { display: block; height: 100%; width: 0; background: ${AMBER.hot}; }
.crtk .crtd-btn:disabled { color: ${AMBER.mid}; cursor: default; background: transparent; }
@container (max-width: 640px) {
  .crtk.type { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); }
  .crtk.type .crtk-field { height: 198px; }
}
`;

export function mountCrtType(host: HTMLElement, deps: CrtTypeDeps): CrtTypeApp {
  ensureCadStyles('crt-type-styles', CSS);
  host.classList.add('cad');
  const best = SKILLS.map(({ skill }) => ({ skill, level: skillLevel(skill) })).sort((a, b) => b.level - a.level)[0].skill;
  on ??= { skill: best, vol: bestVolume(best) };
  const [box, root] = [el('div', 'crtk-box'), el('div', 'crtk type')];
  box.append(root);
  host.append(box);
  let said = '';
  let sound: PrinterSound | null = null;
  /** What is being printed, until when. */
  let prints: { book: Book; paper: number; until: number; told: number } | null = null;
  let gone = false;

  const printer = (): PrinterState => (readDeskPlaces(deps.itemId).printer.at === 'desk' ? 'ready' : mayUseDrawer(deps.itemId) ? 'away' : 'locked');
  const paper = (): number => readPack()[PAPER] ?? 0;

  // ── The title, and the button ──
  const file = el('div', 'crtk-file');
  const name = nameInput('What this book is called', MAX_TITLE, (to) => {
    callIt(on!, to);
    refresh();
  }, () => field.focus({ preventScroll: true }));
  // (It is on the cover as it is written here.)
  name.style.cssText = 'flex: 1 1 8em; width: 0; max-width: 20em; text-transform: none;';
  name.addEventListener('blur', () => refresh());
  const go = button('WRITE IT', () => {
    writes = !writes;
    said = writes ? '' : 'IT IS KEPT. GO ON WHENEVER YOU LIKE';
    at = Date.now();
    refresh();
    field.focus({ preventScroll: true });
  });
  file.append(name, go);

  // ── What it is about ──
  const pick = (to: Which): void => {
    if (on!.skill !== to.skill || on!.vol !== to.vol) writes = false;
    on = to;
    said = '';
    refresh();
    page.scrollTop = 0;
  };
  const skills = SKILLS.map(({ skill }) => ({ skill, b: button('', () => pick({ skill, vol: bestVolume(skill) })) }));
  const volumes = VOLUMES.map(({ vol }) => ({ vol, b: button('', () => pick({ skill: on!.skill, vol })) }));
  const left = el('div', 'crtk-col');
  left.append(pane('SKILL', ...skills.map(({ b }) => b)), pane('VOLUME AND LEVELS', ...volumes.map(({ b }) => b)));

  // ── The page ──
  const field = el('div', 'crtk-field');
  field.tabIndex = 0;
  field.setAttribute('aria-label', 'The page');
  const [page, foot, bar, fill, words] = [el('div', 'crtt-page'), el('div', 'crtt-foot'), el('div', 'crtt-bar'), el('i'), el('div')];
  bar.setAttribute('role', 'progressbar');
  bar.setAttribute('aria-label', 'Written');
  bar.setAttribute('aria-valuemin', '0');
  bar.setAttribute('aria-valuemax', '100');
  bar.append(fill);
  foot.append(bar, words);
  const [typed, cursor] = [el('span'), el('span', 'crtd-blink', '█')];
  page.append(typed, cursor);
  field.append(page, foot);

  // ── The printer ──
  const [how, has] = [el('span'), el('span')];
  const drawer = button('OPEN THE DRAWER', () => deps.openDrawer());
  const print = button('PRINT A COPY', () => startPrint());
  const right = el('div', 'crtk-col');
  right.append(pane('PRINTER', has, how, drawer, print), pane('THEN', el('span', '', 'BIND THE PAGES AT A WORKBENCH. ONLY YOU CAN PRINT MORE OF YOUR BOOK.'), el('span', 'crtd-dim', 'THE PRINTER MAKES ITS INK OUT OF THE CO₂ IN THE AIR.')));

  const status = el('div', 'crtk-status');
  root.append(file, left, field, right, status);

  let shown = '';
  function refresh(): void {
    const level = skillLevel(on!.skill);
    const is = manuscript(on!, level);
    const over = isWritten(is);
    if (over || is.goal === null) writes = false;
    if (document.activeElement !== name) name.value = is.title;
    name.disabled = is.goal === null;
    for (const { skill, b } of skills) {
      b.textContent = `${nameOfSkill(skill)} ${skillLevel(skill)}`;
      b.classList.toggle('on', skill === is.skill);
    }
    for (const { vol, b } of volumes) {
      b.textContent = volumeWords(manuscript({ skill: is.skill, vol }, level));
      b.classList.toggle('on', vol === is.vol);
    }
    go.textContent = writes ? 'STOP' : is.part > 0 && !over ? 'WRITE ON' : 'WRITE IT';
    go.disabled = over || is.goal === null;
    go.classList.toggle('on', writes);
    const text = is.goal === null ? '' : typedOf(is, is.part);
    if (text !== shown) {
      // (Somebody who has scrolled up reads there.)
      const below = page.scrollHeight - page.scrollTop - page.clientHeight < 40;
      typed.textContent = shown = text;
      if (below) page.scrollTop = page.scrollHeight;
    }
    cursor.style.display = over || is.goal === null ? 'none' : '';
    fill.style.width = `${(100 * is.part).toFixed(1)}%`;
    bar.setAttribute('aria-valuenow', `${Math.floor(100 * is.part)}`);
    words.textContent = pageWords(is, writes, level);
    const [state, n] = [printer(), paper()];
    has.textContent = `YOU HAVE ${n > 0 ? stacks(n) : 'NO PAPER'}`;
    const why = printerWords(state, n, is);
    how.textContent = prints ? 'PRINTING…' : why || `READY. THIS ONE TAKES ${stacks(volumeOf(is.vol).paper)}`;
    drawer.style.display = state === 'away' ? '' : 'none';
    print.disabled = prints !== null || why !== '';
    status.replaceChildren(...statusLine([['BOOK', `${nameOfSkill(is.skill)} ${is.vol}`], ['AUTHOR', me().name.toUpperCase()], ['STATUS', said || (prints ? 'PRINTING' : writes ? 'WRITING' : over ? 'WRITTEN' : 'READY')]]));
    deps.onPicture();
  }

  // ── Printing: the paper is used, and the pages are there, as the last sheet comes out ──
  function startPrint(): void {
    const is = manuscript(on!);
    if (prints || is.done === null || printerWords(printer(), paper(), is) !== '') return refresh();
    const n = volumeOf(is.vol).paper;
    const ms = printMs(n);
    prints = { book: { what: 'skill', skill: is.skill, vol: is.vol, to: is.done, title: is.title, by: me() }, paper: n, until: Date.now() + ms, told: tellPrinting(deps.itemId, ms, n) };
    sound ??= createPrinterSound();
    sound.print(ms);
    said = '';
    refresh();
  }
  function endPrint(words_: string): void {
    prints = null;
    sound?.dispose();
    sound = null;
    said = words_;
  }
  async function tendPrint(): Promise<void> {
    if (!prints) return;
    if (printer() !== 'ready') {
      stopPrinting(deps.itemId, prints.told);
      return endPrint('THE PRINTER IS GONE. NO PAPER WAS USED');
    }
    if (Date.now() < prints.until) return;
    const { book, paper: n } = prints;
    endPrint('');
    const is = await withPack(() => turnInto({ [PAPER]: n }, { [kindOfBook(book)]: 1 }));
    said = is ? 'PRINTED. THE PAGES ARE IN YOUR PACK: BIND THEM AT A WORKBENCH' : 'YOUR PACK HAS NO PAPER FOR IT ANY MORE';
  }

  // ── The clock and the keys ──
  let at = Date.now();
  let [keys, bonus] = [0, 0];
  const tick = (): void => {
    const now = Date.now();
    const ms = Math.min(GAP_MS, Math.max(0, now - at));
    at = now;
    if (writes) {
      const is = writeOn(on!, ms + bonus);
      if (is === true) said = 'IT IS WRITTEN. PRINT IT NOW';
      else if (is === null) [writes, said] = [false, 'THIS BROWSER CAN KEEP NOTHING'];
    }
    [keys, bonus] = [0, 0];
    void tendPrint().then(() => { if (!gone) refresh(); });
  };
  const timer = window.setInterval(tick, TICK_MS);
  field.addEventListener('keydown', (e) => {
    if (e.target !== field || e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key.length !== 1 && e.key !== 'Enter' && e.key !== 'Backspace') return;
    e.preventDefault();
    e.stopPropagation();
    if (!writes || e.repeat || keys >= (KEYS_A_SECOND * TICK_MS) / 1000) return;
    keys++;
    bonus += KEY_MS;
  });
  field.addEventListener('click', () => field.focus({ preventScroll: true }));
  const stops = [subscribePack(() => refresh()), subscribeDeskGear(() => refresh())];
  refresh();
  page.scrollTop = page.scrollHeight;
  field.focus({ preventScroll: true });

  return {
    escape: () => false,
    unmount() {
      gone = true;
      window.clearInterval(timer);
      for (const stop of stops) stop();
      if (prints) stopPrinting(deps.itemId, prints.told);
      endPrint('');
      host.classList.remove('cad');
      box.remove();
    },
  };
}
