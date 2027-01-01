/**
 * 🪧 Signs, 🍹 menus, 🎉 banners and 🏷️ labels (signs.ts): what a record of each may say, that what they look like stays on the sheet, what the panels say of
 * them, and that a label goes out of the pack onto a crate of whoever has it, and nobody else's (signsHere.ts).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';

const player = vi.hoisted(() => ({ me: { key: 'ann-key', name: 'Ann' } }));
vi.mock('./identity', () => ({ getPlayerId: () => player.me.name, getPlayerName: () => player.me.name }));
vi.mock('./keypair', () => ({ getIdentityPub: () => player.me.key, hasStoredIdentity: () => true }));

/** What had to be cut to have room for it. */
const cut = vi.hoisted((): string[] => []);
vi.mock('./pixelFont', async (original) => {
  const font = await original<typeof import('./pixelFont')>();
  return { ...font, fitPixelText: (text: string, cols: number): string => {
    const fits = font.fitPixelText(text, cols);
    if (fits.endsWith('…')) cut.push(text);
    return fits;
  } };
});

import { printInfo, type PageKind } from './bookKinds';
import { isSingleIn, kindOfPrint, learnPrint, nameOfSingle, sheetIn, type Single } from './books';
import { asTagWords } from './crateTag';
import { asCrateLabel, type CrateLabel, type Named } from './crates';
import { bindCratesDoc, crateOf, crates, writeCrate } from './cratesDoc';
import { crateTitle } from './cratePanel';
import { newCrate } from './cratesHere';
import { setRoomStateArrivedCheck } from './croupier';
import { bindFurnitureDoc, deleteFurnitureItem, readAllFurniture, writeFurnitureItem } from './furnitureDoc';
import { bindModuleBuildDoc } from './moduleBuildDoc';
import { noOre, type SomeOre } from './ore';
import { cratedAll, readPack } from './orePack';
import { posterPanelHtml, sheetLines } from './posterPanel';
import { paintSheet, sizeOf } from './posterPaint';
import { hangAgain, hangUp, takeDown, takenDown } from './postersHere';
import { PICTO_STAMPS } from './signPaint';
import { BANNER_LOOKS, MAX_BANNER, MAX_DISH, MAX_PRICE, MAX_SIGN, MAX_SIGN_LINE, MOST_DISHES, PICTOS, asBanner, asMenu, asSign, asTag, type Banner, type Menu, type Sign, type Tag } from './signs';
import { NEW_BANNER, NEW_MENU, NEW_SIGN, NEW_TAG, bannerDraft, bannerNow, keepBanner, keepMenu, keepSign, keepTag, menuDraft, menuNow, ownTags, peelOff, signDraft, signNow, stickOn, tagDraft, tagNow } from './signsHere';

const [ann, bo] = ['Ann', 'Bo'].map((name): Named => ({ key: `${name.toLowerCase()}-key`, name }));
const sign: Sign = { what: 'sign', title: 'To the <ships>', line: 'Mind the step', picto: 'right', ink: 'rust', look: 'frame', by: ann };
const menu: Menu = { what: 'menu', title: 'Half Crown Bar', dishes: [{ name: 'Strawberry tea', price: '1 ice' }, { name: 'Iced <water>' }], ink: 'black', by: ann };
const banner: Banner = { what: 'banner', title: 'Happy birthday!', ink: 'blue', look: 'flags', by: ann };
const tag: Tag = { what: 'tag', title: 'Copper <ore>', line: 'From the north pole', ink: 'black', by: ann };
const copy = <T>(of: T): T => JSON.parse(JSON.stringify(of)) as T;
const words = (html: string): string => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

const stores = new Map<string, Map<string, string>>();
function play(who: Named, pack?: SomeOre): void {
  player.me = who;
  if (!stores.has(who.key)) stores.set(who.key, new Map());
  if (pack) stores.get(who.key)!.set('ssf-ore-pack', JSON.stringify({ ...noOre(), ...pack, id: who.name }));
}
beforeEach(() => {
  stores.clear();
  vi.stubGlobal('navigator', {});
  vi.stubGlobal('localStorage', { getItem: (key: string) => stores.get(player.me.key)!.get(key) ?? null, setItem: (key: string, value: string) => { stores.get(player.me.key)!.set(key, value); } });
  setRoomStateArrivedCheck(() => true);
  play(ann);
});

