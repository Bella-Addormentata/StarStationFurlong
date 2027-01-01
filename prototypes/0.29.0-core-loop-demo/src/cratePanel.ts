/**
 * 📦 A crate in words: what its panel says (crateUI.ts), and the plate on it
 * (crateBuild.ts). What goes in and comes out is the same for 🗄️ a drawer (drawers.ts) and
 * 🧰 a trunk (trunks.ts). 🚀 What there is to say of a company's is in storesPanel.ts.
 *
 * Pure: strings in, HTML out. Pinned by cratePanel.test.ts.
 */

import { ARMS_UNITS } from './arms';
import { MANY_CRATES } from './armsBar';
import { CARGO, GADGETS, cargoInfo, cargoName, unitsOf, cargoIn } from './cargo';
import type { Cargo, CargoInfo, CargoKind } from './cargo';
import type { Allowance } from './companyStores';
import { boxPart, type ToRepair } from './benchPanel';
import { boxedName } from './benchRecipes';
import type { NotUnpacked } from './benchHere';
import { CRATE_LIMIT, MAX_NAMED, PILE_LIMIT, boxOf, isCan, isDrawer, isPile, isSack, isTrunk, mayOpen, nameOf } from './crates';
import type { Crate, CrateLabel, Named, Place } from './crates';
import type { NotOut } from './cratesHere';
import type { Offer } from './dealHere';
import type { Asked } from './deliverHere';
import { whereToDig } from './digSites';
import { goesTo, goesWords, namesOf, paysNow, sentWords } from './freight';
import { contentsOf, fareOf } from './gasCan';
import { escapeHtml as esc } from './htmlEscape';
import { isFormed, type StockKind } from './machining';
import { PANEL_BAD, PANEL_GOOD, panelBar, panelButton, panelChip, panelChips, panelLine, panelTitle } from './machinePanel';
import { MOST_OPEN, type Listing } from './market';
import { anyMaterials } from './moduleBuild';
import type { Materials } from './moduleBuild';
import { ORES, listed, moreOre, noOre, oreAndMore, oreTotal, upper, kindsIn } from './ore';
import type { OreCount, OreKind } from './ore';
import { PACK_LIMIT } from './orePack';
import { isBook, type PageKind } from './bookKinds';
import { coverImage } from './coverPaint';
import { isRoll, type RollKind } from './rollKinds';
import { pilePart, rollPicture } from './rollPanel';
import { givenToYou } from './sacks';
import { plateSale, priceWords, saleLines, unitsWords, type Deal } from './stallPanel';
import { allowedLines, companyOpens, givingPart, storesLines, type StoresState } from './storesPanel';
import { NOT_FOR_YOU, quoteOf, shareWords } from './warehouse';
import type { Share } from './warehouse';
import { MANY_PLANES } from './planes';

/** How much goes at a press. */
export type Amount = 1 | 10 | 'all';
export const AMOUNTS: readonly Amount[] = [1, 10, 'all'];
export const amountChips = (amount: Amount): string => panelChips(AMOUNTS.map((n) => panelChip(n === 'all' ? 'ALL' : `${n}`, `amount:${n}`, n === amount)));

/** 🏬 What holds for the player at a crate in a rack (warehouseHere.ts). */
export interface RackTerms {
  /** May they put something in it? */
  uses: boolean;
  share: Share;
  /** How many units are for the room of so many that they put in. */
  due(kind: CargoKind, units: number): number;
}

/** What there is to know of it for whoever moves something in or out. */
export interface MovingState {
  crate: Crate;
  /** 🏬 If it stands in a rack. */
  rack?: RackTerms;
  /** The player's key. */
  me: string;
  /** 🚀 What they may take out of it in a day, if it is a company's (companyStores.ts). */
  allowed?: Allowance;
  pack: OreCount;
  /** 🧱 The building materials that the player can put in, out of the room's, and those that
   *  they can't, as the room has no way to note it (cratesHere.ts atHand). */
  spare: Materials;
  stuck: Materials;
  /** How much of a kind can go one way or the other (cratesHere.ts movable). */
  fits(way: 'in' | 'out', kind: CargoKind): number;
  /** 🧱 What metal they may take in their paws out of it, how many of that, and how many of its are there already (blocksHere.ts). */
  blocks?: ReadonlyArray<{ kind: StockKind; most: number; held: number }>;
  /** Units that the ship around it can still carry. */
  left: number;
  amount: Amount;
  /** Why nothing came of the last button, if so. */
  refused: string;
}

