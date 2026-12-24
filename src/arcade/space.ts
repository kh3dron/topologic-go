// Space rocks as chalk drawings: one board in unit coordinates, repeated over
// every copy of it the window can see.

import { frameAt, rockRadius, SHIP_R, shipOnBoard, toBoard, toPlane } from '../engine/games/rocks';
import type { RocksState } from '../engine/games/rocks';
import { CHALK } from '../surface/polygon';
import type { Topology } from '../topology';
import { seamColors } from './scene';

type Ctx = CanvasRenderingContext2D;
export interface Bit { x: number; y: number; vx: number; vy: number; age: number; }

let s0 = 4242;
const rnd = () => { s0 = (Math.imul(s0, 1664525) + 1013904223) >>> 0; return s0 / 4294967296; };
const STARS = Array.from({ length: 90 }, () => [rnd(), rnd(), 0.0012 + rnd() * 0.0022] as const);
// lopsided on purpose: a mirrored copy shows
const SHAPES = Array.from({ length: 4 }, () => Array.from({ length: 11 }, (_, i) => {
  const a = (i / 11) * Math.PI * 2, r = 0.74 + rnd() * 0.36;
  return [Math.cos(a) * r, Math.sin(a) * r] as const;
}));

function drawShip(ctx: Ctx, thrust: boolean, r: number): void {
  ctx.beginPath();
  ctx.moveTo(0, -r * 1.5); ctx.lineTo(r, r); ctx.lineTo(0, r * 0.55); ctx.lineTo(-r, r); ctx.closePath();
  ctx.fillStyle = '#3a2a20'; ctx.fill();
  ctx.strokeStyle = CHALK.orange; ctx.lineWidth = r * 0.24; ctx.lineJoin = 'round'; ctx.stroke();
  // a flag on the right wing, so that you can tell yourself from your reflection
  ctx.fillStyle = CHALK.yellow;
  ctx.beginPath(); ctx.arc(r * 0.98, r * 0.55, r * 0.26, 0, 7); ctx.fill();
  if (thrust) {
    ctx.strokeStyle = CHALK.yellow; ctx.lineWidth = r * 0.2;
    ctx.beginPath(); ctx.moveTo(-r * 0.4, r * 0.95); ctx.lineTo(0, r * (1.6 + Math.random() * 0.7)); ctx.lineTo(r * 0.4, r * 0.95); ctx.stroke();
  }
}

// The board in unit coordinates.
export function paintSpace(ctx: Ctx, s: RocksState, look: { thrust?: boolean; bits?: Bit[]; stars?: boolean; ship?: boolean } = {}): void {
  if (look.stars !== false) {
    ctx.fillStyle = 'rgba(241,236,221,0.4)';
    for (const [x, y, r] of STARS) ctx.fillRect(x - r / 2, y - r / 2, r, r);
  }
  for (const r of s.rocks) {
    const k = rockRadius(r);
    ctx.save();
    ctx.translate(r.x, r.y); ctx.rotate(r.a); ctx.scale(k, r.flip ? -k : k);
    ctx.beginPath();
    SHAPES[r.shape].forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
    ctx.fillStyle = '#4a5953'; ctx.fill();
    ctx.strokeStyle = CHALK.white; ctx.lineWidth = 0.0042 / k; ctx.lineJoin = 'round'; ctx.stroke();
    ctx.lineWidth = 0.0022 / k; ctx.globalAlpha *= 0.5;
    ctx.beginPath(); ctx.moveTo(-0.3, -0.45); ctx.lineTo(0.2, -0.2); ctx.lineTo(0.05, 0.35); ctx.stroke();
    ctx.restore();
  }
  ctx.fillStyle = CHALK.yellow;
  for (const q of s.shots) { ctx.beginPath(); ctx.arc(q.x, q.y, 0.0055, 0, 7); ctx.fill(); }
  for (const b of look.bits ?? []) {
    ctx.fillStyle = `rgba(241,236,221,${Math.max(0, 1 - b.age / 0.6)})`;
    ctx.fillRect(b.x - 0.003, b.y - 0.003, 0.006, 0.006);
  }
  if (look.ship !== false && s.status !== 'over' && (s.ship.safe <= 0 || s.status === 'ready' || Math.floor(s.ship.safe * 8) % 2 === 0)) {
    const [x, y] = shipOnBoard(s), f = frameAt(s.topo, Math.floor(s.ship.y), Math.floor(s.ship.x))!;
    const [a, b] = toBoard(f, 1, 0), [c, d] = toBoard(f, 0, 1);
    ctx.save();
    ctx.transform(a, b, c, d, x, y);
    ctx.rotate(s.ship.a);
    drawShip(ctx, look.thrust === true, SHIP_R);
    ctx.restore();
  }
}

const EDGE: [number, number, number, number][] = [[0, 0, 1, 0], [1, 0, 1, 1], [0, 1, 1, 1], [0, 0, 0, 1]];
export function paintBorder(ctx: Ctx, colors: (string | null)[]): void {
  EDGE.forEach(([x0, y0, x1, y1], i) => {
    if (!colors[i]) return;
    ctx.strokeStyle = colors[i]!;
    ctx.lineWidth = colors[i] === CHALK.white ? 0.012 : 0.0045;
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
  });
}

// Everything within sight of (cx, cy) in the plane, at `scale` pixels per board.
const palette = new Map<string, (string | null)[]>();
export function paintSky(ctx: Ctx, w: number, h: number, scale: number, cx: number, cy: number, s: RocksState, look: { thrust: boolean; bits: Bit[] }): void {
  const { topo } = s;
  if (!palette.has(topo.id)) palette.set(topo.id, seamColors(topo as Topology));
  const home = [Math.floor(s.ship.y), Math.floor(s.ship.x)];
  const x0 = Math.floor(cx - w / 2 / scale - 0.1), x1 = Math.floor(cx + w / 2 / scale + 0.1);
  const y0 = Math.floor(cy - h / 2 / scale - 0.1), y1 = Math.floor(cy + h / 2 / scale + 0.1);
  for (const pass of ['ground', 'things'] as const) for (let tr = y0; tr <= y1; tr++) for (let tc = x0; tc <= x1; tc++) {
    const f = frameAt(topo, tr, tc);
    if (!f) continue;
    const [a, b] = toPlane(f, scale, 0), [c, d] = toPlane(f, 0, scale);
    ctx.save();
    ctx.transform(a, b, c, d, w / 2 + (tc + 0.5 - cx) * scale - (a + c) / 2, h / 2 + (tr + 0.5 - cy) * scale - (b + d) / 2);
    const here = tr === home[0] && tc === home[1];
    if (pass === 'ground') {
      ctx.fillStyle = here ? '#222d2a' : '#1e2826';
      ctx.fillRect(0, 0, 1, 1);
      paintBorder(ctx, palette.get(topo.id)!);
    } else {
      ctx.globalAlpha = here ? 1 : 0.62;
      paintSpace(ctx, s, look);
    }
    ctx.restore();
  }
}
