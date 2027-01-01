/**
 * ⌨️ TYPE on the computer desk: the player writes a book there on something that they are good at, and prints it (Dorkmo, 2026-12-31: "Then
 * then the software might have a new program called Type. Then you might be shown options to write books for certain skills and at a what
 * level. … Then there might be a progress bar based on how high the skill or long the recipe. … Then you could print the books and bind
 * them at a workbench.").
 *
 * 📒 Or a recipe book (recipeBook.ts), of the yarns that they found and what they drew with KNIT-CAD and SEW-CAD: they pick what is in it, and it
 * takes the longer the more that is (recipeWriting.ts).
 *
 * 🖼️ Or a poster (posters.ts): that is made in no time, on a page of its own (crtPoster.ts), and printed in ink of a colour. 📰 And so is a
 * newspaper (news.ts, crtNews.ts). Those come out one at a time, or as a stack. ✉️ Or a letter to somebody, which comes out sealed (letters.ts,
 * crtLetter.ts). 🎟️ Or tickets, a strip of them at a time (tickets.ts, crtTicket.ts).
 *
 * The book writes itself for as long as TYPE is open, and goes on from there the next time (writingHere.ts): the words that appear are in
 * bookTexts.ts. Whoever hits keys meanwhile helps it along a little. A PRINTER that stands on the desk (deskItems.ts) prints it, on paper out of
 * the player's pack, and the pages go back into that: a workbench binds them (bookBench.ts).
 *
 * What it says is pinned by crtTypeApp.test.ts.
 */

import { PAPER } from './bookKinds';
import { LEAST_LEVELS, MAX_TITLE, VOLUMES, kindOfPrint, isSingle, minutesWords, nameOfSkill, paperOfBook, plainTitle, volumeOf, type Book, type Print, type Single, type VolumeNo } from './books';
import { typedOf } from './bookTexts';
import { button, el, ensureCadStyles, nameInput, pane, statusLine } from './crtCad';
import { inLines } from './coverPaint';
import { AMBER, type CrtScreenSurface } from './crtDeskScreen';
import { me } from './cratesHere';
import { mayUseDrawer, readDeskPlaces, stopPrinting, subscribeDeskGear, tellPrinting } from './deskGearDoc';
import { ORES, listed, oreName, oreOf, oreTotal, type SomeOre } from './ore';
import { packRoom, readPack, subscribePack, turnInto, withPack } from './orePack';
import { PIXEL_ADVANCE, PIXEL_LINE, drawPixelText } from './pixelFont';
import { createPrinterSound, type PrinterSound } from './printerSound';
import type { Named } from './crates';
import { mountLetterPage } from './crtLetter';
import { mountNewsPage } from './crtNews';
import { mountPosterPage, nameOfSingle, paintSheetOnTube, type SheetPage, type SheetPageDeps } from './crtPoster';
import { letterNow } from './lettersHere';
import { mountTicketPage } from './crtTicket';
import { newsNow } from './newsHere';
import { drafted, posterDraft } from './posterDraft';
import { needsOf } from './posters';
import { MOST_THINGS, thingKey, type Thing } from './recipeBook';
import { ownThings } from './recipesHere';
import { callRecipes, isWrittenDown, partOfThing, pickThing, recipeDraft, writeDown, type RecipeDraft } from './recipeWriting';
import { SKILLS } from './skills';
import { A_STRIP } from './tickets';
import { ticketNow, ticketsPrinted } from './ticketsHere';
import { skillLevel } from './skillsHere';
import { bestVolume, callIt, isWritten, manuscript, spanOf, writeOn, type Manuscript, type Which } from './writingHere';
import { spun, yarnName } from './yarn';

