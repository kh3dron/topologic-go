// 2D chalk drawing of the board that gets wrapped onto the 3D surface: chess
// squares, Go lines, snake grid, hex rhombus. The empty board is drawn once per
// size and kept; highlights and contact shadows go on top at every repaint.

import type { ChessBoard } from '../engine/games/chess';
import type { GoBoard } from '../engine/games/go';
import { CHALK, chalkFill } from './chalk';
import { edgeLabels, PAIR_COLORS } from './polygon';
import type { EdgeName, SurfacePlan } from './plan';

type Ctx = CanvasRenderingContext2D;
export type Cell = [number, number];

const grounds = new Map<string, HTMLCanvasElement>();

function ground(key: string, px: number, draw: (ctx: Ctx) => void): HTMLCanvasElement {
  const id = `${key}:${px}`;
  let c = grounds.get(id);
  if (!c) {
    c = document.createElement('canvas');
    c.width = c.height = px;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = CHALK.dark;
    ctx.fillRect(0, 0, px, px);
    chalkFill(ctx, 0.05, () => ctx.fillRect(0, 0, px, px));   // rubbed-out residue
    draw(ctx);
    grounds.set(id, c);
  }
  return c;
}

// A chalk line: two passes, the second broken up by the grain.
function strokeChalk(ctx: Ctx, color: string, width: number, path: () => void): void {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineCap = 'round';
  ctx.globalAlpha = 0.45; ctx.lineWidth = width; path(); ctx.stroke();
  ctx.globalAlpha = 0.75; ctx.lineWidth = width * 0.5; path(); ctx.stroke();
  ctx.restore();
}

function shadow(ctx: Ctx, x: number, y: number, r: number): void {
  const g = ctx.createRadialGradient(x, y, r * 0.4, x, y, r);
  g.addColorStop(0, 'rgba(10,15,14,0.6)');
  g.addColorStop(1, 'rgba(10,15,14,0)');
  ctx.fillStyle = g;
  ctx.fillRect(x - r, y - r, 2 * r, 2 * r);
}

function mark(ctx: Ctx, x: number, y: number, cell: number, taken: boolean): void {
  ctx.save();
  ctx.globalAlpha = 0.92;
  if (taken) {
    ctx.strokeStyle = CHALK.pink; ctx.lineWidth = cell * 0.08;
    ctx.beginPath(); ctx.arc(x, y, cell * 0.43, 0, 7); ctx.stroke();
  } else {
    ctx.fillStyle = CHALK.yellow;
    ctx.beginPath(); ctx.arc(x, y, cell * 0.15, 0, 7); ctx.fill();
  }
  ctx.restore();
}

export interface ChessPaint { board: ChessBoard; selected?: Cell | null; dests?: Set<string> | null; }

export function paintChess(ctx: Ctx, px: number, p: ChessPaint): void {
  const n = p.board.length, cell = px / n;
  ctx.drawImage(ground(`chess${n}`, px, g => {
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
      if ((r + c) % 2) continue;
      g.fillStyle = 'rgba(200,204,190,0.42)';
      g.fillRect(c * cell, r * cell, cell, cell);
      chalkFill(g, 0.62, () => g.fillRect(c * cell, r * cell, cell, cell));
    }
  }), 0, 0);
  if (p.selected) {
    ctx.fillStyle = 'rgba(255,149,88,0.75)';
    ctx.fillRect(p.selected[1] * cell, p.selected[0] * cell, cell, cell);
  }
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
    const x = (c + 0.5) * cell, y = (r + 0.5) * cell;
    if (p.board[r][c]) shadow(ctx, x, y, cell * 0.5);
    if (p.dests?.has(`${r},${c}`)) mark(ctx, x, y, cell, p.board[r][c] !== null);
  }
}

export interface GoPaint { board: GoBoard; lastMove?: Cell | null; }

export function paintGo(ctx: Ctx, px: number, p: GoPaint): void {
  const n = p.board.length, cell = px / n;
  // lines run through cell centres on to the edge, so the grid stays
  // continuous across a glued seam
  ctx.drawImage(ground(`go${n}`, px, g => strokeChalk(g, CHALK.white, Math.max(1.5, cell * 0.06), () => {
    g.beginPath();
    for (let i = 0; i < n; i++) {
      const o = (i + 0.5) * cell;
      g.moveTo(0, o); g.lineTo(px, o); g.moveTo(o, 0); g.lineTo(o, px);
    }
  })), 0, 0);
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
    if (!p.board[r][c]) continue;
    const x = (c + 0.5) * cell, y = (r + 0.5) * cell;
    if (p.lastMove && p.lastMove[0] === r && p.lastMove[1] === c) {
      ctx.fillStyle = CHALK.orange;
      ctx.beginPath(); ctx.arc(x, y, cell * 0.6, 0, 7); ctx.fill();
    } else shadow(ctx, x, y, cell * 0.62);
  }
}

