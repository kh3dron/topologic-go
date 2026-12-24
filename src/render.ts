import { isPhone } from './views/kit';
import { currentGame, currentTopology } from './state';
import { historyOnStateChange } from './history';
import { SEAM_SCHEME_COLORS, SeamColoring, seamColor, seamColoring, tileOrientation } from './topology';
import { CellOpts, GameView, RenderDeps, VIEWS, viewFor } from './views';

const MAX_ARROWS_PER_EDGE = 8;

const ZOOM_LEVELS = [0.5, 0.64, 0.8, 1, 1.2, 1.5, 2];
const DEFAULT_ZOOM_INDEX = 3;
let zoomIndex = DEFAULT_ZOOM_INDEX;

let panOffsetX = 0;
let panOffsetY = 0;
let shouldResetPanPosition = true;

// Effective board placement from the last updateBoardPosition() call
let lastLeft = 0;
let lastTop = 0;
let isPannable = false;

// Tile grid of the current tessellated render
let tilesX = 1;
let tilesY = 1;

// On-screen pixel size of a custom-rendered board (hex) from the last render
let customExtentW = 0;
let customExtentH = 0;

// True while a real drag is in progress; gates hover-sync without touching
// the DOM (any style flip scoped to the whole board recalcs every cell).
let suppressHoverSync = false;

let isSliding = false;
let slideAnimationId: number | null = null;
const SLIDE_SPEED_X = 0.3;
const SLIDE_SPEED_Y = 0.2;

let showBoundaries = false;

// Handed to view methods so cell/board renderers can trigger re-render + read
// live shell state without importing render.ts (keeps render -> views one-way).
const deps: RenderDeps = {
  rerender: () => renderBoard(),
  refreshStatus: () => updateStatus(),
  tessellated: () => currentTopology.tessellated,
  hoverSuppressed: () => suppressHoverSync,
};

function currentView() {
  return viewFor(currentGame);
}

// True when the current game renders through the shared tessellated CSS-grid
// path (topology overlay + pan apply); false for custom-render games (hex).
function isGrid(): boolean {
  return currentView().family === 'square-grid';
}

function boardSize(): number {
  return currentView().size();
}

function zoomedCell(base: number): number {
  return Math.max(8, Math.round(base * ZOOM_LEVELS[zoomIndex]));
}

function cellPx(): number {
  return zoomedCell(currentView().cellBase);
}

function boardPx(): number {
  return boardSize() * cellPx();
}

// On-screen board size (width, height). Custom games report a measured extent;
// square games are the tiled board. Used by pan/zoom so all games share one
// placement path.
function boardExtent(): [number, number] {
  if (!isGrid()) return [customExtentW, customExtentH];
  const b = boardPx();
  return [tilesX * b, tilesY * b];
}

export function requestPanReset(): void {
  shouldResetPanPosition = true;
}

export function setShowBoundaries(value: boolean): void {
  showBoundaries = value;
  renderBoard();
}

// ==================== ZOOM ====================
function applyCellVars(): void {
  const rootStyle = document.documentElement.style;
  // Each square-grid game derives its CSS sizing from a --<id>-cell custom
  // property (e.g. --chess-cell, --go-cell), pushed here so CSS calc() stays
  // in sync with the zoomed pixel size.
  for (const view of VIEWS.values()) {
    if (view.family === 'square-grid') {
      rootStyle.setProperty(`--${view.id}-cell`, `${zoomedCell(view.cellBase)}px`);
    }
  }
}

function updateZoomLabel(): void {
  const label = document.getElementById('zoom-level');
  if (label) label.textContent = `${Math.round(ZOOM_LEVELS[zoomIndex] * 100)}%`;
}

let zoomChosen = false;
export function zoomStep(delta: number, anchorX?: number, anchorY?: number): void {
  const next = Math.min(Math.max(zoomIndex + delta, 0), ZOOM_LEVELS.length - 1);
  if (next === zoomIndex) return;

  const containerEl = document.getElementById('board-container')!;
  const ax = anchorX ?? containerEl.clientWidth / 2;
  const ay = anchorY ?? containerEl.clientHeight / 2;
  const oldCell = cellPx();

  zoomIndex = next;
  zoomChosen = true;
  applyCellVars();

  // Keep the board point under the anchor fixed (zoom scales cells uniformly)
  const ratio = cellPx() / oldCell;
  panOffsetX = Math.round(ax - (ax - lastLeft) * ratio);
  panOffsetY = Math.round(ay - (ay - lastTop) * ratio);

  updateZoomLabel();
  renderBoard();
}