/** 📮 Where the player can send one of theirs, and what there is to know of that (deliverUI.ts). */
export interface Sending {
  /** The places to pick from, and the rooms of those that a ferry calls at. */
  stops: readonly Place[];
  calls: readonly string[];
  /** Who asks for what of it, and where to send it for them… */
  asked: readonly Asked[];
  /** …and what is in it that is for sale where it goes. */
  sells: readonly Listing[];
  /** 📋 Is it on the list of all that is to be brought, that everybody sees on MARKET (marketJobs.ts), or are as
   *  many of theirs on that as can be? */
  list: 'on' | 'off' | 'full';
}

export interface CrateState extends MovingState {
  /** The players to pick from who else may open it. */
  people: readonly Named[];
  sends: Sending;
  /** Can the player pick it up as it is (arms.ts), or 🛒 lift it with the pallet jack that they
   *  have by the handle, or would they need one, for all that is in it? */
  lift: boolean | 'jack' | 'heavy';
  /** May the player take the crate away? */
  away: boolean;
  /** 🏷️ What its owner sells of what is in it (dealHere.ts). */
  deals: readonly Deal[];
  stores: StoresState;
  /** 🛠️ Why the player can't unpack the machine in it here, if there is one, and whether they pressed once to
   *  take that apart. 📈 And what it takes them to repair it, if it came out broken; `whole`: they just did. */
  unpacks: { why: NotUnpacked | null; sure: boolean; repair?: ToRepair | null; whole?: boolean };
  /** 🏷️ The labels in the player's pack that they can stick on it: none where that isn't theirs to do (signsHere.ts). */
  tags?: ReadonlyArray<{ kind: PageKind; title: string; copies: number }>;
  /** 🧶 The rolls of fabric that the player has with them, the one in this pile that they pressed once to unravel, and whether
   *  they may lay one out as a rug here. */
  rolls: { own: readonly RollKind[]; sure: RollKind | null; lays: boolean };
}

/** What the plate on it says: whose it is, and who else it is for; 📮 and where it goes, and what
 *  that pays; 🏷️ or what somebody pays for what is in it. 🛠️ Of a machine's box: what is in it. */
export function plateWords({ label, ore }: Pick<Crate, 'label' | 'ore'>, offers: readonly Offer[] = []): [string, string] {
  const { by, opens, co } = label;
  if (co) return [by.name.toUpperCase(), '🚀 COMPANY STORES'];
  const names = opens === 'all' ? ['EVERYBODY'] : opens.map(({ name }) => name.toUpperCase());
  const more = names.length > 2 ? ` +${names.length - 2}` : '';
  const [whose, whom] = [by.name.toUpperCase(), names.length === 0 ? '' : `FOR ${more ? `${names.slice(0, 2).join(', ')}${more}` : listed(names)}`];
  const [to, pay] = [goesTo(label), oreAndMore(paysNow({ label, ore })).toUpperCase()];
  const boxed = boxOf({ label, ore });
  if (boxed) {
    const what = boxed.garment?.cut.name ?? boxed.knit?.name ?? boxedName(boxed.kind).replace(/^an? /, '').toUpperCase();
    const is = boxed.broken ? 'BROKEN, ' : '';
    return to ? [to.name.toUpperCase(), `${is}${what}, FROM ${whose}`] : [what, `${is}BY ${whose}${whom ? `, ${whom}` : ''}`];
  }
  return to ? [to.name.toUpperCase(), [`FROM ${whose}`, ...(whom ? [whom] : []), ...(pay ? [`PAYS ${pay}`] : [])].join(', ')] : [whose, plateSale(offers) || whom];
}

