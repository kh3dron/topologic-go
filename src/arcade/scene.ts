// Where each cell of a board is on screen. Four ways of looking at a board -
// unrolled over the plane, the skin of a solid, the Poincare disk, a flat patch
// of polygons - give the same thing: a list of spots in painting order. The
// games paint spots and never know which board they are on (paint.ts).

import type { FlatBoard } from '../cellshapes';
import { hatBoard, hexBoardShape } from '../cellshapes';
import { ARENA_MAP, patchOf, solidOf } from '../engine/arenas';
import { Board, cross, DIRS, faceSides, Frame, sideOf, tileFrame, UPRIGHT, V3 } from '../engine/board';
import { HYPER_BASE_BOUNDARY, HYPER_INRADIUS, MOB_ID, mobApply, mobInverse, mobMul, mobTranslation0 } from '../engine/games/hyperchess';
import type { C, Mob } from '../engine/games/hyperchess';
import { planSurface } from '../surface/plan';
import { CHALK, edgeLabels, PAIR_COLORS } from '../surface/polygon';
import { Topology, TOPOLOGY_MAP } from '../topology';
import { isTouch } from '../views/kit';

export type Pt = readonly [number, number];
export interface Spot {
  cell: number;
  x: number; y: number;
  r: number;                      // pixels from the centre to the nearest side
  ring: Pt[];
  mid: Pt[];                      // middle of each side, in the board's order; empty for other polygons
  tone: 0 | 1 | 2;
  shade: number;                  // 1 = full light
  ghost: boolean;                 // stands between the viewer and the action
  lines: { a: Pt; b: Pt; color: string; wide: boolean }[];   // walls, seams, edges of a solid
}

// Someone to follow: their cell and frame, and the plane position on boards that have one.
export interface Follow { cell: number; frame: Frame; heading?: number; plane: readonly [number, number]; was: readonly [number, number]; t: number; }

export interface Scene {
  layout(w: number, h: number, zoom: number, dt: number): Spot[];
  follow(f: Follow): void;
  pan(dx: number, dy: number): void;
  reset(): void;
  // the side of `cell` that a cursor sees as up, right, down, left
  upright(cell: number): Frame;
}

const lerp = (a: number, b: number, k: number): number => a + (b - a) * k;
const settle = (dt: number, rate: number): number => 1 - Math.exp(-dt * rate);

// Colour of each side of a cell: a wall, or a glued edge in the colour of its
// pair. null = nothing to draw.
export function seamColors(topo: Topology): (string | null)[] {
  const plan = planSurface(topo), labels = edgeLabels(plan);
  return (['top', 'right', 'bottom', 'left'] as const).map(e => {
    const { kind } = plan.edges[e], l = labels.find(q => q.edge === e);
    return kind === 'wall' ? CHALK.white : kind === 'mirror' ? CHALK.blue : l ? PAIR_COLORS[l.pair % PAIR_COLORS.length] : null;
  });
}

// ==================== PLANE ====================
export function squareSpot(cell: number, x: number, y: number, s: number, f: Frame, n: number, colors: (string | null)[], walls: boolean[], parity: number): Spot {
  const h = s / 2, corner: Pt[] = [[x - h, y - h], [x + h, y - h], [x + h, y + h], [x - h, y + h]];
  const mid: Pt[] = [];
  for (let k = 0; k < 4; k++) mid[sideOf(f, k)] = [x + DIRS[k][1] * h, y + DIRS[k][0] * h];
  const r = Math.floor(cell / n), c = cell % n, lines: Spot['lines'] = [];
  const outer = [r === 0, c === n - 1, r === n - 1, c === 0];
  for (let k = 0; k < 4; k++) {
    const side = sideOf(f, k), color = colors[side];
    if (outer[side] && color) lines.push({ a: corner[k], b: corner[(k + 1) & 3], color, wide: walls[side] });
  }
  return { cell, x, y, r: h, ring: corner, mid, tone: parity ? 2 : 0, shade: 1, ghost: false, lines };
}

