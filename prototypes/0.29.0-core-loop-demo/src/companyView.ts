/**
 * 🚀 The pages of the VENTURES app about companies: which ones the player is in, and for each one whose
 * its shares are, who manages it, what its shareholders are asked, what it sells, who may do what in its
 * modules, which modules those are, and what is in its stores here (companyStores.ts). What they show is in the
 * company's signed book (companyBook.ts); what the player taps is a line that their key signs into it
 * (companyBooks.ts). For what has to do with its shares on Chia the player's node is asked first (companyMoves.ts).
 *
 * HTML goes out and taps come in, by name: main.ts has the screen. So all of it can be tested without
 * one, by companyView.test.ts.
 */

import {
  ASKED_FOR, BIDS_FOR, BIDS_LATE, CLOSED_AFTER, HIRED_AFTER, MOST_BID, NAME_MAX, NEEDS, RIGHTS, SHARES, TURN,
  askToClose, askToFire, askToHire, askToSell, bidFor, canBeDecided, canBring, canStillSay, found, giveShares, isClosed, isEverybodys, isSelling, lend, letDo, managerOf, rightsWords, sayYes, turnAt,
  type Ask, type Company, type Line, type Me, type Owned, type Right, type Sale, type Written,
} from './companyBook';
import { askWords, companyBook, companyHere, companyLink, dayWords, forgetCompany, isOpen, isOwnHere, lookedFor, myCompanies, sign, watched } from './companyBooks';
import { mineOf } from './companyChain';
import { goThere, haveDecided, isOnItsWay, makeThem, sendOn, showMine, whyNot, type Done, type Move } from './companyMoves';
import { UNITS, type Doubt, type OnChia } from './companyOnChia';
import { giveModule, takeModule, toPayWith, toTakeHere } from './companyProperty';
import { allowanceIn, storesHere, storesLog } from './companyStores';
import { CARGO, cargoList, unitsWords } from './cargo';
import { contactFingerprint, listContacts } from './contacts';
import { getIdentityPub } from './keypair';
import { salesOpen } from './marketHomes';
import { agoWords } from './marketList';
import { listed, moreOre, noOre } from './ore';
import { paysOn } from './pay';
import { sharesWords } from './shares';
import { storesWords } from './storesPanel';
import { forgetStake, oldStakes, removeVenture, ventureRecord } from './ventures';

/** What the pages have to know of where the player is. */
export interface Here {
  /** The room; '' where there is none. */
  room: string;
  name: string;
  /** Does the player have its deed? And the newest line of that, once it is signed. */
  mine: boolean;
  deed?: string;
  /** Who was in this room, by their keys. */
  people: readonly { key: string; name: string }[];
  myName: string;
}

const DAY = 24 * 60 * 60_000;

// ── How it looks ─────────────────────────────────────────────────────────────

export const esc = (text: string): string => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
export const PILL =
  'display:inline-block; padding:2px 8px; border-radius:6px; font-size:9px; font-weight:700; cursor:pointer; background:rgba(212,168,75,0.10); border:1px solid rgba(212,168,75,0.3); color:#f0c060;';
export const RED = ' background:rgba(255,23,68,0.10); border-color:rgba(255,23,68,0.35); color:#ff8a80;';
export const FIELD =
  'flex:1; min-width:0; font-size:9px; padding:4px 6px; background:rgba(0,0,0,0.35); border:1px solid rgba(212,168,75,0.25); border-radius:5px; color:#f0c060;';
const GREEN = ' background:rgba(0,230,118,0.10); border-color:rgba(0,230,118,0.35); color:#69f0ae;';
export const heading = (text: string): string =>
  `<div style="font-size:10px; font-weight:800; letter-spacing:1px; color:rgba(212,168,75,0.95); margin-top:14px;">${text}</div>`;
export const small = (html: string): string => `<div style="font-size:9px; color:rgba(212,168,75,0.7); margin-top:3px;">${html}</div>`;
const line = (left: string, right = ''): string =>
  `<div style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-top:4px; font-size:10px;"><span style="min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${left}</span><span style="flex-shrink:0; display:flex; gap:4px; align-items:center; color:#f0c060;">${right}</span></div>`;
const faint = (text: string): string => `<span style="color:rgba(212,168,75,0.7);">${text}</span>`;
export const row = (tap: string, left: string, right: string, isHere = false): string =>
  `<button type="button" ${tap} style="display:flex; width:100%; justify-content:space-between; gap:8px; text-align:left; background:rgba(212,168,75,${isHere ? '0.06' : '0.04'}); border:1px solid rgba(212,168,75,${isHere ? '0.2' : '0.14'}); border-radius:8px; padding:8px 10px; margin-top:6px; color:#f0c060; cursor:pointer;"><span style="min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${left}${isHere ? ` <span style="color:rgba(212,168,75,0.7); font-size:9px;">· here</span>` : ''}</span><span style="flex-shrink:0; font-size:9px;">${right}</span></button>`;

/** Put a page on the screen. What the player is typing into stays as it is: any news paints the page anew. */
export function paint(view: HTMLElement, html: string): void {
  const at = document.activeElement;
  const typing = at instanceof HTMLInputElement && at.id && view.contains(at) ? { id: at.id, from: at.type === 'text' ? at.selectionStart : null } : null;
  view.innerHTML = html;
  const field = typing && document.getElementById(typing.id);
  if (!(field instanceof HTMLInputElement)) return;
  field.focus({ preventScroll: true });
  if (typing!.from !== null) field.setSelectionRange(typing!.from, typing!.from);
}

// ── What is open, and what was typed ─────────────────────────────────────────

/** The company whose page is open; '' for the list. */
let open = '';
/** What asks once more before it is signed, as nobody can take it back. `go`: what the player's node does then. */
let sure: { tap: string; ask: string; go?: () => Promise<Done> } | null = null;
let note = '';
/** …and when there is no more need to say that. */
let over: { note: string; is: () => boolean } | null = null;
/** Whom the player is about to say an amount for, that they may take out of its stores in a day: their key, or ''. */
let amountFor = '';
/** The module of the company's that they are about to ask the others to sell, by the line of its deed, or ''. */
let sellWhat = '';
/** …one of these. */
const AMOUNTS_A_DAY: readonly number[] = [10, 50, 200];
/** What the player's node is asked for just now, or sends, in words; '' for nothing. Until that is over nothing else is
 *  begun. */
let doing = '';
/** So that what comes back later is said only on the page that it is for. */
let visit = 0;
/** What is in the fields, by their ids. */
const typed = new Map<string, string>();

export const openCompany = (): string => open;
export function closeCompany(): void {
  open = '';
  forget();
}
function forget(): void {
  sure = null;
  note = amountFor = sellWhat = doing = '';
  visit += 1;
  typed.clear();
}
/** Is it one of these pages' own fields? */
export function companyTyped(field: { id: string; value: string }): boolean {
  if (!field.id.startsWith('company-')) return false;
  typed.set(field.id, field.value);
  const armed = sure;
  sure = null;
  return armed !== null; // it asked about something else
}

