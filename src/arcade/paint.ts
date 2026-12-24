// Chalk drawings of the cell games, one spot at a time. Used by the play
// canvases, by the textures of the 3D boards and by the catalog demos.

import type { Board } from '../engine/board';
import type { FiveState } from '../engine/games/five';
import { MinesState, minesNear } from '../engine/games/mines';
import type { TronState } from '../engine/games/tron';
import { CHALK, FLAT } from '../surface/polygon';
import type { Pt, Spot } from './scene';

type Ctx = CanvasRenderingContext2D;
export const RIDERS = [CHALK.orange, CHALK.blue, CHALK.green, CHALK.yellow];
export const RIDER_NAMES = ['Orange', 'Blue', 'Green', 'Yellow'];

const shades = new Map<string, string>();
function shaded(hex: string, k: number): string {
  if (k === 1) return hex;
  const id = `${hex}${Math.round(k * 24)}`;
  let c = shades.get(id);
  if (!c) {
    const v = [1, 3, 5].map(i => Math.min(255, Math.round(parseInt(hex.slice(i, i + 2), 16) * (Math.round(k * 24) / 24))));
    shades.set(id, c = `rgb(${v.join()})`);
  }
  return c;
}

const between = (a: Pt, b: Pt, k: number): Pt => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];

function outline(ctx: Ctx, s: Spot, inset = 0): void {
  ctx.beginPath();
  s.ring.forEach((p, i) => {
    const [x, y] = inset ? between(p, [s.x, s.y], inset) : p;
    if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y);
  });
  ctx.closePath();
}

const GROUND = ['#34433f', '#2e3b38', '#283431'];

// Cell by cell, so that on a solid nearer cells cover farther ones.
function paintCells(ctx: Ctx, spots: Spot[], fill: (s: Spot) => string, content: (s: Spot) => void): void {
  for (const s of spots) {
    ctx.globalAlpha = s.ghost ? 0.13 : 1;
    ctx.fillStyle = shaded(fill(s), s.shade);
    outline(ctx, s);
    ctx.fill();
    if (s.r > 3) { ctx.strokeStyle = 'rgba(241,236,221,0.09)'; ctx.lineWidth = 1; ctx.stroke(); }
    if (s.ghost) ctx.globalAlpha = 0.3;
    content(s);
    for (const l of s.lines) {
      ctx.strokeStyle = l.color;
      ctx.lineWidth = Math.min(6, Math.max(1, s.r * (l.wide ? 0.22 : 0.13)));
      ctx.beginPath(); ctx.moveTo(...l.a); ctx.lineTo(...l.b); ctx.stroke();
    }
  }
  ctx.globalAlpha = 1;
}

