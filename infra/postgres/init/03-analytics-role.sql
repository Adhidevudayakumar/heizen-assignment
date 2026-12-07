-- Read-only role for the BI tools (Grafana, Metabase) and the MCP server's query tools.
-- They can see the application data but can never modify it.
CREATE ROLE analytics_ro LOGIN PASSWORD 'analytics_ro';

GRANT CONNECT ON DATABASE shop TO analytics_ro;
GRANT USAGE ON SCHEMA public TO analytics_ro;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO analytics_ro;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT ON TABLES TO analytics_ro;