type Tap = { act: string; id?: string; who?: string; right?: string };
const tapOf = ({ act, id, who, right }: Tap): string =>
  [`data-company-act="${act}"`, ...Object.entries({ id, who, right }).flatMap(([name, value]) => (value ? [`data-${name}="${esc(value)}"`] : []))].join(' ');
const button = (words: string, tap: Tap, look = ''): string => {
  const isSure = sure?.tap === tapOf(tap);
  return `<button type="button" ${tapOf(tap)} style="${PILL}${isSure ? RED : look}">${isSure ? '⚠ CONFIRM' : words}</button>`;
};
/** What it asks, or what came of a tap. It stays in sight however far down the page the button is. */
const says = (): string => {
  const words = doing ? `⏳ ${doing}` : sure?.ask ?? (over?.note === note && over.is() ? '' : note);
  const card = 'position:sticky; top:-14px; z-index:2; padding:5px 7px; background:#1a1405; border:1px solid rgba(255,179,0,0.4); border-radius:6px; ';
  return `<div role="status" style="${words ? card : ''}font-size:9px; color:#ffb300; margin-top:4px; min-height:11px;">${esc(words)}</div>`;
};

// ── Who is who ───────────────────────────────────────────────────────────────

const me = (): Me => ({ key: getIdentityPub(), now: Date.now() });
const isMe = (key: string): boolean => key === getIdentityPub();
const nameOf = ({ names }: Company, key: string): string => listContacts().find(({ pub }) => pub === key)?.name ?? names.get(key) ?? 'Unknown-Clone';
/** With a piece of their key, since what they are called is theirs to pick. */
const who = (company: Company, key: string): string =>
  `${isMe(key) ? '⭐' : '👤'} ${esc(nameOf(company, key))}${isMe(key) ? ' (you)' : ''} ${faint(esc(contactFingerprint(key)))}`;
const can = (rights: readonly Right[]): string => listed(RIGHTS.filter(({ right }) => rights.includes(right)).map(({ name }) => name));

/** Everybody the player can name: who is in it, who was in this room, their contacts. */
function people(company: Company, here: Here): Map<string, string> {
  const all = new Map<string, string>();
  for (const { key, name } of here.people) all.set(key, name);
  for (const key of company.names.keys()) all.set(key, nameOf(company, key));
  for (const { pub, name } of listContacts()) all.set(pub, name);
  all.delete(getIdentityPub());
  return new Map([...all].sort(([, a], [, b]) => a.localeCompare(b)));
}
/** A list to pick one of them from. */
function pick(id: string, company: Company, here: Here, but: (key: string) => boolean = () => false, first: readonly [key: string, name: string][] = []): string {
  const options = [...first, ...people(company, here)].filter(([key]) => !but(key));
  const picked = typed.get(id);
  return `<select id="${id}" style="${FIELD}"><option value="">${options.length ? 'Pick somebody' : 'Nobody to pick'}</option>${options
    .map(([key, name]) => `<option value="${esc(key)}"${key === picked ? ' selected' : ''}>${esc(name)} · ${esc(contactFingerprint(key))}</option>`).join('')}</select>`;
}
const fields = (...html: string[]): string => `<div style="display:flex; gap:4px; margin-top:4px; align-items:center;">${html.join('')}</div>`;

/** Is the room the player is in lent to it, by whom, and since when? */
const lendingHere = ({ room, deed }: Here): { company: Company; at: number; by: string } | null => {
  const company = companyHere();
  const word = company?.lent.find((one) => one.on && one.room === room && (deed === undefined || one.deed === deed));
  return company && word ? { company, at: word.at, by: word.by } : null;
};

/** Which shares of the player's haven't said yes to it? */
const canSayYes = (company: Company, ask: Ask): boolean => canStillSay(company, ask, getIdentityPub()) > 0;
const waiting = (company: Company): number => company.asks.filter((ask) => canSayYes(company, ask)).length;

// ── The list ─────────────────────────────────────────────────────────────────

/** The companies the player is in, the one that the room they are in is lent to, and those that they looked up. */
export function companyRows(): string {
  const there = companyHere();
  const [mine, others] = [myCompanies(), watched()];
  const rows = [...(there && ![...mine, ...others].some(({ id }) => id === there.id) ? [there] : []), ...mine, ...others].map((company) => {
    const [shares, votes] = [company.shares.get(getIdentityPub()) ?? 0, waiting(company)];
    const mayI = managerOf(company, getIdentityPub(), Date.now()) ? 'MANAGER' : can(company.may.get(getIdentityPub())?.rights ?? []);
    const sales = salesOpen(company, Date.now()).length;
    const right = [votes ? `<span style="color:#ffb300;">${votes === 1 ? 'A VOTE WAITS' : `${votes} VOTES WAIT`}</span>` : '', shares ? sharesWords(shares) : '', mayI, sales ? `${sales} FOR SALE` : '', others.includes(company) ? 'LOOKED UP' : '']
      .filter(Boolean).join(' · ');
    return row(tapOf({ act: 'open', id: company.id }), `🚀 ${esc(company.name)}`, right, company.id === there?.id);
  });
  const known = new Set(mine.flatMap(({ was }) => was ?? []));
  const old = oldStakes().filter(({ id }) => !known.has(id)).map(({ id, name }) => row(tapOf({ act: 'open', id }), `🚀 ${esc(name)}`, 'OLD RECORD'));
  const looked = lookedFor().length;
  return [
    rows.length + old.length ? '' : small('You are in no company yet. Found one below, or ask somebody who is in one to give you shares.'),
    ...rows, ...old,
    looked ? small(`🔎 Looking for ${looked === 1 ? 'a company' : `${looked} companies`} by the link you pasted. It shows up once somebody who is in it plays at the same time as you.`) : '',
  ].join('');
}

/** …what is under it: founding one, and what the room has of one from before. */
export function companyBlocks(here: Here): string {
  return `${heading('FOUND A COMPANY')}
    ${small(`It has ${SHARES} shares, and all of them are yours to begin with. Give some away to bring others in, and lend it modules, so that several can build and fly there.`)}
    ${fields(`<input type="text" id="company-name" maxlength="${NAME_MAX}" placeholder="what it is called" value="${esc(typed.get('company-name') ?? '')}" style="${FIELD} font-size:10px; padding:5px 8px;">`, button('🖋 FOUND IT', { act: 'found' }))}
    ${open ? '' : says()}
    ${oldRecord(here)}`;
}

