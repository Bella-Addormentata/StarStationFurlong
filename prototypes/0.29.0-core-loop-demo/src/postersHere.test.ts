/**
 * 🖼️ Posters on the walls of a room (postersHere.ts): they are hung up out of the pack and taken down into it, with nothing lost and nothing
 * there twice; what others take off the wall waits for whose it is. And what there is to say of them (posterPanel.ts).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';

const player = vi.hoisted(() => ({ me: { key: 'ann-key', name: 'Ann' } }));
vi.mock('./identity', () => ({ getPlayerId: () => player.me.name, getPlayerName: () => player.me.name }));
vi.mock('./keypair', () => ({ getIdentityPub: () => player.me.key, hasStoredIdentity: () => true }));

import { monthOf } from './almanac';
import type { PageKind } from './bookKinds';
import { kindOfPrint } from './books';
import { MAX_CRATES, MOST_POSTERS, isPiece, isPoster, type Named } from './crates';
import { bindCratesDoc, crateOf, crates } from './cratesDoc';
import { movable, moveCargo, newCrate, putOutAgain, type AtCrate, type FindSpot } from './cratesHere';
import { setRoomStateArrivedCheck } from './croupier';
import { bindFurnitureDoc, deleteFurnitureItem, readAllFurniture, writeFurnitureItem } from './furnitureDoc';
import { bindModuleBuildDoc } from './moduleBuildDoc';
import { noOre, oreTotal, type SomeOre } from './ore';
import { PACK_LIMIT, readPack } from './orePack';
import { posterAwayWords, posterPanelHtml, postersPart, sheetLines } from './posterPanel';
import { hangAgain, hangUp, ownPosters, posterAt, takeDown, takenDown, tendPosters } from './postersHere';
import type { Poster } from './posters';

const [ann, bo] = ['Ann', 'Bo'].map((name): Named => ({ key: `${name.toLowerCase()}-key`, name }));
const poster: Poster = { what: 'poster', title: 'Race <night>', line: 'at the gate', ink: 'black', look: 'frame', by: ann };
const [race, moon] = [poster, { ...poster, title: 'To the moon' }].map(kindOfPrint) as PageKind[];
const pages = kindOfPrint({ what: 'skill', skill: 'metalwork', vol: 1, to: 25, title: 'Hot metal', by: ann }) as PageKind;
const stores = new Map<string, Map<string, string>>();
let [full, arrived, spots] = [false, true, 0];

function play(who: Named, pack?: SomeOre): void {
  player.me = who;
  if (!stores.has(who.key)) stores.set(who.key, new Map());
  if (pack) stores.get(who.key)!.set('ssf-ore-pack', JSON.stringify({ ...noOre(), ...pack, id: who.name }));
}
function enter(doc: Y.Doc): Y.Doc {
  bindFurnitureDoc(doc);
  bindModuleBuildDoc(doc, 'home');
  bindCratesDoc(doc);
  return doc;
}
function copyOf(doc: Y.Doc): Y.Doc {
  const copy = new Y.Doc();
  Y.applyUpdate(copy, Y.encodeStateAsUpdate(doc));
  return copy;
}
const onWall: FindSpot = (item) => (expect(item.kind).toBe('poster'), { x: spots++, z: -4.99, rot: 0 });
const at = (): AtCrate => ({ editsRoom: () => true, left: () => Infinity, back: noOre() });
/** (No ship.) */
const room = (): number => Infinity;
const hanging = () => crates().filter(({ id, stands }) => isPoster(id) && stands).map(({ id }) => id);
const own = (kind: PageKind = race): number => readPack()[kind] ?? 0;

let home: Y.Doc;
beforeEach(() => {
  stores.clear();
  [full, arrived, spots] = [false, true, 0];
  vi.stubGlobal('navigator', {});
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => stores.get(player.me.key)!.get(key) ?? null,
    setItem: (key: string, value: string) => {
      if (full) throw new Error('full');
      stores.get(player.me.key)!.set(key, value);
    },
  });
  setRoomStateArrivedCheck(() => arrived);
  play(bo, {});
  play(ann, { [race]: 2, [moon]: 1, [pages]: 1, pageblank: 3, iron: 1 });
  home = enter(new Y.Doc());
  writeFurnitureItem({ id: 'chair', kind: 'sofa-back', pos: { x: 0, z: 0 }, rot: 0, movable: true });
});

