// Space rocks: fly, shoot, do not get hit, on one square of space with glued
// edges. Lengths are in board widths, x along columns and y along rows. Rocks
// and shots live on the board; the ship flies in the unrolled plane, and the
// copies of everything else are found around it.

import { Topology, TOPOLOGY_MAP } from '../../topology.ts';
import { DIRS, Frame, sideOf, tileFrame } from '../board.ts';
import type { GameModule, GameResult } from '../core.ts';

export interface Rock { x: number; y: number; vx: number; vy: number; a: number; spin: number; r: number; shape: number; flip: boolean; }
export interface Shot { x: number; y: number; vx: number; vy: number; age: number; }
export interface Ship { x: number; y: number; vx: number; vy: number; a: number; safe: number; }   // a: 0 points up
export interface RocksInput { turn: number; thrust: boolean; fire: boolean; }
export interface RocksState {
  topo: Topology;
  ship: Ship;
  rocks: Rock[];
  shots: Shot[];
  reload: number;
  wave: number;
  lives: number;
  score: number;
  status: 'ready' | 'playing' | 'over';
  seed: number;
}
export type RocksEvent = 'shot' | 'break' | 'crash' | 'wave';

export const SHIP_R = 0.017;
const SIZES = [0.024, 0.045, 0.08];
const POINTS = [100, 50, 20];
const SHOT_LIFE = 1.15, SHOT_SPEED = 0.85, OWN_SHOT_AFTER = 0.2;

// ---- the plane and the board ----
const frames = new Map<string, Frame | null>();
export function frameAt(topo: Topology, tr: number, tc: number): Frame | null {
  const k = `${topo.id}:${tr}:${tc}`;
  let f = frames.get(k);
  if (f === undefined) frames.set(k, f = tileFrame(topo, tr, tc, 8));
  return f;
}
type V = [number, number];
const vec = (side: number): V => [DIRS[side][1], DIRS[side][0]];
// a plane vector as the board sees it, and back
export function toBoard(f: Frame, x: number, y: number): V {
  const r = vec(sideOf(f, 1)), d = vec(sideOf(f, 2));
  return [x * r[0] + y * d[0], x * r[1] + y * d[1]];
}
export function toPlane(f: Frame, x: number, y: number): V {
  const r = vec(sideOf(f, 1)), d = vec(sideOf(f, 2));
  return [x * r[0] + y * r[1], x * d[0] + y * d[1]];
}
export function shipOnBoard(s: RocksState): V {
  const tr = Math.floor(s.ship.y), tc = Math.floor(s.ship.x);
  const [x, y] = toBoard(frameAt(s.topo, tr, tc)!, s.ship.x - tc - 0.5, s.ship.y - tr - 0.5);
  return [x + 0.5, y + 0.5];
}

interface Body { x: number; y: number; vx: number; vy: number; }
// Moves a body on the board: through a glued edge, or back off a wall.
function drift<T extends Body>(topo: Topology, b: T, dt: number, turned?: (b: T, f: Frame) => void): T {
  const o = { ...b };
  for (const axis of ['x', 'y'] as const) {
    const v = axis === 'x' ? 'vx' as const : 'vy' as const;
    // both velocities are read afresh: crossing x can turn the heading
    o[axis] += o[v] * dt;
    const over = Math.floor(o[axis]);
    if (!over) continue;
    const f = axis === 'x' ? frameAt(topo, 0, over) : frameAt(topo, over, 0);
    if (!f) { o[axis] = over < 0 ? -o[axis] : 2 - o[axis]; o[v] = -o[v]; continue; }
    const [x, y] = toBoard(f, (axis === 'x' ? o.x - over : o.x) - 0.5, (axis === 'y' ? o.y - over : o.y) - 0.5);
    [o.x, o.y] = [x + 0.5, y + 0.5];
    [o.vx, o.vy] = toBoard(f, o.vx, o.vy);
    turned?.(o, f);
  }
  return o;
}

function turnRock(r: Rock, f: Frame): void {
  const [x, y] = toBoard(f, Math.cos(r.a), Math.sin(r.a));
  r.a = Math.atan2(y, x);
  if (f.flip) { r.spin = -r.spin; r.flip = !r.flip; }
}

// Is anything at board point (x, y) within d of the plane point (px, py)?
function near(topo: Topology, x: number, y: number, px: number, py: number, d: number): boolean {
  const R = Math.floor(py), C = Math.floor(px);
  for (let tr = R - 1; tr <= R + 1; tr++) for (let tc = C - 1; tc <= C + 1; tc++) {
    const f = frameAt(topo, tr, tc);
    if (!f) continue;
    const [ox, oy] = toPlane(f, x - 0.5, y - 0.5);
    if (Math.hypot(tc + 0.5 + ox - px, tr + 0.5 + oy - py) < d) return true;
  }
  return false;
}

// ---- play ----
function rng(s: RocksState): () => number {
  return () => { s.seed = (Math.imul(s.seed, 1664525) + 1013904223) >>> 0; return s.seed / 4294967296; };
}

function addWave(s: RocksState): void {
  const rand = rng(s), [sx, sy] = shipOnBoard(s);
  s.rocks = [];
  for (let k = 0, tries = 0; k < Math.min(2 + s.wave, 8) && tries < 400; tries++) {
    const x = rand(), y = rand();
    if (near(s.topo, x, y, sx, sy, 0.3)) continue;
    const a = rand() * 7, v = 0.05 + rand() * 0.05 + s.wave * 0.006;
    s.rocks.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, a, spin: (rand() - 0.5) * 1.6, r: 2, shape: Math.floor(rand() * 4), flip: false });
    k++;
  }
}

