/**
 * 🚕 RIDES in the SpacePhone's PLANS app: what it says, and which buttons it has. For whoever wants to be flown
 * somewhere: where to, who offers to come for them, and who does. For whoever drives others in a ship of their own:
 * who asks for a ride around here, and what the two flights would take.
 *
 * What the names in it are, other players wrote.
 *
 * Pure: the words and the HTML. Pinned by ridesPage.test.ts. (ridesApp.ts shows it, and does what the buttons say.)
 */

import { escapeHtml as esc } from './htmlEscape';
import { refuelsTo } from './iceFuel';
import { PANEL_BAD, PANEL_GOOD, panelButton, panelChip, panelChips, panelLine, panelTitle } from './machinePanel';
import { listingKey } from './market';
import { span } from './marketList';
import { MOST_FARE, flightFrom, isSameFare, type Fare, type Lift, type Ride, type Stop } from './marketRides';
import { ORES, oreInfo, upper } from './ore';
import type { RideNews } from './ridesHere';
import { hasFuel, minsThere, type Way, type Whereabouts } from './rideWays';
import { speakClock } from './shipPilot';
import type { HopPlan } from './stationDirectory';
import { planetById } from './stations';

/** Whoever wants to go somewhere. */
export interface Wants {
  /** The station that they are at, or null while they are on their way. */
  from: Stop | null;
  /** …where a ship can dock that comes for them. */
  hasGate: boolean;
  /** Where they can go, and what they chose of that. */
  stops: readonly Stop[];
  to: Stop | null;
  /** Only friends are to come. */
  friends: boolean;
  /** What they asked for; the offer that they picked, as far as that is known; and all there are. */
  ride: Ride | null;
  picked: Lift | null;
  offers: readonly Lift[];
  /** Where the ship is that comes for them, if it is there. */
  isAt: Whereabouts;
  /** What that driver asks for is in the fare box (faresHere.ts), as far as they can see, and so many units of it they
   *  have with them. */
  isPaid: boolean;
  has: number;
}

/** Whoever drives others. */
export interface Drives {
  /** The ship of their own that they are aboard, if it can fly: how much its tanks hold, what is in them, and the station
   *  where it is, if at one. */
  ship: { name: string; tank: number; fuel: number; at: Stop | null } | null;
  /** The planet around which they are on duty, or ''. */
  duty: string;
  fare: Fare | null;
  /** They are about to change that. */
  setsFare: boolean;
  requests: readonly Asked[];
  /** So many more there are. */
  more: number;
  /** What else they offered, and for which request, if that is known: that one's rider said yes to somebody else, or the
   *  player is off duty by now. */
  others: readonly { lift: Lift; ride: Ride | null }[];
  /** Whom they come for, and what that one's request says now, if that is known. */
  coming: { lift: Lift; ride: Ride | null } | null;
  /** …is what they asked for in the fare box (faresHere.ts)? */
  isPaid: boolean;
  /** …and has that one given them their passes? */
  hasPasses: boolean;
  /** The flight with their rider is under FLIGHT PLANS. */
  hasPlan: boolean;
}
export interface Asked {
  ride: Ride;
  /** What the player offered them. */
  offered: Lift | null;
  /** What it takes, or null where their ship can't fly it from where it is. */
  way: Way | null;
}

export interface RidesPage {
  now: number;
  /** Around which planet the player is. */
  region: string;
  /** What keeps the board from being read, or ''. */
  board: string;
  /** Why nothing came of the last button, or ''. */
  refused: string;
  /** What they have to say yes to: an offer that they want to pick (`liftKey`), or that the ride that they asked for, or
   *  the one that they drive, is off, or over; or ''. */
  sure: string;
  wants: Wants;
  drives: Drives;
  isFriend(key: string): boolean;
}

/** So many requests are shown at once: the rest are only counted. */
const MOST_SHOWN = 12;
/** Can their ship do that from where it is? */
const isDoable = ({ way }: Asked, ship: Drives['ship'], now: number): boolean => way !== null && ship !== null && minsThere(way, ship, now) !== null;
/** Those that they made an offer for come first, and then those that it can do. */
export function requestsShown(all: readonly Asked[], ship: Drives['ship'], now: number): Pick<Drives, 'requests' | 'more'> {
  const place = (one: Asked): number => (one.offered ? 0 : isDoable(one, ship, now) ? 1 : 2);
  return { requests: [...all].sort((one, other) => place(one) - place(other)).slice(0, MOST_SHOWN), more: Math.max(0, all.length - MOST_SHOWN) };
}

