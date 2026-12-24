import './report';
import { GameType } from './state';
import { TOPOLOGIES, Topology } from './topology';
import { GAMES, usesTopology } from './engine';
import { Arena, ARENAS, ARENA_MAP } from './engine/arenas';
import { variantHref, variantSearch, PlayMode } from './routes';
import { createPreview } from './preview';
import { planSurface } from './surface/plan';
import { HAT_RING } from './cellshapes';
import { polygonSvg } from './surface/polygon';
import type { Stage, StageBoard, View } from './surface/stage';
import { mountVersionBadge } from './version';

mountVersionBadge();

// The blackboard: pick a board from the list, watch it unroll into its tiling
// and fold onto its surface, pick a game, play. Everything derives from the
// registries, so a new topology or game appears here automatically.

interface GameOption { id: GameType; name: string; t?: string; }    // t: board id, where it differs from the entry's

// One selectable board. Topology boards share the chess/go/snake lineup; the hex
// family (no project()) is its own board with a single game.
interface Entry {
  id: string;              // topology id, or game id for non-topology boards
  name: string;
  group: string;
  topo: Topology | null;
  games: GameOption[];
  topoId: string;          // value handed to variantHref / variantSearch
  surface: string;
  spec: string[];
  search: string;
  notation: string;        // what the board is, in symbols
  arena?: Arena;
  preview?: 'hex' | 'hyper' | 'penta' | 'hextorus' | 'hat'; // static preview drawing; undefined = #TODO placeholder
}

const topoGames: GameOption[] = [...GAMES.values()]
  .filter(m => usesTopology(m.id))
  .map(m => ({ id: m.id as GameType, name: m.name }));
const otherGames = [...GAMES.values()].filter(m => !usesTopology(m.id));

function tessDim(t: Topology): number {
  return (t.periodX != null ? 1 : 0) + (t.periodY != null ? 1 : 0);
}

const DIM_GROUP: Record<number, string> = {
  0: 'Bounded',
  1: 'Tile a strip',
  2: 'Tile the plane',
};

function notation(t: Topology): string {
  const f = t.formal;
  if (f.group === '-') return f.surface;
  return [`E\u00b2 / ${f.group}`, `orbifold ${f.orbifold}`, f.surface, f.orientable ? null : 'non-orientable'].filter(Boolean).join('  \u00b7  ');
}

const entries: Entry[] = [];
for (const dim of [0, 1, 2]) {
  for (const topo of TOPOLOGIES.filter(t => tessDim(t) === dim)) {
    entries.push({
      id: topo.id,
      name: topo.name,
      group: DIM_GROUP[dim],
      topo,
      games: topoGames,
      topoId: topo.id,
      surface: topo.formal.surface,
      spec: topo.spec,
      search: `${topo.name} ${topo.formal.surface} ${topo.formal.group}`.toLowerCase(),
      notation: notation(topo),
    });
  }
}
// Boards outside the topology family (hex, hyperbolic) describe their own card
// via the module's catalog metadata. Games sharing a board name (hyperchess +
// hypergo on the {4,6} patch) merge into ONE board entry with a game choice,
// mirroring how each topology entry carries every square-grid game.
const boardEntries = new Map<string, Entry>();
for (const m of otherGames) {
  const board = m.catalog?.board ?? m.name;
  const existing = boardEntries.get(board);
  if (existing) {
    existing.games.push({ id: m.id as GameType, name: m.name });
    existing.search += ` ${m.name.toLowerCase()}`;
    continue;
  }
  const entry: Entry = {
    id: m.id,
    name: board,
    group: m.catalog?.group ?? 'Other boards',
    topo: null,
    games: [{ id: m.id as GameType, name: m.name }],
    topoId: m.id,
    surface: m.catalog?.surface ?? '',
    spec: m.catalog?.spec ?? [],
    search: `${board} ${m.name}`.toLowerCase(),
    notation: m.catalog?.surface ?? '',
    preview: m.catalog?.preview,
  };
  boardEntries.set(board, entry);
  entries.push(entry);
}

