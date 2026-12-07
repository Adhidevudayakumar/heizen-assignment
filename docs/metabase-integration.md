# Metabase integration

Metabase is the **interactive, business-user** analytics tool (Grafana covers operational dashboards).
Like Grafana it is a separate server (`metabase/metabase:v0.65.8`), but it is integrated differently:
**our API signs every embed**.

```
browser ── /analytics/metabase or /customers/7 (React)
   │  1. GET /api/analytics/metabase/dashboards/3/embed?customer_id=7
   ▼
NestJS ── 2. signs JWT {resource:{dashboard:3}, params:{customer_id:7}, exp}   (secret never leaves the server)
   │  3. returns /metabase/embed/dashboard/<jwt>#bordered=false&titled=false&refresh=60
   ▼
browser ── <iframe src="/metabase/embed/dashboard/<jwt>">
   ▼
nginx /metabase/* ─► metabase:3000 ── 4. verifies signature, enforces locked params
                                     └─(analytics_ro)─► postgres analytics.*
```

## 1. Embedding options and why static (signed) embedding

| Option | Licence | Verdict |
|---|---|---|
| Public links | OSS | ❌ Anyone with the URL can see it, with no control |
| **Static embedding (signed JWT)** | **OSS** | ✅ **Used.** The backend decides what each embed may show. Filters can be *editable* or *locked*. |
| Interactive embedding / Embedded Analytics SDK | Pro/Enterprise | ❌ Not OSS. The production upgrade path for in-app ad-hoc querying with SSO. |
| iframe the full Metabase UI | OSS | ❌ Metabase sends `X-Frame-Options: DENY` / `frame-ancestors 'none'` for its app routes. We link to it instead ("Explore in Metabase ↗"). |

Verified on v0.65.8: embed routes send `frame-ancestors *` (framable), and app routes send `DENY`.

## 2. Running Metabase behind the gateway

`docker-compose.yml` → service `metabase`:

| Setting | Value | Why |
|---|---|---|
| `MB_DB_*` | `postgres` / db `metabase` | Metabase's own state (users, questions, dashboards) lives in a dedicated database (`04-metabase-db.sql`), separate from shop data. |
| `MB_SITE_URL` | `http://localhost:8080/metabase` | Metabase can't serve from a sub-path itself. nginx strips `/metabase`, and the site URL makes generated links include it. |
| `MB_ENABLE_EMBEDDING_STATIC` | `true` | Turns on static embedding |
| `MB_EMBEDDING_SECRET_KEY` | shared with the API (`METABASE_EMBED_SECRET`) | Used to verify the tokens the API signs |
| `JAVA_OPTS` | `-Xmx1g` | Caps memory (Metabase is a JVM app, about 1.1 GB in practice) |

nginx: `rewrite ^/metabase/(.*)$ /$1 break; proxy_pass http://$metabase;`.
Upstreams are resolved through Docker DNS at request time, so recreating a container never leaves the gateway with a stale IP.

## 3. Provisioning: Metabase as code

Metabase OSS has no file provisioning, so **`infra/metabase/setup.mjs`** drives its REST API.
It runs as the one-shot `metabase-setup` service after Metabase is healthy, and is **idempotent**:

1. First-run setup (admin `admin@shoplens.local` / `Shoplens-admin-1`), or log in.
2. Delete the bundled Sample Database and archive its "Examples" collection.
3. Connect **Shop DB (analytics)** as `analytics_ro`, restricted to the `analytics` schema. Wait for the sync.
4. For each `infra/metabase/modules/<module>.json`: create a **collection** named after the module (description `module:<name>`, which is how the API discovers it),
   then native-SQL **questions**, a **dashboard** with filters wired to the questions, and embedding enabled with each filter set to `enabled` or `locked`.

Existing dashboards are skipped. Set `MB_SETUP_FORCE=true` to recreate them:
`docker compose run --rm -e MB_SETUP_FORCE=true metabase-setup`.

### Module spec format

