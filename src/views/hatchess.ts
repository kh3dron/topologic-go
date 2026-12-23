// Flat SVG board for chess on the hat monotile. Lines bend here, so pointing
// at a destination draws the route the piece takes.

import { PIECE_SYMBOLS } from '../chess';
import { hatChessShape } from '../cellshapes';
import { HAT_CHESS_TILES, hatRoute } from '../engine/games/hatchess';
import {
  clickHat, hatChecked, hatDestinations, hatSelected, hatState, hatTurn, loadHat, resetHat, serializeHat, setHatOnline,
} from '../hatchess';
import { Extent, GameView, RenderDeps, capitalize } from './kit';
import { frame, svgEl } from './cellsvg';

const { cells, reach } = hatChessShape;
const TONE = ['hex-c0', 'hex-c1', 'hex-c2'];
const place = frame(hatChessShape);

export const hatChessView: GameView = {
  id: 'hatchess',
  name: 'Monotile Chess',
  shortName: 'HatChess',
  family: 'custom',
  usesTopology: false,
  showsPassButton: false,
  cellBase: 17,
  size: () => 0,
  reset: resetHat,
  loadState: loadHat,
  saveState: serializeHat,
  setOnline: setHatOnline,
  selectionActive: () => hatSelected !== null,

  status(): string {
    const { gameOver } = hatState();
    if (gameOver) return gameOver === 'draw' ? 'Stalemate' : `Checkmate - ${capitalize(gameOver)} wins`;
    return `${capitalize(hatTurn())}'s turn${hatChecked() !== null ? ' - check' : ''}`;
  },

  infoPanel: () => ({
    description: 'Chess on the hat, one tile that covers the plane without ever repeating. Rooks leave by an edge, bishops by a corner. Select a piece and point at a destination to see its route.',
    article: 'The hat has 13 sides, but one is double length, so its neighbours meet it along 14 edges, and every edge has a facing edge seven places round. A rook crosses each tile from the edge it entered to the facing one. A bishop does the same with corners: where an even number of tiles meet it enters the tile across the point, and where an odd number meet it runs along the seam to the next corner. On hexagons these rules give exactly the usual pieces. Every line can be travelled both ways, but lines bend because the tiling does, and no two parts of the board share the same pattern of lines for long. The armies are not mirror images: the tiling has no symmetry that could exchange them.',
    spec: [
      `BOARD: ${HAT_CHESS_TILES.length} HATS`,
      'ROOK: IN BY AN EDGE, OUT BY THE FACING EDGE',
      'BISHOP: CORNER TO FACING CORNER, ALONG SEAMS',
      'QUEEN: ROOK + BISHOP',
      'KING: ONE STEP OF EITHER',
      'KNIGHT: ROOK STEP + BISHOP STEP, LEAST TURN',
      'PAWN: MOST NEARLY AHEAD, CAPTURES EITHER SIDE',
      'PROMOTE AT THE FAR RIM, NO CASTLING / EN PASSANT',
    ],
    links: [
      { label: 'An aperiodic monotile (arXiv)', url: 'https://arxiv.org/abs/2303.10798' },
      { label: 'Einstein problem (Wikipedia)', url: 'https://en.wikipedia.org/wiki/Einstein_problem' },
    ],
  }),

  // `u` is pixels per board unit
  renderCustom(boardEl: HTMLElement, u: number, deps: RenderDeps): Extent {
    const { svg, at, extent, points } = place(boardEl, u);
    const { board } = hatState(), dests = hatDestinations(), checked = hatChecked(), r = reach * u;
    const route = svgEl('polyline', { class: 'hat-route', points: '' });
    cells.forEach((c, cell) => {
      const piece = board.get(cell), [x, y] = at(c.center), reachable = dests.has(cell);
      const state = cell === hatSelected ? ' sel' : cell === checked ? ' check' : reachable && piece ? ' cap' : '';
      const g = svgEl('g', { class: 'hexcell', 'data-cell': String(cell) });
      g.appendChild(svgEl('polygon', { points: points(c), class: `hex ${TONE[c.tone]}${state}` }));
      if (reachable && !piece) g.appendChild(svgEl('circle', { cx: x, cy: y, r: r * 0.26, class: 'hex-move-dot' }));
      if (piece) {
        const text = svgEl('text', {
          x, y, 'text-anchor': 'middle', 'dominant-baseline': 'central', 'font-size': r * 1.75, class: `hex-piece ${piece.color}`,
        });
        text.textContent = PIECE_SYMBOLS[piece.color][piece.type];
        g.appendChild(text);
      }
      if (reachable) {
        const via = [hatSelected!, ...hatRoute(hatState(), hatSelected!, cell)];
        g.addEventListener('mouseenter', () => route.setAttribute('points', via.map(v => at(cells[v].center).join()).join(' ')));
        g.addEventListener('mouseleave', () => route.setAttribute('points', ''));
      }
      g.addEventListener('click', () => {
        clickHat(cell);
        deps.refreshStatus();
        deps.rerender();
      });
      svg.appendChild(g);
    });
    svg.appendChild(route);
    return extent;
  },
};
