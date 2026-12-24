// Stage model for boards made of polygon cells: the flat Glinski hexagon, and
// patches of the hyperbolic plane.
//
// A hyperbolic cell is stored on the hyperboloid Z^2 - X^2 - Y^2 = 1. Recentring
// the board is a Lorentz boost, and the three views are one family of central
// projections of that sheet, applied in the vertex shader:
//   d = 1        from (0, 0, -1): the Poincare disk, angles true
//   d = 0        from the origin: the Klein disk, straight lines straight
//   h = 0 -> 1   the Klein disk sliding back out along the same rays onto the
//                hyperboloid itself
// Klein from the inside is exact: an eye above a floor in hyperbolic space sees
// the floor as a Klein disk, which is the picture insidePose() stands in.

import * as THREE from 'three';
import { CHALK } from './chalk';
import type { CellBoard, CellPiece, CellShape, Mark, Model, Stop } from './model';
import { createPieceSet, standMatrix } from './pieces';

const DISC = 1.4;           // disk radius on the stage
const BOWL = 0.27;          // hyperboloid scale on the stage
const Z_CUT = 6.8;          // hyperboloid height where the sheet dissolves
const FINE = 120;           // cells with centres below this height get smooth edges
const MARK: Record<Mark, number> = { selected: 1, dest: 2, capture: 3, check: 4, last: 5, rider1: 6, rider2: 7, rider3: 8, open: 9, near: 10, flag: 11, shut: 12 };

type P3 = [number, number, number];   // hyperboloid (X, Y, Z), or flat (x, z, 1)
const smooth = (x: number) => { const c = Math.min(1, Math.max(0, x)); return c * c * (3 - 2 * c); };

// Disk y points up the board; stage z points toward the viewer.
function lift(hyperbolic: boolean, p: readonly [number, number]): P3 {
  if (!hyperbolic) return [p[0], p[1], 1];
  const r2 = p[0] * p[0] + p[1] * p[1], k = 1 / (1 - r2);
  return [2 * p[0] * k, -2 * p[1] * k, (1 + r2) * k];
}
const unit = (p: P3): P3 => {
  const s = 1 / Math.sqrt(Math.max(1e-12, p[2] * p[2] - p[0] * p[0] - p[1] * p[1]));
  return [p[0] * s, p[1] * s, p[2] * s];
};
const mdot = (a: P3, b: P3) => a[2] * b[2] - a[0] * b[0] - a[1] * b[1];

