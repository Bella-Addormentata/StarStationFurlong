// packApp.ts tests: what the SpacePhone's PACK page says, and which buttons it has.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';

vi.mock('./identity', () => ({ getPlayerId: () => 'Ann', getPlayerName: () => 'Ann' }));
vi.mock('./keypair', () => ({ getIdentityPub: () => 'ann-key', hasStoredIdentity: () => true }));
// (It watches the phone's own class names.)
vi.mock('./phoneKeys', () => ({ wireButtonKeys: () => undefined }));

import { clothes, worn } from './closetHere';
import { payIdOf, shareIdOf, tillIdOf } from './crates';
import type { Crate, Named } from './crates';
import { bindCratesDoc, crateKind, crateOf, crates, noteCrateCount, noteFreighted, writeCrate } from './cratesDoc';
import { setRoomStateArrivedCheck } from './croupier';
import { moveCargo, type FindSpot } from './cratesHere';
import { claimDrawer, freeDrawerNear } from './drawersHere';
import { bindFurnitureDoc, deleteFurnitureItem, readAllFurniture, writeFurnitureItem } from './furnitureDoc';
import { noMaterials } from './moduleBuild';
import { bindModuleBuildDoc } from './moduleBuildDoc';
import { readyCuts } from './cuts';
import { GARMENT } from './garment';
import { KNITS } from './knitTestKit';
import { goodsOf } from './knitting';
import { noOre, oreOf } from './ore';
import { inArms, readPack, waiting } from './orePack';
import { outRefusal } from './cratePanel';
import { keepPackAppUp, packPageHtml, renderPackApp } from './packApp';
import type { OwnBook, PackAppDeps, PackPage } from './packApp';
import type { BookKind, PageKind } from './bookKinds';
import { kindOfPrint, type Book } from './books';
import { rollOf } from './rolls';
import { bindSwapsDoc, noteMade } from './swapsDoc';
import { movePart, swapWith, swaps, type Swap } from './swapsHere';
import { useTrunk } from './trunksHere';

const [ann, bo] = [{ key: 'ann-key', name: 'Ann' }, { key: 'bo-key', name: 'Bo <b>' }];
const crate = (id: string, over: Partial<Crate> = {}): Crate => ({ id, label: { by: ann, at: 1, opens: [] }, ore: noOre(), owes: noOre(), stands: true, ...over });
const page = (over: Partial<PackPage> = {}): PackPage => ({
  pack: noOre(), paws: null, ravels: false, lays: true, arms: null, people: [], to: null, amount: 10, gives: () => 0, left: Infinity, swaps: [], noMat: '', crates: [], bays: new Map(), along: [], drawers: [], freeDrawer: null, trunks: [], share: noOre(), earned: crate('pay-1'), paid: noOre(), waits: [], elsewhere: [], clothes: [], hand: null, pieces: { metalwork: 0, assembly: 0, tailoring: 0, electronics: 0 }, books: [], posters: { own: [], down: [], hangs: true, looks: '', now: 0 }, letters: [], notPosted: '', tickets: [], cameIn: [], notPunched: '', planes: { all: [], picks: false, refused: '' }, faxes: [], cards: [], tags: [], twice: {}, me: ann.key, mayTake: () => false, mayPutOut: () => false, notGiven: '', refused: '', ...over,
});
const words = (over?: Partial<PackPage>): string => packPageHtml(page(over)).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
const buttons = (over?: Partial<PackPage>): string[] => [...packPageHtml(page(over)).matchAll(/data-press="([^"]*)"/g)].map(([, what]) => what);

describe('📖 the books on the PACK page', () => {
  const book: Book = { what: 'skill', skill: 'assembly', vol: 2, to: 45, title: 'Bolts & <nuts>', by: bo, cover: 'card' };
  const kind = kindOfPrint(book) as BookKind;
  const one: OwnBook = { kind, book, part: 0, read: false, reads: false, signed: true };
  const held = (over: Partial<PackPage> = {}): Partial<PackPage> => ({ pack: oreOf({ [kind]: 2, iron: 1 }), books: [one], ...over });
  it('are there to be read, with who wrote them and what they help with', () => {
    expect(words(held())).toMatch(/◆ 1 iron ore 📖 YOUR BOOKS Bolts &amp; &lt;nuts&gt; · 2 COPIES by Bo &lt;b&gt; ASSEMBLY, from level 25 to 45 READ IT TAKE IT IN YOUR PAWS 📚 Put one on a BOOKSHELF, and everybody in that room can read it\. ✋/);
    expect(buttons(held()).slice(0, 2)).toEqual([`read:${kind}`, `hold:${kind}`]);
    expect(buttons(held({ paws: kind })).slice(0, 2)).toEqual([`read:${kind}`, 'hold:']);
    expect([words(held({ books: [{ ...one, part: 0.42 }] })), words(held({ books: [{ ...one, read: true }] }))]).toEqual([expect.stringContaining('42% read READ ON'), expect.stringContaining('✓ READ READ IT AGAIN')]);
    const at = held({ paws: kind, books: [{ ...one, part: 0.42, reads: true }] });
    expect([words(at), buttons(at).slice(0, 2)]).toEqual([expect.stringContaining('Your fox is reading it: 42% SHUT IT PUT IT AWAY'), ['shut:', 'hold:']]);
    expect(words(held({ books: [{ ...one, signed: false }] }))).toMatch(/by .* It isn’t signed with the key of .*, so somebody else may have written it\./);
    expect(words(held({ books: [{ ...one, book: null }] }))).toContain('A book · 2 COPIES. Your game does not know yet what is in it.');
    const arms = { kind: 'cooler' as const };
    expect([words(held({ arms })).includes('To read one, set down first what is in your arms.'), buttons(held({ arms })).some((what) => what.startsWith('read:'))]).toEqual([true, false]);
  });
  it('are said to have been read beside the skill that they help with', () => {
    expect(words({ twice: { assembly: 45 } })).toMatch(/ASSEMBLY 0 .* 📖 You have read a book on it: what you make counts twice up to level 45\. .*TAILORING/);
    expect(words()).not.toContain('counts twice');
  });
});

it('🏷️ the labels for crates are on the PACK page, and where they go', () => {
  const tag = { what: 'tag', title: 'Ice <b>', line: 'Cold', ink: 'black', by: bo } as const;
  const kind = kindOfPrint(tag) as PageKind;
  const over = { pack: oreOf({ [kind]: 5, iron: 1 }), tags: [{ kind, tag, copies: 5 }] };
  expect(words(over)).toMatch(/◆ 1 iron ore 🏷️ LABELS Ice &lt;b&gt; · 5 LABELS Cold Go to a crate of yours to stick one on it\./);
  expect(words()).not.toContain('LABELS');
});

