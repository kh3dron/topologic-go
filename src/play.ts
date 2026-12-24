import './report';
import { currentBoardId, currentGame, currentTopology, setArena, setCurrentGame, setTopology } from './state';
import { TOPOLOGY_MAP } from './topology';
import { ARENA_MAP } from './engine/arenas';
import { viewFor } from './views';
import { GO_SIZE, setGoSize } from './go';
import { clickHex, hexBoard, hexCurrentTurn, hexGameOver } from './hexchess';
import { clickHyper, hyperBoard, hyperCurrentTurn, hyperGameOver, HYPER_CELL_COUNT } from './hyperchess';
import { snakeBodySet, snakeHeadKey, snakeFood, snakeScore, snakeStatus, steerSnake, tickSnake } from './snake';
import { armHistory, clearHistory, restoreSavedGame, undoMove } from './history';
import { readVariantParams, variantSearch } from './routes';
import {
  activateKbCursor, clearKbCursor, fitZoomToContainer, initPanControls, moveKbCursor, renderBoard,
  requestPanReset, resetZoom, setShowBoundaries, startSliding, stopSliding, updateModeDescription,
  updateStatus, zoomStep
} from './render';
import { mountVersionBadge } from './version';
import type { LiveSurface } from './surface/live';
import { initSound } from './sound';
import { isPhone, isTouch, PHONE } from './views/kit';

const onlineId = new URLSearchParams(window.location.search).get('online');

// Go board size for local games; the sidebar picker changes it and starts a
// new game (a placed board can't be resized in place).
let goBoardSize = GO_SIZE;

mountVersionBadge();
initSound();

// ==================== CONTROLS COMMON TO BOTH MODES ====================
document.getElementById('pass-btn')!.addEventListener('click', () => {
  viewFor(currentGame).pass?.();
  updateStatus();
  renderBoard();
});

document.getElementById('undo-btn')!.addEventListener('click', () => {
  if (undoMove()) {
    if (viewFor(currentGame).undoPast?.()) undoMove();
    updateStatus();
    renderBoard();
  }
});

document.getElementById('slide-board')!.addEventListener('change', (e) => {
  if ((e.target as HTMLInputElement).checked) startSliding();
  else stopSliding();
});

document.getElementById('show-boundaries')!.addEventListener('change', (e) => {
  setShowBoundaries((e.target as HTMLInputElement).checked);
});

// ==================== 3D SURFACE DOCK ====================
// Every game gets a live, playable 3D view of its board. Three.js loads only
// when the dock is first shown. The on/off choice persists.
const SURFACE_PREF = 'topologic.surface3d';
const surfaceDock = document.getElementById('surface-dock')!;
const surfaceToggle = document.getElementById('show-surface') as HTMLInputElement;
let liveSurface: LiveSurface | null = null;
let liveLoading = false;

function surfacePref(): boolean {
  try {
    const v = localStorage.getItem(SURFACE_PREF);
    if (v !== null) return v === '1';
  } catch { /* storage blocked: fall through to the default */ }
  return window.innerWidth > 900;
}

function setSurfacePref(on: boolean): void {
  try { localStorage.setItem(SURFACE_PREF, on ? '1' : '0'); } catch { /* ignore */ }
}

function syncSurfaceDock(): void {
  // the arcade boards that are not quotients are already drawn as they are
  const room = viewFor(currentGame).dock?.();
  const flat = !ARENA_MAP.has(currentBoardId) && room !== 'none';
  surfaceDock.classList.toggle('small', room === 'small');
  document.getElementById('surface-control')!.classList.toggle('visible', flat);
  surfaceDock.hidden = !surfaceToggle.checked || !flat;
  if (surfaceDock.hidden) return;
  if (liveSurface) { liveSurface.refresh(); return; }
  if (liveLoading) return;
  liveLoading = true;
  import('./surface/live').then(({ mountLiveSurface }) => {
    liveSurface = mountLiveSurface(
      document.getElementById('surface-live') as HTMLCanvasElement,
      document.getElementById('surface-name')!,
      document.getElementById('surface-views')!,
    );
  }).catch(() => {
    surfaceDock.hidden = true;
    document.getElementById('surface-control')!.classList.remove('visible');
  });
}

surfaceToggle.checked = surfacePref();
surfaceToggle.addEventListener('change', () => {
  setSurfacePref(surfaceToggle.checked);
  syncSurfaceDock();
});
const surfaceExpand = document.getElementById('surface-expand')!;
surfaceExpand.addEventListener('click', () => {
  const big = surfaceDock.classList.toggle('expanded');
  surfaceExpand.textContent = big ? 'Shrink' : 'Expand';
  surfaceExpand.setAttribute('aria-pressed', String(big));
});
document.getElementById('surface-close')!.addEventListener('click', () => {
  surfaceToggle.checked = false;
  setSurfacePref(false);
  syncSurfaceDock();
});

