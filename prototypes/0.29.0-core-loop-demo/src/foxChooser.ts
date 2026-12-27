/**
 * 🦊 The fox chooser: the first-run title's step after NEW PLAYER (part 3 of
 * the avatar step; part 1 is peerLooks.ts, part 2 foxLook.ts).
 *
 * A new player picks their fox while the game looks for the welcome room
 * behind the title: fur, markings, eyes, eye colour, ears and size, with a
 * preview of the fox turning gently and a RANDOM button. The preview is an empty
 * tank with the fox in it as a figure of light, since the clone is yet to be made
 * (cloneLight.ts): what they choose is what it will be made of. The search's lines
 * stay under it (firstRunSteps.ts), and BEGIN CLONING lights when the room answers
 * instead of pulling the player in mid-choice (main.ts).
 *
 * The rows are pure data (`CHOICE_ROWS`) over foxLook.ts's lists; the DOM
 * and the preview are built by `mountFoxChooser`, which keeps the chosen
 * look and hands it back. Nothing is saved here: main.ts saves and applies
 * the look when the player enters.
 *
 * 🎙️ Under the look, the VOICE row (Dorkmo 2026-12-19: the voice change is
 * "set in the avatar editing menu"): PLAIN, LOW, HIGH or TUNED, the voice
 * friends hear on a call (voiceChange.ts), saved as it is picked, with TEST
 * VOICE to hear three seconds of it.
 *
 * 🏷️ On the title a NAME box stands over the look (Dorkmo 2026-12-27: "maybe
 * we should also have a text box to enter a name"). It is the player's name of
 * identity.ts, the one the phone's home screen shows and edits, and main.ts
 * saves it with the look. Left empty, the name in grey stays theirs.
 *
 * A keyboard moves as through any set of radio buttons: each row is one tab
 * stop (its chosen option), the arrow keys choose within a row, and Tab goes
 * row to row, on to RANDOM and to BEGIN CLONING (main.ts, `nextTabStop`), since the
 * game's own Tab is the phone's toggle.
 */

import * as THREE from 'three';
import { lightUniforms, lightUp, tankGlass } from './cloneLight';
import { VoxelCharacter } from './voxelCharacter';
import { PLAYER_NAME_MAX_LENGTH } from './identity';
import { VOICES, loadVoice, saveVoice, type VoiceId } from './voiceChange';
import {
  CREAM_COLOURS,
  EAR_STYLES,
  EYE_COLOURS,
  EYE_SHAPES,
  FUR_COLOURS,
  SIZES,
  cleanLook,
  lookParts,
  randomLook,
  type FoxLook,
} from './foxLook';

/** One choice in a row: its name, and a colour for a swatch row. */
export interface ChoiceOption {
  name: string;
  swatch?: string;
}

/** One row of the chooser: the look's key it sets, and its options in the
 *  order of foxLook.ts's list, so an option's place is the look's index. */
export interface ChoiceRow {
  key: keyof FoxLook;
  label: string;
  options: readonly ChoiceOption[];
}

/** A 0xRRGGBB colour as CSS. */
export function cssHex(n: number): string {
  return '#' + (n & 0xffffff).toString(16).padStart(6, '0');
}

export const CHOICE_ROWS: readonly ChoiceRow[] = [
  { key: 'fur', label: 'FUR', options: FUR_COLOURS.map((c) => ({ name: c.name, swatch: cssHex(c.fur) })) },
  { key: 'cream', label: 'MARKINGS', options: CREAM_COLOURS.map((c) => ({ name: c.name, swatch: cssHex(c.cream) })) },
  { key: 'eyes', label: 'EYES', options: EYE_SHAPES.map((s) => ({ name: s.name })) },
  { key: 'eyeColour', label: 'EYE COLOUR', options: EYE_COLOURS.map((c) => ({ name: c.name, swatch: c.eye })) },
  { key: 'ears', label: 'EARS', options: EAR_STYLES.map((s) => ({ name: s.name })) },
  { key: 'size', label: 'SIZE', options: SIZES.map((s) => ({ name: s.name })) },
];

/** The look with one choice changed, cleaned like any other look. */
export function withChoice(look: FoxLook, key: keyof FoxLook, index: number): FoxLook {
  return cleanLook({ ...look, [key]: index });
}

/** The look a new player starts from: the one saved on this computer if
 *  any, else one drawn at random, so two players who enter at once don't
 *  look alike. */
export function startingLook(saved: FoxLook | null, rand: () => number = Math.random): FoxLook {
  return saved ? cleanLook(saved) : randomLook(rand);
}

