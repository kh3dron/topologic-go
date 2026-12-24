// The GAMES registry: one entry per game, the game analogue of the TOPOLOGIES
// registry. Adding a game = implementing a GameModule and registering it here
// (plus a client view adapter and a landing-catalog entry). Dispatch is a
// GAMES.get(id) lookup; there is no closed union of game types in the engine.

import { GameModule } from './core.ts';
import { chessModule } from './games/chess.ts';
import { goModule } from './games/go.ts';
import { hexModule } from './games/hexchess.ts';
import { hyperModule } from './games/hyperchess.ts';
import { hyperGoModule } from './games/hypergo.ts';
import { pentaModule } from './games/pentachess.ts';
import { hexTorusModule } from './games/hextorus.ts';
import { hexTorusGoModule } from './games/hextorusgo.ts';
import { hexGoModule } from './games/hexgo.ts';
import { hatChessModule } from './games/hatchess.ts';
import { hatGoModule } from './games/hatgo.ts';
import { snakeModule } from './games/snake.ts';
import { tronModule } from './games/tron.ts';
import { rocksModule } from './games/rocks.ts';
import { minesModule } from './games/mines.ts';
import { fiveModule } from './games/five.ts';

export type AnyGameModule = GameModule<any, any, any>;

export const GAMES = new Map<string, AnyGameModule>([
  [tronModule.id, tronModule],
  [rocksModule.id, rocksModule],
  [minesModule.id, minesModule],
  [fiveModule.id, fiveModule],
  [snakeModule.id, snakeModule],
  [chessModule.id, chessModule],
  [goModule.id, goModule],
  [hexModule.id, hexModule],
  [hyperModule.id, hyperModule],
  [hyperGoModule.id, hyperGoModule],
  [pentaModule.id, pentaModule],
  [hexTorusModule.id, hexTorusModule],
  [hexTorusGoModule.id, hexTorusGoModule],
  [hexGoModule.id, hexGoModule],
  [hatChessModule.id, hatChessModule],
  [hatGoModule.id, hatGoModule],
]);

// The board family whose members are the TOPOLOGIES quotients. A game "uses
// topology" (shows the mode selector, carries a topology id in its URL) iff it
// belongs to this family. When a second topology-bearing family appears, widen
// this to a set of families.
export const TOPOLOGY_FAMILY = 'square-grid';

export function usesTopology(gameId: string): boolean {
  return GAMES.get(gameId)?.boardFamily === TOPOLOGY_FAMILY;
}

export { chessModule, goModule, hexModule, hyperModule, hyperGoModule, pentaModule, hexTorusModule, hexTorusGoModule, hexGoModule, hatChessModule, hatGoModule, snakeModule, tronModule, rocksModule, minesModule, fiveModule };
export * from './core.ts';
