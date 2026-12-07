-- Module: customers — analytics views.
-- One row per customer with lifetime metrics (cancelled orders excluded).

CREATE VIEW analytics.customers AS
SELECT
  c.id                                                         AS customer_id,
  c.name,
  c.region,
  c.created_at                                                 AS signed_up_at,
  MIN(o.created_at)                                            AS first_order_at,
  MAX(o.created_at)                                            AS last_order_at,
  COUNT(o.id) FILTER (WHERE o.status <> 'cancelled')::int      AS order_count,
  COALESCE(SUM(o.total) FILTER (WHERE o.status <> 'cancelled'), 0) AS lifetime_value
FROM customers c
LEFT JOIN orders o ON o.customer_id = c.id
GROUP BY c.id;
