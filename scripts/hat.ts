// Builds and checks the hat-monotile board (src/engine/games/hatpatch.ts).
//   npx tsx scripts/hat.ts          check the committed patch
//   npx tsx scripts/hat.ts --write  regenerate it
//
// The patch is cut from the substitution tiling of Smith, Myers, Kaplan and
// Goodman-Strauss ("An aperiodic monotile", 2023): four metatiles H, T, P, F,
// each replaced by a cluster of the same four. The floating-point construction
// is only a proposal; every tile is then snapped to the integer lattice and the
// check works on exact kites, so an error in the construction cannot pass.

import { writeFileSync } from 'node:fs';
import { HAT_CELLS, HAT_OUTLINE, hatPoint } from '../src/engine/games/hatpatch.ts';
import type { HatPlacement } from '../src/engine/games/hatpatch.ts';

type P = [number, number];
type M = [number, number, number, number, number, number];   // row-major 2x3
const R3 = Math.sqrt(3), HR3 = R3 / 2;
const mul = (a: M, b: M): M => [
  a[0] * b[0] + a[1] * b[3], a[0] * b[1] + a[1] * b[4], a[0] * b[2] + a[1] * b[5] + a[2],
  a[3] * b[0] + a[4] * b[3], a[3] * b[1] + a[4] * b[4], a[3] * b[2] + a[4] * b[5] + a[5],
];
const inv = (t: M): M => {
  const d = t[0] * t[4] - t[1] * t[3];
  return [t[4] / d, -t[1] / d, (t[1] * t[5] - t[2] * t[4]) / d, -t[3] / d, t[0] / d, (t[2] * t[3] - t[0] * t[5]) / d];
};
const at = (t: M, p: P): P => [t[0] * p[0] + t[1] * p[1] + t[2], t[3] * p[0] + t[4] * p[1] + t[5]];
const rot = (a: number): M => [Math.cos(a), -Math.sin(a), 0, Math.sin(a), Math.cos(a), 0];
const shift = (x: number, y: number): M => [1, 0, x, 0, 1, y];
const about = (p: P, a: number): M => mul(shift(p[0], p[1]), mul(rot(a), shift(-p[0], -p[1])));
const add = (a: P, b: P): P => [a[0] + b[0], a[1] + b[1]];
const sub = (a: P, b: P): P => [a[0] - b[0], a[1] - b[1]];
const seg = (p: P, q: P): M => [q[0] - p[0], p[1] - q[1], p[0], q[1] - p[1], q[0] - p[0], p[1]];
const match = (p1: P, q1: P, p2: P, q2: P): M => mul(seg(p2, q2), inv(seg(p1, q1)));
function meet(p1: P, q1: P, p2: P, q2: P): P {
  const d = (q2[1] - p2[1]) * (q1[0] - p1[0]) - (q2[0] - p2[0]) * (q1[1] - p1[1]);
  const u = ((q2[0] - p2[0]) * (p1[1] - p2[1]) - (q2[1] - p2[1]) * (p1[0] - p2[0])) / d;
  return [p1[0] + u * (q1[0] - p1[0]), p1[1] + u * (q1[1] - p1[1])];
}

interface Tile { shape: P[]; children: { t: M; tile: Tile | null }[]; }   // null = a hat
type Meta = Record<'H' | 'T' | 'P' | 'F', Tile>;
const xy = (x: number, y: number): P => [x + 0.5 * y, HR3 * y];
const HAT: P[] = [[0, 0], [-1, -1], [0, -2], [2, -2], [2, -1], [4, -2], [5, -1], [4, 0], [3, 0], [2, 2], [0, 3], [0, 2], [-1, 2]].map(([x, y]) => xy(x, y));