/** (As it was when they saw it: another fare makes it another one.) */
export const liftKey = ({ who, entry }: Pick<Lift, 'who' | 'entry'>): string => `${listingKey({ seller: who, id: entry.id })}:${entry.rev}`;
export const rideKey: (ride: Pick<Ride, 'who' | 'entry'>) => string = liftKey;
/** What stands in `sure` for the ride that they asked for, and for the one that they drive. */
export const [OFF_RIDE, OFF_LIFT, OVER_RIDE, OVER_LIFT] = ['off ride', 'off lift', 'over ride', 'over lift'];

// ── Words ────────────────────────────────────────────────────────────────────

const MINUTE = 60_000;
export const fareWords = (fare: Fare | null): string => (fare ? `${fare.units} ${oreInfo(fare.kind).name}` : 'nothing');
const planetName = (region: string): string => planetById(region).name;
const roughly = (ms: number): string => span(ms).toLowerCase();
const minutes = (mins: number): string => roughly(mins * MINUTE);
const route = (from: Stop, to: Stop): string => `<b>${esc(from.name)} → ${esc(to.name)}</b>`;
const shipOf = ({ ship }: Lift): string => esc(ship.name);

const flightWords = ({ departAt, arriveAt, fuelCost }: HopPlan, now: number): string =>
  `${departAt - now < MINUTE ? 'leaves right away' : `leaves in ${roughly(departAt - now)}`}, ${roughly(arriveAt - departAt)} in flight, ${fuelCost} fuel`;

/** What each piece of news is, in words (ridesHere.ts tendRides). */
export function rideWords(news: RideNews): string {
  switch (news.what) {
    case 'offer':
      return `🚕 ${news.lift.name} offers to come for you, for ${fareWords(news.lift.fare)}. Look at RIDES in PLANS on your phone.`;
    case 'comes':
      return `🚕 ${news.lift.name} comes for you with ${news.lift.ship.name}, ${thereWords(news.lift)}.`;
    case 'gone':
      return `🚕 ${news.name} can't come for you after all. Others can offer again.`;
    case 'there':
      return `🚕 ${news.name} says that your ride is over: you are there.`;
    case 'picked':
      return `🚕 ${news.name} takes your offer. Fly there and pick them up: RIDES in PLANS on your phone says where they are.`;
    case 'off':
      return `🚕 ${news.name} called the ride off.`;
    case 'late':
      return `🚕 Your ship can't be with ${news.name} in the time that you said any more, so your offer is taken back. You can make another one.`;
    case 'other':
      return `🚕 You don't come for ${news.name} any more, as another computer of yours has it.`;
  }
}
/** …and that the ship is there that comes for them (ridesApp.ts). */
export const hereWords = ({ name, ship }: Lift, isAt: Exclude<Whereabouts, 'aboard' | null>): string => `🚕 ${name} is here: ${ship.name} is docked ${gateWords(isAt)}. Go aboard.`;
const gateWords = ({ gate, module }: Exclude<Whereabouts, 'aboard' | null>, as = (text: string): string => text): string =>
  `at ${gate === undefined ? 'a gate' : `gate ${gate}`}${module ? ` of ${as(module)}` : ''}`;

/** …and whoever asks for a ride, to somebody on duty (taxiDuty.ts): in one line, if they are many. */
export function askedWords(rides: readonly Ride[]): string[] {
  const all = rides.length > 2 ? [`${rides.length} players ask for rides around here`] : rides.map(({ name, from, to }) => `${name} asks for a ride from ${from.name} to ${to.name}`);
  return all.map((words) => `🚕 ${words}. Look at RIDES in PLANS on your phone.`);
}

/** When whoever comes is there, by what they said as they were picked. */
const thereWords = ({ entry, mins }: Lift): string => (mins === 0 ? 'and is at your station' : `there at about ${speakClock(entry.from + mins * MINUTE)}`);

// ── Whoever wants to go somewhere ────────────────────────────────────────────

const card = (parts: readonly string[]): string => `<div class="ride-card">${parts.join('')}</div>`;
const says = (text: string): string => (text ? panelLine(text, PANEL_BAD) : '');

