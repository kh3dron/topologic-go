// Hover, taps, dragging and the keyboard cursor for games played by picking
// cells (minesweeper, five in a row).

import { Board, cross, Frame } from '../engine/board';
import type { GameView } from '../views/kit';
import { createHost, KEY_HEADING, WASD_HEADING } from './host';
import { Scene, sceneFor, Spot } from './scene';

export interface CellGame {
  id: string;
  cellBase: number;
  board(): Board;
  paint(ctx: CanvasRenderingContext2D, spots: Spot[], look: { hover: number | null; cursor: number | null }): void;
  pick(cell: number, second: boolean): boolean;       // true = the position changed
  second?: string;                                    // key for the second action
}

function inside(s: Spot, x: number, y: number): boolean {
  let odd = false;
  for (let i = 0, j = s.ring.length - 1; i < s.ring.length; j = i++) {
    const [ax, ay] = s.ring[i], [bx, by] = s.ring[j];
    if ((ay > y) !== (by > y) && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) odd = !odd;
  }
  return odd;
}

export function cellHost(g: CellGame): Pick<GameView, 'renderCustom' | 'clickCell'> & { reset(): void } {
  let scene: Scene | null = null, of: Board | null = null, spots: Spot[] = [];
  let hover: number | null = null, cursor: { cell: number; frame: Frame } | null = null;

  function view(): Scene {
    const board = g.board();
    if (!scene || of !== board) { scene = sceneFor(board, { cellPx: g.cellBase, fit: true }); of = board; cursor = null; }
    return scene;
  }
  const at = (x: number, y: number): number | null => {
    for (let i = spots.length - 1; i >= 0; i--) if (!spots[i].ghost && inside(spots[i], x, y)) return spots[i].cell;
    return null;
  };
  function pick(cell: number, second: boolean): void {
    if (!g.pick(cell, second)) return;
    host.deps()?.refreshStatus();
    host.deps()?.rerender();
  }
  // Loose polygons have no sides to walk through: go to the neighbour that lies
  // most nearly that way on screen.
  function step(h: number): void {
    const board = g.board(), s = view();
    if (!cursor) {
      const mid = spots.length ? spots.reduce((a, q) => (Math.hypot(q.x - midX, q.y - midY) < Math.hypot(a.x - midX, a.y - midY) ? q : a)).cell : 0;
      cursor = { cell: mid, frame: s.upright(mid) };
    } else if (board.size !== null || board.next.some(v => v >= 0)) cursor = cross(board, cursor.cell, cursor.frame, h) ?? cursor;
    else {
      const here = spots.find(q => q.cell === cursor!.cell);
      const way = [[0, -1], [1, 0], [0, 1], [-1, 0]][h];
      const next = here && spots.filter(q => board.around[here.cell].includes(q.cell))
        .map(q => ({ q, k: ((q.x - here.x) * way[0] + (q.y - here.y) * way[1]) / Math.hypot(q.x - here.x, q.y - here.y) }))
        .sort((a, b) => b.k - a.k)[0];
      if (next && next.k > 0.4) cursor = { ...cursor, cell: next.q.cell };
    }
    if (board.size === null) s.follow({ ...cursor, plane: [0, 0], was: [0, 0], t: 1 });
  }
  let midX = 0, midY = 0;

  const host = createHost({
    id: g.id, cellBase: g.cellBase, cursor: 'pointer',
    draw(ctx, w, h, zoom, dt) {
      midX = w / 2; midY = h / 2;
      spots = view().layout(w, h, zoom, dt);
      g.paint(ctx, spots, { hover, cursor: cursor?.cell ?? null });
    },
    onTap(x, y, second) { const c = at(x, y); cursor = null; if (c !== null) pick(c, second); },
    onDrag: (dx, dy) => view().pan(dx, dy),
    onHover(x, y) { hover = y === null ? null : at(x, y); },
    onKey(key, down) {
      const h = KEY_HEADING[key] ?? WASD_HEADING[key];
      const act = key === 'Enter' || key === ' ' || key === g.second;
      if (h === undefined && !(cursor && (act || key === 'Escape'))) return false;
      if (!down) return true;
      if (h !== undefined) step(h);
      else if (key === 'Escape') cursor = null;
      else if (cursor) pick(cursor.cell, key === g.second);
      return true;
    },
  });
  return {
    renderCustom: host.renderCustom,
    clickCell: cell => pick(cell, false),
    reset() { scene?.reset(); cursor = null; hover = null; },
  };
}
