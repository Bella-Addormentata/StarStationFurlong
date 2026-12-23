/** ⛏️ What a mining robot's console shows, and what the robot says. */
import { describe, expect, it } from 'vitest';
import { noOre, oreOf } from './ore';
import { digConsoleHtml, minerLine } from './robotDigPanel';
import type { DigConsole } from './robotDigPanel';

const MIN = 60_000;
const show = (over: Partial<DigConsole> = {}): string => digConsoleHtml({
  mines: true, parked: false, doing: 'digging', at: { ore: 'silica', rock: 'Goose Egg' }, hopper: oreOf({ iron: 14, silica: 9 }), fullIn: 27 * MIN,
  pack: oreOf({ silica: 12 }), owner: true, ...over,
});
/** The words alone, one line to an element. */
const words = (over?: Partial<DigConsole>) => show(over).replace(/<[^>]*>/g, '\n').replace(/\s*\n\s*/g, '\n').trim();
const buttons = (over?: Partial<DigConsole>) => [...show(over).matchAll(/<button (data-[\w-]+="\w*")[^>]*?( disabled)? style[^>]*>([^<]*)/g)]
  .map(([, data, off, text]) => `${data}${off ? ' off' : ''} ${text}`);

describe("a mining robot's console", () => {
  it('says what it digs and where, how full it is, and gives the ore out', () => {
    expect(words()).toBe([
      '⛏️ Digging silica off Goose Egg, a unit a minute. It goes on while you are away.',
      'Hopper: 23 of 50, full in about 27 min.',
      '◆ 14 iron ore', 'TAKE 14', '◆ 9 silica', 'TAKE 9',
      '🎒 Your pack holds 12 of 50.',
      'Digs', 'ANY ORE', 'IRON ORE', 'SILICA', 'COPPER ORE', 'ANORTHITE',
    ].join('\n'));
    expect(show()).toContain('width:46%');
    expect(buttons()).toEqual([
      'data-take-ore="iron" TAKE 14', 'data-take-ore="silica" TAKE 9',
      'data-dig-ore="" ANY ORE', 'data-dig-ore="iron" IRON ORE', 'data-dig-ore="silica" SILICA', 'data-dig-ore="copper" COPPER ORE',
      'data-dig-ore="anorthite" ANORTHITE',
    ]);
  });

  it('gives out no more than fits, and nothing into a full pack', () => {
    expect(buttons({ pack: oreOf({ iron: 40 }) }).slice(0, 2)).toEqual(['data-take-ore="iron" TAKE 10', 'data-take-ore="silica" TAKE 9']);
    const full = { pack: oreOf({ iron: 40, silica: 10 }) };
    expect(buttons(full).filter((b) => b.includes('take'))).toEqual([]);
    expect(words(full)).toContain('Your pack is full. Make something of its ore at a workshop first.');
  });

  it.each([
    ['full', {}, 'Its hopper is full'],
    ['bare', { site: 'ring' }, 'Every rock is dug out for today. There are new ones at midnight UTC.'],
    ['bare', { site: 'ring', ore: 'silica' }, 'There is no more silica to dig today. There are new ones at midnight UTC.'],
    ['bare', { site: 'moon', ore: 'anorthite' }, 'There is no more anorthite to dig today. There are new ones at midnight UTC.'],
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
      'data-dig-ore="anorthite" off ANORTHITE',
    ]);
  });

  it('gives out what is left in the hopper of a robot that does something else now', () => {
    const over: Partial<DigConsole> = { mines: false, doing: 'idle', fullIn: undefined };
    expect(words(over)).toContain('It has ore in its hopper from when it was mining.');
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
    expect(minerLine('full', 'digging')).toBe('Thanks! Back to the rocks.');
    expect(minerLine('digging', 'bare')).toContain('midnight UTC');
    expect(minerLine('coming', 'bare', 'iron', 'moon')).toBe('No iron ore for me here. It is dug at the Silent Ring.');
    expect(minerLine('digging', 'bare', 'anorthite', 'moon')).toContain('midnight UTC');
    for (const doing of ['away', 'coming', 'idle'] as const) expect(minerLine('digging', doing)).toBeNull();
  });
});
