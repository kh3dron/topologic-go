// Chess on the hat, the aperiodic monotile. One tile is one square.
//
// "Straight on" needs no new idea. The hat has 13 sides, but one is twice as
// long as the other short ones, so against its neighbours it is a 14-gon, and
// in a 14-gon edge i faces edge i+7 and corner i faces corner i+7.
//
//   - Rook: leaves by an edge, and crosses each tile to the facing edge.
//   - Bishop: leaves by a corner, and crosses each tile to the facing corner.
//     Where an even number of tiles meet at a corner, the facing thing is a
//     tile, and the bishop enters it. Where an odd number meet it is a seam:
//     the bishop runs along the seam to its far end and asks again there. On
//     hexagons (three to a corner) this is exactly Glinski's bishop.
//   - Queen: either. King: one step of either.
//   - Knight: a rook step and a bishop step, in either order, turning as little
//     as possible between them: after crossing an edge, out by a corner beside
//     the facing edge; after a corner, by an edge beside the facing corner. On
//     squares and on hexagons this is exactly the usual knight.
//   - Pawn: to the tile most nearly ahead across an edge, two from its start;
//     captures on the touching tile either side of that. Promotes where no
//     tile lies ahead. No castling, no en passant.
//
// Every line can be travelled both ways. Lines bend, because the tiling does.
// No symmetry exchanges the two armies: this tiling has none.

import { Color, GameModule, GameResult, opponentOf } from '../core.ts';
import { HAT_CELLS, HAT_OUTLINE, hatPoint } from './hatpatch.ts';

export type HatPieceType = 'king' | 'queen' | 'rook' | 'bishop' | 'knight' | 'pawn';
export interface HatPiece { type: HatPieceType; color: Color; }
export type HatBoard = Map<number, HatPiece>;
export interface HatState { board: HatBoard; turn: Color; gameOver: Color | 'draw' | null; }
export interface HatMove { from: number; to: number; }

const SIDES = 14, HALF = 7;
const FILES = 8, RANKS = 11;

// ==================== THE TILING AS A MESH ====================
// Built on the whole patch; the chessboard is a window cut from its middle.
type Item = { tile: number; corner: number } | { seam: string };
const corners = HAT_CELLS.map(h => HAT_OUTLINE.map(p => hatPoint(h, p).join()));
const seamOf = (t: number, e: number): string => [corners[t][e], corners[t][(e + 1) % SIDES]].sort().join('|');
const mod = (i: number): number => ((i % SIDES) + SIDES) % SIDES;

const sidesOfSeam = new Map<string, { tile: number; edge: number }[]>();
corners.forEach((_, tile) => {
  for (let edge = 0; edge < SIDES; edge++) {
    const k = seamOf(tile, edge);
    sidesOfSeam.set(k, [...(sidesOfSeam.get(k) ?? []), { tile, edge }]);
  }
});
const across = (tile: number, edge: number) => sidesOfSeam.get(seamOf(tile, edge))!.find(s => s.tile !== tile) ?? null;

// Tiles and seams in turn around a corner point; null on the rim of the patch.
const around = new Map<string, Item[] | null>();
corners.forEach((ring, t0) => ring.forEach((v, c0) => {
  if (around.has(v)) return;
  const items: Item[] = [];
  let tile = t0, corner = c0, edge = c0;
  do {
    items.push({ tile, corner }, { seam: seamOf(tile, edge) });
    const next = across(tile, edge);
    if (!next) { around.set(v, null); return; }
    tile = next.tile;
    corner = corners[tile].indexOf(v);
    edge = next.edge === corner ? mod(corner - 1) : corner;
  } while (tile !== t0);
  around.set(v, items);
}));

