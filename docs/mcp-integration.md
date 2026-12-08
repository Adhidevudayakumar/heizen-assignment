# MCP integration

ShopLens exposes the application and its analytics to AI assistants (Claude, Cursor, any MCP client)
through an **MCP server** (`apps/mcp`). An assistant can answer *"how did the West region do this week
and why?"* by combining app data, ad-hoc analytics SQL, and the numbers from the very Grafana panels and
Metabase dashboards the humans look at. It can also act, by creating an order.

| | |
|---|---|
| Endpoint | `http://localhost:8080/mcp` (through the gateway, same origin as the app) |
| Transport | Streamable HTTP (MCP spec), **stateless**, JSON responses |
| SDK | `@modelcontextprotocol/sdk` 1.32 (TypeScript), Express, `zod` schemas |
| In-app page | http://localhost:8080/ai lists the tools live and gives copy-paste connect commands |
| Catalogue (plain JSON) | `GET /mcp/info` · health: `GET /mcp/health` |

## Connect a client

```sh
# Claude Code
claude mcp add --transport http shoplens http://localhost:8080/mcp

# Try every tool in a browser UI
npx @modelcontextprotocol/inspector     # Transport: Streamable HTTP, URL: http://localhost:8080/mcp
```

Clients configured with JSON (Claude Desktop, Cursor and others):

```json
{ "mcpServers": { "shoplens": { "type": "http", "url": "http://localhost:8080/mcp" } } }
```

Then ask, for example:
- *"How did sales do in the West region this week, and which category drove it?"*
- *"Pull the Revenue by category panel from Grafana for the last 30 days."*
- *"Show me Customer 360 for customer 7 and summarise their buying pattern."*
- *"Which customers signed up in the last 60 days but haven't ordered yet?"*
- *"Create a completed order for customer 7: one 27" monitor."*

## What it exposes

### Tools

| Group | Tool | What it does | Backed by |
|---|---|---|---|
| App | `get_sales_summary(days)` | Revenue, orders, AOV, active customers, top products | `GET /api/stats/summary` |
| App | `list_orders(limit?, region?)` | Recent orders | `GET /api/orders` |
| App | `list_customers(region?)` | Customers with order counts | `GET /api/customers` |
| App | `get_customer(customer_id)` | One customer and their recent orders | `GET /api/customers/:id` |
| App | `list_products()` | Catalogue (ids for `create_order`) | `GET /api/products` |
| App | `create_order(customer_id, status?, items)` | **Write.** Creates a real order | `POST /api/orders` |
| Analytics | `describe_analytics_schema()` | The `analytics.*` views and columns | `information_schema` (role `analytics_ro`) |
| Analytics | `query_analytics(sql)` | One read-only `SELECT` over `analytics.*` | Postgres, role `analytics_ro` |
| Dashboards | `list_dashboards()` | All Grafana and Metabase dashboards by module, with variables, panels, filters, required context and in-app links | Grafana search API · app API |
| Dashboards | `get_grafana_panel_data(dashboard_uid, panel_id, from?, region?, category?)` | The data behind one Grafana panel, with dashboard variables applied | Grafana `/api/ds/query` |
| Dashboards | `get_metabase_dashboard_data(dashboard_id, region?, days?, category?, customer_id?)` | Every card of a Metabase dashboard, with filters applied | App API signs the embed → Metabase embed API |

Every tool carries MCP annotations (`readOnlyHint`, `destructiveHint`, `openWorldHint`), so clients can
auto-approve reads and ask before `create_order`. Results are JSON and include **in-app links**, for example
`http://localhost:8080/customers/7` or the Grafana page pre-filtered to the region, so the assistant can send
the user to the right screen.

### Resource and prompt
- **Resource** `shoplens://analytics/schema`: the analytics views and columns, for clients that attach context.
- **Prompt** `business_review(days, region?)`: a ready-made "write a business review" workflow that chains
  the summary, Grafana and Metabase tools and ends with links.

## Design: a thin adapter, not a second backend

```mermaid
flowchart LR
  client([AI client]) -- "POST /mcp (JSON-RPC)" --> gw[nginx gateway]
  gw --> mcp[MCP server<br/>apps/mcp]
  mcp -- "HTTP: same endpoints as the UI" --> api[NestJS api]
  mcp -- "role analytics_ro: read-only, analytics.* only" --> ana[(analytics.* views)]
  mcp -- "/api/search, /api/ds/query" --> grafana[Grafana]
  mcp -- "signed embed via api, then /api/embed/*" --> metabase[Metabase]
  api --> pub[(public.* tables)]
```

The MCP server owns **no business logic and no privileged credentials**. Each capability reuses the path a human already uses:

