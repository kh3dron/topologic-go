# selfhost/ — the online-play backend

Runs in Docker on `huey` and serves `https://games-api.kh3dron.net`. It is the open-source Supabase service set, self-hosted; no supabase.com project is involved. The site itself is static and lives on GitHub Pages.

## 1 Deploy a backend change

From lawrence, after the change is on `main`:

- `ssh huey`, then `cd ~/Documents/Github/topologic-go && git pull --ff-only && cd selfhost`
- New migration: `./scripts/apply-migrations.sh` (applies each file in `../supabase/migrations/` once)
- Engine or function change: `docker compose restart functions`
- Compose, `.env` or `kong.yml` change: `docker compose up -d`

A new game needs the first three: the row in `game_types` and the restarted functions.

## 2 Topology

```
 games.kh3dron.net        Cloudflare edge            huey / docker
┌──────────────────┐ HTTPS ┌──────────────┐  tunnel  ┌───────────────────────────┐
│ topologic-go SPA │ ────► │ TLS + routing│ ◄──────── │ cloudflared (outbound)    │
│ GitHub Pages     │  WSS  │ games-api.*  │           │   └─ kong ── auth, rest,  │
└──────────────────┘       └──────────────┘           │      realtime, functions, │
                                                      │      studio, db           │
                                                      └───────────────────────────┘
```

- The tunnel is outbound: no inbound ports, no router forwarding, independent of the home IP
- `cloudflared/config.yml` passes only `/auth/v1`, `/rest/v1`, `/realtime/v1` and `/functions/v1`; everything else is 404 at the edge
- Host ports are loopback only: gateway and Studio `127.0.0.1:8010` (`KONG_HTTP_PORT`), Postgres `127.0.0.1:55432`
- The compose network is the bridge `dmz-topo`; huey's firewall confines `dmz-*` bridges to the internet and their own network
- Image versions are pinned in `docker-compose.yml`. Dropped from upstream: storage, imgproxy, supavisor, analytics
- Containers restart `unless-stopped` and docker starts at boot

## 3 Operations

- Status: `docker compose ps`
- Logs: `docker compose logs -f functions` (or `auth`, `rest`, `realtime`, `kong`, `db`, `cloudflared`)
- SQL: `docker exec -it supabase-db psql -U postgres`
- Studio: `ssh -L 8010:127.0.0.1:8010 huey`, then `http://localhost:8010`; login is `DASHBOARD_*` in `.env`
- Backup: nightly `pg_dumpall` to `/Volumes/hdd-1/backups/huey/pg/` on lawrence, newest 7 kept, run by the homelab repo's `huey-backup.sh`

Functions run from the checkout: `../supabase/functions` is mounted at `/home/deno/functions` and `../src` at `/home/src`, so they import the same `src/engine` as the browser. `supabase/functions/main/` is the router.

## 4 Security model

- `JWT_SECRET`, `ANON_KEY`, `SERVICE_ROLE_KEY` are generated per-install
  (`scripts/generate-secrets.mjs`). The Supabase CLI dev stack was rejected for
  exposure because its JWT secret is a publicly known constant.
- RLS + Edge Functions remain the security boundary, unchanged from the hosted
  design (`../DEPLOYMENT.md`). The anon key is public by design.
- Rate limit: `/functions/v1/*` is capped at 120 requests/minute and 1200/hour
  per client IP (Kong `rate-limiting` plugin, `policy: local`, exact on this
  single node). The real client IP is restored from `CF-Connecting-IP`
  (`KONG_REAL_IP_HEADER`); without it every visitor would share cloudflared's
  container IP and one bucket. 429 + `RateLimit-*` headers on breach. Apply
  changes with `docker compose up -d kong` (env + kong.yml are both read at
  container start).
- SMTP: configured via Amazon SES (2026-08-20, us-east-1) on the owner's AWS
  account. Domain identity `kh3dron.net` (Easy DKIM + custom MAIL FROM
  `ses.kh3dron.net`; 5 DNS records at Cloudflare), send-only IAM user
  `topologic-go-ses-smtp`, production access GRANTED. Credentials live only in
  huey's `.env` (`SMTP_*`); sender `noreply@kh3dron.net`. Magic links work
  (verified end-to-end via GoTrue -> SES). Signups require email
  confirmation (`ENABLE_EMAIL_AUTOCONFIRM=false`; verified 2026-10-21 via the
  SES mailbox simulator). SES cost: $0.10 per 1,000 mails, no standing fees.

## 5 Limits

- Availability is huey plus the home connection
- The Realtime tenant is the upstream default (`realtime-dev`), keyed off the container name. Do not rename that container
- Postgres data is bind-mounted inside the checkout (`volumes/db/data`, gitignored). Do not `git clean -x` on huey

## 6 Rebuild on a new machine

- `node scripts/generate-secrets.mjs` writes `.env`; never commit it. Restore the old `.env` instead to keep sessions and the public key baked into the site
- `docker compose up -d`, then `./scripts/apply-migrations.sh`, or restore the newest dump
- Tunnel: `cloudflared tunnel login`, `cloudflared tunnel create topologic-go`, put the UUID in `cloudflared/config.yml`, copy the credentials to `cloudflared/creds.json` (gitignored), `cloudflared tunnel route dns topologic-go games-api.kh3dron.net`
- If the keys changed, update the GitHub repository variables `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` and `VITE_VAPID_PUBLIC_KEY`, then redeploy the site