function askPart({ from, hasGate, stops, to, friends }: Wants, { now, region, board }: RidesPage): string[] {
  if (!from) return [panelLine('You can ask for a ride once you are at a station.')];
  if (!hasGate) return [panelLine(`No ship can come for you here: ${esc(from.name)} has no gate for one that you have a pass to.`)];
  if (stops.length === 0) return [panelLine(`You have a pass to no other station around ${planetName(region)} that has a gate for a ship.`)];
  const hop = to && flightFrom(region, from, to, now);
  return [
    panelLine('Somebody who flies a ship of their own comes for you and takes you there. Where to?'),
    panelChips(stops.map(({ at, name }) => panelChip(esc(name), `to:${at}`, at === to?.at))),
    hop ? panelLine(`${upper(roughly(hop.arriveAt - hop.departAt))} in flight.${hop.windowEveryMs ? ` A ship can leave every ${roughly(hop.windowEveryMs)}.` : ''}`) : '',
    panelChips([panelChip('FRIENDS ONLY', 'friends', friends)]),
    panelLine(`${friends ? 'Only your friends see that they can come.' : 'Everybody who is on duty around here can offer to come.'} You pick one of them, and they get a pass to both stations.`),
    // (Until the board is read, they may have a ride already, from another computer of theirs.)
    to && !board ? panelButton(`🚕 ASK FOR A RIDE TO ${esc(to.name.toUpperCase())}`, 'ask') : '',
  ];
}

function offerCard(lift: Lift, { sure, isFriend }: RidesPage): string {
  const [key, name, friend] = [liftKey(lift), esc(lift.name), isFriend(lift.who)];
  const go = `GO WITH ${esc(lift.name.toUpperCase())}`;
  return card([
    panelLine(`<b>${name}</b>${friend ? ', a friend of yours' : ''}, with ${shipOf(lift)}`, 'color:#f0c060;'),
    panelLine(`For ${fareWords(lift.fare)}. ${lift.mins === 0 ? 'They are at your station.' : `There about ${minutes(lift.mins)} after you say yes.`}`, 'color:#e0e2ee;'),
    ...(sure === key
      ? [panelLine(`${name} is not a friend of yours. They get a pass to a module at both of these stations, and keep it.`, PANEL_BAD), panelChips([panelChip(`YES, ${go}`, `yes:${key}`), panelChip('NO', 'no')])]
      : [panelButton(go, `pick:${key}`)]),
  ]);
}

/** The two ways in which a ride ends, each of them asked for twice: nobody can take that back. */
function endings(over: string, off: string, sure: string, who: string, pays = ''): string[] {
  if (sure !== over && sure !== off) return [panelButton('✓ WE ARE THERE', over), panelChips([panelChip('CALL IT OFF', off)])];
  const yes = sure === over ? 'YES, WE ARE THERE' : `YES, CALL IT OFF WITH ${esc(who.toUpperCase())}`;
  return [
    panelLine(sure === over ? `Then your ride together is over, for both of you.${pays}` : 'Then you don’t go together after all.', PANEL_BAD),
    panelChips([panelChip(yes, `yes:${sure}`), panelChip('NO', 'no')]),
  ];
}

/** Whoever comes, and how far they are. */
function comesWords(lift: Lift, isAt: Whereabouts): string {
  const name = esc(lift.name);
  if (isAt === 'aboard') return `You are aboard ${shipOf(lift)}, with ${name}.`;
  if (isAt) return `${name} is here: ${shipOf(lift)} is docked ${gateWords(isAt, esc)}. Go aboard.`;
  return `${name} comes for you with ${shipOf(lift)}, ${thereWords(lift)}.`;
}

/** What the driver gets, and where that is now. */
function fareLines({ fare, name }: Lift, { isPaid, has }: Wants): string[] {
  if (!fare) return [panelLine('They ask for nothing.')];
  if (isPaid) return [panelLine(`${fareWords(fare)} is in the fare box. ${esc(name)} gets it as you arrive together.`, PANEL_GOOD)];
  return [
    panelLine(`They ask for ${fareWords(fare)}. It goes into the fare box as you come aboard, and ${esc(name)} gets it as you arrive together.`),
    says(has < fare.units ? `You have ${has > 0 ? `only ${fareWords({ ...fare, units: has })}` : 'none of that'} with you.` : ''),
  ];
}