/** The option an arrow key (or Home / End) chooses in a row of `count`,
 *  from the option at `at`; null for any other key. Round at either end. */
export function arrowChoice(key: string, at: number, count: number): number | null {
  if (count <= 0) return null;
  switch (key) {
    case 'ArrowRight':
    case 'ArrowDown':
      return (at + 1) % count;
    case 'ArrowLeft':
    case 'ArrowUp':
      return (at - 1 + count) % count;
    case 'Home':
      return 0;
    case 'End':
      return count - 1;
    default:
      return null;
  }
}

/** The tab stop Tab (or Shift+Tab, `back`) moves to among `count` stops,
 *  from the one at `at` (-1 when the focus is on none of them). Round at
 *  either end, so the title keeps the focus. */
export function nextTabStop(count: number, at: number, back: boolean): number {
  if (count <= 0) return -1;
  if (at < 0 || at >= count) return back ? count - 1 : 0;
  return (at + (back ? count - 1 : 1)) % count;
}

/** What `focusInView` needs of an element: a focus and a place on screen. */
export interface Focusable {
  focus(options?: FocusOptions): void;
  getBoundingClientRect(): { top: number; bottom: number };
  closest(selector: string): Scrollable | null;
}
/** …and of the box it scrolls in. */
export interface Scrollable {
  getBoundingClientRect(): { top: number; bottom: number };
  scrollTop: number;
}

/** Room kept above or below an element brought into view (pixels). */
const IN_VIEW_MARGIN = 8;

/**
 * Focus `el` and bring it into view in the title's own scrolling box
 * (#welcome-content, which scrolls on a short or zoomed window), and only
 * there: a plain focus would also scroll the page behind the title, whose
 * overflow is hidden but still scrolls for a focus.
 */
export function focusInView(el: Focusable): void {
  el.focus({ preventScroll: true });
  const box = el.closest('#welcome-content');
  if (!box) return;
  const r = el.getBoundingClientRect();
  const b = box.getBoundingClientRect();
  if (r.top < b.top + IN_VIEW_MARGIN) box.scrollTop -= b.top + IN_VIEW_MARGIN - r.top;
  else if (r.bottom > b.bottom - IN_VIEW_MARGIN) box.scrollTop += r.bottom - (b.bottom - IN_VIEW_MARGIN);
}

/** What `releaseRenderer` needs of a three.js renderer. */
export interface Releasable {
  setAnimationLoop(loop: null): void;
  dispose(): void;
  forceContextLoss(): void;
  domElement: { remove(): void };
}

/** Stop a preview's renderer and give its drawing context back, each step
 *  on its own: a context half made or already lost may refuse one. */
export function releaseRenderer(r: Releasable): void {
  for (const step of [() => r.setAnimationLoop(null), () => r.dispose(), () => r.forceContextLoss(), () => r.domElement.remove()]) {
    try {
      step();
    } catch {
      /* the rest still runs */
    }
  }
}

export interface FoxChooser {
  /** The chooser's element, to put on the title. */
  element: HTMLElement;
  /** The look as chosen so far. */
  look(): FoxLook;
  /** 🏷️ The name as typed; '' where nothing was, or without a NAME box. */
  name(): string;
  /** 🎙️ The voice as chosen (saved as it is picked). */
  voice(): VoiceId;
  /** Focus the NAME box, or without one the selected choice of the first row
   *  (for a keyboard). */
  focus(): void;
  /** The chooser's tab stops in order: the NAME box, each row's chosen
   *  option, then RANDOM. */
  tabStops(): HTMLElement[];
  /** Where the preview is on the screen, or null without one: the film of the
   *  cloning goes on from there (cloningFilm.ts). */
  previewRect(): DOMRect | null;
  /** Stop the preview and free its drawing context. */
  dispose(): void;
}

const GOLD = '#f0b429';
const LABEL_COLOUR = 'rgba(220,175,90,0.85)';

/** Build the chooser: the preview, the six rows, VOICE and RANDOM.
 *  `onVoicePicked` hears each voice picked (a call on now follows it).
 *  `nameNow`: a NAME box over the rows, with the name the player has until
 *  they type one. */