/** A company's plain record in this room, from before books: nothing goes by it any more (ventures.ts). */
function oldRecord(here: Here): string {
  const old = ventureRecord();
  if (!old) return '';
  const again = myCompanies().find(({ was }) => was === old.id);
  const isFounder = isMe(old.founderPub) && old.isOffice;
  const split = Object.entries(old.shares).map(([key, shares]) => `${esc(old.holderNames[key] ?? 'Unknown-Clone')} ${shares}`).join(', ');
  const how = again
    ? `Its book is signed. ${here.mine ? 'Open 🚀 ' : 'Whoever has this module can open 🚀 '}${esc(again.name)} above to lend it this module again.`
    : isFounder
      ? `It says that you founded it, and whose its shares are (${split}). If that is right, sign its book: everybody keeps their shares, and may build and fly in its modules as before.`
      : 'Its founder can sign its book, in the module where they founded it. Then everybody keeps their shares.';
  return `${heading('OLD COMPANY RECORD')}
    ${small(`This module has a record of 🚀 <b>${esc(old.name)}</b> from before companies had a signed book. Anybody could write one, so it opens nothing any more. ${how}`)}
    <div style="display:flex; gap:4px; margin-top:6px;">
      ${isFounder && !again ? button('🖋 SIGN ITS BOOK', { act: 'renew', id: old.id }, GREEN) : ''}
      ${here.mine ? button('REMOVE THE RECORD', { act: 'drop', id: old.id }) : ''}
    </div>`;
}

// ── A company's page ─────────────────────────────────────────────────────────

/** The page that is open; null for the list. */
export function companyPage(here: Here): string | null {
  if (!open) return null;
  const back = button('← ALL COMPANIES', { act: 'back' });
  const top = (name: string, under: string): string =>
    `${back}<div style="font-size:14px; font-weight:800; color:#f0c060; margin-top:8px;">🚀 ${esc(name)}</div><div style="font-size:9px; color:rgba(212,168,75,0.8); margin-top:2px;">${under}</div>`;
  const company = companyBook(open);
  if (!company) {
    const old = oldStakes().find(({ id }) => id === open);
    if (!old) {
      closeCompany();
      return null;
    }
    return `${top(old.name, `You had ${sharesWords(old.myShares)} in it`)}
      ${small('This company is from before companies had a signed book, and its shares open nothing any more. Its founder can sign its book in the module where they founded it. Then you have your shares again, once you were there.')}
      <div style="margin-top:8px;">${button('TAKE IT OFF THE LIST', { act: 'forget', id: old.id })}</div>`;
  }
  return [
    top(company.name, `Founded by ${esc(nameOf(company, company.founder))}, ${new Date(company.foundedAt).toLocaleDateString()} · ${SHARES} shares`),
    says(),
    closedPart(company),
    asksPart(company),
    salesPart(company),
    sharesPart(company, here),
    chiaPart(company),
    managersPart(company, here),
    mayPart(company, here),
    storesPart(company),
    modulesPart(company, here),
    closePart(company, here),
    linkPart(company),
    watched().some(({ id }) => id === company.id) ? `<div style="margin-top:8px;">${button('TAKE IT OFF THE LIST', { act: 'forget', id: company.id })}</div>` : '',
  ].join('');
}

function closedPart(company: Company): string {
  const { closes } = company;
  if (!closes) return '';
  const isDone = isClosed(company, Date.now());
  const rest = `to ${isMe(closes.who) ? 'you' : esc(nameOf(company, closes.who))}: its modules, and what is in its crates.`;
  return `${heading(isDone ? 'IT IS CLOSED' : 'IT IS BEING CLOSED')}
    ${small(isDone ? `Its shareholders closed it on ${dayWords(closes.at)}. What is left of it goes ${rest}` : `Its shareholders have decided that. On ${dayWords(closes.at)} it has no managers any more, and what is left of it goes ${rest}`)}
    ${takeButton(company, false)}`;
}

/** …the module the player is in, where it is theirs to take now. */
function takeButton(company: Company, isSold: boolean): string {
  const take = toTakeHere();
  if (take?.company.id !== company.id || (take.price !== undefined) !== isSold) return '';
  const has = take.price && toPayWith(take.price);
  if (!has || has.units >= take.price!.units) return `<div style="margin-top:6px;">${button(take.price ? `🏠 PAY ${unitsWords(take.price.good, take.price.units).toUpperCase()} AND TAKE IT` : '🏠 TAKE THIS MODULE', { act: 'take' }, GREEN)}</div>`;
  return small(`To pay, bring ${unitsWords(take.price!.good, take.price!.units)} here, in crates of yours with nothing else in them. ${has.units ? `There are ${has.units} so far.` : ''}`);
}

/** What was decided to be sold, and can still be bid for or taken. */
function salesPart(company: Company): string {
  const now = Date.now();
  const selling = company.asks.flatMap(({ id, sale }) => (sale && isSelling(sale, now) ? [{ id, sale }] : []));
  if (!selling.length) return '';
  return heading('FOR SALE') + selling.map(({ id, sale }) => {
    const { name, good, least, bids, until } = sale;
    const canBid = now <= until!;
    const field = `company-bid-${id}`;
    const turn = turnAt(sale, now);
    const how = canBid
      ? `Everybody can bid until ${dayWords(until!)}, for ${unitsWords(good, least)} at least. The highest bid has it, from ${dayWords(until! + BIDS_LATE)} on.`
      : !bids.length ? 'Nobody bid for it.'
        : !turn ? `The bids are over. From ${dayWords(until! + BIDS_LATE)} on the highest one has it, should no other come in late from a computer that was out of touch.`
          : `${isMe(turn.by) ? 'You have' : `${esc(nameOf(company, turn.by))} has`} until ${dayWords(turn.until)} to pay ${unitsWords(good, turn.units)} there, in crates, and take it over. Then it is the next one's turn.`;
    return `${line(`🏠 ${esc(name)}`, bids.length ? esc(unitsWords(good, bids[0].units)) : 'no bid yet')}
      ${bids.map(({ by, units }) => small(`${unitsWords(good, units)} · ${who(company, by)}`)).join('')}
      ${canBid && !isMe(bids[0]?.by ?? '') ? fields(`<input type="number" id="${field}" min="${Math.max(least, (bids[0]?.units ?? 0) + 1)}" max="${MOST_BID}" placeholder="units" value="${esc(typed.get(field) ?? '')}" style="${FIELD}">`, button(`BID ${esc(goodName(good).toUpperCase())}`, { act: 'bid', id })) : ''}
      ${small(how)}${turn && isMe(turn.by) ? takeButton(company, true) : ''}`;
  }).join('');
}
const goodName = (good: string): string => CARGO.find(({ kind }) => kind === good)?.many ?? good;