function seedTiles(): Meta {
  const H: P[] = [[0, 0], [4, 0], [4.5, HR3], [2.5, 5 * HR3], [1.5, 5 * HR3], [-0.5, HR3]];
  const half: M = [0.5, 0, 0, 0, 0.5, 0];
  const pf: M[] = [[0.5, 0, 1.5, 0, 0.5, HR3], mul(shift(0, 2 * HR3), mul([0.5, HR3, 0, -HR3, 0.5, 0], half))];
  const leaf = (t: M) => ({ t, tile: null });
  return {
    H: {
      shape: H, children: [
        match(HAT[5], HAT[7], H[5], H[0]), match(HAT[9], HAT[11], H[1], H[2]), match(HAT[5], HAT[7], H[3], H[4]),
        mul(shift(2.5, HR3), mul([-0.5, -HR3, 0, HR3, -0.5, 0], [0.5, 0, 0, 0, -0.5, 0])),
      ].map(leaf),
    },
    T: { shape: [[0, 0], [3, 0], [1.5, 3 * HR3]], children: [leaf([0.5, 0, 0.5, 0, 0.5, HR3])] },
    P: { shape: [[0, 0], [4, 0], [3, 2 * HR3], [-1, 2 * HR3]], children: pf.map(leaf) },
    F: { shape: [[0, 0], [3, 0], [3.5, HR3], [3, 2 * HR3], [-1, 2 * HR3]], children: pf.map(leaf) },
  };
}

const RULES: (number | string)[][] = [
  ['H'], [0, 0, 'P', 2], [1, 0, 'H', 2], [2, 0, 'P', 2], [3, 0, 'H', 2], [4, 4, 'P', 2], [0, 4, 'F', 3], [2, 4, 'F', 3],
  [4, 1, 3, 2, 'F', 0], [8, 3, 'H', 0], [9, 2, 'P', 0], [10, 2, 'H', 0], [11, 4, 'P', 2], [12, 0, 'H', 2], [13, 0, 'F', 3],
  [14, 2, 'F', 1], [15, 3, 'H', 4], [8, 2, 'F', 1], [17, 3, 'H', 0], [18, 2, 'P', 0], [19, 2, 'H', 2], [20, 4, 'F', 3],
  [20, 0, 'P', 2], [22, 0, 'H', 2], [23, 4, 'F', 3], [23, 0, 'F', 3], [16, 0, 'P', 2], [9, 4, 0, 2, 'T', 2], [4, 0, 'F', 3],
];

function grow(m: Meta): Meta {
  const kids: { t: M; tile: Tile }[] = [];
  const corner = (i: number, j: number): P => at(kids[i].t, kids[i].tile.shape[j % kids[i].tile.shape.length]);
  for (const r of RULES) {
    if (r.length === 1) { kids.push({ t: [1, 0, 0, 0, 1, 0], tile: m[r[0] as 'H'] }); continue; }
    const tile = m[r[r.length - 2] as 'H'], e = r[r.length - 1] as number, n = tile.shape.length;
    const [p, q] = r.length === 4
      ? [corner(r[0] as number, (r[1] as number) + 1), corner(r[0] as number, r[1] as number)]
      : [corner(r[2] as number, r[3] as number), corner(r[0] as number, r[1] as number)];
    kids.push({ t: match(tile.shape[e], tile.shape[(e + 1) % n], p, q), tile });
  }
  const T3 = Math.PI / 3;
  const b1 = corner(8, 2), b2 = corner(21, 2), rb = at(about(b1, -2 * T3), b2);
  const p72 = corner(7, 2), p252 = corner(25, 2), llc = meet(b1, rb, corner(6, 2), p72);
  let w = sub(corner(6, 2), llc);
  const H: P[] = [llc, b1];
  w = at(rot(-T3), w); H.push(add(H[1], w)); H.push(corner(14, 2));
  w = at(rot(-T3), w); H.push(sub(H[3], w)); H.push(corner(6, 2));
  const bbb = add(H[1], sub(H[4], H[5]));
  const pick = (shape: P[], ids: number[]): Tile => {
    const cx = shape.reduce((s, p) => s + p[0], 0) / shape.length, cy = shape.reduce((s, p) => s + p[1], 0) / shape.length;
    const back = shift(-cx, -cy);
    return { shape: shape.map(p => at(back, p)), children: ids.map(i => ({ t: mul(back, kids[i].t), tile: kids[i].tile })) };
  };
  return {
    H: pick(H, [0, 9, 16, 27, 26, 6, 1, 8, 10, 15]),
    P: pick([p72, add(p72, sub(b1, llc)), b1, llc], [7, 2, 3, 4, 28]),
    F: pick([b2, corner(24, 2), corner(25, 0), p252, add(p252, sub(llc, b1))], [21, 20, 22, 23, 24, 25]),
    T: pick([bbb, at(about(bbb, -T3), H[2]), H[2]], [11]),
  };
}

