/** Players who ask for rides and offer them, each with a game of their own on the market's board: for ridesHere.test.ts
 *  and ridesRandom.test.ts. */

import * as Y from 'yjs';
import { b64url } from './callCore';
import type { Fare, Lift, Ride, Stop, Trip } from './marketRides';
import { Game, allHear, pass } from './marketTestKit';
import type { MinsNow, RideNews } from './ridesHere';

async function codeOf() {
  const rides = await import('./ridesHere');
  const contacts = await import('./contacts');
  const chat = await import('./chatRooms');
  return { rides, contacts, chat };
}
type Code = Awaited<ReturnType<typeof codeOf>>;

export const PLANET = 'planet-sovereign';
export const stop = (name: string, slot: number): Stop => ({ at: `${name.toLowerCase()}-hall`, name, slot });
export const [HUB, MILL, DOCKS] = [stop('Hub', 0), stop('Mill', 1), stop('Docks', 4)];
export const trip = (from: Stop = HUB, to: Stop = MILL): Trip => ({ region: PLANET, from, to });
export const iron = (units: number): Fare => ({ kind: 'iron', units });

export class Player {
  private constructor(readonly name: string, readonly game: Game, private code: Code) {}

  /** A new one, or the `same` one at another computer. `also`: what else there is to have of its copy of the code. */
  static async make(name: string, others: readonly Player[] = [], same?: Player, also?: () => Promise<void>): Promise<Player> {
    let code: Code | null = null;
    const game = await Game.make(name, others.map((other) => other.game), same?.game, async () => { code = await codeOf(); await also?.(); });
    return new Player(name, game, code!);
  }
  as<T>(what: (code: Code) => T): T {
    return this.game.run(() => what(this.code));
  }
  get key(): string {
    return this.game.key;
  }

  knows(other: Player, friend = true): void {
    this.as(({ contacts }) => contacts.putContact({ pub: other.key, name: other.name, friend, addedAt: 1 } as Parameters<typeof contacts.putContact>[0]));
  }
  blocks(other: Player, on = true): void {
    this.as(({ chat }) => chat.setBlocked(other.key, on));
  }

  ask(where = trip(), friends = false): string | null {
    return this.as(({ rides }) => rides.askForRide(where, friends));
  }
  /** Offers to come for this player, if there is something to come for. */
  offer(rider: Player, fare: Fare | null = iron(10), mins = 6): string | null {
    const ride = this.sees().find(({ who }) => who === rider.key);
    return ride ? this.offerFor(ride, fare, mins) : 'NOTHING THERE';
  }
  offerFor(ride: Ride, fare: Fare | null = iron(10), mins = 6): string | null {
    return this.as(({ rides }) => rides.offerLift(ride, { fare, ship: { room: `${this.name}-ship`, name: `The ${this.name}` }, mins }));
  }
  pick(driver: Player): string | null {
    const lift = this.offers().find(({ who }) => who === driver.key);
    return lift ? this.as(({ rides }) => rides.pickLift(lift)) : 'NOTHING THERE';
  }
  sees = (): Ride[] => this.as(({ rides }) => rides.requestsHere(PLANET));
  offers = (): Lift[] => this.as(({ rides }) => rides.offersHere());
  ride = (): Ride | null => this.as(({ rides }) => rides.myRide());
  /** Who comes for them, and whom they come for. */
  driver = (): string | null => this.as(({ rides }) => rides.whoComes()?.name ?? null);
  rider = (): string | null => this.as(({ rides }) => rides.comingFor()?.lift.rider ?? null);

  /** `minsNow`: how soon they can be there, if anybody can tell. */
  tend(minsNow?: MinsNow): RideNews[] {
    return this.as(({ rides }) => rides.tendRides(Date.now(), minsNow));
  }
}

/** All of them hear of everything, and their games do what follows from it, some seconds long. What was new for each:
 *  "Ann: Ben comes". */
