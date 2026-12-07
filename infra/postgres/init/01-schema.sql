-- Application schema: a small "shop" domain.
-- This is the "existing application database" that Grafana and Metabase will read from.

CREATE TABLE customers (
  id          SERIAL PRIMARY KEY,
  name        TEXT        NOT NULL,
  email       TEXT        NOT NULL UNIQUE,
  region      TEXT        NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE products (
  id        SERIAL PRIMARY KEY,
  name      TEXT          NOT NULL,
  category  TEXT          NOT NULL,
  price     NUMERIC(10,2) NOT NULL CHECK (price >= 0)
);

CREATE TABLE orders (
  id           SERIAL PRIMARY KEY,
  customer_id  INT           NOT NULL REFERENCES customers(id),
  status       TEXT          NOT NULL CHECK (status IN ('pending','shipped','completed','cancelled')),
  total        NUMERIC(12,2) NOT NULL DEFAULT 0,
  created_at   TIMESTAMPTZ   NOT NULL DEFAULT now()
);

CREATE TABLE order_items (
  id          SERIAL PRIMARY KEY,
  order_id    INT           NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  product_id  INT           NOT NULL REFERENCES products(id),
  quantity    INT           NOT NULL CHECK (quantity > 0),
  unit_price  NUMERIC(10,2) NOT NULL
);

CREATE INDEX orders_created_at_idx   ON orders (created_at);
CREATE INDEX orders_customer_id_idx  ON orders (customer_id);
CREATE INDEX order_items_order_idx   ON order_items (order_id);
CREATE INDEX order_items_product_idx ON order_items (product_id);
