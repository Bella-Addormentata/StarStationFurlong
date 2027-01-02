/**
 * 🧬 What a clone vat's panel says of the clones it can make, from the day on that they
 * take anything (cloneCost.ts): how many it is ready for or what is missing, and where that
 * comes from. Until then, that it is to come. (vatStock.ts shows it, under what the panel had
 * to say before.)
 *
 * Pure: strings in, HTML out. Pinned by cloneVatPanel.test.ts.
 */

import { amounts, clonesIn, clonesLack, readyWords, takesOf, type CloneStores } from './cloneCost';
import { whereToDig } from './digSites';
import { TANK_COLOR } from './hullTank';
import { PANEL_BAD, PANEL_GOOD, panelBar, panelButton, panelLine } from './machinePanel';

export interface VatStock {
  /** Clones take nothing here: it is the official station. */
  free: boolean;
  /** What the station has for them; null: not known yet. */
  stores: CloneStores | null;
  /** Has it a tank for each of the gases? */
  tanks: { co2: boolean; hydrogen: boolean };
  /** 🌫️ How much of the CO₂ ice in the player's pack there is room for in this module's tanks. */
  thaws?: number;
  /** Ice still to come until this vat is full: its own, and what is short in the plant
   *  racks and older vats, which get theirs first. */
  wants: number;
  /** The ice in the player's pack. */
  ice: number;
  /** Why nothing came of the last try to put some in, if so. */
  refused: string;
  /** 🏷️ What the owner asks of visitors for one, or ''. */
  price: string;
}

/** One of the three, against what the next clone takes of it. (`unit`: ' ice', or '' where the
 *  name says it.) */
function bar(name: string, has: number, takes: number, unit: string, color: string): string {
  const [enough, shown] = [Math.floor(has / takes + 1e-6), Math.floor(has * 10 + 1e-6) / 10];
  return panelBar(name, enough > 0 ? `${shown}${unit}, for ${enough}` : `${shown} of ${takes}${unit}`, Math.min(1, has / takes), color);
}

const co2From = (hasTank: boolean): string =>
  `${hasTank ? 'The CO₂ tanks outside fill' : 'It takes a CO₂ tank outside, which fills'} with what the players aboard breathe out, where there is an air scrubber, and with CO₂ ice, which is dug ${whereToDig('dryice')}.`;
const hydrogenFrom = (hasTank: boolean): string =>
  `${hasTank ? 'The electrolysis machine makes hydrogen' : 'It takes an electrolysis machine, which makes hydrogen'} while there is power to spare.`;

/** Where to have from what is missing. */
function sources({ stores, tanks, wants, ice }: VatStock & { stores: CloneStores }): string[] {
  const lacks = clonesLack(stores);
  return [
    ...(lacks.ice > 0 && (ice === 0 || wants === 0) ? [`Ice is dug ${whereToDig('ice')}. Bring it here in your pack.`] : []),
    ...(lacks.co2 > 0 ? [co2From(tanks.co2)] : []),
    ...(lacks.hydrogen > 0 ? [hydrogenFrom(tanks.hydrogen)] : []),
  ];
}

/** Before the first day, so that whoever has a vat can get ready for it. `from`: when it begins. `quad`: a quad
 *  vat makes the clones here. */
export function vatNoticeHtml(from: string, tanks: VatStock['tanks'], quad?: true, pack: InPack = {}): string {
  return [
    `<b>From ${from} on a clone takes something.</b>`,
    `Whoever beams here then has theirs made of ${amounts(takesOf({ quad }))}, out of what the station's modules share. Each vat that stands by then is full for the first one. Who starts the game here wakes up for free, as ever.`,
    ...(tanks.co2 ? [] : [co2From(false)]),
    ...(tanks.hydrogen ? [] : [hydrogenFrom(false)]),
  ].map((line) => panelLine(line)).join('') + thawing(pack);
}

/** 🌫️ CO₂ ice out of the pack into the tanks, whatever a clone takes here: plants live on that, too. */
type InPack = Partial<Pick<VatStock, 'thaws' | 'refused'>>;
const thawing = ({ thaws = 0, refused }: InPack): string => (thaws > 0 ? panelButton(`PUT IN ${thaws} CO₂ ICE`, 'thaw') : '') + (refused ? panelLine(refused, PANEL_BAD) : '');

export function vatStockHtml(stock: VatStock): string {
  const { free, stores, wants, ice, price } = stock;
  if (free) return panelLine('Clones are free here, for everybody.', PANEL_GOOD) + thawing(stock);
  if (!stores) return panelLine('What there is for clones here is still being counted.');
  const put = Math.min(wants, ice);
  const takes = takesOf(stores);
  return [
    panelLine(`<b>${readyWords(stores)}</b>`, clonesIn(stores) > 0 ? PANEL_GOOD : PANEL_BAD),
    bar('WATER', stores.ice, takes.ice, ' ice', TANK_COLOR.water),
    bar('CO₂', stores.co2, takes.co2, '', TANK_COLOR.co2),
    bar('HYDROGEN', stores.hydrogen / 1000, takes.hydrogen / 1000, ' kWh', TANK_COLOR.hydrogen),
    ...(put > 0 ? [panelButton(`PUT IN ${put} ICE`, 'ice')] : []),
    thawing(stock),
    ...sources({ ...stock, stores }).map((line) => panelLine(line)),
    ...(stores.full > 0 ? [panelLine(`${stores.full === 1 ? 'One vat stands' : `${stores.full} vats stand`} full here from before: the first clone out of ${stores.full === 1 ? 'it' : 'each'} takes nothing.`)] : []),
    panelLine(`Whoever beams here has their clone made of ${amounts(takes)}, out of what the station's modules share${price && `, and pays ${price} to whose module it is`}. Who starts the game here wakes up for free.`),
  ].join('');
}
