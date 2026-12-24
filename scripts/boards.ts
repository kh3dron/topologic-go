// Checks the cell-and-side boards (src/engine/board.ts, arenas.ts) and plays the
// arcade games on every one of them. Run: npx tsx scripts/boards.ts

import { TOPOLOGIES } from '../src/topology';
import { ARENAS, boardOf, solidOf } from '../src/engine/arenas';
import { Board, cross, UPRIGHT } from '../src/engine/board';
import { initialTron, stepTron, steerTron, TRON_SIZE } from '../src/engine/games/tron';
import { initialMines, minesNear, openCell } from '../src/engine/games/mines';
import { bestFive, initialFive, placeFive } from '../src/engine/games/five';
import { initialRocks, shipOnBoard, stepRocks } from '../src/engine/games/rocks';

let bad = 0;
const check = (ok: boolean, what: string) => { if (!ok) { bad++; console.error(`FAIL ${what}`); } };

// Out through a side and back again must return to the same cell and frame.
function reversible(b: Board): boolean {
  for (let c = 0; c < b.cells; c++) for (let s = 0; s < 4; s++) {
    const to = cross(b, c, UPRIGHT, s);
    if (!to) continue;
    const back = cross(b, to.cell, to.frame, (s + 2) & 3);
    if (!back || back.cell !== c || back.frame.rot !== 0 || back.frame.flip) return false;
  }
  return true;
}

// Squares around each corner -> how many corners have 3, 4, 5, ... of them.
function corners(b: Board): Map<number, number> {
  const part = new Map<number, number>();
  for (let c = 0; c < b.cells; c++) for (let s = 0; s < 4; s++) {
    let at = c, side = s, n = 0;
    do { const k = at * 4 + side; at = b.next[k]; side = (b.turn[k] + 1) & 3; n++; } while ((at !== c || side !== s) && n < 20);
    part.set(n, (part.get(n) ?? 0) + 1);
  }
  return new Map([...part].sort((a, d) => a[0] - d[0]).map(([n, k]) => [n, k / n]));
}

const ids = [...TOPOLOGIES.map(t => t.id), ...ARENAS.map(a => a.id)];
for (const id of ids) check(reversible(boardOf(id, TRON_SIZE)), `${id}: a step does not reverse`);

const EXPECT: Record<string, { chi: number; three: number; five: number }> = {
  cube: { chi: 2, three: 8, five: 0 }, twoholes: { chi: -2, three: 8, five: 16 }, knot: { chi: 0, three: -1, five: -1 },
};
for (const a of ARENAS.filter(x => x.kind === 'solid')) {
  const { board } = solidOf(a.id), deg = corners(board);
  const chi = [...deg.values()].reduce((x, y) => x + y, 0) - board.cells, e = EXPECT[a.id];
  console.log(`${a.id.padEnd(10)} cells=${board.cells} chi=${chi} corners=${[...deg].map(([n, k]) => `${n}:${k}`).join(' ')}`);
  check(chi === e.chi, `${a.id}: chi ${chi}`);
  check([...deg.keys()].every(n => n >= 3 && n <= 5), `${a.id}: corner degrees`);
  check(e.three < 0 ? deg.get(3) === deg.get(5) : deg.get(3) === e.three && (deg.get(5) ?? 0) === e.five, `${a.id}: corner count`);
}
for (const a of ARENAS.filter(x => x.kind !== 'solid')) {
  const near = boardOf(a.id, 0).around.map(x => x.length);
  console.log(`${a.id.padEnd(10)} cells=${near.length} neighbours=${Math.min(...near)}..${Math.max(...near)}`);
}

let seed = 7;
const rand = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };

console.log('\nLIGHT CYCLES, computer against computer: mean ticks, wins');
for (const id of [...TOPOLOGIES.map(t => t.id), ...ARENAS.filter(a => a.games.includes('tron')).map(a => a.id)]) {
  const wins = [0, 0, 0];
  let ticks = 0;
  const N = 8;
  for (let g = 0; g < N; g++) {
    let s = steerTron(initialTron(id, 0, 2, g * 7919 + 1), 0, 1);
    s = { ...s, status: 'playing' };
    for (let k = 0; s.status === 'playing'; k++) { s = stepTron(s); ticks++; check(k < 3000, `${id}: tron does not end`); if (k >= 3000) break; }
    wins[s.winner ?? 2]++;
  }
  console.log(`${id.padEnd(16)} ${String(Math.round(ticks / N)).padStart(4)}  ${wins.join('/')}`);
  check(ticks / N > 20, `${id}: tron ends at once`);
}

for (const id of ids) for (const level of ['easy', 'hard'] as const) {
  const s = initialMines(id, level), first = Math.floor(rand() * s.open.length), a = openCell(s, first, 12345);
  check(a.status !== 'lost' && minesNear(a, first) === 0, `${id}: first dig is not clear`);
  check(a.mines!.filter(Boolean).length === s.mineCount, `${id}: mine count`);
  let b = a;
  a.mines!.forEach((m, c) => { if (!m) b = openCell(b, c, 0); });
  check(b.status === 'won', `${id}: clearing the board does not win`);
}

console.log('\nFIVE IN A ROW, computer against computer: mean stones, black/white/draw, fewest stones in a line');
for (const topo of TOPOLOGIES) {
  const wins = { black: 0, white: 0, draw: 0 };
  let stones = 0, least = 5;
  for (let g = 0; g < 6; g++) {
    let s = initialFive(topo);
    while (!s.gameOver) { s = placeFive(s, bestFive(s, rand)); stones++; }
    wins[s.gameOver]++;
    if (s.line) least = Math.min(least, s.line.length);
  }
  console.log(`${topo.id.padEnd(16)} ${String(Math.round(stones / 6)).padStart(3)}  ${wins.black}/${wins.white}/${wins.draw}  ${least}`);
}

for (const topo of TOPOLOGIES) {
  let s = { ...initialRocks(topo, 99), status: 'playing' as 'ready' | 'playing' | 'over', lives: 1e6 };
  let ok = true;
  for (let k = 0; k < 6000; k++) {
    s = stepRocks(s, { turn: k % 200 < 60 ? 1 : 0, thrust: k % 90 < 50, fire: k % 7 < 4 }, 1 / 60);
    const p = shipOnBoard(s);
    ok = ok && [...s.rocks, ...s.shots, { x: p[0], y: p[1] }].every(q => q.x >= 0 && q.x <= 1 && q.y >= 0 && q.y <= 1);
  }
  check(ok, `${topo.id}: something left space`);
  check(s.score > 0, `${topo.id}: no rock was ever hit`);
}

console.log(bad ? `\nBOARDS: FAIL (${bad})` : '\nBOARDS: PASS');
process.exit(bad ? 1 : 0);
