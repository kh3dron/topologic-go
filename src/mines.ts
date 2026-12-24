// The live minesweeper board, its clock and best times.

import { boardOf } from './engine/arenas';
import type { Board } from './engine/board';
import { flagCell, initialMines, MINES_SIZE, openCell } from './engine/games/mines';
import type { MinesLevel, MinesState } from './engine/games/mines';
import { currentBoardId } from './state';

export let minesLevel: MinesLevel = 'medium';
export let minesState: MinesState = initialMines('classic', 'medium');
let started = 0, ended = 0;
export let newBest = false;

export const minesBoard = (): Board => boardOf(minesState.boardId, MINES_SIZE);
export const minesSeconds = (): number => (started ? Math.floor(((ended || performance.now()) - started) / 1000) : 0);
export function setMinesLevel(l: MinesLevel): void { minesLevel = l; }

const bestKey = () => `topologic.best.mines.${minesState.boardId}.${minesLevel}`;
export function bestTime(): number | null {
  try { const v = localStorage.getItem(bestKey()); return v === null ? null : Number(v); } catch { return null; }
}

export function resetMines(): void {
  minesState = initialMines(currentBoardId, minesLevel);
  started = ended = 0;
  newBest = false;
}

export function dig(cell: number, flag: boolean): boolean {
  const next = flag ? flagCell(minesState, cell) : openCell(minesState, cell, Math.floor(Math.random() * 2 ** 32));
  if (next === minesState) return false;
  if (!started && !flag) started = performance.now();
  minesState = next;
  if ((next.status === 'won' || next.status === 'lost') && !ended) {
    ended = performance.now();
    const best = bestTime();
    if (next.status === 'won' && (best === null || minesSeconds() < best)) {
      newBest = true;
      try { localStorage.setItem(bestKey(), String(minesSeconds())); } catch { /* storage blocked */ }
    }
  }
  return true;
}