export async function round(players: readonly Player[]): Promise<string[]> {
  const news: string[] = [];
  for (let i = 0; i < 3; i++) {
    await hear(players);
    for (const one of players) news.push(...one.tend().map((what) => `${one.name}: ${words(what)}`));
  }
  return news;
}
/** …of what was written by now, within a second. */
export async function hear(players: readonly Player[]): Promise<void> {
  for (const to of players) for (const from of players) while (from !== to && from.game.mail.get(to.game)!.length) to.game.hear(from.game);
  await pass(1_000);
}
export const settle = (players: readonly Player[]): Promise<void> => allHear(players.map(({ game }) => game));

const words = (news: RideNews): string => {
  if (!('name' in news)) return `${news.lift.name} ${news.what === 'offer' ? 'offers' : 'comes'}`;
  return `${news.name} ${{ gone: 'doesn\'t come', picked: 'picked them', off: 'called it off', other: 'is off by another computer', late: 'can\'t be reached in time', there: 'says they are there' }[news.what]}`;
};

// ── With a phone ─────────────────────────────────────────────────────────────

/** What a player's phone has of it, beside that. */
export async function appCodeOf() {
  const app = await import('./ridesApp');
  const duty = await import('./taxiDuty');
  const stations = await import('./stations');
  const directory = await import('./stationDirectory');
  const ways = await import('./rideWays');
  const gates = await import('./rideGates');
  const plans = await import('./flightPlan');
  const travel = await import('./travelHere');
  const heard = await import('./planetSummary');
  const identity = await import('./identity');
  const fares = await import('./faresHere');
  const pack = await import('./orePack');
  const crates = await import('./cratesDoc');
  const builds = await import('./moduleBuildDoc');
  const tables = await import('./croupier');
  return { app, duty, stations, directory, ways, gates, plans, travel, heard, identity, fares, pack, crates, builds, tables };
}

/** A pass to the module of that name, as the game gives them: with its key, and a computer that holds it. */
export const passTo = (roomId: string, holder = 'ab'): string => btoa(JSON.stringify({ v: 2, roomId, roomKeyB64: b64url(new TextEncoder().encode(roomId.padEnd(32, '.').slice(0, 32))), memberHints: [{ irohNodeId: holder.repeat(32), irohRelayUrls: ['https://relay.example./'], irohDirectAddrs: [], wtUrl: '' }] }));

/** A module with one gate, as its own record has it. */
export function gateRoom(owner: string, gateAccess = 'open'): Y.Doc {
  const doc = new Y.Doc();
  doc.getMap('roomInfo').set('owner', owner);
  doc.getMap('doorLayout').set('north', { id: 'north', wall: 'y-', lateral: 0, placed: true });
  doc.getMap('doorPolicy').set('north', { passage: 'public', construction: 'owner', adapter: true, gate: 1, gateAccess });
  return doc;
}

/** A player, and where they are. */
export class Rider {
  at: string | null = 'Hub';
  ship = false;
  tank = 100;
  room = 'ship';
  region = PLANET;
  roomId = 'Hub-hall';
  docks = new Map<string, { gate?: number }[]>();
  /** They hold passes to the stations of these names. */
  readonly holds = new Set(['Hub', 'Mill', 'Docks']);
  isUnderWay = false;
  /** Modules that answer when somebody goes there, by their rooms. */
  readonly modules = new Map<string, Y.Doc>();
  /** Where they went for that, and how often they went to the Mill. */
  went: string[] = [];
  visits = (room = 'Mill-hall'): number => this.went.filter((one) => one === room).length;
  /** Those are heard, but don't answer that they have a change. */
  isDeaf = false;
  /** Their game can't tell the passes to its own modules now. */
  isLost = false;
  /** They answer after so long, ms… */
  lag = 0;
  /** …of which this comes after they were heard. */
  slow = 0;
  /** The computer that holds a room now, if that isn't the one of before: a pass that names another one leads nowhere. */
  readonly holders = new Map<string, string>();
  private constructor(readonly player: Player, private code: Awaited<ReturnType<typeof appCodeOf>>) {}

