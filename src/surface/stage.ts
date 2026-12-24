// The stage shell: renderer, camera, one continuous position along the current
// model's stops, the tour, and the walk-inside camera. What is drawn lives in
// quotient.ts (glued square boards) and cells.ts (hex and hyperbolic boards).

import * as THREE from 'three';
import { grainTexture } from './chalk';
import { createCellModel } from './cells';
import type { Model, Pick, StageBoard, Stop, View } from './model';
import { createQuotientModel } from './quotient';
import { createSkinModel } from './solid';

export type { StageBoard, Stop, View, Pick } from './model';

const FIT = 1.5;                  // model radius on stage at the base camera distance
const BASE = 5.5;
const FOV = 32;

export interface StageOptions {
  autoplay?: boolean;
  initialView?: View;             // 'surface' opens on the last stop of any board
  autoSpin?: number;              // radians / second while idle
  still?: boolean;                // reduced motion: no moving pieces, cuts between stops
  small?: boolean;                // dock or phone: fewer copies, smaller textures
  onView?(view: View): void;      // the stop being shown or approached changed
  onPosition?(pos: number): void; // continuous position along the stops
}

export interface Stage {
  setBoard(board: StageBoard): void;
  repaint(): void;
  stops(): Stop[];
  view(): View;
  position(): number;
  setView(view: View, animate?: boolean): void;
  setPosition(pos: number): void; // scrub
  setInside(on: boolean): void;
  inside(): boolean;
  setAutoplay(on: boolean): void;
  autoplaying(): boolean;
  setInsets(left: number, right: number, top: number, bottom: number): void;   // px covered by page furniture
  pick(clientX: number, clientY: number): Pick | null;
  destroy(): void;
}

const ease = (x: number) => { const c = Math.min(1, Math.max(0, x)); return c * c * (3 - 2 * c); };

