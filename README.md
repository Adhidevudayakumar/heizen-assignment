# ShopLens: unified app with Grafana, Metabase & MCP

A proof of concept: an existing application (React + NestJS + Postgres) behind a single
nginx gateway, into which Grafana and Metabase are integrated as microfrontends, and
whose capabilities are exposed to AI clients over MCP.

> **Status:** stages 1 (base app), 2 (Grafana), 3 (Metabase + app UX) and 4 (MCP) done. Wrap-up next.
> See the [build roadmap](docs/README.md#build-roadmap).

![ShopLens architecture](docs/architecture.svg)

More detail (components, routing, data access, fault isolation, decisions): [docs/architecture.md](docs/architecture.md).

## Quick start

Prerequisites: Docker Desktop. For local frontend/API development, also Node ≥ 24 and pnpm.

```sh
pnpm stack                  # = docker compose up --build
```

The **first boot takes about 5 minutes**: Metabase (a JVM app) runs its migrations, then the one-shot
`metabase-setup` service provisions it. Follow along with `docker compose logs -f metabase-setup`. Later starts are faster.

| URL | What |
|---|---|
| http://localhost:8080 | The app: Home, Orders, Customers, Grafana, Metabase in one shell |
| http://localhost:8080/orders | Create orders and watch the embedded charts update |
| http://localhost:8080/customers/7 | A customer page with Metabase analytics locked to that customer |
| http://localhost:8080/analytics/grafana | Grafana dashboards, embedded, grouped by module |
| http://localhost:8080/analytics/metabase | Metabase dashboards, embedded via signed tokens, grouped by module |
| http://localhost:8080/ai | The AI assistant page: MCP tools and how to connect a client |
| http://localhost:8080/mcp | MCP endpoint for AI clients: `claude mcp add --transport http shoplens http://localhost:8080/mcp` |
| http://localhost:8080/grafana/ | Grafana itself (`admin` / `admin` to edit) |
| http://localhost:8080/metabase/ | Metabase itself (`admin@shoplens.local` / `Shoplens-admin-1`) |
| http://localhost:8080/api/health | API health |

Other commands:

| Command | What it does |
|---|---|
| `pnpm dev` | API on :3000, web on :5173 and MCP on :3100, with hot reload (keep the Docker stack running for Postgres, Grafana and Metabase) |
| `pnpm build` / `pnpm check-types` | Turborepo build / type-check of all apps |
| `pnpm --filter mcp smoke` | End-to-end MCP test: connects as an MCP client and calls every tool |
| `pnpm db:up` | Postgres only |
| `pnpm db:reset` | Stop everything and wipe the DB. It re-seeds on next start. |

## Repository layout

```
apps/web                  React 19 + Vite host shell (embeds: src/grafana.ts, components/{GrafanaEmbed,MetabaseEmbed}.tsx)
apps/api                  NestJS 12 REST API (/api): shop module + analytics module (Metabase embed signing)
apps/mcp                  MCP server (/mcp): tools over the api, analytics views, Grafana and Metabase
infra/postgres/init       schema · mock data · analytics role · Metabase DB · per-module analytics views
infra/grafana             provisioning (datasource, dashboard loader) + dashboards/<module>/*.json
infra/metabase            setup.mjs (API provisioning) + modules/<module>.json
infra/nginx/nginx.conf    the gateway
docs/                     architecture and integration docs
```

## Documentation

- [Architecture](docs/architecture.md): components, routing, data access, decisions, limitations
- [Analytics modules](docs/analytics-modules.md): how a module ships its own analytics (views + dashboards)
- [Grafana integration](docs/grafana-integration.md): running, provisioning, embedding, troubleshooting
- [Metabase integration](docs/metabase-integration.md): signed embedding, API provisioning, locked filters, troubleshooting
- [MCP integration](docs/mcp-integration.md): tools, connecting AI clients, design, guardrails, verification

## API

| Endpoint | Description |
|---|---|
| `GET /api/health` | Liveness + DB check |
| `GET /api/customers?region=` · `GET /api/customers/:id` | Customers (with order counts) · one customer with recent orders |
| `GET /api/products` | Product catalogue |
| `GET /api/orders?limit=20&region=` | Most recent orders with customer |
| `POST /api/orders` | Create an order: `{customer_id, status?, items:[{product_id, quantity}]}`. Prices come from the catalogue. |
| `POST /api/orders/simulate` | Demo: create `{count}` random orders now |
| `GET /api/stats/summary?days=30` | Revenue, orders, AOV, active customers, top 5 products |
| `GET /api/analytics/metabase/dashboards` | Embeddable Metabase dashboards, by module |
| `GET /api/analytics/metabase/dashboards/:id/embed?…` | Signed embed URL (locked params go into the token) |

## Scalability (POC scope)

Analytics read **live views** on the application database: right for a POC, not for large data.
The `analytics.*` view layer is the seam for scaling, because dashboards depend only on those names:
1. guardrails on `analytics_ro` (`statement_timeout`, connection limit). ✅ Already in place.
2. a read replica for analytics,
3. materialized rollups behind the same view names,
4. a warehouse (ClickHouse, BigQuery and similar) fed by CDC, with the views recreated there.

None of these change the dashboards, embeds or app code.