export function resetZoom(): void {
  zoomStep(DEFAULT_ZOOM_INDEX - zoomIndex);
}

// Shrink the initial zoom until the whole board fits the container - never
// grows it. Phones land with the full board visible instead of a cropped
// corner. Tessellated boards are unbounded, so they keep the default and pan.
export function fitZoomToContainer(): void {
  if (!isPhone() && (!isGrid() || currentTopology.tessellated)) return;
  const containerEl = document.getElementById('board-container')!;
  let fit = Math.min(containerEl.clientWidth, containerEl.clientHeight);
  if (fit === 0) return;
  if (!isGrid()) {
    while (zoomIndex > 0 && (customExtentW > containerEl.clientWidth * 1.1 || customExtentH > containerEl.clientHeight * 1.1)) {
      zoomIndex--;
      renderBoard();
    }
    updateZoomLabel();
    return;
  }
  // a tiling has no edge to cut off: a sliver of one copy shows on the other side
  if (currentTopology.tessellated && !currentView().action) fit *= 1.1;
  const base = boardSize() * currentView().cellBase;
  while (zoomIndex > 0 && base * ZOOM_LEVELS[zoomIndex] > fit) zoomIndex--;
  applyCellVars();
  updateZoomLabel();
}

// ==================== BOARD RENDERING ====================
// Listeners run after every board render (full rebuild or in-place update);
// the 3D surface view repaints its texture from here.
const renderListeners: (() => void)[] = [];

export function onBoardRendered(fn: () => void): void {
  renderListeners.push(fn);
}

export function renderBoard(): void {
  renderBoardDom();
  for (const fn of renderListeners) fn();
}

function renderBoardDom(): void {
  const boardEl = document.getElementById('board')!;
  const containerEl = document.getElementById('board-container')!;
  const view = currentView();

  if (tryUpdateInPlace(boardEl, containerEl, view)) return;

  boardEl.innerHTML = '';
  boardEl.style.width = '';
  boardEl.style.height = '';
  boardEl.style.display = '';
  boardEl.className = `${view.id}-board`;
  cursorEls = new Map();
  gridCache = [];

  if (view.family === 'custom') {
    tilesX = 1;
    tilesY = 1;
    const ext = view.renderCustom!(boardEl, cellPx(), deps);
    customExtentW = ext.w;
    customExtentH = ext.h;
  } else {
    view.prepareRender?.();

    if (currentTopology.tessellated) {
      renderTessellated(boardEl, containerEl);
    } else {
      tilesX = 1;
      tilesY = 1;
      boardEl.style.gridTemplateColumns = `repeat(${boardSize()}, ${cellPx()}px)`;
      boardEl.style.gridTemplateRows = `repeat(${boardSize()}, ${cellPx()}px)`;
      renderPlaneCells(boardEl, 1, 1);
    }

    // On non-tessellated boards the overlay is just the wall border.
    if (showBoundaries) {
      boardEl.appendChild(createTopologyOverlay());
    }
  }

  lastGrid = view.family !== 'custom' && view.updateCell ? {
    viewId: view.id,
    topoId: currentTopology.id,
    size: boardSize(),
    cell: cellPx(),
    tx: tilesX,
    ty: tilesY,
    overlay: showBoundaries,
  } : null;

  if (shouldResetPanPosition) {
    const [ex, ey] = boardExtent();
    panOffsetX = Math.round((containerEl.clientWidth - ex) / 2);
    panOffsetY = Math.round((containerEl.clientHeight - ey) / 2);
    shouldResetPanPosition = false;
  }
  updateBoardPosition();
  updateSeamLegend();
  applyKbCursor();
}

// Tile counts covering the container. Pan wrapping keeps left/top in
// [-period, 0), so one period of padding beyond the container fully covers
// the viewport.
function tileCounts(containerEl: HTMLElement): [number, number] {
  if (!currentTopology.tessellated) return [1, 1];
  const board = boardPx();
  const containerW = containerEl.clientWidth || 800;
  const containerH = containerEl.clientHeight || 600;
  return [
    currentTopology.periodX
      ? Math.ceil((containerW + currentTopology.periodX * board) / board)
      : currentTopology.extentX ?? 1,
    currentTopology.periodY
      ? Math.ceil((containerH + currentTopology.periodY * board) / board)
      : currentTopology.extentY ?? 1,
  ];
}

