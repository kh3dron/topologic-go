// Stateful browser wrappers for Go on a cell board (engine/games/cellgo.ts).
// Same contract as go.ts, as one object per game instead of live bindings.

import type { Color } from './engine/core';
import type { CellGo, CellGoMove, CellGoScore, CellGoState } from './engine/games/cellgo';
import { hatGo } from './engine/games/hatgo';
import { hexGo } from './engine/games/hexgo';
import type { OnlineOpts } from './views/kit';
import { playStoneSound } from './sound';

export interface CellGoTable {
  readonly state: CellGoState;
  readonly komi: number;
  reset(): void;
  load(serialized: unknown): void;
  save(): unknown;
  setOnline(opts: OnlineOpts): void;
  mayPlay(cell: number): boolean;      // the local player may put a stone here now
  place(cell: number): boolean;
  pass(): void;
  score(): CellGoScore;
}

function createTable(game: CellGo): CellGoTable {
  let state = game.module.initialState(null);
  let online: OnlineOpts | null = null;
  const seated = (): boolean => !state.gameOver && (!online || (online.lockColor !== null && online.lockColor === state.turn));
  function commit(move: CellGoMove): void {
    state = game.module.applyMove(state, move).state;
    online?.onCommit(move);
  }
  return {
    get state() { return state; },
    komi: game.komi,
    reset() { state = game.module.initialState(null); },
    load(s) { state = game.module.deserialize(s); },
    save: () => game.module.serialize(state),
    setOnline(o) { online = o.engaged ? o : null; },
    mayPlay: cell => seated() && game.isValid(state, cell, state.turn),
    place(cell) {
      if (!seated() || !game.isValid(state, cell, state.turn)) return false;
      playStoneSound();
      commit({ kind: 'place', cell });
      return true;
    },
    pass() { if (seated()) commit({ kind: 'pass' }); },
    score: () => game.score(state),
  };
}

export const hatGoTable = createTable(hatGo);
export const hexGoTable = createTable(hexGo);
