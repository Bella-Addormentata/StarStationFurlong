/**
 * 🎒 The SpacePhone's PACK app: the ore and ice that the player carries (orePack.ts), 🎁 some
 * of it to give to a friend who is here (sacksHere.ts), a crate to put down beside them, 🛢️ or a
 * gas can, and those in this room (crates.ts): whose they are, what is in them and who can open them.
 * 🤝 It is where a player asks a friend here to swap something (swapsHere.ts), too.
 * One that was put away with something in it, as the room was given another set of furniture,
 * comes out again from here. 🏬 It shows the way to those in racks, 📮 and to those that are sent
 * somewhere, and says who took one of the player's own along (freight.ts). 🗄️ And to the player's own
 * drawer, or to a free one, and what is in one that is gone comes out here (drawersHere.ts), 🧰 as
 * does what is theirs in a trunk that is gone (trunksHere.ts), 📚 or on a bookshelf, 🏬 and what the room got of what
 * others put in its racks, for who may edit it (warehouseHere.ts), 📮 and what the player earned
 * here (payHere.ts). ✋ And it is where who has no keyboard starts to pick something up, and 🛒 where
 * everybody gets a pallet jack (armsUI.ts). 🧬 What the player had with them as they beamed out of
 * this room comes back from here, and it says where else something of theirs waits (leftBehind.ts).
 *
 * Shown by showLive (machinePanel.ts), like a machine's panel; by keyboard: phoneKeys.ts.
 * 📈 The player's skills are on it, too (skills.ts), 📖 and the books in their pack, to read them (readingHere.ts), ✉️ and their letters
 * (lettersHere.ts) 🎟️ their tickets (ticketsHere.ts) 📇 and business cards
 * (cardsHere.ts).
 * What it says is pinned by packApp.test.ts.
 */

import { JACK } from './arms';
import type { Held } from './arms';
import { staysWords, wasWithThem, withThem } from './armsBar';
import { waitsThere } from './cloneTrip';
import { CRATE_LIMIT, boxOf, isCan, isCrate, isLeftBy, isPlane, isSack, isShared, isShelf, mayOpen, nameOf } from './crates';
import type { Crate, Named } from './crates';
import { allowanceOf } from './companyStores';
import { cardsPart, type OwnCard } from './cardPanel';
import { addFromCard, cardIn, isTheirs, ownCards, throwCard } from './cardsHere';
import { getContact, listContacts } from './contacts';
import { crates, cratesVisit, subscribeCrates } from './cratesDoc';
import { change, clothes, inHand, pack, putOnFromHand, type Clothing } from './closetHere';
import { closetPart, notOnWords } from './closetPanel';
import type { Garment } from './garment';
import { garmentPicture } from './garmentPicture';
import { isMine, isRug, mayPutOut, newCrate, putOutAgain, takeAll, takeBack, takeShare } from './cratesHere';
import type { FindSpot } from './cratesHere';
import { AMOUNTS, amountChips, crateTitle, goesLine, moveRefusal, opensLine, outRefusal, owesLine } from './cratePanel';
import type { Amount } from './cratePanel';
import { whereToDig } from './digSites';
import { drawerTitle } from './drawers';
import { emptyDrawer, ownDrawers } from './drawersHere';
import { freightWords, goesTo } from './freight';
import { takenAlong } from './freightHere';
import { partsIn, type Cargo } from './cargo';
import { CAN_HOLDS, contentsOf, fluidsIn, fullness, goodsList } from './gasCan';
import { anyMaterials } from './moduleBuild';
import { escapeHtml as esc } from './htmlEscape';
import { getIdentityPub } from './keypair';
import { fetchClothes, fetchWaiting, leftElsewhere, waitingHere } from './leftBehind';
import { PANEL_BAD, panelBar, panelButton, panelChip, panelChips, panelLine, panelTitle, showLive } from './machinePanel';
import { isMade, listed, noOre, oreList, oreName, oreTotal, printsIn, rollsIn, spoolsIn, upper, kindsIn, type MadeKind } from './ore';
import type { OreCount, OreKind } from './ore';
import { MAX_CLOTHES, PACK_LIMIT, inArms, packRoom, readPack } from './orePack';
import type { Waiting } from './orePack';
import { faxesHere } from './faxHere';
import { faxesPart } from './faxPanel';
import { planePart, throwRefusal, type OwnPages } from './planePanel';
import { THROWN } from './planes';
import { buildRefusal, builtWords } from './planPanel';
import { foldable, throwPlane } from './planesHere';
import { lettersPart, postRefusal, type OwnLetter } from './letterPanel';
import { crateFor, letterIn, openLetter, ownLetters } from './lettersHere';
import { earned, takePay } from './payHere';
import { fetchPaid, paidHere } from './dealHere';
import { phoneIsUp } from './phoneDock';
import { wireButtonKeys } from './phoneKeys';
import { BAYS } from './racks';
import { bayNumbers } from './racksHere';
import { sackTitle } from './sacks';
import { layDown, layOutRoll, unravel } from './pilesHere';
import { signedHow, type Signed } from './diplomasHere';
import { HUNG, hangRefusal, postersPart, type OwnPosters } from './posterPanel';
import { sheetImage } from './posterPaint';
import { hangAgain, hangUp, ownPosters, takenDown } from './postersHere';
import { PAPER, isBook, isPages, type BookKind, type PageKind } from './bookKinds';
import { buildHere, fitHere, mayEditHere } from './blueprintsHere';
import { aboutWords, beenWords, farWords, isSingle, nameOfSingle, plainTitle, printIn, sheetIn, unsignedWords, type Book, type Sheet } from './books';
import { hasRead, twiceAt } from './booksRead';
import { coverImage } from './coverPaint';
import { isSignedBook } from './storiesHere';
import { beginWords, bookOf, readBook, shutBook, subscribeReading } from './readingHere';
import { isRoll } from './rollKinds';
import { rollChip, rollRefusal } from './rollPanel';
import { knitOn } from './rolls';
import { givable, give } from './sacksHere';
import { SKILLS, goodFor, levelOf, wayToNext, type Skill } from './skills';
import { piecesOf, type Pieces } from './skillsHere';
import { inPaws, subscribePaws, takeInPaws } from './spoolHere';
import { swapLines } from './swapPanel';
import { layOut, swaps } from './swapsHere';
import type { Swap } from './swapsHere';
import { ownTags, type OwnTag } from './signsHere';
import { punchRefusal, punchedWords, ticketsPart, type OwnTicket } from './ticketPanel';
import { handIn, isGenuine, ownTickets, throwAway, ticketIn, ticketsCame, type CameIn } from './ticketsHere';
import { emptyTrunk, trunksAway } from './trunksHere';
import { roomsShare } from './warehouseHere';
import { yarnInfo } from './yarn';

