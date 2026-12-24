// Live 3D view for the play page, for every game: the current position on the
// stage, repainted after each board render and clickable. A click resolves to a
// cell and goes through the same entry point as a click on the flat board, so
// 3D moves share its turn, legality and online gating.

import { currentGame, currentTopology } from '../state';
import { chessBoard, getLegalDestinations, selectedSquare } from '../chess';
import { goBoard, goLastMove } from '../go';
import { allHexCells, hexKey, hexLegalDestinations, hexCheckedKingKey, hexBoard, hexSelected, clickHex } from '../hexchess';
import {
  clickHexTorus, hexTorusBoard, hexTorusCheckedKingKey, hexTorusLegalDestinations, hexTorusSelected,
} from '../hextorus';
import {
  hexTorusGoBoard, hexTorusGoCoords, hexTorusGoGameOver, hexTorusGoIndex, hexTorusGoLastMove, placeHexTorusGoStone,
} from '../hextorusgo';
import { parseHexKey } from '../engine/games/hexchess';
import { HEXT_RADIUS } from '../engine/games/hextorus';
import { clickHyper, hyperBoard, hyperCheckedKingCell, hyperLegalDestinations, hyperSelected } from '../hyperchess';
import { hyperGoBoard, hyperGoGameOver, hyperGoLastMove, placeHyperGoStone } from '../hypergo';
import { clickPenta, pentaBoard, pentaCheckedKingCell, pentaLegalDestinations, pentaSelected } from '../pentachess';
import { hatGoTable, hexGoTable } from '../cellgo';
import type { CellGoTable } from '../cellgo';
import { clickHat, hatChecked, hatDestinations, hatSelected, hatState } from '../hatchess';
import { fiveState } from '../five';
import { minesState } from '../mines';
import { rocksState, rocksVersion } from '../rocks';
import { tronState, tronVersion } from '../tron';
import { arcadeSheet } from './demos';
import { snakeBodySet, snakeFood, snakeHeadKey } from '../snake';
import { viewFor } from '../views';
import { clickCanonicalCell, onBoardRendered, renderBoard, updateStatus } from '../render';
import {
  chessPieces, goStones, hatChessGeometry, hatGeometry, hexCellIndex, hexGeometry, hexPieces, hexTorusFrame, hexTorusPieces, hyperGeometry, mapPieces, pentaGeometry,
} from './boards';
import type { CellBoard, CellGeometry, CellPiece, Mark, PieceSpec, StageBoard } from './model';
import { planSurface } from './plan';
import { createStage, Pick, Stage, View } from './stage';
import { Cell, paintChess, paintGo, paintHexRhombus, paintSnake } from './texture';

export interface LiveSurface {
  refresh(): void;          // game or topology changed: rebuild the board
  destroy(): void;
}

function marksFrom(selected: number | null, dests: Iterable<number>, checked: number | null, taken: (c: number) => boolean): Map<number, Mark> {
  const m = new Map<number, Mark>();
  if (checked !== null) m.set(checked, 'check');
  for (const d of dests) m.set(d, taken(d) ? 'capture' : 'dest');
  if (selected !== null) m.set(selected, 'selected');
  return m;
}

function snakePieces(): PieceSpec[] {
  const out: PieceSpec[] = [];
  for (const key of snakeBodySet) {
    const [r, c] = key.split(',').map(Number);
    out.push({ row: r + 0.5, col: c + 0.5, type: key === snakeHeadKey ? 'head' : 'segment', ink: 'green' });
  }
  if (snakeFood) out.push({ row: snakeFood[0] + 0.5, col: snakeFood[1] + 0.5, type: 'apple', ink: 'red' });
  return out;
}

function hexMarks(): Map<number, Mark> {
  const ix = hexCellIndex(), checked = hexCheckedKingKey();
  const dests = hexSelected ? [...hexLegalDestinations(hexSelected)] : [];
  const taken = new Set([...hexBoard.keys()].map(k => ix.get(k)!));
  return marksFrom(hexSelected ? ix.get(hexSelected)! : null, dests.map(k => ix.get(k)!), checked ? ix.get(checked)! : null, c => taken.has(c));
}

// The stage follows the selected piece, else the cell played last.
let lastFocus: number | null = null;
const focusOn = (cell: number | null, start: number | null = null): number | null =>
  (cell !== null ? (lastFocus = cell) : lastFocus ?? (lastFocus = start));
const kingOf = (board: Map<number, { type: string; color: string }>): number | null =>
  [...board].find(([, p]) => p.type === 'king' && p.color === 'white')?.[0] ?? null;