export function createStage(canvas: HTMLCanvasElement, opts: StageOptions = {}): Stage {
  const autoSpin = opts.autoSpin ?? 0.12;
  const small = opts.small ?? false;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(FOV, 1, 0.02, 80);
  const orbit = new THREE.Group();
  const body = new THREE.Group();
  orbit.add(body);
  scene.add(orbit);
  const grain = grainTexture();
  const raycaster = new THREE.Raycaster();

  // chalk dust hanging in the room
  const dustGeom = new THREE.BufferGeometry();
  const dust = new Float32Array(180 * 3);
  for (let i = 0; i < dust.length; i++) dust[i] = (Math.random() - 0.5) * (i % 3 === 0 ? 11 : 6.5);
  dustGeom.setAttribute('position', new THREE.BufferAttribute(dust, 3));
  const dustMat = new THREE.PointsMaterial({ color: 0xf1ecdd, size: 1.6, sizeAttenuation: false, transparent: true, opacity: 0.22, depthWrite: false });
  const motes = new THREE.Points(dustGeom, dustMat);
  if (!small) scene.add(motes);

  let model: Model | null = null;
  let board: StageBoard | null = null;
  let pos = 0;
  let target = 0;                 // index of the stop shown or approached
  let tween: { from: number; to: number; t: number; dur: number } | null = null;
  let autoplay = opts.autoplay ?? false;
  let tourDir = 1, holdLeft = 0;
  let inside = false, insideK = 0;
  let yaw = -0.5, pitch = 0.62, yawVel = 0, pitchVel = 0;
  let lookYaw = 0, lookPitch = 0;
  let dragging = false, idleSince = 0;
  let time = 0, last = performance.now(), raf = 0, onScreen = true;
  let insets = [0, 0, 0, 0];
  let distance = BASE;

  function approach(i: number, animate: boolean, limit = 99): void {
    target = i;
    holdLeft = model!.stops[i].hold;
    if (!animate || opts.still) { pos = i; tween = null; }
    else {
      let dur = 0;
      const lo = Math.min(pos, i), hi = Math.max(pos, i);
      for (let k = 1; k < model!.stops.length; k++) {
        dur += Math.max(0, Math.min(hi, k) - Math.max(lo, k - 1)) * model!.stops[k].travel;
      }
      tween = dur > 0.01 ? { from: pos, to: i, t: 0, dur: Math.min(limit, Math.max(0.4, dur)) } : null;
      if (!tween) pos = i;
    }
    opts.onView?.(model!.stops[i].id);
    opts.onPosition?.(pos);
  }

  function advance(dt: number): void {
    if (tween) {
      tween.t += dt / tween.dur;
      pos = tween.from + (tween.to - tween.from) * ease(tween.t);
      if (tween.t >= 1) { pos = tween.to; tween = null; }
      opts.onPosition?.(pos);
      return;
    }
    if (!autoplay || inside || dragging || !model || model.stops.length < 2) return;
    holdLeft -= dt;
    if (holdLeft > 0) return;
    if (target + tourDir < 0 || target + tourDir >= model.stops.length) tourDir = -tourDir;
    approach(target + tourDir, true);
  }

  function resize(): void {
    const w = canvas.clientWidth || 1, h = canvas.clientHeight || 1;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    const [l, r, t, b] = insets;
    const fw = Math.max(120, w - l - r), fh = Math.max(120, h - t - b);
    // the base distance frames the model in a square; widen it to the free area
    distance = BASE * Math.max(h / fh, h / fw);
    camera.setViewOffset(w, h, w / 2 - (l + fw / 2), h / 2 - (t + fh / 2), w, h);
    camera.updateProjectionMatrix();
    if (model) draw(performance.now(), 0);      // resizing clears the canvas
  }

  const qOrbit = new THREE.Quaternion(), qIn = new THREE.Quaternion(), look = new THREE.Matrix4();
  const pIn = new THREE.Vector3(), ahead = new THREE.Vector3(), up = new THREE.Vector3();

  function draw(now: number, dt: number): void {
    if (!model) return;
    if (!opts.still) time += dt;
    advance(dt);
    if (!opts.still && dt > 0 && board?.tick?.(dt)) model.repaint();
    insideK = opts.still ? Number(inside) : inside ? Math.min(1, insideK + dt / 1.8) : Math.max(0, insideK - dt / 1.4);
    const k = ease(insideK);

    if (!dragging) {
      yawVel *= 0.94; pitchVel *= 0.9;
      yaw += yawVel; pitch += pitchVel;
      if (now - idleSince > 1200) yaw += autoSpin * dt * (1 - k);
    }
    pitch = Math.max(-1.2, Math.min(1.4, pitch));
    orbit.rotation.set(pitch, yaw, 0, 'XYZ');

    const { center, radius } = model.update({ pos, inside: k, dt: opts.still ? 0 : dt, time });
    const scale = FIT / radius;
    body.scale.setScalar(scale);
    body.position.copy(center).multiplyScalar(-scale);
    motes.rotation.y = time * 0.012;
    dustMat.opacity = 0.22 * (1 - 0.5 * k);

    camera.position.set(0, 0, distance);
    camera.quaternion.identity();
    let fov = FOV;
    if (k > 0) {
      const pose = model.insidePose(time, lookYaw, lookPitch);
      scene.updateMatrixWorld();
      ahead.copy(pose.eye).add(pose.look);
      pIn.copy(pose.eye).applyMatrix4(body.matrixWorld);
      ahead.applyMatrix4(body.matrixWorld);
      up.set(0, 1, 0).transformDirection(body.matrixWorld);
      qIn.setFromRotationMatrix(look.lookAt(pIn, ahead, up));
      camera.position.lerp(pIn, k);
      camera.quaternion.copy(qOrbit.identity().slerp(qIn, k));
      fov = FOV + (68 - FOV) * k;
    }
    if (Math.abs(camera.fov - fov) > 1e-3) { camera.fov = fov; camera.updateProjectionMatrix(); }
    renderer.render(scene, camera);
  }

  function frame(now: number): void {
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (onScreen && !document.hidden) draw(now, dt);
  }

  let lastX = 0, lastY = 0;
  const onDown = (e: PointerEvent) => {
    dragging = true; lastX = e.clientX; lastY = e.clientY;
    canvas.setPointerCapture(e.pointerId);
  };
  const onMove = (e: PointerEvent) => {
    if (!dragging) return;
    const dx = e.clientX - lastX, dy = e.clientY - lastY;
    lastX = e.clientX; lastY = e.clientY;
    if (inside) {
      lookYaw += dx * 0.004;
      lookPitch = Math.max(-0.7, Math.min(0.5, lookPitch + dy * 0.003));
      return;
    }
    yawVel = dx * 0.008; pitchVel = dy * 0.006;
    yaw += yawVel; pitch += pitchVel;
  };
  const onUp = () => { dragging = false; idleSince = performance.now(); };
  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerup', onUp);
  canvas.addEventListener('pointercancel', onUp);
  // phones: a vertical swipe still scrolls the page, a sideways one turns the board
  canvas.style.touchAction = small ? 'none' : 'pan-y';

  const ro = new ResizeObserver(resize);
  ro.observe(canvas);
  const io = new IntersectionObserver(es => { onScreen = es.some(e => e.isIntersecting); });
  io.observe(canvas);
  raf = requestAnimationFrame(frame);

  return {
    setBoard(next) {
      const was = board, wasInside = inside, keep = model ? model.stops[target].id : opts.initialView;
      model?.dispose();
      if (model) body.remove(model.group);
      board = next;
      model = next.kind === 'quotient' ? createQuotientModel(next, grain, small)
        : next.kind === 'skin' ? createSkinModel(next, grain) : createCellModel(next, grain);
      body.add(model.group);
      model.repaint();
      // same surface, another game: stay where we are. A new board opens at its first stop
      const same = was !== null && was.kind === next.kind && was.name === next.name;
      const found = model.stops.findIndex(s => s.id === keep);
      const lastStop = model.stops.length - 1;
      const start = wasInside ? model.insideStop : same || !autoplay ? (found >= 0 ? found : keep === 'surface' ? lastStop : 0) : 0;
      tourDir = 1;
      if (same && found >= 0) { target = found; pos = Math.min(pos, lastStop); }
      else approach(start, false);
    },
    repaint: () => model?.repaint(),
    stops: () => model?.stops ?? [],
    view: () => model?.stops[target].id ?? 'board',
    position: () => pos,
    setView(view, animate = true) {
      const i = model?.stops.findIndex(s => s.id === view) ?? -1;
      if (i < 0) return;
      if (inside && i !== model!.insideStop) inside = false;
      approach(i, animate, 3);
    },
    setPosition(p) {
      if (!model) return;
      tween = null;
      inside = false;
      pos = Math.min(model.stops.length - 1, Math.max(0, p));
      const near = Math.round(pos);
      if (near !== target) { target = near; opts.onView?.(model.stops[near].id); }
      holdLeft = model.stops[near].hold;
      opts.onPosition?.(pos);
    },
    setInside(on) {
      inside = on;
      lookYaw = lookPitch = 0;
      if (on && model) approach(model.insideStop, true, 1.6);
    },
    inside: () => inside,
    setAutoplay(on) { autoplay = on; if (on) holdLeft = Math.min(holdLeft, 0.6); },
    autoplaying: () => autoplay,
    setInsets(l, r, t, b) { insets = [l, r, t, b]; resize(); },
    pick(x, y) {
      if (!model) return null;
      const rect = canvas.getBoundingClientRect();
      const ndc = new THREE.Vector2(((x - rect.left) / rect.width) * 2 - 1, 1 - ((y - rect.top) / rect.height) * 2);
      scene.updateMatrixWorld();
      raycaster.setFromCamera(ndc, camera);
      return model.pick(raycaster, ndc, camera);
    },
    destroy() {
      cancelAnimationFrame(raf);
      ro.disconnect(); io.disconnect();
      model?.dispose();
      grain.dispose(); dustGeom.dispose(); dustMat.dispose();
      renderer.dispose();
    },
  };
}