| Capability | Same path as… | Consequence |
|---|---|---|
| Create order | The Orders page form (`POST /api/orders`) | Same validation, transaction and catalogue prices. An AI-created order shows up in Grafana and Metabase like any other. |
| Ad-hoc SQL | Grafana and Metabase (`analytics_ro`) | Can never see raw tables or write, enforced by Postgres, not by prompt wording |
| Grafana data | The embedded panel | Uses the panel's own SQL and datasource, so the AI reports **the same numbers** as the chart |
| Metabase data | The embedded dashboard (API-signed token) | No Metabase admin credentials in the MCP server. Locked filters such as `customer_id` are enforced by Metabase. |

**Module scalability.** Nothing is hardcoded per module. `list_dashboards` discovers Grafana dashboards by their
`module:` tag and Metabase dashboards by module collection, and `describe_analytics_schema` reads the
`analytics` schema. A new module's views and dashboards ([analytics-modules.md](analytics-modules.md)) become
available to AI clients automatically.

**Stateless transport.** Each POST creates a fresh server and transport (`sessionIdGenerator: undefined`).
No session affinity: the service can be restarted or scaled horizontally, and a crash affects one request.

## Guardrails on `query_analytics`

Layered, so no single check is load-bearing:

1. **Postgres role** `analytics_ro`: `SELECT` on `analytics.*` only. Raw tables → `permission denied`.
2. **Role settings** (`03-analytics-role.sql`): `default_transaction_read_only = on`, `statement_timeout = 10s`,
   `CONNECTION LIMIT 40`. These protect Grafana and Metabase too.
3. **Per query:** `BEGIN READ ONLY` plus `SET LOCAL statement_timeout`.
4. **Single statement:** extended query protocol, so `SELECT 1; DROP …` is a syntax error. There's also a
   `SELECT`/`WITH` prefix check for a clear error message.
5. **Result size:** wrapped as `SELECT * FROM (…) q LIMIT 501` and capped at 500 rows, flagged `truncated`.

Writes are limited to `create_order` and can be switched off with `MCP_ALLOW_WRITES=false`
(e.g. `MCP_ALLOW_WRITES=false docker compose up -d mcp`). The tool then refuses with a clear message.

## Verification

`pnpm --filter mcp smoke` (or `node apps/mcp/scripts/smoke.mjs [url]`) connects with the official MCP client,
lists tools, resources and prompts, calls every tool, and checks that the guardrails reject bad input. Last run:

```
11 tools · resource shoplens://analytics/schema · prompt business_review
ok  get_sales_summary … list_orders … list_customers … get_customer … list_products
ok  describe_analytics_schema · query_analytics (revenue by category)
ok  list_dashboards · get_grafana_panel_data (Revenue by category, West, 30d)
ok  get_metabase_dashboard_data (Orders explorer, East, 30d) · (Customer 360, customer 7)
ok  create_order → write flowed through: orders today 17 → 18
-- guardrails (expected to fail):
ERR SELECT * FROM public.orders          → permission denied for table orders
ERR DELETE FROM analytics.orders         → Only a single SELECT … is allowed
ERR SELECT 1; DROP TABLE orders          → syntax error at or near ";"
ERR SELECT pg_sleep(15)                  → canceling statement due to statement timeout
ERR create_order(customer 9999)          → 400 customer 9999 does not exist
ERR Customer 360 without customer_id     → 400 "customer_id" is required
```

## Configuration

| Env var | Default (in Docker) | Purpose |
|---|---|---|
| `API_URL` | `http://api:3000/api` | App API |
| `GRAFANA_URL` | `http://grafana:3000/grafana` | Grafana (anonymous viewer, like the embeds) |
| `METABASE_URL` | `http://metabase:3000` | Metabase public embed endpoints |
| `ANALYTICS_DATABASE_URL` | `postgres://analytics_ro:…@postgres:5432/shop` | Read-only analytics role |
| `PUBLIC_URL` | `http://localhost:8080` | Base for the in-app links returned to the AI |
| `MCP_ALLOW_WRITES` | `true` | `false` disables `create_order` |

Local development: `pnpm --filter mcp dev` runs on :3100 and reaches everything through the gateway at :8080.

## Adding a tool

Add a `tool(...)` call in `apps/mcp/src/server.ts`: a name, a title, a group, `readOnly`, a description written
*for the model* (say when to use it), a zod input schema, and a handler that calls an existing backend in
`backends.ts`. It appears automatically in `tools/list`, `/mcp/info` and the app's AI page.

## Limitations

- **No auth on `/mcp`.** It's the same trust model as the rest of the POC (anonymous Grafana viewer, no app login).
  In production, put OAuth in front (MCP's authorization spec), derive identity from the token, and forward it to
  the API so writes and locked Metabase params are tied to a user, not to tool arguments.
- **Locked params come from tool arguments.** `customer_id` is enforced by Metabase, but which customer the
  assistant may ask for isn't. The fix is the same as for the UI: derive it from the user's session.
- **No streaming or progress notifications.** Every tool returns within seconds, so JSON responses keep it simple.
- **Windows/WSL note:** if `localhost:8080` resets connections from Node-based clients, use `http://127.0.0.1:8080/mcp`.
  On some setups `wslrelay.exe` listens on `[::1]:8080`.