export interface CrtTypeDeps {
  itemId: string;
  /** The picture changed: paint the tube again. */
  onPicture(): void;
  /** Show the desk from above, with its drawer open. */
  openDrawer(): void;
  /** ✉️ Who is in this room, and the player's friends. */
  people(): readonly Named[];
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
let on: Which | 'recipes' | SheetOn | null = null;
/** What is one sheet, and made in no time. */
type SheetOn = Single['what'];
/** …as it would be printed now. */
const NOW: Readonly<Record<SheetOn, () => Single | null>> = { poster: () => drafted(posterDraft()), news: () => newsNow(), letter: () => letterNow(), ticket: () => ticketNow() };
const isOneSheet = (which: typeof on): which is SheetOn => typeof which === 'string' && which in NOW;
const sheetNow = (which: SheetOn): Single | null => NOW[which]();
let writes = false;
/** What else there is to write is on the left, or else what there is to choose for that. */
let menu = true;

/** The book on the screen, as far as it is. */
type Draft = Manuscript | RecipeDraft;
const draftOf = (which: Which | 'recipes'): Draft => (which === 'recipes' ? recipeDraft() : manuscript(which));
/** Is there something that they can write in it? Is all of it written? And what is there to print, if anything? */
const canWrite = (is: Draft): boolean => (is.what === 'skill' ? is.goal !== null : is.things.length > 0);
const isOver = (is: Draft): boolean => (is.what === 'skill' ? isWritten(is) : isWrittenDown(is));
function printed(is: Draft): Book | null {
  const by = me();
  if (is.what === 'recipes') return isWrittenDown(is) ? { what: 'recipes', things: is.things, title: is.title, by } : null;
  return is.done === null ? null : { what: 'skill', skill: is.skill, vol: is.vol, to: is.done, title: is.title, by };
}

// ── In words ─────────────────────────────────────────────────────────────────

/** What the button of a volume says. */
export function volumeWords({ vol, goal, done, part }: Pick<Manuscript, 'vol' | 'goal' | 'done' | 'part'>): string {
  const how = goal === null ? `FROM LEVEL ${volumeOf(vol).from + LEAST_LEVELS}` : isWritten({ goal, done }) ? (goal < volumeOf(vol).to ? `✓ UP TO ${goal}` : '✓') : part > 0 ? `${Math.floor(100 * part)}%` : '';
  return `${vol} · ${spanOf(vol)}${how ? `, ${how}` : ''}`;
}

/** What there is to say of the book on the screen, under its page. */
export function pageWords(is: Draft, writing: boolean, level: number): string {
  if (is.what === 'recipes') return recipeWords(is, writing);
  const skill = nameOfSkill(is.skill);
  if (is.goal === null) return `YOU WRITE THIS ONE ONCE YOU ARE AT LEVEL ${volumeOf(is.vol).from + LEAST_LEVELS} IN ${skill}. YOU ARE AT ${level}.`;
  const helps = `IT HELPS UP TO LEVEL ${is.goal}`;
  if (isWritten(is)) return `ALL OF IT IS WRITTEN. ${helps}.${is.goal < volumeOf(is.vol).to ? ' GET BETTER, AND YOU CAN WRITE MORE.' : ''}`;
  const left = `${minutesWords(is.left).toUpperCase()} TO GO`;
  if (writing) return `${Math.floor(100 * is.part)}%, ${left}, WHILE YOU SIT HERE. HITTING KEYS HELPS A LITTLE.`;
  return is.done !== null ? `WRITTEN UP TO LEVEL ${is.done}. BY NOW YOU COULD WRITE UP TO ${is.goal}, ${left}.` : `${helps}. ${left}.`;
}

function recipeWords(is: RecipeDraft, writing: boolean): string {
  if (is.things.length === 0) return `PICK WHAT IS IN IT: UP TO ${MOST_THINGS} OF THE YARNS THAT YOU FOUND AND OF WHAT YOU DREW WITH KNIT-CAD AND SEW-CAD.`;
  if (isWrittenDown(is)) return 'ALL OF IT IS WRITTEN. WHOEVER READS IT CAN MAKE THAT, TOO.';
  const left = `${minutesWords(is.left).toUpperCase()} TO GO`;
  return writing ? `${Math.floor(100 * is.part)}%, ${left}, WHILE YOU SIT HERE. HITTING KEYS HELPS A LITTLE.` : `WHOEVER READS IT CAN MAKE THAT, TOO. ${left}.`;
}
/** What the button of something that can go into a recipe book says; `part` of it is written. */
export function thingWords(thing: Thing, part: number): string {
  const is = 'yarn' in thing ? `YARN: ${yarnName(spun(thing.yarn)!.yarn)}` : 'knit' in thing ? `KNIT: ${thing.knit.name}` : `GARMENT: ${thing.cut.name}`;
  return `${is.toUpperCase()}${part >= 1 ? ', ✓' : part > 0 ? `, ${Math.floor(100 * part)}%` : ''}`;
}
export const NOTHING_OWN = 'NOTHING YET. MIX A YARN OF YOUR OWN AT A SPINNING MACHINE, OR DRAW SOMETHING WITH KNIT-CAD OR SEW-CAD.';

export type PrinterState = 'away' | 'locked' | 'ready';
/** What stands in the way of printing it, or '' for nothing: something that `takes` so many stacks of paper, or nothing yet. */
export function printerWords(printer: PrinterState, paper: number, takes: number | null): string {
  if (printer !== 'ready') return printer === 'locked' ? 'IT IS IN THE DRAWER, AND THAT IS LOCKED' : 'IT IS IN THE DRAWER. PUT IT ON THE DESK';
  if (takes === null) return 'THERE IS NOTHING TO PRINT YET';
  return paper < takes ? `THIS ONE TAKES ${stacks(takes)}. A WORKBENCH MAKES PAPER OF COTTON` : '';
}
const stacks = (n: number): string => `${n} STACK${n === 1 ? '' : 'S'} OF PAPER`;

/** 🖼️ All that one is printed of: paper, and for a poster what is in its ink. */
export const takesOf = (print: Print): SomeOre => (print.what === 'poster' || print.what === 'ticket' ? needsOf(print) : { [PAPER]: isSingle(print) ? 1 : paperOfBook(print) });
/** Is there room in the player's pack for that, once what it is made of is out of it? */
const roomFor = (takes: SomeOre, gives: SomeOre): boolean => oreTotal(oreOf(gives)) - oreTotal(oreOf(takes)) <= packRoom();
const NO_ROOM = 'THERE IS NO ROOM FOR SO MANY IN YOUR PACK';
/** …and how many of them that makes… */
const madeOf = (print: Print): number => (print.what === 'ticket' ? A_STRIP : 1);
/** …and for so many copies. */
export const timesMany = (takes: SomeOre, copies: number): SomeOre => Object.fromEntries(Object.entries(takes).map(([kind, n]) => [kind, n! * copies]));
/** As many as that come out in a stack. */
const STACK = 5;
/** What there is to do with them, by what they are. */
export const nowWhat = (is: Print, copies: number): string => (!isSingle(is) ? 'PRINTED. THE PAGES ARE IN YOUR PACK: BIND THEM AT A WORKBENCH'
  : is.what === 'ticket' ? `PRINTED. ${copies * A_STRIP} TICKETS ARE IN YOUR PACK, TO GIVE AWAY OR TO SWAP`
  : is.what === 'letter' ? 'PRINTED AND SEALED. IT IS IN YOUR PACK: GIVE IT TO THEM OR SEND IT FROM THE PACK PAGE OF YOUR PHONE'
  : `PRINTED. ${copies > 1 ? `ALL ${copies} ARE` : 'IT IS'} IN YOUR PACK: ${is.what === 'news' ? `GIVE ${copies > 1 ? 'THEM' : 'IT'} AWAY OR HANG ${copies > 1 ? 'ONE' : 'IT'} UP` : `HANG ${copies > 1 ? 'THEM' : 'IT'} UP`} FROM THE PACK PAGE OF YOUR PHONE`);
const inkOf = (takes: SomeOre) => ORES.filter(({ kind }) => (takes[kind] ?? 0) > 0);
/** …said: "1 STACK OF PAPER AND 1 COBALT ORE". */
export const takesWords = (takes: SomeOre): string => listed([stacks(takes[PAPER] ?? 0), ...inkOf(takes).map((ore) => `${takes[ore.kind]} ${oreName(ore, takes[ore.kind]!)}`)]).toUpperCase();
/** What of its ink isn't in the player's pack, or ''. */
export function inkWords(takes: SomeOre, pack: SomeOre): string {
  const none = inkOf(takes).filter(({ kind }) => (pack[kind] ?? 0) < takes[kind]!);
  return none.length > 0 ? `YOU HAVE NO ${listed(none.map((ore) => oreName(ore, 1))).replace(' and ', ' or ')} FOR THIS INK`.toUpperCase() : '';
}

/** What there is to do with one of them later, on the right of its page, and what its ink is made of. */
const THEN: Readonly<Record<SheetOn | 'book', string>> = {
  book: 'BIND THE PAGES AT A WORKBENCH. ONLY YOU CAN PRINT MORE OF YOUR BOOK.',
  poster: 'HANG IT UP FROM THE PACK PAGE OF YOUR PHONE, IN A ROOM THAT YOU MAY EDIT.',
  news: 'GIVE IT TO THE OTHERS FROM THE PACK PAGE OF YOUR PHONE: THEY READ IT THERE. OR HANG IT UP.',
  letter: 'ON THE PACK PAGE OF YOUR PHONE YOU GIVE IT TO THEM, OR PUT IT IN A CRATE THAT GOES TO THEIR STATION. WHOEVER BRINGS THAT CAN BE PAID FOR IT.',
  ticket: 'GIVE THEM AWAY FROM THE PACK PAGE OF YOUR PHONE, OR SWAP THEM. WHOEVER HAS ONE HANDS IT IN WHERE YOU ARE: THAT PUNCHES IT, AND YOU HEAR OF IT. EACH IS GOOD ONCE.',
};
/** What they are called on the line at the bottom. */
const CALLED: Readonly<Record<SheetOn, string>> = { poster: 'POSTER', news: 'NEWSPAPER', letter: 'LETTER', ticket: 'TICKET' };

/** TYPE on the desk's tube in the room: the page, and the bar under it. */
export function paintTypeOnTube(ctx: CrtScreenSurface, rect: { x: number; y: number; w: number; h: number }): void {
  if (isOneSheet(on)) return paintSheetOnTube(ctx, rect, sheetNow(on));
  const is = draftOf(on ?? { skill: SKILLS[0].skill, vol: 1 as VolumeNo });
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
.crtt-sheet { flex: 1; min-height: 0; display: flex; align-items: center; justify-content: center; padding: 8px; }
.crtt-sheet canvas { max-width: 100%; max-height: 100%; cursor: default; }
.crtk textarea { font: inherit; width: 100%; box-sizing: border-box; resize: none; padding: 2px 6px; background: ${AMBER.black}; color: ${AMBER.white}; border: 1px solid ${AMBER.mid}; scrollbar-width: thin; scrollbar-color: ${AMBER.dim} transparent; }
.crtk textarea:focus { outline: none; border-color: ${AMBER.white}; }
.crtt-write { flex: 1; min-height: 0; display: flex; flex-direction: column; }
.crtk .crtt-write textarea { flex: 1; min-height: 0; padding: 12px 16px; line-height: 1.35; border: 0; background: transparent; color: ${AMBER.hot}; text-transform: none; }
.crtt-to { flex: 1 1 8em; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; align-self: center; }
.crtt-foot { flex: none; padding: 8px 12px 10px; border-top: 1px solid ${AMBER.dim}; color: ${AMBER.white}; }
.crtt-list { display: flex; flex-direction: column; }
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
  let prints: { is: Print; copies: number; takes: SomeOre; until: number; told: number } | null = null;
  let gone = false;

  const printer = (): PrinterState => (readDeskPlaces(deps.itemId).printer.at === 'desk' ? 'ready' : mayUseDrawer(deps.itemId) ? 'away' : 'locked');

  // ── The title, and the button ──
  const file = el('div', 'crtk-file');
  const name = nameInput('What this book is called', MAX_TITLE, (to) => {
    if (on === 'recipes') callRecipes(to);
    else if (typeof on !== 'string') callIt(on!, to);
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
  const sheetDeps: SheetPageDeps = {
    changed: () => refresh(),
    told(words_) {
      said = words_;
      refresh();
    },
    done: () => field.focus({ preventScroll: true }),
  };
  const sheets: Readonly<Record<SheetOn, SheetPage>> = { poster: mountPosterPage(sheetDeps), news: mountNewsPage(sheetDeps), letter: mountLetterPage(sheetDeps, deps.people), ticket: mountTicketPage(sheetDeps) };
  const pages = Object.entries(sheets) as Array<[SheetOn, SheetPage]>;
  const all = (part: 'file' | 'left'): HTMLElement[] => pages.flatMap(([, page]) => page[part]);
  file.append(name, go, ...all('file'));

  // ── What it is about ──
  const pick = (to: NonNullable<typeof on>): void => {
    if (typeof on === 'string' || typeof to === 'string' ? on !== to : on!.skill !== to.skill || on!.vol !== to.vol) writes = false;
    on = to;
    said = '';
    menu = false;
    refresh();
    page.scrollTop = left.scrollTop = 0;
  };
  const skills = SKILLS.map(({ skill }) => ({ skill, b: button('', () => pick({ skill, vol: bestVolume(skill) })) }));
  const recipes = button('YARNS AND DRAWINGS', () => pick('recipes'));
  const singles = ([['poster', 'POSTER OR CALENDAR'], ['news', 'NEWSPAPER'], ['letter', 'LETTER'], ['ticket', 'TICKETS']] as const).map(([what, says]) => ({ what, b: button(says, () => pick(what)) }));
  const volumes = VOLUMES.map(({ vol }) => ({ vol, b: button('', () => { if (typeof on !== 'string') pick({ skill: on!.skill, vol }); }) }));
  const [levels, found] = [el('div', 'crtt-list'), el('div', 'crtt-list')];
  levels.append(...volumes.map(({ b }) => b));
  const [picksLevels, picksThings] = [pane('VOLUME AND LEVELS', levels), pane('PICK WHAT IS IN IT', found)];
  const left = el('div', 'crtk-col');
  const other = button('◂ SOMETHING ELSE', () => {
    menu = true;
    refresh();
    left.scrollTop = 0;
  });
  const choose = [pane('BOOK ON A SKILL', ...skills.map(({ b }) => b)), pane('RECIPE BOOK', recipes), pane('ONE SHEET', ...singles.map(({ b }) => b))];
  left.append(other, ...choose, picksLevels, picksThings, ...all('left'));
  /** What can go into a recipe book, as buttons; they stay the same ones for as long as nothing about them changes. */
  let things = '';
  function showThings(is: RecipeDraft): void {
    const own = ownThings();
    const all = own.map((thing) => ({ key: thingKey(thing), says: thingWords(thing, partOfThing(thing)), on: is.things.some((one) => thingKey(one) === thingKey(thing)) }));
    const now = JSON.stringify(all);
    if (now === things && found.childElementCount > 0) return;
    things = now;
    const at = found.contains(document.activeElement) ? [...found.children].indexOf(document.activeElement!) : -1;
    found.replaceChildren(...(all.length === 0 ? [el('span', 'crtd-dim', NOTHING_OWN)] : all.map(({ key, says, on: picked }) => {
      const b = button(says, () => {
        said = pickThing(key) ? '' : `NO MORE THAN ${MOST_THINGS} GO INTO ONE BOOK`;
        refresh();
      });
      b.classList.toggle('on', picked);
      b.setAttribute('aria-pressed', `${picked}`);
      return b;
    })));
    (found.children[at] as HTMLElement | undefined)?.focus({ preventScroll: true });
  }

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
  field.append(page, ...pages.map(([, { sheet }]) => sheet), foot);

  // ── The printer ──
  const [how, has] = [el('span'), el('span')];
  const drawer = button('OPEN THE DRAWER', () => deps.openDrawer());
  const [print, printMany] = [button('PRINT A COPY', () => startPrint(1)), button(`PRINT ${STACK}`, () => startPrint(STACK))];
  const right = el('div', 'crtk-col');
  const [then, ink] = [el('span'), el('span', 'crtd-dim')];
  right.append(pane('PRINTER', has, how, drawer, print, printMany), pane('THEN', then, ink));

  const status = el('div', 'crtk-status');
  root.append(file, left, field, right, status);

  let shown = '';
  const show = (all: readonly HTMLElement[], shown_: boolean): void => { for (const one of all) one.style.display = shown_ ? '' : 'none'; };
  function refresh(): void {
    const which = on!;
    const sheet = isOneSheet(which) ? which : null;
    show([name, go, page, foot], !sheet);
    for (const [one, { file, left, sheet: canvas }] of pages) {
      show([...file, canvas], one === sheet);
      show(left, one === sheet && !menu);
    }
    show(choose, menu);
    show([other], !menu);
    show([picksLevels], typeof which !== 'string' && !menu);
    show([picksThings], which === 'recipes' && !menu);
    recipes.classList.toggle('on', which === 'recipes');
    for (const { what, b } of singles) b.classList.toggle('on', sheet === what);
    then.textContent = THEN[sheet ?? 'book'];
    const strip = sheet === 'ticket';
    ink.textContent = sheet === 'poster' || strip ? 'THE PRINTER MAKES BLACK INK OUT OF THE CO₂ IN THE AIR, AND THE OTHERS OF ORE FROM YOUR PACK.' : 'THE PRINTER MAKES ITS INK OUT OF THE CO₂ IN THE AIR.';
    if (isOneSheet(which)) {
      writes = false;
      sheets[which].refresh();
    } else showBook(which);
    for (const { skill, b } of skills) {
      b.textContent = `${nameOfSkill(skill)} ${skillLevel(skill)}`;
      b.classList.toggle('on', typeof which !== 'string' && skill === which.skill);
    }
    const [state, pack, now] = [printer(), readPack(), nowOn()];
    const n = pack[PAPER] ?? 0;
    has.textContent = `YOU HAVE ${n > 0 ? stacks(n) : 'NO PAPER'}`;
    const takes = now && takesOf(now);
    const makes = now ? madeOf(now) : 1;
    const why = whyNot(state, pack, takes, makes);
    how.textContent = prints ? 'PRINTING…' : why || `READY. THIS ONE TAKES ${takesWords(takes!)}`;
    drawer.style.display = state === 'away' ? '' : 'none';
    print.disabled = prints !== null || why !== '';
    // (✉️ To write to somebody is to write to them once.)
    show([printMany], sheet !== null && sheet !== 'letter');
    [print.textContent, printMany.textContent] = [strip ? `PRINT ${A_STRIP}` : 'PRINT A COPY', `PRINT ${strip ? STACK * A_STRIP : STACK}`];
    printMany.disabled = print.disabled || whyNot(state, pack, takes && timesMany(takes, STACK), STACK * makes) !== '';
    const is = isOneSheet(which) ? null : draftOf(which);
    status.replaceChildren(...statusLine([
      is ? ['BOOK', plainTitle(is)] : [CALLED[which as SheetOn], now && isSingle(now) ? nameOfSingle(now).toUpperCase() : 'A NEW ONE'], ['AUTHOR', me().name.toUpperCase()],
      ['STATUS', said || (prints ? 'PRINTING' : writes ? 'WRITING' : is && isOver(is) ? 'WRITTEN' : 'READY')],
    ]));
    deps.onPicture();
  }
  function showBook(which: Which | 'recipes'): void {
    const is = draftOf(which);
    const level = is.what === 'skill' ? skillLevel(is.skill) : 0;
    const [over, can] = [isOver(is), canWrite(is)];
    if (over || !can) writes = false;
    if (document.activeElement !== name) name.value = is.title;
    name.disabled = !can;
    if (is.what === 'recipes') showThings(is);
    else {
      for (const { vol, b } of volumes) {
        b.textContent = volumeWords(manuscript({ skill: is.skill, vol }, level));
        b.classList.toggle('on', vol === is.vol);
      }
    }
    go.textContent = writes ? 'STOP' : is.part > 0 && !over ? 'WRITE ON' : 'WRITE IT';
    go.disabled = over || !can;
    go.classList.toggle('on', writes);
    const text = can ? typedOf(is, is.part) : '';
    if (text !== shown) {
      // (Somebody who has scrolled up reads there.)
      const below = page.scrollHeight - page.scrollTop - page.clientHeight < 40;
      typed.textContent = shown = text;
      if (below) page.scrollTop = page.scrollHeight;
    }
    cursor.style.display = over || !can ? 'none' : '';
    fill.style.width = `${(100 * is.part).toFixed(1)}%`;
    bar.setAttribute('aria-valuenow', `${Math.floor(100 * is.part)}`);
    words.textContent = pageWords(is, writes, level);
  }

  // ── Printing: the paper is used, and the pages are there, as the last sheet comes out ──
  /** What would come out now, and what stands in the way of that. */
  const nowOn = (): Print | null => (isOneSheet(on) ? sheetNow(on) : printed(draftOf(on!)));
  const whyNot = (state: PrinterState, pack: SomeOre, takes: SomeOre | null, gives = 1): string =>
    printerWords(state, pack[PAPER] ?? 0, takes && (takes[PAPER] ?? 0)) || (takes ? inkWords(takes, pack) || (roomFor(takes, { [PAPER]: gives }) ? '' : NO_ROOM) : '');
  function startPrint(copies: number): void {
    const is = nowOn();
    const takes = is && timesMany(takesOf(is), copies);
    if (prints || !is || !takes || whyNot(printer(), readPack(), takes, copies * madeOf(is)) !== '') return refresh();
    const n = takes[PAPER]!;
    const ms = printMs(n);
    prints = { is, copies, takes, until: Date.now() + ms, told: tellPrinting(deps.itemId, ms, n) };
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
    const { is, copies, takes } = prints;
    endPrint('');
    const gives = { [kindOfPrint(is)]: copies * madeOf(is) };
    const out = await withPack(() => (turnInto(takes, gives) ? '' : roomFor(takes, gives) ? `YOUR PACK HAS NO PAPER${Object.keys(takes).length > 1 ? ' OR INK' : ''} FOR IT ANY MORE` : NO_ROOM));
    if (!out && is.what === 'ticket') void ticketsPrinted(is, copies * A_STRIP);
    said = out || nowWhat(is, copies);
  }

  // ── The clock and the keys ──
  let at = Date.now();
  let [keys, bonus] = [0, 0];
  const tick = (): void => {
    const now = Date.now();
    const ms = Math.min(GAP_MS, Math.max(0, now - at));
    at = now;
    if (writes) {
      const is = on === 'recipes' ? writeDown(ms + bonus) : typeof on === 'string' ? false : writeOn(on!, ms + bonus);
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
  // (✉️ Or where they write on it themselves.)
  field.addEventListener('click', (e) => { if (!(e.target instanceof HTMLTextAreaElement)) field.focus({ preventScroll: true }); });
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
      for (const [, page] of pages) page.unmount();
      host.classList.remove('cad');
      box.remove();
    },
  };
}
