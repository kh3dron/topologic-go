# supabase/

Database migrations and Edge Functions for online play. Production serves them from `huey`; deploy steps are in `../selfhost/README.md`, the design is in `../DEPLOYMENT.md`.

- `migrations/`: SQL, applied in filename order by `../selfhost/scripts/apply-migrations.sh`
- `functions/`: Deno functions, the only writers of game state. They import the engine from `../../src/engine`. `main/` is the router, `_shared/` is common code
