-- Metabase's own application database (its users, questions, dashboards, settings).
-- Same Postgres server for convenience, but a separate database and owner:
-- Metabase never touches the shop data except through the analytics_ro connection.
CREATE ROLE metabase LOGIN PASSWORD 'metabase';
CREATE DATABASE metabase OWNER metabase;