export interface PackPage {
  pack: OreCount;
  /** 🧵 The yarn that is in their fox's paws, 🧶 or the roll of fabric, which they pressed once to unravel, or can lay out as a rug
   *  in this room. */
  paws: MadeKind | null;
  ravels: boolean;
  lays: boolean;
  /** What the player has in their arms, or a pallet jack that they have by the handle. */
  arms: Held | null;
  /** 🎁 The players who are here, which of them the player gives something to, and how much
   *  goes at a press. */
  people: readonly Named[];
  to: Named | null;
  amount: Amount;
  /** How much of a kind they can give them. */
  gives(kind: OreKind): number;
  /** 🤝 All that there is between them and others: mats that are out, or something that lies there. */
  swaps: readonly Swap[];
  /** Units that the ship around them can still carry. */
  left: number;
  /** All the crates of this room, 🎁 and the sacks; 🏬 and in which bay those stand that are in
   *  racks (racksHere.ts bayNumbers). */
  crates: readonly Crate[];
  bays: ReadonlyMap<string, number>;
  /** 📮 What the player hears of those of their own that somebody took along from here. */
  along: readonly string[];
  /** 🗄️ The player's own drawers here (drawersHere.ts), and the nearest that nobody has, as
   *  crates.ts berthOf calls it; null: there is none. */
  drawers: readonly Crate[];
  freeDrawer: string | null;
  /** 🧰 What is in trunks that are gone, 📚 and on such bookshelves, as far as it is for the player. */
  trunks: readonly Crate[];
  /** 🏬 What the room got as its share, for a player who may take that out. */
  share: OreCount;
  /** 📮 What they earned here by bringing crates, and have not taken yet. */
  earned: Crate;
  /** 🏷️ What others paid them here for goods out of their crates, and have not taken yet. */
  paid: Cargo;
  /** 🧬 What they had in their arms as they beamed out of here, 🧵 and their clothes, and what waits
   *  for them in other rooms, in words. */
  waits: readonly Waiting[];
  elsewhere: readonly string[];
  /** 🧵 Their clothes, and the one that is in their arms in its box. */
  clothes: readonly Clothing[];
  hand: Garment | null;
  /** 📖 The books in their pack: how far they are with each, 0 to 1, and whether they have read that much of it before. */
  books: readonly OwnBook[];
  /** 🖼️ */
  posters: OwnPosters;
  /** ✉️ Their letters, and why one isn't in a crate. */
  letters: readonly OwnLetter[];
  notPosted: string;
  /** 🎟️ Their tickets, what was handed in of those that they made, and why one isn't punched. */
  tickets: readonly OwnTicket[];
  cameIn: readonly CameIn[];
  notPunched: string;
  /** ✈️ What they can fold a paper plane out of. */
  planes: OwnPages;
  /** 📠 What lies in the printers of this room. */
  faxes: readonly Crate[];
  /** 📇 Their business cards, and those of others. */
  cards: readonly OwnCard[];
  /** 🏷️ The labels that they have for crates. */
  tags: readonly OwnTag[];
  /** 📈 How many pieces they made, of each skill, 📖 and up to which level those count twice just now. */
  pieces: Pieces;
  twice: Partial<Record<Skill, number>>;
  /** The player's key. */
  me: string;
  /** 🚀 Is it a company's, and may the player take something out of it? */
  mayTake(crate: Crate): boolean;
  /** May the player put out one that was put away? */
  mayPutOut(crate: Crate): boolean;
  /** Why nothing came of the last button, if so: to give something, 🤝 to swap something, or any
   *  other. */
  notGiven: string;
  noMat: string;
  refused: string;
}

export interface OwnBook {
  kind: BookKind;
  /** null: nobody here has told this game yet what is in it. */
  book: Book | null;
  part: number;
  read: boolean;
  /** They are at it. */
  reads: boolean;
  /** Did whoever it says wrote it sign it, or is it a book that nobody signs? */
  signed: boolean;
}

/** A box around all there is to one of them. */
const box = (title: string, parts: readonly string[]): string => `<div style="padding:9px 10px; border:1px solid rgba(212,168,75,0.35); border-radius:6px; background:rgba(212,168,75,0.07); display:flex; flex-direction:column; gap:5px;">${panelLine(title, 'color:#f0c060;')}${parts.join('')}</div>`;
const insideLine = (crate: Crate): string => panelLine(oreTotal(crate.ore) > 0 ? `${contentsOf(crate)}.` : 'It is empty.', 'color:#e0e2ee;');
const howFull = ({ id, ore }: Crate): string => (isCan(id) ? `${Math.round(100 * fullness(ore))}% FULL` : `${oreTotal(ore)} / ${CRATE_LIMIT}`);
const card = (title: string, crate: Crate, parts: readonly string[]): string =>
  box(`<b>${esc(title)}</b> · ${howFull(crate)}`, [insideLine(crate), owesLine(crate), ...parts]);