// Boards for the arcade games: some are boards listed above, others are new.
const arenaEntries = new Map<string, Entry>();
for (const a of ARENAS) {
  const games = a.games.map((id): GameOption => ({ id: id as GameType, name: GAMES.get(id)!.name, t: a.id }));
  const host = entries.find(e => e.games.some(g => g.id === a.joins));
  if (host) { host.games.unshift(...games); arenaEntries.set(a.id, host); continue; }
  const entry: Entry = {
    id: a.id, name: a.name, group: 'Solids', topo: null, games, topoId: a.id, surface: a.surface, spec: a.spec,
    search: `${a.name} ${a.surface} solid`.toLowerCase(), notation: a.surface, arena: a,
  };
  entries.splice(entries.findIndex(e => e.group === DIM_GROUP[1]), 0, entry);
  arenaEntries.set(a.id, entry);
}
for (const e of entries) e.search += ` ${e.games.map(g => g.name.toLowerCase()).join(' ')}`;

const PITCH: Partial<Record<GameType, string>> = {
  tron: 'You leave a wall behind you. So does everyone else. Last one riding wins.',
  rocks: 'Shoot the rocks. Your shots come back round, and so do you.',
  mines: 'Clear the board without digging up a mine. The neighbours are not where you expect.',
  five: 'Five stones in a row, straight through the seams.',
};
const HOW: Partial<Record<GameType, string>> = {
  tron: 'Against 1 or 3 computer riders, or 2 players on one keyboard or phone.', rocks: 'Single-player. Arrow keys and space, or drag on a touch screen.',
  mines: 'Single-player, against the clock.', five: 'Against the computer, 2 players here, or online.',
  snake: 'Single-player. Arrow keys, WASD or swipes.',
};

const entryById = new Map([...entries.map((e): [string, Entry] => [e.id, e]), ...arenaEntries]);
// Deep links address non-topology boards by game id (?g=hypergo); alias every
// game on a merged board entry to that entry.
for (const e of entries) {
  for (const g of e.games) {
    if (!entryById.has(g.id)) entryById.set(g.id, e);
  }
}

// ==================== ELEMENTS ====================
const listEl = document.getElementById('topo-list')!;
const searchInput = document.getElementById('catalog-search') as HTMLInputElement;
const emptyEl = document.getElementById('catalog-empty')!;
const nameEl = document.getElementById('detail-name')!;
const surfaceEl = document.getElementById('detail-surface')!;
const specEl = document.getElementById('detail-spec')!;
const gameOptionsEl = document.getElementById('game-options')!;
const verdictEl = document.getElementById('verdict-note')!;
const playBtn = document.getElementById('play-btn') as HTMLAnchorElement;
const modeNote = document.getElementById('mode-note')!;
const descEl = document.getElementById('detail-desc')!;
const stageEl = document.getElementById('stage')!;
const surfaceCanvas = document.getElementById('surface-canvas') as HTMLCanvasElement;
const viewPlay = document.getElementById('view-play') as HTMLButtonElement;
const viewDescEl = document.getElementById('view-desc')!;
const viewBar = document.getElementById('view-bar')!;
const viewStops = document.getElementById('view-toggle')!;
const scrub = document.getElementById('view-scrub') as HTMLInputElement;
const insideBtn = document.getElementById('view-inside') as HTMLButtonElement;
const polygonEl = document.getElementById('detail-polygon')!;
const blackboard = document.getElementById('blackboard')!;
const preview = createPreview(document.getElementById('preview-canvas') as HTMLCanvasElement);

// ==================== STATE ====================
let selectedId = 'mobius';
let selectedGame: GameType = 'tron';
let mode: PlayMode = 'playground';
// Directed-challenge opponent (profile id), carried opaquely from the players
// page into the lobby via the launch link.
let opponent: string | null = null;

let stage: Stage | null = null;
let surfaceKit: typeof import('./surface/boards') | null = null;
let demoKit: typeof import('./surface/demos') | null = null;
let stageFailed = false;

// one column: the list is below the stage
const narrow = window.matchMedia('(max-width: 640px)');
const itemEls = new Map<string, HTMLButtonElement>();
const groupEls = new Map<string, HTMLElement>();
const collapsedState = new Map<string, boolean>();

// entries arrive already grouped; keep that order for the accordion.
const groupOrder: string[] = [];
const groupEntries = new Map<string, Entry[]>();
for (const e of entries) {
  if (!groupEntries.has(e.group)) { groupEntries.set(e.group, []); groupOrder.push(e.group); }
  groupEntries.get(e.group)!.push(e);
}