const xy = (q: readonly [number, number]): [number, number] => [q[0] + q[1] / 2, (q[1] * Math.sqrt(3)) / 2];
const middle = HAT_CELLS.map(h => xy(hatPoint(h, [1.5, 0.25])));
const AREA = 8 * Math.sqrt(3);
const UNIT = Math.sqrt(AREA);                              // side of a square of one hat's area
const SHIFT = [1, 2];                                      // where nobody can capture on move one and the armies are most even
const centre = [0, 1].map(i => middle.reduce((s, p) => s + p[i], 0) / middle.length + SHIFT[i]);
const inWindow = (t: number): boolean =>
  Math.abs(middle[t][0] - centre[0]) <= (FILES * UNIT) / 2 && Math.abs(middle[t][1] - centre[1]) <= (RANKS * UNIT) / 2;

export const HAT_CHESS_TILES: readonly number[] = HAT_CELLS.map((_, t) => t).filter(inWindow);   // patch index of each cell
const cellOf = new Map(HAT_CHESS_TILES.map((t, i) => [t, i]));

// ==================== LINES ====================
type Step = { tile: number; next: number } | null;         // next: the edge or corner to leave by
const edgeStep = (tile: number, edge: number): Step => {
  const s = across(tile, edge);
  return s && { tile: s.tile, next: mod(s.edge + HALF) };
};
function cornerStep(tile: number, corner: number): Step {
  let v = corners[tile][corner];
  let same = (i: Item): boolean => 'tile' in i && i.tile === tile && i.corner === corner;
  for (let guard = 0; guard < 50; guard++) {
    const items = around.get(v);
    if (!items) return null;
    const out = items[(items.findIndex(same) + items.length / 2) % items.length];
    if ('tile' in out) return { tile: out.tile, next: mod(out.corner + HALF) };
    v = out.seam.split('|').find(p => p !== v)!;
    same = i => 'seam' in i && i.seam === out.seam;
  }
  return null;
}
function line(from: number, exit: number, step: typeof edgeStep): number[] {
  const out: number[] = [];
  for (let at = step(from, exit); at && at.tile !== from && cellOf.has(at.tile) && out.length < 200; at = step(at.tile, at.next)) {
    out.push(cellOf.get(at.tile)!);
  }
  return out;
}
const exits = [...Array(SIDES).keys()];
const lines = (step: typeof edgeStep): number[][][] => HAT_CHESS_TILES.map(t => exits.map(i => line(t, i, step)).filter(l => l.length > 0));
export const hatRookLines = lines(edgeStep);
export const hatBishopLines = lines(cornerStep);
const queenLines = hatRookLines.map((l, c) => [...l, ...hatBishopLines[c]]);
const kingSteps = queenLines.map(ls => [...new Set(ls.map(l => l[0]))]);
export const hatKnightJumps: number[][] = HAT_CHESS_TILES.map(t => {
  const out = new Set<number>();
  const add = (to: Step): void => { if (to && to.tile !== t && cellOf.has(to.tile)) out.add(cellOf.get(to.tile)!); };
  for (const e of exits) {
    const s = across(t, e);
    if (!s) continue;
    for (const c of [s.edge + HALF, s.edge + HALF + 1]) add(cornerStep(s.tile, mod(c)));
  }
  for (const c of exits) {
    const s = cornerStep(t, c);
    if (s) for (const e of [s.next, s.next - 1]) add(edgeStep(s.tile, mod(e)));
  }
  return [...out];
});

// ==================== PAWNS ====================
const touching: number[][] = HAT_CHESS_TILES.map(t => [...new Set(corners[t].flatMap(v =>
  (around.get(v) ?? []).flatMap(i => ('tile' in i && i.tile !== t && cellOf.has(i.tile) ? [cellOf.get(i.tile)!] : []))))]);