function planeScene(topo: Topology, n: number, base: number, fit: boolean): Scene {
  const colors = seamColors(topo), plan = planSurface(topo);
  const walls = (['top', 'right', 'bottom', 'left'] as const).map(e => plan.edges[e].kind === 'wall');
  const frames = new Map<string, Frame | null>();
  const frame = (tr: number, tc: number) => {
    const k = `${tr},${tc}`;
    if (!frames.has(k)) frames.set(k, tileFrame(topo, tr, tc, n));
    return frames.get(k)!;
  };
  // the camera, in cells
  let at: [number, number] = [n / 2, n / 2], held = false, s = base;
  const extent = [topo.periodY === null ? topo.extentY ?? 1 : null, topo.periodX === null ? topo.extentX ?? 1 : null];
  return {
    layout(w, h, zoom) {
      s = base * zoom;
      if (fit) s = Math.min(s, Math.max(isTouch() ? 30 : 0, (Math.min(w, h) - 24) / n) * zoom);
      const span = [h / s, w / s];
      const [r, c] = at.map((v, i) => {
        if (extent[i] === null) return v;
        const len = extent[i]! * n, half = span[i] / 2 - 1;
        return len <= 2 * half ? len / 2 : Math.min(len - half, Math.max(half, v));
      });
      if (!held) at = [r, c];
      const out: Spot[] = [];
      for (let R = Math.floor(r - span[0] / 2); R <= r + span[0] / 2; R++) for (let C = Math.floor(c - span[1] / 2); C <= c + span[1] / 2; C++) {
        const p = topo.project(R, C, n);
        if (!p) continue;
        const f = frame(Math.floor(R / n), Math.floor(C / n))!;
        out.push(squareSpot(p[0] * n + p[1], w / 2 + (C + 0.5 - c) * s, h / 2 + (R + 0.5 - r) * s, s, f, n, colors, walls, (R + C) & 1));
      }
      return out;
    },
    follow({ plane, was, t }) {
      held = true;
      at = [lerp(was[0], plane[0], t) + 0.5, lerp(was[1], plane[1], t) + 0.5];
    },
    pan(dx, dy) { held = false; at = [at[0] - dy / s, at[1] - dx / s]; },
    reset() { held = false; at = [n / 2, n / 2]; },
    upright: () => UPRIGHT,
  };
}

// ==================== SOLID ====================
type M3 = [number, number, number];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const mix = (a: V3, b: V3, k: number): M3 => [lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k)];
const plus = (a: V3, b: V3, k: number): M3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const cross3 = (a: V3, b: V3): M3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: V3): M3 => { const k = 1 / (Math.hypot(...a) || 1); return [a[0] * k, a[1] * k, a[2] * k]; };
const LIGHT = unit([-0.35, 0.8, 0.55]);