function boardNow(): StageBoard {
  const cells = (name: string, geometry: CellGeometry, pieces: () => CellPiece[], marks: () => Map<number, Mark>, focus?: () => number | null): CellBoard =>
    ({ kind: 'cells', name, geometry, pieces, marks, focus });
  const axial = (key: string): Cell => { const [q, r] = parseHexKey(key); return [q + HEXT_RADIUS, r + HEXT_RADIUS]; };
  const table = (title: string, geometry: CellGeometry, t: CellGoTable): CellBoard => ({
    kind: 'cells', name: title, title, geometry,
    pieces: () => t.state.board.flatMap((s, cell): CellPiece[] => (s ? [{ cell, type: 'stone', ink: s }] : [])),
    marks: () => new Map(t.state.lastMove !== null ? [[t.state.lastMove, 'last']] : []),
  });
  switch (currentGame) {
    case 'hexgo': return table('Hexagon', hexGeometry(), hexGoTable);
    case 'hatchess': return {
      ...cells('Hat monotile', hatChessGeometry(), () => mapPieces(hatState().board),
        () => marksFrom(hatSelected, hatDestinations(), hatChecked(), c => hatState().board.has(c))),
      title: 'Hat monotile',
    };
    case 'hatgo': return table('Hat monotile', hatGeometry(), hatGoTable);
    case 'hexchess': return cells('Hexagon', hexGeometry(), () => hexPieces(hexBoard), hexMarks);
    case 'hyperchess': return cells('{4,6}', hyperGeometry(), () => mapPieces(hyperBoard), () => marksFrom(
      hyperSelected, hyperSelected !== null ? hyperLegalDestinations(hyperSelected) : [], hyperCheckedKingCell(), c => hyperBoard.has(c),
    ), () => focusOn(hyperSelected, kingOf(hyperBoard)));
    case 'pentachess': return cells('{5,4}', pentaGeometry(), () => mapPieces(pentaBoard), () => marksFrom(
      pentaSelected, pentaSelected !== null ? pentaLegalDestinations(pentaSelected) : [], pentaCheckedKingCell(), c => pentaBoard.has(c),
    ), () => focusOn(pentaSelected, kingOf(pentaBoard)));
    case 'hypergo': return cells('{4,6}', hyperGeometry(),
      () => hyperGoBoard.flatMap((s, cell): CellPiece[] => (s ? [{ cell, type: 'stone', ink: s }] : [])),
      () => new Map(hyperGoLastMove !== null ? [[hyperGoLastMove, 'last']] : []), () => focusOn(hyperGoLastMove, 0));
    case 'hextorus': return {
      ...hexTorusFrame(), pieces: () => hexTorusPieces(hexTorusBoard),
      paint: (ctx, px) => paintHexRhombus(ctx, px, {
        selected: hexTorusSelected ? axial(hexTorusSelected) : null,
        last: hexTorusCheckedKingKey() ? axial(hexTorusCheckedKingKey()!) : null,
        dests: hexTorusSelected ? [...hexTorusLegalDestinations(hexTorusSelected)].map(axial) : [],
        occupied: (q, r) => hexTorusBoard.has(hexKey(q - HEXT_RADIUS, r - HEXT_RADIUS)),
      }),
    };
    case 'hextorusgo': return {
      ...hexTorusFrame(),
      pieces: () => hexTorusGoBoard.flatMap((s, i): PieceSpec[] => {
        if (!s) return [];
        const [q, r] = hexTorusGoCoords(i);
        return [{ row: r + HEXT_RADIUS + 0.5, col: q + HEXT_RADIUS + 0.5, type: 'stone', ink: s }];
      }),
      paint(ctx, px) {
        const l = hexTorusGoLastMove !== null ? hexTorusGoCoords(hexTorusGoLastMove) : null;
        paintHexRhombus(ctx, px, { go: true, last: l ? [l[0] + HEXT_RADIUS, l[1] + HEXT_RADIUS] : null });
      },
    };
  }
  let seen = -1, wait = 0;
  const changed = (version: () => number, every: number) => (dt: number): boolean => {
    wait += dt;
    if (version() === seen || wait < every) return false;
    seen = version(); wait = 0;
    return true;
  };
  switch (currentGame) {
    case 'tron': return arcadeSheet(currentTopology, 'tron', () => ({ tron: tronState }), changed(() => tronVersion, 0));
    case 'rocks': return arcadeSheet(currentTopology, 'rocks', () => ({ rocks: rocksState }), changed(() => rocksVersion, 0.045));
    case 'mines': return arcadeSheet(currentTopology, 'mines', () => ({ mines: minesState }));
    case 'five': return arcadeSheet(currentTopology, 'five', () => ({ five: fiveState }));
  }
  const plan = planSurface(currentTopology);
  const base = { kind: 'quotient' as const, name: `${plan.name}:${currentTopology.id}`, plan, topo: currentTopology };
  if (currentGame === 'go') {
    return { ...base, size: goBoard.length, pieces: () => goStones(goBoard), paint: (ctx, px) => paintGo(ctx, px, { board: goBoard, lastMove: goLastMove }) };
  }
  if (currentGame === 'snake') {
    const n = viewFor('snake').size();
    return { ...base, size: n, pieces: snakePieces, paint: (ctx, px) => paintSnake(ctx, px, n) };
  }
  return {
    ...base, size: chessBoard.length, pieces: () => chessPieces(chessBoard),
    paint: (ctx, px) => paintChess(ctx, px, {
      board: chessBoard, selected: selectedSquare,
      dests: selectedSquare ? getLegalDestinations(selectedSquare[0], selectedSquare[1]) : null,
    }),
  };
}