/** Who can open it, to the player at it. */
export function opensLine(label: CrateLabel, me: string): string {
  // (Nobody opens a pile of fabric.)
  if (label.pile) return opensLine({ ...label, pile: undefined }, me).replace('open it', 'take from it').replace('put something in', 'lay one on top');
  if (label.co) return companyOpens(label.by.name);
  if (label.opens === 'all') return 'Everybody here can open it.';
  const opens = mayOpen(label, me);
  const all = [...(opens ? ['you'] : []), ...[label.by, ...label.opens].filter(({ key }) => key !== me).map(({ name }) => name)];
  return `Only ${listed(all)} can open it.${opens ? '' : ' You can put something in.'}`;
}

/** "ANN’S CRATE", or "YOUR CRATE", 🛢️ or "YOUR GAS CAN", 🚀 or "🚀 SPACE MINERS’S CRATE"; 🏷️ with what is on a label on it. */
export const crateTitle = ({ id, label: { by, co, pile, tag } }: Pick<Crate, 'id' | 'label'>, me: string): string =>
  `${co ? '🚀 ' : ''}${by.key === me ? 'YOUR' : `${by.name.toUpperCase()}’S`} ${pile ? 'PILE OF FABRIC' : `${nameOf(id).toUpperCase()}${tag ? ` “${tag.title.toUpperCase()}”` : ''}`}`;

/** 🏷️ What else there is on the label on it, for everybody… */
const tagLine = ({ tag }: CrateLabel): string => (tag?.line ? panelLine(`🏷️ ${esc(tag.line)}`) : '');
/** …and to its owner: the labels that they have with them. */
const sticking = ({ tag }: CrateLabel, tags: NonNullable<CrateState['tags']> = []): string => (tags.length > 0 || tag
  ? panelLine(tag ? '🏷️ A LABEL IS ON IT' : '🏷️ STICK A LABEL ON IT') + panelChips([
    ...tags.map(({ kind, title, copies }) => panelChip(`${tag ? 'PUT ' : ''}“${esc(title.toUpperCase())}”${tag ? ' OVER IT' : ''}${copies > 1 ? ` (${copies})` : ''}`, `stick:${kind}`)), ...(tag ? [panelChip('PEEL IT OFF', 'peel')] : []),
  ]) : '');

/** What it says of what two took at the same time, while they had lost touch with each other;
 *  '' for nothing. */
export const owesLine = ({ id, owes }: Pick<Crate, 'id' | 'owes'>): string => (oreTotal(owes) > 0 ? panelLine(`${contentsOf({ id, ore: owes })} came out of it twice. What goes in next makes up for that first.`, PANEL_BAD) : '');

/** What a player is told of crates and sacks that were left for them (cratesHere.ts
 *  leftForMe), 📮 or sent. */
export function leftForYou(crates: readonly Crate[], me: string): string {
  const sacks = crates.filter(({ id }) => isSack(id)).length;
  if (sacks === crates.length) return givenToYou(crates);
  const [one] = crates;
  const [{ id, label: { by } }, many] = [one, namesOf(crates.filter((crate) => !isSack(crate.id)))];
  return crates.length > 1 ? `📦 ${crates.length} ${sacks > 0 ? `${many.replace(' and ', ', ')} and sacks` : many} here have your name on them.`
    : sentWords(one, me) || `${isCan(id) ? '🛢️' : '📦'} ${by.name} left a ${nameOf(id)} here for you: ${contentsOf(one)}.`;
}

/** Why nothing was moved. */
export const moveRefusal = (why: 'coming' | 'unsaved'): string => (why === 'coming'
  ? 'This room is still coming in: try again in a moment.'
  : 'Your pack cannot be saved in this browser, so everything stays where it is.');

/** Why no crate was put out, 🛢️ no gas can, 🎁 no sack, 🤝 or no mat. */
export const outRefusal = (why: NotOut, what: string): string => ({
  coming: 'This room is still coming in: try again in a moment.',
  bare: 'Nobody has furnished this module yet. Its owner has to come here first.',
  many: what === 'paper plane' ? MANY_PLANES : MANY_CRATES,
  'no floor': what === 'mat' ? 'There is no free floor for a mat that both of you can get to.' : `There is no free floor for a ${what} here.`,
}[why]);

/** 🏬 What a button that puts something into a crate in a rack has with it (warehouse.ts quoteOf).
 *  `share`: what is asked of it there, undefined for one that is in none. */