describe('a record', () => {
  it('of one is only what makes sense', () => {
    for (const [as, is] of [[asSign, sign], [asMenu, menu], [asBanner, banner], [asTag, tag]] as const) {
      expect(as(copy({ ...is, more: 1 }))).toEqual(is);
      for (const wrong of [null, 7, {}, { ...is, what: 'paper' }, { ...is, by: 7 }, { ...is, ink: 'white' }]) expect(as(wrong)).toBeNull();
    }
    for (const wrong of [{ title: '' }, { title: 7 }, { look: 'flags' }, { picto: 'skull' }]) expect(asSign({ ...sign, ...wrong })).toBeNull();
    for (const wrong of [{ title: ' ' }, { look: 'frame' }]) expect(asBanner({ ...banner, ...wrong })).toBeNull();
    for (const dishes of [[], 7, [{ name: '', price: '1 ice' }, null], Array.from({ length: MOST_DISHES + 1 }, () => ({ name: 'Tea' }))]) expect(asMenu({ ...menu, dishes })).toBeNull();
    expect([asMenu({ ...menu, title: '' })!.title, asMenu({ ...menu, dishes: [{ name: '' }, { name: 'Tea', price: '' }] })!.dishes, asTag({ ...tag, title: '' })]).toEqual(['MENU', [{ name: 'Tea' }], null]);
  });

  it('goes by all that is in it, so that an older game can pass it along', () => {
    for (const is of [sign, menu, banner, tag] as Single[]) {
      const kind = kindOfPrint(is);
      expect([learnPrint(kind, copy(is)), isSingleIn(kind), sheetIn(kind) !== null]).toEqual([true, true, is.what !== 'tag']);
      expect(kindOfPrint({ ...is, ink: 'gold' } as Single)).not.toBe(kind);
      expect(learnPrint('pageabcdefghijkl', copy(is))).toBe(false);
    }
    expect([sign, menu, banner, tag].map((is) => printInfo(kindOfPrint(is)).many)).toEqual(['signs “To the ‹ships›”', 'menus “Half Crown Bar”', 'banners “Happy birthday!”', 'labels “Copper ‹ore›”']);
    expect([sign, menu, banner, tag].map(nameOfSingle)).toEqual([sign, menu, banner, tag].map(({ title }) => title));
  });
});

it('what the player makes is there again the next time', () => {
  expect([signDraft(), menuDraft(), bannerDraft(), tagDraft()]).toEqual([NEW_SIGN, NEW_MENU, NEW_BANNER, NEW_TAG]);
  expect([signNow(), menuNow(), bannerNow(), tagNow()]).toEqual([null, null, null, null]);
  const dishes = [{ name: '', price: '' }, { name: 'Tea', price: '1 ice' }];
  expect([keepSign({ ...NEW_SIGN, title: 'Stop', picto: 'stop' }), keepMenu({ ...NEW_MENU, dishes }), keepBanner({ ...NEW_BANNER, title: 'Hi' }), keepTag({ ...NEW_TAG, title: 'Ice', line: 'Cold' })]).toEqual([true, true, true, true]);
  expect([menuDraft().dishes, signNow(), menuNow(), bannerNow(), tagNow()]).toEqual([
    dishes, { what: 'sign', title: 'Stop', picto: 'stop', ink: 'black', look: 'frame', by: ann }, { what: 'menu', title: 'MENU', dishes: [dishes[1]], ink: 'black', by: ann },
    { what: 'banner', title: 'Hi', ink: 'black', look: 'flags', by: ann }, { what: 'tag', title: 'Ice', line: 'Cold', ink: 'black', by: ann },
  ]);
  for (const key of ['ssf-sign', 'ssf-menu', 'ssf-banner', 'ssf-tag']) stores.get(ann.key)!.set(key, '{"title": 7, "line": [], "dishes": {"0": 1}, "ink": "white", "look": 1, "picto": "skull"}');
  expect([signDraft(), menuDraft(), bannerDraft(), tagDraft()]).toEqual([NEW_SIGN, NEW_MENU, NEW_BANNER, NEW_TAG]);
});

