/**
 * 🎒 The SpacePhone's PACK app: the ore and ice that the player carries (orePack.ts), a
 * crate to put down beside them, and the crates in this room (crates.ts): whose they are,
 * what is in them and who can open them. One that was put away with something in it, as the
 * room was given another set of furniture, comes out again from here. ✋ And it is where
 * who has no keyboard starts to pick something up, and 🛒 where everybody gets a pallet jack
 * (armsUI.ts).
 *
 * Shown by showLive (machinePanel.ts), like a machine's panel; by keyboard: phoneKeys.ts.
 * What it says is pinned by packApp.test.ts.
 */

import { JACK } from './arms';
import type { Held } from './arms';
import { withThem } from './armsBar';
import { cargoList } from './cargo';
import { CRATE_LIMIT, MAX_CRATES } from './crates';
import type { Crate } from './crates';
import { crates, subscribeCrates } from './cratesDoc';
import { mayPutOut, newCrate, putOutAgain } from './cratesHere';
import type { FindSpot, NotOut } from './cratesHere';
import { crateTitle, opensLine, owesLine } from './cratePanel';
import { whereToDig } from './digSites';
import { escapeHtml as esc } from './htmlEscape';
import { getIdentityPub } from './keypair';
import { PANEL_BAD, panelBar, panelButton, panelLine, panelTitle, showLive } from './machinePanel';
import { ORES, oreTotal } from './ore';
import type { OreCount } from './ore';
import { PACK_LIMIT, inArms, readPack, subscribePack } from './orePack';
import { wireButtonKeys } from './phoneKeys';

export interface PackPage {
  pack: OreCount;
  /** What the player has in their arms, or a pallet jack that they have by the handle. */
  arms: Held | null;
  /** All the crates of this room. */
  crates: readonly Crate[];
  /** The player's key. */
  me: string;
  /** May the player put out one that was put away? */
  mayPutOut(crate: Crate): boolean;
  /** Why nothing came of the last button, if so. */
  refused: string;
}

/** Why no crate was put out. */
export const outRefusal = (why: NotOut): string => ({
  coming: 'This room is still coming in: try again in a moment.',
  bare: 'Nobody has furnished this module yet. Its owner has to come here first.',
  many: `There are ${MAX_CRATES} crates in this room already.`,
  'no floor': 'There is no free floor for a crate here.',
}[why]);

function crateCard(crate: Crate, { me, mayPutOut: may }: PackPage): string {
  const { id, label, ore, stands } = crate;
  const held = oreTotal(ore);
  return `<div style="padding:9px 10px; border:1px solid rgba(212,168,75,0.35); border-radius:6px; background:rgba(212,168,75,0.07); display:flex; flex-direction:column; gap:5px;">${[
    panelLine(`<b>${esc(crateTitle(label, me))}</b> · ${held} / ${CRATE_LIMIT}`, 'color:#f0c060;'),
    panelLine(held > 0 ? `${cargoList(ore)}.` : 'It is empty.', 'color:#e0e2ee;'),
    owesLine(crate),
    stands ? panelLine(esc(opensLine(label, me))) : panelLine(`It was put away${held > 0 ? ', with what is in it' : ''}.`, PANEL_BAD),
    may(crate) ? panelButton('PUT IT OUT', `out:${id}`) : '',
  ].join('')}</div>`;
}

/** What they have with them beside their pack, and what they can do about it from here. */
function armsPart(arms: Held | null): string {
  const lift = panelButton('🛒 LIFT SOMETHING', 'pick');
  if (!arms) return panelButton('✋ PICK SOMETHING UP', 'pick') + panelButton('🛒 GET A PALLET JACK', 'jack') + panelLine('A pallet jack moves full crates and big furniture, through doors and aboard ships too.');
  return panelLine(withThem(arms), 'color:#e0e2ee;') + (arms.kind === JACK && !arms.load ? lift : '');
}

export function packPageHtml(page: PackPage): string {
  const { pack, arms, refused } = page;
  const held = oreTotal(pack);
  // (An empty one that was put away is of no interest to anybody.)
  const here = page.crates.filter((crate) => crate.stands || page.mayPutOut(crate));
  return `<div style="display:flex; flex-direction:column; gap:10px; padding:12px 14px 16px; font-family:monospace; color:#d4a84b;">${[
    panelBar('YOUR PACK', `${held} / ${PACK_LIMIT}`, held / PACK_LIMIT, '#2fe6a0'),
    ...ORES.filter(({ kind }) => pack[kind] > 0).map(({ kind, name, css }) => panelLine(`◆ ${pack[kind]} ${name}`, `color:${css};`)),
    held > 0 ? '' : panelLine(`It is empty. Ore is dug ${whereToDig()}.`),
    armsPart(arms),
    panelButton('📦 PUT A CRATE DOWN HERE', 'new'),
    refused ? panelLine(refused, PANEL_BAD) : panelLine(`A crate holds ${CRATE_LIMIT} units of ore, ice and building materials. Fill it for yourself or for a friend: you say who can open it.`),
    here.length > 0 ? panelTitle(`CRATES IN THIS ROOM · ${here.length}`) : '',
    ...here.map((crate) => crateCard(crate, page)),
  ].join('')}</div>`;
}

export interface PackAppDeps {
  /** A free spot near the player (spawnSpot.ts). */
  find: FindSpot;
  /** May the player edit the room? */
  editsRoom(): boolean;
  /** A crate stands there now: put the phone away, and say this. */
  done(text: string): void;
  /** Put the phone away, and have the player pick out what to pick up, or to lift… */
  pick(): void;
  /** 🛒 …or get a pallet jack. */
  jack(): void;
}

let show: (() => void) | null = null;
let deps: PackAppDeps;
let refused = '';

/** Show it in `host`, the phone's PACK view. */
export function renderPackApp(host: HTMLElement, by: PackAppDeps): void {
  deps = by;
  refused = '';
  if (show) {
    show();
    return;
  }
  wireButtonKeys(host);
  show = showLive(host, {
    html: () => packPageHtml({ pack: readPack(), arms: inArms(), crates: crates(), me: getIdentityPub(), mayPutOut: (crate) => mayPutOut(crate, deps.editsRoom()), refused }),
    press(what) {
      if (what === 'pick') return deps.pick();
      if (what === 'jack') return deps.jack();
      const again = what.startsWith('out:') ? what.slice(4) : null;
      const put = again ? putOutAgain(again, deps.find) : newCrate(deps.find);
      refused = typeof put === 'string' ? outRefusal(put) : '';
      if (typeof put !== 'string') deps.done(again ? '📦 The crate is out again.' : '📦 Your crate is down. Walk up to it to put something in, and to say who else can open it.');
    },
  });
  // (Kept up while it is on screen. As it opens it is drawn anyway.)
  const keepUp = (): void => { if (host.classList.contains('active')) show!(); };
  subscribePack(keepUp);
  subscribeCrates(keepUp);
}