function boardTitle(b: StageBoard): string {
  if (b.kind === 'skin') return b.name;
  if (b.kind === 'cells' && b.title) return b.title;
  return b.kind === 'quotient' ? (b.plan.shear ? 'Hex torus' : b.plan.name) : b.name === 'Hexagon' ? b.name : `${b.name} hyperbolic plane`;
}

function play(at: Pick, size: number): void {
  if ('u' in at) {
    const col = Math.min(size - 1, Math.max(0, Math.floor(at.u * size)));
    const row = Math.min(size - 1, Math.max(0, Math.floor(at.v * size)));
    if (currentGame === 'hextorus' || currentGame === 'hextorusgo') {
      const [q, r] = hexAt(at.u * size, at.v * size, size);
      if (currentGame === 'hextorus') clickHexTorus(q, r);
      else if (hexTorusGoGameOver || !placeHexTorusGoStone(hexTorusGoIndex(q, r))) return;
    } else if (viewFor(currentGame).family === 'custom') { viewFor(currentGame).clickCell?.(row * size + col); return; }
    else { clickCanonicalCell(row, col); return; }
  } else if (currentGame === 'hexchess') clickHex(...allHexCells()[at.cell]);
  else if (currentGame === 'hyperchess') clickHyper(at.cell);
  else if (currentGame === 'pentachess') clickPenta(at.cell);
  else if (currentGame === 'hexgo') { if (!hexGoTable.place(at.cell)) return; }
  else if (currentGame === 'hatchess') clickHat(at.cell);
  else if (currentGame === 'hatgo') { if (!hatGoTable.place(at.cell)) return; }
  else if (hyperGoGameOver || !placeHyperGoStone(at.cell)) return;
  updateStatus();
  renderBoard();
}

// Axial rounding: hexagons overhang the unit squares of the axial grid.
function hexAt(x: number, y: number, n: number): [number, number] {
  const q = x - 0.5, r = y - 0.5, s = -q - r;
  let a = Math.round(q), b = Math.round(r);
  const c = Math.round(s), da = Math.abs(a - q), db = Math.abs(b - r), dc = Math.abs(c - s);
  if (da > db && da > dc) a = -b - c; else if (db > dc) b = -a - c;
  const wrap = (v: number) => ((v % n) + n) % n - HEXT_RADIUS;
  return [wrap(a), wrap(b)];
}

export function mountLiveSurface(canvas: HTMLCanvasElement, nameEl: HTMLElement, viewsEl: HTMLElement): LiveSurface {
  let buttons: HTMLButtonElement[] = [];
  const insideBtn = document.createElement('button');
  const sync = (v: View) => {
    for (const b of buttons) b.classList.toggle('active', b.dataset.view === v && !stage.inside());
    insideBtn.classList.toggle('active', stage.inside());
  };
  const stage: Stage = createStage(canvas, { initialView: 'surface', autoSpin: 0.08, small: true, onView: v => sync(v) });
  insideBtn.className = 'seg-btn';
  insideBtn.textContent = 'Inside';
  insideBtn.addEventListener('click', () => { stage.setInside(!stage.inside()); sync(stage.view()); });
  let board: StageBoard | null = null;
  let dirty = 0;

  function refresh(): void {
    lastFocus = null;
    board = boardNow();
    nameEl.textContent = boardTitle(board);
    stage.setBoard(board);
    buttons = stage.stops().map(s => {
      const b = document.createElement('button');
      b.className = 'seg-btn';
      b.dataset.view = s.id;
      b.textContent = s.label.replace(' disk', '');
      b.addEventListener('click', () => { stage.setInside(false); stage.setView(s.id); sync(s.id); });
      return b;
    });
    viewsEl.replaceChildren(...buttons, insideBtn);
    sync(stage.view());
  }

  // Coalesce bursts of renders (drag, snake ticks) into one repaint per frame.
  onBoardRendered(() => {
    if (dirty) return;
    dirty = requestAnimationFrame(() => {
      dirty = 0;
      // a new Go size is a new board
      if (board?.kind === 'quotient' && currentGame === 'go' && board.size !== goBoard.length) refresh();
      else stage.repaint();
    });
  });

  // click (not drag) plays the cell under the pointer
  let downX = 0, downY = 0;
  canvas.addEventListener('pointerdown', e => { downX = e.clientX; downY = e.clientY; });
  canvas.addEventListener('pointerup', e => {
    if (Math.hypot(e.clientX - downX, e.clientY - downY) > 5) return;
    const at = stage.pick(e.clientX, e.clientY);
    if (at) play(at, board?.kind === 'quotient' ? board.size : 0);
  });

  refresh();

  return {
    refresh,
    destroy() {
      cancelAnimationFrame(dirty);
      stage.destroy();
    },
  };
}
