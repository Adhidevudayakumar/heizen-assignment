# Architecture

## Overview

ShopLens is a small "existing application" (a shop: customers, products, orders) that is
extended with analytics. Grafana and Metabase are integrated as **microfrontends**:
they run as their own services but are presented inside the host app's shell, behind one gateway, on one origin.
They also appear *inside the app's own screens* (Orders, Customer pages), filtered to what the user is looking at.
An **MCP server** exposes the same app and analytics capabilities to AI assistants.

![ShopLens architecture](architecture.svg)

### Detailed diagram

The same system with every connection labelled (Mermaid: renders on GitHub, or in VS Code with a Mermaid preview extension):

```mermaid
flowchart LR
  user([Browser])
  ai([AI client<br/>Claude, Cursor, …])

  subgraph gateway["nginx gateway  :8080  (single origin)"]
    r1["/, /orders, /customers, /analytics/*  → React SPA"]
    r2["/api/*  → api"]
    r3["/grafana/*  → grafana"]
    r4["/metabase/*  → metabase"]
    r5["/mcp  → mcp"]
  end

  subgraph app["Host application"]
    web["React SPA<br/>shell + pages"]
    api["NestJS API<br/>shop + analytics modules"]
  end

  grafana["Grafana 13<br/>(stateless, file-provisioned)"]
  metabase["Metabase 0.65<br/>(API-provisioned)"]
  setup["metabase-setup<br/>(one-shot)"]
  mcp["MCP server<br/>(stateless, Streamable HTTP)"]

  subgraph db["Postgres"]
    pub[("shop: public.*<br/>app tables")]
    ana[("shop: analytics.*<br/>module views")]
    mbdb[("metabase db<br/>Metabase state")]
  end

  user --> gateway
  ai -- "MCP over HTTP" --> gateway
  r1 --> web
  r2 --> api
  r3 --> grafana
  r4 --> metabase
  r5 --> mcp
  web -. "iframe /grafana/d/…?kiosk&var-region=…" .-> r3
  web -. "iframe /metabase/embed/dashboard/&lt;signed JWT&gt;" .-> r4
  web -- "GET embed URL" --> api

  api -- "role: app (read/write)" --> pub
  api -- "admin API + signs embed JWTs" --> metabase
  setup -- "REST: collections, questions, dashboards" --> metabase
  grafana -- "role: analytics_ro (read-only)" --> ana
  metabase -- "role: analytics_ro (read-only)" --> ana
  metabase --> mbdb
  mcp -- "same endpoints as the UI" --> api
  mcp -- "role: analytics_ro" --> ana
  mcp -- "panel queries" --> grafana
  mcp -- "embed API (token signed by api)" --> metabase
  ana -- "views over" --> pub
```

## Components

| Component | Tech | Responsibility |
|---|---|---|
| **gateway** | nginx 1.27 | Single entry point. Serves the SPA and reverse-proxies every other component by path. Resolves containers via Docker DNS per request. |
| **web** | React 19, Vite, React Router | Host shell and the app's pages (Home, Orders, Customers). Embeds Grafana and Metabase. |
| **api** | NestJS 12 (ESM), `pg` | `/api/*`: shop reads and writes (orders), plus the analytics module that lists Metabase dashboards and **signs embed tokens**. |
| **postgres** | Postgres 17 | `shop` database (app tables and `analytics` views) and the separate `metabase` database. Created by `infra/postgres/init/*.sql` on first boot. |
| **grafana** | Grafana 13.3.2 | Operational dashboards. Provisioned from files. See [grafana-integration.md](grafana-integration.md). |
| **metabase** | Metabase 0.65.8 OSS | Interactive dashboards via static (signed) embedding. See [metabase-integration.md](metabase-integration.md). |
| **metabase-setup** | Node 24 (one-shot) | Provisions Metabase from `infra/metabase/modules/*.json` through its REST API. Idempotent. |
| **mcp** | Node 24, `@modelcontextprotocol/sdk`, Express | `/mcp`: 11 tools, a resource and a prompt for AI clients. A thin adapter over the api, the analytics views, Grafana and Metabase. See [mcp-integration.md](mcp-integration.md). |