```jsonc
{
  "module": "customers",
  "description": "…",
  "dashboards": [{
    "name": "Customer 360",
    "parameters": [
      // type: "string/=" or "number/=" · values: dropdown options · embed: "enabled" (viewer can change) | "locked" (set by the API)
      { "slug": "customer_id", "name": "Customer", "type": "number/=", "embed": "locked" }
    ],
    "cards": [{
      "name": "Spend by week", "display": "bar",            // scalar | line | bar | pie | table
      "layout": [0, 3, 14, 6],                                // col, row, width, height (24-column grid)
      "x": ["week"], "y": ["spend"], "currency": ["spend"],   // optional visualisation hints
      // {{slug}} references a parameter; [[ … ]] makes the clause optional
      "sql": "SELECT … FROM analytics.order_lines WHERE customer_id = {{customer_id}} GROUP BY 1"
    }]
  }]
}
```

| Module | Dashboard | Filters |
|---|---|---|
| orders | Orders explorer (9 cards) | `days`, `region`, `category` (editable) |
| customers | Customers explorer (6 cards) | `region` (editable) |
| customers | Customer 360 (5 cards) | `customer_id` (**locked**) |

## 4. The API's role (`apps/api/src/analytics/`)

| Endpoint | Does |
|---|---|
| `GET /api/analytics/metabase/dashboards` | Lists embeddable dashboards in module collections: `{id, name, module, editableParams, lockedParams, appUrl}`. Uses the Metabase admin API server-side (cached 30 s). |
| `GET /api/analytics/metabase/dashboards/:id/embed?region=West&customer_id=7` | Returns a signed embed URL, valid for 60 minutes. **Locked** params go into the token; **editable** ones pre-fill the URL. 400 if a locked param is missing. |

Enforcement, verified against Metabase:
- token without the locked `customer_id` → `You must specify a value for :customer_id in the JWT.`
- overriding it from the URL (`?customer_id=8`) → `You can only specify a value for customer_id in the JWT.`

> **POC note:** the API currently takes locked values from the request. In production they must come from the
> authenticated user (for example their tenant or allowed region). That is the point of signing on the server.

## 5. In the host app

| Where | What |
|---|---|
| **Metabase** page (`/analytics/metabase`) | Dashboards grouped by module (discovered via the API). Region selector pre-fills the `region` filter, and the other filters are usable inside the embed. "Explore in Metabase ↗" opens the full UI for ad-hoc questions. |
| **Customer** page (`/customers/:id`) | *Customer 360* embedded with `customer_id` locked to that customer. The page finds the dashboard by its locked param, not by a hardcoded id. |

`MetabaseDashboardFrame` (`apps/web/src/components/MetabaseEmbed.tsx`) fetches the signed URL, re-signs every 50 minutes, and shows loading and error states.
Embeds auto-refresh every 60 s (`#refresh=60`).

## 6. Verification

| Check | Result |
|---|---|
| Clean boot (`docker compose down -v` then `up`) | Setup runs automatically. Admin, DB, 2 collections and 3 dashboards are created. About 5.5 min on first boot (JVM start and migrations). |
| Re-running setup | No changes (idempotent) |
| Every card of every dashboard via signed embeds | All 20 return data, with and without filters |
| Locked param tampering | Rejected by Metabase (see section 4) |
| Order created in the app | Metabase *Orders* (last day) 12 → 13, revenue +$399 |

## 7. Troubleshooting

| Symptom | Fix |
|---|---|
| Metabase page says "unreachable" right after `up` | Metabase takes 2–5 min to start, and `metabase-setup` runs after it. Check with `docker compose logs -f metabase-setup`. |
| `login failed … has metabase-setup run?` | Setup hasn't completed yet, or its logs show an error |
| Embed shows "Message seems corrupt or manipulated" | The API's `METABASE_EMBED_SECRET` and Metabase's `MB_EMBEDDING_SECRET_KEY` differ. Both come from one compose anchor, so check for overrides. |
| Changed a module JSON | `docker compose run --rm -e MB_SETUP_FORCE=true metabase-setup` |
