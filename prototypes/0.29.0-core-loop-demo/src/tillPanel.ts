/**
 * 🏷️ What the owner of a clone vat has on its panel beside the vat itself (vatStock.ts): a page for
 * the price of a clone and for who goes free, and one for the sales.
 *
 * Pure: strings in, HTML out. Pinned by tillPanel.test.ts.
 */

import type { ChiaNetwork } from './chiaNetwork';
import type { Named } from './crates';
import { escapeHtml as esc } from './htmlEscape';
import { PANEL_BAD, PANEL_GOOD, panelButton, panelChip, panelChips, panelLine } from './machinePanel';
import { noteAge } from './noteAge';
import { coinsOf } from './pay';
import { MOST_FREE, PRICES } from './priceTag';
import type { Came, Sale, TillView } from './salesHere';

export type VatPage = 'vat' | 'price' | 'sales';
const PAGES: readonly [VatPage, string][] = [['vat', '🧬 VAT'], ['price', '🏷️ PRICE'], ['sales', '🧾 SALES']];

/** (Nobody has sales on a computer that they can't be paid on.) */
export const pageChips = (page: VatPage, { net }: TillView): string =>
  panelChips(PAGES.filter(([one]) => net || one !== 'sales').map(([one, name]) => panelChip(name, `page:${one}`, one === page)));

const cameLine = (came: Came | null): string => (came ? panelLine(esc(came.says), came.isBad ? PANEL_BAD : PANEL_GOOD) : '');

/** `people`: the players to pick from who goes free. */
export function pricePageHtml({ net, price, besides, free, isElsewhere }: TillView, people: readonly Named[], came: Came | null): string {
  const isFree = (key: string): boolean => free.some((one) => one.key === key);
  // (Those already on it who are neither here nor friends, too: they can be taken off.)
  const all = [...people, ...free.filter(({ key }) => !people.some((one) => one.key === key))];
  const isFull = free.length >= MOST_FREE;
  return [
    panelLine(`WHAT VISITORS PAY for a clone here${net ? `, in ${net.ticker}` : ''}`),
    panelChips([panelChip('NOTHING', 'price:0', price === 0 && !besides), ...(net ? PRICES.map((one) => panelChip(coinsOf(one, net).split(' ')[0], `price:${one}`, one === price)) : [])]),
    cameLine(came),
    besides ? panelLine(`They pay ${besides}${price > 0 ? ' instead, if they have that' : ''}. No wallet on this computer can take it. NOTHING takes that off.`, PANEL_BAD) : '',
    isElsewhere ? panelLine("It goes into your wallet on another computer. Press the price again to have it in this computer's.", PANEL_BAD) : '',
    price > 0 || besides ? panelLine("They pay once they are here, and this station still gives what their clone is made of. Whoever has no wallet for that can't be cloned here, unless you name them.") : '',
    net?.test && price > 0 ? panelLine("These are the coins of Chia's test network, which are worth nothing. Most players have a wallet for real ones, so they can't pay with it.") : '',
    panelLine('WHO GOES FREE, whatever it costs'),
    all.length > 0 ? panelChips(all.filter(({ key }) => !isFull || isFree(key)).map(({ key, name }) => panelChip(esc(name.toUpperCase()), `free:${key}`, isFree(key)))) : panelLine('Nobody to pick from: friends in your CONTACTS are here, and players who are in this module.'),
    isFull ? panelLine(`No more than ${MOST_FREE} names fit on it. Take one off to put another on.`) : '',
    panelLine('You go free, and so does everybody who may change this module, or starts the game here.'),
  ].join('');
}

/** So many of them are shown. */
export const MOST_SHOWN = 12;

const STANDS: Record<Sale['state'], string> = {
  coming: 'It is on its way.',
  paid: 'Paid.',
  moving: 'Paid, and on its way into your wallet.',
  collected: 'Paid, and in your wallet.',
  returned: 'You gave it back.',
  missing: 'It never came. They pay it with their next clone here.',
  elsewhere: 'It went to your wallet on another computer.',
};

function saleLine({ by, amount, at, state, coin }: Sale, net: ChiaNetwork, now: number): string {
  const color = state === 'paid' || state === 'moving' || state === 'collected' ? PANEL_GOOD : state === 'missing' ? PANEL_BAD : undefined;
  return panelLine(`<b>${esc(by.name)}</b> · ${coinsOf(amount, net)} · ${noteAge(at, now)}<br>${STANDS[state]}`, color)
    + (state === 'paid' || state === 'collected' ? panelChips([panelChip('GIVE IT BACK', `back:${coin}`)]) : '');
}

export function salesPageHtml({ net, sales }: TillView, came: Came | null, now: number): string {
  if (!net) return '';
  const paid = sales.filter(({ state }) => state === 'paid').reduce((sum, { amount }) => sum + amount, 0);
  return [
    sales.length === 0 ? panelLine('Nobody has paid for a clone here yet.') : '',
    paid > 0 ? panelButton(`COLLECT ${coinsOf(paid, net)}`, 'collect') + panelLine('It goes into your wallet. The network takes a little for each sale.') : '',
    cameLine(came),
    ...sales.slice(0, MOST_SHOWN).map((sale) => saleLine(sale, net, now)),
    sales.length > MOST_SHOWN ? panelLine(`${sales.length - MOST_SHOWN} older ones are not shown.`) : '',
  ].join('');
}

// ── What the owner hears of them ─────────────────────────────────────────────

/** These came in. */
export function paidNews(sales: readonly Pick<Sale, 'by' | 'amount'>[], net: ChiaNetwork): string {
  const all = coinsOf(sales.reduce((sum, { amount }) => sum + amount, 0), net);
  return sales.length === 1 ? `${sales[0].by.name} paid ${all} for a clone here.` : `${sales.length} payments for clones here came in: ${all}.`;
}

/** …and these never did. */
export const missingNews = (sales: readonly Pick<Sale, 'by' | 'amount'>[], net: ChiaNetwork): string =>
  sales.map(({ by, amount }) => `${by.name}'s payment of ${coinsOf(amount, net)} for a clone here never came. They pay it with their next one.`).join(' ');
