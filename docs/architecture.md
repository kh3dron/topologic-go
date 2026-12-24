# Architecture

Layered: pure engine at the bottom, DOM at the top. Dependencies point down only.

```
pages:      landing.ts   play.ts   game.ts   about.ts        (one per HTML entry)
shell:      render.ts   preview.ts   routes.ts   version.ts   history.ts   report.ts
surface:    surface/{model,plan,cover,embed,polygon,chalk,texture,pieces,quotient,cells,stage,boards,live}.ts     (3D views; three.js, lazy-loaded)
views:      views/kit.ts  views/{chess,go,hexchess,hextorus,hextorusgo,hyperchess,hypergo,pentachess,snake}.ts  views/{hyperdisk,hexquilt}.ts  (VIEWS registry)
wrappers:   chess.ts  go.ts  hexchess.ts  hextorus.ts  hextorusgo.ts  hyperchess.ts  hypergo.ts  pentachess.ts  snake.ts  state.ts  (module-global live state)
net:        net/{client,auth,games,online}.ts                 (optional Supabase)
engine:     engine/core.ts  engine/index.ts  engine/games/*   (pure, DOM-free)
math:       topology.ts  census.ts                            (pure, DOM-free)
```

## The two registries

Everything derives from two Maps; adding entries is the main extension mechanism.

- `TOPOLOGIES` in `src/topology.ts`
  - One entry per topology: `project()` + metadata (descs per game, article, links, formal group/orbifold/surface/orientable, spec lines, periodX/periodY)
  - Everything downstream is derived by probing `project()`: adjacency, chess sliders, tessellated rendering, tile orientation labels (`tileOrientation`), seam arrows/colors (`seamColoring`), landing particle preview, edge diagram and 3D views (`surface/plan.ts`), census
  - 17 entries: classic, torus, mirror, windmill, pillowcase, pivot, hinge, openpillowcase, cylinder, corridor, halfmirror, mirrorbox, alcove, mobius, klein, mobiusmirror, projective — all seven frieze groups (cylinder, mobius, corridor, pivot, halfmirror, hinge, alcove) plus every wallpaper group with the square board as fundamental domain
  - `extentX`/`extentY` (optional, board-lengths, default 1): valid plane extent on a wall (null-period) axis, for one-sided gluings whose glued copy sits between the board and the far wall (halfmirror's bottom mirror: extentY 2; alcove's right mirror: extentX 2). The renderer's tile counts and pan clamp honor it
- `GAMES` in `src/engine/index.ts`
  - One `GameModule<S, M, B>` per game: `initialState / isLegalMove / applyMove / serialize / deserialize`
  - `boardFamily` picks the board type: `'square-grid'` games receive a `Topology`; `'hex-glinski'`, `'hex-torus'`, `'hyperbolic-46'`, and `'hyperbolic-54'` take none
  - `usesTopology(gameId)` gates the topology picker and the `t=` URL param
  - `soloOnly` (snake) keeps a game off the online lobby
  - `catalog` (optional) describes the landing-picker board card for non-topology games (group, board name shown in the picker list, surface, spec chips, preview badge)

## Layer responsibilities

- `src/topology.ts`
  - `Topology` interface + registry; `mod()` helper
  - `tileOrientation()` — D4 transform of each tile, derived by probing project; drives overlay labels
  - `seamColoring()` / `seamColor()` — gluing arrows shared by board overlay and catalog preview