function ridePart(ride: Ride, wants: Wants, page: RidesPage): string[] {
  const { picked, offers, isAt } = wants;
  const { now, sure } = page;
  const where = panelLine(route(ride.from, ride.to), 'color:#f0c060;');
  if (picked && picked.comes > 0) {
    return [
      where,
      panelLine(comesWords(picked, isAt), PANEL_GOOD),
      ...fareLines(picked, wants),
      ...endings(OVER_RIDE, OFF_RIDE, sure, picked.name, wants.isPaid ? ` ${esc(picked.name)} gets the fare.` : ''),
    ];
  }
  if (ride.picked) {
    return [where, panelLine(`You said yes to ${picked ? esc(picked.name) : 'an offer'}. Their game answers in a moment.`), panelButton('TAKE IT BACK', 'back')];
  }
  return [
    where,
    panelLine(`You asked for that${ride.friends ? ', of friends only' : ''}. It stands for ${roughly(ride.entry.until - now)}.`),
    ...(offers.length > 0 ? offers.map((lift) => offerCard(lift, page)) : [panelLine('Nobody has offered to come yet. You will hear of it.')]),
    panelButton('TAKE IT BACK', 'back'),
  ];
}

const wantsHtml = (page: RidesPage): string[] => {
  const { wants } = page;
  return [panelTitle('🚕 GET A RIDE'), ...(wants.ride ? ridePart(wants.ride, wants, page) : askPart(wants, page))];
};

// ── Whoever drives ───────────────────────────────────────────────────────────

/** What they ask for a ride. */
const STEPS = [-10, -1, 1, 10] as const;
export function nextFare(fare: Fare | null, what: string): Fare | null {
  const step = STEPS.find((n) => `${n}` === what);
  if (step !== undefined) return fare && { ...fare, units: Math.min(MOST_FARE, Math.max(1, fare.units + step)) };
  const ore = ORES.find(({ kind }) => kind === what);
  return ore ? { kind: ore.kind, units: fare?.units ?? 10 } : null;
}
const farePart = ({ fare, setsFare }: Drives): string => card([
  panelLine(`For a ride you ask for <b>${fareWords(fare)}</b>`, 'color:#f0c060;'),
  ...(setsFare ? fareChips(fare) : []),
  panelChips([panelChip(setsFare ? 'THAT IS IT' : 'ASK FOR SOMETHING ELSE', 'fares')]),
]);
const fareChips = (fare: Fare | null): string[] => [
  panelChips([panelChip('NOTHING', 'fare:none', !fare), ...ORES.map(({ kind, name, css }) => panelChip(esc(name.toUpperCase()), `fare:${kind}`, fare?.kind === kind, css))]),
  fare ? panelChips(STEPS.map((n) => panelChip(n < 0 ? `−${-n}` : `+${n}`, `fare:${n}`))) : '',
];

function wayLines(way: Way, ship: NonNullable<Drives['ship']>, now: number): string {
  const { there, on } = way;
  return panelLine(`To them: ${there ? flightWords(there, now) : 'you are at their station'}.<br>With them: ${roughly(on.arriveAt - on.departAt)} in flight, ${on.fuelCost} fuel.`, 'color:#e0e2ee;')
    + says(hasFuel(way, ship, now) ? '' : `Your ship has too little fuel for that. A station fills it up to ${refuelsTo(ship.tank, now)}.`);
}

function requestCard(asked: Asked, { drives: { ship, fare }, isFriend, now }: RidesPage): string {
  const { ride, offered, way } = asked;
  const [key, isSame] = [rideKey(ride), !!offered && isSameFare(offered.fare, fare)];
  const canCome = isDoable(asked, ship, now);
  return card([
    panelLine(`<b>${esc(ride.name)}</b>${isFriend(ride.who) ? ', a friend of yours' : ''}`, 'color:#f0c060;'),
    panelLine(route(ride.from, ride.to), 'color:#e0e2ee;'),
    way && ship ? wayLines(way, ship, now) : '',
    ship?.at && !canCome && !(way && !hasFuel(way, ship, now)) ? panelLine('Your ship can’t get there from here within a day.', PANEL_BAD) : '',
    offered ? panelLine(`You offered to come for ${fareWords(offered.fare)}. They will say.`, PANEL_GOOD) : '',
    canCome && !isSame ? panelButton(`${offered ? 'OFFER IT' : 'OFFER TO COME'} FOR ${fareWords(fare).toUpperCase()}${offered ? ' INSTEAD' : ''}`, `offer:${key}`) : '',
    offered ? takeBack(offered) : '',
  ]);
}

