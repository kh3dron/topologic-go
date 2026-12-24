// Client-side view adapters: the DOM/render counterpart to the pure engine's
// GameModule. One GameView per game encapsulates everything the render shell
// needs that is game-specific (sizing, cell/board DOM, status text, info-panel
// copy), so render.ts / play.ts dispatch through viewFor(id) instead of
// currentGame === '...' branches. Views may touch the DOM and read the stateful
// engine wrappers (chess.ts / go.ts / hexchess.ts); they never import render.ts
// (render -> views -> wrappers stays one-directional).

import { Topology } from '../topology';
import { Color } from '../engine/core';

export interface Extent {
  w: number;
  h: number;
}

// Online integration handed to a game wrapper. When engaged, the wrapper only
// applies moves for `lockColor` on its turn (null = spectator, no moves) and
// calls `onCommit` with the engine-format move it just applied (for submission).
export interface OnlineOpts {
  engaged: boolean;
  lockColor: Color | null;
  onCommit: (move: unknown) => void;
}

export interface CellOpts {
  light: boolean; // square parity, used by grid games with coloured cells
  walls: { top: boolean; bottom: boolean; left: boolean; right: boolean }; // off-board neighbours
}

// Hooks render.ts passes into view methods so views can trigger a re-render /
// status refresh and read live shell state without importing render.ts.
export interface RenderDeps {
  rerender(): void;
  refreshStatus(): void;
  tessellated(): boolean;      // current topology tiles the plane (square-grid only)
  hoverSuppressed(): boolean;  // a drag is in progress; skip hover sync
}

export interface InfoPanel {
  description: string;
  article: string;
  spec: string[];
  links: { label: string; url: string }[];
}

export interface GameView {
  id: string;
  name: string;       // full title (info panel / page)
  shortName: string;  // compact label (game selector button)
  // 'square-grid' games render through the shared tessellated CSS-grid path and
  // use the topology overlay + pan; 'custom' games render themselves (hex SVG).
  family: 'square-grid' | 'custom';
  usesTopology: boolean;
  showsPassButton: boolean;
  // Turn-based square-grid games opt into the shared keyboard cursor
  // (render.ts): arrows move, Enter/Space activates, Escape hides.
  keyboardCursor?: boolean;
  cellBase: number;   // base cell px (pre-zoom)
  size(): number;     // current board size for square-grid (Go's is configurable); 0 for custom

  reset(): void;
  status(): string;
  // Pass-move handler for games with showsPassButton; the shell's pass button
  // dispatches through this instead of importing a specific game wrapper.
  pass?(): void;
  // Text for the prominent score readout in the top bar (live-score games like
  // snake); undefined/null hides it.
  scoreHud?(): string | null;
  infoPanel(topo: Topology): InfoPanel;

  // Settings shown in the sidebar for local games; changing one starts a new game.
  choices?: { label: string; options: { id: string; label: string }[]; value(): string; set(id: string): void }[];

  // Room for the 3D dock beside a game that needs the whole screen.
  dock?(): 'small' | 'none';

  // Real-time game: two fingers are two thumbs, not a pinch.
  action?: boolean;

  // Touch steering for square-grid games: a swipe as a plane direction, and a tap.
  onSwipe?(dr: number, dc: number): void;
  onTouchTap?(): void;

  // What a tap does, for games with a second action that a mouse has a button for.
  tool?: { labels: [string, string]; on(): boolean; toggle(): void };

  // Plays a cell picked on the 3D board, for games that draw their own canvas.
  clickCell?(cell: number): void;

  // Undo steps past positions that are nobody's turn to act on.
  undoPast?(): boolean;

  // Online play: load the server's authoritative state, and engage/disengage
  // move gating + commit reporting.
  loadState(serialized: unknown): void;
  setOnline(opts: OnlineOpts): void;

  // Serialize the current local state (undo history + localStorage
  // persistence, src/history.ts). Games without it (snake) get neither.
  saveState?(): unknown;

  // True when a piece/cell is selected, so the shell locks board panning.
  selectionActive?(): boolean;

  // square-grid hooks
  prepareRender?(): void;                                                   // reset per-render caches
  createCell?(row: number, col: number, opts: CellOpts, deps: RenderDeps): HTMLElement;
  // In-place resync of a cell made by createCell, for the fast render path
  // (render.ts reuses the grid DOM when its geometry is unchanged). Updates
  // classes/content only - listeners survive with the element - and must redo
  // any per-render cache registration createCell does (prepareRender cleared
  // those caches). Games without it always get the full rebuild.
  updateCell?(el: HTMLElement, row: number, col: number, opts: CellOpts): void;

  // custom-render hook; returns the on-screen extent so pan/centering works
  renderCustom?(boardEl: HTMLElement, cellPx: number, deps: RenderDeps): Extent;
}

export const isTouch = (): boolean => window.matchMedia('(pointer: coarse)').matches;
// The phone layout of the play page; the same query as in style.css.
export const PHONE = '(max-width: 720px), (max-width: 960px) and (max-height: 500px)';
export const isPhone = (): boolean => window.matchMedia(PHONE).matches;
export const sheetOpen = (): boolean => document.body.dataset.sheet !== undefined;

export function capitalize(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}
