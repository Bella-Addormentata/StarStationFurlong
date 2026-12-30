/**
 * ⛏️🏚️ An outpost: a module that is parked among the rocks (digSites.ts), with a gate that ferries
 * dock at by themselves.
 *
 * It is no station, and nothing says so of it. It is a ship like any other that flew there and stays,
 * by its own flight record; whoever docked there once has its gate as a stop of a route
 * (helmRoute.ts). So the first thing about it is whether it is there: the timetable takes a ferry to
 * the rocks, and the module may have gone home since. Then nothing docks there, and nobody waits
 * for it either: the ferry digs, and flies on.
 *
 * Pure over a module's doc. Pinned by outpost.test.ts.
 */

import type * as Y from 'yjs';
import { digSite, digStay } from './digSites';
import { digStayOf } from './digStop';
import { ferryTimetableIn } from './ferryDoc';
import type { ShipStay } from './robotDig';
import { flightArrived, flightIn } from './shipDoc';

/** At which of those places a module is at rest, by the location id, or null for anywhere else:
 *  under way, at a station, or by itself in orbit. */
export function siteOfModule(doc: Y.Doc, now = Date.now()): string | null {
  const ferry = ferryTimetableIn({ doc, now, sameStation: (stop, room) => stop.berth?.roomId === room });
  if (ferry === 'unread') return null;
  const rec = ferry ? ferry.flight : flightIn(doc);
  if (!rec) return null;
  const at = rec.status === 'docked' ? rec.locationId : !ferry && flightArrived(rec, now) ? rec.destinationId : undefined;
  return at !== undefined && digSite(at) ? at : null;
}

/** ⛏️ …if it is to stay there: null for a ferry, which goes on by its timetable whatever anybody last
 *  saw. What the station's atlas says of the module (stationAtlas.ts RocksWord), so that no helm takes
 *  a ship to the orbit that it left. Undefined where its route can't be read. */
export function parkedAmongRocks(doc: Y.Doc, now = Date.now()): string | null | undefined {
  const ferry = ferryTimetableIn({ doc, now, sameStation: (stop, room) => stop.berth?.roomId === room });
  return ferry === 'unread' ? undefined : ferry ? null : siteOfModule(doc, now);
}

/** ⛏️ And since when, for the robots that dig there with nobody aboard (robotDigDoc.ts). With
 *  something docked to it, it may have gone along with that, as only a player's game can tell. */
export function outpostStay(doc: Y.Doc, hasDock: boolean, now = Date.now()): ShipStay {
  const ferry = ferryTimetableIn({ doc, now, sameStation: (stop, room) => stop.berth?.roomId === room });
  if (ferry && ferry !== 'unread') return digStayOf(ferry.route, ferry.flight);
  const rec = flightIn(doc);
  const stay = rec && digStay(rec);
  return stay && hasDock && rec.status === 'docked' ? { ...stay, unsure: true } : stay ?? null;
}
