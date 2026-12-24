// VIEWS registry: one client view adapter per game, keyed by the same id as the
// engine GAMES registry. render.ts / play.ts dispatch through viewFor(id).

import { GameView } from './kit';
import { chessView } from './chess';
import { goView } from './go';
import { hexView } from './hexchess';
import { hyperView } from './hyperchess';
import { hyperGoView } from './hypergo';
import { pentaView } from './pentachess';
import { hexTorusView } from './hextorus';
import { hexTorusGoView } from './hextorusgo';
import { hatGoView, hexGoView } from './cellgo';
import { hatChessView } from './hatchess';
import { snakeView } from './snake';
import { tronView } from './tron';
import { rocksView } from './rocks';
import { minesView } from './mines';
import { fiveView } from './five';

export const VIEWS = new Map<string, GameView>([
  [chessView.id, chessView],
  [goView.id, goView],
  [hexView.id, hexView],
  [hyperView.id, hyperView],
  [hyperGoView.id, hyperGoView],
  [pentaView.id, pentaView],
  [hexTorusView.id, hexTorusView],
  [hexTorusGoView.id, hexTorusGoView],
  [hexGoView.id, hexGoView],
  [hatChessView.id, hatChessView],
  [hatGoView.id, hatGoView],
  [snakeView.id, snakeView],
  [tronView.id, tronView],
  [rocksView.id, rocksView],
  [minesView.id, minesView],
  [fiveView.id, fiveView],
]);

export function viewFor(id: string): GameView {
  return VIEWS.get(id)!;
}

export * from './kit';
