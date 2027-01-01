/**
 * 🖼️ What there is to say of posters (postersHere.ts): at one that hangs on a wall, and on the PACK page of the phone (packApp.ts). 📰 A newspaper
 * can be read there, too, by whoever was given one, 📜 and a diploma says whether whoever it names has signed it. 🪧 The same goes for signs, menus and
 * banners.
 *
 * Pure: strings in, HTML out. Pinned by postersHere.test.ts.
 */

import { monthName, stillToCome } from './almanac';
import type { PageKind } from './bookKinds';
import { nameOfSingle, type Sheet } from './books';
import type { Crate } from './crates';
import { outRefusal } from './cratePanel';
import { nameOfDegree, type Diploma } from './diplomas';
import type { Signed } from './diplomasHere';
import { escapeHtml as esc } from './htmlEscape';
import { PANEL_BAD, panelButton, panelChip, panelChips, panelLine, panelTitle } from './machinePanel';
import { dateOf } from './news';
import { JOBS_HEAD, MARKET_HEAD, NO_NEWS } from './newsPaint';
import { sheetImage } from './posterPaint';
import type { Fitted } from './blueprintsHere';
import { planAsks, planChip, planLines } from './planPanel';
import { nameOfSheet } from './posters';
import type { NotHung, takeDown } from './postersHere';
import { SKILLS } from './skills';

export interface PosterState {
  crate: Crate | null;
  /** null: nobody has told this game yet what is on it. */
  poster: Sheet | null;
  /** 📜 Whose word it is, if it is something that somebody signs. */
  signed?: Signed;
  /** What it looks like, for a screen on which this panel hides it (posterPaint.ts sheetImage). */
  image?: string;
  me: string;
  /** May the player edit the room? */
  edits: boolean;
  refused: string;
  now: number;
}

/** 📜 What a diploma says, and whose word it is. */
function diplomaLines({ to, skill, level, by, of, day }: Diploma, signed?: Signed): string[] {
  const [name, is] = [esc(by.name), SKILLS.find((one) => one.skill === skill)!.name];
  return [
    panelLine(`<b>${esc(to.name)} has reached level ${level} in ${is}: ${nameOfDegree(level)}</b>`, 'color:#e0e2ee;'), panelLine(`So says ${name}, who was at level ${of} in it on ${esc(dateOf(day))}.`),
    !signed?.genuine ? panelLine(`It isn’t signed with the key of ${name}, so anybody may have made it.`, PANEL_BAD)
      : signed.own ? panelLine('✓ You signed it.', 'color:#2fe6a0;')
        : signed.known !== null ? panelLine(`✓ Signed by ${esc(signed.known)}, whom you know.`, 'color:#2fe6a0;')
          : panelLine(`Signed by somebody who calls themselves ${name}. They are not among your contacts.`),
  ];
}

/** What is on one, in lines to read: with the days of a calendar by the clock of whoever reads it. */
export function sheetLines(sheet: Sheet, now: number, signed?: Signed): string[] {
  if (sheet.what === 'diploma') return diplomaLines(sheet, signed);
  const strong = (text: string): string => panelLine(`<b>${esc(text)}</b>`, 'color:#e0e2ee;');
  const list = (lines: readonly string[]): string => panelLine(lines.map(esc).join('<br>'));
  if (sheet.what === 'news') {
    const { title, head, story, day, market, jobs } = sheet;
    const box = (name: string, lines: readonly string[]): string[] => (lines.length > 0 ? [strong(name), list(lines)] : []);
    return [strong(title), panelLine(esc(dateOf(day))), strong(head), ...(story ? [panelLine(esc(story))] : []), ...(market.length + jobs.length > 0 ? [...box(MARKET_HEAD, market), ...box(JOBS_HEAD, jobs)] : [panelLine(NO_NEWS)])];
  }
  if (sheet.what === 'banner') return [strong(sheet.title)];
  if (sheet.what === 'guests') return [strong(sheet.title), panelLine(`A guest book, begun on ${esc(dateOf(sheet.day))}. Hang it up, and everybody who comes by can write in it.`)];
  if (sheet.what === 'plan') return planLines(sheet);
  if (sheet.what === 'sign') return [strong(sheet.title), ...(sheet.line ? [panelLine(esc(sheet.line))] : [])];
  if (sheet.what === 'menu') return [strong(sheet.title), list(sheet.dishes.map(({ name, price }) => `${name}${price ? `: ${price}` : ''}`))];
  const { title, line, month } = sheet;
  if (month === undefined) return [strong(nameOfSheet(sheet)), ...(title && line ? [panelLine(esc(line))] : [])];
  const rare = stillToCome(month, now);
  return [
    ...(title || line ? [strong(nameOfSheet(sheet)), ...(title && line ? [panelLine(esc(line))] : [])] : []), strong(monthName(month)),
    ...(rare.length > 0 ? [panelLine('Rare rocks, by your clock:'), list(rare.map((one) => `🌟 ${one[0].toUpperCase()}${one.slice(1)}`))] : [panelLine('No more rare rocks come this month.')]),
  ];
}
const TITLES: Readonly<Record<Sheet['what'], string>> = { poster: '🖼️ POSTER', news: '📰 NEWSPAPER', diploma: '📜 DIPLOMA', sign: '🪧 SIGN', menu: '🍹 MENU', banner: '🎉 BANNER', guests: '📒 GUEST BOOK', plan: '📐 BLUEPRINT' };
const titleOf = (sheet: Sheet | null): string => (sheet?.what === 'poster' && sheet.month !== undefined ? '🗓️ CALENDAR' : TITLES[sheet?.what ?? 'poster']);