export function createCellModel(b: CellBoard, grain: THREE.Texture): Model {
  const g = b.geometry, hyp = g.hyperbolic;
  const group = new THREE.Group();
  const stops: Stop[] = hyp
    ? [
      { id: 'poincare', label: 'Poincare disk', hold: 5, travel: 0 },
      { id: 'klein', label: 'Klein disk', hold: 3, travel: 3 },
      { id: 'hyperboloid', label: 'Hyperboloid', hold: 5, travel: 4 },
    ]
    : [{ id: 'board', label: 'Board', hold: 5, travel: 0 }];

  // flat boards are scaled to the stage once
  const flatR = hyp ? 1 : Math.max(...g.shapes.flatMap(s => s.ring.map(p => Math.hypot(p[0], p[1]))));
  const k = hyp ? 1 : DISC / flatR;
  const centers = g.shapes.map(s => lift(hyp, [s.center[0] * k, s.center[1] * k]));
  const cellSize = g.cell * k;

  // ---- mesh: centre, inner ring, outer ring per cell ----
  const pos: number[] = [], rim: number[] = [], tone: number[] = [], loc: number[] = [], core: number[] = [], index: number[] = [];
  const first: number[] = [];
  // A cell that is not star-shaped about its centre: a rim of constant width
  // around a triangulated middle. rim runs 1 at the edge to 0.7 at the inset.
  function irregular(s: CellShape, si: number, base: number, reach: number): void {
    const n = s.ring.length, turn = Math.sign(THREE.ShapeUtils.area(s.ring.map(p => new THREE.Vector2(...p))));
    const inset = s.ring.map((p, i) => {
      const a = s.ring[(i + n - 1) % n], c = s.ring[(i + 1) % n];
      const l1 = Math.hypot(p[0] - a[0], p[1] - a[1]), l2 = Math.hypot(c[0] - p[0], c[1] - p[1]);
      const n1 = [-(p[1] - a[1]) / l1 * turn, (p[0] - a[0]) / l1 * turn], n2 = [-(c[1] - p[1]) / l2 * turn, (c[0] - p[0]) / l2 * turn];
      const d = (0.3 * reach) / (1 + n1[0] * n2[0] + n1[1] * n2[1]);
      return new THREE.Vector2(p[0] + (n1[0] + n2[0]) * d, p[1] + (n1[1] + n2[1]) * d);
    });
    const push = (x: number, y: number, r: number) => {
      pos.push(x * k, y * k, 1); rim.push(r); tone.push(s.tone);
      loc.push((x - s.center[0]) / reach + si * 0.37, (y - s.center[1]) / reach + si * 0.71);
      core.push((x - s.center[0]) / reach, (y - s.center[1]) / reach);
    };
    for (const p of s.ring) push(p[0], p[1], 1);
    for (const p of inset) push(p.x, p.y, 0.7);
    for (let i = 0; i < n; i++) { const j = (i + 1) % n; index.push(base + i, base + j, base + n + i, base + n + i, base + j, base + n + j); }
    for (const f of THREE.ShapeUtils.triangulateShape(inset, [])) index.push(...f.map(v => base + n + v));
  }
  g.shapes.forEach((s, si) => {
    const base = pos.length / 3;
    first.push(base);
    if (s.reach) { irregular(s, si, base, s.reach); return; }
    const c = centers[si];
    const push = (p: P3, r: number, a: number) => {
      pos.push(...p); rim.push(r); tone.push(s.tone); loc.push(Math.cos(a) * r + si * 0.37, Math.sin(a) * r + si * 0.71); core.push(r, 0);
    };
    push(c, 0, 0);
    const corners = s.ring.map(p => lift(hyp, [p[0] * k, p[1] * k]));
    const fine = hyp && c[2] < FINE ? 4 : 1;
    const ring = corners.flatMap((p, i) => {
      const q = corners[(i + 1) % corners.length];
      return Array.from({ length: fine }, (_, j) => (j ? unit([
        p[0] + (q[0] - p[0]) * j / fine, p[1] + (q[1] - p[1]) * j / fine, p[2] + (q[2] - p[2]) * j / fine,
      ]) : p));
    });
    const m = ring.length;
    ring.forEach((p, i) => {
      const half: P3 = [(p[0] + c[0]) / 2, (p[1] + c[1]) / 2, (p[2] + c[2]) / 2];
      push(hyp ? between(c, p, 0.5) : half, 0.5, (i / m) * Math.PI * 2);
    });
    ring.forEach((p, i) => push(p, 1, (i / m) * Math.PI * 2));
    for (let i = 0; i < m; i++) {
      const j = (i + 1) % m, a = base + 1 + i, a2 = base + 1 + j, o = a + m, o2 = a2 + m;
      index.push(base, a, a2, a, o, a2, a2, o, o2);
    }
  });
  first.push(pos.length / 3);
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geom.setAttribute('aRim', new THREE.Float32BufferAttribute(rim, 1));
  geom.setAttribute('aTone', new THREE.Float32BufferAttribute(tone, 1));
  geom.setAttribute('aLoc', new THREE.Float32BufferAttribute(loc, 2));
  geom.setAttribute('aCore', new THREE.Float32BufferAttribute(core, 2));   // length: 0 at the centre, 1 at the nearest edge
  const mark = new THREE.BufferAttribute(new Float32Array(pos.length / 3), 1);
  geom.setAttribute('aMark', mark);
  geom.setIndex(index);

  const uniforms = {
    grain: { value: grain }, uBoost: { value: new THREE.Matrix3() }, uD: { value: 1 }, uH: { value: 0 }, uCut: { value: 1e9 }, uK: { value: DISC },
    uFadeC: { value: new THREE.Vector3() }, uFade: { value: new THREE.Vector2(90, 100) },
  };
  const mat = new THREE.ShaderMaterial({
    side: THREE.DoubleSide, uniforms, transparent: true,
    defines: hyp ? { HYPERBOLIC: 1 } : {},
    vertexShader: /* glsl */`
      uniform mat3 uBoost; uniform float uD, uH, uK;
      attribute float aRim, aTone, aMark; attribute vec2 aLoc, aCore;
      varying float vRim, vTone, vMark, vZ; varying vec2 vLoc, vCore; varying vec3 vN, vV, vP;
      void main() {
        vRim = aRim; vTone = aTone; vMark = aMark; vLoc = aLoc; vCore = aCore; vZ = 1.0;
        vec3 p, n = vec3(0.0, 1.0, 0.0);
        #ifdef HYPERBOLIC
          vec3 q = uBoost * position;
          float s = mix(1.0 / (q.z + uD), pow(q.z, uH - 1.0), step(0.0001, uH));
          p = vec3(q.x * s, uH > 0.0 ? q.z * s - 1.0 : 0.0, q.y * s) * uK;
          n = normalize(mix(n, normalize(vec3(-q.x, q.z, -q.y)), uH));
          vZ = q.z;
        #else
          p = vec3(position.x, 0.0, position.y);
        #endif
        vP = p;
        vN = normalMatrix * n;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        vV = mv.xyz;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */`
      uniform sampler2D grain; uniform float uH, uCut; uniform vec3 uFadeC; uniform vec2 uFade;
      varying float vRim, vTone, vMark, vZ; varying vec2 vLoc, vCore; varying vec3 vN, vV, vP;
      const vec3 DARK = vec3(0.150, 0.198, 0.185), CHALKY = vec3(0.945, 0.925, 0.867);
      const vec3 ORANGE = vec3(1.0, 0.584, 0.345), YELLOW = vec3(0.957, 0.839, 0.451), PINK = vec3(0.949, 0.604, 0.557);
      const vec3 BLUE = vec3(0.561, 0.773, 0.914), GREEN = vec3(0.647, 0.839, 0.620);
      void main() {
        vec2 g = texture2D(grain, vLoc * 0.55).rg;
        float solid = 1.0 - smoothstep(uCut * 0.6, uCut, vZ);
        if (solid < 0.995 && solid <= g.r) discard;
        float alpha = 1.0 - smoothstep(uFade.x, uFade.y, distance(vP, uFadeC));
        if (alpha < 0.004) discard;
        float px = fwidth(vRim);                       // cells per pixel: 1 = too small to resolve
        float fill = vTone < 0.5 ? 0.42 + 0.36 * g.g : vTone < 1.5 ? 0.15 + 0.17 * g.g : 0.0;
        fill = mix(fill, 0.28, smoothstep(0.35, 1.0, px));
        vec3 c = mix(DARK, CHALKY, fill);
        if (vMark > 0.5) {
          if (vMark < 1.5) c = mix(c, ORANGE, 0.75);
          else if (vMark < 2.5) c = mix(c, YELLOW, 1.0 - smoothstep(0.26, 0.26 + max(px, 0.02), length(vCore)));
          else if (vMark < 3.5) c = mix(c, PINK, smoothstep(0.55, 0.6, length(vCore)) * 0.9);
          else if (vMark < 4.5) c = mix(c, PINK, 0.8);
          else if (vMark < 5.5) c = mix(c, ORANGE, 0.55);
          else if (vMark < 8.5) c = mix(DARK, vMark < 6.5 ? ORANGE : vMark < 7.5 ? BLUE : GREEN, 0.7 + 0.3 * g.g);
          else if (vMark < 10.5) c = mix(DARK * 0.85, YELLOW, vMark < 9.5 ? 0.0 : 1.0 - smoothstep(0.16, 0.16 + max(px, 0.02), length(vCore)));
          else c = mix(mix(DARK, CHALKY, 0.4 + 0.2 * g.g), ORANGE, vMark > 11.5 ? 0.0 : 1.0 - smoothstep(0.42, 0.42 + max(px, 0.02), length(vCore)));
        }
        float w = max(0.045, px * 0.9);
        float line = smoothstep(1.0 - w - px, 1.0 - w * 0.5, vRim) * (1.0 - smoothstep(0.3, 0.9, px));
        c = mix(c, CHALKY, line * (0.35 + 0.45 * g.r));
        vec3 n = normalize(vN), v = normalize(-vV);
        if (dot(n, v) < 0.0) { n = -n; c = c * vec3(0.60, 0.80, 0.98) + vec3(0.0, 0.015, 0.035); }
        c *= mix(0.55, 1.1, smoothstep(-0.35, 0.95, dot(n, normalize(vec3(-0.35, 0.75, 0.6)))));
        c = mix(c, CHALKY, uH * 0.7 * pow(1.0 - abs(dot(n, v)), 4.0));
        gl_FragColor = vec4(c, alpha);
      }`,
  });
  const mesh = new THREE.Mesh(geom, mat);
  mesh.frustumCulled = false;
  group.add(mesh);

  // horizon circle, or the outer wall of a flat board
  const wallMat = new THREE.MeshBasicMaterial({ transparent: true });
  wallMat.color.setStyle(CHALK.white, THREE.LinearSRGBColorSpace);
  const walls = new THREE.Group();
  if (hyp) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(DISC, 0.009, 6, 160), wallMat);
    ring.rotation.x = Math.PI / 2;
    walls.add(ring);
  } else {
    const count = new Map<string, [P3, P3, number]>();
    for (const s of g.shapes) s.ring.forEach((p, i) => {
      const q = s.ring[(i + 1) % s.ring.length];
      const id = `${Math.round((p[0] + q[0]) * 50)},${Math.round((p[1] + q[1]) * 50)}`;
      const was = count.get(id);
      count.set(id, [lift(false, [p[0] * k, p[1] * k]), lift(false, [q[0] * k, q[1] * k]), (was?.[2] ?? 0) + 1]);
    });
    for (const [p, q, times] of count.values()) {
      if (times > 1) continue;
      const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
      const m = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, len + 0.02, 6), wallMat);
      m.position.set((p[0] + q[0]) / 2, 0, (p[1] + q[1]) / 2);
      m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(q[0] - p[0], 0, q[1] - p[1]).normalize());
      walls.add(m);
    }
  }
  group.add(walls);

  // ---- projection, mirrored from the shader for pieces and picking ----
  let D = 1, H = 0, K = DISC, cut = 1e9;
  let view: P3 = [0, 0, 1];                      // board point at the centre of the disk
  const boost = new Float64Array(9);             // row-major
  function setView(c: P3): void {
    view = unit(c);
    const [x, y, z] = view, w = 1 / (1 + z);
    boost.set([1 + x * x * w, x * y * w, -x, x * y * w, 1 + y * y * w, -y, -x, -y, z]);
    uniforms.uBoost.value.set(...(Array.from(boost) as [number, number, number, number, number, number, number, number, number]));
  }
  function world(p: P3): [number, number, number, number] {   // xyz + hyperboloid height
    if (!hyp) return [p[0], 0, p[1], 1];
    const X = boost[0] * p[0] + boost[1] * p[1] + boost[2] * p[2];
    const Y = boost[3] * p[0] + boost[4] * p[1] + boost[5] * p[2];
    const Z = boost[6] * p[0] + boost[7] * p[1] + boost[8] * p[2];
    const s = H > 0 ? Z ** (H - 1) : 1 / (Z + D);
    return [X * s * K, H > 0 ? (Z * s - 1) * K : 0, Y * s * K, Z];
  }
  // unit tangent at p toward q
  function toward(p: P3, q: P3): P3 {
    if (!hyp) { const l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1; return [(q[0] - p[0]) / l, (q[1] - p[1]) / l, 0]; }
    const m = mdot(p, q);
    const t: P3 = [q[0] - m * p[0], q[1] - m * p[1], q[2] - m * p[2]];
    const l = Math.sqrt(Math.max(1e-12, t[0] * t[0] + t[1] * t[1] - t[2] * t[2]));
    return [t[0] / l, t[1] / l, t[2] / l];
  }
  const step = (p: P3, t: P3, e: number): P3 => {
    const q: P3 = [p[0] + t[0] * e, p[1] + t[1] * e, p[2] + t[2] * e];
    return hyp ? unit(q) : q;
  };
  function between(p: P3, q: P3, s: number): P3 {
    if (!hyp) return [p[0] + (q[0] - p[0]) * s, p[1] + (q[1] - p[1]) * s, 1];
    const d = Math.acosh(Math.max(1, mdot(p, q)));
    if (d < 1e-6) return p;
    const a = Math.sinh((1 - s) * d) / Math.sinh(d), c = Math.sinh(s * d) / Math.sinh(d);
    return unit([p[0] * a + q[0] * c, p[1] * a + q[1] * c, p[2] * a + q[2] * c]);
  }
  const FAR_WHITE: P3 = hyp ? unit([0, -20, Math.sqrt(401)]) : [0, -50, 1];
  const FAR_BLACK: P3 = hyp ? unit([0, 20, Math.sqrt(401)]) : [0, 50, 1];

  // ---- pieces ----
  const set = createPieceSet<{ cell: number }>(grain);
  group.add(set.group);
  let list: CellPiece[] = [];
  const M = new THREE.Matrix4();
  function stand(p: P3, type: CellPiece['type'], ink: CellPiece['ink'], cell: number): void {
    const o = world(p);
    if (o[3] > cut * 0.8) return;
    const f = toward(p, ink === 'white' ? FAR_WHITE : FAR_BLACK);
    // a second tangent, perpendicular in the board's own metric
    const side: P3 = hyp ? cross(p, f) : [-f[1], f[0], 0];
    const E = 0.02;
    const a = world(step(p, f, E)), c = world(step(p, side, E));
    const fa = [a[0] - o[0], a[1] - o[1], a[2] - o[2]], sa = [c[0] - o[0], c[1] - o[1], c[2] - o[2]];
    const la = Math.hypot(...(fa as P3)) / E, ls = Math.hypot(...(sa as P3)) / E;
    const size = Math.min(Math.sqrt(la * ls), 1.4 * Math.min(la, ls)) * cellSize * (hyp ? 0.55 : 0.86);
    if (size < 0.006) return;
    const up = [fa[1] * sa[2] - fa[2] * sa[1], fa[2] * sa[0] - fa[0] * sa[2], fa[0] * sa[1] - fa[1] * sa[0]];
    if (up[1] < 0) { up[0] = -up[0]; up[1] = -up[1]; up[2] = -up[2]; }
    set.add(type, ink, standMatrix(M, o, up, fa, size), { cell });
  }
  function cross(a: P3, c: P3): P3 {              // Lorentz cross product: tangent at a, normal to c
    return [a[1] * c[2] - a[2] * c[1], a[2] * c[0] - a[0] * c[2], -(a[0] * c[1] - a[1] * c[0])];
  }

  // ---- demo: one piece at a time shows where it may go, then goes ----
  const demo = b.demo;
  let at = demo?.start ?? -1, to = -1, kind = 0, moves = 0, clock = 0, phase: 'show' | 'move' = 'show';
  let shown: number[] = [];
  let seed = 7;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  let here: P3 | null = demo ? centers[at] : null;
  function openDemo(): void {
    if (!demo) return;
    shown = demo.dests(demo.types[kind], at);
    const near = shown.filter(c => !hyp || centers[c][2] < 14);
    const ranked = (near.length ? near : shown).slice().sort((x, y) => mdotFar(y) - mdotFar(x));
    to = ranked.length ? ranked[Math.floor(rnd() * Math.min(ranked.length, Math.max(3, ranked.length * 0.6)))] : -1;
    phase = 'show'; clock = 0;
    paintMarks();
  }
  const mdotFar = (c: number) => hyp ? mdot(centers[c], centers[at]) : Math.hypot(centers[c][0] - centers[at][0], centers[c][1] - centers[at][1]);
  function advanceDemo(dt: number): void {
    if (!demo || !here) return;
    clock += dt;
    if (phase === 'show') {
      if (clock < 1.7) return;
      if (to < 0) { at = demo.start; here = centers[at]; kind = (kind + 1) % demo.types.length; openDemo(); return; }
      phase = 'move'; clock = 0;
      return;
    }
    const d = hyp ? Math.acosh(Math.max(1, mdot(centers[at], centers[to]))) / g.cell : mdotFar(to) / cellSize;
    const s = clock / (0.5 + 0.28 * d);
    here = between(centers[at], centers[to], smooth(s));
    if (s < 1) return;
    at = to; here = centers[at];
    if (++moves % 2 === 0) kind = (kind + 1) % demo.types.length;
    openDemo();
  }

  function paintMarks(): void {
    const arr = mark.array as Float32Array;
    arr.fill(0);
    const put = (c: number, m: Mark) => arr.fill(MARK[m], first[c], first[c + 1]);
    for (const [c, m] of b.marks?.() ?? []) put(c, m);
    if (demo) { for (const c of shown) put(c, 'dest'); if (at >= 0) put(at, 'selected'); }
    mark.needsUpdate = true;
  }

  setView([0, 0, 1]);
  const origin = new THREE.Vector3(), eye = new THREE.Vector3(), center = new THREE.Vector3();
  const start = b.pieces().map(p => centers[p.cell]);
  const span = hyp && start.length ? Math.min(2.6, 0.8 * Math.max(...start.map(p => Math.asinh(Math.abs(p[1]))))) : 1.5;
  const drift = (time: number): P3 => {
    const v = span * Math.sin(time * 0.17), u = 0.9 * Math.sin(time * 0.11 + 0.6);
    return unit([Math.sinh(u), Math.sinh(v), Math.sqrt(1 + Math.sinh(u) ** 2 + Math.sinh(v) ** 2)]);
  };
  openDemo();

  return {
    group, stops, insideStop: hyp ? 1 : 0,

    repaint() { list = b.pieces(); paintMarks(); },

    update({ pos: p, inside, dt, time }) {
      advanceDemo(dt);
      if (hyp) {
        const f = b.focus?.();
        const goal = inside > 0.5 ? drift(time) : f != null ? centers[f] : here ?? drift(time);
        setView(between(view, goal, dt > 0 ? 1 - Math.exp(-dt * 1.1) : 0));
        D = 1 - smooth(Math.min(1, p)); H = smooth(Math.max(0, p - 1));
        K = DISC + (BOWL - DISC) * H;
        // the sheet dissolves where it would leave the stage
        cut = H > 0 ? Math.min(1e9, ((Z_CUT * BOWL) / K) ** (1 / H)) : 1e9;
        uniforms.uCut.value = cut;
        uniforms.uD.value = D; uniforms.uH.value = H; uniforms.uK.value = K;
        wallMat.opacity = 1 - smooth(H / 0.25);
        walls.visible = wallMat.opacity > 0.01;
      }
      set.begin();
      const demoCell = demo && phase === 'show' ? at : -1;
      for (const pc of list) if (pc.cell !== demoCell) stand(centers[pc.cell], pc.type, pc.ink, pc.cell);
      if (demo && here) stand(here, demo.types[kind], 'white', at);
      set.end();

      const from = inside > 0.5 ? eye : origin;
      const range: [number, number] = inside > 0.5 && !hyp ? [2, 5] : [90, 100];
      uniforms.uFadeC.value.copy(from); uniforms.uFade.value.set(...range);
      set.fade(from, ...range);
      center.set(0, H * K * (Z_CUT - 1) * 0.42, 0);
      return { center, radius: DISC * (1 + 0.2 * H) };
    },

    insidePose(time, yaw, pitch) {
      if (hyp) {
        // height sinh(d) over a unit Klein disk is an eye at distance d above the floor
        eye.set(0, DISC * Math.sinh(0.72), 0);
        const a = 0.5 * Math.sin(time * 0.13) - yaw, tilt = -0.72 + pitch;
        return { eye, look: new THREE.Vector3(Math.sin(a) * Math.cos(tilt), Math.sin(tilt), -Math.cos(a) * Math.cos(tilt)) };
      }
      const sway = Math.sin(time * 0.21);
      eye.set(0.35 * sway, cellSize * 1.7, DISC * 1.12);
      const a = -0.25 * sway - yaw, tilt = -0.27 + pitch;
      return { eye, look: new THREE.Vector3(Math.sin(a) * Math.cos(tilt), Math.sin(tilt), -Math.cos(a) * Math.cos(tilt)) };
    },

    pick(ray, ndc, camera) {
      const hit = ray.intersectObjects(set.meshes(), false)[0];
      if (hit?.instanceId !== undefined) {
        const o = set.ownerOf(hit.object, hit.instanceId);
        if (o) return { cell: o.cell };
      }
      if (!hyp) {
        const p = ray.ray.clone().applyMatrix4(group.matrixWorld.clone().invert()).intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), new THREE.Vector3());
        if (!p) return null;
        const x = p.x / k, y = p.z / k;
        const cell = g.shapes.findIndex(({ ring }) => ring.reduce((odd, a, i) => {
          const c = ring[(i + 1) % ring.length];
          return (a[1] > y) !== (c[1] > y) && x < ((c[0] - a[0]) * (y - a[1])) / (c[1] - a[1]) + a[0] ? !odd : odd;
        }, false));
        return cell >= 0 ? { cell } : null;
      }
      // nearest projected cell centre, accepted within that cell's own size on screen
      const v = new THREE.Vector3(), w = new THREE.Vector3();
      const aspect = (camera as THREE.PerspectiveCamera).aspect;
      let best = -1, bestD = Infinity;
      centers.forEach((c, i) => {
        const o = world(c);
        if (o[3] > cut) return;
        v.set(o[0], o[1], o[2]).applyMatrix4(group.matrixWorld);
        w.copy(v).applyMatrix4(camera.matrixWorldInverse);
        if (w.z > -0.01) return;
        v.project(camera);
        const d = Math.hypot((v.x - ndc.x) * aspect, v.y - ndc.y);
        if (d >= bestD) return;
        const e = world(step(c, toward(c, FAR_WHITE), cellSize * 0.62)), f = world(step(c, toward(c, hyp ? [Math.sqrt(400), 0, Math.sqrt(401)] : [50, 0, 1]), cellSize * 0.62));
        const reach = Math.max(...[e, f].map(q => {
          w.set(q[0], q[1], q[2]).applyMatrix4(group.matrixWorld).project(camera);
          return Math.hypot((w.x - v.x) * aspect, w.y - v.y);
        }));
        if (d <= reach * 1.1) { best = i; bestD = d; }
      });
      return best >= 0 ? { cell: best } : null;
    },

    dispose() {
      geom.dispose(); mat.dispose(); wallMat.dispose(); set.dispose();
      for (const m of walls.children as THREE.Mesh[]) m.geometry.dispose();
    },
  };
}
