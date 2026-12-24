import { createHost, KEY_HEADING, WASD_HEADING } from '../arcade/host';
import { Bit, paintSky } from '../arcade/space';
import { shipOnBoard } from '../engine/games/rocks';
import { resetRocks, rocksBest, rocksRecord, rocksState, runRocks, startRocks } from '../rocks';
import { playBlip } from '../sound';
import type { GameView } from './kit';

const CELL = 40;
const held = new Set<string>();
let target: { x: number; y: number } | null = null, bits: Bit[] = [];
let shown = '';

function burst(x: number, y: number, n: number): void {
  for (let i = 0; i < n; i++) { const a = Math.random() * 7, v = Math.random() * 0.25; bits.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, age: 0 }); }
}

function start(): void {
  if (rocksState.status === 'playing') return;
  startRocks();
  host.deps()?.refreshStatus();
}

const host = createHost({
  id: 'rocks', cellBase: CELL, cursor: 'crosshair',
  draw(ctx, w, h, zoom, dt) {
    const on = (heading: number) => Object.entries({ ...KEY_HEADING, ...WASD_HEADING }).some(([k, v]) => v === heading && held.has(k));
    let turn = Number(on(1)) - Number(on(3)), thrust = on(0), fire = held.has(' ');
    if (target) {
      const { a } = rocksState.ship, dx = target.x - w / 2, dy = target.y - h / 2, want = Math.atan2(dx, -dy) - a;
      const off = Math.atan2(Math.sin(want), Math.cos(want));
      turn = Math.max(-1, Math.min(1, off * 5));
      thrust = Math.abs(off) < 0.6 && Math.hypot(dx, dy) > 40;
      fire = true;
    }
    // a slow frame is played as several short steps
    for (let left = Math.min(dt, 0.1); left > 1e-4; left -= 1 / 90) {
      const before = rocksState;
      runRocks({ turn, thrust, fire }, Math.min(left, 1 / 90), e => {
        if (e === 'wave') { playBlip('win'); return; }
        playBlip(e);
        if (e === 'crash') burst(...shipOnBoard(before), 40);
        if (e === 'break') { const gone = before.rocks.find(r => !rocksState.rocks.includes(r) && before.shots.some(q => Math.hypot(q.x - r.x, q.y - r.y) < 0.1)); if (gone) burst(gone.x, gone.y, 12); }
      });
    }
    bits = bits.map(b => ({ ...b, x: b.x + b.vx * dt, y: b.y + b.vy * dt, age: b.age + dt })).filter(b => b.age < 0.6);
    const { ship } = rocksState, scale = Math.min(Math.max(w, h) * 0.62, Math.min(w, h) * 0.95) * zoom;
    paintSky(ctx, w, h, scale, ship.x, ship.y, rocksState, { thrust, bits });
    const now = `${rocksState.score} ${rocksState.lives} ${rocksState.status}`;
    if (now !== shown) { shown = now; host.deps()?.refreshStatus(); }
  },
  onKey(key, down) {
    if (KEY_HEADING[key] === undefined && WASD_HEADING[key] === undefined && key !== ' ' && key !== 'Enter') return false;
    if (down) {
      if (rocksState.status === 'ready' || ((key === ' ' || key === 'Enter') && !held.has(key))) start();
      held.add(key);
    } else held.delete(key);
    return true;
  },
  onHold(at) {
    if (at && !target) start();
    target = at;
  },
});
window.addEventListener('blur', () => held.clear());

export const rocksView: GameView = {
  id: 'rocks',
  name: 'Space Rocks',
  shortName: 'Rocks',
  family: 'custom',
  usesTopology: true,
  showsPassButton: false,
  cellBase: CELL,
  size: () => 1,
  reset() { resetRocks(); bits = []; held.clear(); },
  loadState: () => {},
  setOnline: () => {},

  status() {
    const s = rocksState, best = rocksBest();
    if (s.status === 'ready') return `Arrow keys or WASD to fly, space to fire, or hold the pointer where you want to go${best ? `. Best ${best}` : ''}`;
    if (s.status === 'over') return `Out of ships at ${s.score}${rocksRecord ? ', a new best' : best ? `. Best ${best}` : ''}. Space or tap to fly again`;
    return `Wave ${s.wave}, ${s.lives} ${s.lives === 1 ? 'ship' : 'ships'} left`;
  },
  dock: () => 'small',
  scoreHud: () => (rocksState.status === 'ready' ? null : String(rocksState.score)),

  infoPanel(topo) {
    const wall = topo.spec.some(l => l.includes('WALL')) ? ' Walls bounce you and the rocks back.' : '';
    const turned = topo.formal.orientable ? '' : ' The yellow light is on your right wing. Fly the long way round and the copies of you will have it on the left.';
    return {
      description: `Shoot the rocks, dodge the pieces. ${topo.tessellated ? 'There is one ship and one set of rocks: everything further off is the same space seen again, and your own shots come back round.' : 'Four walls and nothing behind them.'}${wall}${turned}`,
      article: topo.article, spec: topo.spec, links: topo.links,
    };
  },
  renderCustom: host.renderCustom,
};
