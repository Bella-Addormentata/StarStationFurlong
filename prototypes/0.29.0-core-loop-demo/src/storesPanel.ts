/**
 * 🚀 What a crate's panel (cratePanel.ts) says of the stores of a company (companyStores.ts): whose the crate
 * is and what the player may take out of it, what others did with it, and, at one of the player's own, which
 * company they can make it over to.
 *
 * Pure: strings in, HTML out. Pinned by storesPanel.test.ts.
 */

import { cargoList } from './cargo';
import type { Allowance } from './companyStores';
import type { Named } from './crates';
import { escapeHtml as esc } from './htmlEscape';
import { PANEL_BAD, PANEL_GOOD, panelChip, panelChips, panelLine } from './machinePanel';
import { noteAge } from './noteAge';
import type { Line } from './warehouse';

/** What there is to know of that. */
export interface StoresState {
  /** The companies that the player can give this one to, if it is theirs, and which of them they are asked about
   *  once more; '' for none. */
  companies: readonly { id: string; name: string }[];
  sure: string;
  /** What was done with this one last, if it is a company's, the newest first. */
  log: readonly (Line & { by: Named })[];
  now: number;
}

const units = (n: number): string => `${n} ${n === 1 ? 'unit' : 'units'}`;

/** Who may open it, to anybody. */
export const companyOpens = (name: string): string => `It belongs to the company ${name}. Its managers can open it, and whoever they let.`;

/** …and to the player at it, who may take this much out. */
export function allowedLines(name: string, { day, left }: Allowance): string {
  if (day === Infinity) return panelLine(esc(`It belongs to the company ${name}, and you manage that: you can open it, and carry it.`), PANEL_GOOD);
  if (day === 0) return panelLine(esc(`${companyOpens(name)} You can put something in.`));
  return panelLine(esc(`It belongs to the company ${name}. ${left > 0
    ? `You can take ${left === day ? units(day) : `${left} more of ${units(day)}`} out of its crates today.`
    : `You have taken the ${units(day)} out of its crates that you can in a day. What you took counts for 24 hours.`}`), left > 0 ? PANEL_GOOD : PANEL_BAD);
}

/** What somebody did with a crate, `crate` being what that is called, as a rack's log says it, too (rackPanel.ts). */
export function didWords({ did, what, by }: Pick<Line, 'did' | 'what'> & { by: Named }, me: string, crate: string): string {
  const ore = cargoList(what);
  const inIt = ore ? `, with ${ore} in it` : ', empty';
  return `${by.key === me ? 'You' : by.name} ${{ in: `put ${ore} in ${crate}`, out: `took ${ore} out of ${crate}`, put: `put ${crate} in${inIt}`, took: `took ${crate} out${inIt}` }[did]}`;
}

/** The same, where nobody has to be told which crate, and it stands in no rack. */
export function storesWords({ did, what, by }: Pick<Line, 'did' | 'what'> & { by: Named }, me: string): string {
  const [who, ore] = [by.key === me ? 'You' : by.name, cargoList(what)];
  return `${who} ${{ in: `put ${ore} in`, out: `took ${ore} out`, put: `set it down${ore ? ` with ${ore} in it` : ''}`, took: `took it along${ore ? `, with ${ore} in it` : ''}` }[did]}`;
}
export const storesLines = (log: StoresState['log'], me: string, now: number): string =>
  log.map((line) => panelLine(`<b style="color:#F0C060;">${noteAge(line.at, now)}</b> · ${esc(storesWords(line, me))}`)).join('');

/** To its owner: make it a company's. */
export function givingPart({ companies, sure }: Pick<StoresState, 'companies' | 'sure'>): string {
  if (companies.length === 0) return '';
  const asked = companies.find(({ id }) => id === sure);
  if (asked) {
    return panelLine(esc(`Give this crate to ${asked.name}, with all that is in it? You can’t take that back. Its managers say who takes something out from then on.`), PANEL_BAD)
      + panelChips([panelChip('⚠ GIVE IT AWAY', `company:sure:${asked.id}`), panelChip('KEEP IT', 'company:')]);
  }
  return panelLine('MAKE IT A COMPANY’S, with all that is in it?') + panelChips(companies.map(({ id, name }) => panelChip(`🚀 ${esc(name.toUpperCase())}`, `company:ask:${id}`)));
}
