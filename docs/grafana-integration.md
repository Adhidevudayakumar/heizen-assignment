# Grafana integration

Grafana is not a library inside the React app. It is a **separate server** (`grafana/grafana:13.3.2`)
that we run, configure from files, and present inside the host app as a microfrontend.

```
browser ── /analytics/grafana (React page)
              └─ <iframe src="/grafana/d/orders-overview?kiosk&from=now-30d">
                                  │
           nginx /grafana/* ──► grafana:3000 ──(analytics_ro)──► postgres  analytics.*
```

## 1. Running Grafana behind the gateway

`docker-compose.yml` → service `grafana`:

| Setting (env var) | Value | Why |
|---|---|---|
| `GF_SERVER_ROOT_URL` | `http://localhost:8080/grafana/` | Grafana generates links and redirects for this public URL. Override the host with `PUBLIC_URL`. |
| `GF_SERVER_SERVE_FROM_SUB_PATH` | `true` | Grafana serves itself under `/grafana`, so nginx proxies without rewriting paths. |
| `GF_SECURITY_ALLOW_EMBEDDING` | `true` | Drops `X-Frame-Options: deny` so the host app can iframe it. |
| `GF_AUTH_ANONYMOUS_ENABLED` / `_ORG_ROLE` | `true` / `Viewer` | POC auth: anyone can view, nobody can edit without logging in. |
| `GF_SECURITY_ADMIN_USER` / `_PASSWORD` | `admin` / `admin` | For building and editing dashboards. |
| `GF_USERS_DEFAULT_THEME` | `light` | Matches the host app. |

nginx (`infra/nginx/nginx.conf`):
- `location /grafana/ { proxy_pass http://grafana:3000; }`. No trailing slash on `proxy_pass`, so the `/grafana` prefix is kept.
- `Host $http_host` preserves the port. Grafana checks `Origin` against `Host` on write requests, so dropping the port breaks login and saves.
- WebSocket upgrade headers for Grafana Live.

Compose health checks make the gateway wait until Grafana answers `/grafana/api/health`.

## 2. Connecting to the application database

`infra/grafana/provisioning/datasources/shop-db.yml` defines one datasource:

- type `grafana-postgresql-datasource` (Grafana 11+ id for the core Postgres plugin)
- `uid: shop-db`. Dashboards reference this stable id.
- user **`analytics_ro`**, which can read only the `analytics` schema views (see [analytics-modules.md](analytics-modules.md)).

Panels use Grafana's SQL macros so the dashboard time picker drives the query:

```sql
SELECT $__timeGroupAlias(created_at, '1d', 0), SUM(total) AS revenue
FROM analytics.orders
WHERE counts_as_revenue AND $__timeFilter(created_at)
GROUP BY 1 ORDER BY 1
```

## 3. Dashboards as code

`infra/grafana/provisioning/dashboards/modules.yml` loads every JSON file under `infra/grafana/dashboards/`:

- `foldersFromFilesStructure: true` makes each module directory a Grafana folder.
- `allowUiUpdates: false`: git is the source of truth (edit in the UI, export, commit).
- `updateIntervalSeconds: 30`: changed or added files are picked up without a restart.

| Dashboard (uid) | Module | Panels |
|---|---|---|
| `orders-overview` | orders | Revenue, Orders, AOV, Cancellation rate · Daily revenue (id 5) · Orders by status · Revenue by category / region · Top products |
| `customers-overview` | customers | Total / new customers, Avg LTV, Avg orders per customer · New customers per week · Customers by region · Top customers |

Panel `id`s are kept stable because single-panel embeds reference them.

**Variables (app context).** `orders-overview` has `region` and `category` variables, and `customers-overview` has `region`.
They are query variables over the analytics views, multi-select with "All" as the default, and panels filter with `AND region IN ($region)`.
The host app sets them through the URL (`var-region=West`). That's how the Orders page's region selector flows into its embedded panels.