function crateCard(crate: Crate, { me, bays, mayPutOut: may }: PackPage): string {
  const { id, label, ore, stands } = crate;
  const [held, sack, bay, rug] = [oreTotal(ore), isSack(id), bays.get(id), isRug(id)];
  return card(isPlane(id) ? (label.by.key === me ? 'YOUR PAPER PLANE' : `A PAPER PLANE OF ${esc(label.by.name.toUpperCase())}’S`) : sack ? sackTitle(label, me) : crateTitle(crate, me), crate, [
    rug ? panelLine('🧶 It lies here as a rug.') : stands ? (sack ? '' : panelLine(esc(opensLine(label, me)))) : sack && held === 0 ? '' : panelLine(`It was put away${held > 0 ? ', with what is in it' : ''}.`, PANEL_BAD),
    goesLine(crate),
    bay === undefined ? '' : panelLine(`It stands in a rack, ${bay < BAYS.length ? `in bay ${bay + 1}` : 'on top'}.`),
    bay !== undefined || (stands && goesTo(label)) ? panelButton('GO TO IT', `go:${id}`) : '',
    sack && stands ? panelButton(label.by.key === me ? 'TAKE IT BACK' : 'TAKE IT', `fetch:${id}`) : '',
    may(crate) ? panelButton(rug ? 'ROLL IT UP' : 'PUT IT OUT', `out:${id}`) : '',
  ]);
}

/** 🗄️ The player's own drawer: under a bed, or put away with something in it. */
function drawerCard(drawer: Crate, { me, pack }: PackPage): string {
  const { label, ore, stands } = drawer;
  return card(drawerTitle(label, me), drawer, stands ? [panelLine('It is under a bunk bed here.'), panelButton('GO TO IT', `drawer:${label.berth}`)] : [
    panelLine('It was put away.', PANEL_BAD), oreTotal(ore) > 0 ? emptying(drawer, 'TAKE OUT WHAT IS IN IT', pack) : '',
  ]);
}
const emptying = ({ id }: Pick<Crate, 'id'>, words: string, pack: OreCount): string =>
  (packRoom(pack) > 0 ? panelButton(words, `empty:${id}`) : panelLine('Your pack is full.', PANEL_BAD));

/** 🧰 What is the player's in a trunk that is gone, 📚 or on a shelf: there may be more in it, for others. */
const trunkCard = (trunk: Crate, { pack }: PackPage): string =>
  box(`<b>THE ROOM’S ${isShelf(trunk.id) ? 'BOOKSHELF' : 'TRUNK'}</b>`, [insideLine(trunk), panelLine(`It was put away, with this ${isShelf(trunk.id) ? 'on' : 'in'} it for you.`, PANEL_BAD), emptying(trunk, 'TAKE THAT OUT', pack)]);

/** 🏬 What the room got of what others put in its racks. */
const shareCard = ({ share, pack }: PackPage): string => box('<b>THIS ROOM’S SHARE</b>', [
  panelLine(`${oreList(share)}.`, 'color:#e0e2ee;'), panelLine('It is out of what others put in the racks here.'), emptying({ id: 'share' }, 'TAKE IT', pack),
]);

/** 📮 What the player earned here, and their pack had no room for. */
const payCard = ({ earned, pack }: PackPage): string => box('<b>WHAT YOU EARNED HERE</b>', [
  insideLine(earned), owesLine(earned), ...(oreTotal(earned.ore) > 0 ? [panelLine('It is for the crates that you brought.'), emptying({ id: 'pay' }, 'TAKE IT', pack)] : []),
]);

/** 🏷️ What others paid the player here. */
const paidCard = ({ paid, pack }: PackPage): string => box('<b>PAID FOR YOUR GOODS</b>', [
  panelLine(`${goodsList(paid)}.`, 'color:#e0e2ee;'), panelLine('Others bought from you here.'),
  anyMaterials(partsIn(paid)) ? panelLine('Building materials go into crates of your own that stand on the floor here.') : '',
  fluidsIn({ ore: paid }).length > 0 ? panelLine(`🛢️ ${upper(listed(fluidsIn({ ore: paid }).map(({ name }) => name)))} ${fluidsIn({ ore: paid }).length > 1 ? 'go' : 'goes'} into gas cans of your own here.`) : '',
  packRoom(pack) > 0 || anyMaterials(partsIn(paid)) || fluidsIn({ ore: paid }).length > 0 ? panelButton('TAKE IT', 'empty:paid') : panelLine('Your pack is full.', PANEL_BAD),
]);

/** 🧬 What the player had in their pack as they beamed out of here… */
const leftCard = (crate: Crate, { pack, mayPutOut: may }: PackPage): string => card('YOU LEFT THIS HERE', crate, [
  packRoom(pack) > 0 ? panelButton('TAKE IT BACK', `back:${crate.id}`) : panelLine('Your pack is full.', PANEL_BAD),
  may(crate) ? panelButton('PUT IT OUT IN A CRATE', `out:${crate.id}`) : '',
]);
/** …and in their arms, or on their pallet jack. */
const waitCard = ({ n, what }: Waiting, { arms }: PackPage): string => box('<b>YOU LEFT THIS HERE</b>', [
  panelLine(wasWithThem(what), 'color:#e0e2ee;'),
  arms ? panelLine(staysWords(arms.kind !== JACK ? 'full' : arms.load ? 'loaded' : 'second'), PANEL_BAD) : panelButton('TAKE IT BACK', `wait:${n}`),
]);
/** 🧵 …and their clothes, all of them together. */
function clothesCard({ waits, clothes: all }: PackPage): string {
  const names = (had: boolean): string[] => waits.filter(({ worn }) => worn === had).map(({ what }) => esc((what.crate && boxOf(what.crate)?.garment?.cut.name) ?? 'something'));
  const on = names(true);
  const here = [...on, ...names(false)];
  return here.length === 0 ? '' : box('<b>YOU LEFT YOUR CLOTHES HERE</b>', [
    panelLine(`🧵 ${upper(listed(here))}.${on.length > 0 ? ` You had ${listed(on)} on.` : ''}`, 'color:#e0e2ee; overflow-wrap:anywhere;'),
    all.length < MAX_CLOTHES ? panelButton(here.length > 1 ? 'TAKE THEM BACK' : 'TAKE IT BACK', 'dress') : panelLine(notOnWords('clothes'), PANEL_BAD),
  ]);
}