// ==================== LIGHT CYCLES ====================
// t: how far the riders are into the current tick.
export function paintTron(ctx: Ctx, spots: Spot[], s: TronState, board: Board, t: number): void {
  const part = new Map<number, number>();      // side -> how much of the half line between it and the centre is drawn
  const heads = new Map<number, { rider: number; side: number; k: number }>();
  s.riders.forEach((r, i) => {
    if (r.from === null) { heads.set(r.cell, { rider: i, side: -1, k: 0 }); return; }
    const way = [0, 1, 2, 3].find(d => s.links[r.from! * 4 + d] === i + 1 && board.next[r.from! * 4 + d] === r.cell);
    const entry = [0, 1, 2, 3].find(d => s.links[r.cell * 4 + d] === i + 1);
    const k = r.alive ? t : 1;
    if (way === undefined || entry === undefined) return;
    if (k < 0.5) {
      part.set(r.from * 4 + way, k * 2); part.set(r.cell * 4 + entry, 0);
      heads.set(r.from, { rider: i, side: way, k: k * 2 });
    } else {
      part.set(r.cell * 4 + entry, k * 2 - 1);
      heads.set(r.cell, { rider: i, side: entry, k: 2 - k * 2 });
    }
  });

  paintCells(ctx, spots, q => GROUND[q.tone], q => {
    const mine = s.owner[q.cell];
    if (!mine) return;
    const c: Pt = [q.x, q.y], color = RIDERS[mine - 1], alive = s.riders[mine - 1].alive;
    const arms: Pt[][] = [];
    let whole = true;
    for (let d = 0; d < 4; d++) {
      if (!s.links[q.cell * 4 + d]) continue;
      const k = part.get(q.cell * 4 + d) ?? 1;
      if (k < 1) whole = false;
      // out of the centre for the side being left, into it for the side being entered
      if (k > 0) arms.push(heads.get(q.cell)?.side === d && k < 1 && t < 0.5 ? [c, between(c, q.mid[d], k)] : [q.mid[d], between(q.mid[d], c, k)]);
    }
    const trace = () => {
      ctx.beginPath();
      if (arms.length === 2 && whole) { ctx.moveTo(...arms[0][0]); ctx.lineTo(...c); ctx.lineTo(...arms[1][0]); }
      else for (const [a, b] of arms) { ctx.moveTo(...a); ctx.lineTo(...b); }
      ctx.stroke();
    };
    const dim = ctx.globalAlpha * (alive ? 1 : 0.55);
    ctx.lineJoin = 'round';
    ctx.strokeStyle = color;
    ctx.globalAlpha = dim * 0.28; ctx.lineWidth = q.r * 1.15; trace();
    ctx.globalAlpha = dim; ctx.lineWidth = q.r * 0.5; trace();
    ctx.strokeStyle = '#fffaf0';
    ctx.globalAlpha = dim * 0.6; ctx.lineWidth = q.r * 0.13; trace();
    const h = heads.get(q.cell);
    if (h) {
      const [x, y] = h.side < 0 ? c : between(c, q.mid[h.side], h.k);
      ctx.globalAlpha = 1;
      if (s.riders[h.rider].alive) {
        ctx.fillStyle = RIDERS[h.rider];
        ctx.beginPath(); ctx.arc(x, y, q.r * 0.72, 0, 7); ctx.fill();
        ctx.fillStyle = '#fffaf0';
        ctx.beginPath(); ctx.arc(x, y, q.r * 0.4, 0, 7); ctx.fill();
      } else {
        const e = q.r * 0.7;
        ctx.strokeStyle = CHALK.white; ctx.lineWidth = Math.max(1.5, q.r * 0.24);
        ctx.beginPath(); ctx.moveTo(x - e, y - e); ctx.lineTo(x + e, y + e); ctx.moveTo(x + e, y - e); ctx.lineTo(x - e, y + e); ctx.stroke();
      }
    }
  });
}

// ==================== MINESWEEPER ====================
const COUNT = ['', CHALK.blue, CHALK.green, CHALK.pink, CHALK.yellow, CHALK.orange, '#d7b6f0', '#f1ecdd', '#a9b3a8'];