export function paintSnake(ctx: Ctx, px: number, n: number): void {
  const cell = px / n;
  ctx.drawImage(ground(`snake${n}`, px, g => {
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
      if ((r + c) % 2) continue;
      chalkFill(g, 0.2, () => g.fillRect(c * cell, r * cell, cell, cell));
    }
  }), 0, 0);
}

// The hex torus is the Glinski 11x11 axial rhombus with opposite edges glued;
// the rhombus maps affinely onto the unit square, so cells are drawn in axial
// coordinates (q along u, r along v) and stay exact on the torus.
export interface HexPaint { selected?: Cell | null; dests?: Cell[]; occupied?(q: number, r: number): boolean; go?: boolean; last?: Cell | null; }
const HEX_CORNERS: Cell[] = [
  [1 / 3, 1 / 3], [2 / 3, -1 / 3], [1 / 3, -2 / 3], [-1 / 3, -1 / 3], [-2 / 3, 1 / 3], [-1 / 3, 2 / 3],
];

export function paintHexRhombus(ctx: Ctx, px: number, p: HexPaint = {}, n = 11): void {
  const cu = px / n;
  const path = (g: Ctx, q: number, r: number, k = 1) => {
    g.beginPath();
    HEX_CORNERS.forEach(([dq, dr], i) => {
      const x = (q + 0.5 + dq * k) * cu, y = (r + 0.5 + dr * k) * cu;
      if (i === 0) g.moveTo(x, y); else g.lineTo(x, y);
    });
    g.closePath();
  };
  const each = (fn: (q: number, r: number) => void) => {
    for (let q = -1; q <= n; q++) for (let r = -1; r <= n; r++) fn(q, r);
  };
  ctx.drawImage(ground(p.go ? 'hexgo' : 'hex', px, g => {
    each((q, r) => {
      const tone = (((q - r) % 3) + 3) % 3;
      if (!p.go && tone < 2) {
        g.fillStyle = tone === 0 ? 'rgba(200,204,190,0.42)' : 'rgba(200,204,190,0.16)';
        path(g, q, r); g.fill();
        chalkFill(g, tone === 0 ? 0.62 : 0.24, () => { path(g, q, r); g.fill(); });
      }
      strokeChalk(g, CHALK.white, px / 330, () => path(g, q, r));
    });
  }), 0, 0);
  // a cell on the rim is drawn once per glued side
  const wrapped = (q: number, r: number, fn: (q: number, r: number) => void) => {
    for (const a of [-n, 0, n]) for (const b of [-n, 0, n]) fn(q + a, r + b);
  };
  const tint = (cell: Cell, color: string) => {
    ctx.fillStyle = color;
    wrapped(cell[0], cell[1], (q, r) => { path(ctx, q, r, 0.96); ctx.fill(); });
  };
  if (p.selected) tint(p.selected, 'rgba(255,149,88,0.8)');
  if (p.last) tint(p.last, 'rgba(255,149,88,0.8)');
  for (const d of p.dests ?? []) {
    if (p.occupied?.(d[0], d[1])) tint(d, 'rgba(242,154,142,0.7)');
    else mark(ctx, (d[0] + 0.5) * cu, (d[1] + 0.5) * cu, cu, false);
  }
}

export function paintEdges(ctx: Ctx, px: number, plan: SurfacePlan): void {
  const w = px * 0.011;
  const on = (edge: EdgeName, s: number, inward: number): Cell =>
    edge === 'left' ? [inward, s * px] : edge === 'right' ? [px - inward, s * px]
      : edge === 'top' ? [s * px, inward] : [s * px, px - inward];
  const bar = (edge: EdgeName, color: string, width: number) => {
    ctx.strokeStyle = color; ctx.lineWidth = width * 2;
    ctx.beginPath(); ctx.moveTo(...on(edge, 0, 0)); ctx.lineTo(...on(edge, 1, 0)); ctx.stroke();
  };
  for (const edge of ['left', 'right', 'top', 'bottom'] as EdgeName[]) {
    const kind = plan.edges[edge].kind;
    if (kind === 'wall') bar(edge, CHALK.white, w);
    if (kind === 'mirror') bar(edge, CHALK.blue, w);
  }
  for (const l of edgeLabels(plan)) {
    const color = PAIR_COLORS[l.pair % PAIR_COLORS.length];
    bar(l.edge, color, w * 0.7);
    ctx.fillStyle = color;
    for (const h of l.heads) {
      const len = 0.032, tip = h.at + len * h.dir, tail = h.at - len * h.dir;
      for (let k = 0; k <= l.pair % 2; k++) {      // second pair: double arrowheads
        const d = k * len * 1.7 * h.dir;
        ctx.beginPath();
        ctx.moveTo(...on(l.edge, tip + d, 0));
        ctx.lineTo(...on(l.edge, tail + d, 0));
        ctx.lineTo(...on(l.edge, tail + d, px * 0.034));
        ctx.closePath(); ctx.fill();
      }
    }
  }
}
