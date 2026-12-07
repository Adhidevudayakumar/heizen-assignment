import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../database/database.service.js';

/**
 * Read-side queries over the shop domain. These same functions are what the
 * MCP server will expose as tools in a later stage.
 */
@Injectable()
export class ShopService {
  constructor(private readonly db: DatabaseService) {}

  listCustomers() {
    return this.db.query(
      `SELECT id, name, email, region, created_at FROM customers ORDER BY id`,
    );
  }

  listProducts() {
    return this.db.query(
      `SELECT id, name, category, price FROM products ORDER BY category, name`,
    );
  }

  listOrders(limit: number) {
    return this.db.query(
      `SELECT o.id, o.status, o.total, o.created_at,
              c.id AS customer_id, c.name AS customer_name, c.region
         FROM orders o
         JOIN customers c ON c.id = o.customer_id
        ORDER BY o.created_at DESC
        LIMIT $1`,
      [limit],
    );
  }

  /** Headline KPIs over the last `days` days (cancelled orders excluded from revenue). */
  async summary(days: number) {
    const [totals] = await this.db.query<{
      revenue: number;
      orders: number;
      avg_order_value: number;
      customers: number;
    }>(
      `SELECT COALESCE(SUM(total) FILTER (WHERE status <> 'cancelled'), 0)        AS revenue,
              COUNT(*)::int                                                       AS orders,
              COALESCE(ROUND(AVG(total) FILTER (WHERE status <> 'cancelled'), 2), 0) AS avg_order_value,
              COUNT(DISTINCT customer_id)::int                                    AS customers
         FROM orders
        WHERE created_at >= now() - make_interval(days => $1)`,
      [days],
    );

    const topProducts = await this.db.query(
      `SELECT p.id, p.name, p.category,
              SUM(oi.quantity)::int               AS units,
              SUM(oi.quantity * oi.unit_price)    AS revenue
         FROM order_items oi
         JOIN orders o   ON o.id = oi.order_id
         JOIN products p ON p.id = oi.product_id
        WHERE o.status <> 'cancelled'
          AND o.created_at >= now() - make_interval(days => $1)
        GROUP BY p.id
        ORDER BY revenue DESC
        LIMIT 5`,
      [days],
    );

    return { days, ...totals, topProducts };
  }
}
