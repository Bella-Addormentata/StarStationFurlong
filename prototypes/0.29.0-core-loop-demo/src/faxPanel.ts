/**
 * 📠 What there is to say of faxes (faxHere.ts): on TYPE, where one is sent and taken, on the PACK page of the phone, and as news.
 *
 * Pure: strings in, strings out. Pinned by faxes.test.ts.
 */

import { cargoList, type Cargo } from './cargo';
import type { Crate, CrateLabel } from './crates';
import type { FaxLine, FaxNews, sendFax } from './faxHere';
import { escapeHtml as esc } from './htmlEscape';
import { panelButton, panelLine, panelTitle } from './machinePanel';
import { agoWords } from './marketList';
import { listed, oreTotal } from './ore';

export const NO_NUMBERS = 'NO FAX NUMBERS YET. THIS COMPUTER KEEPS THAT OF EACH ROOM WITH A PRINTER ON A DESK THAT YOU VISIT.';

/** On TYPE: how it stands with the line to that room. */
export function lineWords(line: FaxLine | null, name: string): string {
  const there = name.toUpperCase();
  switch (line) {
    case null: return 'PICK WHERE IT COMES OUT.';
    case 'calling': return `CALLING ${there}…`;
    case 'no way': return `THIS COMPUTER KNOWS NO WAY TO ${there} ANY MORE. VISIT IT AGAIN.`;
    case 'no answer': return `NOBODY ANSWERS AT ${there}. IT GOES ON CALLING.`;
    case 'no printer': return `THERE IS NO PRINTER ON A DESK AT ${there} NOW.`;
    case 'full': return `THE TRAY AT ${there} IS FULL. SOMEBODY HAS TO TAKE SOME OUT.`;
    case 'ready': return `THE LINE TO ${there} IS UP. IT COMES OUT OF THE PRINTER THERE.`;
  }
}
/** …and what became of the one that they sent. */
export function sentWords(out: Awaited<ReturnType<typeof sendFax>>, name: string): string {
  if (out === 'sent') return `IT CAME OUT OF THE PRINTER AT ${name.toUpperCase()}`;
  if (out === 'later') return 'IT HASN’T GOT THROUGH YET. THIS COMPUTER TRIES AGAIN BY ITSELF';
  if (out === 'other') return 'YOU PICKED ANOTHER ROOM MEANWHILE, SO NOTHING WAS SENT';
  return out === 'no paper' ? 'YOUR PACK HAS NO PAPER OR INK FOR IT ANY MORE' : lineWords(out, name).replace(/\.$/, '');
}

const from = (fax: Crate, me: string): string => (fax.label.by.key === me ? 'you' : fax.label.by.name);
/** "1 letter, from Ann", said for one that lies in a printer. */
export const faxWords = (fax: Crate, me: string): string => `${cargoList(fax.ore)}, from ${from(fax, me)}`;

/** On the PACK page: what lies in the printers of this room. */
export const faxesPart = (faxes: readonly Crate[], me: string, now = Date.now()): string => (faxes.length === 0 ? '' : [
  panelTitle('📠 IN THE PRINTER HERE'),
  ...faxes.map((fax) => `<div style="display:flex; gap:10px; align-items:center; justify-content:space-between;"><div>${panelLine(`${esc(faxWords(fax, me))} · ${agoWords(fax.label.at, now).toLowerCase()}`)}</div>${panelButton('TAKE IT', `fetch:${fax.id}`)}</div>`),
].join(''));

/** As one is taken out. */
export function faxTaken({ took, rest }: { took: Cargo; rest: Cargo }, { by }: Pick<CrateLabel, 'by'>, mine: boolean): string {
  if (oreTotal(took) === 0) return oreTotal(rest) > 0 ? '📠 Your pack is full, so the fax stays in the printer.' : 'Somebody else has taken it already.';
  const stays = oreTotal(rest) > 0 ? ' Your pack is full now, and the rest stays in the printer.' : '';
  return `📠 You have ${cargoList(took)} in your pack, from ${mine ? 'yourself' : by.name}.${stays}`;
}

/** What the player is told. */
export function faxNews(one: FaxNews): string {
  if ('sent' in one) return `📠 Your fax got through to ${one.sent} after all.`;
  if ('lost' in one) return `📠 Your fax never got through to ${one.lost}, and it is lost.`;
  const who = [...new Set(one.got.map(({ label }) => label.by.name))];
  return one.got.length === 1 ? `📠 A fax from ${who[0]} is in the printer here: ${cargoList(one.got[0].ore)}. Take it on the PACK page of your phone, or at the desk.`
    : `📠 ${one.got.length} faxes are in the printer here, from ${who.length > 4 ? `${who.slice(0, 3).join(', ')} and ${who.length - 3} more` : listed(who)}. Take them on the PACK page of your phone, or at the desk.`;
}
