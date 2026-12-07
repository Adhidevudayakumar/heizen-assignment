# Analytics modules

The app is organised into **modules** (today `orders` and `customers`; later e.g. `inventory`).
Each module ships its own analytics, and the integration code never needs to change when one is added.

## The convention

A module's analytics are **three kinds of files**, all named after the module:

```
infra/postgres/init/1N-analytics-<module>.sql      SQL views in the `analytics` schema
infra/grafana/dashboards/<module>/*.json           Grafana dashboards, tagged "module:<module>"
infra/metabase/modules/<module>.json               Metabase questions + dashboards (spec format: metabase-integration.md)
```

| Module | Views | Grafana | Metabase |
|---|---|---|---|
| `orders` | `analytics.orders`, `analytics.order_lines` | `orders-overview` (vars: region, category) | Orders explorer (filters: days, region, category) |
| `customers` | `analytics.customers` | `customers-overview` (var: region) | Customers explorer (region) · Customer 360 (customer_id, locked) |

From those files, the platform does the rest:

| Step | Mechanism |
|---|---|
| Views become readable by BI tools | `ALTER DEFAULT PRIVILEGES … GRANT SELECT … TO analytics_ro` (in `03-analytics-role.sql`) |
| Dashboards load into Grafana | File provisioning, re-scanned every 30 s. Each module directory becomes a Grafana folder. |
| Dashboards load into Metabase | `metabase-setup` creates a collection per module (description `module:<name>`), plus its questions and dashboards |
| Dashboards appear in the host app, grouped by module | Grafana: the SPA calls `/grafana/api/search` and groups by tag. Metabase: the SPA calls `/api/analytics/metabase/dashboards`, which groups by collection. |
| Context dashboards land on the right page | A Metabase dashboard with a **locked** param (e.g. `customer_id`) is shown on the page that owns that context (the Customer page), not in the generic list |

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

**2. Grafana dashboard:** build it in Grafana (log in as `admin/admin` at http://localhost:8080/grafana/,
datasource *Shop DB (analytics)*), then **Export → Export as JSON** to
`infra/grafana/dashboards/inventory/inventory-overview.json`. Make sure that:
- `"uid"` is stable and readable (e.g. `inventory-overview`). It appears in URLs and embeds.
- `"tags"` contains `"module:inventory"`.
- Panel datasources reference `{"type": "grafana-postgresql-datasource", "uid": "shop-db"}`.
- Filterable panels use a variable (`AND category IN ($category)`), so the app can pass context via `var-category=…`.

**3. Metabase dashboard:** add `infra/metabase/modules/inventory.json` (see the
[spec format](metabase-integration.md#module-spec-format)). Mark a parameter `"embed": "locked"` if it must be set by the app,
for example a per-product dashboard.

**4. Apply.**
- Grafana JSON: nothing to do. It is picked up within ~30 s.
- Metabase JSON: `docker compose run --rm metabase-setup` (add `-e MB_SETUP_FORCE=true` to recreate existing dashboards).
- New views: init scripts only run on an **empty** database. Either run the SQL by hand
  (`docker compose exec -T postgres psql -U app -d shop < infra/postgres/init/12-analytics-inventory.sql`)
  or reset with `pnpm db:reset` followed by `pnpm stack`.

No React, NestJS, nginx or tool configuration changes are needed.

## Why views, not raw tables

- **Stable contract:** dashboards depend on `analytics.*`, not on how the app stores data.
- **Least privilege:** `analytics_ro` cannot read `public.*` at all.
- **One definition, many consumers:** Grafana, Metabase and the MCP query tools (stage 4) all read the same views,
  so "revenue" means the same thing everywhere (for example, cancelled orders are excluded once, in the view, via `counts_as_revenue`).