it('their pictures stay on the sheet, however long their words are, with all of them on it', () => {
  // (One long word, and words of a length that fills the lines badly.)
  const fills = [99, 4, 6, 7, 9, 12].map((word) => (n: number): string => `${'W'.repeat(word)} `.repeat(n).slice(0, n).trim());
  const all: Single[] = fills.flatMap((fill): Single[] => [
    ...PICTOS.map(({ picto }): Single => ({ ...sign, title: fill(MAX_SIGN), line: fill(MAX_SIGN_LINE), picto })), { ...sign, title: 'A', line: undefined, picto: undefined, look: 'dark' },
    ...BANNER_LOOKS.flatMap(({ look }): Single[] => [{ ...banner, look, title: fill(MAX_BANNER) }, { ...banner, look, title: 'O' }]),
    ...[1, MOST_DISHES].map((n): Single => ({ ...menu, title: fill(20), dishes: Array.from({ length: n }, () => ({ name: fill(MAX_DISH), price: fill(MAX_PRICE) })) })), { ...menu, dishes: [{ name: 'Tea' }] },
    { ...tag, title: fill(16), line: fill(30) }, { ...tag, title: 'A', line: undefined },
  ]);
  for (const is of all) {
    const c2d = { fillStyle: '', fillRect: vi.fn() };
    paintSheet(c2d as never, is);
    const { w, h } = sizeOf(is);
    expect(c2d.fillRect.mock.calls.filter(([x, y, wide_, high]) => x < 0 || y < 0 || x + wide_ > w || y + high > h), JSON.stringify(is)).toEqual([]);
    expect(c2d.fillRect.mock.calls.length).toBeGreaterThan(5);
    expect(cut.splice(0), JSON.stringify(is)).toEqual([]);
  }
  for (const rows of Object.values(PICTO_STAMPS)) expect([rows.length, ...rows.map((row) => row.length)]).toEqual(Array.from({ length: 10 }, () => 9));
  expect([PICTO_STAMPS.left[4], PICTO_STAMPS.right[4], PICTO_STAMPS.left.map((row) => row[0]).join(''), PICTO_STAMPS.right.map((row) => row[8]).join('')]).toEqual(['#########', '#########', '....#....', '....#....']);
});

it('on a wall the panel says what each is', () => {
  const crate = { id: 'poster-1', stands: true, label: { by: bo, at: 0, opens: [] } } as never;
  const on = (poster: Sign | Menu | Banner): string => words(posterPanelHtml({ crate, poster, me: 'cy-key', edits: false, refused: '', now: 0 }));
  expect([on(sign), on(menu), on(banner)]).toEqual([
    '🪧 SIGN To the &lt;ships&gt; Mind the step Printed by Ann. Bo hung it up here.', '🍹 MENU Half Crown Bar Strawberry tea: 1 ice Iced &lt;water&gt; Printed by Ann. Bo hung it up here.', '🎉 BANNER Happy birthday! Printed by Ann. Bo hung it up here.',
  ]);
  expect(sheetLines({ ...sign, line: undefined }, 0)).toHaveLength(1);
});

// ── In a room ────────────────────────────────────────────────────────────────

function enter(doc: Y.Doc): Y.Doc {
  bindFurnitureDoc(doc);
  bindModuleBuildDoc(doc, 'home');
  bindCratesDoc(doc);
  return doc;
}
function room(): Y.Doc {
  const doc = enter(new Y.Doc());
  writeFurnitureItem({ id: 'chair', kind: 'sofa-back', pos: { x: 0, z: 0 }, rot: 0, movable: true });
  return doc;
}

it('🎉 a banner hangs as a piece of its own, and comes down and goes up again as a poster does', async () => {
  const kind = kindOfPrint(banner) as PageKind;
  play(ann, { [kind]: 1 });
  const doc = room();
  const kinds: string[] = [];
  const find = (item: { kind: string }) => (kinds.push(item.kind), { x: 1, z: -4.99, rot: 0 as const });
  expect(await hangUp(kind, find, () => Infinity)).toBeNull();
  const [{ id, ore, stands }] = crates();
  expect([kinds, readAllFurniture().get(id)?.kind, ore[kind], stands, readPack()[kind] ?? 0]).toEqual([['banner'], 'banner', 1, true, 0]);
  // (Everybody else in the room has it, too.)
  const other = new Y.Doc();
  Y.applyUpdate(other, Y.encodeStateAsUpdate(doc));
  play(bo, {});
  enter(other);
  expect([crateOf(id)?.ore[kind], sheetIn(kind)]).toEqual([1, banner]);
  enter(doc);
  play(ann);
  deleteFurnitureItem(id);
  expect([takenDown(), await hangAgain(id, find), kinds, takenDown()]).toEqual([[{ id, kind }], null, ['banner', 'banner'], []]);
  expect([await takeDown(id, true), readPack()[kind], crates().filter((crate) => crate.stands)]).toEqual([null, 1, []]);
});

