# Documentation

| Doc | What it covers |
|---|---|
| [Architecture](architecture.md) | Components, request routing, data access, key decisions, limitations |
| [Analytics modules](analytics-modules.md) | The per-module convention: how an app module ships its own analytics |
| [Grafana integration](grafana-integration.md) | How Grafana is run, provisioned, embedded and extended |
| Metabase integration | _Stage 3_ |
| MCP integration | _Stage 4_ |

## Build roadmap

The POC is built in stages. Each stage leaves the stack runnable with `docker compose up --build`.

| Stage | Scope | Status |
|---|---|---|
| 1. Base app | React host shell, NestJS API, Postgres (schema + mock data), nginx gateway | ✅ Done |
| 2. Grafana | Grafana under `/grafana`, provisioned datasource + per-module dashboards, embedded in the host app (full dashboards + single panel on Home) | ✅ Done |
| 3. Metabase | Metabase under `/metabase`, connected to the same analytics views, embedded in the host app | ⏳ Next |
| 4. MCP | MCP server exposing app data + analytics (Grafana/Metabase) as tools for AI clients | ⏳ Planned |
| 5. Wrap-up | Final architecture diagram, README polish, demo walkthrough | ⏳ Planned |

### Stage 2: what was built
- `analytics` Postgres schema with one SQL file of views per module (`orders`, `customers`).
- `analytics_ro` role narrowed to the `analytics` schema only, with no access to raw app tables.
- Grafana 13.3.2 service: served from the `/grafana` sub-path, embedding allowed, anonymous read-only viewers.
- Datasource and dashboards provisioned from files. Each dashboard folder maps to a Grafana folder and a `module:<name>` tag.
- Host app: Grafana page discovers dashboards at runtime and groups them by module, with time range and deep links.
  The Home page embeds a single Grafana panel as a native chart.
- App UI routes moved to `/analytics/grafana` and `/analytics/metabase`, so they don't collide with the tools' own `/grafana/*` and `/metabase/*` paths.
