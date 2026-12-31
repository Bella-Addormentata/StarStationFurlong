/** Players who ask for rides and offer them, each with a game of their own on the market's board: for ridesHere.test.ts
 *  and ridesRandom.test.ts. */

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