// ==================== PHONE SHEETS ====================
// Settings and rules open over the board; real-time games hold still meanwhile.
const sheetButtons = [...document.querySelectorAll<HTMLButtonElement>('.sheet-btn')];
function setSheet(name: string | null): void {
  if (name) document.body.dataset.sheet = name;
  else delete document.body.dataset.sheet;
  for (const b of sheetButtons) b.setAttribute('aria-expanded', String(b.dataset.sheet === name));
}
for (const b of sheetButtons) {
  b.addEventListener('click', () => { setSheet(document.body.dataset.sheet === b.dataset.sheet ? null : b.dataset.sheet!); b.blur(); });
}
document.getElementById('sheet-backdrop')!.addEventListener('click', () => setSheet(null));
window.addEventListener('keydown', e => { if (e.key === 'Escape') setSheet(null); });
window.matchMedia(PHONE).addEventListener('change', () => setSheet(null));

const toolBtn = document.getElementById('tool-btn')!;
function syncTool(): void {
  const tool = viewFor(currentGame).tool;
  toolBtn.classList.toggle('visible', !!tool && isTouch());
  if (!tool) return;
  toolBtn.textContent = `Tap: ${tool.labels[Number(tool.on())].toLowerCase()}`;
  toolBtn.setAttribute('aria-pressed', String(tool.on()));
}
toolBtn.addEventListener('click', () => { viewFor(currentGame).tool?.toggle(); syncTool(); });

document.getElementById('zoom-in')!.addEventListener('click', () => zoomStep(1));
document.getElementById('zoom-out')!.addEventListener('click', () => zoomStep(-1));
document.getElementById('zoom-level')!.addEventListener('click', resetZoom);

// Keyboard board cursor (both modes; online move gating lives in the
// wrappers). Skipped while a control has focus so buttons and links keep
// their native Enter/Space behaviour.
window.addEventListener('keydown', (e) => {
  if (!viewFor(currentGame).keyboardCursor) return;
  const focused = document.activeElement;
  if (
    focused instanceof HTMLElement &&
    ['INPUT', 'SELECT', 'TEXTAREA', 'BUTTON', 'A'].includes(focused.tagName)
  ) return;
  switch (e.key) {
    case 'ArrowUp': moveKbCursor(-1, 0); break;
    case 'ArrowDown': moveKbCursor(1, 0); break;
    case 'ArrowLeft': moveKbCursor(0, -1); break;
    case 'ArrowRight': moveKbCursor(0, 1); break;
    case 'Enter':
    case ' ': activateKbCursor(); break;
    case 'Escape': clearKbCursor(); break;
    default: return;
  }
  e.preventDefault();
});

// Debug hook for automated browser tests (both modes).
(window as unknown as Record<string, unknown>).__topo = {
  project: (r: number, c: number, size: number) => currentTopology.project(r, c, size),
};

if (onlineId) {
  bootOnline(onlineId);
} else {
  bootOffline();
}

// ==================== ONLINE MODE ====================
async function bootOnline(id: string): Promise<void> {
  // Hide the offline chrome: game/topology are fixed by the game row. The
  // view-only toggles (boundaries, animate) stay - syncViewControls() shows
  // them once the game row has set game + topology.
  document.getElementById('reset')!.style.display = 'none';
  document.getElementById('undo-btn')!.style.display = 'none';

  initPanControls();

  try {
    // Lazy-loaded so the Supabase SDK never enters the offline play bundle.
    const { enterOnlineGame } = await import('./net/online');
    const handle = await enterOnlineGame(id);
    const view = viewFor(handle.game.variant);
    document.getElementById('game-title')!.textContent = view.name;
    // Pass-button visibility is owned by online.ts (the seat can be claimed
    // from the banner after load).
    syncViewControls();
    if (view.family === 'custom') renderBoard();
    fitZoomToContainer();
    requestPanReset();
    renderBoard();
    updateModeDescription();
  } catch (err) {
    const status = document.getElementById('status')!;
    status.textContent = err instanceof Error ? err.message : String(err);
    const banner = document.createElement('div');
    banner.id = 'online-banner';
    banner.className = 'online-banner error';
    banner.innerHTML = 'Could not load this game. <a href="./index.html">Back to catalog</a>.';
    document.getElementById('game-area')!.prepend(banner);
  }
}