function solidScene(id: string): Scene {
  const { faces, board } = solidOf(id);
  const lo: M3 = [1e9, 1e9, 1e9], hi: M3 = [-1e9, -1e9, -1e9];
  for (const f of faces) for (let i = 0; i < 3; i++) { lo[i] = Math.min(lo[i], f.center[i]); hi[i] = Math.max(hi[i], f.center[i]); }
  const middle = mix(lo, hi, 0.5), radius = Math.max(...faces.map(f => Math.hypot(...plus(f.center, middle, -1)))) + 0.7;
  const sides = faces.map(faceSides);
  // sides where the surface bends
  const bend = faces.map((f, c) => [0, 1, 2, 3].map(d => dot(f.normal, faces[board.next[c * 4 + d]].normal) < 0.5));
  // which way each face is coloured, so that squares alternate within a face
  const tone = faces.map(f => ((Math.floor(f.center[0]) + Math.floor(f.center[1]) + Math.floor(f.center[2])) & 1 ? 2 : 0) as 0 | 2);

  const START = { look: middle, out: unit([0.55, 0.5, 0.9]), up: [0, 1, 0] as V3 };
  let look: V3, out: V3, up: V3, dist: number, goal: { look: V3; out: V3; up: V3 } | null, scale = 40;
  const reset = () => { look = START.look; out = START.out; up = unit(plus(START.up, START.out, -dot(START.up, START.out))); dist = 0; goal = null; };
  reset();

  return {
    reset,
    follow({ cell, frame, heading }) {
      const f = faces[cell];
      // face what is coming: over the next edge, or up the next wall
      let n: M3 = [...f.normal], at = { cell, frame };
      for (let k = 0; heading !== undefined && k < 5; k++) {
        at = cross(board, at.cell, at.frame, heading)!;
        n = plus(n, faces[at.cell].normal, 0.16);
      }
      goal = { look: f.center, out: unit(n), up: sides[cell][sideOf(frame, 0)] };
    },
    pan(dx, dy) {
      goal = null;
      look = middle;
      const right = cross3(up, out);
      out = unit(plus(plus(out, right, -dx * 0.008), up, dy * 0.008));
      up = unit(plus(up, out, -dot(up, out)));
    },
    layout(w, h, zoom, dt) {
      const want = goal ? 17 / zoom : radius * 3.1 / zoom;
      if (!dist) dist = want;
      dist = lerp(dist, want, settle(dt, 3));
      if (goal) {
        const k = settle(dt, 5.5);
        look = mix(look, goal.look, settle(dt, 9));
        out = unit(mix(out, goal.out, k));
        const u = mix(up, goal.up, k);
        up = unit(plus(u, out, -dot(u, out)));
      }
      const right = cross3(up, out), eye = plus(look, out, dist);
      const f = Math.min(w, h) * 1.45;
      scale = f / dist;
      const view = (p: V3): [number, number, number] => {
        const v = plus(p, eye, -1), depth = Math.max(0.2, -dot(v, out));
        return [w / 2 + (f * dot(v, right)) / depth, h / 2 - (f * dot(v, up)) / depth, depth];
      };
      const list: { z: number; spot: Spot }[] = [];
      faces.forEach((face, cell) => {
        const toEye = plus(eye, face.center, -1);
        if (dot(toEye, face.normal) <= 0.02) return;
        const [x, y, z] = view(face.center);
        if (z < 0.6) return;
        const u = sides[cell][0], v = sides[cell][1];
        const ring = ([[1, -1], [1, 1], [-1, 1], [-1, -1]] as const).map(([a, b]): Pt => {
          const p = view(plus(plus(face.center, u, a / 2), v, b / 2));
          return [p[0], p[1]];
        });
        if (ring.every(p => p[0] < 0) || ring.every(p => p[0] > w) || ring.every(p => p[1] < 0) || ring.every(p => p[1] > h)) return;
        const mid = sides[cell].map((d): Pt => { const p = view(plus(face.center, d, 0.5)); return [p[0], p[1]]; });
        const lines = bend[cell].flatMap((b, d) => (b ? [{ a: ring[d], b: ring[(d + 1) & 3], color: CHALK.light, wide: false }] : []));
        const slant = dot(unit(toEye), face.normal);
        list.push({ z, spot: {
          cell, x, y, r: (f / z / 2) * Math.max(0.35, slant), ring, mid, tone: tone[cell], lines,
          shade: 0.62 + 0.42 * Math.max(0, dot(face.normal, LIGHT)),
          ghost: goal !== null && z < dist * 0.72,
        } });
      });
      return list.sort((a, b) => b.z - a.z).map(q => q.spot);
    },
    // the side of a cell nearest to screen up
    upright(cell) {
      const s = sides[cell];
      return { flip: false, rot: [0, 1, 2, 3].reduce((a, d) => (dot(s[d], up) > dot(s[a], up) ? d : a)) };
    },
  };
}