/** 🧵 Which of their yarn is in their fox's paws. (It has room for that with nothing in its arms.) */
function yarnPart({ pack, paws, arms }: PackPage): string {
  const yarns = spoolsIn(pack);
  if (yarns.length === 0 || arms) return '';
  return panelLine('🧵 TAKE A SPOOL IN YOUR PAWS') + panelChips(yarns.map((kind) => panelChip(yarnInfo(kind).name.toUpperCase(), `hold:${kind === paws ? '' : kind}`, kind === paws, yarnInfo(kind).css)))
    + (paws ? panelLine('Walk up to a KNITTING MACHINE, and click the place for it.') : '');
}

/** 🧶 The same for the rolls of fabric in their pack, and what becomes of the one that is in the paws. */
function rollPart({ pack, paws, arms, ravels, lays }: PackPage): string {
  const rolls = rollsIn(pack);
  if (rolls.length === 0 || arms) return '';
  return panelLine('🧶 TAKE A ROLL IN YOUR PAWS') + panelChips(rolls.map((kind) => rollChip(kind, `hold:${kind === paws ? '' : kind}`, kind === paws)))
    + (!isRoll(paws) ? '' : panelLine('Walk up to a SEWING BENCH to make something of it, or to a rack, a pile or a crate to store it there.') + panelChips([
      panelChip('PUT IT DOWN HERE', `lay:${paws}`),
      ...(knitOn(paws) ? [...(lays ? [panelChip('LAY IT OUT AS A RUG', `rug:${paws}`)] : []), panelChip(ravels ? 'PRESS AGAIN: ONLY ITS YARN IS LEFT THEN' : 'UNRAVEL IT', `ravel:${paws}`)] : []),
    ]));
}

/** 📖 The books in their pack. A fox reads with nothing in its arms. */
function booksPart({ books, arms, pack, paws }: PackPage): string {
  if (books.length === 0) return '';
  return panelTitle('📖 YOUR BOOKS') + books.map(({ kind, book, part, read, reads, signed }) => {
    const more = pack[kind] > 1 ? ` · ${pack[kind]} COPIES` : '';
    if (!book) return panelLine(`A book${more}. Your game does not know yet what is in it.`);
    const words = [
      `<b>${esc(book.title)}</b>${more}`, `by ${esc(book.by.name)}`, ...(signed ? [] : [`<span style="color:#ff9a7a;">${esc(unsignedWords(book))}</span>`]), esc(aboutWords(book)),
      ...(reads ? [`<span style="color:#2fe6a0;">Your fox is reading it: ${farWords(book, part)}</span>`] : read ? ['<span style="color:#2fe6a0;">✓ READ</span>'] : part > 0 ? [beenWords(book, part)] : []),
    ].map((line) => panelLine(line)).join('');
    return `<div style="display:flex; gap:10px; align-items:flex-start;">${coverImage(kind, 48)}<div style="flex:1 1 0; min-width:0; display:flex; flex-direction:column; gap:3px;">${words}${
      arms ? '' : panelChips([reads ? panelChip('SHUT IT', 'shut:') : panelChip(part > 0 && !read ? 'READ ON' : read ? 'READ IT AGAIN' : 'READ IT', `read:${kind}`), panelChip(kind === paws ? 'PUT IT AWAY' : 'TAKE IT IN YOUR PAWS', `hold:${kind === paws ? '' : kind}`)])}</div></div>`;
  }).join('') + (arms ? panelLine('To read one, set down first what is in your arms.') : '') + panelLine('📚 Put one on a BOOKSHELF, and everybody in that room can read it.');
}

/** 🎁 Giving some of what is in the pack to somebody who is here. */
function givePart({ pack, people, to, amount, gives, left, notGiven, swaps: on }: PackPage): string {
  if (oreTotal(pack) === 0 || people.length === 0) return '';
  const who = panelLine('🎁 GIVE SOME OF IT TO') + panelChips(people.map(({ key, name }) => panelChip(esc(name.toUpperCase()), `to:${key}`, key === to?.key)));
  if (!to) return who + panelLine('Pick one of them here, or tap their fox.');
  const kinds = kindsIn(pack).flatMap((info) => {
    const units = Math.min(gives(info.kind), amount === 'all' ? Infinity : amount);
    return units > 0 ? [panelChip(`${units} ${oreName(info, units).toUpperCase()}`, `give:${info.kind}`, undefined, info.css)] : [];
  });
  return [
    who,
    amountChips(amount),
    kinds.length > 0 ? panelChips(kinds) : panelLine(left > 0 ? `Your sack for ${esc(to.name)} is full.` : 'The ship can carry no more ore, in a sack either.', PANEL_BAD),
    notGiven ? panelLine(notGiven, PANEL_BAD) : panelLine(`It waits in a sack beside you until ${esc(to.name)} takes it. Until then you can take it back.`),
    // (One that is on has a box of its own.)
    on.some(({ other }) => other.key === to.key) ? '' : panelButton(`🤝 SWAP SOMETHING WITH ${esc(to.name.toUpperCase())}`, `swap:${to.key}`),
  ].join('');
}

/** 🤝 A swap that is on, or what is left there. */
const swapCard = (swap: Swap): string => box(`<b>YOUR SWAP WITH ${esc(swap.other.name.toUpperCase())}</b>`, [
  ...(swapLines({ swap }).length > 0 ? swapLines({ swap }) : ['There is nothing on the mat yet.']).map((line) => panelLine(line, 'color:#e0e2ee;')),
  panelButton(swap.out ? 'GO TO THE MAT' : 'LAY THE MAT OUT AGAIN', `swap:${swap.other.key}`),
]);

