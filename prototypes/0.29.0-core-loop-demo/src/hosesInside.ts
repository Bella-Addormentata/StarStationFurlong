/**
 * 🪢 The hoses that players in space suits fitted to this module (hoseOutside.ts), as they are seen inside: on the wall computer, below its water. Whoever
 * is in here can see what comes and goes, and shut one without a suit. All else is done outside, by hand.
 *
 * Pinned by hosesInside.test.ts.
 */

import { carriesInfo, endOn, type Carries } from './hoseLine';
import { hosesHere, mayHandle, setHose, type HoseRoom, type NotHosed } from './hosesHere';
import { hoseModules, isOnBoth, spotsAt } from './hoseSpots';
import { buildDoc, buildRoomId } from './moduleBuildDoc';
import { esc, panelRow } from './powerPanel';
import { ownValue, readAtlas } from './stationAtlas';

export interface HoseInside {
  id: string;
  /** The module at its other end, by its name. */
  far: string;
  carries: Carries;
  /** Which way it goes, or null while it is shut. */
  way: 'in' | 'out' | null;
  /** Is that other end where it belongs? */
  isOn: boolean;
  mayShut: boolean;
}

const here = (edits: () => boolean): HoseRoom => ({ room: buildRoomId(), doc: buildDoc(), edits });

export function hosesInside(edits: () => boolean): HoseInside[] {
  const [room, all] = [buildRoomId(), hosesHere()];
  if (all.length === 0) return [];
  const spot = spotsAt(hoseModules(room));
  return all.map((hose) => {
    const own = endOn(hose, room)!;
    const far = hose.ends[own === 0 ? 1 : 0].room;
    return {
      id: hose.id, far: ownValue(readAtlas(), far)?.name || 'another module', carries: hose.carries, way: hose.to === null ? null : hose.to === own ? 'in' : 'out',
      isOn: isOnBoth(hose, spot), mayShut: mayHandle(hose, [here(edits)]),
    };
  });
}
/** Shut it. (The module at its other end hears of it as soon as somebody has both on the line: hoseFlow.ts.) */
export const shutInside = (id: string, edits: () => boolean): Promise<NotHosed | null> => setHose({ id }, { to: null }, [here(edits)]);

/** …in words, for the wall computer. Its buttons are `data-ice`, as those for the water, with the name of the hose. */
export function hosesSectionHtml(all: readonly HoseInside[]): string {
  if (all.length === 0) return '';
  const says = ({ far, carries, way, isOn }: HoseInside): string => {
    const { icon, name } = carriesInfo(carries);
    if (!isOn) return `${icon} The one to ${esc(far)} hangs loose: that module isn’t near.`;
    return way === null ? `${icon} The one to ${esc(far)} is shut.` : way === 'out' ? `${icon} ${name.replace(/^./, (c) => c.toUpperCase())} goes out to ${esc(far)}.` : `${icon} ${name.replace(/^./, (c) => c.toUpperCase())} comes in from ${esc(far)}.`;
  };
  const button = ({ id, far }: HoseInside): string => `<button type="button" data-ice="${esc(id)}" style="margin:4px 6px 6px 0; border-radius:6px; border:1px solid rgba(212,168,75,0.45); background:rgba(212,168,75,0.08); color:#f0c060; font-family:inherit; font-size:10px; font-weight:800; padding:5px 9px; cursor:pointer;">SHUT THE HOSE TO ${esc(far.toUpperCase())}</button>`;
  return panelRow('HOSES', all.map(says).join(' ')) + all.filter(({ way, mayShut }) => way !== null && mayShut).map(button).join('');
}