## Routing: one origin for everything

| Path | Goes to | Notes |
|---|---|---|
| `/`, `/orders`, `/customers/*`, `/analytics/*`, `/ai` | React SPA | `try_files … /index.html` for client-side routing |
| `/api/*` | `api:3000` | |
| `/grafana/*` | `grafana:3000` | Grafana runs with `serve_from_sub_path`, so the prefix is passed through. WebSocket upgrade enabled. |
| `/metabase/*` | `metabase:3000` | Prefix **stripped** (Metabase can't serve from a sub-path). `MB_SITE_URL` makes its links include `/metabase`. |
| `/mcp` | `mcp:3100` | MCP Streamable HTTP (JSON-RPC over POST). Buffering off. `/mcp/info` is a plain-JSON catalogue for the app's AI page. |

The app's own pages live under `/analytics/<tool>`, and the tools themselves live under `/<tool>/`, so they never collide.

**Why one origin matters.** When the tools are served from the same scheme, host and port as the app:
- iframes are same-origin, so there are no third-party-cookie or `SameSite` problems;
- the SPA can call Grafana's API (`/grafana/api/search`) directly, without CORS;
- there is one URL to deploy, secure (TLS) and put SSO in front of.

## How analytics show up in the app

| Where | Tool | Context passed in | Mechanism |
|---|---|---|---|
| Home · Daily revenue | Grafana panel | — | `d-solo` single-panel iframe |
| Orders · 2 charts | Grafana panels | selected **region** | `var-region=West` (dashboard variable) |
| Grafana page | Grafana dashboards | region, time range | kiosk iframe, dashboards discovered by `module:` tag |
| Metabase page | Metabase dashboards | region (editable filter) | signed embed, dashboards discovered by module collection |
| Customer page · Customer 360 | Metabase dashboard | **customer_id (locked)** | signed embed. The token pins the customer, and Metabase rejects changes. |

### Live data flow (create → analyse)

```
Orders page "Create order" / "Simulate 5 orders"
   → POST /api/orders (transaction: order + items, prices from catalogue)
   → public.orders / order_items
   → analytics.* views (no ETL, read live)
   → Grafana panels reload immediately (and auto-refresh every 30 s)
   → Metabase embeds auto-refresh every 60 s
```

Verified: one order created through the API moved Grafana's "orders in the last hour" 0 → 1 and Metabase's "Orders (last day)" 12 → 13.
An order created by an AI client through MCP's `create_order` follows exactly the same path.

## Fault isolation

Each tool is an independent service. Losing one degrades only its own area:

| Down | What still works | What the user sees |
|---|---|---|
| Grafana | App, Metabase, MCP (except Grafana tools) | Grafana iframes show *"This analytics tool is temporarily unavailable… the rest of ShopLens keeps working"* |
| Metabase | App, Grafana, MCP (except Metabase tools) | Same notice in Metabase iframes. The Metabase page shows an inline error. |
| MCP | Everything in the browser | `/mcp` returns a JSON 503. The AI page says the server is unreachable. |
| API | Grafana and Metabase dashboards (they read Postgres directly) | App pages show errors. Signed Metabase embeds can't be issued. |

How:
- The gateway's `depends_on` is the **API only**, so a slow or failed Grafana or Metabase doesn't stop the app from booting.
- nginx resolves upstreams per request, so a restarted container is picked up without reloading the gateway.
- `error_page 502 503 504` per location serves a friendly HTML notice (iframes) or a JSON 503 (`/api`, `/mcp`) instead of nginx's bare 502.

Verified by stopping `grafana` and `mcp`: `/`, `/api/*` and `/metabase/*` returned 200, `/grafana/*` returned the notice, `/mcp/info` a JSON 503.

## Data access

```
public.*        app tables       ← api (role: app, read/write)
   │ views
analytics.*     module views     ← grafana / metabase / mcp (role: analytics_ro, read-only)
```

- **The app's tables are not a public API.** Analytics consumers read the `analytics` schema, one SQL file of views per app module.
- **`analytics_ro`** can only `SELECT` from `analytics.*`. Raw tables return `permission denied`.
  The role is also read-only by default, with `statement_timeout = 10s` and `CONNECTION LIMIT 40`, so no analytics consumer (including AI-written SQL) can starve the app.
- See [analytics-modules.md](analytics-modules.md) for the convention.

## Key decisions

| Decision | Alternatives considered | Why |
|---|---|---|
| **iframe embedding** (Grafana kiosk / `d-solo`, Metabase static embeds) | `@grafana/scenes` (only runs inside Grafana); Metabase SDK (paid); drawing charts ourselves | The officially supported, OSS way to embed each tool. Each tool stays independently upgradeable. |
| **Path-based routing on one origin** | Subdomains | Avoids cross-origin cookie and iframe issues. Simplest to secure. |
| **Metabase embeds signed by our API** | Public links; anonymous access | The backend decides what each viewer may see (locked filters). The secret never reaches the browser. |
| **Provisioning as code** (Grafana files, Metabase setup script) | Configure through the UIs | Reproducible from a clean boot, and reviewable in git |
| **SQL views as the analytics contract** | Point BI tools at raw tables | Decouples dashboards from the app schema. Least-privilege boundary. One definition of "revenue" for every tool. |
| **Runtime discovery** (Grafana `module:` tags, Metabase module collections) | Hardcoded dashboard ids in React | Adding a module's dashboards needs no frontend change |
| **Context passed into embeds** (Grafana variables, Metabase params) | Standalone dashboards only | Analytics follow what the user is looking at, so they read as one product |
| **Plain SQL in the API** (`pg`, no ORM) | TypeORM / Prisma | Schema owned by SQL init scripts. One source of truth. |
| **MCP as a thin adapter** (separate service, reuses api, `analytics_ro`, Grafana and Metabase query paths) | MCP inside the NestJS API; MCP with its own DB access | Same validation and permissions as the UI, and the same numbers as the charts. Deploys and fails independently. |
| **Stateless Streamable HTTP** for MCP | stdio; stateful sessions | Reachable over the network through the same gateway. No session affinity, so it restarts and scales freely. |

## Limitations and assumptions (POC)

- **Auth:** the host app has no login. Grafana allows anonymous **Viewer** access. Metabase embeds are signed, but the locked values come from the request, not from a user session.
  In production: SSO in front of the gateway, Grafana [auth proxy](https://grafana.com/docs/grafana/latest/setup-grafana/configure-security/configure-authentication/auth-proxy/), and locked Metabase params derived from the user's identity.
- **Metabase full UI** can't be iframed in OSS (it sends `X-Frame-Options: DENY`). "Explore in Metabase" opens it in a new tab and requires a Metabase login. Interactive embedding (paid) is the upgrade path.
- **MCP has no auth** (same trust model as the rest of the POC). Production: OAuth on `/mcp` and user identity forwarded to the API. See [mcp-integration.md](mcp-integration.md#limitations).
- **Secrets** (DB passwords, admin logins, embed secret) are inline in `docker-compose.yml` for convenience.
- **Grafana is stateless** (internal SQLite, no volume). Metabase state persists in the `metabase` database on the `pgdata` volume.
- **Mock data** is generated relative to `now()`, so dashboards always show the last ~90 days.
- **Scale:** analytics read live views on the app database. Fine for a POC. At scale, use a read replica, materialized rollups behind the same `analytics.*` names, or a warehouse (see the README).
- **Memory:** the full stack uses about 2 GB (Metabase about 1.1 GB, Grafana about 0.4 GB). First boot takes about 5 minutes.
