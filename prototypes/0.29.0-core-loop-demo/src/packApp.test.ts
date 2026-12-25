// packApp.ts tests: what the SpacePhone's PACK page says, and which buttons it has.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';

vi.mock('./identity', () => ({ getPlayerId: () => 'Ann', getPlayerName: () => 'Ann' }));
vi.mock('./keypair', () => ({ getIdentityPub: () => 'ann-key' }));
// (It watches the phone's own class names.)
vi.mock('./phoneKeys', () => ({ wireButtonKeys: () => undefined }));

import type { Crate } from './crates';
import { bindCratesDoc, crates } from './cratesDoc';
import { setRoomStateArrivedCheck } from './croupier';
import { bindFurnitureDoc, writeFurnitureItem } from './furnitureDoc';
import { bindModuleBuildDoc } from './moduleBuildDoc';
import { noOre, oreOf } from './ore';
import { outRefusal, packPageHtml, renderPackApp } from './packApp';
import type { PackPage } from './packApp';

const [ann, bo] = [{ key: 'ann-key', name: 'Ann' }, { key: 'bo-key', name: 'Bo <b>' }];
const crate = (id: string, over: Partial<Crate> = {}): Crate => ({ id, label: { by: ann, at: 1, opens: [] }, ore: noOre(), owes: noOre(), stands: true, ...over });
const page = (over: Partial<PackPage> = {}): PackPage => ({ pack: noOre(), arms: null, crates: [], me: ann.key, mayPutOut: () => false, refused: '', ...over });
const words = (over?: Partial<PackPage>): string => packPageHtml(page(over)).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
const buttons = (over?: Partial<PackPage>): string[] => [...packPageHtml(page(over)).matchAll(/data-press="([^"]*)"/g)].map(([, what]) => what);

