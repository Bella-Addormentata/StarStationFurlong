/**
 * ⛏️ What a mining robot's console says (robotDig.ts): what the robot is at,
 * the ore in its hopper with a button to take it, how much of what the ship can
 * carry is aboard, and which ore it goes after. The markup only: the buttons are
 * wired in devices.ts. And what the robot itself says aboard (world.ts), and the
 * helm about all of them.
 *
 * Pure: pinned by robotDigPanel.test.ts.
 */

import { siteWords, whereToDig } from './digSites';
import { line, row } from './moduleBuildPanel';
import { MINED, ORES, listed, oreInfo, oreTotal } from './ore';
import type { OreCount, DugKind } from './ore';
import { PACK_LIMIT } from './orePack';
import { HOPPER_LIMIT, MAX_DIGGERS } from './robotDig';
import type { Doing, ShipLoad } from './robotDig';
import type { DigSite } from './stations';

export interface DigConsole {
  /** Set to mining; or not, with ore left in its hopper from when it was. */
  mines: boolean;
  parked: boolean;
  /** The one ore it goes after; any, without. */
  ore?: DugKind;
  doing: Doing;
  /** What it digs just now, and off which rock. */
  at?: { ore: DugKind; rock: string };
  /** Among whose rocks the ship is, or on its way there. */
  site?: DigSite;
  hopper: OreCount;
  /** Till the hopper is full, ms, if it will be. */
  fullIn?: number;
  ship: ShipLoad;
  /** Till the ship has all it can carry, if it will. */
  ladenIn?: number;
  pack: OreCount;
  /** May this player program the robot and empty its hopper? */
  owner: boolean;
}

const WAITS = '#ffb300';
const STOPPED = '#ff8a50';
const GOLD = '#d4a84b';

/** ", full in about 27 min", or 9 h; '' for not at all. */
function fullIn(ms: number | undefined): string {
  if (ms === undefined) return '';
  const min = Math.max(1, Math.round(ms / 60_000));
  return `, full in about ${min < 100 ? `${min} min` : `${Math.round(min / 60)} h`}`;
}

/** "62 of 100 units". */
const loadText = ({ units, limit }: ShipLoad): string => `${units} of ${limit} units`;

/** What the helm says of a ship's mining robots, and of what it has aboard; '' for one
 *  that has none, and nothing. */
export function helmLoadHtml(load: ShipLoad): string {
  const { robots, units, limit } = load;
  if (robots === 0 && units === 0) return '';
  const crew = robots === 0 ? '' : `${robots} robot${robots === 1 ? '' : 's'} mining · `;
  return `<span style="color:${units < limit ? 'inherit' : WAITS};">${crew}${loadText(load)}${units < limit ? '' : ', full'}</span>`;
}

/** The one ore a robot goes after, if there is none of it where the ship is. */
const elsewhere = (ore: DugKind | undefined, site: DigSite | undefined): DugKind | undefined => (
  ore && site && oreInfo(ore).site !== site ? ore : undefined
);

function doingLine({ parked, doing, ore, at, site, ship }: DigConsole): string {
  if (parked) return line('⏸ This robot is parked: ▶ START puts it back to work.', STOPPED);
  switch (doing) {
    case 'digging': return line(`⛏️ Digging ${at ? `${oreInfo(at.ore).name} off ${at.rock}` : 'ore'}, a unit a minute. It goes on while you are away.`);
    case 'full': return line('⛏️ Its hopper is full. Take the ore, or put a crate with room for it in a rack here, and it can dig on.', WAITS);
    case 'laden': return line(`⛏️ The ship can carry no more. Take ore out of its robots' hoppers${ship.crates > 0 ? ' or its crates' : ''}${ship.parts > 0 ? ', or take its building materials away in a crate' : ''}${ship.cans ? ', or empty its gas cans into its tanks' : ''}, and they can dig on. A bigger ship carries more.`, WAITS);
    case 'bare': {
      if (elsewhere(ore, site)) return line(`⛏️ There is no ${oreInfo(ore!).name} ${siteWords(site!)}. It is dug ${whereToDig(ore)}.`, WAITS);
      return line(`⛏️ There is no more ${ore ? oreInfo(ore).name : 'ore'} to dig today. There are new rocks at midnight UTC.`, WAITS);
    }
    case 'coming': return line('⛏️ It starts to dig as soon as the ship is there.');
    case 'away': return line(`⛏️ It digs ${whereToDig(ore)}. Set course at the helm: it starts by itself.`, WAITS);
    case 'idle': return line(`⛏️ ${MAX_DIGGERS} robots dig from this ship already, and there is no room among the rocks for more.`, WAITS);
  }
}

