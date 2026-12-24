import { cellHost } from '../arcade/cells';
import { paintFive } from '../arcade/paint';
import { boardOf } from '../engine/arenas';
import { FIVE_SIZE } from '../engine/games/five';
import {
  computerFive, computerToMove, FiveMode, fiveMode, fiveState, loadFive, mayPlaceFive, placeFiveStone, resetFive, serializeFive, setFiveMode, setFiveOnline,
} from '../five';
import { capitalize, GameView } from './kit';

const CELL = 42;
let due = 0;
const cells = cellHost({
  id: 'five', cellBase: CELL,
  board: () => boardOf(fiveState.topo.id, FIVE_SIZE),
  paint: (ctx, spots, look) => paintFive(ctx, spots, fiveState, boardOf(fiveState.topo.id, FIVE_SIZE), { ...look, hover: look.hover !== null && mayPlaceFive(look.hover) ? look.hover : null }),
  pick(cell) {
    if (!placeFiveStone(cell)) return false;
    if (computerToMove()) {
      const turn = fiveState;
      window.clearTimeout(due);
      due = window.setTimeout(() => { if (fiveState === turn) { computerFive(); redraw?.(); } }, 320);
    }
    return true;
  },
});
let redraw: (() => void) | null = null;

export const fiveView: GameView = {
  id: 'five',
  name: 'Five in a Row',
  shortName: 'Five',
  family: 'custom',
  usesTopology: true,
  showsPassButton: false,
  cellBase: CELL,
  size: () => FIVE_SIZE,
  reset() { resetFive(); cells.reset(); },
  loadState: loadFive,
  saveState: serializeFive,
  setOnline: setFiveOnline,
  undoPast: computerToMove,
  choices: [{
    label: 'Opponent',
    options: [{ id: 'computer', label: 'Computer' }, { id: 'two', label: '2 players' }],
    value: () => fiveMode, set: id => setFiveMode(id as FiveMode),
  }],

  status() {
    const s = fiveState;
    if (s.gameOver === 'draw') return 'Board full. Draw';
    if (s.gameOver) return `${capitalize(s.gameOver)} wins`;
    return `${capitalize(s.turn)}'s turn`;
  },

  infoPanel(topo) {
    const mirror = topo.spec.some(l => l.includes('REFLECT'));
    return {
      description: `Take turns placing stones. Five of your colour in a straight line wins, and lines run on through every glued edge.${mirror ? ' Beside a mirror a stone stands next to its own reflection, so it counts twice.' : ''}`,
      article: `${topo.article}${mirror ? ' Mirrors favour whoever starts: with the computer on both sides, the first player won 44 of 48 games on the eight boards that have one. The rule is the same everywhere; the board is what is unfair.' : ''}`,
      spec: topo.spec,
      links: [{ label: 'Gomoku (Wikipedia)', url: 'https://en.wikipedia.org/wiki/Gomoku' }, ...topo.links],
    };
  },
  clickCell: cells.clickCell,
  renderCustom(el, px, deps) {
    redraw = () => { deps.refreshStatus(); deps.rerender(); };
    return cells.renderCustom!(el, px, deps);
  },
};
