/**
 * 🧭 The travel plan of the SpacePhone: the ways to a module that the player has a pass to, from
 * the day on that a clone takes anything (cloneCost.ts). A pasted invite opens it, and so do ENTER
 * in MY ROOMS and BEAM INTO at the station plan, which all beamed them over before.
 *
 * Dorkmo (2026-12-26): "perhaps an invite could become a plan navigation route, and if there is a
 * vat on board they can see a green button to clone there if the vat has enough resources", and "if
 * there are passenger ferriers available we could show that on the plan".
 *
 * What it knows of the module is what the module says itself (travelHere.ts reads it), so it fills
 * in as that answers. CLONE THERE is a beam like any other: main.ts asks once more as it is pressed.
 *
 * Pure: the rules and the words. Pinned by travelPlan.test.ts.
 */

import { amounts, clonesLack, takesOf } from './cloneCost';
import { askingWords, feeWords, isReady, type VatAnswer } from './cloneTrip';
import type { FerryRide } from './ferryRide';
import { formatRouteSpan } from './helmRoute';
import { upper } from './ore';
import type { Fee } from './purchases';
import { speakClock, speakLeft } from './shipPilot';

/** How a ship gets there, or why it doesn't. */
export type ShipWay =
  /** From the station that the player is at. `gate`: the one that it can dock at, if that has a
   *  number. `asks`: it takes ships by permission only. */
  | { kind: 'hop'; fuel: number; waitMs: number; flightMs: number; gate?: number; asks: boolean; planned: boolean }
  /** That station goes round another planet than the player's. */
  | { kind: 'planet' }
  /** …or is on its way to one. */
  | { kind: 'moving' }
  /** One of the two moves before a ship could be there. */
  | { kind: 'no window' }
  /** No gate there that a ship of theirs could dock at: none at all, or closed to them. */
  | { kind: 'no gate' | 'closed' }
  /** The module is a ship itself. */
  | { kind: 'ship' }
  /** Nothing says where it is. */
  | { kind: 'unknown' }
  /** The player is at no station, but on their way somewhere. */
  | { kind: 'no start' };

/** A trip with a ferry, and what is known of the gate that one gets on at. */
export interface RideFacts extends FerryRide {
  /** The module of that gate, where the player isn't in it. */
  module?: string;
  /** Does it stop there for whoever waits? Its gate must have AUTO-DOCK for that and let it in, and
   *  know it from an earlier dock (gateKeeper.ts). Undefined: not known here. */
  stops?: 'yes' | 'no' | 'not yet';
}

export interface TravelFacts {
  /** The module's name, '' for one that isn't known. */
  name: string;
  /** Where it is, as far as it said. */
  station: { name: string; planet: string } | null;
  /** The player is in it; or in a module of the same station; or it is a ship docked there. */
  near: 'here' | 'joined' | 'docked' | null;
  /** Has it answered since the plan was opened? */
  reach: 'asking' | 'answered' | 'silent';
  /** This game has a copy of it, which may be from before that. */
  isKnown: boolean;
  rides: readonly RideFacts[];
  ship: ShipWay;
  vat: VatAnswer;
  /** It is one of the official station's modules, whose vats are free. */
  isOfficial: boolean;
  /** What the player carries stays here, in words (cloneTrip.ts staysHere). */
  stays: string;
}

export interface RideView {
  ferry: string;
  /** When it leaves and arrives. */
  times: string;
  /** Where to get on. */
  gate: string;
  /** It would fly past. */
  isPast: boolean;
}

export interface TravelView {
  name: string;
  where: string;
  /** What holds for all of it, or ''. */
  note: string;
  /** Each part is left out where it has nothing to say. */
  ferries: { rides: RideView[]; none: string } | null;
  ship: { text: string; button: 'none' | 'plan' | 'planned' } | null;
  /** 🚕 Somebody else with a ship could take them there. */
  taxi: string | null;
  /** 🏷️ `fee`: what the button pays for it. */
  clone: { text: string; button: 'none' | 'off' | 'on'; fee?: Fee } | null;
}

const gateWords = (gate: number | undefined): string => (gate === undefined ? 'its gate' : `gate ${gate}`);

function rideView(ride: RideFacts, now: number): RideView {
  const { leavesAt, arrivesAt, docked, waits, stops, module, via } = ride;
  const at = `${gateWords(ride.from.gate)}${module ? ` of ${module}` : ''}`;
  const to = `${ride.to.gate === undefined ? '' : `, gate ${ride.to.gate}`}${via > 0 ? `, after ${via} other stop${via === 1 ? '' : 's'}` : ''}`;
  const isPast = !docked && (stops === 'no' || stops === 'not yet');
  return {
    ferry: ride.ferry,
    times: leavesAt === null || arrivesAt === null ? 'It is held up, so nobody can tell when it leaves.'
      : `Leaves at ${speakClock(leavesAt)}, ${speakLeft(leavesAt - now)}. Arrives at ${speakClock(arrivesAt)}${to}.`,
    gate: docked ? `It is at ${at} now${waits ? ', and leaves once somebody is aboard' : ''}.`
      : isPast ? `It flies past ${at} unless somebody is aboard, as that gate ${stops === 'no' ? 'has no AUTO-DOCK' : "doesn't know it yet"}.`
        : stops ? `Wait at ${at}: it stops there for you.`
          : `It stops at ${at} if somebody is aboard, or if that gate has AUTO-DOCK.`,
    isPast,
  };
}