function renderTessellated(boardEl: HTMLElement, containerEl: HTMLElement): void {
  const size = boardSize();
  [tilesX, tilesY] = tileCounts(containerEl);

  boardEl.style.gridTemplateColumns = `repeat(${tilesX * size}, ${cellPx()}px)`;
  boardEl.style.gridTemplateRows = `repeat(${tilesY * size}, ${cellPx()}px)`;

  renderPlaneCells(boardEl, tilesX, tilesY);
}

// ==================== IN-PLACE RENDER FAST PATH ====================
// When only game state changed (a move, a selection), the grid geometry -
// game, topology, size, zoom, tile counts, overlay - is identical, so the
// existing cell elements (and their listeners, which close over canonical
// coordinates) are still valid. Views implementing updateCell get their cells
// resynced in place instead of a teardown + rebuild of the whole plane;
// gridCache remembers each DOM index's canonical cell and CellOpts from the
// last full build, so this path performs no project() calls at all.
interface GridSig {
  viewId: string;
  topoId: string;
  size: number;
  cell: number;
  tx: number;
  ty: number;
  overlay: boolean;
}
let lastGrid: GridSig | null = null;
let gridCache: ({ row: number; col: number; opts: CellOpts } | null)[] = [];

function tryUpdateInPlace(boardEl: HTMLElement, containerEl: HTMLElement, view: GameView): boolean {
  if (!lastGrid || !view.updateCell || view.family === 'custom') return false;
  if (shouldResetPanPosition) return false; // new game / boot recenters via the full path

  const size = boardSize();
  const [tx, ty] = tileCounts(containerEl);
  if (
    lastGrid.viewId !== view.id || lastGrid.topoId !== currentTopology.id ||
    lastGrid.size !== size || lastGrid.cell !== cellPx() ||
    lastGrid.tx !== tx || lastGrid.ty !== ty || lastGrid.overlay !== showBoundaries
  ) return false;
  const cellCount = tx * size * ty * size;
  if (gridCache.length !== cellCount) return false;
  if (boardEl.childElementCount !== cellCount + (showBoundaries ? 1 : 0)) return false;

  view.prepareRender?.();
  // Snapshot the live HTMLCollection: cell mutations inside the loop would
  // invalidate its index cache and turn indexed access O(n^2).
  const cells = Array.from(boardEl.children) as HTMLElement[];
  for (let i = 0; i < cellCount; i++) {
    const gc = gridCache[i];
    if (gc) view.updateCell(cells[i], gc.row, gc.col, gc.opts);
  }
  applyKbCursor();
  return true;
}

// Renders every plane cell of the (tx x ty)-board region through project(),
// delegating each cell's DOM to the active view. Works identically for the
// single classic board (1x1, where project is the identity on the board and
// null outside).
function renderPlaneCells(boardEl: HTMLElement, tx: number, ty: number): void {
  const size = boardSize();
  const view = currentView();
  for (let R = 0; R < ty * size; R++) {
    for (let C = 0; C < tx * size; C++) {
      const p = currentTopology.project(R, C, size);
      if (!p) {
        const voidCell = document.createElement('div');
        voidCell.className = 'void-cell';
        boardEl.appendChild(voidCell);
        gridCache.push(null);
        continue;
      }
      const [row, col] = p;
      const opts: CellOpts = {
        light: (R + C) % 2 === 0,
        walls: {
          top: !currentTopology.project(R - 1, C, size),
          bottom: !currentTopology.project(R + 1, C, size),
          left: !currentTopology.project(R, C - 1, size),
          right: !currentTopology.project(R, C + 1, size),
        },
      };
      const cellEl = view.createCell!(row, col, opts, deps);
      boardEl.appendChild(cellEl);
      gridCache.push({ row, col, opts });
      const key = `${row},${col}`;
      const list = cursorEls.get(key);
      if (list) list.push(cellEl);
      else cursorEls.set(key, [cellEl]);
    }
  }
}

// ==================== KEYBOARD CURSOR ====================
// Canonical-cell cursor for keyboard play on square-grid games. An arrow key
// steps the cursor one plane cell and project() maps the step, so the cursor
// travels through gluings exactly like a Go liberty; a wall swallows the step.
// Every displayed copy of the cursor's cell is highlighted, and activation
// clicks the cell's element so it rides the exact pointer code path.
let kbCursor: [number, number] | null = null;
let cursorEls = new Map<string, HTMLElement[]>(); // canonical "r,c" -> elements, rebuilt per render