export function paintMines(ctx: Ctx, spots: Spot[], s: MinesState, look: { hover?: number | null; cursor?: number | null } = {}): void {
  const lost = s.status === 'lost', won = s.status === 'won';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  paintCells(ctx, spots, q => {
    if (s.open[q.cell]) return q.cell === s.hit ? '#a5584e' : GROUND[2];
    return look.hover === q.cell && !lost && !won ? '#a9b3a8' : q.tone === 0 ? '#84928a' : q.tone === 1 ? '#74827a' : '#6b7972';
  }, q => {
    const mine = s.mines?.[q.cell] ?? false, u = q.r;
    if (u < 2) return;
    if (!s.open[q.cell] && !(lost && mine && !s.flags[q.cell])) {
      ctx.strokeStyle = 'rgba(241,236,221,0.4)'; ctx.lineWidth = Math.max(0.6, u * 0.07);
      outline(ctx, q, 0.1); ctx.stroke();
      if (s.flags[q.cell] || (won && mine)) {
        ctx.fillStyle = '#1c2523'; ctx.fillRect(q.x - u * 0.34, q.y - u * 0.6, u * 0.13, u * 1.2);
        ctx.fillStyle = CHALK.orange;
        ctx.beginPath(); ctx.moveTo(q.x - u * 0.24, q.y - u * 0.62); ctx.lineTo(q.x + u * 0.55, q.y - u * 0.24); ctx.lineTo(q.x - u * 0.24, q.y + u * 0.14); ctx.fill();
        if (lost && !mine) {
          ctx.strokeStyle = '#1c2523'; ctx.lineWidth = u * 0.16;
          ctx.beginPath(); ctx.moveTo(q.x - u * 0.6, q.y + u * 0.6); ctx.lineTo(q.x + u * 0.6, q.y - u * 0.6); ctx.stroke();
        }
      }
    } else if (mine) {
      ctx.fillStyle = '#101614';
      ctx.beginPath(); ctx.arc(q.x, q.y, u * 0.46, 0, 7); ctx.fill();
      ctx.strokeStyle = CHALK.white; ctx.lineWidth = Math.max(1, u * 0.09); ctx.stroke();
    } else {
      const n = minesNear(s, q.cell);
      if (n && u > 3) {
        ctx.fillStyle = COUNT[Math.min(n, 8)];
        ctx.font = `600 ${(u * (n > 9 ? 1 : 1.25)).toFixed(1)}px "Helvetica Neue", Helvetica, Arial, sans-serif`;
        ctx.fillText(String(n), q.x, q.y + u * 0.06);
      }
    }
    if (look.cursor === q.cell) { ctx.strokeStyle = CHALK.orange; ctx.lineWidth = Math.max(2, u * 0.16); outline(ctx, q, 0.08); ctx.stroke(); }
  });
}

// ==================== FIVE IN A ROW ====================
export function paintFive(ctx: Ctx, spots: Spot[], s: FiveState, board: Board, look: { hover?: number | null; cursor?: number | null } = {}): void {
  paintCells(ctx, spots, q => (q.tone ? '#2a3734' : '#2e3b38'), q => {
    ctx.strokeStyle = 'rgba(241,236,221,0.42)'; ctx.lineWidth = Math.max(0.8, q.r * 0.06);
    ctx.beginPath();
    q.mid.forEach((m, d) => { if (board.next[q.cell * 4 + d] >= 0) { ctx.moveTo(q.x, q.y); ctx.lineTo(...m); } });
    ctx.stroke();
    const stone = s.board[q.cell], base = ctx.globalAlpha;
    const ghost = !stone && !s.gameOver && look.hover === q.cell;
    if (stone || ghost) {
      const black = (stone ?? s.turn) === 'black';
      if (ghost) ctx.globalAlpha = 0.45;
      ctx.beginPath(); ctx.arc(q.x, q.y, q.r * 0.82, 0, 7);
      ctx.fillStyle = black ? FLAT.blackFill : FLAT.whiteFill; ctx.fill();
      ctx.strokeStyle = black ? FLAT.blackLine : FLAT.whiteLine; ctx.lineWidth = Math.max(1, q.r * 0.08); ctx.stroke();
      ctx.globalAlpha = base;
      if (s.line?.includes(q.cell) || (!s.line && s.lastMove === q.cell)) {
        ctx.strokeStyle = CHALK.orange; ctx.lineWidth = q.r * (s.line ? 0.24 : 0.12);
        ctx.beginPath(); ctx.arc(q.x, q.y, q.r * (s.line ? 0.62 : 0.3), 0, 7); ctx.stroke();
      }
    }
    if (look.cursor === q.cell) { ctx.strokeStyle = CHALK.orange; ctx.lineWidth = Math.max(2, q.r * 0.12); outline(ctx, q, 0.08); ctx.stroke(); }
  });
}