export const quoted = (units: number, due: number, share: Share | undefined): string => (share === undefined ? '' : `:${quoteOf(units, due, share)}`);

/** The buttons that move something one way: ore, or building materials. */
const chipsFor = (way: 'in' | 'out', parts: boolean, { crate, pack, amount, fits, rack }: MovingState): string[] => cargoIn(way === 'in' ? pack : crate.ore).filter(({ part }) => !!part === parts).flatMap((info) => {
  const units = Math.min(fits(way, info.kind), amount === 'all' ? Infinity : amount);
  const due = way === 'in' && units > 0 ? rack?.due(info.kind, units) ?? 0 : 0;
  // (🧶 Of a roll one sees best what it is by its knit, 📖 and of a book by its cover.)
  const [sign, picture] = [way === 'in' ? '+' : '−', isRoll(info.kind) ? rollPicture(info.kind) : isBook(info.kind) ? coverImage(info.kind, 30) : ''];
  return units > 0 ? [panelChip(`${picture && '<span style="display:flex; align-items:center; gap:7px;">'}${picture}${sign} ${units} ${cargoName(info, units).toUpperCase()}${picture && '</span>'}${due > 0 ? ` (${due} FOR THE ROOM)` : ''}`, `${way}:${info.kind}${way === 'in' ? quoted(units, due, rack?.share) : ''}`, undefined, info.css)] : [];
});

/** Why some of the building materials stay where they are: none of these can go this way. */
const recordsFull = (whose: string, kinds: readonly CargoInfo[], way: string): string => (kinds.length > 0
  ? panelLine(`${whose} ${listed(kinds.map((info) => cargoName(info, 2)))} cannot ${way}: there is no more space in this room’s building records.`, PANEL_BAD) : '');

function puttingIn(state: MovingState): string {
  const { crate, pack, spare, stuck, left, rack } = state;
  if (rack && !rack.uses) return panelLine(NOT_FOR_YOU, PANEL_BAD);
  const [held, parts] = [oreTotal(pack), anyMaterials(spare)];
  const stay = recordsFull('This room’s', CARGO.filter(({ part }) => part && spare[part] === 0 && stuck[part] > 0), 'go in');
  if (held === 0 && !parts) return panelLine(`Your pack is empty. Ore is dug ${whereToDig()}.`) + stay;
  const [ore, own] = [chipsFor('in', false, state), chipsFor('in', true, state)];
  const full = panelLine(`The ${isDrawer(crate.id) ? 'drawer' : isTrunk(crate.id) ? 'trunk' : 'crate'} is full.`, PANEL_BAD);
  const heavy = panelLine('The ship can carry no more ore: that is all it can take in its crates, its robots’ hoppers and its building materials together.', PANEL_BAD);
  return [
    held > 0 ? panelLine(`PUT IN, out of your pack (${held} / ${PACK_LIMIT})${rack?.share ? `. ${shareWords(rack.share)}` : ''}`) + (ore.length > 0 ? panelChips(ore) : oreTotal(crate.ore) >= CRATE_LIMIT || left > 0 ? full : heavy) : '',
    own.length > 0 ? panelLine('PUT IN, out of this room’s building materials') + panelChips(own) : held === 0 ? full : '',
    stay,
  ].join('');
}

/** 🧱 Metal goes to a machine by hand, a few pieces at a time: to which one. */
const PAWS_FOR: Readonly<Record<StockKind, string>> = { block: 'a LATHE or a MILL', plate: 'a SHEET ROLLER', beam: 'a PIPE BENDER', pipe: 'a PIPE BENDER' };
const pawsPart = (blocks: MovingState['blocks'] = []): string => blocks.map(({ kind, most, held }) => (
  panelLine(`${kind === 'block' ? '🧱' : '📜'} TAKE ${cargoInfo(kind)!.many.toUpperCase()} IN YOUR PAWS, for ${PAWS_FOR[kind]}`) + panelChips([
    ...Array.from({ length: most }, (_, i) => panelChip(`${i + 1}`, `paws:${kind}:${i + 1}`, i + 1 === held)), ...(held > 0 ? [panelChip('PUT THEM BACK', `paws:${kind}:0`)] : []),
  ]))).join('');
