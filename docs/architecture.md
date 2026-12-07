# Architecture

## Overview

ShopLens is a small "existing application" (a shop: customers, products, orders) that is
extended with analytics. Grafana, and later Metabase, are integrated as **microfrontends**:
they run as their own services but are presented inside the host app's shell, behind one gateway, on one origin.

```mermaid
flowchart LR
  user([Browser])

  subgraph gateway["nginx gateway  :8080  (single origin)"]
    r1["/  → React SPA"]
    r2["/api/*  → api"]
    r3["/grafana/*  → grafana"]
    r4["/metabase/*  → metabase (stage 3)"]
  end

  subgraph app["Host application"]
    web["React SPA<br/>shell + pages"]
    api["NestJS API"]
  end

  grafana["Grafana 13<br/>(stateless, provisioned)"]
  metabase["Metabase<br/>(stage 3)"]
  mcp["MCP server<br/>(stage 4)"]

  subgraph db["Postgres  db=shop"]
    pub[("public.*<br/>app tables")]
    ana[("analytics.*<br/>module views")]
  end

  user --> gateway
  r1 --> web
  r2 --> api
  r3 --> grafana
  r4 -.-> metabase
  web -. "iframe /grafana/d/...?kiosk" .-> r3

  api -- "role: app (read/write)" --> pub
  grafana -- "role: analytics_ro (read-only)" --> ana
  metabase -. "analytics_ro" .-> ana
  mcp -.-> api
  mcp -.-> ana
  ana -- "views over" --> pub
```

## Components

| Component | Tech | Responsibility |
|---|---|---|
| **gateway** | nginx 1.27 | Single entry point. Serves the SPA and reverse-proxies every other component by path. |
| **web** | React 19, Vite, React Router | Host shell: navigation, the app's own pages, and embedding of the analytics tools. |
| **api** | NestJS 12 (ESM), `pg` | The application's REST API (`/api/*`). Owns writes to the app tables. |
| **postgres** | Postgres 17 | The application database. Schema, mock data and analytics views are created by `infra/postgres/init/*.sql` on first boot. |
| **grafana** | Grafana 13.3.2 | Operational dashboards. Fully provisioned from `infra/grafana/`. See [grafana-integration.md](grafana-integration.md). |

## Routing: one origin for everything

| Path | Goes to | Notes |
|---|---|---|
| `/`, `/analytics/*` | React SPA | `try_files … /index.html` for client-side routing |
| `/api/*` | `api:3000` | |
| `/grafana/*` | `grafana:3000` | Grafana runs with `serve_from_sub_path`, so the prefix is passed through. WebSocket upgrade enabled (Grafana Live). |
| `/metabase/*` | _stage 3_ | |

The app's own pages live under `/analytics/<tool>`, and the tools themselves live under `/<tool>/`.
The two never collide, so a page refresh always lands in the right place.

**Why one origin matters.** When Grafana is served from the same scheme, host and port as the app:
- the iframe is same-origin, so there are no third-party-cookie or `SameSite` problems, and Grafana's session cookie just works;
- the SPA can call Grafana's HTTP API directly (`/grafana/api/search`) without CORS;
- there is one URL to deploy, secure (TLS) and put SSO in front of.

## Data access

```
public.*        app tables       ← api (role: app, read/write)
   │ views
analytics.*     module views     ← grafana / metabase / MCP query tools (role: analytics_ro, read-only)
```

- **The app's tables are not a public API.** Analytics consumers read the `analytics` schema, which has one SQL file of views per app module.
  If an app table changes, the module's views change with it, and dashboards keep working.
- **`analytics_ro`** can only `SELECT` from `analytics.*`. Raw tables return `permission denied`.
  Default privileges make every future view readable automatically.
- See [analytics-modules.md](analytics-modules.md) for the convention.

## Key decisions

| Decision | Alternatives considered | Why |
|---|---|---|
| **iframe embedding** of Grafana (kiosk mode, plus single-panel `d-solo` URLs) | `@grafana/scenes` (only runs *inside* Grafana as a plugin); rendering charts ourselves from the Grafana API | The approach Grafana officially supports for external apps. Grafana stays upgradeable independently, and kiosk mode hides its chrome so it reads as part of our app. |
| **Path-based routing on one origin** | Subdomains (`grafana.example.com`) | Avoids cross-origin cookie and iframe issues. Simplest to secure. |
| **Provisioning as code** (datasource + dashboards from files) | Configure Grafana through its UI | Reproducible on every machine and reviewable in git. Grafana itself is stateless, so it can be recreated or replicated freely. |
| **SQL views as the analytics contract** | Point BI tools at raw tables | Decouples dashboards from the app schema and gives a least-privilege boundary. |
| **Runtime dashboard discovery** (`module:<name>` tags) | Hardcode dashboard IDs in React | Adding a module's dashboards needs no frontend change. |
| **Plain SQL in the API** (`pg`, no ORM) | TypeORM / Prisma | The schema is owned by SQL init scripts. One source of truth, and less machinery for a POC. |

## Limitations and assumptions (POC)

- **Auth:** the host app has no login. Grafana allows anonymous **Viewer** access (plus `admin/admin` for editing).
  In production, put SSO in front of the gateway and use Grafana's [auth proxy](https://grafana.com/docs/grafana/latest/setup-grafana/configure-security/configure-authentication/auth-proxy/).
  nginx would pass the authenticated user in a header, so users get per-user permissions with no second login.
- **Secrets** (DB passwords, Grafana admin) are inline in `docker-compose.yml` for convenience. In production they would come from a secret store.
- **Grafana is stateless** (internal SQLite, no volume). Everything that matters is provisioned. Ad-hoc UI changes are lost on restart, by design.
- **Mock data** is generated relative to `now()`, so dashboards always show the last ~90 days of activity.
- **Single instance of everything.** No HA or scaling configuration.