const takeBack = (lift: Lift): string => panelChips([panelChip('TAKE IT BACK', `unoffer:${liftKey(lift)}`)]);
/** An offer that they made to somebody who isn't on the list of requests now. */
const otherCard = ({ lift, ride }: Drives['others'][number]): string => card([
  panelLine(ride ? `<b>${esc(ride.name)}</b><br>${route(ride.from, ride.to)}` : '<b>Somebody</b>', 'color:#f0c060;'),
  panelLine(`You offered to come for ${fareWords(lift.fare)}.${ride?.picked && ride.picked.lift !== lift.entry.id ? ' They said yes to somebody else.' : ''}`),
  takeBack(lift),
]);

/** Is it in the box? (Aboard, their game knows.) */
function driverFare(fare: Fare | null, who: string, { ship, isPaid }: Drives): string {
  if (!fare || !ship) return '';
  return isPaid ? panelLine(`${fareWords(fare)} is in the fare box. You get it as you arrive together.`, PANEL_GOOD) : panelLine(`The fare box is empty. The fare goes in as ${esc(who)} comes aboard with it.`);
}

function dutyPart(drives: Drives, page: RidesPage): string[] {
  const { ship, duty, requests, more, coming } = drives;
  if (coming) {
    const { lift, ride } = coming;
    const who = ride?.name ?? 'them';
    return [
      ride ? panelLine(route(ride.from, ride.to), 'color:#f0c060;') : '',
      // (With the fare in the box, they have come aboard.)
      panelLine(drives.isPaid
        ? `You take ${esc(who)} along, for ${fareWords(lift.fare)}. Fly ${ride ? `to ${esc(ride.to.name)}` : 'there'}, and dock.`
        : `You come for ${esc(who)}, for ${fareWords(lift.fare)}. Fly ${ride ? `to ${esc(ride.from.name)}` : 'there'}, dock, and take them along.`, PANEL_GOOD),
      driverFare(lift.fare, who, drives),
      panelLine(drives.hasPasses ? `You have a pass to both stations${drives.hasPlan ? ', and where to fly is under FLIGHT PLANS' : ''}.` : 'Their game gives you a pass to both stations as soon as it can.'),
      ...endings(OVER_LIFT, OFF_LIFT, page.sure, who),
    ];
  }
  if (!duty) {
    return ship
      ? [panelLine(`You are aboard ${esc(ship.name)}. On duty, you hear of everybody around ${planetName(page.region)} who asks for a ride, and can offer to come for them.`), panelButton('GO ON DUTY', 'duty')]
      : [panelLine('Aboard a ship of your own that has an engine, a fuel tank and a helm, you can go on duty here and take others along.')];
  }
  return [
    panelLine(`You are on duty around ${planetName(duty)}, until you say so or close the game.`, PANEL_GOOD),
    panelButton('GO OFF DUTY', 'duty'),
    farePart(drives),
    !ship ? panelLine('Go aboard your ship to offer somebody a ride.', PANEL_BAD) : !ship.at ? panelLine('You can offer somebody a ride once your ship is at a station.', PANEL_BAD) : '',
    ...(requests.length > 0 ? requests.map((one) => requestCard(one, page)) : [panelLine('Nobody asks for a ride now. You will hear of it.')]),
    more > 0 ? panelLine(`And ${more} more.`) : '',
  ];
}

const drivesHtml = (page: RidesPage): string[] => [panelTitle('🚖 DRIVE OTHERS'), ...dutyPart(page.drives, page), ...page.drives.others.map(otherCard)];

export function ridesPageHtml(page: RidesPage): string {
  const { drives, wants, board, refused } = page;
  const drivesFirst = !wants.ride && (!!drives.duty || !!drives.coming || drives.others.length > 0);
  const [first, then] = drivesFirst ? [drivesHtml(page), wantsHtml(page)] : [wantsHtml(page), drivesHtml(page)];
  return [board && panelLine(esc(board)), says(esc(refused)), ...first, '<hr>', ...then].filter(Boolean).join('');
}
