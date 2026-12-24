# Workflows

## Verify a change

```bash
npx tsc --noEmit                          # strict typecheck; vite build skips tsc
npx tsx scripts/census.ts                 # engine census + serialize round-trips, no browser
npm run dev -- --port 5199 --strictPort   # then drive with Playwright (below)
```

- `scripts/census.ts` prints MOVE-0 / singular cells / verdict for every (game, topology) — the fastest signal that engine or registry changes are sane
- `scripts/boards.ts` checks the arcade boards (every step reverses, Euler characteristic and corner counts of the solids) and plays each arcade game on every board; run it after any change to `src/engine/{board,arenas}.ts` or those games
- `scripts/cover.ts` checks the tiling-to-surface animation for every topology: run it after any change to `src/surface/{plan,cover,embed}.ts`
- `scripts/hat.ts` checks the hat board on exact kites: 8 per tile, no overlap, no hole. `--write [--radius=<n>]` regenerates it; a new patch renumbers tiles and invalidates saved and online `hatgo` and `hatchess` games
- `scripts/smoke-online.mjs` — end-to-end backend smoke (needs SUPABASE_URL / ANON_KEY / SERVICE_ROLE_KEY env; creates and cleans up throwaway users)
- `scripts/smoke-ui.mjs` — headless-Chromium UI smoke over the built `dist/` (landing picker, one chess move, one Go stone, about census). Needs `npm run build` first plus `npm i --no-save playwright && npx playwright install chromium`. CI (`.github/workflows/ci.yml`) runs typecheck + census + build + this smoke on every PR and push to `main`

## Driving the UI (Playwright)

- `npm i --no-save playwright` if missing; run driver scripts from the repo root so `node_modules` resolves
- Viewport 1600x950; watch `pageerror` and console errors on every page
- Landing (`/`):
  - Picker items: `#topo-list button` (groups start expanded; `.topo-group-header` toggles)
  - Selection updates `#detail-name`, `#detail-surface`, `#detail-spec`, `#game-options`, `#verdict-note`, `#play-btn` href
  - 3D stage: `.stage.is-3d` when ready; set `#view-scrub` (0 to 2) and dispatch `input` for an exact position, or click `#view-toggle [data-view]`; `#view-inside` toggles the eye-level camera
