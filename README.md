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

No configuration is needed. If you want to change ports, passwords or the embed secret,
copy [`.env.example`](.env.example) to `.env` first. Every setting there is explained, and the defaults match it.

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

## Approach

I treated this as *"we already have a product, now make analytics and AI feel like part of it"*,
not as "stand up three tools side by side". So I built a small but real app first (a shop with
customers, products and orders), and then brought each tool into it.

The work went in stages, each one leaving something runnable:

1. **Base app.** React, NestJS and Postgres behind a single nginx gateway, with seeded data so the charts have something to show.
2. **Grafana.** Embedded as a microfrontend. Dashboards are files in the repo, one folder per app module.
3. **Metabase.** Embedded with signed tokens. I also added the bits a real user would expect: creating orders,
   and charts that follow the page you're on (the Orders page filters by region, a customer page shows only that customer).
4. **MCP.** A small server so an AI assistant can use the same app and the same analytics, not a parallel copy of them.

The thread running through all of it: **every consumer goes through the same front door.** Humans and AI
create orders through the same API, and Grafana, Metabase and the AI read the same `analytics` views. So when an
order is placed, it shows up everywhere, and everyone sees the same numbers.

## Decisions, and why

**One origin, split by path.** Everything sits behind `localhost:8080`: the app at `/`, Grafana at `/grafana`,
Metabase at `/metabase`, MCP at `/mcp`. I deliberately avoided subdomains, because embedding across origins is
where iframes, cookies and CORS start to hurt. One origin makes all of that go away, and it's one thing to put TLS and SSO in front of later.

**iframes for the microfrontends.** It's the least exciting option, but it's the one both tools officially
support in their open-source versions. Each tool keeps its own release cycle, and if one falls over it
can't take the app down with it. I tested that by stopping containers. The alternatives were
`@grafana/scenes` (only runs inside Grafana) and Metabase's embedding SDK (paid), or redrawing every chart myself.

**A SQL view layer as the contract.** Grafana, Metabase and the AI never touch the app's tables. They read
`analytics.*` views through a read-only role that can't see anything else. That gives one definition of
"revenue" for every tool. It also lets the app's schema change without breaking dashboards, and it's the
seam where you'd later swap in a replica or a warehouse.

**Analytics organised by module.** Each app module (orders, customers) ships its own views, Grafana
dashboards and Metabase questions. The app *discovers* them at runtime instead of hardcoding dashboard ids,
so adding a module means adding files, not touching React.

**Metabase embeds are signed by the backend.** The browser asks our API for a dashboard. The API signs a
short-lived token and decides which filters the viewer may change and which are locked. Customer 360 locks
`customer_id`, and Metabase rejects any attempt to change it. The secret never leaves the server.

**MCP as a thin adapter.** The MCP server has no business logic and no admin credentials of its own. Writes go
through the normal API with the normal validation. Analytics SQL runs as the read-only role. Grafana and Metabase
numbers come from their own query endpoints, so the AI quotes exactly what the chart shows.

**Config as code.** Grafana is provisioned from files, and Metabase by a small setup script against its API.
`docker compose down -v && up` gives you the exact same system every time, with nothing to click through.

**Plain SQL, no ORM.** The schema lives in SQL init scripts, and the API uses `pg` directly. For a POC that's
one less layer to explain, and there's a single source of truth for the tables.

There's more on each of these in [docs/architecture.md](docs/architecture.md#key-decisions).

## Assumptions

- **"The app's existing database"** means the app's own Postgres. Both tools connect to that same database
  (through the read-only analytics views), not to a copy or an export.
- **Live data, small volume.** A few hundred orders, read live with no ETL. That's realistic for a demo, and
  it means a new order is visible in the charts within seconds.
- **The data is fake but believable.** Fifty customers, twenty products and about 600 orders over the last 90 days,
  generated relative to `now()`, so the dashboards never look stale whenever you start the stack.
- **Viewers are trusted.** There's no login in the app, and Grafana allows anonymous read-only viewing. For a
  POC on localhost I chose to spend the time on the integration rather than on auth.
- **One machine, Docker Desktop, about 2 GB of RAM** for the whole stack. Metabase is most of that.

## Limitations

Being upfront about what this isn't yet:

- **No single sign-on.** The app has no login, Grafana is anonymous for viewers, "Explore in Metabase"
  needs its own Metabase login, and `/mcp` is open. The production version would put SSO at the gateway,
  use Grafana's auth proxy, and put OAuth on MCP. Locked filters (like `customer_id`) would then come from the
  logged-in user instead of the request.
- **Metabase's full UI can't be embedded** in the open-source edition (it forbids framing). Dashboards are
  embedded, and ad-hoc exploration opens in a new tab.
- **Not built for big data.** Analytics query live views on the app database. There are guardrails (read-only role,
  10-second timeout, connection limit), but past a certain size you'd want the steps under
  [Scalability](#scalability-poc-scope).
- **Slow first boot.** Metabase takes about 5 minutes to migrate and get provisioned the first time. Until then its
  pages show as unavailable, while the rest of the app works.
- **Development secrets.** The default passwords and embed secret in `.env.example` and `docker-compose.yml` are for local use only.
- **Light on automated tests.** There's an end-to-end MCP check (`pnpm --filter mcp smoke`) and I verified the
  flows by hand, but no unit tests or CI.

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
