// Shared SVG plumbing for the flat cell boards (src/cellshapes.ts).

import type { FlatBoard, FlatCell, Point } from '../cellshapes';
import type { Extent } from './kit';

const SVG_NS = 'http://www.w3.org/2000/svg';
const PAD = 4;

export function svgEl(name: string, attrs: Record<string, string | number>): SVGElement {
  const e = document.createElementNS(SVG_NS, name);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, typeof v === 'number' ? v.toFixed(2) : v);
  return e;
}

// Sizes the board element for `u` pixels per board unit and maps points into it.
export function frame(board: FlatBoard) {
  const xs = board.cells.flatMap(c => c.ring.map(p => p[0])), ys = board.cells.flatMap(c => c.ring.map(p => p[1]));
  const minX = Math.min(...xs), minY = Math.min(...ys), spanX = Math.max(...xs) - minX, spanY = Math.max(...ys) - minY;
  return (boardEl: HTMLElement, u: number) => {
    const extent: Extent = { w: Math.ceil(spanX * u) + PAD * 2, h: Math.ceil(spanY * u) + PAD * 2 };
    const at = (p: Readonly<Point>): Point => [(p[0] - minX) * u + PAD, (p[1] - minY) * u + PAD];
    const svg = svgEl('svg', { width: String(extent.w), height: String(extent.h), viewBox: `0 0 ${extent.w} ${extent.h}`, class: 'hex-svg' });
    boardEl.style.display = 'block';
    boardEl.style.width = `${extent.w}px`;
    boardEl.style.height = `${extent.h}px`;
    boardEl.appendChild(svg);
    return { svg, at, extent, points: (c: FlatCell): string => c.ring.map(p => at(p).map(v => v.toFixed(2)).join()).join(' ') };
  };
}
