/**
 * 🏠 A returning player's loading screen (#79): it names the room ahead and
 * goes on by itself, START AT HOME is on it where home is another room, and on
 * the way home it stays up until home is here or the player starts elsewhere.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { ENTER_PATIENCE_MS, noFacts, type FirstRunFacts } from './firstRunSteps';
import { OFFER_MS, homeSteps, titleState, titleTick, titleView, type TitleRooms, type TitleState } from './titleStart';

const rooms = (over: Partial<TitleRooms> = {}): TitleRooms => ({
  ahead: 'Casino Royale', home: "Robin's Den", homeAhead: false, homeHere: false, ...over,
});
const up = (over: Partial<FirstRunFacts> = {}): FirstRunFacts => ({ ...noFacts(), node: 'up', ...over });
/** `ms` of the screen's clock, a quarter of a second at a time. */
const run = (s: TitleState, ms: number, held = false): TitleState => {
  for (let t = 0; t < ms; t += 250) s = titleTick(s, 250, held, false);
  return s;
};
const labels = (s: TitleState, r = rooms(), f = up()): string[] => titleView(s, r, f).buttons.map((b) => b.label);

describe('the offer', () => {
  it('stands a few seconds, then the station opens by itself', () => {
    let s = titleState('elsewhere');
    expect(s.mode).toBe('offer');
    s = run(s, OFFER_MS - 250);
    expect(s.mode).toBe('offer');
    expect(run(s, 250).mode).toBe('open');
  });

  it('does not run out under the pointer or the keyboard', () => {
    const s = run(titleState('elsewhere'), 4 * OFFER_MS, true);
    expect(s).toEqual(titleState('elsewhere'));
    expect(run(s, OFFER_MS).mode).toBe('open');
  });

  it('does not run out in a stall of a page that is still loading', () => {
    const s = titleTick(titleState('elsewhere'), 60_000, false, false);
    expect(s.mode).toBe('offer');
    expect(s.left).toBeGreaterThanOrEqual(OFFER_MS - 1_000);
  });

  it('names the room ahead and the home, START AT HOME first', () => {
    const v = titleView(titleState('elsewhere'), rooms(), up());
    expect(v.heading).toBe('Next stop: Casino Royale');
    expect(v.clock).toBe('8 s');
    expect(v.buttons).toEqual([
      { to: 'home', label: '🏠  START AT HOME', strong: true },
      { to: 'now', label: 'GO THERE NOW', strong: false },
    ]);
    expect(v.note).toBe("Your home is Robin's Den.");
    expect(v.steps).toEqual([]);
  });

  it('counts down in whole seconds and never shows none left', () => {
    let s = titleState('elsewhere');
    const seen = new Set<string>();
    while (s.mode === 'offer') {
      seen.add(titleView(s, rooms(), up()).clock);
      s = titleTick(s, 250, false, false);
    }
    expect([...seen]).toEqual(['8 s', '7 s', '6 s', '5 s', '4 s', '3 s', '2 s', '1 s']);
  });

  it('speaks of rooms without a name too, never of their ids', () => {
    const v = titleView(titleState('elsewhere'), rooms({ ahead: '', home: '' }), up());
    expect(v.heading).toBe('Next stop: the room you were last in');
    expect(v.note).toBe('');
  });

  it('is not made where home is the room ahead: nothing to choose, nothing to wait for', () => {
    const s = titleState('home');
    expect(s.mode).toBe('open');
    const r = rooms({ ahead: "Robin's Den", homeAhead: true });
    expect(titleView(s, r, up())).toEqual({ heading: "Next stop: Robin's Den, your home", clock: '', steps: [], buttons: [], note: '' });
    expect(titleView(s, rooms({ ahead: '', home: '', homeAhead: true }), up()).heading).toBe('Next stop: home');
  });
});

