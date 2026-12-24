// The arcade games on the stage: the round being played in the dock, and
// demos that play themselves in the catalog.

import { paintFive, paintMines, paintTron } from '../arcade/paint';
import { squareSpot } from '../arcade/scene';
import type { Pt, Spot } from '../arcade/scene';
import { paintSpace } from '../arcade/space';
import { ARENA_MAP, boardOf, hyperPatch, solidOf } from '../engine/arenas';
import { Board, faceSides, UPRIGHT } from '../engine/board';
import { bestFive, FIVE_SIZE, initialFive, placeFive } from '../engine/games/five';
import type { FiveState } from '../engine/games/five';
import { HYPER_BASE_BOUNDARY, HYPER_INRADIUS } from '../engine/games/hyperchess';
import { flagCell, initialMines, MINES_SIZE, minesNear, openCell } from '../engine/games/mines';
import type { MinesState } from '../engine/games/mines';
import { initialRocks, shipOnBoard, stepRocks } from '../engine/games/rocks';
import type { RocksState } from '../engine/games/rocks';
import { initialTron, stepTron, TRON_SIZE } from '../engine/games/tron';
import type { TronState } from '../engine/games/tron';
import type { GameType } from '../state';
import type { Topology } from '../topology';
import { once, hatGeometry, hexGeometry, tilingGeometry } from './boards';
import type { CellBoard, Mark, QuotientBoard, SkinBoard, StageBoard } from './model';
import { CHALK } from './polygon';
import { planSurface } from './plan';

type Ctx = CanvasRenderingContext2D;

// ==================== TEXTURES ====================
const NONE = [null, null, null, null], NO_WALLS = [false, false, false, false];
const sheets = new Map<string, Spot[]>();
function sheet(n: number, px: number): Spot[] {
  const id = `${n}:${px}`, s = px / n;
  if (!sheets.has(id)) sheets.set(id, Array.from({ length: n * n }, (_, cell) =>
    squareSpot(cell, ((cell % n) + 0.5) * s, (Math.floor(cell / n) + 0.5) * s, s, UPRIGHT, n, NONE, NO_WALLS, (Math.floor(cell / n) + cell % n) & 1)));
  return sheets.get(id)!;
}

export const atlasColumns = (cells: number): number => Math.ceil(Math.sqrt(cells));

// Every face of a solid laid out in rows; the sides where it bends are drawn in.
function atlas(id: string, px: number): Spot[] {
  const key = `${id}:${px}`;
  if (!sheets.has(key)) {
    const { faces, board } = solidOf(id), n = atlasColumns(board.cells), s = px / n;
    sheets.set(key, faces.map((f, cell) => {
      const parity = (Math.floor(f.center[0]) + Math.floor(f.center[1]) + Math.floor(f.center[2])) & 1;
      const spot = squareSpot(cell, ((cell % n) + 0.5) * s, (Math.floor(cell / n) + 0.5) * s, s, UPRIGHT, n, NONE, NO_WALLS, parity);
      const bends = faceSides(f).map((_, d) => {
        const to = faces[board.next[cell * 4 + d]].normal;
        return f.normal[0] * to[0] + f.normal[1] * to[1] + f.normal[2] * to[2] < 0.5;
      });
      return { ...spot, lines: bends.flatMap((b, d) => (b ? [{ a: spot.ring[d] as Pt, b: spot.ring[(d + 1) & 3] as Pt, color: CHALK.light, wide: false }] : [])) };
    }));
  }
  return sheets.get(key)!;
}

export interface ArcadeState { tron?: TronState; rocks?: RocksState; mines?: MinesState; five?: FiveState; }
export function paintArcade(ctx: Ctx, px: number, s: ArcadeState): void {
  if (s.rocks) {
    ctx.fillStyle = '#26312e';
    ctx.fillRect(0, 0, px, px);
    ctx.save(); ctx.scale(px, px); paintSpace(ctx, s.rocks); ctx.restore();
  } else if (s.tron) paintTron(ctx, sheet(TRON_SIZE, px), s.tron, boardOf(s.tron.boardId, TRON_SIZE), 1);
  else if (s.mines) paintMines(ctx, sheet(MINES_SIZE, px), s.mines);
  else if (s.five) paintFive(ctx, sheet(FIVE_SIZE, px), s.five, boardOf(s.five.topo.id, FIVE_SIZE));
}

export function arcadeSheet(topo: Topology, game: GameType, state: () => ArcadeState, tick?: (dt: number) => boolean): QuotientBoard {
  const plan = planSurface(topo);
  const size = game === 'tron' ? TRON_SIZE : game === 'mines' ? MINES_SIZE : game === 'five' ? FIVE_SIZE : 1;
  return { kind: 'quotient', name: `${plan.name}:${topo.id}`, plan, topo, size, tick, live: true, paint: (ctx, px) => paintArcade(ctx, px, state()) };
}

// ==================== DEMOS ====================
const seed = () => Math.floor(Math.random() * 2 ** 32);