describe('the PACK page', () => {
  it('says what is in the pack, or where to get some, and puts a crate down', () => {
    expect(words()).toMatch(/^YOUR PACK 0 \/ 50 It is empty\. Ore is dug .+\. ✋ PICK SOMETHING UP 🛒 GET A PALLET JACK A pallet jack moves full crates and big furniture, through doors and aboard ships too\. 📦 PUT A CRATE DOWN HERE A crate holds 50 units of ore, ice and building materials\. Fill it for yourself or for a friend: you say who can open it\.$/);
    expect(words({ pack: oreOf({ iron: 20, ice: 5 }) })).toMatch(/^YOUR PACK 25 \/ 50 ◆ 20 iron ore ◆ 5 ice ✋ PICK SOMETHING UP 🛒 GET A PALLET JACK A pallet jack moves full crates and big furniture, through doors and aboard ships too\. 📦 PUT/);
    expect(packPageHtml(page({ pack: oreOf({ iron: 20, ice: 5 }) }))).toContain('width:50.0%');
    expect(buttons()).toEqual(['pick', 'jack', 'new']);
  });

  it('says what is in the arms, in place of picking something up', () => {
    const arms = { kind: 'cargo-crate' as const, crate: { label: { by: bo, at: 1, opens: [] }, ore: { ...oreOf({ ice: 4 }), beam: 9 } } };
    expect(words({ arms })).toContain('✋ In your arms: a crate with 4 ice and 9 steel beams. 📦 PUT A CRATE DOWN HERE');
    expect(buttons({ arms })).toEqual(['new']);
  });

  it('says what is on a pallet jack, or has something lifted with it', () => {
    const jack = { kind: 'pallet-jack' as const };
    expect([words({ arms: jack }), buttons({ arms: jack })]).toEqual([expect.stringContaining('🛒 You have a pallet jack. 🛒 LIFT SOMETHING 📦 PUT A CRATE DOWN HERE'), ['pick', 'new']]);
    const arms = { ...jack, load: { kind: 'sofa-back' as const } };
    expect([words({ arms }), buttons({ arms })]).toEqual([expect.stringContaining('🛒 On your pallet jack: a sofa. 📦 PUT A CRATE DOWN HERE'), ['new']]);
  });

  it('says why no crate came of it, in place of what one is for', () => {
    const said = words({ refused: outRefusal('no floor') });
    expect(said).toMatch(/📦 PUT A CRATE DOWN HERE There is no free floor for a crate here\.$/);
    expect((['coming', 'bare', 'many'] as const).map(outRefusal)).toEqual([
      'This room is still coming in: try again in a moment.',
      'Nobody has furnished this module yet. Its owner has to come here first.',
      'There are 24 crates in this room already.',
    ]);
  });

  it('lists the crates here, whose they are, what is in them and who can open them', () => {
    const crates = [
      crate('crate-a', { ore: { ...oreOf({ copper: 7 }), pipe: 2 } }),
      crate('crate-b', { label: { by: bo, at: 2, opens: 'all' } }),
    ];
    expect(words({ crates })).toMatch(/CRATES IN THIS ROOM · 2 YOUR CRATE · 9 \/ 50 7 copper ore and 2 copper pipes\. Only you can open it\. BO &lt;B&gt;’S CRATE · 0 \/ 50 It is empty\. Everybody here can open it\.$/);
    expect(buttons({ crates })).toEqual(['pick', 'jack', 'new']);
    expect(packPageHtml(page({ crates: [crate('crate-b', { label: { by: bo, at: 2, opens: [] } })] }))).toContain('Only Bo &lt;b&gt; can open it.');
  });

  it('puts one out again that was put away, for who may; one it cannot is left out, as is an empty one', () => {
    const crates = [crate('crate-a', { ore: oreOf({ copper: 7 }), stands: false }), crate('crate-b', { stands: false })];
    const mayPutOut = ({ id }: Crate): boolean => id === 'crate-a';
    expect(words({ crates, mayPutOut })).toMatch(/· 1 YOUR CRATE · 7 \/ 50 7 copper ore\. It was put away, with what is in it\. PUT IT OUT$/);
    expect(buttons({ crates, mayPutOut })).toEqual(['pick', 'jack', 'new', 'out:crate-a']);
    expect(words({ crates })).not.toContain('CRATES IN THIS ROOM');
    // One that owes what was taken out of it twice, too.
    expect(words({ crates: [crate('crate-a', { owes: oreOf({ iron: 4 }), stands: false })], mayPutOut }))
      .toMatch(/· 0 \/ 50 It is empty\. 4 iron ore came out of it twice\. What goes in next makes up for that first\. It was put away\. PUT IT OUT$/);
  });
});

describe('the page as it is on the phone', () => {
  const store = new Map<string, string>();
  beforeEach(() => {
    store.clear();
    vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); } });
    vi.stubGlobal('navigator', {});
    setRoomStateArrivedCheck(() => true);
    const doc = new Y.Doc();
    bindFurnitureDoc(doc);
    bindModuleBuildDoc(doc, 'home');
    bindCratesDoc(doc);
    writeFurnitureItem({ id: 'sofa', kind: 'sofa-back', pos: { x: 3, z: 3 }, rot: 0, movable: true });
  });

  it('has the player pick something up, or get a pallet jack, says what is in their arms, and puts a crate down', async () => {
    vi.stubGlobal('document', { activeElement: null });
    let on: ((e: unknown) => Promise<void>) | undefined;
    const host = {
      innerHTML: '', classList: { contains: () => true }, querySelector: () => null, contains: () => false,
      addEventListener: (type: string, heard: typeof on) => { if (type === 'click') on = heard; },
    };
    const press = (what: string) => on!({ stopPropagation() {}, target: { closest: () => ({ getAttribute: () => what }) } });
    const deps = { editsRoom: () => true, find: vi.fn(() => ({ x: 1, z: 1 })), done: vi.fn(), pick: vi.fn(), jack: vi.fn() };
    const show = () => renderPackApp(host as unknown as HTMLElement, deps);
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
});