function shipView(ship: ShipWay, f: TravelFacts): TravelView['ship'] {
  const says = (text: string): TravelView['ship'] => ({ text, button: 'none' });
  switch (ship.kind) {
    case 'hop': {
      const wait = ship.waitMs > 1000 ? ` The next launch window opens ${speakLeft(ship.waitMs)}.` : '';
      const dock = ship.asks ? ` It docks ships by permission, so ask at ${gateWords(ship.gate)}.` : ship.gate === undefined ? '' : ` It docks at gate ${ship.gate}.`;
      return {
        text: ship.planned ? `The route is in PLANS on your phone. LOAD INTO HELM there flies it, at the helm of your ship.${dock}`
          : `${ship.fuel} fuel and ${formatRouteSpan(ship.flightMs)} in flight.${wait}${dock}`,
        button: ship.planned ? 'planned' : 'plan',
      };
    }
    case 'planet':
      return says(`${f.station?.name || 'It'} is around ${f.station?.planet || 'another planet'}, and ships and ferries stay around one planet.${isReady(f.vat) ? '' : ' One of the two stations has to move first.'}`);
    case 'moving':
      return says(`${f.station?.name || 'It'} is on its way to another planet. No ship docks there until it has arrived.`);
    case 'no window':
      return says('No ship can fly there now, as one of the two stations is about to move. Look again later.');
    case 'no gate':
      return says('No ship can dock there: this module has no gate.');
    case 'closed':
      return says('No ship of yours can dock there: its gates are closed.');
    case 'ship':
      return says('It is a ship. It can dock at the station you are in, and then you walk aboard.');
    case 'no start':
      return says('A route starts at a station. Look again once you are at one.');
    default:
      return says('Nothing says which station it is part of, so there is no route to it.');
  }
}

/** What it says beside CLONE THERE. */
function cloneView(f: TravelFacts): TravelView['clone'] {
  const { vat } = f;
  const on = (text: string, fee?: Fee): TravelView['clone'] => ({ text: [text + feeWords(fee), f.stays].filter(Boolean).join(' '), button: 'on', ...(fee && { fee }) });
  const off = (text: string): TravelView['clone'] => ({ text, button: 'off' });
  if (f.isOfficial) return on('Free, like every clone vat of that station.');
  if (vat === 'asking') return off(askingWords(f.name));
  if (vat === 'silent' || vat.terms === 'unheard') return off('It has to say first whether its clone vat is ready.');
  if (vat.terms === 'no vat') return { text: 'There is no clone vat there, so nobody can beam over.', button: 'none' };
  if (vat.terms === 'free') return on('Free, as you were there just now.');
  if (vat.terms !== 'paid') return off(`The clone vat there needs ${amounts(clonesLack(vat.stores))} for a clone.`);
  if (vat.unpayable !== undefined) return off(`A clone there costs ${vat.unpayable}, which no wallet on this computer can pay.`);
  return on(vat.stores.full > 0 ? 'The clone vat there stands full, so your clone takes nothing else.' : `Their station gives ${amounts(takesOf(vat.stores))} for your clone.`, vat.fee);
}

export function travelView(f: TravelFacts, now: number): TravelView {
  const name = f.name || 'A module without a name';
  const where = !f.station ? '' : `${f.station.name && f.station.name !== f.name ? `${f.station.name}, around` : 'Around'} ${f.station.planet}`;
  if (f.near === 'here') return { name, where, note: 'You are in this module.', ferries: null, ship: null, taxi: null, clone: null };
  const clone = cloneView(f);
  if (f.near) {
    const note = f.near === 'docked' ? 'It is docked at this station, so you can walk aboard.' : 'It is part of the station that you are in: the doors take you there.';
    return { name, where, note, ferries: null, ship: null, taxi: null, clone };
  }
  const rides = f.rides.map((ride) => rideView(ride, now));
  const who = upper(f.name || 'the module');
  const isSilent = f.reach === 'silent';
  if (!f.isKnown) {
    return {
      name,
      where,
      note: isSilent ? `${who} doesn't answer. A computer that has it must be on, and then the plan fills in.`
        : `Asking ${f.name || 'the module'}. That can take half a minute.`,
      ferries: rides.length > 0 ? { rides, none: '' } : null,
      ship: null,
      taxi: null,
      clone: f.isOfficial || !isSilent ? clone : null,
    };
  }
  // (No ferry goes there either then, and nothing has to say so twice.)
  const isNowhere = ['planet', 'moving', 'ship', 'no start'].includes(f.ship.kind);
  return {
    name,
    where,
    note: isSilent ? `${who} doesn't answer now. This is what it said last.` : '',
    ferries: rides.length === 0 && isNowhere ? null : { rides, none: rides.length > 0 ? '' : 'No passenger ferry goes there from this station.' },
    ship: shipView(f.ship, f),
    taxi: f.ship.kind === 'hop' ? 'Players who fly a ship of their own can come for you and take you there.' : null,
    clone,
  };
}
