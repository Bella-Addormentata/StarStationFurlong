/**
 * 🧭 The TRAVEL page of the SpacePhone: shows a travel plan (travelPlan.ts) in the parts that
 * index.html has for it. They stay the same elements while the times in them change, so no press
 * is lost and the focus stays where it is.
 *
 * DOM only. What its buttons do is main.ts's.
 */

import { coinsOf } from './pay';
import type { RideView, TravelView } from './travelPlan';

const part = (name: string): HTMLElement => document.getElementById(`travel-${name}`)!;

/** Writes it only where it is new, and hides what has nothing to say. */
function say(el: Element, text: string): void {
  if (el.textContent !== text) el.textContent = text;
  (el as HTMLElement).hidden = text === '';
}

function paintRides(list: HTMLElement, rides: readonly RideView[]): void {
  while (list.children.length > rides.length) list.lastElementChild!.remove();
  while (list.children.length < rides.length) {
    const row = document.createElement('div');
    row.setAttribute('role', 'listitem');
    row.append(...['ferry', 'times', 'gate'].map((what) => {
      const line = document.createElement('div');
      line.className = `travel-ride-${what}`;
      return line;
    }));
    list.append(row);
  }
  rides.forEach((ride, i) => {
    const row = list.children[i];
    row.className = ride.isPast ? 'travel-ride is-past' : 'travel-ride';
    [ride.ferry, ride.times, ride.gate].forEach((text, n) => say(row.children[n], text));
  });
}

export function paintTravel({ name, where, note, ferries, ship, taxi, clone }: TravelView): void {
  say(part('name'), name);
  say(part('where'), where);
  say(part('note'), note);

  part('clone').hidden = !clone;
  say(part('clone-text'), clone?.text ?? '');
  say(part('clone-btn'), !clone || clone.button === 'none' ? '' : `🧬 CLONE THERE${clone.fee ? ` FOR ${coinsOf(clone.fee.amount, clone.fee.net)}` : ''}`);
  part('clone-btn').setAttribute('aria-disabled', String(clone?.button !== 'on'));

  const rides = ferries?.rides ?? [];
  part('ferries').hidden = !ferries;
  part('ferry-list').hidden = rides.length === 0;
  paintRides(part('ferry-list'), rides);
  say(part('ferry-none'), ferries?.none ?? '');

  part('ship').hidden = !ship;
  say(part('ship-text'), ship?.text ?? '');
  say(part('route-btn'), ship?.button === 'plan' ? '🧭 PLAN ROUTE' : ship?.button === 'planned' ? '🧭 SHOW IN PLANS' : '');

  part('taxi').hidden = taxi === null;
  say(part('taxi-text'), taxi ?? '');
}
