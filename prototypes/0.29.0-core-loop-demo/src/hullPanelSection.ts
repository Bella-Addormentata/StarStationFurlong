/**
 * ☀️ SOLAR PANELS OUTSIDE, on a door's panel (hullFittingSection.ts): which of
 * the two kinds they are to be, how wide and how long, and how many square
 * metres of cells those that are there have.
 */

import { FittingSection, GOLD, LINK, byId, dress, sectionHtml, type FittingSectionDeps } from './hullFittingSection';
import { isPanel, type HullFitting, type HullPlan } from './hullFitting';
import { startPanels, startPanelsOff } from './hullJob';
import {
  PANEL_LONG_MAX, PANEL_LONG_MIN, PANEL_LONG_STEP, PANEL_WIDE, cellsText, panelCount, panelReach, panelSizeText, widestOn,
  type HullPanel, type PanelKind, type PanelSize,
} from './hullPanel';
import { SURFACES } from './hullSection';
import { TANK_GAP, longestIn } from './hullTank';
import { onSizePress, paintMetres, sizeControl } from './sizeControl';

const KINDS: ReadonlyArray<readonly [kind: PanelKind, name: string, title: string]> = [
  ['flat', 'ALONG THE HULL', 'Framed panels that lie along a side of the module.'],
  ['wing', 'WINGS', 'Long wings that reach out from a wall, the roof or the underside.'],
];

export const PANEL_SECTION_HTML = sectionHtml('panel', '☀️ SOLAR PANELS OUTSIDE', `<div style="display:flex; gap:6px;">
              ${KINDS.map(([kind, name, title]) => `<button id="docking-panels-${kind}" type="button" title="${title}" style="${LINK}">${name}</button>`).join('\n              ')}
            </div>
            <div style="display:flex; align-items:center; gap:4px; font-size:10px;">
              ${sizeControl('wide', 'WIDE', 'How wide the solar panels to be built are.')}
              <span style="flex:1;"></span>
              ${sizeControl('panel', 'LONG', 'How long the solar panels to be built are.')}
            </div>`);

/** How much of a wing the picture shows, and what it keeps free past a flat
 *  panel for a word on it. */
const WING_SEEN = 5.5;
const FOR_WORDS = 0.8;

/** What is picked to begin with. */
const FIRST: Record<PanelKind, { wide: number; long: number }> = { flat: { wide: 3, long: PANEL_LONG_MAX }, wing: { wide: 12, long: 18 } };

/** The widest one of its kind that this module has the room for on any side,
 *  and the longest. */
function mostOn({ profile, run }: HullPlan, kind: PanelKind): { wide: number; long: number } {
  const metres = run[1] - run[0];
  if (kind === 'flat') return { wide: Math.max(...SURFACES.map((side) => widestOn(profile, side))), long: Math.max(PANEL_LONG_MIN, longestIn(metres)) };
  return { wide: Math.max(PANEL_WIDE.wing[0], ...PANEL_WIDE.wing.filter((wide) => wide <= metres + 1e-6)), long: PANEL_LONG_MAX };
}

export class PanelSection extends FittingSection<PanelSize> {
  private kind: PanelKind = 'flat';
  /** The sizes of both kinds, as picked. */
  private sizes: Partial<Record<PanelKind, { wide: number; long: number }>> = {};

  constructor(deps: FittingSectionDeps) {
    super('panel', deps);
  }

  protected sizeOn(plan: HullPlan): PanelSize {
    const { kind } = this;
    const most = mostOn(plan, kind);
    const { wide, long } = this.sizes[kind] ?? FIRST[kind];
    return { kind, wide: Math.min(wide, most.wide), long: Math.min(long, most.long) };
  }

  protected unpick(): void {
    this.kind = 'flat';
    this.sizes = {};
  }

  protected paintSizes(plan: HullPlan, { kind, wide, long }: PanelSize): void {
    const most = mostOn(plan, kind);
    paintMetres('wide', wide, PANEL_WIDE[kind][0], most.wide);
    paintMetres('panel', long, PANEL_LONG_MIN, most.long);
    for (const [one] of KINDS) {
      const on = one === kind;
      dress(`docking-panels-${one}`, {
        'aria-pressed': String(on),
        style: `${LINK} ${on ? `border-color:${GOLD}; background:rgba(212,168,75,0.35); color:${GOLD};` : 'opacity:0.7;'}`,
      });
    }
  }

  protected wireSizes(): void {
    for (const [kind] of KINDS) {
      byId(`docking-panels-${kind}`)?.addEventListener('click', () => {
        this.kind = kind;
        this.repaint();
      });
    }
    const press = (change: (size: PanelSize, by: 1 | -1) => { wide: number; long: number }) => (by: 1 | -1) => {
      if (this.read) this.sizes[this.kind] = change(this.read.size, by);
      this.repaint();
    };
    onSizePress('wide', press(({ kind, wide, long }, by) => ({ wide: PANEL_WIDE[kind][PANEL_WIDE[kind].indexOf(wide) + by] ?? wide, long })));
    onSizePress('panel', press(({ kind, wide, long }, by) => ({ wide, long: long + by * PANEL_LONG_STEP[kind] })));
  }

  protected startUp(roomId: string, sides: Parameters<typeof startPanels>[1], size: PanelSize): string | null {
    return startPanels(roomId, sides, size);
  }

  protected startOff(roomId: string, sides: Parameters<typeof startPanelsOff>[1]): string | null {
    return startPanelsOff(roomId, sides);
  }

  protected tally(there: readonly HullFitting[]): string {
    return cellsText(there as HullPanel[]).toUpperCase();
  }

  protected count(of: readonly HullFitting[]): string {
    return panelCount(of as HullPanel[]);
  }

  protected tell(one: HullFitting, short: boolean): string {
    const panel = one as HullPanel;
    return `a ${panel.kind === 'wing' ? 'wing' : 'panel'} ${panelSizeText(panel)}${short ? '' : `, with ${cellsText([panel])}`}`;
  }

  /** Past what can lie along this hull and the tanks on it, and of a wing as
   *  far as its joint and the beginning of its sheets. */
  protected reach(plan: HullPlan, { kind }: PanelSize): number {
    const { fittings } = plan;
    const flat = panelReach({ kind: 'flat', wide: mostOn(plan, 'flat').wide, long: PANEL_LONG_MIN }) + FOR_WORDS;
    const wing = kind === 'wing' || fittings.some((f) => isPanel(f) && f.kind === 'wing') ? WING_SEEN : 0;
    return Math.max(flat, wing, ...fittings.flatMap((f) => (isPanel(f) ? [] : [TANK_GAP + f.across])));
  }
}