export function posterPanelHtml({ crate, poster, signed, image = '', me, edits, refused, now }: PosterState): string {
  const mine = crate?.label.by.key === me;
  return [
    panelTitle(titleOf(poster)),
    image,
    poster ? sheetLines(poster, now, signed).join('') + (poster.what === 'diploma' ? '' : panelLine(`Printed by ${esc(poster.by.name)}.`))
      : panelLine('Your game does not know yet what is on this one.'),
    crate ? panelLine(mine ? 'You hung it up here.' : `${esc(crate.label.by.name)} hung it up here.`) : '',
    edits && crate ? panelButton('TAKE IT DOWN', 'down') + (mine ? '' : panelLine(`It is ${esc(crate.label.by.name)}’s, and waits for them on the PACK page of their phone then.`)) : mine ? panelLine('Who may edit this room can take it down.') : '',
    refused ? panelLine(refused, PANEL_BAD) : '',
  ].join('');
}

/** Why it doesn't come down. */
export const downRefusal = (why: NonNullable<Awaited<ReturnType<typeof takeDown>>>): string => ({
  coming: 'This room is still coming in: try again in a moment.', unsaved: 'This browser can keep nothing, so it stays there.',
  full: 'Your pack is full.', 'not yours': 'Only who may edit this room can take it down.',
}[why]);
/** Why it isn't hung up. */
export const hangRefusal = (why: NotHung): string => (why === 'gone' ? 'It is not in your pack any more.' : why === 'unsaved' ? 'This browser can keep nothing, so it stays in your pack.'
  : why === 'heavy' ? 'The ship can carry nothing more, not even a sheet of paper.' : why === 'many' ? 'There are as many posters in this room as there can be.' : why === 'no floor' ? 'There is no free place for it on a wall here.' : outRefusal(why, 'poster'));
export const HUNG = '🖼️ It hangs on the wall near you. Click it to look at it closely or to take it down, and move it in EDIT ROOM.';

/** What whoever takes one away in EDIT ROOM is told: null for their own. */
export const posterAwayWords = (whose: string | null): string => `🖼️ It is off the wall, and waits on the PACK page of ${whose === null ? 'your' : `${whose}’s`} phone.`;

export interface OwnPosters {
  /** In the player's pack, how many of each… */
  own: ReadonlyArray<{ kind: PageKind; poster: Sheet; signed?: Signed; copies: number }>;
  /** …and theirs that somebody took off the wall here. */
  down: ReadonlyArray<{ id: string; kind: PageKind; poster: Sheet; signed?: Signed }>;
  /** May they hang one up here? */
  hangs: boolean;
  /** The one that they look at from close by, or ''. */
  looks: PageKind | '';
  /** 📐 The blueprint that they may be about to build here, what comes of it, and why nothing did. */
  builds?: { kind: PageKind; fitted: Fitted | null; why: string };
  now: number;
}
/** How wide it is then, px: twice as many as it has dots of its own would not fit on a phone. */
const CLOSE = 256;
export function postersPart({ own, down, hangs, looks, builds, now }: OwnPosters): string {
  if (own.length + down.length === 0) return '';
  const row = (kind: PageKind, words: readonly string[], chips: readonly string[]): string =>
    `<div style="display:flex; gap:10px; align-items:flex-start;">${kind === looks ? '' : sheetImage(kind, 48)}<div style="flex:1 1 0; min-width:0; display:flex; flex-direction:column; gap:3px;">${words.map((line) => panelLine(line)).join('')}${chips.length > 0 ? panelChips(chips) : ''}</div></div>`;
  const about = (poster: Sheet, more = ''): string[] => [`<b>${esc(nameOfSingle(poster))}</b>${more}`, `${poster.what === 'news' ? `${esc(dateOf(poster.day))}, ` : ''}by ${esc(poster.by.name)}`];
  const look = (kind: PageKind): string => panelChip(kind === looks ? 'PUT IT AWAY' : 'LOOK AT IT', `look:${kind}`, kind === looks);
  const near = (kind: PageKind, poster: Sheet, signed?: Signed): string => (kind === looks ? sheetImage(kind, CLOSE) + sheetLines(poster, now, signed).join('') : '');
  return [
    panelTitle('🖼️ FOR A WALL'),
    ...own.map(({ kind, poster, signed, copies }) => row(kind, about(poster, copies > 1 ? ` · ${copies} COPIES` : ''), [look(kind), ...(hangs ? [...(poster.what === 'plan' ? [planChip(kind, builds?.kind === kind)] : []), panelChip('HANG IT UP', `hang:${kind}`)] : [])])
      + (hangs && poster.what === 'plan' && builds?.kind === kind ? planAsks(kind, poster, builds.fitted, builds.why) : '') + near(kind, poster, signed)),
    ...down.map(({ id, kind, poster, signed }) => row(kind, [...about(poster), 'It was taken off the wall here.'], [look(kind), ...(hangs ? [panelChip('HANG IT UP AGAIN', `rehang:${id}`)] : []), panelChip('TAKE IT', `unhang:${id}`)]) + near(kind, poster, signed)),
    hangs || own.length === 0 ? '' : panelLine('They are hung up by who may edit the room.'),
  ].join('');
}