const freshShip = (): Ship => ({ x: 0.5, y: 0.5, vx: 0, vy: 0, a: 0, safe: 2.5 });

export function initialRocks(topo: Topology, seed: number): RocksState {
  const s: RocksState = { topo, ship: freshShip(), rocks: [], shots: [], reload: 0, wave: 1, lives: 3, score: 0, status: 'ready', seed: seed >>> 0 };
  addWave(s);
  return s;
}

export const rockRadius = (r: Rock): number => SIZES[r.r];

export function stepRocks(prev: RocksState, input: RocksInput, dt: number, on?: (e: RocksEvent) => void): RocksState {
  if (prev.status !== 'playing') return prev;
  const s: RocksState = { ...prev, ship: { ...prev.ship }, reload: prev.reload - dt };
  const { topo, ship } = s, rand = rng(s);

  ship.a += input.turn * 4.2 * dt;
  if (input.thrust) { ship.vx += Math.sin(ship.a) * 0.75 * dt; ship.vy -= Math.cos(ship.a) * 0.75 * dt; }
  const drag = Math.exp(-0.55 * dt);
  ship.vx *= drag; ship.vy *= drag;
  ship.safe -= dt;
  for (const [p, v] of [['x', 'vx'], ['y', 'vy']] as const) {
    const was = ship[p];
    ship[p] += ship[v] * dt;
    if (!frameAt(topo, Math.floor(ship.y), Math.floor(ship.x))) { ship[p] = was; ship[v] *= -0.7; }
  }

  s.shots = prev.shots.map(q => ({ ...drift(topo, q, dt), age: q.age + dt })).filter(q => q.age < SHOT_LIFE);
  if (input.fire && s.reload <= 0) {
    const tr = Math.floor(ship.y), tc = Math.floor(ship.x), f = frameAt(topo, tr, tc)!, dir: V = [Math.sin(ship.a), -Math.cos(ship.a)];
    const [x, y] = shipOnBoard(s), [dx, dy] = toBoard(f, dir[0], dir[1]);
    const [vx, vy] = toBoard(f, ship.vx + dir[0] * SHOT_SPEED, ship.vy + dir[1] * SHOT_SPEED);
    s.shots.push(drift(topo, { x, y, vx: dx, vy: dy, age: 0 }, SHIP_R));
    const q = s.shots[s.shots.length - 1], k = Math.hypot(vx, vy);
    q.vx *= k; q.vy *= k;
    s.reload = 0.19;
    on?.('shot');
  }

  let rocks = prev.rocks.map(r => drift(topo, { ...r, a: r.a + r.spin * dt }, dt, turnRock));
  const shots: Shot[] = [];
  for (const q of s.shots) {
    const i = rocks.findIndex(r => near(topo, r.x, r.y, q.x, q.y, SIZES[r.r]));
    if (i < 0) { shots.push(q); continue; }
    const r = rocks[i];
    s.score += POINTS[r.r];
    on?.('break');
    const bits: Rock[] = r.r === 0 ? [] : [1, -1].map(k => {
      const a = Math.atan2(r.vy, r.vx) + k * (0.5 + rand() * 0.6), v = Math.hypot(r.vx, r.vy) * (1.25 + rand() * 0.4);
      return { ...r, r: r.r - 1, vx: Math.cos(a) * v, vy: Math.sin(a) * v, spin: (rand() - 0.5) * 3, shape: Math.floor(rand() * 4) };
    });
    rocks = [...rocks.slice(0, i), ...rocks.slice(i + 1), ...bits];
  }
  s.shots = shots;
  s.rocks = rocks;

  // your own shot comes round again on a closed board
  const shot = s.shots.some(q => q.age > OWN_SHOT_AFTER && near(topo, q.x, q.y, ship.x, ship.y, SHIP_R));
  if (ship.safe <= 0 && (shot || rocks.some(r => near(topo, r.x, r.y, ship.x, ship.y, SIZES[r.r] * 0.92 + SHIP_R * 0.7)))) {
    on?.('crash');
    s.lives--;
    s.shots = [];
    if (s.lives === 0) s.status = 'over';
    else s.ship = { ...ship, vx: 0, vy: 0, safe: 2.5 };
  } else if (!rocks.length) {
    s.wave++;
    addWave(s);
    ship.safe = Math.max(ship.safe, 1.5);
    on?.('wave');
  }
  return s;
}

const result = (s: RocksState): GameResult => (s.status === 'over' ? { status: 'done', winner: 'draw' } : { status: 'active', turn: 'white' });

export const rocksModule: GameModule<RocksState, RocksInput & { dt: number }, Topology> = {
  id: 'rocks',
  name: 'Space Rocks',
  boardFamily: 'square-grid',
  soloOnly: true,
  initialState: topo => initialRocks(topo, 1),
  isLegalMove: s => s.status !== 'over',
  applyMove(s, m) {
    const state = stepRocks({ ...s, status: s.status === 'ready' ? 'playing' : s.status }, m, m.dt);
    return { state, result: result(state) };
  },
  serialize: ({ topo, ...rest }) => ({ ...rest, topo: topo.id }),
  deserialize(data) {
    const { topo, ...rest } = data as Omit<RocksState, 'topo'> & { topo: string };
    return { ...rest, topo: TOPOLOGY_MAP.get(topo)! };
  },
};