const beside: number[][] = HAT_CHESS_TILES.map(t => [...new Set(exits.flatMap(e => {
  const s = across(t, e);
  return s && cellOf.has(s.tile) ? [cellOf.get(s.tile)!] : [];
}))]);
// signed angle from straight ahead, white moving toward -y
function bearing(from: number, to: number, color: Color): number {
  const a = middle[HAT_CHESS_TILES[from]], b = middle[HAT_CHESS_TILES[to]], s = color === 'white' ? 1 : -1;
  return Math.atan2(s * (b[0] - a[0]), s * (a[1] - b[1]));
}
const AHEAD = (Math.PI * 4) / 9;
interface PawnMoves { ahead: number | null; captures: number[]; }
function pawnMoves(color: Color): PawnMoves[] {
  return HAT_CHESS_TILES.map((_, c) => {
    const b = (n: number): number => bearing(c, n, color);
    const ahead = beside[c].filter(n => Math.abs(b(n)) <= AHEAD).sort((x, y) => Math.abs(b(x)) - Math.abs(b(y)))[0] ?? null;
    if (ahead === null) return { ahead, captures: [] };
    const others = touching[c].filter(n => n !== ahead && Math.abs(b(n)) < Math.PI / 2);
    const left = others.filter(n => b(n) < b(ahead)).sort((x, y) => b(y) - b(x))[0];
    const right = others.filter(n => b(n) > b(ahead)).sort((x, y) => b(x) - b(y))[0];
    return { ahead, captures: [left, right].filter(n => n !== undefined) };
  });
}
export const hatPawnMoves: Record<Color, PawnMoves[]> = { white: pawnMoves('white'), black: pawnMoves('black') };

// ==================== SETUP ====================
// The usual ranks laid over the window: each man takes the free tile nearest
// the middle of its square.
const BACK: HatPieceType[] = ['rook', 'knight', 'bishop', 'queen', 'king', 'bishop', 'knight', 'rook'];
const SETUP: [number, HatPiece][] = [];
const pawnStart: Record<Color, Set<number>> = { white: new Set(), black: new Set() };
{
  const taken = new Set<number>();
  const nearest = (file: number, rank: number): number => {
    const x = centre[0] + (file + 0.5 - FILES / 2) * UNIT, y = centre[1] + (rank + 0.5 - RANKS / 2) * UNIT;
    const d = (c: number): number => Math.hypot(middle[HAT_CHESS_TILES[c]][0] - x, middle[HAT_CHESS_TILES[c]][1] - y);
    const best = HAT_CHESS_TILES.map((_, c) => c).filter(c => !taken.has(c)).sort((a, b) => d(a) - d(b))[0];
    taken.add(best);
    return best;
  };
  for (const [color, back, front] of [['black', 0, 1], ['white', RANKS - 1, RANKS - 2]] as [Color, number, number][]) {
    BACK.forEach((type, file) => SETUP.push([nearest(file, back), { type, color }]));
    BACK.forEach((_, file) => {
      const c = nearest(file, front);
      SETUP.push([c, { type: 'pawn', color }]);
      pawnStart[color].add(c);
    });
  }
}

// ==================== MOVES ====================
function pseudo(board: HatBoard, from: number): number[] {
  const piece = board.get(from)!;
  const open = (c: number): boolean => board.get(c)?.color !== piece.color;
  const slide = (ls: number[][]): number[] => {
    const out: number[] = [];
    for (const l of ls) {
      for (const c of l) {
        const hit = board.get(c);
        if (!hit || hit.color !== piece.color) out.push(c);
        if (hit) break;
      }
    }
    return out;
  };
  switch (piece.type) {
    case 'rook': return slide(hatRookLines[from]);
    case 'bishop': return slide(hatBishopLines[from]);
    case 'queen': return slide(queenLines[from]);
    case 'king': return kingSteps[from].filter(open);
    case 'knight': return hatKnightJumps[from].filter(open);
    case 'pawn': {
      const table = hatPawnMoves[piece.color], { ahead, captures } = table[from];
      const out = captures.filter(c => board.has(c) && open(c));
      if (ahead !== null && !board.has(ahead)) {
        out.push(ahead);
        const two = table[ahead].ahead;
        if (pawnStart[piece.color].has(from) && two !== null && !board.has(two)) out.push(two);
      }
      return out;
    }
  }
}

