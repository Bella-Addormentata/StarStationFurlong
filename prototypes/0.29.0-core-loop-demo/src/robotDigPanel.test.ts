/** ⛏️ What a mining robot's console shows, and what the robot says. */
import { describe, expect, it } from 'vitest';
import { noOre, oreOf } from './ore';
import { digConsoleHtml, helmLoadHtml, minerLine } from './robotDigPanel';
import type { DigConsole } from './robotDigPanel';

const MIN = 60_000;
const show = (over: Partial<DigConsole> = {}): string => digConsoleHtml({
  mines: true, parked: false, doing: 'digging', at: { ore: 'silica', rock: 'Goose Egg' }, hopper: oreOf({ iron: 14, silica: 9 }), fullIn: 27 * MIN,
  ship: { robots: 2, units: 38, crates: 0, parts: 0, limit: 100 }, pack: oreOf({ silica: 12 }), owner: true, ...over,
});
/** The words alone, one line to an element. */
const wordsOf = (html: string) => html.replace(/<[^>]*>/g, '\n').replace(/\s*\n\s*/g, '\n').trim();
const words = (over?: Partial<DigConsole>) => wordsOf(show(over));
const buttons = (over?: Partial<DigConsole>) => [...show(over).matchAll(/<button (data-[\w-]+="\w*")[^>]*?( disabled)? style[^>]*>([^<]*)/g)]
  .map(([, data, off, text]) => `${data}${off ? ' off' : ''} ${text}`);