**Refresh.** Dashboards auto-refresh every 30 s (`"refresh": "30s"`, also passed as `refresh=30s` on embed URLs).
The Orders page also reloads its panels immediately after the user creates an order.

## 4. Embedding in the host app

All Grafana-specific frontend code is in `apps/web/src/grafana.ts` and `apps/web/src/components/GrafanaEmbed.tsx`.

| Embed | URL | Used on |
|---|---|---|
| Full dashboard | `/grafana/d/<uid>?orgId=1&theme=light&from=…&to=now&var-region=…&kiosk` | **Grafana** page (`/analytics/grafana`), with a region selector |
| Single panel | `/grafana/d-solo/<uid>?orgId=1&panelId=<id>&from=…&var-region=…` | **Home** ("Daily revenue") and **Orders** (daily revenue + revenue by category, filtered by the page's region) |
| Open in Grafana | `/grafana/d/<uid>?…` (no kiosk, new tab) | Button on the Grafana page |

`kiosk` hides Grafana's navigation and header, so the dashboard reads as part of our page.

**Runtime discovery.** The Grafana page calls `GET /grafana/api/search?type=dash-db`. This is the same origin, so it needs no CORS.
It keeps dashboards tagged `module:<name>` and renders tabs grouped by module.
The selected dashboard and time range are in the URL (`/analytics/grafana?d=orders-overview&from=now-30d`), so views are linkable.

React components:
```tsx
<GrafanaDashboardFrame uid="orders-overview" range={{ from: 'now-30d' }} vars={{ region }} title="Orders" />
<GrafanaPanelFrame uid="orders-overview" panelId={5} range={{ from: 'now-30d' }} vars={{ region }} title="Daily revenue" reloadKey={n} />
```

## 5. Local development

`pnpm dev` runs Vite on :5173, which proxies `/grafana` and `/metabase` to the gateway (`http://localhost:8080`, WebSockets included).
Keep the Docker stack running (`docker compose up -d`) while developing the frontend.

## 6. Verification

What was checked when this stage was built:

| Check | Result |
|---|---|
| Datasource health (`/grafana/api/datasources/uid/shop-db/health`) | `Database Connection OK` |
| Anonymous dashboard search | Both module dashboards returned with `module:` tags |
| Every panel query, via `/grafana/api/ds/query` | All 16 return rows |
| Anonymous panel query (as the browser does it) | 200 with data |
| `/grafana/d/...?kiosk` and `/grafana/d-solo/...` | 200, no `X-Frame-Options` header |
| Dashboard file edited while running | Reloaded within 30 s, no restart |
| `analytics_ro` on `public.orders` | `permission denied` |

## 7. Troubleshooting

| Symptom | Cause / fix |
|---|---|
| iframe shows "refused to connect" | `GF_SECURITY_ALLOW_EMBEDDING` not set, or Grafana is reached on a different origin than the app |
| Redirect loop or assets 404 under `/grafana` | `GF_SERVER_ROOT_URL` and `SERVE_FROM_SUB_PATH` must both be set. `proxy_pass` must have **no** trailing slash. |
| "origin not allowed" on login or save | nginx must send `Host $http_host` (with port) |
| Panels say "relation does not exist" | The views were added after the DB was created. Run the SQL by hand or `pnpm db:reset`. |
| New dashboard not showing in the app | Missing `module:<name>` tag, or wait ~30 s for provisioning to rescan |

## 8. Production notes (not done in the POC)

- **Auth proxy SSO:** `GF_AUTH_PROXY_ENABLED=true`, with nginx forwarding the authenticated user (`X-WEBAUTH-USER`). Disable anonymous access.
- **Shared Grafana DB** (Postgres or MySQL) to run several Grafana replicas behind the gateway.
- **Dashboards generated from code** (Grafana Foundation SDK) once there are many modules, instead of hand-exported JSON.
- **Pin and upgrade deliberately:** Grafana's dashboard schema and plugin ids change across majors.