function leaves(tile: Tile, t: M, out: M[]): M[] {
  for (const c of tile.children) { const u = mul(t, c.t); if (c.tile) leaves(c.tile, u, out); else out.push(u); }
  return out;
}

// ---- exact kites ----
// Lattice points are pairs (x, y) in the basis (1, 0), (1/2, sqrt3/2). A hexagon
// of the underlying [3.4.6.4] grid has its centre on a sublattice of index 12.
type Q = readonly [number, number];
const turn = ([x, y]: Q): Q => [-y, x + y];                     // rotate 60 degrees
const inside = (ring: Q[], p: Q): boolean => {
  let c = false;
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length];
    if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) c = !c;
  });
  return c;
};
const ringOf = (h: HatPlacement): Q[] => HAT_OUTLINE.map(p => hatPoint(h, p));
function kites(ring: Q[], off: Q): string[] {
  const xs = ring.map(p => p[0]), ys = ring.map(p => p[1]), out: string[] = [];
  for (let x = Math.min(...xs) - 4; x <= Math.max(...xs) + 4; x++) for (let y = Math.min(...ys) - 4; y <= Math.max(...ys) + 4; y++) {
    // centres: off + i(2, 2) + j(-2, 4)
    const dx = x - off[0], dy = y - off[1], i = (2 * dx + dy) / 6, j = (dy - dx) / 6;
    if (!Number.isInteger(i) || !Number.isInteger(j)) continue;
    let m: Q = [1, 1];
    for (let k = 0; k < 6; k++, m = turn(m)) {
      const n = turn(m);
      // the two edge midpoints and the centre-to-vertex axis meet at the kite's middle
      if (inside(ring, [x + (m[0] + n[0]) / 2, y + (m[1] + n[1]) / 2])) out.push(`${x},${y},${k}`);
    }
  }
  return out;
}

function neighbours(cells: HatPlacement[]): Set<number>[] {
  const owner = new Map<string, number>(), adj = cells.map(() => new Set<number>());
  cells.forEach((h, c) => {
    const r = ringOf(h);
    r.forEach((p, i) => {
      const q = r[(i + 1) % r.length], id = [p.join(), q.join()].sort().join('|'), o = owner.get(id);
      if (o === undefined) owner.set(id, c); else { adj[o].add(c); adj[c].add(o); }
    });
  });
  return adj;
}

function check(cells: HatPlacement[]): string[] {
  const bad: string[] = [];
  const offs: Q[] = [];
  for (let x = 0; x < 6; x++) for (let y = 0; y < 6; y++) offs.push([x, y]);
  // one grid must cut every tile into exactly 8 kites, none shared
  const grid = offs.find(o => cells.every(h => kites(ringOf(h), o).length === 8));
  if (!grid) return ['no kite grid fits every tile'];
  const seen = new Map<string, number>();
  cells.forEach((h, c) => { for (const k of kites(ringOf(h), grid)) { if (seen.has(k)) bad.push(`tiles ${seen.get(k)} and ${c} overlap`); seen.set(k, c); } });
  // no holes: the boundary edges form one closed loop
  const edges = new Map<string, [string, string]>();
  for (const h of cells) { const r = ringOf(h); r.forEach((p, i) => {
    const a = p.join(), b = r[(i + 1) % r.length].join(), id = [a, b].sort().join('|');
    if (edges.has(id)) edges.delete(id); else edges.set(id, [a, b]);
  }); }
  const next = new Map<string, string[]>();
  for (const [a, b] of edges.values()) { next.set(a, [...next.get(a) ?? [], b]); next.set(b, [...next.get(b) ?? [], a]); }
  const walk = [[...next.keys()][0]], met = new Set(walk);
  while (walk.length) for (const n of next.get(walk.pop()!)!) if (!met.has(n)) { met.add(n); walk.push(n); }
  if (met.size !== next.size) bad.push(`boundary has more than one loop (${met.size} of ${next.size} corners reached)`);
  if ([...next.values()].some(v => v.length !== 2)) bad.push('boundary touches itself');
  return bad;
}