function asksPart(company: Company): string {
  const shown = company.asks.filter(({ state }, i) => state === 'open' || i < 5);
  if (!shown.length) return '';
  const now = Date.now();
  return heading('ASKED') + shown.map((ask) => {
    const words = esc(`${askWords(ask.k, nameOf(company, ask.who), ask.sale).replace(/^s/, 'S')}?`);
    if (ask.state !== 'open') return line(faint(words), faint(ask.state === 'passed' ? outcome(company, ask, now) : 'NOT ENOUGH SAID YES'));
    const part = Math.min(100, (ask.count / ask.needs) * 100);
    return `<div style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-top:4px; font-size:10px;"><span>${words}</span>${canSayYes(company, ask) ? button('SAY YES', { act: 'yes', id: ask.id }, GREEN) : ''}</div>
      <div style="height:4px; border-radius:2px; background:rgba(212,168,75,0.15); margin-top:4px;"><div style="height:4px; border-radius:2px; width:${part.toFixed(1)}%; background:#69f0ae;"></div></div>
      ${small(`${ask.count} of ${SHARES} shares say yes, ${ask.needs} are needed. Asked by ${esc(nameOf(company, ask.by))}, open until ${dayWords(ask.at + ASKED_FOR)}.`)}
      ${enough(company, ask, now)}`;
  }).join('');
}
/** Once its shares are on Chia something is decided as soon as that is there, too. */
function enough(company: Company, ask: Ask, now: number): string {
  const [one, ...more] = (ask.waits ?? []).filter((wait) => isOnItsWay(wait, now)).sort((a, b) => Number(isMe(b.by)) - Number(isMe(a.by)));
  if (one && isMe(one.by)) return small('⏳ That it is decided is on its way to Chia. It counts as soon as it is there.');
  const isEnough = canBeDecided(company, ask);
  if (!one && !isEnough) return '';
  const canI = isEnough && company.shares.has(getIdentityPub()) && paysOn() !== null;
  // (Anybody with a share can say that it is on its way. So nobody has to wait for what others say.)
  const words = one
    ? `⏳ ${esc(nameOf(company, one.by))} ${more.length ? 'and others say' : 'says'} that this is on its way to Chia. It counts as soon as it is there.${canI ? ' If that takes too long, have it decided yourself.' : ''}`
    : 'Enough shares say yes. It counts as soon as somebody with a share has it on Chia that this is decided.';
  return `${small(words)}${canI ? `<div style="margin-top:4px;">${button('⛓ HAVE IT DECIDED', { act: 'decide', id: ask.id }, one ? '' : GREEN)}</div>` : ''}`;
}
function outcome(company: Company, { passed, sale }: Ask, now: number): string {
  if (sale?.taken) return `SOLD to ${esc(nameOf(company, sale.taken.by))}`;
  return sale && !isSelling(sale, now) ? 'NOBODY TOOK IT' : `✓ YES, ${agoWords(passed!, now)}`;
}

/** Is there one of the player's numbered shares that doesn't wait to go to Chia? */
const hasFree = ({ hands, going }: Company): boolean => hands.some(({ who: key }, i) => isMe(key) && !going.has(i + 1));

/** What this game can't tell for now, and why. */
const cantRead = ({ chia }: Company): string =>
  `⚠️ ${chia ? 'Its shares are' : 'Its shares may be'} on Chia's test network. ${paysOn() ? 'Your node has not read there yet how they stand, or can\'t just now.' : 'Your node doesn\'t run on that one, so this game can\'t read how they stand.'} What it says here is the last that this game knows.`;

function sharesPart(company: Company, here: Here): string {
  const { chia, shares: all, moving } = company;
  const mine = all.get(getIdentityPub()) ?? 0;
  const rest = chia ? SHARES - [...all.values()].reduce((sum, shares) => sum + shares, 0) : 0;
  const isOnWay = paysOn() !== null && moving?.moved !== undefined && isOnItsWay(moving.moved);
  return `${heading('SHARES')}
    ${company.unread && !isOnWay ? small(cantRead(company)) : ''}
    ${[...all].map(([key, shares]) => line(who(company, key), String(shares))).join('')}
    ${rest > 0 ? line(faint('👛 in wallets that nobody has shown here, or for sale in parts'), String(+rest.toFixed(3))) : ''}
    ${chia ? sendPart(company, chia) : mine && !company.unread && hasFree(company) ? `${fields(`<input type="number" id="company-shares" min="1" max="${mine}" placeholder="#" value="${esc(typed.get('company-shares') ?? '')}" style="${FIELD} width:44px; flex:0 0 auto;">`, pick('company-give-to', company, here), button('GIVE', { act: 'give' }))}
    ${small('A share is a vote, and lets nobody do anything by itself. What a share has said yes to stays said, whoever has it later. You can pick whoever was in this room, and your CONTACTS.')}` : ''}`;
}

/** The shares in the player's own wallet, and sending some of them on. */
function sendPart(company: Company, { asset, wallets }: OnChia): string {
  const own = mineOf(company.id);
  if (company.unread || !paysOn() || own?.asset !== asset || !own.units) return '';
  const isShown = wallets.some(({ who: key, home }) => isMe(key) && home === own.home);
  const [has, free] = [own.units / UNITS, own.free / UNITS];
  const to = new Map([...wallets].reverse().filter(({ who: key }) => !isMe(key)).map(({ who: key }) => [key, nameOf(company, key)]));
  const picked = typed.get('company-send-to');
  const options = [...to].map(([key, name]) => `<option value="${esc(key)}"${key === picked ? ' selected' : ''}>${esc(name)} · ${esc(contactFingerprint(key))}</option>`).join('');
  return `${isShown ? '' : `${small(`👛 There ${has === 1 ? 'is' : 'are'} ${sharesWords(has)} of it in your wallet. ${has < 1 ? 'It takes a whole one to have a vote.' : `Show the others that ${has === 1 ? 'it is' : 'they are'} yours, and you have a vote with ${has === 1 ? 'it' : 'them'}.`}`)}${has < 1 ? '' : `<div style="margin-top:4px;">${button(has === 1 ? '👛 IT IS MINE' : '👛 THEY ARE MINE', { act: 'mine' }, GREEN)}</div>`}`}
    ${fields(`<input type="number" id="company-shares" min="1" max="${free}" placeholder="#" value="${esc(typed.get('company-shares') ?? '')}" style="${FIELD} width:44px; flex:0 0 auto;">`,
    `<select id="company-send-to" style="${FIELD}"><option value="">${to.size ? 'Pick somebody' : 'Nobody to pick'}</option>${options}</select>`, button('SEND', { act: 'send' }))}
    ${fields(`<input type="text" id="company-send-address" maxlength="100" placeholder="or the address of any wallet" value="${esc(typed.get('company-send-address') ?? '')}" style="${FIELD}">`)}
    ${small(`A share is a vote, and lets nobody do anything by itself. You can pick whoever has shown their wallet here. Anybody else can tell you their address: it is in the Bank.${free < has ? ` ${sharesWords(+(has - free).toFixed(3))} of yours can't be sent now: they are on offer, or on their way.` : ''}`)}`;
}