- Playground (`/play.html?g=<game>&t=<topo>`):
  - Status: `#status`; info panel: `#mode-description`, `#mode-article`, `#mode-spec`, `#mode-links`
  - Variant is fixed by URL; switching happens back on the landing (`#catalog-link`)
  - Offline games auto-restore from localStorage (`topologic.save.*`, see `src/history.ts`); drivers that need a fresh board must click `#reset` or clear storage first (a fresh Playwright context is already clean). `#undo-btn` reverts one ply; hidden online and for snake, disabled at ply zero
  - Keyboard: chess and Go are fully playable with arrows + Enter/Space (Escape hides the cursor); the cursor's cell carries `.kb-cursor` on every displayed copy, so drivers can `page.keyboard.press(...)` instead of computing cell indices
  - Clicking canonical cell (r,c): cells are `.square, .void-cell` (chess/snake) or `.go-intersection, .void-cell` (Go); index i maps to plane cell `(floor(i/cols), i%cols)` with cols = length of `#board`'s computed `grid-template-columns`; find an i where `window.__topo.project(R, C, size)` equals the target and the rect is inside `#board-container`, then `.click()` it
  - Hyperbolic chess (`?g=hyperchess`) has no DOM cells: it renders to `.hyper-canvas`. Drive moves via `window.__hyper.click(cellId)` (plus `board() / turn() / over() / cellCount()`); real-mouse tests must compute Poincare-disk coordinates themselves (view home is centred on the white queen's forward edge; the spine runs vertically)
  - Arcade games (`tron`, `rocks`, `mines`, `five`) draw to `.arcade-canvas`; settings are `#choices .choice-btn`; read state by importing `/src/<game>.ts` in the page (dev server only, and restart it after editing or the import is a second copy)
  - Overlay: `#topology-overlay`, `.topo-tile`, `.topo-label` (ORIGINAL / REFLECTED / ROTATED 90|180|270)
  - 3D dock: `#surface-dock`, `#surface-expand`, buttons `#surface-views .seg-btn` (built per game); wait 3.3 s after a stop button before clicking the 3D board by coordinates
  - Zoom: `#zoom-in` / `#zoom-out` / `#zoom-level`; wheel throttled 120ms
- About (`/about.html`): `.catalog-entry` per topology, `#census-table` rows per (game, topology)
- The committed harness notes live in `.claude/skills/verify/SKILL.md`; if it disagrees with the DOM, the DOM wins — update the skill

## Add a topology

- One entry in `TOPOLOGIES` (`src/topology.ts`): `project()` + metadata. Everything else follows automatically (picker entry, preview animation, 3D views, overlay, census, about page). The 3D fold needs the edge pattern to match a family in `src/surface/plan.ts`; a new pattern renders flat until an embedding is added to `src/surface/embed.ts` and its winding to `src/surface/cover.ts`; then run `npx tsx scripts/cover.ts`
- `project` must be constant on group orbits — reduce coordinates in a canonical order (e.g. undo column glide, then fold rows) and spot-check compositions at corners
- `periodX`/`periodY`: wrap period in board-lengths; `null` = wall axis; a glide (wrap+flip) axis has period 2, a reflect (fold) axis period 2, plain wrap 1
- Checklist:
  - `npx tsc --noEmit`
  - `npx tsx scripts/census.ts` — new rows appear, numbers plausible, round-trips pass
  - Update `TOPOLOGIES.md`: Implemented list + census table (paste real numbers from the script) + playability-theory lists
  - Drive the UI: picker entry, tessellated overlay labels correct, one legal move per game
- Design rule: NEVER patch rules or setup per topology; degenerate results are intentional findings
- Naming/metadata conventions: orbifold strings use `inf` and `x` ASCII (`*inf inf`, `22 inf`, `*x`); `formal.orientable` refers to the quotient surface

## Add an arena

- One entry in `ARENAS` (`src/engine/arenas.ts`). For a solid, add its unit cubes to `SOLIDS`; cubes may not touch along an edge only
- Add its expected Euler characteristic to `scripts/boards.ts` and a glyph to `SOLID_GLYPH` in `src/landing.ts`

## Add a game

The canonical checklist. The client half is registry-driven and hard to get wrong (tsc catches
misses); the backend half is NOT — both steps fail only at runtime, in production, when someone
tries to start an online game. Do them in the same change.

Client:

- Implement a `GameModule<S, M, B>` in `src/engine/games/<id>.ts` (pure, deterministic, RNG injected if needed, DOM-free and Deno-compatible: relative imports use explicit `.ts` extensions)
- Register in `GAMES` (`src/engine/index.ts`); pick `boardFamily` (`'square-grid'` gets a Topology; else a custom board) and `soloOnly` if single-player
- Non-topology boards set `catalog` metadata on the module: `group`, `board` (the geometry name shown in the picker list - not the game name), `surface`, `spec`, `badge`, and optionally `preview` (named static drawing in `src/preview.ts`; omit it and the preview frame shows a #TODO placeholder)
- Stateful wrapper `src/<id>.ts` following the pattern of `go.ts` (live bindings + `setOnline` gating)
- View adapter `src/views/<id>.ts` implementing `GameView`; register in `VIEWS` (`src/views/index.ts`)
- Add the game id to `GameType` in `src/state.ts`
- Topology metadata: add a `<id>Desc` field only if the game is square-grid (see `snakeDesc`)

Backend (skip both for `soloOnly` games - they never route to the lobby):

- Migration: new file in `supabase/migrations/` inserting the game into the `game_types` reference table (`games.variant` has a foreign key to it):

  ```sql
  insert into game_types (id, name, board_family) values
    ('<id>', '<Name>', '<board-family>')
  on conflict (id) do nothing;
  ```

  Apply on huey with `./scripts/apply-migrations.sh` from `selfhost/`. Symptom if skipped: create-game fails with `violates foreign key constraint "games_variant_fkey"` - this is exactly how hyperchess shipped broken
- Update the Edge Functions' copy of `src/engine`: `git pull` in huey's checkout, then `docker compose restart functions` from `selfhost/`. Symptom if skipped: create-game rejects the variant as unknown

Verify:

- `npx tsc --noEmit` and `npx tsx scripts/census.ts` (new rows appear, round-trips pass)
- Drive the playground UI (see above); check the landing picker entry and detail card
- For online: `scripts/smoke-online.mjs`, or manually create + join a game of the new variant

## Release / deploy

- Conventional commits on `main` -> `.github/workflows/static.yml` runs semantic-release (tag + GitHub Release), builds, deploys to GitHub Pages
- Version badge text comes from `git describe` via `__APP_VERSION__` (vite define)
- Keep asset paths relative (`base: './'`)