describe('the PACK page', () => {
  it('says what is in the pack, or where to get some, and puts a crate down', () => {
    expect(words()).toMatch(/^YOUR PACK 0 \/ 50 It is empty\. Ore is dug .+\. ✋ PICK SOMETHING UP 🛒 GET A PALLET JACK A pallet jack moves full crates and big furniture, through doors and aboard ships too\. 📦 PUT A CRATE DOWN HERE 🛢️ PUT A GAS CAN DOWN HERE A crate holds 50 units of ore, ice and building materials\. A gas can holds 1,000 hydrogen or oxygen, or 50 water or CO₂, out of a module’s tanks\. Fill either for yourself or for a friend: you say who can open it\. 📈 YOUR SKILLS ⚒️ METALWORK 0 It grows with what you make of ore at a workshop, or cut on a LATHE or a MILL\. 🔩 ASSEMBLY 0 It grows with machines and robots that you make, and with repairs\. 🧵 TAILORING 0 It grows with clothes that you cut and sew at a SEWING BENCH\. 🔌 ELECTRONICS 0 It grows with motors and control boards that you make at an ELECTRONICS BENCH\.$/);
    expect(words({ pieces: { metalwork: 100, assembly: 100, tailoring: 100, electronics: 100 } })).toMatch(/METALWORK 40 About one piece in 13 costs you no ore\. 🔩 ASSEMBLY 40 Your work is done 13% sooner, and less of it comes out broken\. 🧵 TAILORING 40 Your scissors go astray 36% less\. 🔌 ELECTRONICS 40 Your work is done 13% sooner, and in 16 of 100 tries one more comes out\.$/);
    expect(words({ pack: oreOf({ iron: 20, ice: 5 }) })).toMatch(/^YOUR PACK 25 \/ 50 ◆ 20 iron ore ◆ 5 ice ✋ PICK SOMETHING UP 🛒 GET A PALLET JACK A pallet jack moves full crates and big furniture, through doors and aboard ships too\. 📦 PUT/);
    expect(packPageHtml(page({ pack: oreOf({ iron: 20, ice: 5 }) }))).toContain('width:50.0%');
    expect(buttons()).toEqual(['pick', 'jack', 'new', 'can']);
  });

  it('says what is in the arms, in place of picking something up', () => {
    const arms = { kind: 'cargo-crate' as const, crate: { label: { by: bo, at: 1, opens: [] }, ore: { ...oreOf({ ice: 4 }), beam: 9 } } };
    expect(words({ arms })).toContain('✋ In your arms: a crate with 4 ice and 9 steel beams. 📦 PUT A CRATE DOWN HERE');
    expect(buttons({ arms })).toEqual(['new', 'can']);
  });

  it('says what is on a pallet jack, or has something lifted with it', () => {
    const jack = { kind: 'pallet-jack' as const };
    expect([words({ arms: jack }), buttons({ arms: jack })]).toEqual([expect.stringContaining('🛒 You have a pallet jack. 🛒 LIFT SOMETHING 📦 PUT A CRATE DOWN HERE'), ['pick', 'new', 'can']]);
    const arms = { ...jack, load: { kind: 'sofa-back' as const } };
    expect([words({ arms }), buttons({ arms })]).toEqual([expect.stringContaining('🛒 On your pallet jack: a sofa. 📦 PUT A CRATE DOWN HERE'), ['new', 'can']]);
  });

  it('says why no crate came of it, in place of what one is for', () => {
    const said = words({ refused: outRefusal('no floor', 'crate') });
    expect(said).toMatch(/🛢️ PUT A GAS CAN DOWN HERE There is no free floor for a crate here\. 📈 YOUR SKILLS/);
    expect((['coming', 'bare', 'many'] as const).map((why) => outRefusal(why, 'crate'))).toEqual([
      'This room is still coming in: try again in a moment.',
      'Nobody has furnished this module yet. Its owner has to come here first.',
      'There are 24 crates and gas cans on the floor of this room already. There may be room for more crates in a rack.',
    ]);
  });

  it('lists the crates here, whose they are, what is in them and who can open them', () => {
    const crates = [
      crate('crate-a', { ore: { ...oreOf({ copper: 7 }), pipe: 2 } }),
      crate('crate-b', { label: { by: bo, at: 2, opens: 'all' } }),
    ];
    expect(words({ crates })).toMatch(/CRATES IN THIS ROOM · 2 YOUR CRATE · 9 \/ 50 7 copper ore and 2 copper pipes\. Only you can open it\. BO &lt;B&gt;’S CRATE · 0 \/ 50 It is empty\. Everybody here can open it\.$/);
    expect(buttons({ crates })).toEqual(['pick', 'jack', 'new', 'can']);
    expect(packPageHtml(page({ crates: [crate('crate-b', { label: { by: bo, at: 2, opens: [] } })] }))).toContain('Only Bo &lt;b&gt; can open it.');
  });

  it('shows the way to those in racks, and only counts the ones there that are not for the player', () => {
    const others = Array.from({ length: 3 }, (_, i) => crate(`crate-c${i}`, { label: { by: bo, at: 3, opens: [] }, ore: oreOf({ ice: 9 }) }));
    const crates = [
      crate('crate-a'), crate('crate-b', { label: { by: bo, at: 2, opens: [ann] } }), ...others,
      crate('crate-d', { label: { by: bo, at: 4, opens: [] } }), crate('crate-e', { label: { by: bo, at: 5, opens: 'all' } }),
    ];
    const bays = new Map([['crate-a', 0], ['crate-b', 3], ['crate-c0', 1], ['crate-c1', 2], ['crate-c2', 5], ['crate-e', 6]]);
    const said = words({ crates, bays });
    expect(said).toContain('CRATES IN THIS ROOM · 7 YOUR CRATE · 0 / 50 It is empty. Only you can open it. It stands in a rack, in bay 1. GO TO IT BO');
    expect(said).toMatch(/Only you and Bo &lt;b&gt; can open it\. It stands in a rack, in bay 4\. GO TO IT BO/);
    // One on the floor is listed whoever may open it.
    expect(said).toMatch(/Only Bo &lt;b&gt; can open it\. You can put something in\. BO &lt;B&gt;’S CRATE · 0 \/ 50 It is empty\. Everybody here can open it\. It stands in a rack, on top\. GO TO IT 3 of them stand in a rack and are not yours to open\.$/);
    expect(said).not.toContain('9 ice');
    expect(buttons({ crates, bays })).toEqual(['pick', 'jack', 'new', 'can', 'go:crate-a', 'go:crate-b', 'go:crate-e']);
    expect(words({ crates: others.slice(0, 1), bays })).toMatch(/CRATES IN THIS ROOM · 1 1 of them stands in a rack and is not yours to open\.$/);
  });

  it('📮 says where one goes, and shows the way to it, or who took one along', () => {
    const to = { station: 'moon', room: 'moon-dock', name: 'Moon <b>', at: 9 };
    const crates = [
      crate('crate-a', { label: { by: bo, at: 1, opens: [], to } }), crate('crate-b', { label: { by: bo, at: 2, opens: [], to } }),
      crate('crate-c', { label: { by: ann, at: 3, opens: [], to, came: { key: 'cy-key', name: 'Cy' } } }),
    ];
    const bays = new Map([['crate-b', 1]]);
    const said = words({ crates, bays });
    expect(said).toMatch(/You can put something in\. 📮 It goes to Moon &lt;b&gt;\. Whoever goes there can take it along\. GO TO IT BO/);
    // Also one in a rack that isn't the player's to open.
    expect(said).toMatch(/Whoever goes there can take it along\. It stands in a rack, in bay 2\. GO TO IT YOUR CRATE · 0 \/ 50 It is empty\. Only you can open it\. 📮 Cy brought it here\.$/);
    expect(buttons({ crates, bays })).toEqual(['pick', 'jack', 'new', 'can', 'go:crate-a', 'go:crate-b']);
    // One that is put away with something in it is nowhere to be picked up.
    const away = { crates: [crate('crate-a', { ore: oreOf({ ice: 1 }), stands: false, label: { by: ann, at: 1, opens: [], to } })], mayPutOut: () => true };
    expect(buttons(away)).toEqual(['pick', 'jack', 'new', 'can', 'out:crate-a']);
    expect(words({ along: ['📮 Bo <b> took your crate for Moon base along.'], crates: crates.slice(0, 1) })).toContain('you say who can open it. 📮 Bo &lt;b&gt; took your crate for Moon base along. 📈 YOUR SKILLS');
  });

  it('🚀 shows a company’s in a rack to who may take something out of it', () => {
    const own = crate('crate-a', { label: { by: { key: 'co-id', name: 'Acme' }, at: 1, opens: [], co: true } });
    const state = { crates: [own], bays: new Map([['crate-a', 0]]) };
    expect(words(state)).toMatch(/1 of them stands in a rack and is not yours to open\.$/);
    expect(words({ ...state, mayTake: ({ id }) => id === 'crate-a' })).toMatch(/🚀 ACME’S CRATE · 0 \/ 50 It is empty\. It belongs to the company Acme\. Its managers can open it, and whoever they let\. It stands in a rack, in bay 1\. GO TO IT$/);
  });

  it('📮 has what the player earned here, as far as they have not taken it', () => {
    expect(words()).not.toContain('EARNED');
    const [pay, box] = [crate('pay-1', { ore: oreOf({ iron: 3, ice: 1 }) }), (said: string): string => /WHAT YOU EARNED HERE.*?(?= ✋)/.exec(said)![0]];
    expect(box(words({ earned: pay }))).toBe('WHAT YOU EARNED HERE 3 iron ore and 1 ice. It is for the crates that you brought. TAKE IT');
    expect(buttons({ earned: pay })).toEqual(['empty:pay', 'pick', 'jack', 'new', 'can']);
    expect(box(words({ earned: pay, pack: oreOf({ iron: 50 }) }))).toBe('WHAT YOU EARNED HERE 3 iron ore and 1 ice. It is for the crates that you brought. Your pack is full.');
    // Or what they took twice, and why they get nothing for the next one.
    expect(box(words({ earned: crate('pay-1', { owes: oreOf({ iron: 2 }) }) }))).toBe('WHAT YOU EARNED HERE It is empty. 2 iron ore came out of it twice. What goes in next makes up for that first.');
  });

  it('puts one out again that was put away, for who may; one it cannot is left out, as is an empty one', () => {
    const crates = [crate('crate-a', { ore: oreOf({ copper: 7 }), stands: false }), crate('crate-b', { stands: false })];
    const mayPutOut = ({ id }: Crate): boolean => id === 'crate-a';
    expect(words({ crates, mayPutOut })).toMatch(/· 1 YOUR CRATE · 7 \/ 50 7 copper ore\. It was put away, with what is in it\. PUT IT OUT$/);
    expect(buttons({ crates, mayPutOut })).toEqual(['pick', 'jack', 'new', 'can', 'out:crate-a']);
    expect(words({ crates })).not.toContain('CRATES IN THIS ROOM');
    // One that owes what was taken out of it twice, too.
    expect(words({ crates: [crate('crate-a', { owes: oreOf({ iron: 4 }), stands: false })], mayPutOut }))
      .toMatch(/· 0 \/ 50 It is empty\. 4 iron ore came out of it twice\. What goes in next makes up for that first\. It was put away\. PUT IT OUT$/);
  });

  it('🛢️ lists the gas cans here below the crates, how full they are and with what', () => {
    const can = (n: number, inside: Record<string, number>, over: Partial<Crate> = {}): Crate => crate(`can-${n}`, { ore: { ...noOre(), ...inside }, ...over });
    const cans = [can(1, { hydrogen: 800 }), can(2, { water: 9 }, { label: { by: bo, at: 2, opens: 'all' } }), can(3, {}, { label: { by: bo, at: 3, opens: [] } })];
    const said = words({ crates: [cans[0], crate('crate-a', { ore: oreOf({ ice: 7 }) }), ...cans.slice(1)] });
    expect(said).toMatch(/A gas can holds 1,000 hydrogen or oxygen, or 50 water or CO₂, out of a module’s tanks\. .+ CRATES IN THIS ROOM · 1 YOUR CRATE · 7 \/ 50 7 ice\. Only you can open it\. GAS CANS IN THIS ROOM · 3 /);
    expect(said.split('GAS CANS IN THIS ROOM · 3 ')[1]).toBe([
      'YOUR GAS CAN · 80% FULL 800 hydrogen. Only you can open it.', 'BO &lt;B&gt;’S GAS CAN · 18% FULL 9 water. Everybody here can open it.',
      'BO &lt;B&gt;’S GAS CAN · 0% FULL It is empty. Only Bo &lt;b&gt; can open it. You can put something in.'].join(' '));
    // One that was put away comes out again for who may do that, and is not on the page for anybody else.
    const away = can(1, { oxygen: 40 }, { stands: false });
    expect([buttons({ crates: [away], mayPutOut: () => true }), words({ crates: [away], mayPutOut: () => true }).split('· 1 ')[1], words({ crates: [away] }).includes('GAS CANS IN')]).toEqual([
      ['pick', 'jack', 'new', 'can', 'out:can-1'], 'YOUR GAS CAN · 4% FULL 40 oxygen. It was put away, with what is in it. PUT IT OUT', false]);
    // 📮 One that is sent somewhere has the way to it.
    const to = { station: 'moon', room: 'moon-dock', name: 'Moon base', at: 9 };
    expect([buttons({ crates: [can(4, { water: 50 }, { label: { by: bo, at: 4, opens: [], to } })] }), outRefusal('no floor', 'gas can')])
      .toEqual([['pick', 'jack', 'new', 'can', 'go:can-4'], 'There is no free floor for a gas can here.']);
  });
});