const button = (data: string, text: string, on = false, usable = true): string =>
  `<button ${data} type="button" ${usable ? '' : 'disabled'} style="flex-shrink:0; border-radius:6px; border:1px solid ${on ? '#2fe6a0' : 'rgba(212,168,75,0.45)'}; background:${on ? 'rgba(47,230,160,0.14)' : 'rgba(212,168,75,0.08)'}; color:${on ? '#2fe6a0' : '#f0c060'}; font-family:inherit; font-size:9.5px; font-weight:800; padding:5px 9px; cursor:${usable ? 'pointer' : 'default'};">${text}</button>`;

/** The whole of it. Its buttons are `data-take-ore` and `data-dig-ore`, each
 *  with an ore; '' is any. */
export function digConsoleHtml(c: DigConsole): string {
  const held = oreTotal(c.hopper);
  const packed = oreTotal(c.pack);
  const room = PACK_LIMIT - packed;
  const bar = `<div style="height:6px; border-radius:3px; background:rgba(212,168,75,0.15); overflow:hidden;">
      <div style="height:100%; width:${Math.min(100, Math.round((held / HOPPER_LIMIT) * 100))}%; background:${held < HOPPER_LIMIT ? '#2fe6a0' : WAITS};"></div></div>`;
  const ores = ORES.filter(({ kind }) => c.hopper[kind] > 0).map(({ kind, name, css }) => {
    const fits = Math.min(c.hopper[kind], room);
    return row(`${line(`◆ ${c.hopper[kind]} ${name}`, css)}${c.owner && fits > 0 ? button(`data-take-ore="${kind}"`, `TAKE ${fits}`) : ''}`);
  });
  const pack = !c.owner || held === 0 ? ''
    : room > 0 ? line(`🎒 Your pack holds ${packed} of ${PACK_LIMIT}.`, GOLD)
      : line(`🎒 Your pack is full. ${c.pack.ice > 0 ? 'Make fuel of its ice at an electrolysis machine or melt it at a wall computer, or make' : c.pack.dryice > 0 ? 'Put its CO₂ ice into the tanks at a wall computer, or make' : 'Make'} something of its ore at a workshop first.`, WAITS);
  const goesAfter = c.mines
    ? row(line('Digs', GOLD) + `<span style="display:flex; flex-wrap:wrap; justify-content:flex-end; gap:6px;">${
      button('data-dig-ore=""', 'ANY ORE', !c.ore, c.owner)}${
      MINED.map(({ kind, name }) => button(`data-dig-ore="${kind}"`, name.toUpperCase(), c.ore === kind, c.owner)).join('')}</span>`)
    : '';
  return [
    c.mines ? doingLine(c) : line('⛏️ It has ore in its hopper from when it was mining.', WAITS),
    bar,
    line(`Hopper: ${held} of ${HOPPER_LIMIT}${fullIn(c.fullIn)}.`, GOLD),
    ...ores, pack,
    c.mines ? line(`Ship: ${loadText(c.ship)}, all ${listed(['hoppers', ...(c.ship.crates > 0 ? ['crates'] : []), ...(c.ship.cans ? ['gas cans'] : []), ...(c.ship.parts > 0 ? ['building materials'] : [])])} together${fullIn(c.ladenIn)}.`, c.ship.units < c.ship.limit ? GOLD : WAITS) : '',
    goesAfter,
  ].join('');
}

/** What a robot says as it goes from one thing to another, or null for nothing.
 *  `was` is undefined on coming aboard: then it is how things stand. */
export function minerLine(was: Doing | undefined, doing: Doing, ore?: DugKind, site?: DigSite): string | null {
  switch (doing) {
    case 'digging': return was === 'full' || was === 'laden' ? 'Thanks! Back to the rocks.' : 'My drone is out. A unit of ore a minute.';
    case 'full': return 'My hopper is full. Come and take the ore!';
    case 'laden': return `The ship can carry no more ore. ${site ? "Let's fly home!" : 'Come and take some!'}`;
    case 'bare': return elsewhere(ore, site)
      ? `No ${oreInfo(ore!).name} for me here. It is dug ${whereToDig(ore)}.`
      : 'No more ore for me here today. There are new rocks at midnight UTC.';
    default: return null;
  }
}