/** ⚙️ What else is made in a room for a WORKBENCH stays where it is, 📜 and so does what is for a hull, 🪢 or for outside. */
function madePart(ore: Cargo): string {
  const there = GADGETS.filter(({ kind }) => kind !== 'block' && unitsOf(ore, kind) > 0);
  const say = (kinds: typeof there, then: string): string => {
    if (kinds.length === 0) return '';
    const names = listed(kinds.map((info) => cargoName(info, 2)));
    return panelLine(`${kinds[0].icon} ${names[0].toUpperCase()}${names.slice(1)} stay in here: ${then} Or sell them on the MARKET.`);
  };
  return say(there.filter(({ kind }) => !isFormed(kind) && kind !== 'hose'), 'a WORKBENCH in the same room takes them out of your crate.') + say(there.filter(({ kind }) => isFormed(kind)), 'they are for the hull of a module.')
    + say(there.filter(({ kind }) => kind === 'hose'), 'whoever goes out at the hatch of an AIRLOCK in the same room takes one along.');
}

function takingOut(state: MovingState): string {
  const { crate: { id, label, ore }, me, allowed, pack, fits } = state;
  const [some, parts] = [chipsFor('out', false, state), chipsFor('out', true, state)];
  if (!mayOpen(label, me) && !allowed?.left) return some.length + parts.length > 0 ? panelLine(isTrunk(id) ? 'TAKE OUT what you put in' : 'TAKE BACK what you just put in') + panelChips([...some, ...parts]) : '';
  const full = oreTotal(pack) >= PACK_LIMIT && kindsIn(ore).some(({ kind }) => ore[kind] > 0);
  const stay = CARGO.filter(({ kind, part }) => part && unitsOf(ore, kind) > 0 && fits('out', kind) < 1);
  return [
    some.length > 0 ? panelLine('TAKE OUT, into your pack') + panelChips(some) : full ? panelLine('Your pack is full.', PANEL_BAD) : '',
    parts.length > 0 ? panelLine('TAKE OUT, for this room to build with') + panelChips(parts) : '',
    recordsFull('The crate’s', stay, 'come out here'),
    pawsPart(state.blocks),
    madePart(ore),
  ].join('');
}

/** How full it is, … */
export const fullBar = (ore: Cargo, limit = CRATE_LIMIT, where = 'IN IT'): string => panelBar(oreTotal(ore) === 0 ? 'IT IS EMPTY' : where, `${oreTotal(ore)} / ${limit}`, Math.min(1, oreTotal(ore) / limit), '#e8760a');
/** …what is in it, … */
export const insideLines = (ore: Cargo): string => cargoIn(ore).map((info) => ({ ...info, units: unitsOf(ore, info.kind) })).filter(({ units }) => units > 0)
  .map(({ units, ...info }) => panelLine(`◆ ${units} ${cargoName(info, units)}`, `color:${info.css};`)).join('');

/** …and what goes in and comes out. */
export function movingPart(state: MovingState): string {
  const { crate, pack, spare, amount, refused } = state;
  return [
    owesLine(crate),
    oreTotal(crate.ore) + oreTotal(pack) > 0 || anyMaterials(spare) ? amountChips(amount) : '',
    puttingIn(state),
    takingOut(state),
    refused ? panelLine(refused, PANEL_BAD) : '',
  ].join('');
}

/** To say who else may open one, or take out of it, `ask` being what is asked: the players to
 *  pick from, and those named on it already. */
export function letting(ask: string, { opens }: Pick<CrateLabel, 'opens'>, people: readonly Named[]): string {
  const on = (key: string): boolean => opens !== 'all' && opens.some((one) => one.key === key);
  // Those already on it who are neither here nor friends, too: they can be taken off.
  const all = [...people, ...(opens === 'all' ? [] : opens.filter(({ key }) => !people.some((one) => one.key === key)))];
  const full = opens !== 'all' && opens.length >= MAX_NAMED;
  return panelLine(ask) + panelChips([
    panelChip('NOBODY', 'for:nobody', opens !== 'all' && opens.length === 0),
    ...all.filter(({ key }) => !full || on(key)).map(({ key, name }) => panelChip(esc(name.toUpperCase()), `for:${key}`, on(key))),
    panelChip('EVERYBODY', 'for:all', opens === 'all'),
  ]) + (full ? panelLine(`No more than ${MAX_NAMED} names fit on it. Take one off to put another on.`) : '');
}