/** What they have with them beside their pack, and what they can do about it from here. */
function armsPart(arms: Held | null): string {
  const lift = panelButton('🛒 LIFT SOMETHING', 'pick');
  if (!arms) return panelButton('✋ PICK SOMETHING UP', 'pick') + panelButton('🛒 GET A PALLET JACK', 'jack') + panelLine('A pallet jack moves full crates and big furniture, through doors and aboard ships too.');
  return panelLine(withThem(arms), 'color:#e0e2ee;') + (arms.kind === JACK && !arms.load ? lift : '');
}

/** 📈 What they are good at, and how far on the way to the next level. */
const skillsPart = ({ pieces, twice }: PackPage): string => panelTitle('📈 YOUR SKILLS') + SKILLS.map(({ skill, name, icon }) => {
  const level = levelOf(pieces[skill]);
  return panelBar(`${icon} ${name}`, `${level}`, wayToNext(pieces[skill]), '#d4a84b') + panelLine(goodFor(skill, level))
    + (twice[skill] === undefined ? '' : panelLine(`📖 You have read a book on it: what you make counts twice up to level ${twice[skill]}.`, 'color:#2fe6a0;'));
}).join('');

/** 🏷️ The labels that are still to go on a crate. */
const tagsPart = (tags: readonly OwnTag[]): string => (tags.length === 0 ? '' : [
  panelTitle('🏷️ LABELS'),
  ...tags.map(({ kind, tag: { title, line }, copies }) => `<div style="display:flex; gap:10px; align-items:center;">${sheetImage(kind, 80)}<div style="flex:1 1 0; min-width:0;">${panelLine(`<b>${esc(title)}</b>${copies > 1 ? ` · ${copies} LABELS` : ''}`)}${line ? panelLine(esc(line)) : ''}</div></div>`),
  panelLine('Go to a crate of yours to stick one on it.'),
].join(''));

export function packPageHtml(page: PackPage): string {
  const { pack, arms, me, refused } = page;
  const held = oreTotal(pack);
  const left = page.crates.filter((crate) => isLeftBy(crate, me));
  // (An empty one that was put away is of no interest to anybody.)
  const [here, cans] = [isCrate, isCan].map((isOne) => page.crates.filter((crate) => isOne(crate.id) && !left.includes(crate) && (crate.stands || page.mayPutOut(crate))));
  // (🏬 Of those in racks that the player can't open there may be a great many.)
  const shut = here.filter((crate) => page.bays.has(crate.id) && !mayOpen(crate.label, me) && !goesTo(crate.label) && !page.mayTake(crate));
  // (Nor is a sack between two others. One's own says why nothing came of it.)
  // (✈️ Paper planes lie on the floor for everybody to see. One with a page in it may have been put away in EDIT ROOM.)
  const sacks = page.crates.filter((crate) => isSack(crate.id) && !(isPlane(crate.id) && !page.mayPutOut(crate)) && (page.mayPutOut(crate)
    || (mayOpen(crate.label, me) && (crate.stands || (crate.label.by.key === me && oreTotal(crate.owes) > 0)))));
  const drawers = page.drawers.filter(({ stands, ore, owes }) => stands || oreTotal(ore) + oreTotal(owes) > 0);
  return `<div style="display:flex; flex-direction:column; gap:10px; padding:12px 14px 16px; font-family:monospace; color:#d4a84b;">${[
    panelBar('YOUR PACK', `${held} / ${PACK_LIMIT}`, held / PACK_LIMIT, '#2fe6a0'),
    ...kindsIn(pack).filter(({ kind }) => pack[kind] > 0 && !isBook(kind) && ![...page.posters.own, ...page.letters, ...page.tickets, ...page.cards, ...page.tags].some((one) => one.kind === kind)).map((info) => panelLine(`◆ ${pack[info.kind]} ${oreName(info, pack[info.kind])}`, `color:${info.css};`)),
    yarnPart(page),
    rollPart(page),
    booksPart(page),
    lettersPart(page.letters, page.notPosted),
    ticketsPart(page.tickets, page.cameIn, page.notPunched),
    cardsPart(page.cards),
    tagsPart(page.tags),
    postersPart(page.posters),
    planePart(page.planes),
    faxesPart(page.faxes, me),
    held > 0 ? '' : panelLine(`It is empty. Ore is dug ${whereToDig()}.`),
    ...left.map((crate) => leftCard(crate, page)),
    ...page.waits.filter(({ worn }) => worn === undefined).map((one) => waitCard(one, page)),
    clothesCard(page),
    ...page.elsewhere.map((words) => panelLine(`🧬 ${esc(words)}`)),
    givePart(page),
    page.noMat ? panelLine(page.noMat, PANEL_BAD) : '',
    ...page.swaps.map(swapCard),
    ...sacks.map((sack) => crateCard(sack, page)),
    ...drawers.map((drawer) => drawerCard(drawer, page)),
    ...page.trunks.map((trunk) => trunkCard(trunk, page)),
    oreTotal(page.share) > 0 ? shareCard(page) : '',
    oreTotal(page.earned.ore) + oreTotal(page.earned.owes) > 0 ? payCard(page) : '',
    oreTotal(page.paid) > 0 ? paidCard(page) : '',
    page.freeDrawer !== null && !drawers.some(({ stands }) => stands) ? panelButton('🗄️ GET A DRAWER UNDER A BUNK BED', `drawer:${page.freeDrawer}`) : '',
    armsPart(arms),
    panelButton('📦 PUT A CRATE DOWN HERE', 'new'),
    panelButton('🛢️ PUT A GAS CAN DOWN HERE', 'can'),
    refused ? panelLine(refused, PANEL_BAD) : panelLine(`A crate holds ${CRATE_LIMIT} units of ore, ice and building materials. A gas can holds ${CAN_HOLDS}, out of a module’s tanks. Fill either for yourself or for a friend: you say who can open it.`),
    ...page.along.map((words) => panelLine(esc(words), 'color:#f5c518;')),
    closetPart(page.clothes, page.hand, garmentPicture),
    skillsPart(page),
    here.length > 0 ? panelTitle(`CRATES IN THIS ROOM · ${here.length}`) : '',
    ...here.filter((crate) => !shut.includes(crate)).map((crate) => crateCard(crate, page)),
    shut.length > 0 ? panelLine(`${shut.length} of them ${shut.length === 1 ? 'stands' : 'stand'} in a rack and ${shut.length === 1 ? 'is' : 'are'} not yours to open.`) : '',
    cans.length > 0 ? panelTitle(`GAS CANS IN THIS ROOM · ${cans.length}`) : '',
    ...cans.map((can) => crateCard(can, page)),
  ].join('')}</div>`;
}