// ==================== LIST (two-tier accordion) ====================
function buildList(): void {
  for (const group of groupOrder) {
    const groupEl = document.createElement('div');
    groupEl.className = 'topo-group';
    collapsedState.set(group, narrow.matches);

    const header = document.createElement('button');
    header.className = 'topo-group-header';
    header.setAttribute('aria-expanded', 'true');
    header.innerHTML =
      '<span class="topo-group-caret" aria-hidden="true">&#9656;</span>' +
      `<span class="topo-group-name">${group}</span>` +
      `<span class="topo-group-count">${groupEntries.get(group)!.length}</span>`;
    header.addEventListener('click', () => toggleGroup(group));
    groupEl.appendChild(header);

    const itemsEl = document.createElement('div');
    itemsEl.className = 'topo-group-items';
    for (const e of groupEntries.get(group)!) {
      const item = document.createElement('button');
      item.className = 'topo-item';
      item.dataset.id = e.id;
      item.innerHTML =
        `<span class="topo-thumb" aria-hidden="true">${glyph(e, false)}</span>` +
        `<span class="topo-item-name">${e.name}</span>`;
      item.addEventListener('click', () => {
        select(e.id);
        if (narrow.matches) window.scrollTo({ top: 0, behavior: 'smooth' });
      });
      itemsEl.appendChild(item);
      itemEls.set(e.id, item);
    }
    groupEl.appendChild(itemsEl);

    listEl.appendChild(groupEl);
    groupEls.set(group, groupEl);
  }
}

function setCollapsed(group: string, collapsed: boolean): void {
  const el = groupEls.get(group)!;
  el.classList.toggle('collapsed', collapsed);
  el.querySelector('.topo-group-header')!.setAttribute('aria-expanded', String(!collapsed));
}

function toggleGroup(group: string): void {
  collapsedState.set(group, !collapsedState.get(group));
  refreshList();
}

// ==================== SELECTION ====================
function select(id: string): void {
  const entry = entryById.get(id);
  if (!entry) return;
  id = selectedId = entry.id;
  if (!entry.games.some(g => g.id === selectedGame)) selectedGame = entry.games[0].id;

  // Always reveal the group holding the active board.
  collapsedState.set(entry.group, false);
  setCollapsed(entry.group, false);

  for (const [eid, el] of itemEls) el.classList.toggle('active', eid === id);

  nameEl.textContent = entry.name;
  surfaceEl.textContent = entry.notation;
  polygonEl.innerHTML = glyph(entry, true);
  preview.setBoard(entry.topo, entry.preview);

  buildGameOptions(entry);
  updateLaunch();
  refreshStage();
}

function buildGameOptions(entry: Entry): void {
  gameOptionsEl.innerHTML = '';
  for (const g of entry.games) {
    const btn = document.createElement('button');
    btn.className = 'game-btn';
    btn.textContent = g.name;
    btn.classList.toggle('active', g.id === selectedGame);
    btn.addEventListener('click', () => {
      selectedGame = g.id;
      for (const el of gameOptionsEl.querySelectorAll('.game-btn')) el.classList.remove('active');
      btn.classList.add('active');
      updateLaunch();
      refreshStage();
    });
    gameOptionsEl.appendChild(btn);
  }
}

function updateLaunch(): void {
  const entry = entryById.get(selectedId)!;
  const gameName = entry.games.find(g => g.id === selectedGame)?.name ?? 'game';
  const solo = GAMES.get(selectedGame)?.soloOnly ?? false;
  const withOpponent = opponent && mode === 'challenge' && !solo;
  const option = entry.games.find(g => g.id === selectedGame);
  playBtn.href = variantHref(mode, selectedGame, option?.t ?? entry.topoId)
    + (withOpponent ? `&opponent=${opponent}` : '');
  const on = document.createElement('span');
  on.className = 'play-board';
  on.textContent = entry.name;
  playBtn.replaceChildren(`Play ${gameName}`, on);

  const spec = entry.topo?.spec ?? (option?.t ? ARENA_MAP.get(option.t)!.spec : undefined) ?? GAMES.get(selectedGame)?.catalog?.spec ?? [];
  specEl.innerHTML = spec.map(s => `<span class="spec-line">${sentence(s).replace(/<->/g, '\u2194')}</span>`).join('');
  descEl.textContent = describe(entry);

  verdictEl.textContent = HOW[selectedGame] ?? '';
  document.getElementById('mode-toggle')!.hidden = solo;
  modeNote.textContent = solo ? '' : mode === 'challenge'
    ? 'Open a game and share the link, or challenge a friend.'
    : 'Both sides on one device.';

  history.replaceState(null, '', variantSearch(selectedGame, option?.t ?? entry.topoId)
    + (opponent ? `&opponent=${opponent}` : ''));
}