describe("a mining robot's console", () => {
  it('says what it digs and where, how full it is, and gives the ore out', () => {
    expect(words()).toBe([
      '⛏️ Digging silica off Goose Egg, a unit a minute. It goes on while you are away.',
      'Hopper: 23 of 50, full in about 27 min.',
      '◆ 14 iron ore', 'TAKE 14', '◆ 9 silica', 'TAKE 9',
      '🎒 Your pack holds 12 of 50.',
      'Ship: 38 of 100 units, all hoppers together.',
      'Digs', 'ANY ORE', 'IRON ORE', 'SILICA', 'COPPER ORE', 'ANORTHITE', 'ICE', 'CO₂ ICE',
    ].join('\n'));
    expect(show()).toContain('width:46%');
    expect(buttons()).toEqual([
      'data-take-ore="iron" TAKE 14', 'data-take-ore="silica" TAKE 9',
      'data-dig-ore="" ANY ORE', 'data-dig-ore="iron" IRON ORE', 'data-dig-ore="silica" SILICA', 'data-dig-ore="copper" COPPER ORE',
      'data-dig-ore="anorthite" ANORTHITE', 'data-dig-ore="ice" ICE', 'data-dig-ore="dryice" CO₂ ICE',
    ]);
  });

  it('gives out no more than fits, and nothing into a full pack', () => {
    expect(buttons({ pack: oreOf({ iron: 40 }) }).slice(0, 2)).toEqual(['data-take-ore="iron" TAKE 10', 'data-take-ore="silica" TAKE 9']);
    const full = { pack: oreOf({ iron: 40, silica: 10 }) };
    expect(buttons(full).filter((b) => b.includes('take'))).toEqual([]);
    expect(words(full)).toContain('Your pack is full. Make something of its ore at a workshop first.');
    expect(words({ pack: oreOf({ iron: 40, ice: 10 }) })).toContain('Your pack is full. Make fuel of its ice at an electrolysis machine or melt it at a wall computer, or make something');
  });

  it.each([
    ['full', {}, 'Its hopper is full'],
    ['laden', {}, 'The ship can carry no more. Take ore out of its robots\' hoppers, and they can dig on. A bigger ship carries more.'],
    ['laden', { ship: { robots: 1, units: 100, crates: 0, parts: 0, limit: 100 } }, 'Take ore out of its robots\' hoppers, and they can dig on.'],
    ['laden', { ship: { robots: 1, units: 100, crates: 60, parts: 0, limit: 100 } }, 'Take ore out of its robots\' hoppers or its crates, and they can dig on.'],
    ['laden', { ship: { robots: 1, units: 100, crates: 1, parts: 1, limit: 100 } }, 'hoppers or its crates, or take its building materials away in a crate, and they can dig on.'],
    ['laden', { ship: { robots: 1, units: 100, crates: 0, parts: 0, cans: 50, limit: 100 } }, 'Take ore out of its robots\' hoppers, or empty its gas cans into its tanks, and they can dig on.'],
    // (Those that are in crates would only go to the ship\'s own, once they are out.)
    ['laden', { ship: { robots: 1, units: 100, crates: 0, parts: 60, limit: 100 } }, 'Take ore out of its robots\' hoppers, or take its building materials away in a crate, and they can dig on.'],
    ['bare', { site: 'ring' }, 'There is no more ore to dig today. There are new rocks at midnight UTC.'],
    ['bare', { site: 'ring', ore: 'silica' }, 'There is no more silica to dig today. There are new rocks at midnight UTC.'],
    ['bare', { site: 'moon', ore: 'anorthite' }, 'There is no more anorthite to dig today. There are new rocks at midnight UTC.'],
    ['bare', { site: 'moon', ore: 'silica' }, 'There is no silica on Half Crown. It is dug at the Silent Ring.'],
    ['bare', { site: 'ring', ore: 'anorthite' }, 'There is no anorthite at the Silent Ring. It is dug on Half Crown.'],
    ['coming', { site: 'moon' }, 'as soon as the ship is there'],
    ['away', {}, 'It digs at the Silent Ring and on Half Crown. Set course at the helm'],
    ['away', { ore: 'anorthite' }, 'It digs on Half Crown. Set course at the helm'],
    ['idle', {}, '16 robots dig from this ship already'],
    ['digging', { parked: true }, 'This robot is parked'],
  ] as const)('says why it does not dig: %s %o', (doing, over, why) => {
    const text = words({ doing, fullIn: undefined, hopper: noOre(), ...over });
    expect(text).toContain(why);
    expect(text).toContain('Hopper: 0 of 50.');
    expect(text).not.toContain('Your pack');
  });

  it('is only to look at for a guest', () => {
    const text = words({ owner: false });
    expect(text).toContain('◆ 14 iron ore');
    expect(text).not.toContain('Your pack');
    expect(buttons({ owner: false })).toEqual([
      'data-dig-ore="" off ANY ORE', 'data-dig-ore="iron" off IRON ORE', 'data-dig-ore="silica" off SILICA', 'data-dig-ore="copper" off COPPER ORE',
      'data-dig-ore="anorthite" off ANORTHITE', 'data-dig-ore="ice" off ICE', 'data-dig-ore="dryice" off CO₂ ICE',
    ]);
  });

  it('says when the ship has all it can carry, if that comes before the hopper is full', () => {
    const over: Partial<DigConsole> = { fullIn: undefined, ladenIn: 13 * MIN, ship: { robots: 4, units: 87, crates: 0, parts: 0, limit: 100 } };
    expect(words(over)).toContain('Hopper: 23 of 50.');
    expect(words(over)).toContain('Ship: 87 of 100 units, all hoppers together, full in about 13 min.');
    expect(words({ ...over, ship: { ...over.ship!, crates: 1 } })).toContain('Ship: 87 of 100 units, all hoppers and crates together, full in about 13 min.');
    expect(words({ ...over, ship: { ...over.ship!, crates: 1, parts: 1 } })).toContain('Ship: 87 of 100 units, all hoppers, crates and building materials together, full in about 13 min.');
    expect(words({ ...over, ship: { ...over.ship!, cans: 4 } })).toContain('Ship: 87 of 100 units, all hoppers and gas cans together, full in about 13 min.');
  });

  it('gives out what is left in the hopper of a robot that does something else now', () => {
    const over: Partial<DigConsole> = { mines: false, doing: 'idle', fullIn: undefined };
    expect(words(over)).toContain('It has ore in its hopper from when it was mining.');
    expect(words(over)).not.toContain('Ship:');
    expect(buttons(over)).toEqual(['data-take-ore="iron" TAKE 14', 'data-take-ore="silica" TAKE 9']);
  });

  it('marks the ore it goes after, and counts long waits in hours', () => {
    const on = (ore?: DigConsole['ore']) => [...show({ ore }).matchAll(/data-dig-ore="(\w*)"[^>]*border:1px solid #2fe6a0/g)].map((m) => m[1]);
    expect([on(), on('iron')]).toEqual([[''], ['iron']]);
    expect(words({ fullIn: 9.4 * 60 * MIN })).toContain('full in about 9 h');
    expect(words({ fullIn: 100 })).toContain('full in about 1 min');
  });
});

describe('a mining robot aboard', () => {
  it('says so when it starts, is full or finds nothing more, and thanks whoever emptied it', () => {
    expect(minerLine('coming', 'digging')).toBe('My drone is out. A unit of ore a minute.');
    expect(minerLine('digging', 'full')).toBe('My hopper is full. Come and take the ore!');
    expect(minerLine('digging', 'laden', undefined, 'ring')).toBe("The ship can carry no more ore. Let's fly home!");
    expect(minerLine(undefined, 'laden')).toBe('The ship can carry no more ore. Come and take some!');
    for (const was of ['full', 'laden'] as const) expect(minerLine(was, 'digging')).toBe('Thanks! Back to the rocks.');
    expect(minerLine('digging', 'bare')).toContain('midnight UTC');
    expect(minerLine('coming', 'bare', 'iron', 'moon')).toBe('No iron ore for me here. It is dug at the Silent Ring.');
    expect(minerLine('digging', 'bare', 'anorthite', 'moon')).toContain('midnight UTC');
    for (const doing of ['away', 'coming', 'idle'] as const) expect(minerLine('digging', doing)).toBeNull();
  });
});

describe('the helm', () => {
  it('says how much of what the ship can carry its mining robots have, if there are any', () => {
    const text = (robots: number, units: number) => wordsOf(helmLoadHtml({ robots, units, crates: 0, parts: 0, limit: 100 }));
    expect([text(4, 62), text(1, 0), text(0, 30), text(0, 0)])
      .toEqual(['4 robots mining · 62 of 100 units', '1 robot mining · 0 of 100 units', '30 of 100 units', '']);
    expect(text(3, 100)).toBe('3 robots mining · 100 of 100 units, full');
    // More than it can carry: from before it was made shorter.
    expect(text(3, 130)).toBe('3 robots mining · 130 of 100 units, full');
  });
});