export interface PackAppDeps {
  /** A free spot near the player (spawnSpot.ts). */
  find: FindSpot;
  /** ✈️ The same for a paper plane, ahead of them as it flies, and where their fox stands. */
  findAhead: FindSpot;
  foxAt(): { x: number; z: number } | null;
  /** May the player edit the room? */
  editsRoom(): boolean;
  /** 🧶 May they lay out a rug in it? */
  laysRugs(): boolean;
  /** 🖼️ Or hang something on its walls? */
  hangsPosters(): boolean;
  /** A crate stands there now: put the phone away, and say this. */
  done(text: string): void;
  /** 🎟️ They handed a ticket in: tell the others in the room, and say this to them. */
  handedIn(text: string): void;
  /** Put the phone away, and have the player pick out what to pick up, or to lift… */
  pick(): void;
  /** 🛒 …or get a pallet jack… */
  jack(): void;
  /** 🎁 …or go to a sack, for what is in it, 🏬 to a crate in a rack, 🗄️ or to a drawer. */
  fetch(id: string): void;
  toCrate(id: string): void;
  toDrawer(berth: string): void;
  /** 🤝 …or to a mat, as soon as that is out. */
  toMat(id: string): void;
  /** The nearest that nobody has, or null. */
  freeDrawer(): string | null;
  /** The players who are here. */
  people(): readonly Named[];
  /** A free spot for a sack, beside the player and towards one of them, 🤝 and for a mat between
   *  the two. */
  findFor(friend?: Named): FindSpot;
  findMat(friend: Named): FindSpot;
  /** Units that the ship around them can still carry (devices.ts cargoLeft). */
  left(): number;
  /** 🧬 What this computer calls a room, or '' for one that it knows no name of, or null for one
   *  that was taken apart, with all that was in it. */
  roomName(id: string): string | null;
}

let show: (() => void) | null = null;
let deps: PackAppDeps;
let refused = '';
let notGiven = '';
let noMat = '';
let notPosted = '';
let notPunched = '';
let notThrown = '';
/** ✈️ They are about to say which page they fold. */
let folds = false;
/** 🎟️ The ticket that they pressed once to hand in. */
let punches = '';
/** 🧶 The roll that they pressed once to unravel. */
let ravels = '';
/** 📰 The poster or newspaper that they look at from close by. */
let looks: PageKind | '' = '';
/** 📐 The blueprint that they may be about to build here. */
let builds: OwnPosters['builds'] | null = null;
/** ✉️ The letter that lies open. */
let open: PageKind | '' = '';
let amount: Amount = 10;
/** The key of whom the player gives something to. */
let to: string | null = null;

/** Who that is. The only one who is here need not be picked. (And whoever it was stays that:
 *  as they leave and somebody else comes, a press must not give it to those.) */
function friend(people: readonly Named[]): Named | null {
  if (to === null && people.length === 1) to = people[0].key;
  return people.find(({ key }) => key === to) ?? null;
}

function waitElsewhere(): string[] {
  return [...leftElsewhere()].flatMap(([room, things]) => {
    const name = deps.roomName(room);
    return name === null ? [] : [waitsThere(things, name)];
  });
}

function ownBooks(): OwnBook[] {
  return printsIn(readPack()).filter(isBook).map((kind) => {
    const { book, part, reads } = bookOf(kind);
    return { kind, book, part, reads, read: book !== null && hasRead(book), signed: isSignedBook(book) };
  });
}

function posters(): OwnPosters {
  const pack = readPack();
  const known = <T extends { kind: PageKind }>(all: readonly T[]): Array<T & { poster: Sheet; signed?: Signed }> => all.flatMap((one) => { const poster = sheetIn(one.kind); return poster ? [{ ...one, poster, signed: signedHow(poster) }] : []; });
  return { own: known(ownPosters().map((kind) => ({ kind, copies: pack[kind] }))), down: known(takenDown()), hangs: deps.hangsPosters(), looks, ...(builds && { builds }), now: Date.now() };
}

function letters(people: readonly Named[]): OwnLetter[] {
  const [pack, own] = [readPack(), getIdentityPub()];
  return ownLetters().map((kind) => {
    const letter = letterIn(kind)!;
    const { to, by } = letter;
    return {
      kind, letter, copies: pack[kind], mine: to.key === own, ...(open === kind && { open: { is: openLetter(kind) } }), known: by.key === own ? by.name : getContact(by.key)?.name ?? null,
      here: people.some(({ key }) => key === to.key),
    };
  });
}

function planes(): OwnPages {
  const called = (kind: PageKind): string => {
    const print = printIn(kind);
    return !print ? '' : isSingle(print) ? nameOfSingle(print) : print.title || plainTitle(print);
  };
  return { all: foldable().map((kind) => ({ kind, title: called(kind) })), picks: folds, refused: notThrown };
}

function tickets(people: readonly Named[]): OwnTicket[] {
  const [pack, own] = [readPack(), getIdentityPub()];
  return ownTickets().map((kind) => {
    const ticket = ticketIn(kind)!;
    return { kind, ticket, copies: pack[kind], genuine: isGenuine(ticket), mine: ticket.by.key === own, here: people.some(({ key }) => key === ticket.by.key), sure: punches === kind };
  });
}