describe('giving some of what is in the pack to somebody', () => {
  const cy = { key: 'cy-key', name: 'Cy' };
  const pack = oreOf({ iron: 20, ice: 5 });
  const gives = (kind: string): number => ({ iron: 20, ice: 5 })[kind] ?? 0;
  const sack = (over: Partial<Crate> = {}): Crate => crate('sack-a', { label: { by: ann, at: 1, opens: [cy] }, ore: oreOf({ iron: 8 }), ...over });

  it('is there as long as there is something in it and somebody here, and asks who it is for', () => {
    for (const nobody of [{ pack, people: [] }, { people: [bo, cy] }]) expect(words(nobody)).not.toContain('GIVE');
    expect(words({ pack, people: [bo, cy] })).toContain('🎁 GIVE SOME OF IT TO BO &lt;B&gt; CY Pick one of them here, or tap their fox. ✋');
    expect(buttons({ pack, people: [bo, cy] })).toEqual(['to:bo-key', 'to:cy-key', 'pick', 'jack', 'new', 'can']);
  });

  it('has a button for each kind there is, with as much as goes at a press, and says how it gets to them', () => {
    const to = { pack, people: [bo, cy], to: cy, gives };
    expect(words(to)).toContain('CY 1 10 ALL 10 IRON ORE 5 ICE It waits in a sack beside you until Cy takes it. Until then you can take it back. 🤝 SWAP SOMETHING WITH CY ✋');
    expect(buttons(to)).toEqual(['to:bo-key', 'to:cy-key', 'amount:1', 'amount:10', 'amount:all', 'give:iron', 'give:ice', 'swap:cy-key', 'pick', 'jack', 'new', 'can']);
    expect(words({ ...to, amount: 1 })).toContain('ALL 1 IRON ORE 1 ICE It');
    expect(words({ ...to, amount: 'all' })).toContain('ALL 20 IRON ORE 5 ICE It');
    // Who it is and how much are to be seen in the chips themselves.
    const lit = (over: Partial<PackPage>): string[] => [...packPageHtml(page({ ...to, ...over })).matchAll(/data-press="([^"]*)"[^>]*aria-pressed="true"/g)].map(([, what]) => what);
    expect([lit({}), lit({ to: bo, amount: 'all' })]).toEqual([['to:cy-key', 'amount:10'], ['to:bo-key', 'amount:all']]);
  });

  it('says why there is nothing to give: a full sack, or a full ship, or no floor for it', () => {
    const none = { pack, people: [cy], to: cy };
    expect(words(none)).toContain('Your sack for Cy is full.');
    expect(words({ ...none, left: 0 })).toContain('The ship can carry no more ore, in a sack either.');
    const refused = words({ ...none, gives, notGiven: outRefusal('no floor', 'sack') });
    expect(refused).toContain('5 ICE There is no free floor for a sack here. 🤝');
    expect(refused).not.toContain('It waits');
  });

  it('is one way of two: 🤝 the other is a swap, and one that is on has a box with what lies there and the way to it', () => {
    const [none, sides] = [noOre(), { a: 'swap-xa', b: 'swap-xb' }];
    const swap: Swap = {
      mat: 'mat-x', on: sides, out: true, other: bo, side: 'b', deal: { n: 0, made: new Map(), gave: { a: none, b: none } }, put: 0, at: 'p', said: {},
      lie: { a: none, b: none }, waits: { a: none, b: none }, owes: { put: none, get: none }, ok: { a: false, b: false }, bound: false, asked: false,
    };
    const to = { pack, people: [bo, cy], gives };
    expect(words({ ...to, to: cy, swaps: [swap] })).toContain('SWAP SOMETHING WITH CY YOUR SWAP WITH BO &lt;B&gt; There is nothing on the mat yet. GO TO THE MAT ✋');
    expect(words({ ...to, to: bo, swaps: [swap] })).not.toContain('SOMETHING WITH');
    expect(buttons({ swaps: [swap] })).toEqual(['swap:bo-key', 'pick', 'jack', 'new', 'can']);
    const on = { ...swap, lie: { a: oreOf({ iron: 4 }), b: oreOf({ ice: 2 }) }, waits: { a: oreOf({ copper: 1 }), b: oreOf({ silica: 3 }) } };
    expect(words({ swaps: [{ ...on, out: false }] })).toContain(
      'You put down 2 ice. Bo &lt;b&gt; put down 4 iron ore. 1 copper ore on Bo &lt;b&gt;’s side: that is yours now. Bo &lt;b&gt; still has to take 3 silica. LAY THE MAT OUT AGAIN');
    expect(words({ ...to, to: cy, noMat: outRefusal('no floor', 'mat') })).toContain('SWAP SOMETHING WITH CY There is no free floor for a mat that both of you can get to. ✋');
  });

  it('lists the sacks that are the player’s, or for them, and none between others', () => {
    const theirs = sack({ id: 'sack-b', label: { by: bo, at: 2, opens: [ann] }, ore: oreOf({ ice: 2 }) });
    const others = sack({ id: 'sack-c', label: { by: bo, at: 3, opens: [cy] } });
    const crates = [sack(), theirs, others, crate('crate-a')];
    const said = words({ crates });
    expect(said).toMatch(/Ore is dug [^.]+\. YOUR SACK FOR CY · 8 \/ 50 8 iron ore\. TAKE IT BACK BO &lt;B&gt;’S SACK FOR YOU · 2 \/ 50 2 ice\. TAKE IT ✋ .* CRATES IN THIS ROOM · 1 YOUR CRATE/);
    expect(buttons({ crates })).toEqual(['fetch:sack-a', 'fetch:sack-b', 'pick', 'jack', 'new', 'can']);
    // But for one that was put away, which who edits the room can put out again.
    const away = { crates: [{ ...others, stands: false }], mayPutOut: () => true };
    expect(words(away)).toContain('BO &lt;B&gt;’S SACK FOR CY · 8 / 50 8 iron ore. It was put away, with what is in it. PUT IT OUT');
    expect(buttons(away)).toEqual(['out:sack-c', 'pick', 'jack', 'new', 'can']);
  });

  it('leaves an empty sack out, but tells its owner of what came out of it twice', () => {
    const gone = { ore: noOre(), stands: false };
    expect(words({ crates: [sack(gone)] })).not.toContain('SACK');
    const owes = sack({ ...gone, owes: oreOf({ iron: 3 }) });
    expect(words({ crates: [owes] })).toContain('YOUR SACK FOR CY · 0 / 50 It is empty. 3 iron ore came out of it twice. What goes in next makes up for that first. ✋');
    expect([buttons({ crates: [owes] }), words({ crates: [owes], me: cy.key })]).toEqual([['pick', 'jack', 'new', 'can'], expect.not.stringContaining('SACK')]);
  });
});