// Clicks one displayed copy of canonical cell (row, col), riding the exact
// pointer path of the DOM board (used by the 3D surface view).
export function clickCanonicalCell(row: number, col: number): boolean {
  const el = cursorEls.get(`${row},${col}`)?.[0];
  if (!el) return false;
  el.click();
  return true;
}

function applyKbCursor(): void {
  for (const el of document.querySelectorAll('#board .kb-cursor')) el.classList.remove('kb-cursor');
  if (!kbCursor) return;
  const size = boardSize();
  if (kbCursor[0] >= size || kbCursor[1] >= size) {
    kbCursor = null; // stale cursor from a larger board (Go size switch)
    return;
  }
  const els = cursorEls.get(`${kbCursor[0]},${kbCursor[1]}`);
  if (els) for (const el of els) el.classList.add('kb-cursor');
}

export function moveKbCursor(dr: number, dc: number): void {
  if (!kbCursor) {
    const mid = Math.floor(boardSize() / 2);
    kbCursor = [mid, mid]; // first press reveals the cursor without moving it
  } else {
    const p = currentTopology.project(kbCursor[0] + dr, kbCursor[1] + dc, boardSize());
    if (p) kbCursor = p;
  }
  applyKbCursor();
}

export function activateKbCursor(): void {
  if (!kbCursor) {
    moveKbCursor(0, 0);
    return;
  }
  cursorEls.get(`${kbCursor[0]},${kbCursor[1]}`)?.[0]?.click();
}

export function clearKbCursor(): void {
  kbCursor = null;
  applyKbCursor();
}

// ==================== TOPOLOGY OVERLAY ====================
function seamType(a: ReturnType<typeof tileOrientation>, b: ReturnType<typeof tileOrientation>): 'wrap' | 'mirror' | 'rotation' {
  if (a.key === b.key) return 'wrap';
  return a.reflected !== b.reflected ? 'mirror' : 'rotation';
}

// Relative rotation between two tiles' D4 transforms. The keys hold each
// tile's orthogonal plane->board matrix; trace(A^T B) is -2 exactly for a
// half-turn and 0 for a quarter-turn, independent of either tile's own
// orientation (sampling labels against the identity tile misreads e.g. the
// windmill's rot90|rot180 seams as 180s).
function seamAngle(a: ReturnType<typeof tileOrientation>, b: ReturnType<typeof tileOrientation>): '90' | '180' {
  const av = a.key.split(',').map(Number);
  const bv = b.key.split(',').map(Number);
  const dot = av[0] * bv[0] + av[1] * bv[1] + av[2] * bv[2] + av[3] * bv[3];
  return dot === -2 ? '180' : '90';
}

function createTopologyOverlay(): HTMLElement {
  const size = boardSize();
  const board = boardPx();
  const topo = currentTopology;

  const overlay = document.createElement('div');
  overlay.id = 'topology-overlay';
  overlay.style.gridTemplateColumns = `repeat(${tilesX}, ${board}px)`;
  overlay.style.gridTemplateRows = `repeat(${tilesY}, ${board}px)`;
  overlay.style.fontSize = `${Math.round(board * 0.25)}px`;

  const wallX = topo.periodX === null;
  const wallY = topo.periodY === null;
  const coloring = seamColoring(topo, size);
  const cell = cellPx();

  for (let tileRow = 0; tileRow < tilesY; tileRow++) {
    for (let tileCol = 0; tileCol < tilesX; tileCol++) {
      const orient = tileOrientation(topo, tileRow, tileCol, size);
      const tile = document.createElement('div');
      tile.className = 'topo-tile';
      if (orient.reflected) tile.classList.add('reflected');

      // Seam types are per-pair: on asymmetric tilings (Hinge) the seams
      // alternate between mirror and rotation, so each is classified against
      // its own neighbor rather than from one global sample.
      if (tileRow > 0) {
        tile.classList.add(`seam-top-${seamType(tileOrientation(topo, tileRow - 1, tileCol, size), orient)}`);
      }
      if (tileCol > 0) {
        tile.classList.add(`seam-left-${seamType(tileOrientation(topo, tileRow, tileCol - 1, size), orient)}`);
      }
      if (wallY && tileRow === 0) tile.classList.add('wall-top');
      if (wallY && tileRow === tilesY - 1) tile.classList.add('wall-bottom');
      if (wallX && tileCol === 0) tile.classList.add('wall-left');
      if (wallX && tileCol === tilesX - 1) tile.classList.add('wall-right');

      // Orientation glyph + label identify tile copies; a lone non-tessellated
      // board has none, so its overlay is just the wall border.
      if (topo.tessellated) {
        const glyph = document.createElement('div');
        glyph.className = 'topo-glyph';
        glyph.textContent = '▲';
        glyph.style.transform = orient.cssTransform;
        tile.appendChild(glyph);

        const label = document.createElement('div');
        label.className = 'topo-label';
        label.textContent = orient.label;
        if (!orient.identity) label.classList.add('transformed');
        tile.appendChild(label);
      }

      appendSeamArrows(tile, tileRow, tileCol, size, cell, coloring);

      overlay.appendChild(tile);
    }
  }

  return overlay;
}