function cards(): OwnCard[] {
  const [pack, own, contacts] = [readPack(), getIdentityPub(), listContacts()];
  return ownCards().map((kind) => {
    const card = cardIn(kind)!;
    const { key, name } = card.by;
    return {
      kind, card, copies: pack[kind], genuine: isTheirs(card), mine: key === own, known: contacts.find(({ pub }) => pub === key)?.name ?? null,
      namesake: contacts.some((one) => one.pub !== key && one.name.trim().toLowerCase() === name.trim().toLowerCase()),
    };
  });
}

function page(): PackPage {
  const [people, room] = [deps.people(), deps.left()];
  const whom = friend(people);
  return {
    pack: readPack(), paws: inPaws(), ravels: ravels !== '' && ravels === inPaws(), lays: deps.laysRugs(), arms: inArms(), people, to: whom, amount, gives: (kind) => (whom ? givable(whom.key, kind, () => room) : 0), left: room,
    swaps: swaps().filter(({ out, lie, waits }) => out || [lie, waits].some(({ a, b }) => oreTotal(a) + oreTotal(b) > 0)), noMat,
    crates: crates(), bays: bayNumbers(), along: takenAlong().map((one) => freightWords({ kind: 'took', ...one }, getIdentityPub())), drawers: ownDrawers(), freeDrawer: deps.freeDrawer(), trunks: trunksAway(), share: deps.editsRoom() ? roomsShare().ore : noOre(), earned: earned(), paid: paidHere(),
    clothes: clothes(), hand: inHand(), waits: waitingHere(), elsewhere: waitElsewhere(), books: ownBooks(), posters: posters(), letters: letters(people), notPosted, tickets: tickets(people), cameIn: ticketsCame(), notPunched, planes: planes(), faxes: faxesHere(), cards: cards(), tags: ownTags(), twice: Object.fromEntries(SKILLS.flatMap(({ skill }) => { const at = twiceAt(skill, levelOf(piecesOf(skill))); return at ? [[skill, at.to]] : []; })),
    pieces: { metalwork: piecesOf('metalwork'), assembly: piecesOf('assembly'), tailoring: piecesOf('tailoring'), electronics: piecesOf('electronics') }, me: getIdentityPub(), mayTake: (crate) => allowanceOf(crate).day > 0, mayPutOut: (crate) => mayPutOut(crate, deps.editsRoom()), notGiven, refused,
  };
}

