/**
 * 📜 Diplomas: nobody signs for more than they have reached (diplomas.ts, diplomasHere.ts), what TYPE and the panel on a wall say of them, and what they
 * look like (diplomaPaint.ts).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PageKind } from './bookKinds';
import { noDiplomaWords } from './crtDiploma';
import { paintDiploma } from './diplomaPaint';
import { DEGREES, asDiploma, type Diploma } from './diplomas';
import { keptWords } from './keptDraft';
import { posterPanelHtml, postersPart } from './posterPanel';
import { SHEET } from './sheetKit';
import { SKILLS, piecesFor } from './skills';

const NOW = Date.UTC(2027, 0, 1, 12);
const stores = new Map<string, Map<string, string>>();
let who = '';
beforeEach(() => {
  stores.clear();
  vi.stubGlobal('navigator', {});
  vi.stubGlobal('localStorage', { getItem: (key: string) => stores.get(who)!.get(key) ?? null, setItem: (key: string, value: string) => { stores.get(who)!.set(key, value); } });
});
/** The game of a player, with a key of their own, which knows nothing of any other game. */
async function game(name: string, metalwork = 0) {
  who = name;
  if (!stores.has(name)) stores.set(name, new Map([['ssf-skills', JSON.stringify({ metalwork: piecesFor(metalwork) })]]));
  vi.resetModules();
  const [keys, here, books, hung, pack, people, contacts] = await Promise.all([import('./keypair'), import('./diplomasHere'), import('./books'), import('./postersHere'), import('./orePack'), import('./identity'), import('./contacts')]);
  people.setPlayerName(name);
  return { ...keys, ...here, ...books, ...hung, ...pack, ...contacts, me: { key: keys.getIdentityPub(), name } };
}
const copy = <T>(of: T): T => JSON.parse(JSON.stringify(of)) as T;

// (Each game is loaded anew, which takes a while.)
describe('a diploma that Ann signs for Bo', { timeout: 20_000 }, () => {
  async function signed() {
    const bo = await game('Bo');
    const ann = await game('Ann', 72);
    const draft = { to: bo.me, skill: 'metalwork', level: 50, ink: 'blue' } as const;
    return { ann, bo, draft, is: ann.diplomaNow(draft, NOW)! };
  }

  it('goes as far as she has come herself, and is her word for everybody', async () => {
    const { ann, bo, draft, is } = await signed();
    expect(is).toEqual({ what: 'diploma', ...draft, by: ann.me, of: 72, day: 20_819, sig: expect.any(String) });
    expect([ann.diplomaNow({ ...draft, level: 75 }, NOW), ann.diplomaNow({ ...draft, skill: 'tailoring' }, NOW), ann.diplomaNow({ ...draft, to: null }, NOW), ann.diplomaNow({ ...draft, to: ann.me }, NOW)]).toEqual([null, null, null, null]);
    expect(ann.signedHow(is)).toEqual({ genuine: true, own: true, known: null });
    const kind = ann.kindOfPrint(is) as PageKind;
    who = 'Bo';
    expect([bo.learnPrint(kind, copy(is)), bo.signedHow(bo.sheetIn(kind)!)]).toEqual([true, { genuine: true, own: false, known: null }]);
    bo.noteContact(ann.me.key, 'Annie');
    expect(bo.signedHow(is)).toEqual({ genuine: true, own: false, known: 'Annie' });
    for (const other of [{ level: 75 }, { of: 100 }, { skill: 'assembly' }, { to: { ...bo.me, name: 'Cy' } }, { by: { ...ann.me, name: 'Cy' } }, { day: 20_820 }, { ink: 'black' }] as Array<Partial<Diploma>>) expect(bo.signedHow({ ...is, ...other })!.genuine).toBe(false);
    // It goes on a wall as a poster does.
    bo.stowAll({ [kind]: 1 });
    expect([bo.ownPosters(), bo.signedHow({ what: 'poster', title: 'X', ink: 'black', look: 'plain', by: ann.me })]).toEqual([[kind], undefined]);
  });

  it('what she makes is there again the next time, in what she is best at to begin with', async () => {
    const { ann, draft } = await signed();
    expect(ann.diplomaDraft()).toEqual({ to: null, skill: 'metalwork', level: 25, ink: 'black' });
    expect([ann.keepDiploma(draft), ann.diplomaDraft()]).toEqual([true, draft]);
    stores.get('Ann')!.set('ssf-diploma', '{"to": 7, "skill": "magic", "level": 60, "ink": "white"}');
    expect(ann.diplomaDraft()).toEqual({ to: null, skill: 'metalwork', level: 25, ink: 'black' });
    for (const wrong of ['{', '7', 'null']) {
      stores.get('Ann')!.set('ssf-diploma', wrong);
      expect(ann.diplomaDraft().level).toBe(25);
    }
    expect([keptWords('🦊🦊🦊', 2), keptWords(7, 2)]).toEqual(['🦊🦊', '']);
  });
});