describe('🏷️ a label', () => {
  const kind = kindOfPrint(tag) as PageKind;
  const find = () => ({ x: 1, z: 1 });
  function crate(): string {
    const made = newCrate(find, 5);
    if (typeof made === 'string') throw new Error(made);
    return made.id;
  }
  it('goes out of the pack onto a crate of theirs, over what was there, and is gone once it is peeled off', async () => {
    play(ann, { [kind]: 2 });
    room();
    const id = crate();
    expect(ownTags()).toEqual([{ kind, tag, copies: 2 }]);
    expect([await stickOn(id, kind), crateOf(id)!.label.tag, readPack()[kind]]).toEqual([null, { title: 'Copper <ore>', line: 'From the north pole', ink: 'black' }, 1]);
    expect([crateTitle(crateOf(id)!, ann.key), crateTitle(crateOf(id)!, bo.key)]).toEqual(['YOUR CRATE “COPPER <ORE>”', 'ANN’S CRATE “COPPER <ORE>”']);
    const ice = kindOfPrint({ what: 'tag', title: 'Ice', ink: 'blue', by: bo }) as PageKind;
    play(ann, { [ice]: 1 });
    expect([await stickOn(id, ice), crateOf(id)!.label.tag, ownTags()]).toEqual([null, { title: 'Ice', ink: 'blue' }, []]);
    expect(await stickOn(id, ice)).toBe('gone');
    // (Their pack knows it, too: a room that loses its records has it from there again.)
    const kept = () => cratedAll().crates.get(id)?.label.tag;
    expect(kept()).toEqual({ title: 'Ice', ink: 'blue' });
    expect([await peelOff(id), crateOf(id)!.label, ownTags(), kept()]).toEqual([null, { by: ann, at: 5, opens: [] }, [], undefined]);
  });
  it('is on the crate and out of the pack at once, or neither', async () => {
    play(ann, { [kind]: 1 });
    room();
    const id = crate();
    const kept = stores.get(ann.key)!;
    const set = kept.set.bind(kept);
    let [writes, most] = [0, 0];
    kept.set = (key, value) => {
      if (key === 'ssf-ore-pack' && ++writes > most) throw new Error('full');
      return set(key, value);
    };
    expect([await stickOn(id, kind), crateOf(id)!.label.tag, readPack()[kind]]).toEqual(['unsaved', undefined, 1]);
    [writes, most] = [0, 1];
    expect([await stickOn(id, kind), crateOf(id)!.label.tag?.title, readPack()[kind] ?? 0, writes]).toEqual([null, 'Copper <ore>', 0, 1]);
  });
  it('goes on nobody else’s, nor on what is no crate, and stays in the pack then', async () => {
    play(ann, {});
    const doc = room();
    const id = crate();
    play(bo, { [kind]: 1 });
    expect([await stickOn(id, kind), await stickOn('crate-none', kind), readPack()[kind], crateOf(id)!.label.tag]).toEqual(['gone', 'gone', 1, undefined]);
    writeCrate(id, { ...crateOf(id)!.label, tag: asTagWords(tag)! });
    expect([await peelOff(id), crateOf(id)!.label.tag !== undefined]).toEqual([null, true]);
    const poster = kindOfPrint(banner) as PageKind;
    play(ann, { [poster]: 1 });
    expect(await stickOn(id, poster)).toBe('gone');
    setRoomStateArrivedCheck(() => false);
    play(ann, { [kind]: 1 });
    expect([await stickOn(id, kind), readPack()[kind]]).toEqual(['coming', 1]);
    doc.destroy();
  });
  it('is read off a crate’s record only as what makes sense', () => {
    const label: CrateLabel = { by: ann, at: 1, opens: [] };
    const read = (says: unknown) => asCrateLabel(copy({ ...label, tag: says }))!;
    expect([read({ title: 'Ice', ink: 'blue', by: 7 }), read({ title: '<b>'.repeat(9), ink: 'black' }).tag!.title.length <= 16]).toEqual([{ ...label, tag: { title: 'Ice', ink: 'blue' } }, true]);
    for (const wrong of [null, 7, 'Ice', { title: '' }, { title: 'Ice' }, { title: 'Ice', ink: 'white' }]) expect(read(wrong)).toEqual(label);
  });
});
