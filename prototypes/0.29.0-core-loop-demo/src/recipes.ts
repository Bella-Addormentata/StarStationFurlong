/**
 * 🛠️ What is made of a room's building materials, a row for each: what it is, at which piece of
 * furniture, what it takes, and for how long.
 *
 * Only what is begun goes by its row. From then on it has what it took and how long it takes in its
 * own record, and gives back just that when it is taken apart (robotDoc.ts Made). So these numbers
 * can change, and somebody who is good at it may be asked for less than they say.
 *
 * Pure: data only.
 */

import type { FurnitureKind } from './furniture';
import type { Materials } from './moduleBuild';

export interface Recipe {
  /** What comes of it. */
  makes: string;
  /** What it is made at. */
  at: FurnitureKind;
  takes: Materials;
  /** Labor hours: real minutes for one pair of hands (labor.ts). */
  hours: number;
  /** 📈 The ASSEMBLY (skills.ts) that it takes to never have one come out broken… */
  level: number;
  /** …and how far making it teaches that. */
  teaches: number;
}

/** 🤖 A robot, for any job: a dock puts it together by itself, so that nobody needs a robot to come by
 *  the first one. */
export const ROBOT: Recipe = {
  makes: 'a robot', at: 'charging-dock', takes: { beam: 3, plate: 2, insulation: 1, copper: 4 }, hours: 8, level: 30, teaches: 70,
};