/** 📮 What there is to know of where it goes, or who brought it here; '' for most crates. */
export function goesLine(crate: Pick<Crate, 'label' | 'ore'>): string {
  const words = goesWords(crate);
  return words && panelLine(`📮 ${esc(words)}`, 'color:#f5c518;');
}

/** 📮 So much of one ore an owner can let whoever takes it there have. */
const PAYS: readonly number[] = [5, 10, 20];

/** 📮 To its owner: who asks for what of it, and a button for each place to send it to. */
export function askedFor({ label }: Pick<Crate, 'label'>, me: string, { asked, calls }: Pick<Sending, 'asked' | 'calls'>): string {
  if (label.by.key !== me || asked.length === 0) return '';
  const places = asked.map(({ place }) => place).filter(({ room }, i, all) => all.findIndex((one) => one.room === room) === i);
  return asked.map(({ ask, place }) => panelLine(`📮 ${esc(ask.name)} asks you to send ${unitsWords(ask.units, ask.good)} to ${esc(place.name)}.${calls.includes(place.room) ? '' : ` No ferry from here calls at ${esc(place.name)}.`}`, 'color:#f5c518;')).join('')
    + panelChips(places.map(({ room, name }) => panelChip(`SEND IT TO ${esc(name.toUpperCase())}`, `send:${room}`)));
}

/** 📮 To say where it is sent, if there is any place to pick. (One that was sent somewhere else
 *  before may have none of these.) `pack`: 🛢️ out of that comes what whoever takes a gas can along gets, as there
 *  is no ore in one. */
export function sending(crate: Pick<Crate, 'id' | 'label' | 'ore'>, { stops, calls, sells, list }: Sending, deals: readonly Deal[], pack = noOre()): string {
  const { id, label, ore } = crate;
  const to = goesTo(label);
  const all = [...stops, ...(to && !stops.some(({ room }) => room === to.room) ? [to] : [])];
  const [isGas, fare] = [isCan(id), fareOf(ore)];
  const kept = isGas && !to && oreTotal(fare) > 0
    ? panelLine(`${upper(oreAndMore(fare))} of yours ${oreTotal(fare) === 1 ? 'is' : 'are'} still with it, for whoever would have brought it.`) + panelChips([panelChip('TAKE THAT BACK', 'pay:')]) : '';
  if (all.length === 0) return kept;
  return [
    panelLine(calls.length > 0 ? 'SEND IT TO a stop of a ferry?' : 'SEND IT THERE?'),
    panelChips([panelChip('NOWHERE', 'send:', to === null), ...all.map(({ room, name }) => panelChip(esc(name.toUpperCase()), `send:${room}`, room === to?.room))]),
    to ? panelLine('Anybody can pick it up now, to take it there. It stays shut to who may not open it.') + sells.map((one) => panelLine(`🏷️ For sale there: ${unitsWords(one.units, one.good)}, ${priceWords(one)}. What others pay waits for you there.`)).join('')
      + (boxOf({ label, ore }) ? '' : isGas ? paying(label.pays, moreOre(pack, fare), 'out of your pack') : paying(label.pays, ore, 'out of it'))
      : panelLine(`Then anybody who goes there can take it along for you.${deals.length > 0 ? ' It is no longer for sale here then, but there, for the same.' : ''}`),
    to ? onTheList(list) : '',
    kept,
  ].join('');
}

/** 📋 …who gets to know that it is to be brought… */
const onTheList = (list: Sending['list']): string => (list === 'off'
  ? panelLine('Only who comes by here sees that it is to be brought.') + panelChips([panelChip('PUT IT ON MARKET, UNDER JOBS', 'list:on')])
  : (list === 'on' ? panelLine('📋 It is on MARKET, under JOBS, for everybody to see.') : panelLine(`📋 It is not on MARKET yet: no more than ${MOST_OPEN} of yours can be under JOBS at a time.`, PANEL_BAD))
    + panelChips([panelChip('TAKE IT OFF THERE', 'list:off')]));

