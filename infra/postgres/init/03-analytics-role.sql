-- Analytics access layer.
--
-- * `analytics` schema: one set of views per app module (see 1x-analytics-*.sql).
--   Views are the stable contract between the app's tables and every analytics
--   consumer (Grafana, Metabase, MCP). If an app table changes, only the view changes.
-- * `analytics_ro` role: read-only, and it can ONLY see the `analytics` schema,
--   never the raw application tables.

CREATE SCHEMA analytics;

CREATE ROLE analytics_ro LOGIN PASSWORD 'analytics_ro';
GRANT CONNECT ON DATABASE shop TO analytics_ro;
GRANT USAGE ON SCHEMA analytics TO analytics_ro;
GRANT SELECT ON ALL TABLES IN SCHEMA analytics TO analytics_ro;

-- Any view a module adds later is readable automatically.
ALTER DEFAULT PRIVILEGES IN SCHEMA analytics GRANT SELECT ON TABLES TO analytics_ro;