/** Its shares on Chia, or on their way there. */
function chiaPart(company: Company): string {
  const { chia, moving, founder, shares, doubts } = company;
  const warnings = doubts.map((doubt) => small(`⚠️ ${esc(doubtWords(company, doubt))}`)).join('');
  if (chia) {
    return `${heading('ON CHIA')}
      ${small(`They are on Chia's test network as ${esc(chia.code)} since ${dayWords(chia.at)}. Everybody reads the same of them there, and each is in the wallet of whoever has it.${paysOn() ? ' They are bought and sold on the MARKET, at a computer desk.' : ''}`)}
      ${chia.isFirst ? '' : small(`⚠️ This is NOT THE FIRST ${esc(chia.code)}: another company had this short name before.`)}${warnings}
      <div style="margin-top:4px;">${button('📋 COPY WHAT A WALLET KNOWS THEM BY', { act: 'asset', id: chia.asset })}</div>`;
  }
  const [mine, now] = [shares.get(getIdentityPub()) ?? 0, Date.now()];
  const isFounder = isMe(founder);
  if (!moving || !paysOn()) {
    // (Nothing is there, and nothing can be done about it.)
    if (!paysOn() || (!mine && !isFounder)) return warnings && heading('ON CHIA') + warnings;
    const canBegin = mine > 0 && (isFounder || !shares.has(founder));
    return `${heading('ON CHIA')}
      ${small('So far its shares are in this book alone, which is for friends: somebody could sign the same share over to two others. On Chia\'s test network everybody reads the same of them, so anybody can have some. Each is in the wallet of whoever has it there, and has a vote as before. There is no way back.')}
      ${canBegin ? shortName('PUT THEM ON CHIA') : small(shares.has(founder) ? `${esc(nameOf(company, founder))} founded it, and can begin with that.` : 'Those who have shares can begin with that.')}${warnings}`;
  }
  const { code, who: joined, until, moved } = moving;
  const lacks = [...shares].filter(([key, has]) => (joined.get(key) ?? 0) < has);
  const all = isEverybodys(moving);
  const [why, isLate] = [moved && whyNot(moved.line), !moved || !isOnItsWay(moved, now)];
  const isIn = mine > 0 && !hasFree(company);
  const state = !all
    ? `Its shares are to go to Chia's test network as ${esc(code)}, each to the wallet of whoever has it, as soon as everybody says so. ${listed(lacks.map(([key, has]) => `${isMe(key) ? 'You' : esc(nameOf(company, key))} (${has})`))} ${lacks.length === 1 && !isMe(lacks[0][0]) ? 'has' : 'have'} not yet. There is time until ${dayWords(until)}.`
    : !isLate
      ? `⏳ Its shares are on their way to Chia's test network, as ${esc(code)}.`
      : moved
        ? `${why ? `Its shares are not on Chia's test network as ${esc(code)} yet.` : `Its shares should be on Chia's test network as ${esc(code)} by now, and are not.`} ${isFounder ? 'Try it again.' : `${esc(nameOf(company, founder))} can try it again.`}`
        : `Everybody says that their shares go to Chia's test network, as ${esc(code)}. Now ${isFounder ? 'you have' : `${esc(nameOf(company, founder))} has`} to make them there, by ${dayWords(until)}.`;
  return `${heading('ON CHIA')}
    ${small(state)}${why ? small(`⚠️ ${esc(why)}`) : ''}${warnings}
    ${isIn && !all ? small('Yours are among them. Until then you can\'t give them away or say yes with them.') : ''}
    <div style="display:flex; flex-wrap:wrap; gap:4px; margin-top:4px;">
      ${mine > (joined.get(getIdentityPub()) ?? 0) ? button(`👛 YES, MINE GO THERE AS ${esc(code)}`, { act: 'go-there', id: code }, GREEN) : ''}
      ${all && isFounder && isLate ? button(moved ? '⛓ TRY IT AGAIN' : `⛓ MAKE THE ${SHARES} SHARES`, { act: 'make' }, GREEN) : ''}
    </div>
    ${isFounder && mine > 0 && isLate ? shortName('ANOTHER SHORT NAME') : ''}`;
}
/** A field for what they are called there. */
const shortName = (words: string): string => `${fields(
  `<input type="text" id="company-code" maxlength="5" placeholder="short name, 3 to 5 letters" value="${esc(typed.get('company-code') ?? '')}" style="${FIELD} text-transform:uppercase;">`,
  button(words, { act: 'go-there' }),
)}`;

/** What speaks against buying shares in it. */
export function doubtWords(company: Company, doubt: Doubt): string {
  const on = dayWords(doubt.at);
  switch (doubt.k) {
    case 'before':
      return `Whoever founded it made other shares for it before these, on ${on}, by something that this game has never heard of. It may be those that count.`;
    case 'unheard':
      return `Something was decided in it on ${on} that this game has not heard of. Somebody who is in it can tell.`;
    case 'twice':
      return `${nameOf(company, doubt.by)} also signed ${sharesWords(doubt.shares)} over to ${nameOf(company, doubt.to)}, on ${on}, before these went to Chia. That came to nothing there.`;
    case 'left-out':
      return `Whoever founded it made the shares on Chia without ${nameOf(company, doubt.to)}, who had ${doubt.shares} of them since ${on}. This game goes by the book, and not by those.`;
  }
}

function managersPart(company: Company, here: Here): string {
  const now = Date.now();
  const mine = company.shares.get(getIdentityPub()) ?? 0;
  const rows = company.managers.map(({ who: key, id, from }) => {
    const asked = company.asks.some(({ k, state, who: about }) => k === 'fire' && state === 'open' && about === key);
    const since = id === company.id ? 'founder' : from > now ? `from ${dayWords(from)}` : '';
    return line(`${who(company, key)}${since ? ` ${faint(`· ${since}`)}` : ''}`, mine && !asked ? button('REMOVE', { act: 'fire', who: key }) : '');
  });
  return `${heading('MANAGERS')}
    ${rows.length ? rows.join('') : small('Nobody manages it now.')}
    ${mine ? fields(pick('company-hire', company, here, (key) => company.managers.some(({ who: is }) => is === key), [[getIdentityPub(), `${here.myName} (you)`]]), button('APPOINT', { act: 'hire' })) : ''}
    ${small(`They may do everything in the company's modules and with its crates, and say who else may do what. ${NEEDS.hire} of ${SHARES} shares appoint one, which counts after ${HIRED_AFTER / 3_600_000} hours, and ${NEEDS.fire} remove one at once.`)}`;
}

function mayPart(company: Company, here: Here): string {
  const now = Date.now();
  const isManager = managerOf(company, getIdentityPub(), now) !== undefined;
  const manages = (key: string): boolean => managerOf(company, key, now) !== undefined;
  const all = [...company.may].filter(([key, { rights }]) => rights.length && !manages(key));
  const rows = all.map(([key, may]) => {
    const has = (right: Right): boolean => may.rights.includes(right);
    return line(who(company, key), isManager ? '' : rightsWords(may)) + (isManager ? `<div style="display:flex; flex-wrap:wrap; gap:4px; margin-top:3px;">${RIGHTS.map(({ right, name }) =>
      button(`${has(right) ? '✓' : '✗'} ${name}${right === 'stores' && has(right) ? ` ${may.day} A DAY` : ''}`, { act: 'let', who: key, right }, has(right) ? GREEN : '')).join('')}</div>` : '') + amounts(key);
  });
  /** To say how much, once they tapped STORES for somebody. */
  function amounts(key: string): string {
    if (!isManager || !key || key !== amountFor) return '';
    const day = company.may.get(key)?.day ?? 0;
    return `${small(`How many units can ${esc(people(company, here).get(key) ?? nameOf(company, key))} take out of its crates in a day?`)}
      <div style="display:flex; flex-wrap:wrap; gap:4px; margin-top:3px;">${[0, ...AMOUNTS_A_DAY].map((units) => button(units ? String(units) : 'NONE', { act: 'day', who: key, id: String(units) }, units === day ? GREEN : '')).join('')}</div>`;
  }
  return `${heading('WHO MAY DO WHAT')}
    ${rows.length ? rows.join('') : small('Nobody but the managers may do anything yet.')}
    ${isManager ? fields(pick('company-let', company, here, (key) => manages(key) || (company.may.get(key)?.rights.length ?? 0) > 0), ...RIGHTS.map(({ right, name }) => button(`+ ${name}`, { act: 'let', right }))) : ''}
    ${all.some(([key]) => key === amountFor) ? '' : amounts(amountFor)}
    ${small(RIGHTS.map(({ name, says: what }) => `<b>${name}</b>: ${what}.`).join(' '))}`;
}

/** So much of what was done with its crates here is shown. */
const LOG_SHOWN = 6;
function storesPart(company: Company): string {
  const [crates, { day, left }, now] = [storesHere(company.id), allowanceIn(company), Date.now()];
  const has = cargoList(crates.reduce((sum, { ore }) => moreOre(sum, ore), noOre()));
  const mine = day === 0 || day === Infinity ? '' : ` You can take ${left} of ${day} units out of them today.`;
  return `${heading('STORES')}
    ${crates.length ? line(`📦 ${crates.length === 1 ? 'One crate' : `${crates.length} crates`} here`, esc(has || 'empty')) + (mine && small(mine)) : small('No crate of its stands in this room.')}
    ${storesLog(company.id).slice(0, LOG_SHOWN).map((done) => small(`${esc(storesWords(done, getIdentityPub()))}, ${agoWords(done.at, now)}`)).join('')}
    ${small('Walk up to a crate of yours to make it the company\'s, with what is in it. Its managers carry it, and take out what they like. Everybody can put something in.')}`;
}

function modulesPart(company: Company, here: Here): string {
  const lending = lendingHere(here);
  const isHere = lending?.company.id === company.id;
  const own = company.owns.filter(({ gone }) => !gone);
  const others = company.lent.filter(({ on, room }) => on && room !== here.room && !own.some((one) => one.room === room));
  const back = (by: string, room: string): string => (isMe(by) ? button('TAKE BACK', { act: 'back-home', id: room }) : '');
  const inIt = canBring(company, getIdentityPub(), Date.now());
  const isOwn = isOwnHere();
  return `${heading('MODULES')}
    ${own.map((module) => ownModule(company, module, here)).join('')}
    ${isHere ? line(`🏠 ${esc(here.name)} ${faint(`· here, lent by ${esc(nameOf(company, lending!.by))}`)}`, back(lending!.by, here.room)) : ''}
    ${others.map(({ room, name, by }) => line(`🏠 ${esc(name)} ${faint(`· lent by ${esc(nameOf(company, by))}`)}`, back(by, room))).join('')}
    ${isHere || others.length || own.length ? '' : small(company.owns.length ? 'It has no module any more.' : 'It has no module yet.')}
    ${here.mine && inIt && !isOwn ? `<div style="display:flex; flex-wrap:wrap; gap:4px; margin-top:6px;">${here.deed ? `${isHere ? '' : button(`🏠 LEND IT ${esc(here.name.toUpperCase())}`, { act: 'lend' })}${button(`🖋 GIVE IT ${esc(here.name.toUpperCase())} FOR GOOD`, { act: 'bring' })}` : small('This module can be lent to it once its deed is signed. The game does that by itself when everything in here has loaded.')}</div>` : ''}
    ${small(`A module that is lent stays its owner's: they keep the deed, and can take it back at any time. It is theirs alone to hand on, to take apart, and to say who gets in. One that is given to the company is its own. Whoever brought it still says who gets in, or else the one who has been a manager for longest. Nobody can take it apart or hand it on, but ${NEEDS.sell} of ${SHARES} shares can sell it.`)}`;
}
function ownModule(company: Company, { room, name, deed }: Owned, here: Here): string {
  const now = Date.now();
  const mine = company.shares.has(getIdentityPub());
  const isSold = company.asks.some(({ sale }) => sale?.deed === deed && isSelling(sale, now));
  const row = line(`🏠 ${esc(name)} ${faint(`· ${room === here.room ? 'here, ' : ''}its own`)}`, isSold ? faint('FOR SALE') : mine ? button('SELL', { act: 'sell', id: deed }) : '');
  if (deed !== sellWhat || isSold || !mine) return row;
  const good = typed.get('company-sell-for') ?? '';
  return `${row}
    ${fields(`<input type="number" id="company-sell-least" min="1" max="${MOST_BID}" placeholder="at least" value="${esc(typed.get('company-sell-least') ?? '')}" style="${FIELD} width:64px; flex:0 0 auto;">`,
    `<select id="company-sell-for" style="${FIELD}"><option value="">Pick what is paid with</option>${CARGO.map(({ kind, many }) => `<option value="${kind}"${kind === good ? ' selected' : ''}>${esc(many)}</option>`).join('')}</select>`,
    button('ASK THEM', { act: 'ask-sell', id: deed }))}
    ${small(`${NEEDS.sell} of ${SHARES} shares have to say yes. Then it is on the MARKET, everybody can bid for ${BIDS_FOR / DAY} days, and whoever bids most pays that into the company's stores and has the module.`)}`;
}

function closePart(company: Company, here: Here): string {
  if (company.closes || !company.shares.has(getIdentityPub())) return '';
  return `${heading('CLOSE THE COMPANY')}
    ${fields(pick('company-close', company, here, undefined, [[getIdentityPub(), `${here.myName} (you)`]]), button('ASK THEM', { act: 'close' }, RED))}
    ${small(`${NEEDS.close} of ${SHARES} shares close it, ${CLOSED_AFTER / DAY} days after they said yes. Then whoever is picked here has what is left of it, its modules and what is in its crates, to share it out among all. The game doesn't see to it that they do.`)}`;
}

function linkPart(company: Company): string {
  const others = [...company.shares.keys(), ...company.may.keys()].some((key) => !isMe(key));
  return `${heading('HOW THE OTHERS HEAR OF IT')}
    ${small('What you sign here reaches them while you both play, or in a room you were both in, or in a module of the company\'s. Somebody who is new to it can also paste its link in VENTURES.')}
    <div style="display:flex; gap:6px; margin-top:4px; align-items:center;">${button('📋 COPY ITS LINK', { act: 'link', id: company.id })}${others ? faint(`<span style="font-size:9px;">${isOpen(company.id) ? '🟢 linked' : '⚪ not linked yet'}</span>`) : ''}</div>`;
}

// ── What a tap does ──────────────────────────────────────────────────────────

/** What is to be signed now; undefined where it only asks once more, or did something else. */
interface Signing {
  written: Written<Line>;
  /** What to ask before that, where it can't be taken back. */
  ask?: string;
  done: string;
}

/** Sign it, if the player is sure. */
function trySigning(tap: string, { written, ask, done }: Signing): string | null {
  const wasSure = sure?.tap === tap;
  sure = null;
  if ('error' in written) {
    note = written.error;
    return null;
  }
  if (ask && !wasSure) {
    note = '';
    sure = { tap, ask };
    return null;
  }
  const result = sign<Line>(written);
  note = 'error' in result ? result.error : done;
  if (!('id' in result)) return null;
  typed.clear();
  amountFor = sellWhat = '';
  return result.id;
}

function signingOf({ act, id = '', who: key = '', right }: Tap, company: Company, here: Here): Signing | null {
  const name = (of: string): string => people(company, here).get(of) ?? (isMe(of) ? here.myName : nameOf(company, of));
  const key4 = (of: string): string => `${name(of)} (key ${contactFingerprint(of)})`;
  const mine = company.shares.get(getIdentityPub()) ?? 0;
  const letting = (of: string, rights: readonly Right[], day: number): Signing => ({
    written: letDo(company, me(), of, name(of), rights, day),
    done: rights.length ? `${name(of)} has ${rightsWords({ rights, day })} now.` : `${name(of)} may do nothing in it any more.`,
  });
  const decides = company.chia ? 'That is enough: it counts once somebody has it on Chia.' : 'That decides it.';
  /** What comes of it if all of the player's say yes. */
  const votes = (needs: number): string => (mine >= needs ? decides : `That is ${mine} of the ${needs} it takes, so others have to say yes as well.`);
  switch (act) {
    case 'give': {
      const [to, shares] = [typed.get('company-give-to') ?? '', Number(typed.get('company-shares') ?? '')];
      return {
        written: giveShares(company, me(), to, name(to), shares, Math.random()),
        ask: `Give ${sharesWords(shares)} to ${key4(to)}? You can't take them back.${shares === mine ? ' Those are all you have.' : ''}`,
        done: `${name(to)} has ${sharesWords(shares)} more now. Their game hears of it as it says at the bottom.`,
      };
    }
    case 'hire': {
      const of = typed.get('company-hire') ?? '';
      return {
        written: askToHire(company, me(), of, name(of)),
        ask: `Say yes with your ${sharesWords(mine)} to ${isMe(of) ? 'yourself' : key4(of)} as a manager? A yes stays said. ${votes(NEEDS.hire)}`,
        done: 'Your shares have said yes.',
      };
    }
    case 'fire':
      return {
        written: askToFire(company, me(), key),
        ask: `Say yes with your ${sharesWords(mine)} to ${isMe(key) ? 'you' : key4(key)} being no manager any more? A yes stays said. What they let others do stays until another manager changes it. ${votes(NEEDS.fire)}`,
        done: 'Your shares have said yes.',
      };
    case 'yes': {
      const ask = company.asks.find((one) => one.id === id);
      if (!ask) return null;
      const more = canStillSay(company, ask, getIdentityPub());
      const what = { hire: `${key4(ask.who)} as a manager`, fire: `${key4(ask.who)} being no manager any more`, sell: ask.sale && saleWords(ask.sale), close: `closing ${company.name}, so that ${key4(ask.who)} has what is left of it` }[ask.k];
      return {
        written: sayYes(company, me(), ask),
        ask: `Say yes with your ${sharesWords(more)} to ${what}? A yes stays said.${ask.count + more >= ask.needs ? ` ${decides}` : ''}`,
        done: 'Your shares have said yes.',
      };
    }
    case 'ask-sell': {
      const module = company.owns.find(({ deed }) => deed === id);
      if (!module) return null;
      const [good, least] = [typed.get('company-sell-for') ?? '', Number(typed.get('company-sell-least') ?? '')];
      return {
        written: askToSell(company, me(), module, good, least),
        ask: `Say yes with your ${sharesWords(mine)} to ${saleWords({ ...module, good, least })}? A yes stays said. ${votes(NEEDS.sell)}`,
        done: 'Your shares have said yes.',
      };
    }
    case 'close': {
      const of = typed.get('company-close') ?? '';
      return {
        written: askToClose(company, me(), of, name(of)),
        ask: `Say yes with your ${sharesWords(mine)} to closing ${company.name}, so that ${isMe(of) ? 'you have' : `${key4(of)} has`} what is left of it? A yes stays said. ${votes(NEEDS.close)}`,
        done: 'Your shares have said yes.',
      };
    }
    case 'bid': {
      const ask = company.asks.find((one) => one.id === id);
      if (!ask?.sale) return null;
      const units = Number(typed.get(`company-bid-${id}`) ?? '');
      const { good, name: module, until = 0 } = ask.sale;
      const from = until + BIDS_LATE;
      return {
        written: bidFor(company, me(), here.myName, ask, units),
        ask: `Bid ${unitsWords(good, units)} for ${module}? You can't take that back. If nobody bids more until ${dayWords(until)}, you have from ${dayWords(from)} to ${dayWords(from + TURN)} to bring them there.`,
        done: 'Your bid is in. The game tells you here if somebody bids more, or once the module goes to you.',
      };
    }
    case 'let': {
      const of = key || (typed.get('company-let') ?? '');
      const { rights: has = [], day = 0 } = company.may.get(of) ?? {};
      if (right === 'stores' && of) {
        sure = null;
        note = '';
        amountFor = amountFor === of ? '' : of;
        return null;
      }
      return letting(of, has.includes(right as Right) ? has.filter((one) => one !== right) : [...has, right as Right], day);
    }
    case 'day': {
      const [day, others] = [Number(id), (company.may.get(key)?.rights ?? []).filter((one) => one !== 'stores')];
      return letting(key, day ? [...others, 'stores'] : others, day);
    }
    case 'lend': {
      if (!here.mine || !here.deed) return null;
      const before = lendingHere(here);
      return {
        written: lend(company, { key: getIdentityPub(), now: Math.max(Date.now(), (before?.at ?? 0) + 1) }, here.room, here.name, here.deed, true),
        ask: `Lend ${here.name} to ${company.name}? Its managers then say who may build and fly in it.${before ? ` It is no longer lent to ${before.company.name} then.` : ''}`,
        done: `${here.name} is lent to ${company.name}.`,
      };
    }
    case 'back-home': {
      const lending = company.lent.find(({ room, by, on }) => room === id && on && isMe(by));
      return lending ? { written: lend(company, me(), lending.room, lending.name, lending.deed, false), done: `${lending.name} is not lent to it any more.` } : null;
    }
    default:
      return null;
  }
}

const saleWords = ({ name, good, least }: Pick<Sale, 'name' | 'good' | 'least'>): string => `selling ${name} to whoever bids most, for ${unitsWords(good, least)} at least`;

/** Ask once more; true once they tapped it again. */
function isSureOf(tap: string, ask: string): boolean {
  const was = sure?.tap === tap;
  note = '';
  sure = was ? null : { tap, ask };
  return was;
}

const newSalt = (): string => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))));

