# Analytics modules

The app is organised into **modules** (today `orders` and `customers`; later e.g. `inventory`).
Each module ships its own analytics, and the integration code never needs to change when one is added.

## The convention

A module's analytics are **two kinds of files**, both named after the module:

```
infra/postgres/init/1N-analytics-<module>.sql      SQL views in the `analytics` schema
infra/grafana/dashboards/<module>/*.json           Grafana dashboards, tagged "module:<module>"
```

| Module | Views | Dashboards |
|---|---|---|
| `orders` | `analytics.orders`, `analytics.order_lines` | `orders-overview` |
| `customers` | `analytics.customers` | `customers-overview` |

From those files, the platform does the rest:

| Step | Mechanism |
|---|---|
| Views become readable by BI tools | `ALTER DEFAULT PRIVILEGES … GRANT SELECT … TO analytics_ro` (in `03-analytics-role.sql`) |
| Dashboards load into Grafana | File provisioning, re-scanned every 30 s |
| Each module gets its own Grafana folder | `foldersFromFilesStructure: true` |
| Dashboards appear in the host app, grouped by module | The SPA calls `/grafana/api/search` and groups by the `module:` tag |

## Adding a module's analytics, step by step

Example: a new `inventory` module.

**1. Views:** `infra/postgres/init/12-analytics-inventory.sql`
```sql
CREATE VIEW analytics.stock_levels AS
SELECT p.id AS product_id, p.name, p.category, s.quantity, s.updated_at
FROM products p JOIN stock s ON s.product_id = p.id;
```
Keep views at **fact grain** (one row per event or entity, with a timestamp column),
so dashboards can apply their own time filters and groupings.

**2. Dashboard:** build it in Grafana. Log in as `admin/admin` at http://localhost:8080/grafana/,
use the *Shop DB (analytics)* datasource, then **Export → Export as JSON** and save it to
`infra/grafana/dashboards/inventory/inventory-overview.json`. In the JSON, make sure that:
- `"uid"` is a stable, readable id (e.g. `inventory-overview`). It appears in URLs and embeds.
- `"tags"` contains `"module:inventory"`.
- Panel datasources reference `{"type": "grafana-postgresql-datasource", "uid": "shop-db"}`.

**3. Apply.**
- Dashboard JSON only: nothing to do. Grafana picks it up within ~30 s and it appears in the app.
- New views: init scripts only run on an **empty** database. Either run the SQL by hand
  (`docker compose exec -T postgres psql -U app -d shop < infra/postgres/init/12-analytics-inventory.sql`)
  or reset with `pnpm db:reset` followed by `pnpm stack`.

No React, nginx or Grafana configuration changes are needed.

## Why views, not raw tables

- **Stable contract:** dashboards depend on `analytics.*`, not on how the app stores data.
- **Least privilege:** `analytics_ro` cannot read `public.*` at all.
- **One definition, many consumers:** Grafana, Metabase (stage 3) and the MCP query tools (stage 4) all read the same views,
  so "revenue" means the same thing everywhere (for example, cancelled orders are excluded once, in the view, via `counts_as_revenue`).