export function mountFoxChooser(
  initial: FoxLook,
  { onVoicePicked, nameNow }: { onVoicePicked?: (v: VoiceId) => void; nameNow?: string } = {},
): FoxChooser {
  let look = cleanLook(initial);
  const root = document.createElement('div');
  root.id = 'fox-chooser';
  root.setAttribute('role', 'group');
  root.setAttribute('aria-label', 'Your fox');
  root.style.cssText =
    'display:flex; flex-wrap:wrap; gap:14px 18px; justify-content:center; align-items:center; ' +
    'max-width:min(720px, 94vw); margin:4px auto 2px;';

  // ── The preview: the game's own fox, turning gently, still only light ────
  const W = 200;
  const H = 230;
  const preview = document.createElement('div');
  preview.style.cssText = `width:${W}px; height:${H}px; flex:0 0 auto; border-radius:14px; ` +
    'background:radial-gradient(ellipse at 50% 60%, rgba(18,58,74,0.9), rgba(3,9,16,0.92) 72%);';
  let renderer: THREE.WebGLRenderer | null = null;
  let rig: VoxelCharacter | null = null;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(W, H);
    renderer.setClearColor(0x000000, 0);
    renderer.domElement.setAttribute('aria-hidden', 'true');
    preview.appendChild(renderer.domElement);
    const scene = new THREE.Scene();
    // The character viewer's three-point light (charview.ts).
    scene.add(new THREE.HemisphereLight(0xffffff, 0x39445a, 0.5));
    const key = new THREE.DirectionalLight(0xffffff, 2.5);
    key.position.set(3.5, 6.0, 4.5);
    scene.add(key);
    const fill = new THREE.DirectionalLight(0x9fb4d8, 0.45);
    fill.position.set(-4.0, 2.5, -1.0);
    scene.add(fill);
    const rim = new THREE.DirectionalLight(0xffffff, 1.15);
    rim.position.set(-2.5, 4.0, -4.5);
    scene.add(rim);
    rig = new VoxelCharacter(scene);
    rig.setState('idle', 0);
    const lit = lightUniforms();
    lightUp(rig, lit); // before its first look, which its colours are counted from
    rig.setLook(lookParts(look));
    const glass = tankGlass(1.5, 3.86);
    glass.position.y = 1.72;
    glass.renderOrder = 5;
    scene.add(glass);
    for (const y of [-0.2, 3.62]) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(1.53, 0.022, 8, 72), new THREE.MeshBasicMaterial({ color: 0x5dffa0 }));
      ring.rotation.x = Math.PI / 2;
      ring.position.y = y;
      scene.add(ring);
    }
    const camera = new THREE.PerspectiveCamera(30, W / H, 0.1, 50);
    camera.position.set(0, 2.1, 7.6);
    camera.lookAt(0, 1.6, 0);
    const clock = new THREE.Clock();
    const r = rig;
    const gl = renderer;
    renderer.setAnimationLoop(() => {
      r.update();
      lit.uTime.value = clock.getElapsedTime();
      // A slow sway between three-quarter views, so ears and tail show. After
      // the rig's update, which sets this rotation from its own heading.
      r.masterGroup.rotation.y = Math.sin(clock.getElapsedTime() * 0.6) * 0.55;
      gl.render(scene, camera);
    });
  } catch {
    // No WebGL for a second context, or the preview failed after it was
    // made: give back what was made, and the rows still choose, unseen.
    if (renderer) releaseRenderer(renderer);
    renderer = null;
    rig = null;
    preview.style.display = 'none';
  }
  root.appendChild(preview);

  // ── The rows ─────────────────────────────────────────────────────────────
  const rows = document.createElement('div');
  rows.style.cssText = 'display:flex; flex-direction:column; gap:7px; flex:1 1 300px; max-width:470px; text-align:left;';
  const buttons = new Map<keyof FoxLook, HTMLButtonElement[]>();
  const paint = () => {
    for (const [key, list] of buttons) {
      list.forEach((b, i) => {
        const on = look[key] === i;
        b.setAttribute('aria-checked', on ? 'true' : 'false');
        // One tab stop per row: its chosen option (the arrow keys do the rest).
        b.tabIndex = on ? 0 : -1;
        if (b.dataset.swatch) {
          b.style.boxShadow = on ? `0 0 0 2px #1a1206, 0 0 0 4px ${GOLD}` : '0 0 0 1px rgba(255,255,255,0.25)';
        } else {
          b.style.background = on ? `linear-gradient(180deg,#ffd879,${GOLD})` : 'rgba(20,14,6,0.55)';
          b.style.color = on ? '#1a1206' : '#f0d090';
        }
      });
    }
    rig?.setLook(lookParts(look));
  };
  const focusFirstRow = () => {
    const first = buttons.get(CHOICE_ROWS[0].key)?.[look[CHOICE_ROWS[0].key]];
    if (first) focusInView(first);
  };
  // 🏷️ The name other players see.
  let nameBox: HTMLInputElement | null = null;
  if (nameNow !== undefined) {
    const line = document.createElement('div');
    line.dataset.row = 'name';
    line.style.cssText = 'display:flex; align-items:center; gap:8px; flex-wrap:wrap;';
    const label = document.createElement('label');
    label.textContent = 'NAME';
    label.htmlFor = 'fox-chooser-name';
    label.style.cssText = `flex:0 0 84px; font-family:inherit; font-size:10px; font-weight:600; line-height:1.2; letter-spacing:1.5px; color:${LABEL_COLOUR};`;
    const box = document.createElement('input');
    box.type = 'text';
    box.id = 'fox-chooser-name';
    box.placeholder = nameNow;
    box.maxLength = PLAYER_NAME_MAX_LENGTH;
    box.autocomplete = 'off';
    box.spellcheck = false;
    box.title = 'The name other players see. You can change it on your SpacePhone later.';
    box.style.cssText =
      'flex:1 1 200px; min-width:0; max-width:260px; box-sizing:border-box; padding:6px 10px; font-family:inherit; font-size:13px; font-weight:600; line-height:1.2; ' +
      'color:#ffe9a8; background:rgba(10,7,3,0.75); border:1px solid rgba(240,180,41,0.4); border-radius:8px;';
    box.addEventListener('click', (e) => e.stopPropagation());
    // Enter goes on to the look, not into the station with a fox nobody
    // picked. (Held down since NEW PLAYER, or ending a word of an input
    // method, it is not meant for that.)
    box.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || e.repeat || e.isComposing) return;
      e.preventDefault();
      focusFirstRow();
    });
    line.append(label, box);
    rows.appendChild(line);
    nameBox = box;
  }
  for (const row of CHOICE_ROWS) {
    const line = document.createElement('div');
    line.dataset.row = row.key;
    line.style.cssText = 'display:flex; align-items:center; gap:8px; flex-wrap:wrap;';
    const label = document.createElement('div');
    label.textContent = row.label;
    label.id = `fox-chooser-${row.key}`;
    label.style.cssText = `flex:0 0 84px; font-family:inherit; font-size:10px; font-weight:600; line-height:1.2; letter-spacing:1.5px; color:${LABEL_COLOUR};`;
    const choices = document.createElement('div');
    choices.setAttribute('role', 'radiogroup');
    choices.setAttribute('aria-labelledby', label.id);
    choices.style.cssText = 'display:flex; gap:6px; flex-wrap:wrap; flex:1 1 200px;';
    const list: HTMLButtonElement[] = [];
    row.options.forEach((opt, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.setAttribute('role', 'radio');
      b.title = opt.name;
      b.setAttribute('aria-label', `${row.label.toLowerCase()}: ${opt.name}`);
      if (opt.swatch) {
        b.dataset.swatch = opt.swatch;
        b.style.cssText = `width:22px; height:22px; padding:0; border-radius:50%; border:none; cursor:pointer; background:${opt.swatch};`;
      } else {
        b.textContent = opt.name;
        b.style.cssText =
          'padding:4px 9px; font-family:inherit; font-size:11px; font-weight:600; line-height:1.2; letter-spacing:0.5px; border-radius:8px; ' +
          'border:1px solid rgba(240,180,41,0.4); cursor:pointer;';
      }
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        look = withChoice(look, row.key, i);
        paint();
      });
      list.push(b);
      choices.appendChild(b);
    });
    // The arrow keys choose within the row, as in any set of radio buttons.
    choices.addEventListener('keydown', (e) => {
      const to = arrowChoice(e.key, look[row.key], list.length);
      if (to === null) return;
      e.preventDefault();
      e.stopPropagation();
      look = withChoice(look, row.key, to);
      paint();
      focusInView(list[to]);
    });
    buttons.set(row.key, list);
    line.append(label, choices);
    rows.appendChild(line);
  }
  // 🎙️ The voice friends hear on a call.
  let voice: VoiceId = loadVoice();
  const voiceLine = document.createElement('div');
  voiceLine.dataset.row = 'voice';
  voiceLine.style.cssText = 'display:flex; align-items:center; gap:8px; flex-wrap:wrap;';
  const voiceLabel = document.createElement('div');
  voiceLabel.textContent = 'VOICE';
  voiceLabel.id = 'fox-chooser-voice';
  voiceLabel.title = 'The voice friends hear on a call';
  voiceLabel.style.cssText = `flex:0 0 84px; font-family:inherit; font-size:10px; font-weight:600; line-height:1.2; letter-spacing:1.5px; color:${LABEL_COLOUR};`;
  const voiceChoices = document.createElement('div');
  voiceChoices.setAttribute('role', 'radiogroup');
  voiceChoices.setAttribute('aria-labelledby', voiceLabel.id);
  voiceChoices.style.cssText = 'display:flex; gap:6px; flex-wrap:wrap; flex:1 1 200px; align-items:center;';
  const voiceButtons: HTMLButtonElement[] = [];
  const paintVoice = () => {
    voiceButtons.forEach((b, i) => {
      const on = VOICES[i].id === voice;
      b.setAttribute('aria-checked', on ? 'true' : 'false');
      b.tabIndex = on ? 0 : -1;
      b.style.background = on ? `linear-gradient(180deg,#ffd879,${GOLD})` : 'rgba(20,14,6,0.55)';
      b.style.color = on ? '#1a1206' : '#f0d090';
    });
  };
  const pickVoice = (i: number) => {
    voice = VOICES[i].id;
    saveVoice(voice);
    paintVoice();
    onVoicePicked?.(voice);
  };
  VOICES.forEach((v, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.setAttribute('role', 'radio');
    b.textContent = v.name;
    b.title = v.blurb;
    b.setAttribute('aria-label', `voice: ${v.name}, ${v.blurb}`);
    b.style.cssText =
      'padding:4px 9px; font-family:inherit; font-size:11px; font-weight:600; line-height:1.2; letter-spacing:0.5px; border-radius:8px; ' +
      'border:1px solid rgba(240,180,41,0.4); cursor:pointer;';
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      pickVoice(i);
    });
    voiceButtons.push(b);
    voiceChoices.appendChild(b);
  });
  voiceChoices.addEventListener('keydown', (e) => {
    const at = VOICES.findIndex((v) => v.id === voice);
    const to = arrowChoice(e.key, at, VOICES.length);
    if (to === null) return;
    e.preventDefault();
    e.stopPropagation();
    pickVoice(to);
    focusInView(voiceButtons[to]);
  });
  const testVoiceBtn = document.createElement('button');
  testVoiceBtn.type = 'button';
  testVoiceBtn.textContent = '▸ TEST VOICE';
  testVoiceBtn.title = 'Speak for three seconds and hear it back as friends will';
  testVoiceBtn.style.cssText =
    'padding:4px 10px; font-family:inherit; font-size:11px; font-weight:600; line-height:1.2; letter-spacing:0.5px; border-radius:8px; ' +
    'border:1px solid rgba(240,180,41,0.4); cursor:pointer; color:#f0d090; background:rgba(20,14,6,0.55);';
  testVoiceBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (testVoiceBtn.disabled) return;
    testVoiceBtn.disabled = true;
    void import('./callAudio')
      .then(({ testVoice }) => testVoice(voice, (state) => (testVoiceBtn.textContent = state)))
      .catch(() => (testVoiceBtn.textContent = 'NO MICROPHONE'))
      .finally(() => {
        testVoiceBtn.disabled = false;
        setTimeout(() => (testVoiceBtn.textContent = '▸ TEST VOICE'), 2500);
      });
  });
  voiceChoices.appendChild(testVoiceBtn);
  voiceLine.append(voiceLabel, voiceChoices);
  rows.appendChild(voiceLine);
  paintVoice();

  const random = document.createElement('button');
  random.type = 'button';
  random.id = 'fox-chooser-random';
  random.textContent = '🎲  RANDOM';
  random.style.cssText =
    'align-self:flex-start; margin-top:4px; padding:6px 16px; font-family:inherit; font-size:11px; font-weight:600; line-height:1; letter-spacing:1px; ' +
    'color:#f0d090; background:rgba(20,14,6,0.55); border:1px solid rgba(240,180,41,0.4); border-radius:10px; cursor:pointer;';
  random.addEventListener('click', (e) => {
    e.stopPropagation();
    look = randomLook();
    paint();
  });
  rows.appendChild(random);
  root.appendChild(rows);
  paint();

  return {
    element: root,
    look: () => ({ ...look }),
    name: () => nameBox?.value.trim() ?? '',
    focus: () => {
      if (nameBox) focusInView(nameBox);
      else focusFirstRow();
    },
    tabStops: () => [
      ...(nameBox ? [nameBox] : []),
      ...CHOICE_ROWS.map((row) => buttons.get(row.key)?.[look[row.key]]).filter((b): b is HTMLButtonElement => !!b),
      ...[voiceButtons[VOICES.findIndex((v) => v.id === voice)], testVoiceBtn].filter((b): b is HTMLButtonElement => !!b),
      random,
    ],
    voice: () => voice,
    previewRect: () => (renderer ? preview.getBoundingClientRect() : null),
    dispose: () => {
      if (renderer) releaseRenderer(renderer);
      renderer = null;
      rig = null;
    },
  };
}
