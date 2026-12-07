# ShopLens — unified app with Grafana, Metabase & MCP

A proof of concept: a host application (React + NestJS + Postgres) behind a single
nginx gateway, into which Grafana and Metabase are integrated as microfrontends and
whose capabilities are exposed over MCP.

> **Status:** Stage 1 (base app) done. Grafana, Metabase and MCP come next.

## Architecture (current)

```
                 ┌──────────── nginx gateway :8080 ──────────┐
 browser ───────►│ /            → React SPA (static files)    │
                 │ /api/*       → NestJS api :3000            │
                 │ /grafana/*   → (stage 2)                   │
                 │ /metabase/*  → (stage 3)                   │
                 └────────────────────────────────────────────┘
                                   │
                         postgres :5432  db=shop
                         ├─ role app          (read/write, used by the API)
                         └─ role analytics_ro (read-only, for BI tools / MCP)
```

| Path | What |
|---|---|
| `apps/web` | React 19 + Vite + React Router — the host shell (sidebar: Home · Grafana · Metabase) |
| `apps/api` | NestJS 12 (ESM) + `pg` — REST API under `/api` |
| `infra/postgres/init` | Schema, deterministic mock data, read-only analytics role (run on first boot) |
| `infra/nginx/nginx.conf` | Gateway routing — one origin for every component |
| `docker-compose.yml` | postgres · api · gateway |

### API

| Endpoint | Description |
|---|---|
| `GET /api/health` | Liveness + DB check |
| `GET /api/customers` | All customers |
| `GET /api/products` | All products |
| `GET /api/orders?limit=20` | Most recent orders with customer |
| `GET /api/stats/summary?days=30` | Revenue, orders, AOV, active customers, top 5 products |

## Running

Prerequisites: Docker Desktop. For local dev also Node ≥ 24 and pnpm.

**Full stack (Docker):**

```sh
docker compose up --build        # or: pnpm stack
# open http://localhost:8080
```

**Local dev (hot reload):**

```sh
pnpm install
pnpm db:up                       # postgres only, on localhost:5432
pnpm dev                         # api on :3000, web on http://localhost:5173 (proxies /api)
```

Reset the database (re-runs the seed): `pnpm db:reset`.

## Key decisions so far

- **One origin via nginx path routing.** Every component lives under a path on the same host,
  so embedded tools share cookies/origin with the host app, with no CORS or third-party-cookie issues.
- **Schema owned by SQL, not an ORM.** The database is treated as the "existing" app DB;
  the API uses plain parameterised SQL via `pg`. The BI tools read the same tables.
- **Read-only `analytics_ro` role.** BI tools and MCP query tools get SELECT-only access.
- **Deterministic seed** (`setseed`) so dashboards look the same on every fresh boot.
  Timestamps are relative to `now()`, so the data always covers the last 90 days.