// ==================== OFFLINE MODE (local hotseat) ====================
function bootOffline(): void {
  const params = readVariantParams();
  setCurrentGame(params.game);
  if (TOPOLOGY_MAP.has(params.topoId)) setTopology(params.topoId);
  else if (ARENA_MAP.get(params.topoId)?.games.includes(params.game)) setArena(params.topoId);
  if (params.size) {
    goBoardSize = params.size;
    setGoSize(goBoardSize);
  }

  document.getElementById('reset')!.addEventListener('click', e => {
    (e.currentTarget as HTMLElement).blur();      // Space belongs to the game again
    init();
  });

  for (const btn of document.querySelectorAll<HTMLButtonElement>('.size-btn')) {
    btn.addEventListener('click', () => {
      const size = Number(btn.dataset.size);
      if (size === goBoardSize) return;
      goBoardSize = size;
      setGoSize(size);
      syncSizeButtons();
      updateUrl();
      armHistory(playStateKey());
      init();
    });
  }

  syncChrome();
  initPanControls();
  fitZoomToContainer();
  updateModeDescription();
  updateUrl();
  armHistory(playStateKey());
  if (restoreSavedGame()) {
    requestPanReset();
    updateStatus();
    renderBoard();
  } else {
    init();
  }
  if (isPhone() && viewFor(currentGame).family === 'custom') { fitZoomToContainer(); requestPanReset(); renderBoard(); }

  // Hex chess debug hook: drive moves and read state from headless tests.
  (window as unknown as Record<string, unknown>).__hex = {
    click: (q: number, r: number) => clickHex(q, r),
    board: () => Object.fromEntries(hexBoard),
    turn: () => hexCurrentTurn,
    over: () => hexGameOver,
  };

  // Hyperbolic chess debug hook: cells are engine ids (the canvas has no DOM cells).
  (window as unknown as Record<string, unknown>).__hyper = {
    click: (cell: number) => clickHyper(cell),
    board: () => Object.fromEntries(hyperBoard),
    turn: () => hyperCurrentTurn,
    over: () => hyperGameOver,
    cellCount: () => HYPER_CELL_COUNT,
  };

  // Snake debug hook: read state and drive the sim deterministically in tests.
  (window as unknown as Record<string, unknown>).__snake = {
    status: () => snakeStatus,
    score: () => snakeScore,
    head: () => snakeHeadKey,
    body: () => [...snakeBodySet],
    food: () => snakeFood,
    steer: (dr: number, dc: number) => steerSnake([dr, dc]),
    tick: () => tickSnake(),
  };
}

function init(): void {
  clearHistory();
  viewFor(currentGame).reset();
  setSheet(null);
  syncTool();
  requestPanReset();
  updateStatus();
  renderBoard();
}

// Reflect currentGame + currentTopology in all the sidebar chrome: active
// buttons, title, control visibility. Runs at boot and after every switch, so
// deep-linked variants (?g=&t=) land with the right UI selected.
function syncChrome(): void {
  const view = viewFor(currentGame);

  document.getElementById('game-title')!.textContent = view.name;
  document.getElementById('pass-btn')!.classList.toggle('visible', view.showsPassButton);
  document.getElementById('undo-btn')!.classList.toggle('visible', view.saveState !== undefined);
  document.getElementById('size-control')!.classList.toggle('visible', currentGame === 'go');
  syncSizeButtons();
  buildChoices();

  syncViewControls();
}

// The game's own settings (rivals, mines, opponent).
function buildChoices(): void {
  const el = document.getElementById('choices')!;
  el.replaceChildren(...(viewFor(currentGame).choices ?? []).map(c => {
    const group = document.createElement('div');
    group.className = 'choice';
    group.setAttribute('role', 'group');
    group.setAttribute('aria-label', c.label);
    const label = document.createElement('span');
    label.className = 'size-label';
    label.textContent = c.label;
    const buttons = c.options.map(o => {
      const b = document.createElement('button');
      b.className = 'choice-btn';
      b.textContent = o.label;
      b.addEventListener('click', () => { c.set(o.id); mark(); b.blur(); init(); syncSurfaceDock(); });
      return { o, b };
    });
    const mark = () => { for (const { o, b } of buttons) { b.classList.toggle('active', o.id === c.value()); b.setAttribute('aria-pressed', String(o.id === c.value())); } };
    mark();
    group.append(label, ...buttons.map(x => x.b));
    return group;
  }));
}

function syncSizeButtons(): void {
  for (const btn of document.querySelectorAll<HTMLButtonElement>('.size-btn')) {
    btn.classList.toggle('active', Number(btn.dataset.size) === goBoardSize);
  }
}

// The boundaries toggle applies to every topology game (walls show on classic
// too); the slide animation only makes sense on tessellated topologies.
function syncViewControls(): void {
  const view = viewFor(currentGame);
  document.body.classList.toggle('action-game', view.action === true);
  const topo = view.usesTopology && view.family === 'square-grid';
  const tess = topo && currentTopology.tessellated;
  const slideControl = document.getElementById('slide-control')!;
  const slideCheckbox = document.getElementById('slide-board') as HTMLInputElement;
  document.getElementById('boundary-control')!.classList.toggle('visible', topo);
  slideControl.classList.toggle('visible', tess);
  if (!tess) {
    slideCheckbox.checked = false;
    stopSliding();
  }
  syncSurfaceDock();
}

function updateUrl(): void {
  const size = currentGame === 'go' && goBoardSize !== GO_SIZE ? goBoardSize : null;
  history.replaceState(null, '', variantSearch(currentGame, currentBoardId, size));
}

// localStorage key for the current offline variant's saved game.
function playStateKey(): string {
  const parts = ['topologic', 'save', currentGame];
  if (viewFor(currentGame).usesTopology) parts.push(currentTopology.id);
  if (currentGame === 'go') parts.push(String(goBoardSize));
  return parts.join('.');
}

