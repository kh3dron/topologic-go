import { createHost, KEY_HEADING, WASD_HEADING } from '../arcade/host';
import { paintTron, RIDER_NAMES, RIDERS } from '../arcade/paint';
import { Scene, sceneFor } from '../arcade/scene';
import { ARENA_MAP } from '../engine/arenas';
import type { Board } from '../engine/board';
import { TRON_SIZE } from '../engine/games/tron';
import { playBlip } from '../sound';
import { currentBoardId } from '../state';
import { resetTron, runTron, setTronMode, steer, tally, tickLength, tronBoard, tronClock, tronMode, TronMode, tronState } from '../tron';
import { isTouch } from './kit';
import type { GameView } from './kit';

const CELL = 26;
// two players on one phone sit at either end of it
const facing = (w: number, h: number): boolean => tronMode === 'two' && h > w && isTouch();
let scenes: Scene[] = [], of: Board | null = null;

function press(rider: number, heading: number): void {
  const was = tronState;
  steer(rider, heading);
  if (tronState !== was) { playBlip('turn'); if (was.status === 'ready') host.deps()?.refreshStatus(); }
}

function again(): void {
  if (tronState.status !== 'over') return;
  resetTron(true);
  scenes.forEach(s => s.reset());
  host.deps()?.refreshStatus();
}

const host = createHost({
  id: 'tron', cellBase: CELL,
  draw(ctx, w, h, zoom, dt) {
    const board = tronBoard(), two = tronMode === 'two', panes = two ? 2 : 1;
    if (of !== board || scenes.length !== panes) { scenes = Array.from({ length: panes }, () => sceneFor(board, { cellPx: CELL })); of = board; }
    if (runTron(dt) && tronState.status === 'over') {
      playBlip(!two && tronState.riders[0].alive ? 'win' : 'crash');
      host.deps()?.refreshStatus();
    }
    const t = tronState.status === 'ready' ? 1 : tronState.status === 'over' ? 1 : tronClock / tickLength();
    const tall = h > w, pw = two && !tall ? w / 2 : w, ph = two && tall ? h / 2 : h;
    scenes.forEach((scene, i) => {
      const r = tronState.riders[i];
      const was = r.from === null || !r.alive ? r.plane : prior(r);
      scene.follow({ cell: r.cell, frame: r.frame, heading: r.heading, plane: r.plane, was, t });
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, pw, ph);
      if (two) { ctx.translate(tall ? 0 : i * w / 2, tall ? i * h / 2 : 0); }
      if (i === 0 && facing(w, h)) { ctx.translate(pw, ph); ctx.rotate(Math.PI); }
      ctx.beginPath(); ctx.rect(0, 0, pw, ph); ctx.clip();
      paintTron(ctx, scene.layout(pw, ph, zoom, dt), tronState, board, t);
      if (two) {
        ctx.strokeStyle = RIDERS[i]; ctx.lineWidth = 6; ctx.strokeRect(0, 0, pw, ph);
        ctx.fillStyle = RIDERS[i]; ctx.font = '600 15px "Helvetica Neue", Helvetica, Arial, sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'top';
        ctx.fillText(`${RIDER_NAMES[i]}: ${isTouch() ? 'swipe here' : i ? 'arrow keys' : 'WASD'}`, 14, 14);
      }
      ctx.restore();
    });
  },
  onKey(key, down) {
    const arrow = KEY_HEADING[key], wasd = WASD_HEADING[key];
    if (arrow === undefined && wasd === undefined && key !== ' ' && key !== 'Enter') return false;
    if (!down) return true;
    if (arrow !== undefined) press(tronMode === 'two' ? 1 : 0, arrow);
    else if (wasd !== undefined) press(0, wasd);
    else again();
    return true;
  },
  // with two players each half of the screen steers its own rider
  onFlick(heading, x, y, w, h) {
    const rider = tronMode === 'two' && (h > w ? y > h / 2 : x > w / 2) ? 1 : 0;
    press(rider, rider === 0 && facing(w, h) ? (heading + 2) % 4 : heading);
  },
  onTap: () => again(),
});

function prior(r: { plane: readonly [number, number]; heading: number }): [number, number] {
  const [dr, dc] = [[-1, 0], [0, 1], [1, 0], [0, -1]][r.heading];
  return [r.plane[0] - dr, r.plane[1] - dc];
}

export const tronView: GameView = {
  id: 'tron',
  name: 'Light Cycles',
  shortName: 'Cycles',
  family: 'custom',
  usesTopology: true,
  showsPassButton: false,
  cellBase: CELL,
  size: () => TRON_SIZE,
  reset() { resetTron(); scenes = []; },
  loadState: () => {},
  setOnline: () => {},
  choices: [{
    label: 'Riders',
    options: [{ id: '1', label: '1 rival' }, { id: '3', label: '3 rivals' }, { id: 'two', label: '2 players' }],
    value: () => tronMode, set: id => setTronMode(id as TronMode),
  }],

  status() {
    const s = tronState, two = tronMode === 'two', next = isTouch() ? 'Tap for the next round' : 'Space or tap for the next round';
    if (s.status === 'ready' && isTouch()) return two ? 'Swipe on your half to start' : 'Swipe to start';
    if (s.status === 'ready') return two ? 'Orange: WASD. Blue: arrow keys. Or swipe on your half. Turn to start.' : 'Turn with the arrow keys, WASD or a swipe to start';
    if (s.status === 'playing') return 'Do not hit a trail';
    if (two) return `${s.winner === null ? 'Both crashed' : `${RIDER_NAMES[s.winner]} wins`}. ${next}`;
    if (s.riders[0].alive) return `You win. ${next}`;
    return `${s.riders.some(r => r.alive) ? 'You crashed' : 'Everyone crashed'}. ${next}`;
  },
  action: true,
  dock: () => (tronMode === 'two' ? 'none' : 'small'),
  scoreHud: () => `${tally[0]} : ${tally[1]}`,

  infoPanel(topo) {
    const arena = ARENA_MAP.get(currentBoardId);
    const rules = 'Every rider leaves a wall behind. Hit one, yours or theirs, and you are out; the last one riding wins the round. You steer by the screen: up is always up, whichever way the board has turned underneath you.';
    if (arena) return { description: `${rules} ${arena.about}`, article: arena.article, spec: arena.spec, links: arena.links };
    const closed = topo.spec.some(l => l.includes('REFLECT')) ? ' A mirror stops you like a wall: the first thing behind it is you.' : '';
    return { description: `${rules}${topo.tessellated ? ' You see the same board again past every glued edge, with your own trail on it.' : ''}${closed}`, article: topo.article, spec: topo.spec, links: topo.links };
  },
  renderCustom: host.renderCustom,
};