describe('🗄️ the player’s own drawer', () => {
  const drawer = (over: Partial<Crate> = {}): Crate => crate('drawer-a', { label: { by: ann, at: 1, opens: [], berth: 'bunk:1' }, ore: oreOf({ iron: 8 }), ...over });

  it('is on the page with what is in it, and the way to it', () => {
    const drawers = [drawer()];
    expect(words({ drawers })).toMatch(/Ore is dug [^.]+\. YOUR DRAWER · 8 \/ 50 8 iron ore\. It is under a bunk bed here\. GO TO IT ✋ /);
    // (There is one for each player: another that is free is nothing to them.)
    expect([buttons({ drawers }), buttons({ drawers, freeDrawer: 'bunk:0' })]).toEqual(Array(2).fill(['drawer:bunk:1', 'pick', 'jack', 'new', 'can']));
    expect(words({ drawers: [drawer({ ore: noOre(), owes: oreOf({ ice: 2 }) })] })).toContain('YOUR DRAWER · 0 / 50 It is empty. 2 ice came out of it twice. What goes in next makes up for that first. It is under');
  });

  it('comes out of there with what is in it, if it was put away, as far as there is room in the pack', () => {
    const drawers = [drawer({ stands: false })];
    expect(words({ drawers })).toContain('YOUR DRAWER · 8 / 50 8 iron ore. It was put away. TAKE OUT WHAT IS IN IT ✋');
    expect(buttons({ drawers, freeDrawer: 'bunk:0' })).toEqual(['empty:drawer-a', 'drawer:bunk:0', 'pick', 'jack', 'new', 'can']);
    const full = { drawers, pack: oreOf({ copper: 50 }) };
    expect([words(full), buttons(full)]).toEqual([expect.stringContaining('It was put away. Your pack is full. ✋'), ['pick', 'jack', 'new', 'can']]);
    // One that only owes something says so, and an empty one is left out.
    const owes = drawer({ ore: noOre(), owes: oreOf({ ice: 2 }), stands: false });
    expect([words({ drawers: [owes] }), buttons({ drawers: [owes] })]).toEqual([expect.stringContaining('makes up for that first. It was put away. ✋'), ['pick', 'jack', 'new', 'can']]);
    expect(words({ drawers: [drawer({ ore: noOre(), stands: false })] })).not.toContain('DRAWER');
  });

  it('is offered to whoever has none, where one is free', () => {
    expect(words({ freeDrawer: 'bunk:0' })).toMatch(/Ore is dug [^.]+\. 🗄️ GET A DRAWER UNDER A BUNK BED ✋ /);
    expect(buttons({ freeDrawer: 'bunk:0' })).toEqual(['drawer:bunk:0', 'pick', 'jack', 'new', 'can']);
  });

  it('is not led to by anything but text, however somebody called the bed', () => {
    const berth = '"><img src=x onerror=alert(1)>:0';
    for (const over of [{ freeDrawer: berth }, { drawers: [drawer({ label: { by: ann, at: 1, opens: [], berth } })] }]) {
      const html = packPageHtml(page(over));
      expect(html).not.toContain('<img');
      expect(html).toContain('data-press="drawer:&quot;&gt;&lt;img src=x onerror=alert(1)&gt;:0"');
    }
  });

  it('is no crate, and no other player’s is on the page', () => {
    const crates = [drawer(), drawer({ id: 'drawer-b', label: { by: bo, at: 2, opens: [], berth: 'bunk:0' } })];
    expect(words({ crates, mayPutOut: () => true })).not.toMatch(/DRAWER|CRATES/);
  });
});

describe('🧰 what is the player’s in a trunk that is gone', () => {
  const trunk = crate('trunk-a', { label: { by: { key: 'room', name: 'The room' }, at: 0, opens: [], berth: 'storage-trunk:0' }, ore: oreOf({ iron: 8 }), stands: false });

  it('is on the page, and comes out as far as there is room in the pack', () => {
    expect(words({ trunks: [trunk] })).toMatch(/Ore is dug [^.]+\. THE ROOM’S TRUNK 8 iron ore\. It was put away, with this in it for you\. TAKE THAT OUT ✋ /);
    expect(buttons({ trunks: [trunk, { ...trunk, id: 'trunk-b' }] })).toEqual(['empty:trunk-a', 'empty:trunk-b', 'pick', 'jack', 'new', 'can']);
    // 📚 On a bookshelf, too.
    expect(words({ trunks: [{ ...trunk, id: 'shelf-a' }] })).toMatch(/THE ROOM’S BOOKSHELF 8 iron ore\. It was put away, with this on it for you\. TAKE THAT OUT ✋ /);
    const full = { trunks: [trunk], pack: oreOf({ copper: 50 }) };
    expect([words(full), buttons(full)]).toEqual([expect.stringContaining('with this in it for you. Your pack is full. ✋'), ['pick', 'jack', 'new', 'can']]);
    // (It is no crate that could be put out.)
    expect(words({ crates: [trunk], mayPutOut: () => true })).not.toMatch(/TRUNK|CRATES IN/);
  });
});

describe('🏬 the room’s share of what others put in its racks', () => {
  it('is on the page of who may edit the room, and comes out as far as there is room in the pack', () => {
    const share = oreOf({ iron: 3, ice: 1 });
    expect([words({ share }), buttons({ share })]).toEqual([expect.stringMatching(/Ore is dug [^.]+\. THIS ROOM’S SHARE 3 iron ore and 1 ice\. It is out of what others put in the racks here\. TAKE IT ✋ /), ['empty:share', 'pick', 'jack', 'new', 'can']]);
    const full = { share, pack: oreOf({ copper: 50 }) };
    expect([words(full), buttons(full)]).toEqual([expect.stringContaining('put in the racks here. Your pack is full. ✋'), ['pick', 'jack', 'new', 'can']]);
    expect(words()).not.toContain('SHARE');
    // (It is no crate that could be put out, or that is one of somebody's.)
    expect(words({ crates: [crate('share-a', { ore: share, label: { by: { key: 'room', name: 'The room' }, at: 0, opens: [] } })], mayPutOut: () => true })).not.toMatch(/ROOM|CRATES IN/);
  });
});