// The cells passed on the way to a legal destination, ending with it.
export function hatRoute(state: HatState, from: number, to: number): number[] {
  const piece = state.board.get(from);
  const ls = piece?.type === 'rook' ? hatRookLines[from] : piece?.type === 'bishop' ? hatBishopLines[from] : piece?.type === 'queen' ? queenLines[from] : [];
  const open = ls.map(l => l.slice(0, l.indexOf(to) + 1)).filter(l => l.length > 0 && l.slice(0, -1).every(c => !state.board.has(c)));
  if (piece?.type === 'pawn') {
    const { ahead } = hatPawnMoves[piece.color][from];
    if (ahead !== null && ahead !== to && !state.board.has(to)) return [ahead, to];
  }
  return open.sort((a, b) => a.length - b.length)[0] ?? [to];
}

function kingAttacked(board: HatBoard, color: Color): number | null {
  let king = -1;
  for (const [c, p] of board) if (p.type === 'king' && p.color === color) king = c;
  for (const [c, p] of board) if (p.color !== color && pseudo(board, c).includes(king)) return king;
  return null;
}

function after(board: HatBoard, from: number, to: number): HatBoard {
  const next = new Map(board), piece = next.get(from)!;
  next.delete(from);
  next.set(to, piece.type === 'pawn' && hatPawnMoves[piece.color][to].ahead === null ? { type: 'queen', color: piece.color } : piece);
  return next;
}

export const hatCheckedKing = (state: HatState): number | null => kingAttacked(state.board, state.turn);

export function hatLegalDestinations(state: HatState, from: number): Set<number> {
  const piece = state.board.get(from);
  if (!piece || state.gameOver) return new Set();
  return new Set(pseudo(state.board, from).filter(to => kingAttacked(after(state.board, from, to), piece.color) === null));
}

export const initialHatState = (): HatState => ({ board: new Map(SETUP), turn: 'white', gameOver: null });

export function applyHatMove(state: HatState, { from, to }: HatMove): HatState {
  const next: HatState = { board: after(state.board, from, to), turn: opponentOf(state.turn), gameOver: null };
  for (const [c, p] of next.board) if (p.color === next.turn && hatLegalDestinations(next, c).size > 0) return next;
  return { ...next, gameOver: hatCheckedKing(next) === null ? 'draw' : state.turn };
}

export const hatChessModule: GameModule<HatState, HatMove, null> = {
  id: 'hatchess',
  name: 'Monotile Chess',
  boardFamily: 'hat',
  catalog: {
    group: 'Aperiodic',
    board: 'Hat monotile',
    surface: 'one tile that never repeats',
    spec: [`${HAT_CHESS_TILES.length} HATS`, 'ROOKS CROSS TO THE FACING EDGE', 'BISHOPS CROSS CORNERS AND RUN ALONG SEAMS'],
    badge: 'APERIODIC BOARD',
    preview: 'hat',
  },
  initialState: () => initialHatState(),
  isLegalMove: (state, move) => state.board.get(move.from)?.color === state.turn && hatLegalDestinations(state, move.from).has(move.to),
  applyMove(state, move) {
    const next = applyHatMove(state, move);
    const result: GameResult = next.gameOver ? { status: 'done', winner: next.gameOver } : { status: 'active', turn: next.turn };
    return { state: next, result };
  },
  serialize: state => ({ board: [...state.board], turn: state.turn, gameOver: state.gameOver }),
  deserialize(data) {
    const d = data as { board: [number, HatPiece][]; turn: Color; gameOver: HatState['gameOver'] };
    return { board: new Map(d.board), turn: d.turn, gameOver: d.gameOver ?? null };
  },
};
