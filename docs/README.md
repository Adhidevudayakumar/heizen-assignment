# Documentation

| Doc | What it covers |
|---|---|
| [Architecture](architecture.md) | Components, request routing, data access, key decisions, limitations |
| [Analytics modules](analytics-modules.md) | The per-module convention: how an app module ships its own analytics |
| [Grafana integration](grafana-integration.md) | How Grafana is run, provisioned, embedded and extended |
| [Metabase integration](metabase-integration.md) | How Metabase is run, provisioned via API, embedded with signed tokens, and scoped per context |
| [MCP integration](mcp-integration.md) | The MCP server: tools, connecting AI clients, design, guardrails, verification |

## Build roadmap

The POC is built in stages. Each stage leaves the stack runnable with `docker compose up --build`.

| Stage | Scope | Status |
|---|---|---|
| 1. Base app | React host shell, NestJS API, Postgres (schema + mock data), nginx gateway | ✅ Done |
| 2. Grafana | Grafana under `/grafana`, provisioned datasource + per-module dashboards, embedded in the host app (full dashboards + single panel on Home) | ✅ Done |
| 3. Metabase + app UX | Metabase under `/metabase` with API-signed embeds; Orders/Customers screens with a create-order flow and analytics filtered to the page | ✅ Done |
| 4. MCP | MCP server exposing app data + analytics (Grafana/Metabase) as tools for AI clients, plus fault isolation | ✅ Done |
| 5. Wrap-up | Final architecture diagram, README polish, demo walkthrough | ⏳ Next |

### Stage 2: what was built
- `analytics` Postgres schema with one SQL file of views per module (`orders`, `customers`).
- `analytics_ro` role narrowed to the `analytics` schema only, with no access to raw app tables.
- Grafana 13.3.2 service: served from the `/grafana` sub-path, embedding allowed, anonymous read-only viewers.
- Datasource and dashboards provisioned from files. Each dashboard folder maps to a Grafana folder and a `module:<name>` tag.
- Host app: Grafana page discovers dashboards at runtime and groups them by module, with time range and deep links.
  The Home page embeds a single Grafana panel as a native chart.
- App UI routes moved to `/analytics/grafana` and `/analytics/metabase`, so they don't collide with the tools' own `/grafana/*` and `/metabase/*` paths.

### Stage 3: what was built
**Metabase**
- Metabase 0.65.8 OSS under `/metabase` (prefix stripped by nginx), with its own `metabase` database. JVM capped at 1 GB.
- `metabase-setup` one-shot service: provisions admin, DB connection (`analytics_ro`), and per-module collections, questions and dashboards from `infra/metabase/modules/*.json`. Idempotent.
- **Static embedding signed by the API** (`/api/analytics/metabase/...`): the secret stays server-side, and filters are *editable* or *locked*.
  *Customer 360* locks `customer_id`. Metabase rejects tokens without it and URL overrides.
- Metabase page: module tabs (discovered via the API), region filter, "Explore in Metabase ↗".

**App UX (making it feel like one product)**
- **Write path:** `POST /api/orders` (transactional, server-side prices, validation) and `POST /api/orders/simulate`.
  Orders page with a *New order* form and a *Simulate 5 orders* button. Grafana panels reload immediately, and embeds auto-refresh (Grafana 30 s, Metabase 60 s).
- **Context passed into analytics:** Orders page region → Grafana `var-region`; Customer page → Metabase `customer_id` (locked).
  Grafana dashboards gained `region` and `category` variables.
- New screens: Orders, Customers, Customer detail. Grouped navigation (App / Analytics). Loading states for every embed.

**Platform fixes**
- nginx resolves upstreams per request (Docker DNS), so a recreated container no longer leaves the gateway returning 502.
- `analytics.order_lines` now carries `customer_id` and `region`.

### Stage 4: what was built
**MCP server** (`apps/mcp`, served at `/mcp`): see [mcp-integration.md](mcp-integration.md)
- Streamable HTTP, stateless, official TypeScript SDK. Connect with `claude mcp add --transport http shoplens http://localhost:8080/mcp`.
- 11 tools in three groups:
  - **App:** summary, orders, customers, products, and `create_order` (the only write; can be switched off);
  - **Analytics:** schema and read-only SQL;
  - **Dashboards:** list Grafana and Metabase dashboards, and read a Grafana panel's or a Metabase dashboard's data with filters.
- Plus resource `shoplens://analytics/schema` and prompt `business_review`.
- Thin adapter: writes go through the API, SQL runs as `analytics_ro`, Grafana and Metabase numbers come from their own query paths. Modules are discovered, not hardcoded.
- Layered SQL guardrails: role scope, read-only, 10 s timeout, a single statement, 500-row cap.
- App page **AI assistant** (`/ai`): live tool catalogue from `/mcp/info`, connect snippets, example questions.
- `pnpm --filter mcp smoke`: an end-to-end test with the official MCP client (all tools plus the guardrail rejections).

**Fault isolation** (see [architecture.md](architecture.md#fault-isolation))
- The gateway depends only on the API. Grafana, Metabase and MCP can be down or booting without blocking the app.
- Friendly "temporarily unavailable" notice inside iframes, and a JSON 503 for `/api` and `/mcp`, instead of nginx's 502 page.
- `analytics_ro` role guardrails (`statement_timeout`, read-only default, connection limit) protect the app DB from every analytics consumer.