// ---- build ----
const RADIUS = Number(process.argv.find(a => a.startsWith('--radius='))?.slice(9) ?? 28);
function snap(t: M): HatPlacement {
  const s = 2;                                                 // seeds are drawn at half scale
  const mirror = t[0] * t[4] - t[1] * t[3] < 0;
  const o = at(t, [0, 0]), e = sub(at(t, [1, 0]), o);
  const r = ((Math.round((Math.atan2(e[1], e[0]) * 3) / Math.PI) % 6) + 6) % 6;
  const y = (o[1] * s) / HR3, x = o[0] * s - y / 2;
  return [x, y, r, mirror ? 1 : 0];
}
function build(): HatPlacement[] {
  let m = seedTiles();
  for (let i = 0; i < 3; i++) m = grow(m);
  const raw = leaves(m.H, [1, 0, 0, 0, 1, 0], []);
  // undo the arbitrary orientation, then centre on the reflected hat nearest the middle
  const a = Math.atan2(raw[0][3], raw[0][0]);
  const flat = raw.map(t => mul(rot(-a), t)).map(snap);
  const [fx, fy] = flat[0];
  const cells: HatPlacement[] = flat.map(h => {
    const x = h[0] - fx, y = h[1] - fy, X = Math.round(x), Y = Math.round(y);
    if (Math.abs(x - X) > 1e-4 || Math.abs(y - Y) > 1e-4) throw new Error(`off lattice: ${x}, ${y}`);
    return [X, Y, h[2], h[3]];
  });
  const mid = (h: HatPlacement): P => {
    const r = ringOf(h).map(([x, y]) => xy(x, y));
    let area = 0, cx = 0, cy = 0;
    r.forEach((p, i) => { const q = r[(i + 1) % r.length], k = p[0] * q[1] - q[0] * p[1]; area += k; cx += (p[0] + q[0]) * k; cy += (p[1] + q[1]) * k; });
    return [cx / (3 * area), cy / (3 * area)];
  };
  const mids = cells.map(mid), mean: P = [mids.reduce((s, p) => s + p[0], 0) / mids.length, mids.reduce((s, p) => s + p[1], 0) / mids.length];
  const far = (p: P, q: P) => Math.hypot(p[0] - q[0], p[1] - q[1]);
  const hub = cells.map((_, i) => i).filter(i => cells[i][3]).sort((i, j) => far(mids[i], mean) - far(mids[j], mean))[0];
  console.log(`${cells.length} hats, ${cells.filter(h => h[3]).length} reflected`);
  let keep = cells.filter((_, i) => far(mids[i], mids[hub]) <= RADIUS);
  for (;;) {
    const adj = neighbours(keep), next = keep.filter((_, i) => adj[i].size >= 3);
    if (next.length === keep.length) break;
    keep = next;
  }
  const c = cells[hub];
  return keep.map(h => [h[0] - c[0], h[1] - c[1], h[2], h[3]] as HatPlacement).sort((p, q) => p[1] - q[1] || p[0] - q[0]);
}

const cells = process.argv.includes('--write') ? build() : HAT_CELLS;
const bad = check(cells);
const degree = neighbours(cells).map(s => s.size);
const tally: Record<number, number> = {};
for (const d of degree) tally[d] = (tally[d] ?? 0) + 1;
console.log(`patch: ${cells.length} hats, ${cells.filter(h => h[3]).length} reflected, neighbours ${JSON.stringify(tally)}, mean ${(degree.reduce((a, b) => a + b, 0) / degree.length).toFixed(2)}`);
if (bad.length) { console.error(bad.slice(0, 5).join('\n')); console.error('HAT: FAIL'); process.exit(1); }
if (process.argv.includes('--write')) {
  const file = new URL('../src/engine/games/hatpatch.ts', import.meta.url);
  const { readFileSync } = await import('node:fs');
  const text = readFileSync(file, 'utf8');
  const table = cells.map(h => h.join(' ')).reduce<string[]>((rows, h, i) => { if (i % 10 === 0) rows.push(h); else rows[rows.length - 1] += `,${h}`; return rows; }, []);
  writeFileSync(file, text.replace(/(const TABLE = `)[^`]*(`)/, `$1\n${table.join(',\n')}\n$2`));
}
console.log('HAT: PASS');
