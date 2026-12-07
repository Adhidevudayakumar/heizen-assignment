# ShopLens: unified app with Grafana, Metabase & MCP

A proof of concept: an existing application (React + NestJS + Postgres) behind a single
nginx gateway, into which Grafana and Metabase are integrated as microfrontends, and
whose capabilities are exposed to AI clients over MCP.

> **Status:** stages 1 (base app) and 2 (Grafana) done. Metabase and MCP next.
> See the [build roadmap](docs/README.md#build-roadmap).

```
                 ┌──────────── nginx gateway :8080 ──────────┐
 browser ───────►│ /, /analytics/*  → React SPA (host shell)  │
                 │ /api/*           → NestJS api              │
                 │ /grafana/*       → Grafana  (embedded)     │
                 │ /metabase/*      → Metabase (stage 3)      │
                 └────────────────────────────────────────────┘
                     api ──(app, read/write)──► postgres public.*
                 grafana ──(analytics_ro)─────► postgres analytics.*  (per-module views)
```

## Quick start

Prerequisites: Docker Desktop. For local frontend/API development, also Node ≥ 24 and pnpm.

```sh
pnpm stack                  # = docker compose up --build
```

| URL | What |
|---|---|
| http://localhost:8080 | The app: Home, Grafana, Metabase in one shell |
| http://localhost:8080/analytics/grafana | Grafana dashboards, embedded, grouped by module |
| http://localhost:8080/grafana/ | Grafana itself (`admin` / `admin` to edit) |
| http://localhost:8080/api/health | API health |

Other commands:

| Command | What it does |
|---|---|
| `pnpm dev` | API on :3000 + web on :5173 with hot reload (keep the Docker stack running for Postgres and Grafana) |
| `pnpm build` / `pnpm check-types` | Turborepo build / type-check of both apps |
| `pnpm db:up` | Postgres only |
| `pnpm db:reset` | Stop everything and wipe the DB. It re-seeds on next start. |

## Repository layout

```
apps/web                  React 19 + Vite host shell (Grafana embed: src/grafana.ts, components/GrafanaEmbed.tsx)
apps/api                  NestJS 12 REST API (/api)
infra/postgres/init       schema · mock data · analytics role · per-module analytics views
infra/grafana             provisioning (datasource, dashboard loader) + dashboards/<module>/*.json
infra/nginx/nginx.conf    the gateway
docs/                     architecture and integration docs
```

## Documentation

- [Architecture](docs/architecture.md): components, routing, data access, decisions, limitations
- [Analytics modules](docs/analytics-modules.md): how a module ships its own analytics (views + dashboards)
- [Grafana integration](docs/grafana-integration.md): running, provisioning, embedding, troubleshooting

## API

| Endpoint | Description |
|---|---|
| `GET /api/health` | Liveness + DB check |
| `GET /api/customers` · `/api/products` | Lists |
| `GET /api/orders?limit=20` | Most recent orders with customer |
| `GET /api/stats/summary?days=30` | Revenue, orders, AOV, active customers, top 5 products |
