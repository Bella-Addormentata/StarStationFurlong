// packApp.ts tests: what the SpacePhone's PACK page says, and which buttons it has.

import { describe, expect, it } from 'vitest';
import type { Crate } from './crates';
import { noOre, oreOf } from './ore';
import { outRefusal, packPageHtml } from './packApp';
import type { PackPage } from './packApp';

const [ann, bo] = [{ key: 'ann-key', name: 'Ann' }, { key: 'bo-key', name: 'Bo <b>' }];
const crate = (id: string, over: Partial<Crate> = {}): Crate => ({ id, label: { by: ann, at: 1, opens: [] }, ore: noOre(), owes: noOre(), stands: true, ...over });
const page = (over: Partial<PackPage> = {}): PackPage => ({ pack: noOre(), crates: [], me: ann.key, mayPutOut: () => false, refused: '', ...over });
const words = (over?: Partial<PackPage>): string => packPageHtml(page(over)).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
const buttons = (over?: Partial<PackPage>): string[] => [...packPageHtml(page(over)).matchAll(/data-press="([^"]*)"/g)].map(([, what]) => what);

describe('the PACK page', () => {
  it('says what is in the pack, or where to get some, and puts a crate down', () => {
    expect(words()).toMatch(/^YOUR PACK 0 \/ 50 It is empty\. Ore is dug .+\. 📦 PUT A CRATE DOWN HERE A crate holds 50 units\. Fill it for yourself or for a friend: you say who can open it\.$/);
    expect(words({ pack: oreOf({ iron: 20, ice: 5 }) })).toMatch(/^YOUR PACK 25 \/ 50 ◆ 20 iron ore ◆ 5 ice 📦 PUT/);
    expect(packPageHtml(page({ pack: oreOf({ iron: 20, ice: 5 }) }))).toContain('width:50.0%');
    expect(buttons()).toEqual(['new']);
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
      crate('crate-a', { ore: oreOf({ copper: 7 }) }),
      crate('crate-b', { label: { by: bo, at: 2, opens: 'all' } }),
    ];
    expect(words({ crates })).toMatch(/CRATES IN THIS ROOM · 2 YOUR CRATE · 7 \/ 50 7 copper ore\. Only you can open it\. BO &lt;B&gt;’S CRATE · 0 \/ 50 It is empty\. Everybody here can open it\.$/);
    expect(buttons({ crates })).toEqual(['new']);
  });

  it('puts one out again that was put away, for who may; one it cannot is left out, as is an empty one', () => {
    const crates = [crate('crate-a', { ore: oreOf({ copper: 7 }), stands: false }), crate('crate-b', { stands: false })];
    const mayPutOut = ({ id }: Crate): boolean => id === 'crate-a';
    expect(words({ crates, mayPutOut })).toMatch(/· 1 YOUR CRATE · 7 \/ 50 7 copper ore\. It was put away, with what is in it\. PUT IT OUT$/);
    expect(buttons({ crates, mayPutOut })).toEqual(['new', 'out:crate-a']);
    expect(words({ crates })).not.toContain('CRATES IN THIS ROOM');
    // One that owes what was taken out of it twice, too.
    expect(words({ crates: [crate('crate-a', { owes: oreOf({ iron: 4 }), stands: false })], mayPutOut }))
      .toMatch(/· 0 \/ 50 It is empty\. 4 iron ore came out of it twice\. What goes in next makes up for that first\. It was put away\. PUT IT OUT$/);
  });
});