// ==================== 3D STAGE ====================
// One continuous picture per board (src/surface/stage.ts): the board spreads
// into its tiling and the tiling winds up onto the surface. The scrubber is the
// position along that motion; the stops are places to rest. Three.js loads
// lazily, so the picker works before the WebGL bundle arrives; the flat
// particle preview is the fallback without WebGL.
function describe(entry: Entry): string {
  if (PITCH[selectedGame]) return PITCH[selectedGame]!;
  if (!entry.topo) return '';
  const t = entry.topo;
  if (selectedGame === 'go') return t.goDesc;
  if (selectedGame === 'snake') return t.snakeDesc;
  return t.chessDesc;
}

function sentence(s: string): string {
  const t = s.toLowerCase().replace("glinski's", "Glinski's");
  return t[0].toUpperCase() + t.slice(1);
}

const ngon = (n: number, r: number, turn: number) => Array.from({ length: n }, (_, i) => {
  const a = (i / n) * Math.PI * 2 + turn;
  return `${(50 + r * Math.cos(a)).toFixed(1)} ${(50 + r * Math.sin(a)).toFixed(1)}`;
}).join('L');

const SOLID_GLYPH: Record<string, string> = {
  cube: 'M50 10L85 30V70L50 90L15 70V30ZM15 30L50 50L85 30M50 50V90',
  twoholes: 'M8 28H92V72H8ZM22 40H42V60H22ZM58 40H78V60H58Z',
  knot: 'M38 62C10 60 8 22 34 20C58 18 66 44 60 60M70 58C80 82 44 96 30 78C22 68 28 54 38 46M52 36C62 28 90 30 90 52C90 70 64 72 48 64',
};

function glyph(e: Entry, arrows: boolean): string {
  if (e.topo) return polygonSvg(planSurface(e.topo), arrows);
  if (e.preview === 'hextorus') return polygonSvg(planSurface(TOPOLOGIES.find(t => t.id === 'torus')!), arrows).replace('class="polygon"', 'class="polygon sheared"');
  const open = '<svg class="polygon" viewBox="0 0 100 100" fill="none" stroke="#f1ecdd" stroke-width="4" stroke-linejoin="round" aria-hidden="true">';
  if (e.arena) return `${open}<path d="${SOLID_GLYPH[e.arena.id]}"/></svg>`;
  if (e.preview === 'hex') return `${open}<path d="M${ngon(6, 40, 0)}Z"/></svg>`;
  if (e.preview === 'hat') return `${open}<path d="M${HAT_RING.map(([x, y]) => `${(15 + (x + 1.5) * 11.5).toFixed(1)} ${(26 + (y + 1.8) * 11.5).toFixed(1)}`).join('L')}Z"/></svg>`;
  return `${open}<circle cx="50" cy="50" r="40"/><path d="M${ngon(e.preview === 'penta' ? 5 : 4, 20, e.preview === 'penta' ? -Math.PI / 2 : Math.PI / 4)}Z"/></svg>`;
}

const stageBoardFor = (entry: Entry): StageBoard | null => {
  if (!surfaceKit || !demoKit) return null;
  const option = entry.games.find(g => g.id === selectedGame);
  return PITCH[selectedGame] ? demoKit.arcadeDemo(selectedGame, entry.topo, option?.t ?? entry.topoId) : surfaceKit.catalogBoard(selectedGame, entry.topo);
};

let shown: StageBoard | null = null;

