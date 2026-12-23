// Stateful browser wrapper for monotile chess (engine/games/hatchess.ts).

import type { Color } from './engine/core';
import { applyHatMove, hatCheckedKing, hatChessModule, hatLegalDestinations, initialHatState } from './engine/games/hatchess';
import type { HatState } from './engine/games/hatchess';
import type { OnlineOpts } from './views/kit';

let state: HatState = initialHatState();
let online: OnlineOpts | null = null;
export let hatSelected: number | null = null;

export const hatState = (): HatState => state;
export const hatDestinations = (): Set<number> => (hatSelected === null ? new Set() : hatLegalDestinations(state, hatSelected));
export const hatChecked = (): number | null => hatCheckedKing(state);
export const hatTurn = (): Color => state.turn;

function set(next: HatState): void {
  state = next;
  hatSelected = null;
}
export const resetHat = (): void => set(initialHatState());
export const loadHat = (serialized: unknown): void => set(hatChessModule.deserialize(serialized));
export const serializeHat = (): unknown => hatChessModule.serialize(state);
export function setHatOnline(opts: OnlineOpts): void {
  online = opts.engaged ? opts : null;
}

export function clickHat(cell: number): void {
  if (state.gameOver || (online && (online.lockColor === null || online.lockColor !== state.turn))) return;
  if (hatSelected !== null && hatDestinations().has(cell)) {
    const move = { from: hatSelected, to: cell };
    set(applyHatMove(state, move));
    online?.onCommit(move);
    return;
  }
  hatSelected = cell !== hatSelected && state.board.get(cell)?.color === state.turn ? cell : null;
}