async function press(what: string): Promise<void> {
  const [verb, of] = [what.slice(0, what.indexOf(':')), what.slice(what.indexOf(':') + 1)];
  const [wasRavels, wasPunches] = [ravels, punches];
  refused = notGiven = noMat = notPosted = notPunched = notThrown = ravels = punches = '';
  if (verb === 'hold') takeInPaws(isMade(of) ? of : null);
  else if (verb === 'read' && isBook(of)) {
    readBook(of);
    deps.done(beginWords(of));
  }
  else if (verb === 'shut') shutBook();
  else if (verb === 'ravel' && wasRavels !== of) ravels = of;
  else if ((verb === 'lay' || verb === 'rug' || verb === 'ravel') && isRoll(of)) {
    if (verb === 'rug' && !deps.laysRugs()) return;
    const why = await (verb === 'lay' ? layDown(of, deps.find, { left: deps.left, editsRoom: deps.editsRoom, back: noOre() }) : (verb === 'rug' ? layOutRoll : unravel)(of, null, deps.find));
    if (why) refused = why === 'bare' || why === 'many' || why === 'no floor' ? outRefusal(why, verb === 'lay' ? 'roll' : verb === 'rug' ? 'rug' : 'crate') : rollRefusal(why);
    else deps.done(verb === 'lay' ? '🧶 The roll lies here now. Others go on top of it, up to ten.' : verb === 'rug' ? '🧶 It lies here as a rug now. Move it in EDIT ROOM; removed there, it is a roll again, on the PACK page of your phone.'
      : '🧵 It is yarn again, in a crate beside you.');
  }
  else if (verb === 'hang' && isPages(of) || verb === 'rehang') {
    if (!deps.hangsPosters()) return;
    const why = isPages(of) ? await hangUp(of, deps.find, deps.left) : await hangAgain(of, deps.find);
    if (why) refused = hangRefusal(why);
    else deps.done(HUNG);
  }
  else if (what === 'fold') folds = !folds;
  else if (verb === 'throw') {
    const from = deps.foxAt();
    const why = !from || (of !== PAPER && !isPages(of)) ? 'gone' : await throwPlane(of, from, deps.findAhead, () => deps.left());
    if (why) notThrown = throwRefusal(why);
    else {
      folds = false;
      deps.done(THROWN);
    }
  }
  else if (verb === 'plan' && isPages(of)) {
    const plan = sheetIn(of);
    builds = builds?.kind === of || plan?.what !== 'plan' ? null : { kind: of, ...(mayEditHere() ? { fitted: fitHere(plan), why: '' } : { fitted: null, why: buildRefusal('not yours') }) };
  }
  else if (verb === 'build' && isPages(of)) {
    const plan = sheetIn(of);
    if (plan?.what !== 'plan' || builds?.kind !== of) return;
    const out = (readPack()[of] ?? 0) < 1 ? null : buildHere(plan);
    builds = out === null || typeof out === 'string' ? { kind: of, fitted: null, why: out === null ? 'It is not in your pack any more.' : buildRefusal(out) } : out.items.length === 0 ? { kind: of, fitted: out, why: '' } : null;
    if (out !== null && typeof out !== 'string' && out.items.length > 0) deps.done(builtWords(plan, out));
  }
  else if (verb === 'look' && isPages(of)) looks = looks === of ? '' : of;
  else if (verb === 'open' && isPages(of)) open = open === of ? '' : of;
  else if (verb === 'hand' && isPages(of)) {
    const whom = deps.people().find(({ key }) => key === letterIn(of)?.to.key);
    const given = whom ? await give(whom, of, 1, () => deps.left(), deps.findFor(whom)) : 0;
    if (typeof given === 'string') notPosted = given === 'unsaved' ? moveRefusal(given) : outRefusal(given, 'sack');
    else if (given < 1) notPosted = !whom ? 'They are not here any more.' : (readPack()[of] ?? 0) < 1 ? postRefusal('gone') : deps.left() < 1 ? postRefusal('heavy') : `Your sack for ${esc(whom.name)} is full.`;
  }
  else if (verb === 'punch' && isPages(of)) {
    const ticket = ticketIn(of);
    const room = cratesVisit();
    const isHere = (): boolean => cratesVisit() === room && deps.people().some(({ key }) => key === ticket?.by.key);
    if (wasPunches !== of) punches = of;
    else if (!ticket) notPunched = punchRefusal('gone');
    else {
      const why = await handIn(of, isHere);
      if (why) notPunched = punchRefusal(why);
      else deps.handedIn(punchedWords(ticket));
    }
  }
  else if (verb === 'bin' && isPages(of)) await (cardIn(of) ? throwCard : throwAway)(of);
  else if (verb === 'add' && isPages(of)) addFromCard(of);
  else if (verb === 'post' && isPages(of)) {
    const put = await crateFor(of, deps.find, deps.left);
    if (typeof put === 'string') notPosted = postRefusal(put);
    else deps.toCrate(put.id);
  }
  else if (verb === 'unhang') {
    const out = await takeAll(of, isMine);
    if (typeof out === 'string') refused = moveRefusal(out);
    else if (oreTotal(out.took) === 0) refused = 'Your pack is full.';
  }
  else if (what === 'pick') deps.pick();
  else if (what === 'jack') deps.jack();
  else if (verb === 'fetch') deps.fetch(of);
  else if (verb === 'go') deps.toCrate(of);
  else if (verb === 'drawer') deps.toDrawer(of);
  else if (verb === 'empty') {
    const out = await (of === 'share' ? takeShare(deps.editsRoom) : of === 'pay' ? takePay() : of === 'paid' ? fetchPaid() : (isShared(of) ? emptyTrunk : emptyDrawer)(of));
    if (typeof out === 'string') refused = moveRefusal(out);
  }
  else if (verb === 'back') {
    const out = await takeBack(of);
    if (typeof out === 'string') refused = moveRefusal(out);
  }
  else if (verb === 'wait') {
    const why = await fetchWaiting(Number(of));
    if (why) refused = staysWords(why);
  }
  else if (what === 'bare' || verb === 'wear') {
    const why = what === 'wear:hand' ? await putOnFromHand() : await change(what === 'bare' ? null : of) ? null : 'unsaved';
    if (why) refused = notOnWords(why);
  }
  else if (what === 'dress') {
    const why = await fetchClothes();
    if (why) refused = notOnWords(why);
  }
  else if (verb === 'box') {
    const why = await pack(of);
    if (why) refused = staysWords(why);
  }
  else if (verb === 'to') to = of;
  else if (verb === 'amount') amount = AMOUNTS.find((n) => `${n}` === of) ?? amount;
  else if (verb === 'give') {
    const [whom, ore] = [friend(deps.people()), kindsIn(readPack()).find(({ kind }) => kind === of)];
    const given = whom && ore ? await give(whom, ore.kind, amount === 'all' ? Infinity : amount, () => deps.left(), deps.findFor(whom)) : 0;
    if (typeof given === 'string') notGiven = given === 'unsaved' ? moveRefusal(given) : outRefusal(given, 'sack');
  } else if (verb === 'swap') {
    const other = [...deps.people(), ...swaps().map((swap) => swap.other)].find(({ key }) => key === of);
    const laid = other && layOut(other, deps.findMat(other));
    if (typeof laid === 'string') noMat = outRefusal(laid, 'mat');
    else if (laid) deps.toMat(laid.mat);
  } else {
    const kind = what === 'can' ? 'can' : 'crate';
    const put = verb === 'out' ? putOutAgain(of, isSack(of) ? deps.findFor() : deps.find) : newCrate(deps.find, undefined, kind);
    if (typeof put === 'string') refused = outRefusal(put, nameOf(verb === 'out' ? of : `${kind}-`));
    else if (verb === 'out') deps.done(`${isCan(of) ? '🛢️' : '📦'} The ${nameOf(of)} is out again.`);
    else if (kind === 'can') deps.done('🛢️ Your gas can is down. Walk up to it to fill it out of this module’s tanks. A pallet jack takes it along.');
    else deps.done('📦 Your crate is down. Walk up to it to put something in, and to say who else can open it.');
  }
}

/** Show it in `host`, the phone's PACK view. `whom`: the key of somebody here to give
 *  something to. */
export function renderPackApp(host: HTMLElement, by: PackAppDeps, whom: string | null = null): void {
  deps = by;
  to = whom;
  looks = open = '';
  builds = null;
  refused = notGiven = noMat = notPosted = notPunched = notThrown = punches = '';
  folds = false;
  if (show) {
    show();
    return;
  }
  wireButtonKeys(host);
  show = showLive(host, { html: () => packPageHtml(page()), press });
  // (As it opens it is drawn anyway.)
  // (Nor does a phone that is put away forget which page it was on.)
  keepPackAppUp = () => { if (host.classList.contains('active') && phoneIsUp()) show!(); };
  subscribePaws(() => keepPackAppUp());
  subscribeReading(() => keepPackAppUp());
  subscribeCrates(() => keepPackAppUp());
}

/** Bring it up to date while it is on screen: whenever something moves, and once a second
 *  (main.ts tendBuilds), as others come and go. */
export let keepPackAppUp = (): void => {};
