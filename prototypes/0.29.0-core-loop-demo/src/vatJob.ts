/**
 * 🧬 A clone vat that the robots build in the room, the only way to a new one from
 * the day on that clones take anything (cloneCost.ts): Dorkmo, 2026-12-26: "We want it to be
 * somewhat advanced to be able to own and operate a clone vat so that they are more rare".
 *
 * 🧬 A quad vat (quadVatBuild.ts) is built in the same way, out of far more.
 *
 * It is a job like any other of theirs (moduleBuild.ts), out of the room's building
 * materials and started at the dock of one of them. From then on a piece in the room keeps
 * its place and shows how far they are (vatSiteBuild.ts). It can be moved in EDIT ROOM: the
 * vat stands where it is in the end, and is empty then.
 *
 * Whether the local player may do either is the caller's to ask (world.ts, docking.ts).
 */

import { readRoomDims } from './floorPlanDoc';
import { jobIdOf, type VatBuild } from './moduleBuild';
import { finishModuleBuild, startVatBuild, type VatPlace } from './moduleBuildDoc';
import { QUAD_VAT_STEPS, VAT_STEPS } from './moduleSize';

/** Put the room's robots to building one, or a quad vat, with the piece `site` in its place. Why they
 *  can't, or null once the job is theirs. */
export function startVat(roomId: string, site: string, at: VatPlace, quad = false): string | null {
  const [name, steps] = quad ? ['a quad vat', QUAD_VAT_STEPS] : ['a clone vat', VAT_STEPS];
  return startVatBuild({ kind: 'vat', roomId, name, dims: readRoomDims(), steps: [...steps], site, ...(quad && { quad }) }, at);
}

/** They are done: the vat stands there. */
export function endVatJob(job: VatBuild): null {
  finishModuleBuild(jobIdOf(job));
  return null;
}
