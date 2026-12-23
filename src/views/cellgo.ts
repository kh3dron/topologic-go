// Flat SVG boards for Go on polygon cells (hat monotile, Glinski hexagon).

import type { CellGoTable } from '../cellgo';
import { hatGoTable, hexGoTable } from '../cellgo';
import type { FlatBoard } from '../cellshapes';
import { hatBoard, hexBoardShape } from '../cellshapes';
import { HAT_CELLS } from '../engine/games/hatpatch';
import { Extent, GameView, InfoPanel, RenderDeps, capitalize } from './kit';

const SVG_NS = 'http://www.w3.org/2000/svg';

function el(name: string, attrs: Record<string, string | number>): SVGElement {
  const e = document.createElementNS(SVG_NS, name);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, typeof v === 'number' ? v.toFixed(2) : v);
  return e;
}

interface Spec { id: string; name: string; shortName: string; cellBase: number; table: CellGoTable; board: FlatBoard; info: InfoPanel; kind: string; }

function cellGoView({ table, board, info, kind, ...rest }: Spec): GameView {
  const xs = board.cells.flatMap(c => c.ring.map(p => p[0])), ys = board.cells.flatMap(c => c.ring.map(p => p[1]));
  const minX = Math.min(...xs), minY = Math.min(...ys), spanX = Math.max(...xs) - minX, spanY = Math.max(...ys) - minY;

  return {
    ...rest,
    family: 'custom',
    usesTopology: false,
    showsPassButton: true,
    size: () => 0,
    reset: () => table.reset(),
    loadState: s => table.load(s),
    saveState: () => table.save(),
    setOnline: o => table.setOnline(o),
    pass: () => table.pass(),
    infoPanel: () => info,

    status(): string {
      const { state } = table;
      if (!state.gameOver) return `${capitalize(state.turn)}'s turn - B: ${state.captures.black} W: ${state.captures.white}`;
      const s = table.score();
      return `Black ${s.blackTotal} : White ${s.whiteTotal} (komi ${table.komi}) - ${s.winner === 'draw' ? 'Draw' : `${capitalize(s.winner)} wins`}`;
    },

    // `u` is pixels per board unit
    renderCustom(boardEl: HTMLElement, u: number, deps: RenderDeps): Extent {
      const pad = 4, w = Math.ceil(spanX * u) + pad * 2, h = Math.ceil(spanY * u) + pad * 2;
      const at = (p: readonly [number, number]): [number, number] => [(p[0] - minX) * u + pad, (p[1] - minY) * u + pad];
      const svg = el('svg', { width: String(w), height: String(h), viewBox: `0 0 ${w} ${h}`, class: 'hex-svg' });
      const { state } = table, r = board.reach * u;
      board.cells.forEach((c, cell) => {
        const g = el('g', { class: 'hexcell', 'data-cell': String(cell) });
        g.appendChild(el('polygon', {
          points: c.ring.map(p => at(p).map(v => v.toFixed(2)).join()).join(' '), class: `hex hex-goban ${kind}-${c.tone}`,
        }));
        const [cx, cy] = at(c.center), stone = state.board[cell];
        if (stone) {
          g.appendChild(el('circle', { cx, cy, r: r * 0.76, class: `hexgo-stone ${stone}` }));
          if (state.lastMove === cell) g.appendChild(el('circle', { cx, cy, r: r * 0.34, class: `hexgo-last ${stone}` }));
        } else if (table.mayPlay(cell)) {
          g.appendChild(el('circle', { cx, cy, r: r * 0.76, class: `hexgo-ghost ${state.turn}` }));
        }
        g.addEventListener('click', () => {
          if (!table.place(cell)) return;
          deps.refreshStatus();
          deps.rerender();
        });
        svg.appendChild(g);
      });
      boardEl.style.display = 'block';
      boardEl.style.width = `${w}px`;
      boardEl.style.height = `${h}px`;
      boardEl.appendChild(svg);
      return { w, h };
    },
  };
}

const GO_LINK = { label: 'Go (Wikipedia)', url: 'https://en.wikipedia.org/wiki/Go_(game)' };

export const hatGoView = cellGoView({
  id: 'hatgo', name: 'Monotile Go', shortName: 'HatGo', cellBase: 14, table: hatGoTable, board: hatBoard, kind: 'hat',
  info: {
    description: 'Go on the hat, one tile that covers the plane without ever repeating. Stones sit on tiles; tiles that share an edge are neighbours. The pale tiles are mirror images.',
    article: 'In 2023 David Smith, Joseph Myers, Craig Kaplan and Chaim Goodman-Strauss proved that the hat, a 13-sided polygon made of eight kites, tiles the plane but only aperiodically: no translation carries the tiling onto itself. About one tile in 7.9 must be flipped over. The rules here are ordinary Go with adjacency read from shared edges. Away from the rim a tile has four, five or six neighbours depending on where it falls, so liberties change from place to place without ever settling into a period.',
    spec: [
      `BOARD: ${HAT_CELLS.length} HATS, ${HAT_CELLS.filter(h => h[3]).length} MIRRORED`,
      'NEIGHBORS: TILES SHARING AN EDGE',
      'CAPTURE / SUPERKO / SCORING: STANDARD',
      `KOMI ${hatGoTable.komi} (PROVISIONAL)`,
    ],
    links: [
      { label: 'An aperiodic monotile (arXiv)', url: 'https://arxiv.org/abs/2303.10798' },
      { label: 'Einstein problem (Wikipedia)', url: 'https://en.wikipedia.org/wiki/Einstein_problem' }, GO_LINK,
    ],
  },
});

export const hexGoView = cellGoView({
  id: 'hexgo', name: 'Hexagonal Go', shortName: 'HexGo', cellBase: 30, table: hexGoTable, board: hexBoardShape, kind: 'hexgo',
  info: {
    description: 'Go on the 91-cell hexagon of Gliński\'s chess. Stones sit on cells and have six liberties inside, four on a side, three in a corner.',
    article: 'The bounded sibling of hex torus Go: the same six-way adjacency, with a rim. Sides and corners exist again, so territory can be anchored on them, but the corners are 120 degrees wide and enclose less than the corners of a square board.',
    spec: ['BOARD: 91 CELLS', '6 LIBERTIES INSIDE, 4 ON SIDES, 3 IN CORNERS', 'CAPTURE / SUPERKO / SCORING: STANDARD', `KOMI ${hexGoTable.komi} (PROVISIONAL)`],
    links: [GO_LINK, { label: 'Hexagonal chess (Wikipedia)', url: 'https://en.wikipedia.org/wiki/Hexagonal_chess' }],
  },
});
