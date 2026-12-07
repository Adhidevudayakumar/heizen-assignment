-- Module: orders — analytics views.
-- Fact-grain views (one row per order / per order line) so dashboards can apply
-- their own time filters and groupings.

CREATE VIEW analytics.orders AS
SELECT
  o.id                       AS order_id,
  o.created_at,
  o.status,
  o.total,
  o.status <> 'cancelled'    AS counts_as_revenue,
  c.id                       AS customer_id,
  c.region
FROM orders o
JOIN customers c ON c.id = o.customer_id;

CREATE VIEW analytics.order_lines AS
SELECT
  oi.id                        AS line_id,
  o.id                         AS order_id,
  o.created_at,
  o.status,
  c.id                         AS customer_id,
  c.region,
  p.id                         AS product_id,
  p.name                       AS product_name,
  p.category,
  oi.quantity,
  oi.quantity * oi.unit_price  AS revenue
FROM order_items oi
JOIN orders o    ON o.id = oi.order_id
JOIN customers c ON c.id = o.customer_id
JOIN products p  ON p.id = oi.product_id;