/** What the player's node has to do with: it says what it takes, they say once more that they want it, and it does it. */
function moveOf({ act, id = '' }: Tap, co: string, here: Here): Promise<Move> | null {
  const company = companyBook(co);
  if (!company) return null;
  const called = (key: string): string => (isMe(key) ? 'you' : nameOf(company, key));
  switch (act) {
    case 'go-there':
      return goThere(co, id || (typed.get('company-code') ?? '').trim().toUpperCase(), called);
    case 'make':
      return makeThem(co, called);
    case 'send': {
      const [picked, address] = [typed.get('company-send-to') ?? '', (typed.get('company-send-address') ?? '').trim()];
      if (picked && address) return Promise.resolve({ say: 'Pick somebody, or paste an address: not both.' });
      return sendOn(co, picked || address, Number(typed.get('company-shares') ?? ''), (key) => `${nameOf(company, key)} (key ${contactFingerprint(key)})`);
    }
    case 'mine':
      return showMine(co, here.myName);
    case 'decide':
      return haveDecided(co, id);
    default:
      return null;
  }
}
/** …one step of that. */
function takeStep(tap: string, step: () => Promise<Move>, later: () => void): void {
  const go = sure?.tap === tap ? sure.go : undefined;
  const now = visit;
  sure = null;
  note = '';
  doing = go ? 'Your node sends it…' : 'Your node looks up what that takes…';
  void (go ?? step)().catch((e: unknown): Done => {
    console.error('[companyView] that went wrong:', e);
    return { say: 'That went wrong. Try again.' };
  }).then((move) => {
    if (visit !== now) return;
    doing = '';
    if ('ask' in move) sure = { tap, ...move };
    else {
      note = move.say;
      over = move.isOver ? { note, is: move.isOver } : null;
      if (move.isDone) typed.clear();
    }
    later();
  });
}