describe('🧬 what the player left as they beamed out', () => {
  const left = (over: Partial<Crate> = {}): Crate => crate('crate-l', { label: { by: ann, at: 1, opens: [], left: true }, ore: oreOf({ ice: 12 }), ...over });
  const chair = { n: 3, room: 'home', what: { kind: 'armchair-left' as const, id: 'chair', room: 'home' } };

  it('is right below their pack, and comes back at a press, whether the crate stands there or not', () => {
    for (const stands of [true, false]) {
      expect(words({ crates: [left({ stands })] })).toMatch(/Ore is dug [^.]+\. YOU LEFT THIS HERE · 12 \/ 50 12 ice\. TAKE IT BACK ✋ /);
      expect([buttons({ crates: [left({ stands })] }), words({ crates: [left({ stands })] }).includes('CRATES IN')]).toEqual([['back:crate-l', 'pick', 'jack', 'new', 'can'], false]);
    }
    // One that was put away can be put out as well, which is the only way for who has a full pack.
    const away = { crates: [left({ stands: false })], mayPutOut: () => true };
    expect(buttons(away)).toEqual(['back:crate-l', 'out:crate-l', 'pick', 'jack', 'new', 'can']);
    const full = { ...away, pack: oreOf({ iron: 50 }) };
    expect([words(full), buttons(full)]).toEqual([expect.stringContaining('12 ice. Your pack is full. PUT IT OUT IN A CRATE ✋'), ['out:crate-l', 'pick', 'jack', 'new', 'can']]);
  });

  it('is an ordinary crate once nothing of it is left, and for anybody else', () => {
    expect(words({ crates: [left({ ore: { ...noOre(), beam: 2 } })] })).toMatch(/CRATES IN THIS ROOM · 1 YOUR CRATE · 2 \/ 50 2 steel beams\./);
    expect(words({ crates: [left()], me: bo.key })).toMatch(/CRATES IN THIS ROOM · 1 ANN’S CRATE · 12 \/ 50 12 ice\./);
  });

  it('is what they had in their arms, too, for as soon as those are empty', () => {
    expect(words({ waits: [chair] })).toMatch(/Ore is dug [^.]+\. YOU LEFT THIS HERE ✋ An armchair\. TAKE IT BACK ✋ PICK/);
    expect(buttons({ waits: [chair, { ...chair, n: 4 }] })).toEqual(['wait:3', 'wait:4', 'pick', 'jack', 'new', 'can']);
    const jack = { kind: 'pallet-jack' as const, id: 'jack', room: 'home' };
    const sofa = { ...chair, what: { ...jack, load: { kind: 'sofa-back' as const, id: 'sofa', room: 'home' } } };
    expect(words({ waits: [sofa] })).toContain('YOU LEFT THIS HERE 🛒 A sofa. TAKE IT BACK');
    expect([chair.what, jack, sofa.what].map((arms) => /YOU LEFT THIS HERE ✋ An armchair\. (.*?) (✋ In|🛒 You|🛒 On)/.exec(words({ waits: [chair], arms }))?.[1])).toEqual([
      'Your arms are full. Set down what you have in them first.', 'You have a pallet jack already.', 'There is something on your pallet jack. Set that down first.']);
    expect(buttons({ waits: [chair], arms: chair.what })).toEqual(['new', 'can']);
  });

  it('says where else something waits for them', () => {
    expect(words({ elsewhere: ['12 ice waits for you in The <b>.'] })).toMatch(/Ore is dug [^.]+\. 🧬 12 ice waits for you in The &lt;b&gt;\. ✋ /);
  });
});