// Evenly-spaced cell indices along an edge, capped so large boards (Go) don't
// draw a dense wall of arrows. The set is symmetric under i -> size-1-i, so
// flipped gluings still land arrow-on-arrow.
function edgeSampleIndices(size: number): number[] {
  if (size <= MAX_ARROWS_PER_EDGE) return Array.from({ length: size }, (_, i) => i);
  const out = new Set<number>();
  for (let k = 0; k < MAX_ARROWS_PER_EDGE; k++) {
    out.add(Math.round((k * (size - 1)) / (MAX_ARROWS_PER_EDGE - 1)));
  }
  return [...out];
}

// Inward/outward glyph per edge: `onto` (entry) points into the board, its
// partner (exit) points off. Both sides of a gluing then read as one flow
// direction (e.g. wrap: onto the left, off the right).
const EDGE_GLYPH: Record<'left' | 'right' | 'top' | 'bottom', { on: string; off: string }> = {
  left: { on: '▶', off: '◀' },
  right: { on: '◀', off: '▶' },
  top: { on: '▼', off: '▲' },
  bottom: { on: '▲', off: '▼' },
};

// Numbered gradient arrows along each non-wall edge of one board copy. Color,
// number and direction all come from the seam's canonical gluing key, so glued
// cells (even across a flip or rotation) share a color + number and point as a
// single flow — the wraparound reads at a glance.
function appendSeamArrows(
  tile: HTMLElement,
  tileRow: number,
  tileCol: number,
  size: number,
  cell: number,
  coloring: SeamColoring,
): void {
  const board = size * cell;
  const arrowPx = Math.max(9, Math.round(cell * 0.4));
  const inset = Math.round(arrowPx * 0.72);
  const indices = edgeSampleIndices(size);
  const baseR = tileRow * size;
  const baseC = tileCol * size;

  for (const edge of ['left', 'right', 'top', 'bottom'] as const) {
    for (const i of indices) {
      // Corners belong to two glued edges; let the side edges own them (skip the
      // top/bottom corner arrow) so the numbers don't pile up. Only when the
      // sides actually wrap - otherwise (corridor etc.) keep the corner arrow.
      if ((edge === 'top' || edge === 'bottom') && (i === 0 || i === size - 1) && currentTopology.periodX !== null) continue;

      let inR: number, inC: number, outR: number, outC: number, x: number, y: number;
      if (edge === 'left') {
        inR = baseR + i; inC = baseC; outR = inR; outC = baseC - 1;
        x = inset; y = (i + 0.5) * cell;
      } else if (edge === 'right') {
        inR = baseR + i; inC = baseC + size - 1; outR = inR; outC = baseC + size;
        x = board - inset; y = (i + 0.5) * cell;
      } else if (edge === 'top') {
        inR = baseR; inC = baseC + i; outR = baseR - 1; outC = inC;
        x = (i + 0.5) * cell; y = inset;
      } else {
        inR = baseR + size - 1; inC = baseC + i; outR = baseR + size; outC = inC;
        x = (i + 0.5) * cell; y = board - inset;
      }
      const col = coloring.lookup(
        currentTopology.project(inR, inC, size),
        currentTopology.project(outR, outC, size),
      );
      if (!col) continue;

      const el = document.createElement('div');
      el.className = `seam-arrow sa-${edge}`;
      el.style.color = seamColor(col.scheme, col.t);
      el.style.fontSize = `${arrowPx}px`;
      el.style.left = `${x}px`;
      el.style.top = `${y}px`;

      const glyph = document.createElement('span');
      glyph.className = 'sa-glyph';
      glyph.textContent = col.onto ? EDGE_GLYPH[edge].on : EDGE_GLYPH[edge].off;
      const num = document.createElement('span');
      num.className = 'sa-num';
      num.textContent = String(col.label);
      el.append(glyph, num);
      tile.appendChild(el);
    }
  }
}