describe('🖼️ a poster on the wall', () => {
  it('goes there out of the pack, and back into it', async () => {
    expect(ownPosters().sort()).toEqual([race, moon].sort());
    expect(await hangUp(race, onWall, room, 5)).toBeNull();
    const [id] = hanging();
    expect([own(), readAllFurniture().get(id)?.kind, posterAt(id)]).toEqual([1, 'poster', { crate: expect.objectContaining({ stands: true }), kind: race }]);
    expect(await hangUp(race, onWall, room)).toBeNull();
    expect([own(), hanging().length, ownPosters()]).toEqual([0, 2, [moon]]);
    expect(await hangUp(race, onWall, room)).toBe('gone');
    expect([await takeDown(id, true), own(), hanging().length, oreTotal(crateOf(id)!.ore)]).toEqual([null, 1, 1, 0]);
    expect([await takeDown(id, true), own()]).toEqual([null, 1]);
    // (Pages of a book are none.)
    expect(await hangUp(pages, onWall, room)).toBe('gone');
  });
  it('says why it doesn’t', async () => {
    expect([await hangUp(race, () => null, room), own()]).toEqual(['no floor', 2]);
    // (Aboard a ship that is full.)
    expect([await hangUp(race, onWall, () => 0), own(), hanging()]).toEqual(['heavy', 2, []]);
    arrived = false;
    expect([await hangUp(race, onWall, room), own()]).toEqual(['coming', 2]);
    [arrived, full] = [true, true];
    expect([await hangUp(race, onWall, room), hanging()]).toEqual(['unsaved', []]);
  });
  it('stays there with a full pack, and for who may not edit the room', async () => {
    await hangUp(race, onWall, room);
    const [id] = hanging();
    expect(await takeDown(id, false)).toBe('not yours');
    play(ann, { iron: PACK_LIMIT });
    expect([await takeDown(id, true), hanging().length, oreTotal(crateOf(id)!.ore)]).toEqual(['full', 1, 1]);
  });
  it('is no crate: nothing goes in or out of it as with those, and it takes no room of theirs', async () => {
    await hangUp(race, onWall, room);
    const [id] = hanging();
    const crate = crateOf(id)!;
    expect([isPiece(id), movable(crate, 'out', race, at()), movable(crate, 'in', 'iron', at())]).toEqual([true, 0, 0]);
    await moveCargo(id, 'in', 'iron', 1, at());
    expect([readPack().iron, posterAt(id)!.kind]).toEqual([1, race]);
    play(ann, { [moon]: MOST_POSTERS + 5 });
    for (let i = 1; i < MOST_POSTERS; i++) expect(await hangUp(moon, onWall, room)).toBeNull();
    expect([await hangUp(moon, onWall, room), hanging().length, own(moon)]).toEqual(['many', MOST_POSTERS, 6]);
    expect([MOST_POSTERS > MAX_CRATES, newCrate(() => ({ x: 40, z: 40 }))]).toEqual([true, { id: expect.stringMatching(/^crate-/) }]);
  });
  it('that somebody else takes down waits for whose it is, on a phone, and hangs there again', async () => {
    await hangUp(race, onWall, room);
    const [id] = hanging();
    play(bo);
    enter(home);
    expect([await takeDown(id, false), hanging().length]).toEqual(['not yours', 1]);
    arrived = false;
    expect(await takeDown(id, true)).toBe('coming');
    arrived = true;
    expect([await takeDown(id, true), hanging(), oreTotal(readPack()), takenDown()]).toEqual([null, [], 0, []]);
    play(ann);
    expect([takenDown(), own()]).toEqual([[{ id, kind: race }], 1]);
    expect(await hangAgain(id, () => null)).toBe('no floor');
    expect([await hangAgain(id, onWall), hanging(), takenDown()]).toEqual([null, [id], []]);
  });
  it('is told to everybody there, also to who comes later', async () => {
    await hangUp(race, onWall, room);
    expect([...copyOf(home).getMap('books').entries()]).toEqual([[race, expect.anything()]]);
  });
  it('that two tabs took down at once leaves no empty sheet, but one that has only just come is let be', async () => {
    await hangUp(race, onWall, room, 1000);
    const [id] = hanging();
    await takeDown(id, true);
    writeFurnitureItem({ id, kind: 'poster', pos: { x: 1, z: -4.99 }, rot: 0, movable: true });
    expect(hanging()).toEqual([id]);
    tendPosters(true, 1500);
    expect(hanging()).toEqual([id]);
    // (A visitor leaves it to who may edit the room.)
    tendPosters(false, 60_000);
    expect(hanging()).toEqual([id]);
    tendPosters(true, 60_000);
    expect(hanging()).toEqual([]);
    await hangUp(moon, onWall, room, 1000);
    tendPosters(true, 60_000);
    expect(hanging().length).toBe(1);
  });
  it('that is gone out of the room with its record comes out again as one', async () => {
    await hangUp(race, onWall, room);
    const [id] = hanging();
    deleteFurnitureItem(id);
    expect([takenDown().length, putOutAgain(id, onWall)]).toEqual([1, { id }]);
  });
});

