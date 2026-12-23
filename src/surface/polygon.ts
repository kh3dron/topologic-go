// The chalk palette and the fundamental polygon: which edges are glued to
// which, as coloured arrows. No three.js, so the page shell can draw the same
// diagram as the 3D board before the stage has loaded.

import { EdgeName, EDGES, SurfacePlan } from './plan';

export const CHALK = {
  slate: '#1c2523',
  dark: '#26322f',
  mid: '#5d6b65',
  light: '#a9b3a8',
  white: '#f1ecdd',
  yellow: '#f4d673',
  pink: '#f29a8e',
  blue: '#93c7e6',
  green: '#a5d49b',
  orange: '#ff9558',
};

// ---- edge labels: the fundamental polygon ----
// Every edge carries its gluing the way a topology text draws it: one colour
// per glued pair and arrowheads showing the direction. Only the half inside the
// board is painted, so when two edges meet correctly the halves complete each
// other on the surface.
export const PAIR_COLORS = [CHALK.yellow, CHALK.pink, CHALK.green, CHALK.blue];


// The flat canvas boards; the CSS boards use the same values through tokens.
export const FLAT = {
  light: '#93a095', dark: '#2f3d39', void: '#1c2523', line: 'rgba(241, 236, 221, 0.35)',
  selected: CHALK.orange, stuck: '#a5584e', check: '#b0685f', dest: CHALK.yellow, capture: 'rgba(242, 154, 142, 0.6)',
  whiteFill: '#f8f4e8', whiteLine: '#1d1712', blackFill: '#101614', blackLine: '#dcdccf',
};

export interface EdgeLabel { edge: EdgeName; pair: number; heads: { at: number; dir: 1 | -1 }[]; }

export function edgeLabels(plan: SurfacePlan): EdgeLabel[] {
  const out: EdgeLabel[] = [];
  let pair = 0;
  for (const edge of ['left', 'right', 'top', 'bottom'] as EdgeName[]) {
    const e = plan.edges[edge];
    if (!e.partner) continue;
    if (e.partner === edge) {         // folded onto itself: arrows run to the midpoint
      out.push({ edge, pair: pair++, heads: [{ at: 0.27, dir: 1 }, { at: 0.73, dir: -1 }] });
      continue;
    }
    if (out.some(l => l.edge === edge)) continue;
    const at = [0.28, 0.72];
    out.push({ edge, pair, heads: at.map(a => ({ at: a, dir: 1 })) });
    out.push({
      edge: e.partner, pair,
      heads: at.map(a => ({ at: e.reversed ? 1 - a : a, dir: e.reversed ? -1 : 1 })),
    });
    pair++;
  }
  return out;
}

// The polygon as an SVG: walls solid white, mirrors dashed blue, glued pairs in
// one colour with arrows that must point the same way when the edges meet.
export function polygonSvg(plan: SurfacePlan, arrows = true): string {
  const S = 100, a = 14, b = S - a;
  const at = (e: EdgeName, s: number): [number, number] => {
    const p = a + s * (b - a);
    return e === 'left' ? [a, p] : e === 'right' ? [b, p] : e === 'top' ? [p, a] : [p, b];
  };
  const parts: string[] = [];
  const labels = edgeLabels(plan);
  for (const e of EDGES) {
    const [x0, y0] = at(e, 0), [x1, y1] = at(e, 1);
    const l = labels.find(q => q.edge === e);
    const mirror = plan.edges[e].kind === 'mirror';
    const color = l ? PAIR_COLORS[l.pair % PAIR_COLORS.length] : mirror ? CHALK.blue : CHALK.white;
    parts.push(`<path d="M${x0} ${y0}L${x1} ${y1}" stroke="${color}"${mirror ? ' stroke-dasharray="7 5"' : ''}/>`);
    if (!l || !arrows) continue;
    const across = e === 'left' || e === 'right';
    const fold = plan.edges[e].partner === e;
    for (const h of fold ? l.heads : [{ at: 0.5, dir: l.heads[0].dir }]) {
      for (let k = 0; k <= l.pair % 2; k++) {
        const [x, y] = at(e, h.at + (0.05 - k * 0.12) * h.dir);
        const back = 10 * h.dir;
        parts.push(across
          ? `<path d="M${x - 8} ${y - back}L${x} ${y}L${x + 8} ${y - back}" stroke="${color}"/>`
          : `<path d="M${x - back} ${y - 8}L${x} ${y}L${x - back} ${y + 8}" stroke="${color}"/>`);
      }
    }
  }
  return `<svg class="polygon" viewBox="0 0 ${S} ${S}" fill="none" stroke-width="4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${parts.join('')}</svg>`;
}
