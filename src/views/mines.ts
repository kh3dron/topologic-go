import { cellHost } from '../arcade/cells';
import { paintMines } from '../arcade/paint';
import { ARENA_MAP } from '../engine/arenas';
import { MINES_SIZE } from '../engine/games/mines';
import type { MinesLevel } from '../engine/games/mines';
import { bestTime, dig, minesBoard, minesLevel, minesSeconds, minesState, newBest, resetMines, setMinesLevel } from '../mines';
import { playBlip } from '../sound';
import { currentBoardId, currentGame } from '../state';
import { GameView, isTouch, RenderDeps } from './kit';

const CELL = 44;
let flagging = false;
const cells = cellHost({
  id: 'mines', cellBase: CELL, second: 'f',
  board: minesBoard,
  paint: (ctx, spots, look) => paintMines(ctx, spots, minesState, look),
  pick(cell, flag) {
    if (!dig(cell, flag || (flagging && !minesState.open[cell]))) return false;
    playBlip(minesState.status === 'lost' ? 'crash' : minesState.status === 'won' ? 'win' : 'dig');
    return true;
  },
});

let clock = 0;
function runClock(deps: RenderDeps): void {
  if (!clock) clock = window.setInterval(() => { if (currentGame === 'mines' && minesState.status === 'playing') deps.refreshStatus(); }, 1000);
}

export const minesView: GameView = {
  id: 'mines',
  name: 'Minesweeper',
  shortName: 'Mines',
  family: 'custom',
  usesTopology: true,
  showsPassButton: false,
  cellBase: CELL,
  size: () => MINES_SIZE,
  reset() { resetMines(); cells.reset(); flagging = false; },
  tool: { labels: ['Dig', 'Flag'], on: () => flagging, toggle: () => { flagging = !flagging; } },
  loadState: () => {},
  setOnline: () => {},
  choices: [{
    label: 'Mines',
    options: [{ id: 'easy', label: 'Few' }, { id: 'medium', label: 'Some' }, { id: 'hard', label: 'Many' }],
    value: () => minesLevel, set: id => setMinesLevel(id as MinesLevel),
  }],

  status() {
    const s = minesState, best = bestTime();
    if (s.status === 'ready') return `${isTouch() ? 'Tap to dig, hold to flag.' : 'Click to dig. Right-click or hold to flag.'}${best === null ? '' : ` Best ${best} s`}`;
    if (s.status === 'lost') return 'That was a mine. New game to try again';
    if (s.status === 'won') return `Cleared in ${minesSeconds()} s${newBest ? ', a new best' : best === null ? '' : `. Best ${best} s`}`;
    return `${s.mineCount - s.flags.filter(Boolean).length} mines left`;
  },
  scoreHud: () => (minesState.status === 'ready' ? null : `${minesSeconds()} s`),

  infoPanel(topo) {
    const arena = ARENA_MAP.get(currentBoardId);
    const rules = 'Dig every cell that has no mine. A number counts the mines in the cells touching it, corners included. Clicking a number whose mines are all flagged digs the rest around it.';
    if (arena) return { description: `${rules} ${arena.about}`, article: arena.article, spec: arena.spec, links: arena.links };
    const twice = topo.spec.some(l => /REFLECT|ROTATE/.test(l)) ? ' Count what you see: beside an edge that reflects or turns, the same cell can touch a number twice, and its mine then counts twice.' : '';
    return { description: `${rules}${topo.tessellated ? ' Every copy on screen is the same board, so dig wherever is handy.' : ''}${twice}`, article: topo.article, spec: topo.spec, links: topo.links };
  },
  clickCell: cells.clickCell,
  renderCustom(el, px, deps) { runClock(deps); return cells.renderCustom!(el, px, deps); },
};