- `src/engine/core.ts` — `GameModule`, `GameResult`, `Color`; no DOM, no globals. `initialState(board, options?)` takes a per-game new-game options bag (Go board size); modules validate options and throw, since create-game passes them through from the client
- `src/engine/games/*.ts` — all rules, pure and deterministic
  - chess: one topology-generic move generator; sliders walk the plane step-by-step projecting each step (`SLIDE_CAP`); promotion rows 0/7. Castling + en passant via a `MoveContext` (rights + one-ply ep window) threaded through move gen: castle squares are canonical (the fundamental domain is identical everywhere, `project` is the identity there) while path-attack checks go through the topology; a castle is only offered when its target is NOT reachable as a plain glued king step, so apply is unambiguous; the ep double step is projected when the window opens. Attack maps omit the context (castling never captures; ep takes a pawn, never a king). Snapshots without `castling`/`ep` fields (pre-feature rows) derive rights from piece placement
  - go: `getNeighbors()` projects the four plane neighbors; groups/liberties/capture/superko/scoring build on it; set-based so self-adjacent cells (orbifolds) work. Board size is per-game state (`GoState.size`, 9/13/19 from `GO_SIZES`, default 19): picked via `options: {size}` on `goModule.initialState`, carried in the snapshot (`deserialize` falls back to `board.length` for pre-size rows), star points per size via `starPoints(size)`. Komi is per-game state too (`GoState.komi`): default `Topology.goKomi ?? DEFAULT_KOMI` (6.5; the five closed surfaces set 7.5, provisional), overridable via `options: {komi}` (validated: finite half-integer, |komi| <= size²), carried in the snapshot (fallback 6.5 for pre-komi rows — every old game was created at 6.5)
  - hexchess: Glinski geometry, own coordinate system, no topology
  - hextorus / hextorusgo (family `hex-torus`): Glinski's chess and untouched Go on the hex torus - the Glinski hexagon's 11x11 axial bounding rhombus (121 cells) with opposite edges glued, every step projecting through `projectHexTorus()`. Chess findings: mutual compound double check at move 0 with exactly one legal reply; the 3-colouring dies (11 % 3 != 0); promotion on the seam rows; en passant projects. Go: six liberties everywhere, komi 7.5 provisional. Rendered by `views/hexquilt.ts` - a 3x3 SVG quilt of rhombus copies, echoes dimmed, the hex analogue of the square tessellation
  - hyperchess: chess on a 1352-cell patch of the {4,6} hyperbolic tiling (after Hawksley's "Non-Euclidean Chess, Part 2"); cells are Mobius transforms generated at module load, moves walk precomputed adjacency/diagonal/knight tables; pawns carry a parallel-transported heading
  - hypergo: Go on the same {4,6} patch — untouched Go rules (capture/suicide/superko/two-pass/territory, komi 6.5 provisional) over `hyperNeighbors()` instead of `project()`; board serialized as one char per cell
  - pentachess: chess on a 3524-cell patch of the {5,4} tiling (family `hyperbolic-54`), completing Hawksley's conceptual pentagonal variant. A pentagon's opposite feature alternates kind (edge<->corner), so rook rays alternate edge/vertex crossings; bishops cross vertices only (unique opposite cell at a degree-4 vertex, colour-preserving — {5,4} is checkerboard-colourable); knights take the article's 10 edge-then-far-edge jumps; pawn headings alternate edge/corner; edge gluings are pi-rotations about edge midpoints (pentagons have no central symmetry, so translations cannot glue them)
  - snake: deterministic; RNG injected by the wrapper
  - tron, mines, five, rocks: see Arcade games below
- `src/engine/games/cellgo.ts` — `createCellGo({ neighbors, komi, ... })`: Go on any adjacency list. `hexgo.ts` and `hatgo.ts` are boards for it; `hypergo.ts` and `hextorusgo.ts` predate it and keep their own copies of the rules. Browser half: `src/cellgo.ts` (one table object per game) and `src/views/cellgo.ts` (SVG)
- `src/engine/games/hatchess.ts` — chess on the hat. Builds an edge and corner mesh over the whole patch, precomputes every rook and bishop line, then plays on a window of it. Browser half: `src/hatchess.ts`, `src/views/hatchess.ts` (draws the route to the destination under the pointer). `src/views/cellsvg.ts` is the SVG frame it shares with the cell Go views
- `src/engine/games/hatpatch.ts` — the hat tiling patch as exact integer placements; generated and checked by `scripts/hat.ts`. `src/cellshapes.ts` holds the outlines of the flat cell boards for the 2D view, the stage and the catalog
- `src/census.ts` — DOM-free, stateless classification of (game, topology): `variantVerdict`, `chessMoveZero`, `singularCellCount`, `verdict`. Shared by about page, landing badges, and `scripts/census.ts`
- Stateful wrappers (`src/chess.ts`, `go.ts`, `hexchess.ts`, `snake.ts`)
  - Hold the single live game state as module globals with live ESM bindings read by views/render
  - Expose click/keyboard handlers; own selection state
  - Online gating: `setOnline({engaged, lockColor, onCommit})` — apply only own-color moves, report committed moves
- `src/state.ts` — `currentGame` + `currentTopology` globals, mutated only via setters
- `src/views/` — per-game view adapters (`GameView` in `kit.ts`), registry in `index.ts`
  - Encapsulate game-specific DOM: cell creation, status text, info panel copy, sizing (`size()` is a method so Go can report its per-game board size; others return a constant)
  - `family: 'square-grid'` renders through the shared tessellated grid; `'custom'` renders itself via `renderCustom` (hex: SVG; hyperbolic: canvas Poincare disk with hyperbolic drag-to-pan — the game-agnostic disk scaffolding lives in `views/hyperdisk.ts` (`createDiskRenderer`, parameterized by a `DiskGeometry`); hyperchess, hypergo, and pentachess each supply a `DiskPaint`)
  - `pass?()` — pass-move hook; the shell's pass button dispatches through the active view (go, hypergo, and hextorusgo implement it)
  - Direction: render.ts -> views -> wrappers; views never import render.ts
- `src/render.ts` — the shell; all shared DOM
  - `onBoardRendered(fn)` listeners run after every render (full or in-place); `clickCanonicalCell(r, c)` clicks one displayed copy of a canonical cell (3D dock)
  - Immediate mode with an in-place fast path: `renderBoard()` reuses the existing grid DOM when its geometry (game, topology, size, zoom, tile counts, overlay) is unchanged — views implementing `GameView.updateCell` resync each cell's classes/content in place with guarded writes, listeners survive with their elements, and `gridCache` remembers each DOM index's canonical cell so the path does no `project()` calls. Any geometry change (zoom, resize, topology/game/size switch, boundaries toggle, pan reset) falls back to the full teardown + rebuild. Measured on Go 19x19 at 50% zoom: klein 63-106ms -> 16-34ms per move, windmill 72-111ms -> 19-35ms. NOTE: iterate a snapshot of `#board`'s children, never the live HTMLCollection — cell mutations invalidate its index cache and indexed access turns O(n^2)
  - Keyboard cursor (square-grid games with `GameView.keyboardCursor`): arrows step the cursor one plane cell through `project()` (so it wraps/reflects through gluings; walls swallow the step), Enter/Space clicks the cell element (same code path as the pointer), Escape hides. Every displayed copy of the cursor cell gets `.kb-cursor`. Key handler lives in `play.ts`, skipped while a control has focus
  - Tessellation: plane cell (R,C) displays board cell `project(R,C)`; tile counts from container size + periods; chess square color from plane parity
  - Zoom (discrete levels 50-200%, CSS vars `--chess-cell`/`--go-cell`; `fitZoomToContainer()` shrinks the initial level until bounded boards fit - phones; wheel and two-finger pinch both step around their anchor point, the pinch rebasing its reference distance so one gesture crosses several levels), pan (pointer events so touch drags work, wrap on periodic axes, clamp on wall axes; play page stacks vertically under 720px), topology overlay (`#topology-overlay`: seams, hatching, labels, legend; off by default, toggled by the sidebar Boundaries checkbox on every topology game — classic's overlay is just the wall border)
- `src/style.css` — all styles; design tokens in `:root`. Blackboard look: slate ground, chalk-white ink, one accent (`--accent`). Type is system stacks only, 0 web fonts: `--font-display` = serif stack (titles), `--font-ui` = Helvetica Neue grotesk stack, `--font-mono` = Berkeley Mono / system mono. Corners come from `--radius` (2px) and `--radius-lg` (4px); do not hardcode radii. Canvas boards take the same colours from `FLAT` in `src/surface/polygon.ts`
- `src/preview.ts` — canvas particle-flow preview in the landing picker; particles fly through gluings via a continuous extension of `project()`; new topologies animate for free. Non-topology boards get static drawings from the same real geometry the game views use (`hex`: the Gliński 91-hex board; `hyper`: the {4,6} tiling in the Poincare disk); a module with no `catalog.preview` shows the #TODO placeholder
- `src/surface/` — 3D views of every board. The only module that imports `three` (0.170, the one runtime dependency besides Supabase); pages reach it through dynamic `import()` so the ~133 kB gz chunk stays out of first paint. `plan.ts`, `cover.ts`, `polygon.ts` and `model.ts` do not import three and are safe in first-paint code
  - `plan.ts` — `planSurface(topo)`: classifies each board edge by probing `project()` (wall / mirror / wrap / flip / fold = half-turn about the edge midpoint / turn = quarter-turn about a corner), then maps the edge pattern to an embedding family: flat, cylinder, mobius, torus, klein, projective (Boy's surface), purse (folded edges: pillowcase, pivot, hinge, open pillowcase), windmill (diagonal fold). `rot` quarter-turns the board so each family is written once with its interesting axis along columns. An unrecognised pattern stays a flat sheet with coloured seams
  - `embed.ts` — `embed(plan, u, v, t)`: board point -> 3D point at fold progress t (0 = flat, 1 = glued). Arc-length-preserving rolls and bends where possible; the Klein bottle turns its rings into place along a spine; Boy's surface is a lerp to the Bryant-Kusner parametrisation
  - `cover.ts` — the covering map, animated: where each neighbouring copy of the tiling is at progress t while it winds, hinges or swings onto the board. `scripts/cover.ts` checks it for every topology
  - `model.ts` — shared types. A `StageBoard` is a `QuotientBoard` (square-grid topologies, hex torus) or a `CellBoard` (Gliński hexagon, {4,6} and {5,4} hyperbolic boards)
  - `quotient.ts` — `createQuotientModel()`: board, copies, edge tubes with a / b letters, pieces and the walking mover. Glued edges are drawn in the colour of their pair, matching the diagram on the landing
  - `cells.ts` — `createCellModel()`: cell boards projected on the GPU. Poincare disk, Klein disk and hyperboloid are one family of central projections, so the change between them is continuous; recentring is a Lorentz transform
  - `polygon.ts` — chalk palette, edge-pair colours, `polygonSvg(plan)` (the fundamental-polygon diagram and picker icons), `FLAT` (canvas board colours)
  - `chalk.ts` — chalk shaders and outline materials
  - `texture.ts` — canvas paint for the mesh (chess / Go / snake / hex rhombus / edges)
  - `pieces.ts` — procedural 3D chess pieces (lathe profiles; knight = extruded side profile; king cross = boxes), one cached geometry per type in cell units, +y up, +x forward. Chess boards pass `StageBoard.pieces` (`{ size, list() }`, re-read on `repaint()`); `quotient.ts` stands each piece on the surface every frame: origin `embed(u, v, fold)`, up = surface normal from finite differences, nose along the row direction (white toward row 0), uniform scale = local cell size (geometric mean of the two cell sides, capped at 1.5x the shorter). Instanced per (type, colour); a second instanced set carries the tiling copies. With `pieces` set, `paintChess` gets `standing: true` and paints contact shadows, no glyphs. `pick()` also raycasts the pieces and returns the piece's cell. A mover with `piece` set (the catalog rook) is a standing piece, not a decal. Go uses the same path with one extra geometry, `stone` (a lens, 18 segments): boards pass `pieces: { size, stones: true, list() }`, the model builds one bank per colour with capacity `size * size` (rebuilt on `repaint()` when the size or kind changes), and `paintGo` with `standing: true` paints contact shadows and an accent glow under the last move instead of discs. Snake is unchanged (painted)
  - `stage.ts` — `createStage(canvas, opts)`: scene, camera, picking and autoplay around one model. State is one continuous `position` along the board's stops: 0 board, 1 tiling, 2 surface for quotient boards; 0 Poincare, 1 Klein, 2 hyperboloid for hyperbolic boards; one stop for the Gliński hexagon. `setPosition()` scrubs, `setView()` animates to a stop in at most 3 s, `setInside()` puts the camera at eye level on the board. `prefers-reduced-motion` jumps instead of animating
  - `boards.ts` — `catalogBoard(game, topo | null)`: starting position and mover for every game, plus the geometry and piece helpers `live.ts` shares
  - `live.ts` — play-page dock for every game: draws the live position, repaints on `onBoardRendered`, builds its stop buttons and Inside in `#surface-views`; a click on the 3D board takes the same click path as the 2D board
- `src/sound.ts` — synthesized WebAudio effects, no audio assets: `playStoneSound()` (Go stone clack — fired by `placeGoStone` locally and by `net/online.ts` for opponent stones), `initSound()` installs a one-time pointer-gesture unlock so Realtime-delivered moves are audible under browser autoplay policy
- `src/routes.ts` — `readVariantParams()`, `variantHref()`, `variantSearch()`; derives from GAMES. Go carries an optional `s=<9|13|19>` board-size param (play.html sidebar picker writes it back; the game.html lobby seeds its size select from it)
- `src/history.ts` — offline undo stack + localStorage persistence, generic over `GameView.saveState()`/`loadState()` (engine serializers). `updateStatus()` calls `historyOnStateChange()`, which pushes a snapshot when the serialized state changed (dedup filters selection-only refreshes). In-memory stack holds serialized objects (engines copy-on-write, so entries share structure; capped at 400 plies); localStorage gets only the current state under `topologic.save.<game>[.<topoId>][.<size>]` because Go snapshots embed the superko `seen` list and a persisted stack would grow quadratically. Armed only by `play.ts` `bootOffline()`; online games never arm; snake has no `saveState` and gets neither undo nor persistence. New Game clears the save; a wrong-version or unreadable save is discarded at boot
- `src/net/` — see `online.md`
- Pages
  - `landing.ts` — full-viewport blackboard. `#stage` / `#surface-canvas` fill the page; `#topo-list` (left) is grouped by tessellation dimension with polygon icons; `#detail-polygon` + `#detail-spec`, game options, `#mode-toggle` and `#play-btn` are on the right; `#view-bar` holds `#view-play` (autoplay), `#view-scrub` (continuous position), `#view-toggle [data-view]` (stops), `#view-inside` (Escape leaves) and `#view-desc`. Default board is `mobius`. The flat preview (`#preview-canvas`) is the fallback without WebGL. `#move-alert` your-move nudge in the site menu (lazy net import, gated on the cached `sb-*-auth-token` localStorage key so signed-out visitors do no auth work, hidden unless active games wait on you)
  - `play.ts` — 3D surface dock (`#surface-dock`, sidebar `#show-surface`, preference in localStorage `topologic.surface3d`, default on above 900px; `#surface-expand` fills the board area) for every game; boots offline (hotseat, from `?g=&t=`; restores the variant's saved game from localStorage via `history.ts`, else starts fresh) or online (`?online=<id>`, lazy-imports net/online so Supabase stays out of the offline bundle; hides New Game + Undo); exposes `window.__topo.project` and `window.__hex` debug hooks
  - `game.ts` — lobby: magic-link auth, create/join/list open games, redirect to `play.html?online=<id>`
  - `about.ts` — renders catalog entries + census table from the registries

## Arcade games

- `src/engine/board.ts` — `Board`: cells with four sides and a table of steps (`next`, `turn`, `flip`). A rider keeps a `Frame` (which side of its cell is up, and whether it has been turned over); `cross()` moves both. Built from `project()` (`topoBoard`), the skin of a voxel solid (`solidBoard`) or neighbour lists (`patchBoard`, `looseBoard`)
- `src/engine/arenas.ts` — `ARENAS`: boards outside `TOPOLOGIES`, addressed by `t=`: cube, twoholes, knot, hyper46, hat, hexagon. `games` lists what runs there; `joins` files the board under an existing landing entry. `boardOf(id, size)` returns any board. `state.ts` `currentBoardId` is the board in play; `currentTopology` is unchanged on an arena
- `src/engine/games/`
  - `tron` — trail stored as links between cell sides, so every renderer draws it from the same data. Computer riders count the cells they reach first
  - `mines` — a number counts `board.around`, with multiplicity on a topology: a cell drawn twice next to a number counts twice
  - `five` — lines are read through `project()`. The computer wins, blocks, or searches runs of fours. Takes part in online play
  - `rocks` — continuous; positions in board widths. The ship flies in the unrolled plane, rocks and shots live on the board
- `src/arcade/` — `scene.ts` places cells on screen (plane tiling, solid in perspective, Poincare disk, flat polygons) as a list of `Spot`s; `paint.ts` draws a game onto spots without knowing the board; `space.ts` does the same for rocks; `host.ts` is the canvas, frame loop and input; `cells.ts` adds hover, drag and a keyboard cursor
- `GameView` hooks used here: `choices` (sidebar settings), `clickCell` (3D board), `undoPast` (undo past the computer's reply), `dock` (small or no 3D dock)
- `src/surface/demos.ts` — the same painters on the 3D boards: live state in the dock, self-playing demos in the catalog. A `StageBoard` with `tick` is repainted when it returns true. `src/surface/solid.ts` is the stage model for solids

## Phone layout

- One query, written twice: `PHONE` in `src/views/kit.ts` and the play-page media block in `src/style.css` (width up to 720 px, or landscape up to 500 px high). Change both together
- `play.html` becomes one fixed screen: title row, status, board, action bar (a left column in landscape). `#settings` and `#info-panel` open over the board from the Settings and Rules buttons (`setSheet` in `play.ts`); real-time games hold still while one is open (`sheetOpen()`)
- `fitZoomToContainer()` shrinks every board to the screen, and again after a rotation or when the 3D view opens, until the player zooms
- `GameView` touch hooks: `action` (two fingers are two thumbs, no pinch zoom), `onSwipe` / `onTouchTap` (square-grid games), `tool` (what a tap does: minesweeper Dig / Flag)
- Go cells under 30 px take two taps: the first aims, the second places
- Two-player light cycles in portrait turns the top half round, for players at either end of the phone. Space rocks steers by a stick that starts wherever the thumb lands
- The landing keeps its Play button at the bottom of the screen

## Invariants

- No playability patches: identical rules and setup on every topology (see `TOPOLOGIES.md`); the engine reports degenerate outcomes honestly
- Engine stays pure: no DOM, no `Math.random` (injected), serializers round-trip (checked by `scripts/census.ts`)
- New topology or game must require no edits outside its registry entry (+ view adapter for a game)
- `vite.config.ts`: `base: './'` (Pages subpath), four rollup inputs, `__APP_VERSION__` from `git describe`