const [ann, bo] = [{ key: 'ann-key', name: 'Ann <b>' }, { key: 'bo-key', name: 'Bo' }];
const diploma: Diploma = { what: 'diploma', to: bo, skill: 'electronics', level: 75, by: ann, of: 81, ink: 'black', day: 20_819, sig: 'x'.repeat(86) };

it('a record of one is only what makes sense', () => {
  expect(asDiploma(copy({ ...diploma, more: 1 }))).toEqual(diploma);
  for (const wrong of [null, 7, {}, { ...diploma, what: 'paper' }, { ...diploma, to: null }, { ...diploma, to: ann }, { ...diploma, by: 7 }, { ...diploma, skill: 'magic' }, { ...diploma, level: 60 }, { ...diploma, of: 74 }, { ...diploma, of: 101 }, { ...diploma, of: 80.5 }, { ...diploma, ink: 'white' }, { ...diploma, day: 1 }, { ...diploma, sig: 'x' }]) expect(asDiploma(wrong)).toBeNull();
});

describe('in words', () => {
  const words = (html: string): string => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  const crate = { id: 'poster-1', stands: true, label: { by: bo, at: 0, opens: [] } } as never;
  const on = (signed: Parameters<typeof posterPanelHtml>[0]['signed']): string => words(posterPanelHtml({ crate, poster: diploma, signed, me: 'cy-key', edits: false, refused: '', now: NOW }));

  it('on a wall it says whose word it is', () => {
    expect(on({ genuine: true, own: false, known: null })).toBe('📜 DIPLOMA Bo has reached level 75 in ELECTRONICS: EXPERT So says Ann &lt;b&gt;, who was at level 81 in it on JANUARY 1, 2027. Signed by somebody who calls themselves Ann &lt;b&gt;. They are not among your contacts. Bo hung it up here.');
    expect(on({ genuine: true, own: false, known: 'A<n>' })).toContain('✓ Signed by A&lt;n&gt;, whom you know.');
    expect(on({ genuine: true, own: true, known: null })).toContain('✓ You signed it.');
    for (const none of [{ genuine: false, own: true, known: 'Ann' }, undefined]) expect(on(none)).toContain('It isn’t signed with the key of Ann &lt;b&gt;, so anybody may have made it.');
  });
  it('and so does the PACK page, from close by', () => {
    const kind = 'pageabcdefghijkl' as PageKind;
    const part = (looks: PageKind | ''): string => words(postersPart({ own: [{ kind, poster: diploma, signed: { genuine: true, own: false, known: 'Ann' }, copies: 1 }], down: [], hangs: true, looks, now: NOW }));
    expect(part('')).toBe('🖼️ FOR A WALL Diploma for Bo by Ann &lt;b&gt; LOOK AT IT HANG IT UP');
    expect(part(kind)).toContain('✓ Signed by Ann, whom you know.');
  });
  it('TYPE says why there is none yet', () => {
    expect([noDiplomaWords({ to: bo, level: 25 }, 12), noDiplomaWords({ to: bo, level: 75 }, 60), noDiplomaWords({ to: null, level: 50 }, 60), noDiplomaWords({ to: bo, level: 50 }, 60)]).toEqual([
      'YOU SIGN FOR OTHERS FROM LEVEL 25 ON, UP TO THE LEVEL THAT YOU REACHED YOURSELF. YOU ARE AT 12.', 'YOU ARE AT 60 YOURSELF, SO THAT IS AS FAR AS YOU CAN SIGN.', 'PICK WHOM IT IS FOR. YOUR NAME IS UNDER IT, AND YOUR KEY SIGNS IT.', '',
    ]);
  });
  it('and its picture stays within the sheet, whatever they are called', () => {
    for (const { skill } of SKILLS) for (const { level } of DEGREES) {
      const c2d = { fillStyle: '', fillRect: vi.fn() };
      const long = 'W'.repeat(24);
      paintDiploma(c2d as never, { ...diploma, skill, level, to: { ...bo, name: long }, by: { ...ann, name: long } });
      expect(c2d.fillRect.mock.calls.filter(([x, y, w, h]) => x < 0 || y < 0 || x + w > SHEET.w || y + h > SHEET.h)).toEqual([]);
    }
  });
});