describe('what there is to say of it', () => {
  const words = (html: string): string => html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
  it('who printed it, who hung it up, and how it comes down', async () => {
    await hangUp(race, onWall, room);
    const crate = posterAt(hanging()[0])!.crate;
    const says = (over: Partial<Parameters<typeof posterPanelHtml>[0]> = {}): string => posterPanelHtml({ crate, poster, me: ann.key, edits: true, refused: '', now: 0, ...over });
    expect(words(says())).toBe('🖼️ POSTER Race &lt;night&gt; at the gate Printed by Ann. You hung it up here. TAKE IT DOWN');
    expect(words(says({ me: bo.key }))).toBe('🖼️ POSTER Race &lt;night&gt; at the gate Printed by Ann. Ann hung it up here. TAKE IT DOWN It is Ann’s, and waits for them on the PACK page of their phone then.');
    expect(words(says({ edits: false }))).toContain('Who may edit this room can take it down.');
    expect(words(says({ me: bo.key, edits: false, poster: null }))).toBe('🖼️ POSTER Your game does not know yet what is on this one. Ann hung it up here.');
    expect([posterAwayWords(null), posterAwayWords('Bo')]).toEqual([expect.stringMatching(/ the PACK page of your phone\.$/), expect.stringMatching(/ the PACK page of Bo’s phone\.$/)]);
  });
  it('and on the PACK page, which of theirs they can hang up', () => {
    const [mine, off] = [{ kind: race, poster, copies: 2 }, { id: 'poster-x', kind: moon, poster: { ...poster, title: 'To the moon' } }];
    const more = { looks: '', now: 0 } as const;
    const part = postersPart({ own: [mine], down: [off], hangs: true, ...more });
    expect(words(part)).toBe('🖼️ POSTERS AND NEWSPAPERS Race &lt;night&gt; · 2 COPIES by Ann LOOK AT IT HANG IT UP To the moon by Ann It was taken off the wall here. LOOK AT IT HANG IT UP AGAIN TAKE IT');
    expect([...part.matchAll(/data-press="([^"]*)"/g)].map(([, what]) => what)).toEqual([`look:${race}`, `hang:${race}`, `look:${moon}`, 'rehang:poster-x', 'unhang:poster-x']);
    expect(words(postersPart({ own: [mine], down: [off], hangs: false, ...more }))).toMatch(/by Ann LOOK AT IT To the moon by Ann It was taken off the wall here\. LOOK AT IT TAKE IT They are hung up by who may edit the room\.$/);
    expect(postersPart({ own: [], down: [], hangs: true, ...more })).toBe('');
    expect(words(postersPart({ own: [mine], down: [], hangs: false, looks: race, now: 0 }))).toContain('by Ann PUT IT AWAY Race &lt;night&gt; at the gate They are');
  });
  it('🗓️ and a calendar says what is still to come of it', () => {
    const month = monthOf(Date.UTC(2027, 0, 1));
    const says = (date: number, over: Partial<Poster> = {}): string => words(sheetLines({ ...poster, month, ...over }, Date.UTC(2027, 0, date)).join(''));
    expect(says(20)).toMatch(/^Race &lt;night&gt; at the gate January 2027 Rare rocks, by your clock: 🌟 Willemite on Half Crown from Jan 2[12], \d\d:\d\d$/);
    expect(says(30, { title: '', line: undefined })).toBe('January 2027 No more rare rocks come this month.');
    expect(words(posterPanelHtml({ crate: null, poster: { ...poster, month }, me: ann.key, edits: true, refused: '', now: 0 }))).toMatch(/^🗓️ CALENDAR Race/);
  });
});