describe('the page as it is on the phone', () => {
  const store = new Map<string, string>();
  let doc: Y.Doc;
  beforeEach(() => {
    store.clear();
    vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); } });
    vi.stubGlobal('navigator', {});
    setRoomStateArrivedCheck(() => true);
    doc = new Y.Doc();
    bindFurnitureDoc(doc);
    bindModuleBuildDoc(doc, 'home');
    bindCratesDoc(doc);
    bindSwapsDoc(doc);
    writeFurnitureItem({ id: 'sofa', kind: 'sofa-back', pos: { x: 3, z: 3 }, rot: 0, movable: true });
  });

  // (The page is wired up once, for as long as the game runs.)
  let on: ((e: unknown) => Promise<void>) | undefined;
  let [up, edits] = [true, true];
  const phoneHas = new Set(['active']);
  const host = {
    innerHTML: '', classList: { contains: () => up }, querySelector: () => null, contains: () => false,
    addEventListener: (type: string, heard: typeof on) => { if (type === 'click') on = heard; },
  };
  const press = (what: string) => on!({ stopPropagation() {}, target: { closest: () => ({ getAttribute: () => what }) } });
  const phone = ({ people = () => [], left = () => Infinity, spot = { x: 2, z: 2 } }: Partial<Pick<PackAppDeps, 'people' | 'left'>> & { spot?: ReturnType<FindSpot> } = {}) => {
    vi.stubGlobal('document', { activeElement: null, createElement: () => ({ getContext: () => null }), getElementById: (id: string) => (id === 'spacephone-container' ? { classList: { contains: (name: string) => phoneHas.has(name) } } : null) });
    const deps = {
      editsRoom: () => edits, find: vi.fn(() => ({ x: 1, z: 1 })), done: vi.fn(), handedIn: vi.fn(), pick: vi.fn(), jack: vi.fn(), fetch: vi.fn(),
      toCrate: vi.fn(), toDrawer: vi.fn(), freeDrawer: () => freeDrawerNear({ x: 0, z: 0 }), people, findFor: vi.fn((_: Named | undefined): FindSpot => () => spot), left,
      findMat: vi.fn((_: Named): FindSpot => () => spot), toMat: vi.fn(), roomName: (id: string) => ({ annex: 'The Annex' })[id] ?? '', laysRugs: () => edits, hangsPosters: () => edits, findAhead: vi.fn((): ReturnType<FindSpot> => spot), foxAt: () => ({ x: 0, z: 0 }),
    };
    return { deps, show: (whom?: string) => renderPackApp(host as unknown as HTMLElement, deps, whom) };
  };
  const reads = (): string => host.innerHTML.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');

  it('has the player pick something up, or get a pallet jack, says what is in their arms, and puts a crate down', async () => {
    const { deps, show } = phone();
    show();
    expect(host.innerHTML).toContain('PICK SOMETHING UP');
    await press('pick');
    expect([deps.pick.mock.calls.length, deps.jack.mock.calls.length, deps.find.mock.calls.length, crates()]).toEqual([1, 0, 0, []]);
    await press('jack');
    expect([deps.pick.mock.calls.length, deps.jack.mock.calls.length, deps.find.mock.calls.length, crates()]).toEqual([1, 1, 0, []]);
    store.set('ssf-ore-pack', JSON.stringify({ id: 'p', arms: { kind: 'parasol', id: 'a', room: 'home' } }));
    show();
    expect(host.innerHTML).toContain('In your arms: a parasol.');
    await press('new');
    expect([crates().map(({ stands }) => stands), deps.done.mock.calls.length, deps.pick.mock.calls.length]).toEqual([[true], 1, 1]);
  });

  it('✉️ says why a letter isn’t handed over: the ship is full, and not the sack', async () => {
    const kind = kindOfPrint({ what: 'letter', to: ann, sealed: 'x'.repeat(90), by: ann }) as PageKind;
    store.set('ssf-ore-pack', JSON.stringify({ id: 'p', [kind]: 1 }));
    let room = 0;
    const { show } = phone({ people: () => [ann], left: () => room });
    show();
    await press(`hand:${kind}`);
    expect([reads().includes('The ship can carry nothing more, not even a letter.'), reads().includes('is full'), readPack()[kind]]).toEqual([true, false, 1]);
    room = 5;
    await press(`hand:${kind}`);
    expect([reads().includes('The ship can carry nothing more'), readPack()[kind] ?? 0]).toEqual([false, 0]);
  });

  it('🖼️ hangs a poster up, takes back one that somebody took off the wall, and hangs that up again', async () => {
    const kind = kindOfPrint({ what: 'poster', title: 'Race night', ink: 'black', look: 'plain', by: ann }) as PageKind;
    store.set('ssf-ore-pack', JSON.stringify({ id: 'p', [kind]: 1 }));
    const { deps, show } = phone();
    show();
    expect(reads()).toContain('FOR A WALL Race night by Ann LOOK AT IT HANG IT UP');
    await press(`look:${kind}`);
    expect(reads()).toContain('PUT IT AWAY HANG IT UP Race night');
    await press(`look:${kind}`);
    expect(reads()).not.toContain('PUT IT AWAY');
    expect(reads()).not.toContain('◆ 1 poster');
    await press(`hang:${kind}`);
    const [{ id }] = crates();
    expect([crateKind(id), crates()[0].stands, readPack()[kind] ?? 0, deps.find.mock.calls.length, String(deps.done.mock.calls[0])]).toEqual(['poster', true, 0, 1, expect.stringContaining('It hangs on the wall')]);
    deleteFurnitureItem(id);
    show();
    expect(reads()).toContain('Race night by Ann It was taken off the wall here. LOOK AT IT HANG IT UP AGAIN TAKE IT');
    await press(`rehang:${id}`);
    expect([crates()[0].stands, deps.done.mock.calls.length]).toEqual([true, 2]);
    deleteFurnitureItem(id);
    show();
    await press(`unhang:${id}`);
    expect([readPack()[kind], crates()[0].stands]).toEqual([1, false]);
    edits = false;
    show();
    expect(reads()).toContain('They are hung up by who may edit the room.');
    await press(`hang:${kind}`);
    edits = true;
    expect([readPack()[kind], deps.done.mock.calls.length]).toEqual([1, 2]);
  });

  it('🛢️ puts a gas can down, and out again', async () => {
    const { deps, show } = phone();
    show();
    await press('can');
    const [{ id, stands, label }] = crates();
    expect([id, stands, label.by, readAllFurniture().get(id)?.kind]).toEqual([expect.stringMatching(/^can-\w+$/), true, ann, 'gas-can']);
    expect(deps.done.mock.calls).toEqual([['🛢️ Your gas can is down. Walk up to it to fill it out of this module’s tanks. A pallet jack takes it along.']]);
    expect(reads()).toContain('GAS CANS IN THIS ROOM · 1 YOUR GAS CAN · 0% FULL It is empty. Only you can open it.');
    // Another player put it away with something in it.
    noteCrateCount(id, 'p', { in: { ...noOre(), water: 25 }, out: noOre() });
    deleteFurnitureItem(id);
    show();
    expect(reads()).toContain('YOUR GAS CAN · 50% FULL 25 water. It was put away, with what is in it. PUT IT OUT');
    await press(`out:${id}`);
    expect([crateOf(id)?.stands, deps.done.mock.calls[1]]).toEqual([true, ['🛢️ The gas can is out again.']]);
    deps.find.mockReturnValue(null as never);
    await press('can');
    expect([crates().length, deps.done.mock.calls.length, reads().includes('There is no free floor for a gas can here.')]).toEqual([1, 2, true]);
  });

  it('🧶 takes a roll in the paws, puts it down, lays it out as a rug, and unravels it at the second press', async () => {
    const { deps, show } = phone();
    const isle = rollOf(KNITS[2]);
    store.set('ssf-ore-pack', JSON.stringify({ id: 'p', [isle]: 3 }));
    vi.stubGlobal('document', { ...document, createElement: () => ({ getContext: () => null, toDataURL: () => '' }) });
    show();
    expect(reads()).toMatch(/3 rolls of FAIR ISLE .*🧶 TAKE A ROLL IN YOUR PAWS FAIR ISLE/);
    expect(host.innerHTML).not.toContain(`lay:${isle}`);
    await press(`hold:${isle}`);
    expect(reads()).toMatch(/Walk up to a SEWING BENCH .* PUT IT DOWN HERE LAY IT OUT AS A RUG UNRAVEL IT/);
    await press(`lay:${isle}`);
    expect([crates().map(({ stands, label, ore }) => [stands, label.pile, ore[isle]]), readPack()[isle]]).toEqual([[[true, true, 1]], 2]);
    await press(`rug:${isle}`);
    expect([[...readAllFurniture().values()].filter(({ kind }) => kind === 'knit-rug').length, readPack()[isle]]).toEqual([1, 1]);
    await press(`ravel:${isle}`);
    expect([readPack()[isle], reads().includes('PRESS AGAIN: ONLY ITS YARN IS LEFT THEN')]).toEqual([1, true]);
    await press(`ravel:${isle}`);
    expect([readPack()[isle] ?? 0, crates().filter(({ stands }) => stands).length, deps.done.mock.calls.length, reads().includes('TAKE A ROLL')]).toEqual([0, 2, 3, false]);
    // Not a rug, for who may not edit the room.
    edits = false;
    store.set('ssf-ore-pack', JSON.stringify({ id: 'p', [isle]: 1 }));
    show();
    await press(`hold:${isle}`);
    await press(`rug:${isle}`);
    expect([reads().includes('AS A RUG'), readPack()[isle]]).toEqual([false, 1]);
    edits = true;
  });

  it('🧶 rolls up a rug that lies here, for who may edit the room', async () => {
    const { deps, show } = phone();
    const knit = KNITS[0];
    writeCrate('crate-r', { by: ann, at: 1, opens: [], holds: { kind: 'fabric', parts: noMaterials(), goods: goodsOf(knit), knit } });
    noteCrateCount('crate-r', 'p', { in: goodsOf(knit), out: noOre() });
    writeFurnitureItem({ id: 'crate-r', kind: 'knit-rug', pos: { x: 5, z: 5 }, rot: 0, movable: true });
    edits = false;
    show();
    expect(host.innerHTML).not.toContain('out:crate-r');
    edits = true;
    show();
    expect(reads()).toContain('It lies here as a rug. ROLL IT UP');
    expect(reads()).not.toContain('It was put away');
    await press('out:crate-r');
    expect([crateOf('crate-r')?.stands, readAllFurniture().get('crate-r')?.kind, deps.done.mock.calls.length]).toEqual([true, 'cargo-crate', 1]);
    expect(crateOf('crate-r')).toMatchObject({ ore: goodsOf(knit), label: { holds: { kind: 'fabric', knit } } });
  });

  it('🧵 has their clothes: puts one on, takes it off, and packs it into their arms', async () => {
    const { show } = phone();
    const [knit, [sweater, vest]] = [KNITS[1], readyCuts()];
    const inBox = (cut: typeof sweater) => ({ kind: 'cargo-crate', id: `crate-${cut.name}`, room: 'home', crate: { label: { by: ann, at: 1, opens: [], holds: { kind: GARMENT, parts: noMaterials(), goods: goodsOf(knit), garment: { cut, knit, by: ann } } }, ore: goodsOf(knit) } });
    store.set('ssf-ore-pack', JSON.stringify({ id: 'p', arms: inBox(vest), closet: [inBox(sweater)], wears: 'crate-SWEATER' }));
    vi.stubGlobal('document', { ...document, createElement: () => ({ getContext: () => null, toDataURL: () => '' }) });
    show();
    expect(reads()).toMatch(/YOUR CLOTHES · 1 \/ 12 PUT ON WHAT IS IN YOUR ARMS: VEST SWEATER .+ You have it on\. TAKE IT OFF/);
    await press('wear:hand');
    expect([worn()?.cut.name, clothes().length, inArms()]).toEqual(['VEST', 2, null]);
    await press('bare');
    expect([worn(), clothes().length, reads().includes('You have it on')]).toEqual([null, 2, false]);
    await press('wear:crate-SWEATER');
    await press('box:crate-SWEATER');
    expect([worn(), clothes().map(({ id }) => id), inArms()?.crate?.label.holds?.garment?.cut.name]).toEqual([null, ['crate-VEST'], 'SWEATER']);
    // Their arms are full then.
    await press('box:crate-VEST');
    expect(clothes()).toHaveLength(1);
  });

  it('🧵 gives back the clothes that they left here as they beamed out, all at once, and they have on again what they had', async () => {
    const { show } = phone();
    const [knit, cuts] = [KNITS[1], readyCuts()];
    const inBox = (name: string) => ({ kind: 'cargo-crate', id: `crate-${name}`, room: 'home', crate: { label: { by: ann, at: 1, opens: [], holds: { kind: GARMENT, parts: noMaterials(), goods: goodsOf(knit), garment: { cut: { ...cuts[0], name }, knit, by: ann } } }, ore: goodsOf(knit) } });
    const waits = (names: readonly string[]) => names.map((name, i) => ({ n: i + 1, room: 'home', what: inBox(name), worn: name === 'VEST' }));
    vi.stubGlobal('document', { ...document, createElement: () => ({ getContext: () => null, toDataURL: () => '' }) });
    store.set('ssf-ore-pack', JSON.stringify({ id: 'p', waits: waits(['HAT', 'VEST', 'SOCK']) }));
    show();
    expect(reads()).toMatch(/YOU LEFT YOUR CLOTHES HERE 🧵 VEST, HAT and SOCK\. You had VEST on\. TAKE THEM BACK/);
    expect(reads()).not.toMatch(/YOU LEFT THIS HERE|YOUR CLOTHES ·/);
    await press('dress');
    expect([worn()?.cut.name, clothes().map(({ id }) => id), waiting()]).toEqual(['VEST', ['crate-VEST', 'crate-HAT', 'crate-SOCK'], []]);
    expect(reads()).not.toContain('YOU LEFT');
    expect(reads()).toContain('YOUR CLOTHES · 3 / 12');
    // They can have only so many with them.
    store.set('ssf-ore-pack', JSON.stringify({ id: 'p', waits: waits(['SOCK']), closet: Array.from({ length: 12 }, (_, i) => inBox(`NEW${i}`)), wears: null }));
    show();
    expect(reads()).toContain('🧵 SOCK. You have 12 clothes with you already. Take one into your arms and set it down first.');
    expect(host.innerHTML).not.toContain('data-press="dress"');
  });

  it('🧬 gives back what they left here as they beamed out, and says where else something is', async () => {
    phone().show();
    const by = { by: ann, at: 1, opens: [] };
    store.set('ssf-ore-pack', JSON.stringify({
      id: 'p',
      crates: Object.fromEntries([['crate-l', 'home', 12], ['crate-m', 'annex', 5], ['crate-n', 'shed', 1]].map(([id, room, ice]) => [id, { in: oreOf({ ice: ice as number }), out: noOre(), room, label: { ...by, left: true } }])),
      waits: [['parasol', 'home'], ['cooler', 'annex']].map(([kind, room], i) => ({ n: i + 1, room, what: { kind, id: kind, room } })),
    }));
    writeCrate('crate-l', { ...by, left: true });
    noteCrateCount('crate-l', 'p', { in: oreOf({ ice: 12 }), out: noOre() });
    phone().show();
    expect(reads()).toMatch(/YOU LEFT THIS HERE · 12 \/ 50 12 ice\. TAKE IT BACK PUT IT OUT IN A CRATE YOU LEFT THIS HERE ✋ A parasol\. TAKE IT BACK 🧬 5 ice and a cooler wait for you in The Annex\. 🧬 1 ice waits for you in a module without a name\. ✋/);
    await press('back:crate-l');
    await press('wait:1');
    expect([readPack(), inArms()?.kind, waiting().map(({ room }) => room), reads().includes('YOU LEFT')]).toEqual([oreOf({ ice: 12 }), 'parasol', ['annex'], false]);
    // Another tab was first.
    await press('wait:1');
    expect(reads()).toContain('Your arms are full. Set down what you have in them first.');
  });

  it('🏬 shows the way to a crate that stands in a rack', async () => {
    const { deps, show } = phone();
    writeFurnitureItem({ id: 'rack', kind: 'cargo-rack', pos: { x: 1, z: 1 }, rot: 0, movable: true });
    writeCrate('crate-a', { by: ann, at: 1, opens: [] }, { id: 'crate-a', kind: 'cargo-crate', pos: { x: 0, z: 0 }, rot: 0, movable: true, bay: 'rack:3' });
    show();
    expect(reads()).toContain('It stands in a rack, in bay 4. GO TO IT');
    await press('go:crate-a');
    expect([deps.toCrate.mock.calls, deps.fetch.mock.calls.length]).toEqual([[['crate-a']], 0]);
  });

  it('📮 has who took a crate along that was sent somewhere', () => {
    writeCrate('crate-a', { by: ann, at: 1, opens: [], to: { station: 'moon', room: 'moon-dock', name: 'Moon base', at: 9 } });
    noteFreighted('took', crateOf('crate-a')!, bo);
    phone().show();
    expect(reads()).toContain('📮 Bo &lt;b&gt; took your crate for Moon base along.');
  });

  it('📮 lets the player take what they earned here', async () => {
    store.set('ssf-ore-pack', JSON.stringify({ id: 'p', iron: 48 }));
    const pay = payIdOf('home', ann.key);
    writeCrate(pay, { by: ann, at: 0, opens: [] });
    noteCrateCount(pay, 'other', { in: oreOf({ ice: 5 }), out: oreOf({ ice: 1 }) });
    phone().show();
    expect(reads()).toContain('WHAT YOU EARNED HERE');
    await press('empty:pay');
    expect([readPack(), crateOf(pay)?.ore, reads().includes('WHAT YOU EARNED HERE 2 ice.')]).toEqual([oreOf({ iron: 48, ice: 2 }), oreOf({ ice: 2 }), true]);
  });

  it('🏷️ lets the player take what others paid them here, each kind where it goes', async () => {
    store.set('ssf-ore-pack', JSON.stringify({ id: 'p', iron: 20 }));
    const [till, other] = [{ by: ann, id: 'one' }, { by: bo, id: 'two' }].map(({ by, id }, at) => {
      const of = tillIdOf('home', { seller: by.key, id });
      writeCrate(of, { by, at, opens: [] });
      noteCrateCount(of, 'other', { in: { ...oreOf({ ice: 5 }), beam: 3 }, out: noOre() });
      return of;
    });
    phone().show();
    expect(reads()).toContain('PAID FOR YOUR GOODS 5 ice and 3 steel beams. Others bought from you here. Building materials go into crates of your own that stand on the floor here. TAKE IT');
    await press('empty:paid');
    // (There is no crate of theirs for the beams yet.)
    expect([readPack(), crateOf(till!)?.ore, reads().includes('PAID FOR YOUR GOODS 3 steel beams.')]).toEqual([oreOf({ iron: 20, ice: 5 }), { ...noOre(), beam: 3 }, true]);
    writeCrate('crate-1', { by: ann, at: 1, opens: [] }, { id: 'crate-1', kind: 'cargo-crate', pos: { x: 1, z: 1 }, rot: 0, movable: true });
    await press('empty:paid');
    expect([crateOf('crate-1')?.ore, crateOf(other!)?.ore, reads().includes('PAID FOR')]).toEqual([{ ...noOre(), beam: 3 }, { ...oreOf({ ice: 5 }), beam: 3 }, false]);
    // 🛢️ What goes into tanks goes into a gas can of theirs.
    noteCrateCount(till!, 'other', { in: { ...oreOf({ ice: 5 }), beam: 3, carbondioxide: 60 }, out: noOre() });
    phone().show();
    expect(reads()).toContain('PAID FOR YOUR GOODS 60 CO₂. Others bought from you here. 🛢️ CO₂ goes into gas cans of your own here. TAKE IT');
    writeCrate('can-1', { by: ann, at: 1, opens: [] }, { id: 'can-1', kind: 'gas-can', pos: { x: 2, z: 1 }, rot: 0, movable: true });
    await press('empty:paid');
    expect([crateOf('can-1')?.ore, crateOf(till!)?.ore.carbondioxide]).toEqual([{ ...noOre(), carbondioxide: 50 }, 10]);
    noteCrateCount('can-1', 'other', { in: noOre(), out: { ...noOre(), carbondioxide: 50 } });
    await press('empty:paid');
    store.set('ssf-ore-pack', JSON.stringify({ id: 'p', iron: 50 }));
    noteCrateCount(till!, 'other', { in: { ...oreOf({ ice: 6 }), beam: 3, carbondioxide: 60 }, out: noOre() });
    phone().show();
    expect(reads()).toContain('PAID FOR YOUR GOODS 1 ice. Others bought from you here. Your pack is full.');
  });

  it('🗄️ shows the way to a drawer, and empties one that was put away', async () => {
    const { deps, show } = phone();
    show();
    expect(host.innerHTML).not.toContain('DRAWER');
    const bed = { id: 'bunk', kind: 'bunk-bed' as const, pos: { x: -3, z: 0 }, rot: 0 as const, movable: true };
    writeFurnitureItem(bed);
    keepPackAppUp();
    expect(host.innerHTML).toContain('GET A DRAWER');
    await press('drawer:bunk:0');
    expect(deps.toDrawer.mock.calls).toEqual([['bunk:0']]);

    store.set('ssf-ore-pack', JSON.stringify({ id: 'p', iron: 20 }));
    claimDrawer('bunk:0');
    const [{ id }] = crates();
    await moveCargo(id, 'in', 'iron', 20, { left: () => Infinity, editsRoom: () => false, back: noOre() });
    show();
    expect(reads()).toMatch(/YOUR DRAWER · 20 \/ 50 .* GO TO IT/);
    deleteFurnitureItem(bed.id);
    show();
    await press(`empty:${id}`);
    expect([readPack(), reads().includes('DRAWER')]).toEqual([oreOf({ iron: 20 }), false]);
  });

  it('🧰 has the player take out what is theirs in a trunk that was put away', async () => {
    const { show } = phone();
    const trunk = { id: 'storage-trunk', kind: 'storage-trunk' as const, pos: { x: -3, z: 0 }, rot: 0 as const, movable: true };
    writeFurnitureItem(trunk);
    store.set('ssf-ore-pack', JSON.stringify({ id: 'p', iron: 20 }));
    const { id } = useTrunk(trunk.id)!;
    await moveCargo(id, 'in', 'iron', 20, { left: () => Infinity, editsRoom: () => false, back: noOre() });
    show();
    expect(reads()).not.toContain('TRUNK');
    deleteFurnitureItem(trunk.id);
    show();
    expect(reads()).toContain('THE ROOM’S TRUNK 20 iron ore.');
    await press(`empty:${id}`);
    expect([readPack(), reads().includes('TRUNK')]).toEqual([oreOf({ iron: 20 }), false]);
  });

  it('🏬 has who may edit the room take out its share', async () => {
    const { show } = phone();
    const share = shareIdOf('home');
    writeCrate(share, { by: { key: 'room', name: 'The room' }, at: 0, opens: [] });
    noteCrateCount(share, 'bo', { in: oreOf({ iron: 48, ice: 4 }), out: noOre() });
    edits = false;
    show();
    await press('empty:share');
    expect([reads().includes('SHARE'), readPack()]).toEqual([false, noOre()]);
    edits = true;
    show();
    expect(reads()).toContain('THIS ROOM’S SHARE 48 iron ore and 4 ice.');
    setRoomStateArrivedCheck(() => false);
    await press('empty:share');
    expect([readPack(), reads()]).toEqual([noOre(), expect.stringContaining('This room is still coming in')]);
    setRoomStateArrivedCheck(() => true);
    await press('empty:share');
    expect([readPack(), crateOf(share)!.ore, reads().includes('THIS ROOM’S SHARE 2 ice.')]).toEqual([oreOf({ iron: 48, ice: 2 }), oreOf({ ice: 2 }), true]);
  });

  it('🗄️ says why nothing came out of a drawer', async () => {
    const { show } = phone();
    store.set('ssf-ore-pack', JSON.stringify({ id: 'p', iron: 5 }));
    writeFurnitureItem({ id: 'bunk', kind: 'bunk-bed', pos: { x: -3, z: 0 }, rot: 0, movable: true });
    claimDrawer('bunk:0');
    const [{ id }] = crates();
    await moveCargo(id, 'in', 'iron', 5, { left: () => Infinity, editsRoom: () => false, back: noOre() });
    deleteFurnitureItem('bunk');
    show();
    setRoomStateArrivedCheck(() => false);
    await press(`empty:${id}`);
    expect([readPack(), reads()]).toEqual([noOre(), expect.stringContaining('This room is still coming in')]);
  });

  describe('🤝 has two players swap something', () => {
    const cy = { key: 'cy-key', name: 'Cy' };
    beforeEach(() => { store.set('ssf-ore-pack', JSON.stringify({ id: 'p', iron: 20 })); });

    it('at a mat between them, and is the way to that for as long as something lies there', async () => {
      const { deps, show } = phone({ people: () => [cy] });
      show();
      await press('swap:cy-key');
      const { mat } = swapWith(cy);
      expect([readAllFurniture().get(mat), deps.findMat.mock.calls, deps.toMat.mock.calls]).toEqual([expect.objectContaining({ kind: 'swap-mat', x: 2, z: 2 }), [[cy]], [[mat]]]);
      expect(reads()).toMatch(/YOUR SWAP WITH CY There is nothing on the mat yet\. GO TO THE MAT/);
      await movePart(cy, 'in', 'iron', 5, () => Infinity);
      // The other one has gone home, and somebody has cleared the floor.
      deleteFurnitureItem(mat);
      const alone = phone();
      alone.show();
      expect(reads()).toMatch(/You put down 5 iron ore\. LAY THE MAT OUT AGAIN/);
      await press('swap:cy-key');
      expect([readAllFurniture().has(mat), alone.deps.toMat.mock.calls, swaps().length]).toEqual([true, [[mat]], 1]);
      // With nothing on it, it is of no interest to anybody once it is gone.
      await movePart(cy, 'out', 'iron', 5, () => Infinity);
      deleteFurnitureItem(mat);
      alone.show();
      expect(reads()).not.toContain('SWAP');
      // But whatever there is on either side is there to be told.
      const { on } = swapWith(cy);
      doc.getMap('crates').set(`pack:${on.b}:cy`, { in: oreOf({ ice: 3 }), out: noOre(), by: 'cy-key' });
      alone.show();
      expect(reads()).toMatch(/YOUR SWAP WITH CY Cy put down 3 ice\. LAY THE MAT OUT AGAIN/);
      noteMade(mat, 'p', { n: 0, a: noOre(), b: oreOf({ ice: 3 }), before: { a: noOre(), b: noOre() } });
      alone.show();
      expect(reads()).toMatch(/YOUR SWAP WITH CY 3 ice on Cy’s side: that is yours now\. LAY THE MAT OUT AGAIN/);
    });

    it('nowhere if there is no floor for it, and says so until the next press', async () => {
      const { deps, show } = phone({ people: () => [cy], spot: null });
      show();
      for (const what of ['swap:cy-key', 'swap:dee-key']) await press(what);
      expect(reads()).not.toContain('no free floor');
      await press('swap:cy-key');
      expect([reads().includes('There is no free floor for a mat that both of you can get to.'), deps.toMat.mock.calls, swaps()]).toEqual([true, [], []]);
      show();
      expect(reads()).not.toContain('no free floor');
    });
  });

  describe('🎁 gives', () => {
    const cy = { key: 'cy-key', name: 'Cy' };
    beforeEach(() => { store.set('ssf-ore-pack', JSON.stringify({ id: 'p', iron: 20, ice: 5 })); });

    it('as much as is picked to whoever is picked, beside the player and towards them, and it can be fetched back', async () => {
      const { deps, show } = phone({ people: () => [bo, cy] });
      show();
      expect(reads()).toContain('Pick one of them here');
      await press('to:cy-key');
      await press('give:iron');
      expect(crates()).toMatchObject([{ label: { by: ann, opens: [cy] }, ore: oreOf({ iron: 10 }), stands: true }]);
      expect(deps.findFor.mock.calls).toEqual([[cy]]);
      await press('amount:all');
      await press('give:iron');
      await press('amount:1');
      await press('give:ice');
      const [{ id, ore }] = crates();
      expect([crates().length, ore, reads().includes('YOUR SACK FOR CY · 21 / 50')]).toEqual([1, oreOf({ iron: 20, ice: 1 }), true]);
      await press(`fetch:${id}`);
      expect(deps.fetch.mock.calls).toEqual([[id]]);
      // It comes out again, once somebody put it away, close by as well.
      deleteFurnitureItem(id);
      await press(`out:${id}`);
      expect([crates()[0].stands, deps.done.mock.calls, deps.find.mock.calls]).toEqual([true, [['📦 The sack is out again.']], []]);
      await press('amount:10');
    });

    it('to whose fox was tapped, or to the only one here, and to nobody else in their place as they leave', async () => {
      let people: Named[] = [bo, cy];
      const { show } = phone({ people: () => people });
      show(cy.key);
      expect(reads()).toContain('until Cy takes it');
      show();
      expect(reads()).toContain('Pick one of them here');
      people = [bo];
      show();
      expect(reads()).toContain('until Bo &lt;b&gt; takes it');
      people = [cy];
      keepPackAppUp();
      expect(reads()).toContain('GIVE SOME OF IT TO CY Pick one of them here');
      await press('give:iron');
      expect(crates()).toEqual([]);
      // It is only brought up to date while it is to be seen: not under another page, nor on a
      // phone that is put away, or in a computer that shows something else.
      people = [];
      up = false;
      keepPackAppUp();
      up = true;
      phoneHas.delete('active');
      keepPackAppUp();
      phoneHas.add('active').add('dock-hidden');
      keepPackAppUp();
      expect(reads()).toContain('GIVE SOME OF IT TO CY');
      phoneHas.delete('dock-hidden');
      keepPackAppUp();
      expect(reads()).not.toContain('GIVE');
    });

    it('nothing where there is no floor for a sack, and says so until the next press', async () => {
      const { show } = phone({ people: () => [cy], spot: null });
      show();
      await press('give:iron');
      expect([crates(), reads().includes('There is no free floor for a sack here.')]).toEqual([[], true]);
      await press('amount:10');
      expect(reads()).not.toContain('There is no free floor');
      await press('give:iron');
      show();
      expect(reads()).not.toContain('There is no free floor');
    });

    it('nothing aboard a ship that can carry no more', () => {
      const { show } = phone({ people: () => [cy], left: () => 0 });
      show();
      expect(reads()).toContain('The ship can carry no more ore, in a sack either.');
    });
  });
});
