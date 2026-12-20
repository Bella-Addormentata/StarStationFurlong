/**
 * 🧭📱 The helm and the phone's flight plans (Dorkmo 2026-12-19: "a way to
 * select a flight plan file from the phone, like we created at the crt desk
 * map app").
 *
 * The helm's FLIGHT PLAN (devices.ts createHelmUI) already loads a plan kept
 * on the phone from its own picker. This is the other way in: while a helm's
 * ship face is open it lends the phone its loader, and the phone's PLANS app
 * (flightPlansApp.ts) shows 🚀 LOAD INTO HELM on every plan. The helm answers
 * as its picker would: on to the plan's destination, or why not.
 *
 * It also says which plan the helm has loaded, for the flight goggles' HUD
 * (flightGoggles.ts) to name it and mark its destination.
 *
 * Local only, as the helm's picker is: nothing here is written to a doc.
 */

import type { FlightPlan } from './flightPlan';

/** The helm's answer to a plan: loaded, on to `to`; or why not. */
export type HelmPlanAnswer = { ok: true; to: string } | { ok: false; why: string };

/** The plan a helm has loaded, while its picker stays on the destination. */
export interface HelmLoadedPlan {
  plan: FlightPlan;
  destId: string;
  destName: string;
}

let loader: ((plan: FlightPlan) => HelmPlanAnswer) | null = null;
let loaded: HelmLoadedPlan | null = null;
const listeners = new Set<() => void>();

function notify(): void {
  for (const fn of [...listeners]) {
    try {
      fn();
    } catch {
      // One listener's fault is its own.
    }
  }
}

/** The helm's ship face, while open (null when it closes). */
export function setHelmPlanLoader(fn: ((plan: FlightPlan) => HelmPlanAnswer) | null): void {
  if (loader === fn) return;
  loader = fn;
  if (!fn) loaded = null;
  notify();
}

/** Is a helm open to take a plan? */
export function helmTakesPlans(): boolean {
  return loader !== null;
}

/** Hand `plan` to the open helm: its answer, or null with no helm open. */
export function loadPlanAtHelm(plan: FlightPlan): HelmPlanAnswer | null {
  if (!loader) return null;
  try {
    return loader(plan);
  } catch {
    return { ok: false, why: 'The helm could not read that plan.' };
  }
}

/** The helm says what it has loaded (null: none, or the pilot picked another
 *  destination). Only a change is told. */
export function setHelmLoadedPlan(next: HelmLoadedPlan | null): void {
  const same = next === loaded
    || (!!next && !!loaded && next.plan.id === loaded.plan.id && next.destId === loaded.destId && next.destName === loaded.destName);
  if (same) return;
  loaded = next;
  notify();
}

/** The plan the open helm has loaded, if any. */
export function helmLoadedPlan(): HelmLoadedPlan | null {
  return loaded;
}

/** Told when a helm opens or closes, or loads or drops a plan. Returns the
 *  unsubscribe. */
export function onHelmPlanLink(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
