/**
 * 🗄️ A drawer under a bunk bed in words (drawersHere.ts): what its panel says (drawerUI.ts),
 * what is written on its front (drawerBuild.ts), and what its owner is told of it.
 *
 * Pure: strings in, HTML out. Pinned by drawers.test.ts.
 */

import { cargoList } from './cargo';
import { CRATE_LIMIT } from './crates';
import type { Crate, CrateLabel } from './crates';
import { fullBar, insideLines, movingPart, opensLine } from './cratePanel';
import type { MovingState } from './cratePanel';
import type { DrawerNews } from './drawersHere';
import { escapeHtml as esc } from './htmlEscape';
import { PANEL_BAD, PANEL_GOOD, panelButton, panelLine, panelTitle } from './machinePanel';
import { oreTotal } from './ore';

/** What is written on its front: whose it is. */
export const frontWords = (drawer: Pick<Crate, 'label'> | undefined): string => drawer?.label.by.name.toUpperCase() ?? 'FREE';

export const drawerTitle = ({ by }: CrateLabel, me: string): string => (by.key === me ? 'YOUR DRAWER' : `${by.name.toUpperCase()}’S DRAWER`);

/** At somebody's drawer, their own or another player's. */
export interface DrawerState extends MovingState {
  /** May they have it be nobody's again? */
  free: boolean;
}

export function drawerPanelHtml(state: DrawerState): string {
  const { crate: { label, ore }, me, free } = state;
  const mine = label.by.key === me;
  return [
    panelTitle(`🗄️ ${esc(drawerTitle(label, me))}`),
    mine ? panelLine('Only you can open it. Others can put something in for you.', PANEL_GOOD) : panelLine(esc(opensLine(label, me))),
    fullBar(ore),
    // (It is shut for anybody else.)
    mine ? insideLines(ore) : '',
    movingPart(state),
    !free ? '' : mine ? panelButton('GIVE THE DRAWER UP', 'free')
      : panelLine(`You can edit this room, so you can free it for somebody else.${oreTotal(ore) > 0 ? ` What is in it stays ${esc(label.by.name)}’s.` : ''}`) + panelButton('FREE THIS DRAWER', 'free'),
  ].join('');
}

/** At one that nobody has. `own`: the player's own in this room, under a bed or put away, if
 *  they ever had one. */
export function freeDrawerHtml({ own, refused }: { own: Crate | undefined; refused: string }): string {
  const held = own && oreTotal(own.ore) > 0 ? `, with ${cargoList(own.ore)} in it` : '';
  return [
    panelTitle('🗄️ A FREE DRAWER'),
    panelLine(own?.stands ? `Nobody has this one. Yours can move here${held}: there is one for each player in a room.`
      : held ? `Nobody has this one. Yours was put away${held}. It can be here from now on.`
        : `Nobody has this one. Make it yours, and only you can open it. It holds ${CRATE_LIMIT} units of ore and ice.`),
    refused ? panelLine(refused, PANEL_BAD) : '',
    panelButton(own?.stands ? 'MOVE YOUR DRAWER HERE' : 'MAKE IT YOURS', 'claim'),
  ].join('');
}

/** What whoever takes a bed away is told of these drawers of other players under it. */
export const putAwayWords = (drawers: readonly Crate[]): string =>
  drawers.map(({ label, ore }) => ` ${label.by.name}'s drawer under it was put away, with ${cargoList(ore)} in it.`).join('');

/** What a player is told of their drawer in this room. */
export const drawerNews = (news: DrawerNews): string => ('more' in news
  ? `🗄️ Something was put into your drawer here: ${cargoList(news.more)}.`
  : `🗄️ Your drawer here was put away, with ${cargoList(news.away)} in it. Claim another one under a bunk bed, or take that out on the PACK page of your phone.`);