function updateSeamLegend(): void {
  const legendEl = document.getElementById('seam-legend')!;
  const active = showBoundaries && currentTopology.tessellated && isGrid();
  legendEl.classList.toggle('visible', active);
  if (!active) {
    legendEl.innerHTML = '';
    return;
  }

  const size = boardSize();
  const topo = currentTopology;
  const seams = new Set<string>();
  let rotationAngle = '90';
  // Scan every adjacent tile pair: asymmetric tilings (Hinge) have different
  // seam types on different seams, so one sample per axis is not enough.
  for (let tr = 0; tr < tilesY; tr++) {
    for (let tc = 0; tc < tilesX; tc++) {
      const o = tileOrientation(topo, tr, tc, size);
      for (const nb of [
        tc + 1 < tilesX ? tileOrientation(topo, tr, tc + 1, size) : null,
        tr + 1 < tilesY ? tileOrientation(topo, tr + 1, tc, size) : null,
      ]) {
        if (!nb) continue;
        const type = seamType(o, nb);
        seams.add(type);
        if (type === 'rotation' && seamAngle(o, nb) === '180') rotationAngle = '180';
      }
    }
  }

  const rows: [string, string][] = [];
  if (seams.has('mirror')) rows.push(['swatch-mirror', 'MIRROR EDGE: REFLECTS']);
  if (seams.has('rotation')) rows.push(['swatch-rotation', `ROTATION EDGE: TURNS ${rotationAngle}`]);
  if (seams.has('wrap')) rows.push(['swatch-wrap', 'WRAP EDGE: REPEATS']);
  if (topo.periodX === null || topo.periodY === null) rows.push(['swatch-wall', 'WALL: BOARD ENDS']);

  let reflectedSeen = false;
  for (let tileRow = 0; tileRow < tilesY && !reflectedSeen; tileRow++) {
    for (let tileCol = 0; tileCol < tilesX && !reflectedSeen; tileCol++) {
      reflectedSeen = tileOrientation(topo, tileRow, tileCol, size).reflected;
    }
  }
  if (reflectedSeen) rows.push(['swatch-hatch', 'REFLECTED COPY']);

  const coloring = seamColoring(topo, size);
  const gradientRows: string[] = [];
  for (let s = 0; s < coloring.schemeCount; s++) {
    const [c0, c1] = SEAM_SCHEME_COLORS[s % SEAM_SCHEME_COLORS.length];
    const text = coloring.schemeCount > 1 ? `GLUED EDGE PAIR ${s + 1}` : 'GLUED EDGES';
    gradientRows.push(
      `<div class="legend-row"><span class="legend-swatch swatch-gradient" style="background:linear-gradient(90deg, ${c0}, ${c1})"></span>${text}</div>`,
    );
  }
  if (gradientRows.length) {
    gradientRows.push('<div class="legend-note">ARROWS: MATCHING COLOR = GLUED CELLS</div>');
  }

  legendEl.innerHTML =
    rows
      .map(([cls, text]) => `<div class="legend-row"><span class="legend-swatch ${cls}"></span>${text}</div>`)
      .join('') + gradientRows.join('');
}

// ==================== PAN & SLIDE ====================
function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

export function updateBoardPosition(): void {
  const boardEl = document.getElementById('board')!;
  const containerEl = document.getElementById('board-container')!;
  const tess = currentTopology.tessellated && isGrid();
  const board = boardPx();
  const periodXPx = tess && currentTopology.periodX ? currentTopology.periodX * board : null;
  const periodYPx = tess && currentTopology.periodY ? currentTopology.periodY * board : null;
  const [extentX, extentY] = boardExtent();
  const w = containerEl.clientWidth;
  const h = containerEl.clientHeight;

  let left: number;
  if (periodXPx) {
    left = ((panOffsetX % periodXPx) + periodXPx) % periodXPx - periodXPx;
  } else {
    left = w >= extentX ? Math.round((w - extentX) / 2) : clamp(panOffsetX, w - extentX, 0);
  }

  let top: number;
  if (periodYPx) {
    top = ((panOffsetY % periodYPx) + periodYPx) % periodYPx - periodYPx;
  } else {
    top = h >= extentY ? Math.round((h - extentY) / 2) : clamp(panOffsetY, h - extentY, 0);
  }

  lastLeft = left;
  lastTop = top;
  boardEl.style.transform = `translate3d(${left}px, ${top}px, 0)`;

  isPannable = tess || extentX > w || extentY > h;
  containerEl.classList.toggle('pannable', isPannable);
}

