/**
 * 🪢 The hoses that players in space suits fitted to this module (hoseOutside.ts), as they are seen inside: on the wall computer, below its water. Whoever
 * is in here can see what comes and goes, and shut one without a suit. All else is done outside, by hand. And it says which module next door has none
 * yet (pipes.ts).
 *
 * Pinned by hosesInside.test.ts.
 */

import { carriesInfo, endOn, pumped, type Carries, type Piped } from './hoseLine';
import { hosesHere, mayHandle, setHose, type HoseRoom, type NotHosed } from './hosesHere';
import { hoseModules, isJoined, isOnBoth, spotsAt } from './hoseSpots';
import { buildDoc, buildRoomId } from './moduleBuildDoc';
import { listed } from './ore';
import { unpiped } from './pipes';
import { esc, panelRow } from './powerPanel';
import { ownValue, readAtlas } from './stationAtlas';

export interface HoseInside {
  id: string;
  /** The module at its other end, by its name. */
  far: string;
  carries: Carries;
  /** Which way it goes, or null while it is shut. `both`: the two modules have it together. */
  way: 'in' | 'out' | 'both' | null;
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
      id: hose.id, far: ownValue(readAtlas(), far)?.name || 'another module', carries: hose.carries, way: hose.to === null ? null : pumped(hose.carries, isJoined(room, far)).length === 0 ? 'both' : hose.to === own ? 'in' : 'out',
      isOn: isOnBoth(hose, spot), mayShut: mayHandle(hose, [here(edits)]),
    };
  });
}
/** Shut it. (The module at its other end hears of it as soon as somebody has both on the line: hoseFlow.ts.) */
export const shutInside = (id: string, edits: () => boolean): Promise<NotHosed | null> => setHose({ id }, { to: null }, [here(edits)]);

/** The modules next door that no hose goes to yet, and what there is none for: not even one that is shut. */
export interface NoHose { far: string; lacks: readonly Piped[] }
export function noHoses(): NoHose[] {
  const atlas = readAtlas();
  return unpiped(atlas, buildRoomId()).flatMap(({ room, lacks, shut }) => {
    const none = lacks.filter((kind) => !shut.includes(kind));
    return none.length > 0 ? [{ far: ownValue(atlas, room)?.name || 'the module next door', lacks: none }] : [];
  });
}

const first = (text: string): string => text.replace(/^./, (c) => c.toUpperCase());

/** …in words, for the wall computer. Its buttons are `data-ice`, as those for the water, with the name of the hose. */
export function hosesSectionHtml(all: readonly HoseInside[], none: readonly NoHose[] = []): string {
  if (all.length + none.length === 0) return '';
  const says = ({ far, carries, way, isOn }: HoseInside): string => {
    const { icon, name } = carriesInfo(carries);
    const to = esc(far);
    if (!isOn) return `${icon} The one to ${to} hangs loose: that module isn’t near.`;
    if (way === null) return `${icon} The one to ${to} is shut: its red wheel is outside.`;
    if (way === 'both') return `${icon} The one to ${to} is open: ${name} ${carries === 'all' ? 'are' : 'is'} for both.`;
    const s = carries === 'all' ? '' : 's';
    return `${icon} ${first(name)} ${way === 'out' ? `go${s && 'es'} out to` : `come${s} in from`} ${to}.`;
  };
  const lacking = ({ far, lacks }: NoHose): string => `⚠️ No hose goes to ${esc(far)} ${lacks.length < 3 ? `for ${listed(lacks.map((kind) => carriesInfo(kind).name))}` : 'yet'}: fit one outside, in a space suit.`;
  const button = ({ id, far }: HoseInside): string => `<button type="button" data-ice="${esc(id)}" style="margin:4px 6px 6px 0; border-radius:6px; border:1px solid rgba(212,168,75,0.45); background:rgba(212,168,75,0.08); color:#f0c060; font-family:inherit; font-size:10px; font-weight:800; padding:5px 9px; cursor:pointer;">SHUT THE HOSE TO ${esc(far.toUpperCase())}</button>`;
  return panelRow('HOSES', [...all.map(says), ...none.map(lacking)].join(' ')) + all.filter(({ way, mayShut }) => way !== null && mayShut).map(button).join('');
}