function viewText(v: View, board: StageBoard | null): string {
  if (!board) return '';
  if (board.kind === 'skin') return board.about;
  if (stage?.inside()) {
    return board.kind === 'quotient'
      ? stage.stops().length > 1
        ? 'Standing on the board. There is one board and one of each piece; everything further off is the same board seen again.'
        : 'Standing on the board. The walls are real: there is nothing past them.'
      : board.geometry.hyperbolic
        ? 'Standing on the hyperbolic plane. Parallel lines spread apart, so the horizon is a circle and holds more cells than a flat floor could.'
        : 'Standing on the board.';
  }
  if (board.kind === 'cells') {
    if (v === 'poincare') return 'The whole hyperbolic plane drawn in a disk. All cells are the same size; the rim is infinitely far away.';
    if (v === 'klein') return 'The same board projected from a different point. Straight lines now look straight, and angles are wrong instead.';
    if (v === 'hyperboloid') return 'The sheet both disks are pictures of. Its edge is only where the drawing stops.';
    if (board.about) return board.about;
    return 'No edges are glued. The rim is a wall, so there is no tiling to unroll and nothing to fold.';
  }
  const kinds = Object.values(board.plan.edges).map(e => e.kind);
  const glued = kinds.some(k => k !== 'wall' && k !== 'mirror');
  if (v === 'board') {
    return stage && stage.stops().length === 1
      ? 'Four walls. Nothing is glued, so there is no tiling to unroll and nothing to fold.'
      : 'One board. Edges of the same colour are the same line.';
  }
  if (v === 'tiling') return 'The same board, drawn everywhere its edges lead. Follow one piece: it moves in every copy at once.';
  if (!glued) return 'Every copy folds back along its mirror and lies on the board.';
  const name = board.plan.name.replace(/^(Torus|Cylinder|Pillowcase|Folded strip|Triangular pillow)/, m => m.toLowerCase());
  const article = name.startsWith("Boy's") ? '' : 'a ';
  const crossing = board.plan.kind === 'klein' || board.plan.kind === 'projective'
    ? ' It passes through itself only because the picture is three-dimensional; the board does not.' : '';
  return `The copies wound up until all of them lie on one board: ${article}${name}.${crossing}`;
}

function syncViewUi(): void {
  if (!stage) return;
  const v = stage.view(), inside = stage.inside();
  for (const btn of viewStops.querySelectorAll<HTMLButtonElement>('.seg-btn')) {
    btn.classList.toggle('active', btn.dataset.view === v);
  }
  insideBtn.setAttribute('aria-pressed', String(inside));
  insideBtn.textContent = inside ? 'Step back out' : 'Stand on the board';
  if (blackboard.classList.toggle('is-inside', inside) !== wasInside) { wasInside = inside; fitStage(); }
  viewDescEl.textContent = viewText(v, shown);
}
let wasInside = false;

function syncScrub(pos: number): void {
  scrub.value = String(pos);
  scrub.style.setProperty('--at', `${(pos / Math.max(1, Number(scrub.max))) * 100}%`);
}

// The canvas fills the board; frame the model in the part the columns leave free.
const wide = window.matchMedia('(min-width: 1080px)');
function fitStage(): void {
  if (!stage) return;
  if (!wide.matches || wasInside) { stage.setInsets(0, 0, 0, 0); return; }
  const box = stageEl.getBoundingClientRect();
  const rect = (sel: string) => blackboard.querySelector(sel)!.getBoundingClientRect();
  stage.setInsets(
    rect('.picker-list').right - box.left, box.right - rect('.picker-start').left,
    rect('.detail-head').bottom - box.top, box.bottom - rect('.view-bar').top,
  );
}

function refreshStage(): void {
  const entry = entryById.get(selectedId)!;
  shown = stageFailed || !stage ? null : stageBoardFor(entry);
  stageEl.classList.toggle('is-3d', shown !== null);
  viewBar.hidden = shown === null;
  if (!shown || !stage) return;
  stage.setBoard(shown);
  const stops = stage.stops();
  viewStops.replaceChildren(...stops.map(s => {
    const btn = document.createElement('button');
    btn.className = 'seg-btn';
    btn.dataset.view = s.id;
    btn.textContent = s.label;
    btn.addEventListener('click', () => { hold(); stage!.setInside(false); stage!.setView(s.id); syncViewUi(); });
    return btn;
  }));
  insideBtn.hidden = shown.kind === 'skin';
  scrub.max = String(stops.length - 1);
  blackboard.classList.toggle('one-stop', stops.length < 2);
  syncScrub(stage.position());
  syncViewUi();
  fitStage();
}

function hold(): void {
  stage!.setAutoplay(false);
  syncPlayButton();
}

function syncPlayButton(): void {
  const on = stage?.autoplaying() ?? true;
  viewPlay.classList.toggle('paused', !on);
  viewPlay.setAttribute('aria-label', on ? 'Pause the tour of views' : 'Resume the tour of views');
  viewPlay.title = on ? 'Pause tour' : 'Resume tour';
}

