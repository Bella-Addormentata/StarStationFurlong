/**
 * 📞 A fox on a call, drawn for the desk's amber tube (Dorkmo 2026-12-19:
 * the friend sees your own fox, moved by your face and voice). The game's
 * own fox (voxelCharacter.ts) in its look and outfit, head and shoulders,
 * posed from a call's face (calls.ts), drawn by one small shared renderer
 * and turned into 160 × 120 amber pixels the way the webcam's picture is
 * (deskCamera.ts amberize).
 */

import * as THREE from 'three';
import type { FacePose } from './callCore';
import { amberize, CAM_H, CAM_W } from './deskCamera';
import { DEFAULT_LOOK, lookFromArray, lookParts } from './foxLook';
import { getOutfitById } from './outfits';
import { VoxelCharacter } from './voxelCharacter';

/** The fox is drawn at twice the tube's size, then shrunk: cleaner lines. */
const RW = CAM_W * 2;
const RH = CAM_H * 2;

let renderer: THREE.WebGLRenderer | null = null;
let rendererFailed = false;
let users = 0;

function sharedRenderer(): THREE.WebGLRenderer | null {
  if (renderer || rendererFailed) return renderer;
  try {
    const canvas = document.createElement('canvas');
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, preserveDrawingBuffer: true });
    renderer.setPixelRatio(1);
    renderer.setSize(RW, RH, false);
    renderer.setClearColor(0x0d0904, 1);
  } catch {
    rendererFailed = true;
    renderer = null;
  }
  return renderer;
}

/** One fox's portrait: make one per face on the screen. */
export class CallFox {
  /** CAM_W × CAM_H, amber. */
  readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D | null;
  private readonly grab: HTMLCanvasElement;
  private readonly gctx: CanvasRenderingContext2D | null;
  private scene: THREE.Scene | null = null;
  private rig: VoxelCharacter | null = null;
  private camera: THREE.PerspectiveCamera | null = null;
  private readonly head1 = new THREE.Vector3();
  private framedSize = 0;
  private dressed = '';
  private phone = false;
  private gone = false;

  constructor() {
    users++;
    this.canvas = document.createElement('canvas');
    this.canvas.width = CAM_W;
    this.canvas.height = CAM_H;
    this.ctx = this.canvas.getContext('2d');
    this.grab = document.createElement('canvas');
    this.grab.width = CAM_W;
    this.grab.height = CAM_H;
    this.gctx = this.grab.getContext('2d', { willReadFrequently: true });
    if (this.ctx) {
      this.ctx.fillStyle = '#0d0904';
      this.ctx.fillRect(0, 0, CAM_W, CAM_H);
    }
  }

  private build(): boolean {
    if (this.rig) return true;
    if (!sharedRenderer()) return false;
    const scene = new THREE.Scene();
    // The character viewer's light (foxChooser.ts), the key a little lower:
    // a face lit from the front reads best in two-tone amber.
    scene.add(new THREE.HemisphereLight(0xffffff, 0x39445a, 0.7));
    const key = new THREE.DirectionalLight(0xffffff, 2.4);
    key.position.set(2.0, 3.5, 6.0);
    scene.add(key);
    const rim = new THREE.DirectionalLight(0xffffff, 1.0);
    rim.position.set(-2.5, 4.0, -4.5);
    scene.add(rim);
    const rig = new VoxelCharacter(scene);
    rig.setState('idle', 0);
    rig.update();
    // Where the head is on a fox of size 1 (the rig scales from its feet).
    this.head1.copy(rig.headWorldPosition(new THREE.Vector3())).divideScalar(Math.max(0.01, rig.getDrawnSize()));
    this.scene = scene;
    this.rig = rig;
    this.camera = new THREE.PerspectiveCamera(26, RW / RH, 0.1, 50);
    this.frameHead();
    return true;
  }

  /** Head and shoulders, the skull a little above the middle, whatever the
   *  fox's size (a TINY fox and a TALL one fill the picture alike). */
  private frameHead(): void {
    const s = this.rig!.getDrawnSize();
    if (s === this.framedSize) return;
    this.framedSize = s;
    const h = this.head1;
    this.camera!.position.set(0, (h.y + 0.2) * s, (h.z + 4.6) * s);
    this.camera!.lookAt(0, (h.y + 0.02) * s, h.z * s);
  }

  /** Dress the fox: its look (six numbers, callCore.ts) and outfit id. */
  setFox(look: number[] | null, outfit: string): void {
    const key = `${look?.join(',') ?? '-'}|${outfit}`;
    if (key === this.dressed || !this.build()) return;
    this.dressed = key;
    this.rig!.setLook(lookParts(look ? lookFromArray(look) : { ...DEFAULT_LOOK }));
    const o = getOutfitById(outfit);
    if (o && o.id !== 'default') this.rig!.setOutfit(o);
    else this.rig!.clearOutfit();
  }

  /** Draw the fox in this pose. `mirror` for your own fox (as a mirror shows you). */
  draw(pose: FacePose, opts: { mirror?: boolean } = {}): void {
    if (this.gone || !this.ctx || !this.gctx) return;
    const gl = sharedRenderer();
    if (!gl || !this.build()) {
      this.drawNoFox();
      return;
    }
    const rig = this.rig!;
    rig.setCallFace(pose);
    if (pose.phone !== this.phone) {
      this.phone = pose.phone;
      rig.setPhoneToEar(pose.phone);
    }
    rig.update();
    rig.masterGroup.rotation.y = 0;
    this.frameHead();
    gl.render(this.scene!, this.camera!);
    const g = this.gctx;
    g.save();
    if (opts.mirror) {
      g.translate(CAM_W, 0);
      g.scale(-1, 1);
    }
    g.drawImage(gl.domElement, 0, 0, RW, RH, 0, 0, CAM_W, CAM_H);
    g.restore();
    const img = g.getImageData(0, 0, CAM_W, CAM_H);
    amberize(img.data, CAM_W, CAM_H);
    this.ctx.putImageData(img, 0, 0);
  }

  private drawNoFox(): void {
    const c = this.ctx!;
    c.fillStyle = '#0d0904';
    c.fillRect(0, 0, CAM_W, CAM_H);
    c.fillStyle = '#7a4a10';
    c.beginPath();
    c.arc(CAM_W / 2, CAM_H / 2 - 6, 26, 0, Math.PI * 2);
    c.fill();
    c.fillRect(CAM_W / 2 - 40, CAM_H / 2 + 24, 80, 40);
  }

  dispose(): void {
    if (this.gone) return;
    this.gone = true;
    this.scene?.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      m.geometry?.dispose();
      const mats = Array.isArray(m.material) ? m.material : [m.material];
      for (const mat of mats) {
        (mat as THREE.MeshBasicMaterial).map?.dispose();
        mat?.dispose();
      }
    });
    this.scene = null;
    this.rig = null;
    users--;
    if (users <= 0 && renderer) {
      renderer.dispose();
      renderer.forceContextLoss();
      renderer = null;
      users = 0;
    }
  }
}