  /** …or the `same` one once more: in another tab of that browser, or at another computer, where they have another pack. */
  static async make(name: string, others: Rider[] = [], same?: Rider, isTab = true): Promise<Rider> {
    let code: Awaited<ReturnType<typeof appCodeOf>>;
    const player = await Player.make(name, others.map((other) => other.player), same?.player, async () => { code = await appCodeOf(); });
    if (same && isTab) Object.assign(player.game, { browser: same.player.game.browser });
    if (same && !isTab) for (const key of ['ssf-ore-pack', 'ssf-fares']) player.game.kept.delete(key);
    const one = new Rider(player, code!);
    one.as(({ app, stations, directory, gates }) => {
      localStorage.setItem('ssf-player-name', name);
      for (const [i, station] of ['Hub', 'Mill', 'Docks'].entries()) {
        const welcomeRoomId = `${station}-hall`;
        stations.registerStation({ id: `st-${station}`, name: station, planetId: PLANET, orbitSlot: i + 1, welcomeRoomId, berths: [{ roomId: welcomeRoomId, doorId: 'north', gate: 1 }] });
      }
      // (Another one that only its ships know: far up, where one waits for hours.)
      stations.registerStation({ id: 'st-Far', name: 'Far', planetId: PLANET, orbitSlot: 15, welcomeRoomId: 'Far-hall', berths: [] });
      directory.setStationDirectory(directory.directoryFromStationRecords(() => stations.listStations(), (roomId) => (one.holds.has(roomId.replace('-hall', '')) ? passTo(roomId) : gates.passFromRide(roomId)), () => null));
      app.initRides(() => ({
        roomId: one.roomId, docks: one.docks as never, station: stations.listStations().find((station) => station.name === one.at) ?? null, region: one.region, ship: one.ship ? { room: `${name}-${one.room}`, name: `The ${name}`, tank: one.tank, fuel: one.tank } : null, isUnderWay: one.isUnderWay,
      }));
    });
    one.starts();
    return one;
  }
  /** …or loads the page again. */
  starts(): void {
    this.as(({ gates, fares }) => {
      const to: Parameters<typeof fares.initFares>[0] = {
        // (Of a module of their own, the game has a newer pass than the list; and of one that they were in, it has one.)
        passTo: (roomId) => (this.isLost ? Promise.reject(new Error('no node')) : Promise.resolve(roomId === 'Mill-hall' ? passTo(roomId, 'cd') : this.been.has(roomId) ? passTo(roomId, this.holders.get(roomId)) : null)),
        visit: async (room, change) => {
          this.went.push(room.roomId);
          if (this.lag > 0) await new Promise((done) => setTimeout(done, this.lag));
          const doc = this.modules.get(room.roomId);
          if (room.roomId !== 'Mill-hall' && room.address !== passTo(room.roomId, this.holders.get(room.roomId))) return false;
          const isHeard = !!doc && this.as(() => change(doc)) && !this.isDeaf;
          if (this.slow > 0) await new Promise((done) => setTimeout(done, this.slow));
          return isHeard;
        },
      };
      gates.forgetRideGatesForTest();
      gates.initRideGates({ ...to, playerName: () => this.player.name });
      fares.forgetFaresForTest();
      fares.initFares(to);
    });
  }
  /** The rooms whose records they had themselves. */
  readonly been = new Set<string>();
  /** They walk into this room, which has these records. */
  enters(roomId: string, doc: Y.Doc): void {
    this.roomId = roomId;
    this.been.add(roomId);
    this.as(({ crates, builds, tables }) => {
      builds.bindModuleBuildDoc(doc, roomId);
      crates.bindCratesDoc(doc);
      tables.setRoomStateArrivedCheck(() => true);
    });
  }
  as<T>(what: (code: Awaited<ReturnType<typeof appCodeOf>>) => T): T {
    return this.player.game.run(() => what(this.code));
  }
  /** What the page says… */
  page = (): string => this.as(({ app }) => app.html()).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
  buttons = (): string[] => [...this.as(({ app }) => app.html()).matchAll(/data-press="([^"]*)"/g)].map(([, what]) => what);
  /** …and one of its buttons, by the beginning of what it is. They look at it for a second first. */
  async press(start: string): Promise<string> {
    const button = this.buttons().find((what) => what.startsWith(start));
    if (!button) throw new Error(`${this.player.name} has no button ${start}: ${this.buttons().join(' ')}`);
    await pass(1_000);
    this.as(({ app }) => app.press(button));
    return this.page();
  }
  news = (): string[] => this.as(({ app }) => app.ridesNews());
}