/** One of these pages' own buttons was tapped. `copy`: put a text where the player can paste it from. `later`:
 *  something came of it later, so the page has to be painted anew. */
export function companyTap(data: Readonly<Record<string, string | undefined>>, here: Here, copy: (text: string) => void, later: () => void = () => {}): void {
  const tap: Tap = { act: data.companyAct ?? '', id: data.id, who: data.who, right: data.right };
  const id = tap.id ?? '';
  const name = tapOf(tap);
  if (doing && !['open', 'back', 'link', 'asset'].includes(tap.act)) return;
  switch (tap.act) {
    case 'go-there':
    case 'make':
    case 'send':
    case 'mine':
    case 'decide': {
      const co = open;
      return takeStep(name, () => moveOf(tap, co, here) ?? Promise.resolve({ say: '' }), later);
    }
    case 'asset':
      copy(id);
      note = '📋 Copied. A wallet on testnet11 finds them by that.';
      return;
    case 'open':
      forget();
      open = id;
      return;
    case 'back':
      return closeCompany();
    case 'link':
      copy(companyLink(id));
      note = '📋 Copied. Send it to whoever is in the company with you.';
      return;
    case 'found': {
      const co = trySigning(name, { written: found(me(), here.myName, typed.get('company-name') ?? '', newSalt()), done: 'It is founded, and you are its manager. Lend it a module, and give shares to whoever is in it with you.' });
      if (co) open = co;
      return;
    }
    case 'renew': {
      const old = ventureRecord();
      if (!old || old.id !== id) return;
      const split = Object.entries(old.shares).map(([key, shares]): [string, number, string] => [key, shares, old.holderNames[key] ?? '']);
      const co = trySigning(name, {
        written: found(me(), here.myName, old.name, newSalt(), { was: old.id, split }),
        ask: `Sign the book of ${old.name}, with ${split.map(([key, shares, as]) => `${shares} for ${isMe(key) ? 'you' : as || 'Unknown-Clone'}`).join(', ')}? The shares can't be taken back.`,
        done: 'Its book is signed. Lend it the modules that it had, each from inside.',
      });
      if (!co) return;
      // They could build and fly before, too.
      for (const [key, , as] of split) if (!isMe(key)) trySigning('', { written: letDo(companyBook(co)!, me(), key, as, ['build', 'fly']), done: note });
      if (here.mine && here.deed) trySigning('', { written: lend(companyBook(co)!, me(), here.room, here.name, here.deed, true), done: `Its book is signed, and ${here.name} is lent to it. Lend it the other modules that it had, each from inside.` });
      removeVenture();
      forgetStake(old.id);
      open = co;
      return;
    }
    case 'sell':
      sure = null;
      note = '';
      sellWhat = sellWhat === id ? '' : id;
      return;
    case 'bring': {
      const company = companyBook(open);
      if (!company) return;
      if (!isSureOf(name, `Give ${here.name} to ${company.name} for good? It is no longer yours then: you can't take it back, hand it on or take it apart. Only ${NEEDS.sell} of its ${SHARES} shares can sell it, and you have ${company.shares.get(getIdentityPub()) ?? 0}.`)) return;
      note = giveModule(company.id, here.name) ? `${here.name} is ${company.name}'s now.` : 'That can\'t be done now.';
      return;
    }
    case 'take': {
      const take = toTakeHere();
      if (!take) return;
      const [{ price }, pay] = [take, take.price && toPayWith(take.price)];
      const more = price && pay!.units > price.units ? ` They hold ${pay!.units}, and all of it goes.` : '';
      if (!isSureOf(name, price ? `Pay ${unitsWords(price.good, price.units)}, and have ${here.name}? You give ${pay!.crates === 1 ? 'a crate' : `${pay!.crates} crates`} to ${take.company.name} for it.${more}` : `Take ${here.name}? It is yours then, and no longer a module of ${take.company.name}.`)) return;
      void takeModule(take).then((why) => {
        note = why ?? `${here.name} is yours now.`;
        later();
      });
      return;
    }
    case 'drop':
      if (!here.mine || ventureRecord()?.id !== id) return;
      if (!isSureOf(name, 'Remove the old record from this module? Its founder can\'t sign the company\'s book out of it after that.')) return;
      removeVenture();
      note = 'The old record is gone.';
      return;
    case 'forget':
      forgetStake(id);
      forgetCompany(id);
      return closeCompany();
    default: {
      const company = companyBook(open);
      const signing = company && signingOf(tap, company, here);
      if (signing) trySigning(name, signing);
    }
  }
}