describe('the way home', () => {
  it('holds the screen until home is here, however long that takes', () => {
    let s = run(titleState('homeward'), 3 * ENTER_PATIENCE_MS);
    expect(s.mode).toBe('homeward');
    s = titleTick(s, 250, false, true);
    expect(s.mode).toBe('open');
  });

  it('offers the other room all along, and lights it once home is late', () => {
    const early = titleState('homeward');
    expect(titleView(early, rooms(), up())).toMatchObject({
      heading: "Taking you home to Robin's Den",
      buttons: [{ to: 'ahead', label: 'START AT CASINO ROYALE INSTEAD', strong: false }],
      note: '',
    });
    const late = run(early, ENTER_PATIENCE_MS);
    const v = titleView(late, rooms(), up());
    expect(v.buttons[0].strong).toBe(true);
    expect(v.note).toContain("Robin's Den has not answered yet");
    expect(v.note).toContain('may be off');
    expect(titleView(late, rooms(), { ...noFacts(), node: 'down' }).note).toContain("Your computer's node is not answering");
    expect(labels(early, rooms({ ahead: '' }))).toEqual(['START WHERE YOU LEFT OFF INSTEAD']);
  });

  it('offers only to end the wait, where home is the room ahead as well', () => {
    const same = rooms({ ahead: "Robin's Den", homeAhead: true });
    expect(titleView(titleState('homeward'), same, up())).toMatchObject({
      heading: "Taking you home to Robin's Den",
      buttons: [{ to: 'ahead', label: 'OPEN THE STATION NOW', strong: false }],
    });
    const late = titleView(run(titleState('homeward'), ENTER_PATIENCE_MS), same, up());
    expect(late.buttons).toEqual([{ to: 'ahead', label: 'OPEN THE STATION NOW', strong: true }]);
    expect(late.note).toMatch(/has not answered yet\. .* You can wait, or open the station without it\.$/);
  });

  const step = (f: FirstRunFacts, r = rooms()) => homeSteps(f, r).map((l) => `${l.key} ${l.mark}`);

  it('says where the search stands, and nothing of Chia or the wallet', () => {
    expect(step(noFacts())).toEqual(['node busy', 'dial wait', 'room wait']);
    expect(step(up({ chiaOff: false, wallet: 'on', dialing: 2 }))).toEqual(['node done', 'dial busy', 'room wait']);
    expect(step(up({ linked: true }))).toEqual(['node done', 'dial done', 'room busy']);
    expect(step(up({ linked: true, arrived: true }))).toEqual(['node done', 'dial done', 'room done']);
    // This computer has a copy from the last visit, and nobody else is on.
    expect(step(up({ failed: 1, arrived: true }))).toEqual(['node done', 'room done']);
  });

  it('asks no other computer for a home this one keeps', () => {
    const here = rooms({ homeHere: true });
    expect(step(noFacts(), here)).toEqual(['node busy', 'room wait']);
    expect(step(up(), here)).toEqual(['node done', 'room busy']);
    expect(homeSteps(up(), here)[1].text).toBe("Opening Robin's Den…");
  });

  it('reads right for a home without a name', () => {
    const bare = rooms({ home: '' });
    expect(titleView(titleState('homeward'), bare, up()).heading).toBe('Taking you home');
    const texts = [noFacts(), up(), up({ linked: true }), up({ linked: true, arrived: true })].flatMap((f) => homeSteps(f, bare));
    for (const { text } of texts) expect(text).not.toMatch(/undefined|null|\s{2}| \./);
    expect(texts.at(-1)!.text).toBe('Your home is here.');
  });
});

describe('the screen in the game (main.ts)', () => {
  const main = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'main.ts'), 'utf8');
  const between = (from: string, to: string): string => {
    const at = main.indexOf(from);
    expect(at, from).toBeGreaterThan(0);
    return main.slice(at, main.indexOf(to, at));
  };

  it('holds the reveal while the choice stands or the way home lasts', () => {
    expect(between('  const maybeFade = () => {', '\n  };\n')).toContain('titleStart?.holds()) return;');
  });

  it('settles where the boot goes before the boot begins', () => {
    const setup = between('\nfunction setupClickToEnter() {', '\n}\n');
    const mounted = setup.indexOf('if (!firstRun) titleStart = mountReturningTitle(skipDwell);');
    expect(mounted).toBeGreaterThan(0);
    expect(setup.indexOf('\n  bootstrapNetworking();')).toBeGreaterThan(mounted);
  });

  it('START AT HOME, then the other room: the first leave may end last, and undoes nothing of the second start', () => {
    const afresh = between('async function startAfresh(', '\n}\n');
    const leaves = afresh.indexOf('const left = leaveRoom();');
    const waits = afresh.indexOf('await left;');
    expect(leaves).toBeGreaterThan(0);
    // The rules change in the leave's own first step…
    for (const rule of ['const epoch = sessionEpoch;', 'pendingBootstrapOverride = null;', 'urlSeedImport = null;', 'activeBootstrap = null;', '"ssf-last-room", lastRoom']) {
      expect(afresh.indexOf(rule), rule).toBeGreaterThan(leaves);
      expect(afresh.lastIndexOf(rule), rule).toBeLessThan(waits);
    }
    // …and all that comes after the wait is this start's own boot, if it is still the newest.
    expect(afresh.slice(waits)).toMatch(/^await left;\s+(?:\/\/[^\n]*\s+)*if \(epoch !== sessionEpoch\) return;\s+await bootstrapNetworking\(\);\s*$/);
  });

  it('a link that is still being looked up brings nobody back from the room they chose meanwhile', () => {
    const link = between('  const urlSeed = new URL(window.location.href)', '\n  }\n');
    const settles = link.slice(link.indexOf('resolveBridgeBootstrap(imported)'));
    expect(settles).toMatch(/\.then\(\(resolved\) => \{\s+(?:\/\/[^\n]*\s+)*if \(pendingBootstrapOverride !== imported\) return;\s+pendingBootstrapOverride = resolved;/);
    // The slot it looks at is the one it took itself, in the same step.
    expect(link.indexOf('pendingBootstrapOverride = imported;')).toBeGreaterThan(0);
    expect(link.indexOf('pendingBootstrapOverride = imported;')).toBeLessThan(link.indexOf('urlSeedImport ='));
  });

  it('a boot that failed cleans up after itself only, when a start was chosen meanwhile', () => {
    const boot = between('async function bootstrapNetworking() {', '\n}\n');
    const cleanUp = boot.slice(boot.indexOf('const left = leaveRoom();'));
    const asks = cleanUp.search(/await left;\s+(?:\/\/[^\n]*\s+)*if \(leaveEpoch !== sessionEpoch\) \{\s+standDown\(\);\s+return;\s+\}/);
    expect(asks).toBeGreaterThan(0);
    expect(cleanUp.indexOf('activeBootstrap = null;')).toBeGreaterThan(asks);
  });

  it('never claims the room\'s defaults on the way home: it has its owner', () => {
    const boot = between('async function bootstrapNetworking() {', '\n}\n');
    expect(boot).toContain('if (route === "dock" || route === "homeward") {');
    expect(boot).toContain('/* claimRoomDefaults */ !override && !docking,');
  });
});
