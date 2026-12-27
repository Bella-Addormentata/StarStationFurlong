/**
 * 🧬 At the place where the robots build a clone vat (vatJob.ts): a small panel beside it
 * says how far they are and what is missing, and has a button for whoever may call it off.
 *
 * What it says is moduleBuildPanel.ts's.
 */

import type { BuildDesk } from './crtBuildApp';
import type { DeviceUI } from './devices';
import { createMachinePanel } from './machinePanel';
import { busyWith, jobIdOf } from './moduleBuild';
import { readRoomBuilds } from './moduleBuildDoc';
import { vatSiteHtml } from './moduleBuildPanel';

export function createVatSiteUI(itemId: string, desk: BuildDesk | null): DeviceUI {
  /** The job whose button was pressed once: the next press calls it off. */
  let pressed: string | null = null;
  return createMachinePanel({
    id: 'device-vat-site',
    html: () => {
      const { builds } = readRoomBuilds();
      const build = builds.find(({ record }) => record.kind === 'vat' && record.site === itemId);
      const job = build ? jobIdOf(build.record) : '';
      return vatSiteHtml(build, { blocked: desk?.buildBlocker(job), busyWith: busyWith(builds), mayCancel: desk?.mayCancelBuild(job), job, sure: job === pressed });
    },
    press(job) {
      if (job === pressed) desk?.cancelBuild(job);
      pressed = job === pressed ? null : job;
    },
  });
}