export function initPanControls(): void {
  const containerEl = document.getElementById('board-container')!;
  const DRAG_CLICK_THRESHOLD = 5;
  const SWIPE = 24;
  const AIM_BELOW = 30;   // px; a smaller cell takes two taps, aim then play
  let isPanning = false;
  let swipe: { id: number; x: number; y: number } | null = null;
  let byTouch = false;
  let dragDistance = 0;
  let dragStartX = 0;
  let dragStartY = 0;
  let dragStartPanX = 0;
  let dragStartPanY = 0;

  // Pinch zoom: two pointers on the container step the discrete zoom around
  // their midpoint. The reference distance rebases after each step, so one
  // continuous pinch can cross several levels. Works regardless of
  // pannability or selection - a two-finger gesture is unambiguous.
  const pinchPointers = new Map<number, { x: number; y: number }>();
  let pinchRefDist: number | null = null;
  const PINCH_STEP_RATIO = 1.2;

  // Pointer events cover mouse and touch with one path; #board-container sets
  // touch-action: none so the browser hands us the gesture instead of
  // scrolling. Taps still arrive as plain clicks on the cells.
  containerEl.addEventListener('pointerdown', (e) => {
    dragDistance = 0;
    byTouch = e.pointerType === 'touch';
    const view = currentView();
    if (view.onSwipe && byTouch) {
      if (!swipe) { swipe = { id: e.pointerId, x: e.clientX, y: e.clientY }; containerEl.setPointerCapture(e.pointerId); }
      return;
    }
    if (view.action) return;
    pinchPointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinchPointers.size === 2) {
      isPanning = false;
      dragDistance = 100; // the eventual release must not click a cell
      const [a, b] = [...pinchPointers.values()];
      pinchRefDist = Math.hypot(a.x - b.x, a.y - b.y);
      e.preventDefault();
      return;
    }
    if (!isPannable) return;
    // Lock the board while a piece/cell is selected so a drag doesn't misfire.
    if (currentView().selectionActive?.()) return;
    isPanning = true;
    dragStartX = e.clientX;
    dragStartY = e.clientY;
    dragStartPanX = panOffsetX;
    dragStartPanY = panOffsetY;
    e.preventDefault();
  });

  let panFrameId: number | null = null;
  document.addEventListener('pointermove', (e) => {
    if (swipe && e.pointerId === swipe.id) {
      const dx = e.clientX - swipe.x, dy = e.clientY - swipe.y;
      dragDistance = Math.max(dragDistance, Math.abs(dx), Math.abs(dy));
      if (Math.hypot(dx, dy) < SWIPE) return;
      if (Math.abs(dx) > Math.abs(dy)) currentView().onSwipe?.(0, Math.sign(dx));
      else currentView().onSwipe?.(Math.sign(dy), 0);
      swipe.x = e.clientX;
      swipe.y = e.clientY;
      return;
    }
    const pt = pinchPointers.get(e.pointerId);
    if (pt) {
      pt.x = e.clientX;
      pt.y = e.clientY;
    }
    if (pinchPointers.size === 2 && pinchRefDist !== null) {
      const [a, b] = [...pinchPointers.values()];
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      if (dist > pinchRefDist * PINCH_STEP_RATIO || dist < pinchRefDist / PINCH_STEP_RATIO) {
        const rect = containerEl.getBoundingClientRect();
        zoomStep(
          dist > pinchRefDist ? 1 : -1,
          (a.x + b.x) / 2 - rect.left,
          (a.y + b.y) / 2 - rect.top,
        );
        pinchRefDist = dist;
      }
      return;
    }
    if (!isPanning) return;
    const dx = e.clientX - dragStartX;
    const dy = e.clientY - dragStartY;
    dragDistance = Math.max(dragDistance, Math.abs(dx), Math.abs(dy));
    panOffsetX = dragStartPanX + dx;
    panOffsetY = dragStartPanY + dy;
    if (dragDistance > DRAG_CLICK_THRESHOLD) suppressHoverSync = true;
    if (panFrameId === null) {
      panFrameId = requestAnimationFrame(() => {
        panFrameId = null;
        updateBoardPosition();
      });
    }
  });

  const endPan = (e: PointerEvent) => {
    if (swipe?.id === e.pointerId) {
      swipe = null;
      if (e.type === 'pointerup' && dragDistance <= DRAG_CLICK_THRESHOLD) currentView().onTouchTap?.();
    }
    pinchPointers.delete(e.pointerId);
    if (pinchPointers.size < 2) pinchRefDist = null;
    isPanning = false;
    suppressHoverSync = false;
  };
  document.addEventListener('pointerup', endPan);
  document.addEventListener('pointercancel', endPan);

  // A release at the end of a real drag must not count as a move: swallow the
  // click before it reaches the square/intersection underneath.
  containerEl.addEventListener('click', (e) => {
    if (dragDistance > DRAG_CLICK_THRESHOLD) {
      e.stopPropagation();
      e.preventDefault();
      dragDistance = 0;
      return;
    }
    if (!byTouch || !e.isTrusted || currentGame !== 'go' || cellPx() >= AIM_BELOW) return;
    const hit = [...cursorEls].find(([, els]) => els.some(el => el.contains(e.target as Node)));
    if (!hit || hit[0] === kbCursor?.join(',')) { clearKbCursor(); return; }
    e.stopPropagation();
    e.preventDefault();
    kbCursor = hit[0].split(',').map(Number) as [number, number];
    applyKbCursor();
    document.getElementById('status')!.textContent = 'Tap again to place';
  }, { capture: true });

  let lastWheel = 0;
  containerEl.addEventListener('wheel', (e) => {
    e.preventDefault();
    const now = performance.now();
    if (now - lastWheel < 120) return;
    lastWheel = now;
    const rect = containerEl.getBoundingClientRect();
    zoomStep(e.deltaY < 0 ? 1 : -1, e.clientX - rect.left, e.clientY - rect.top);
  }, { passive: false });

  let resizeTimer: number | null = null;
  let was = `${containerEl.clientWidth} ${containerEl.clientHeight}`;
  new ResizeObserver(() => {
    const now = `${containerEl.clientWidth} ${containerEl.clientHeight}`;
    if (now === was) return;
    was = now;
    if (resizeTimer !== null) window.clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(() => {
      if (isPhone() && !zoomChosen) {
        zoomIndex = DEFAULT_ZOOM_INDEX;
        applyCellVars();
        requestPanReset();
        if (!isGrid()) renderBoard();
        fitZoomToContainer();
      }
      renderBoard();
    }, 120);
  }).observe(containerEl);

  applyCellVars();
  updateZoomLabel();
}