async function mountStage(): Promise<void> {
  try {
    const probe = document.createElement('canvas');
    if (!(probe.getContext('webgl2') || probe.getContext('webgl'))) throw new Error('no WebGL');
    const [stageMod, boards, demos] = await Promise.all([import('./surface/stage'), import('./surface/boards'), import('./surface/demos')]);
    surfaceKit = boards;
    demoKit = demos;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    stage = stageMod.createStage(surfaceCanvas, {
      autoplay: !reduced,
      still: reduced,
      small: window.innerWidth < 760,
      autoSpin: reduced ? 0 : undefined,
      onView: syncViewUi,
      onPosition: syncScrub,
    });
    scrub.addEventListener('input', () => { hold(); stage!.setPosition(Number(scrub.value)); syncViewUi(); });
    viewPlay.addEventListener('click', () => {
      const on = !stage!.autoplaying();
      if (on) stage!.setInside(false);
      stage!.setAutoplay(on);
      syncPlayButton();
      syncViewUi();
    });
    insideBtn.addEventListener('click', () => {
      stage!.setInside(!stage!.inside());
      syncViewUi();
    });
    window.addEventListener('keydown', e => {
      if (e.key === 'Escape' && stage!.inside()) { stage!.setInside(false); syncViewUi(); }
    });
    new ResizeObserver(fitStage).observe(blackboard);
    refreshStage();
    syncPlayButton();
  } catch (err) {
    console.warn('3D stage unavailable:', err);
    stageFailed = true;
    refreshStage();
  }
}

// ==================== SEARCH + COLLAPSE ====================
// A search overrides the collapsed state: groups with matches force-expand so
// hits are visible; clearing the box restores each group's own state.
function refreshList(): void {
  const q = searchInput.value.trim().toLowerCase();
  const searching = q !== '';
  let anyVisible = false;

  for (const group of groupOrder) {
    const groupEl = groupEls.get(group)!;
    let hasVisible = false;
    for (const e of groupEntries.get(group)!) {
      const vis = !searching || e.search.includes(q);
      itemEls.get(e.id)!.hidden = !vis;
      if (vis) hasVisible = true;
    }
    groupEl.hidden = searching && !hasVisible;
    setCollapsed(group, searching ? !hasVisible : collapsedState.get(group)!);
    if (!groupEl.hidden && hasVisible) anyVisible = true;
  }
  emptyEl.hidden = anyVisible;
}

// ==================== MODE TOGGLE ====================
function setMode(next: PlayMode): void {
  mode = next;
  for (const btn of document.querySelectorAll<HTMLElement>('#mode-toggle .seg-btn')) {
    btn.classList.toggle('active', btn.dataset.mode === next);
  }
  updateLaunch();
}

// ==================== YOUR-MOVE ALERT ====================
// Best-effort nudge under the Account link when active games are waiting on
// you. Gated on the cached Supabase session key so signed-out visitors get no
// auth or network work, and any failure just leaves the element hidden.
async function mountMoveAlert(): Promise<void> {
  const hasSessionHint = Object.keys(localStorage)
    .some(k => k.startsWith('sb-') && k.endsWith('-auth-token'));
  if (!hasSessionHint) return;
  try {
    const [{ hasSupabase }, { currentUser }, { listMyGames }] = await Promise.all([
      import('./net/client'), import('./net/auth'), import('./net/games'),
    ]);
    if (!hasSupabase) return;
    const user = await currentUser();
    if (!user) return;
    const games = await listMyGames(user.id);
    const waiting = games.filter(g => g.status === 'active' && g.turn === user.id).length;
    if (waiting === 0) return;
    const el = document.getElementById('move-alert')!;
    el.textContent = `Your move in ${waiting} ${waiting === 1 ? 'game' : 'games'}`;
    el.hidden = false;
  } catch {
    // The alert is decoration; never let it break the catalog.
  }
}

// ==================== BOOT ====================
function boot(): void {
  buildList();
  void mountMoveAlert();

  const params = new URLSearchParams(window.location.search);
  const g = params.get('g');
  const t = params.get('t');
  opponent = params.get('opponent');
  if (g && GAMES.has(g)) selectedGame = g as GameType;

  let startId = 'mobius';
  if (g && GAMES.has(g) && !usesTopology(g)) startId = g;
  else if (t && entryById.has(t)) startId = t;

  for (const btn of document.querySelectorAll<HTMLElement>('#mode-toggle .seg-btn')) {
    btn.addEventListener('click', () => setMode(btn.dataset.mode as PlayMode));
  }
  searchInput.addEventListener('input', refreshList);

  setMode(params.get('mode') === 'challenge' ? 'challenge' : 'playground');
  select(startId);
  refreshList();
  void mountStage();
}

boot();