// ==================== POINCARE DISK ====================
function diskScene(board: Board): Scene {
  const { cells } = patchOf(board);
  const PER = HYPER_BASE_BOUNDARY.length / 4;
  const quarter = (k: number): Mob => ({ a: { re: Math.cos((k * Math.PI) / 4), im: Math.sin((k * Math.PI) / 4) }, b: { re: 0, im: 0 } });
  let view: Mob = MOB_ID, goal: Mob | null = null, R = 300;
  const O: C = { re: 0, im: 0 };
  return {
    reset() { view = MOB_ID; goal = null; },
    follow({ cell, frame }) {
      // heading 0 points up: turn the cell's own frame by its quarter turns
      goal = mobMul(cells[cell].transform, quarter(-frame.rot));
    },
    pan(dx, dy) {
      goal = null;
      view = mobMul(mobTranslation0({ re: dx / R / 2, im: -dy / R / 2 }), view);
    },
    layout(w, h, zoom, dt) {
      R = (Math.min(w, h) / 2 - 10) * zoom;
      if (goal) {
        // where the goal is now, as a slide and a turn; take part of both
        const left = mobMul(view, goal), k = settle(dt, 7), p = mobApply(left, O);
        const turned = mobMul(mobInverse(mobTranslation0(p)), left);
        const angle = 2 * Math.atan2(turned.a.im, turned.a.re), a = Math.atan2(Math.sin(angle), Math.cos(angle));
        const d = Math.hypot(p.re, p.im), part = d > 1e-9 ? Math.tanh(Math.atanh(Math.min(0.999999, d)) * k) / d : 0;
        const slide = mobTranslation0({ re: -p.re * part, im: -p.im * part });
        const half = (-a * k) / 2;
        view = mobMul({ a: { re: Math.cos(half), im: Math.sin(half) }, b: O }, mobMul(slide, view));
      }
      const screen = (z: C): Pt => [w / 2 + z.re * R, h / 2 - z.im * R];
      const out: Spot[] = [];
      cells.forEach((of, cell) => {
        const m = mobMul(view, of.transform), c = mobApply(m, O);
        const r = HYPER_INRADIUS * ((1 - c.re * c.re - c.im * c.im) / 2) * R;
        if (r < 0.8) return;
        const ring = HYPER_BASE_BOUNDARY.map(p => screen(mobApply(m, p)));
        const mid: Pt[] = [], lines: Spot['lines'] = [];
        for (let d = 0; d < 4; d++) {
          const e = (5 - d) & 3;         // the tiling counts sides anticlockwise from the right
          mid[d] = ring[e * PER + PER / 2];
          if (board.next[cell * 4 + d] >= 0) continue;
          for (let i = 0; i < PER; i++) lines.push({ a: ring[e * PER + i], b: ring[(e * PER + i + 1) % ring.length], color: CHALK.white, wide: true });
        }
        const [x, y] = screen(c);
        out.push({ cell, x, y, r, ring, mid, tone: of.light ? 0 : 2, shade: 1, ghost: false, lines });
      });
      return out;
    },
    upright(cell) {
      const m = mobMul(view, cells[cell].transform), a = 2 * Math.atan2(m.a.im, m.a.re);
      return { flip: false, rot: Math.round(a / (Math.PI / 2)) & 3 };
    },
  };
}

// ==================== FLAT PATCH OF POLYGONS ====================
function flatScene(shape: FlatBoard): Scene {
  const xs = shape.cells.flatMap(c => c.ring.map(p => p[0])), ys = shape.cells.flatMap(c => c.ring.map(p => p[1]));
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  let dx = 0, dy = 0;
  return {
    reset() { dx = dy = 0; },
    follow() { /* nobody rides here */ },
    pan(x, y) { dx += x; dy += y; },
    layout(w, h, zoom) {
      const u = Math.min((w - 24) / (x1 - x0), (h - 24) / (y1 - y0)) * zoom;
      const slack = (size: number, room: number) => Math.max(0, (size * u - room) / 2 + 12);
      dx = Math.max(-slack(x1 - x0, w), Math.min(slack(x1 - x0, w), dx));
      dy = Math.max(-slack(y1 - y0, h), Math.min(slack(y1 - y0, h), dy));
      const at = (p: Pt): Pt => [w / 2 + dx + (p[0] - (x0 + x1) / 2) * u, h / 2 + dy + (p[1] - (y0 + y1) / 2) * u];
      return shape.cells.map((c, cell) => {
        const [x, y] = at(c.center);
        return { cell, x, y, r: shape.reach * u, ring: c.ring.map(at), mid: [], tone: c.tone, shade: 1, ghost: false, lines: [] };
      });
    },
    upright: () => UPRIGHT,
  };
}

export function sceneFor(board: Board, opts: { cellPx: number; fit?: boolean }): Scene {
  const topo = TOPOLOGY_MAP.get(board.id);
  if (topo) return planeScene(topo, board.size!, opts.cellPx, opts.fit === true && !topo.tessellated);
  const { kind } = ARENA_MAP.get(board.id)!;
  if (kind === 'solid') return solidScene(board.id);
  if (kind === 'hyper') return diskScene(board);
  return flatScene(kind === 'hat' ? hatBoard : hexBoardShape);
}