/** …and what whoever does that gets, as far as there is that much to give. */
function paying(pays: OreCount | undefined, ore: Pick<OreCount, OreKind>, from: string): string {
  const all = ORES.flatMap(({ kind, name, css }) => PAYS.filter((n) => n <= ore[kind]).map((n) => ({ kind, n, name, css })));
  if (all.length === 0 && !pays) return '';
  return panelLine(`WHOEVER TAKES IT THERE GETS, ${from}`) + panelChips([
    panelChip('NOTHING', 'pay:', !pays),
    ...all.map(({ kind, n, name, css }) => panelChip(`${n} ${name.toUpperCase()}`, `pay:${kind}:${n}`, !!pays && oreTotal(pays) === n && pays[kind] === n, css)),
  ]);
}

function lifting(lift: CrateState['lift']): string {
  if (lift === 'heavy') return panelLine(`You can carry it in your arms with up to ${ARMS_UNITS} units in it. As it is, it takes a pallet jack: get one on the PACK page of your phone.`);
  return lift ? panelButton(lift === 'jack' ? '🛒 LIFT IT WITH YOUR PALLET JACK' : '✋ PICK IT UP', 'lift') : '';
}

/** All of it. */
export function cratePanelHtml(state: CrateState): string {
  const { crate, me, allowed, people, sends, lift, away, deals, stores, unpacks, tags, rolls, refused } = state;
  const { label, ore } = crate;
  const boxed = boxOf(crate);
  if (boxed) {
    return [
      panelTitle(`🛠️ ${esc(crateTitle(crate, me).replace(/CRATE$/, 'BOX'))}`),
      panelLine(esc(opensLine(label, me).replace(' You can put something in.', '')), mayOpen(label, me) ? PANEL_GOOD : undefined),
      goesLine(crate),
      unpacks.whole ? panelLine('✅ It is whole again.', PANEL_GOOD) : '',
      boxPart(boxed, { ...unpacks, open: unpacks.why !== 'shut' }),
      refused ? panelLine(refused, PANEL_BAD) : '',
      label.by.key === me ? letting(`WHO CAN ${boxed.broken ? 'REPAIR IT' : boxed.garment ? 'HAVE IT' : 'UNPACK IT'}, beside you?`, label, people) + sending(crate, sends, []) : '',
      lifting(lift),
    ].join('');
  }
  if (isPile(crate)) {
    const { own, sure, lays } = rolls;
    return [
      panelTitle(`🧶 ${esc(crateTitle(crate, me))}`),
      allowed ? allowedLines(label.by.name, allowed) : panelLine(esc(opensLine(label, me)), mayOpen(label, me) ? PANEL_GOOD : undefined),
      goesLine(crate),
      pilePart({ ore, opens: mayOpen(label, me) || !!allowed?.left, lays, sure, own, full: oreTotal(ore) >= PILE_LIMIT, uses: state.rack?.uses !== false }),
      refused ? panelLine(refused, PANEL_BAD) : '',
      label.by.key === me ? letting('WHO CAN TAKE FROM IT, beside you?', label, people) + sending(crate, sends, deals) : '',
      storesLines(stores.log, me, stores.now),
      lifting(lift),
    ].join('');
  }
  return [
    panelTitle(`📦 ${esc(crateTitle(crate, me))}`),
    allowed ? allowedLines(label.by.name, allowed) : panelLine(esc(opensLine(label, me)), mayOpen(label, me) ? PANEL_GOOD : undefined),
    tagLine(label),
    goesLine(crate),
    fullBar(ore),
    insideLines(ore),
    askedFor(crate, me, sends),
    saleLines(crate, deals, me),
    movingPart(state),
    label.by.key === me ? letting('WHO CAN OPEN IT, beside you?', label, people) + sticking(label, tags) + sending(crate, sends, deals) + givingPart(stores) : '',
    storesLines(stores.log, me, stores.now),
    lifting(lift),
    away ? panelButton('TAKE THE CRATE AWAY', 'away') : '',
  ].join('');
}