function tronDemo(id: string): { state: () => TronState; tick(dt: number): boolean } {
  const riders = id === 'knot' || id === 'hyper46' ? 3 : 2;
  const fresh = (): TronState => ({ ...initialTron(id, 0, riders, seed()), status: 'playing' });
  let s = fresh(), clock = 0;
  for (let k = 0; k < 22 && s.status === 'playing'; k++) s = stepTron(s);
  return {
    state: () => s,
    tick(dt) {
      clock += dt;
      if (clock < (s.status === 'over' ? 2.6 : 0.11)) return false;
      clock = 0;
      s = s.status === 'over' ? fresh() : stepTron(s);
      return true;
    },
  };
}

function minesDemo(id: string): MinesState {
  const b = boardOf(id, MINES_SIZE);
  let s = openCell(initialMines(id, 'medium'), b.size ? Math.floor(b.cells * 0.53) : 0, 20261223);
  // flag what a careful player already knows
  for (let c = 0; c < b.cells; c++) {
    if (!s.open[c]) continue;
    const shut = b.around[c].filter(x => !s.open[x]);
    if (shut.length === minesNear(s, c)) for (const x of shut) if (!s.flags[x]) s = flagCell(s, x);
  }
  return s;
}

function fiveDemo(topo: Topology): { state: () => FiveState; tick(dt: number): boolean } {
  let s = initialFive(topo), clock = 0;
  const go = () => { s = s.gameOver ? initialFive(topo) : placeFive(s, bestFive(s, Math.random)); };
  for (let k = 0; k < 6 && !s.gameOver; k++) go();
  return { state: () => s, tick(dt) { clock += dt; if (clock < (s.gameOver ? 3 : 0.8)) return false; clock = 0; go(); return true; } };
}

function rocksDemo(topo: Topology): { state: () => RocksState; tick(dt: number): boolean } {
  let s: RocksState = { ...initialRocks(topo, seed()), status: 'playing', lives: 1e9 }, clock = 0, t = 0;
  return {
    state: () => s,
    tick(dt) {
      clock += dt; t += dt;
      if (clock < 0.045) return false;
      const [x, y] = shipOnBoard(s), near = s.rocks.reduce((a, r) => Math.min(a, Math.hypot(r.x - x, r.y - y)), 1);
      const input = { turn: Math.sin(t * 0.7) > 0.1 ? 0.5 : 0, thrust: Math.sin(t * 1.3) > 0, fire: near < 0.45 };
      for (; clock > 0; clock -= 1 / 60) s = stepRocks(s, input, 1 / 60);
      clock = 0;
      return true;
    },
  };
}

function cellsDemo(id: string, game: GameType): CellBoard {
  const arena = ARENA_MAP.get(id)!;
  const geometry = arena.kind === 'hat' ? hatGeometry() : arena.kind === 'hex' ? hexGeometry()
    : once(`patch:${game}`, () => tilingGeometry(hyperPatch(game === 'tron' ? TRON_SIZE : MINES_SIZE).cells, HYPER_BASE_BOUNDARY, HYPER_INRADIUS));
  const base = { kind: 'cells' as const, name: arena.kind === 'hyper' ? '{4,6}' : arena.name, title: arena.name, about: arena.about, geometry, pieces: () => [] };
  if (game === 'tron') {
    const d = tronDemo(id);
    return { ...base, tick: d.tick, marks: () => new Map(d.state().owner.flatMap((o, c): [number, Mark][] => (o ? [[c, `rider${o}` as Mark]] : []))) };
  }
  const s = minesDemo(id);
  return { ...base, marks: () => new Map(s.open.flatMap((o, c): [number, Mark][] => (o ? [[c, minesNear(s, c) ? 'near' : 'open']] : s.flags[c] ? [[c, 'flag']] : [[c, 'shut']]))) };
}

function skinDemo(id: string, game: GameType): SkinBoard {
  const arena = ARENA_MAP.get(id)!, solid = solidOf(id);
  const base = { kind: 'skin' as const, name: arena.name, about: arena.about, solid, columns: atlasColumns(solid.board.cells) };
  if (game === 'mines') {
    const s = minesDemo(id);
    return { ...base, paint: (ctx, px) => paintMines(ctx, atlas(id, px), s) };
  }
  const d = tronDemo(id), board: Board = solid.board;
  return { ...base, tick: d.tick, paint: (ctx, px) => paintTron(ctx, atlas(id, px), d.state(), board, 1) };
}

export function arcadeDemo(game: GameType, topo: Topology | null, arenaId: string): StageBoard {
  if (!topo) return ARENA_MAP.get(arenaId)!.kind === 'solid' ? skinDemo(arenaId, game) : cellsDemo(arenaId, game);
  if (game === 'mines') { const mines = minesDemo(topo.id); return arcadeSheet(topo, game, () => ({ mines })); }
  if (game === 'five') { const d = fiveDemo(topo); return arcadeSheet(topo, game, () => ({ five: d.state() }), d.tick); }
  if (game === 'rocks') { const d = rocksDemo(topo); return arcadeSheet(topo, game, () => ({ rocks: d.state() }), d.tick); }
  const d = tronDemo(topo.id);
  return arcadeSheet(topo, game, () => ({ tron: d.state() }), d.tick);
}