export function startSliding(): void {
  if (isSliding) return;
  isSliding = true;

  function animate(): void {
    if (!isSliding) return;

    panOffsetX -= SLIDE_SPEED_X;
    panOffsetY -= SLIDE_SPEED_Y;
    updateBoardPosition();

    slideAnimationId = requestAnimationFrame(animate);
  }

  slideAnimationId = requestAnimationFrame(animate);
}

export function stopSliding(): void {
  isSliding = false;
  if (slideAnimationId !== null) {
    cancelAnimationFrame(slideAnimationId);
    slideAnimationId = null;
  }
}

// ==================== STATUS & INFO PANEL ====================
export function updateStatus(): void {
  historyOnStateChange();
  document.getElementById('status')!.textContent = currentView().status();
  const hud = document.getElementById('score-hud');
  if (hud) {
    const text = currentView().scoreHud?.() ?? null;
    hud.hidden = text === null;
    hud.textContent = text ?? '';
  }
}

export function updateModeDescription(): void {
  const descEl = document.getElementById('mode-description')!;
  const specEl = document.getElementById('mode-spec')!;
  const articleEl = document.getElementById('mode-article')!;
  const linksEl = document.getElementById('mode-links')!;

  const info = currentView().infoPanel(currentTopology);
  descEl.textContent = info.description;
  articleEl.textContent = info.article;
  specEl.innerHTML = info.spec
    .map(line => `<div class="spec-line">${line}</div>`)
    .join('');
  linksEl.innerHTML = info.links
    .map(link => `<div class="link-line"><a href="${link.url}" target="_blank" rel="noopener">${link.label}</a></div>`)
    .join('');
}
