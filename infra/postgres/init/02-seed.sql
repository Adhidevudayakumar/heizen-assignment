-- Deterministic mock data so dashboards look the same on every fresh boot.
SELECT setseed(0.42);

INSERT INTO products (name, category, price) VALUES
  ('Mechanical Keyboard', 'Electronics', 89.00),
  ('Wireless Mouse',      'Electronics', 29.00),
  ('27" Monitor',         'Electronics', 249.00),
  ('USB-C Hub',           'Electronics', 39.00),
  ('Noise-Cancel Headset','Electronics', 159.00),
  ('Standing Desk',       'Furniture',   399.00),
  ('Ergonomic Chair',     'Furniture',   289.00),
  ('Desk Lamp',           'Furniture',   45.00),
  ('Monitor Arm',         'Furniture',   79.00),
  ('Bookshelf',           'Furniture',   129.00),
  ('Notebook Pack',       'Stationery',  12.00),
  ('Gel Pens (12)',       'Stationery',  9.00),
  ('Planner 2027',        'Stationery',  24.00),
  ('Sticky Notes',        'Stationery',  6.00),
  ('Whiteboard',          'Stationery',  59.00),
  ('Coffee Beans 1kg',    'Pantry',      22.00),
  ('Green Tea Box',       'Pantry',      14.00),
  ('Protein Bars (12)',   'Pantry',      27.00),
  ('Sparkling Water x24', 'Pantry',      18.00),
  ('Trail Mix',           'Pantry',      11.00);

INSERT INTO customers (name, email, region, created_at)
SELECT
  first_name || ' ' || last_name,
  lower(first_name || '.' || last_name || g) || '@example.com',
  (ARRAY['North','South','East','West'])[1 + floor(random() * 4)::int],
  now() - make_interval(days => 30 + floor(random() * 210)::int)  -- signed up 30-240 days ago
FROM generate_series(1, 50) AS g
CROSS JOIN LATERAL (
  SELECT
    (ARRAY['Asha','Ben','Chen','Diya','Elena','Farid','Grace','Hiro','Isla','Jonas'])[1 + floor(random() * 10)::int + 0 * g] AS first_name,
    (ARRAY['Kumar','Lopez','Meyer','Nair','Okafor','Park','Quinn','Rossi','Singh','Tanaka'])[1 + floor(random() * 10)::int + 0 * g] AS last_name
) AS n;

-- 600 orders over the last 90 days (never before the customer signed up);
-- most complete, a few pending/cancelled.
INSERT INTO orders (customer_id, status, created_at)
SELECT
  c.id,
  (ARRAY['completed','completed','completed','completed','shipped','shipped','pending','cancelled'])[1 + floor(random() * 8)::int],
  now() - random() * LEAST(interval '90 days', now() - c.created_at)
FROM (SELECT 1 + floor(random() * 50)::int AS cid FROM generate_series(1, 600)) AS r
JOIN customers c ON c.id = r.cid;

-- 1-3 distinct products per order. "0 * o.id" correlates the subquery so it is re-run per order.
INSERT INTO order_items (order_id, product_id, quantity, unit_price)
SELECT o.id, p.id, 1 + floor(random() * 3)::int, p.price
FROM orders o
CROSS JOIN LATERAL (
  SELECT id, price FROM products
  ORDER BY random() + 0 * o.id
  LIMIT 1 + (o.id % 3)
) AS p;

UPDATE orders o
SET total = s.total
FROM (
  SELECT order_id, SUM(quantity * unit_price) AS total
  FROM order_items GROUP BY order_id
) AS s
WHERE s.order_id = o.id;
