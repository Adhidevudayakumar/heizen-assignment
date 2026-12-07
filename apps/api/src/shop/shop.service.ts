import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { DatabaseService } from '../database/database.service.js';

export const ORDER_STATUSES = ['pending', 'shipped', 'completed', 'cancelled'] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export interface NewOrder {
  customer_id: number;
  status?: OrderStatus;
  items: { product_id: number; quantity: number }[];
}

/**
 * Shop domain: the "existing application". These same functions are what the
 * MCP server will expose as tools in a later stage.
 */
@Injectable()
export class ShopService {
  constructor(private readonly db: DatabaseService) {}

  listCustomers(region?: string) {
    return this.db.query(
      `SELECT c.id, c.name, c.email, c.region, c.created_at,
              COUNT(o.id)::int AS order_count,
              MAX(o.created_at) AS last_order_at
         FROM customers c
         LEFT JOIN orders o ON o.customer_id = c.id
        WHERE ($1::text IS NULL OR c.region = $1)
        GROUP BY c.id
        ORDER BY c.name`,
      [region ?? null],
    );
  }

  async getCustomer(id: number) {
    const [customer] = await this.db.query(
      `SELECT id, name, email, region, created_at FROM customers WHERE id = $1`,
      [id],
    );
    if (!customer) throw new NotFoundException(`customer ${id} not found`);
    const orders = await this.db.query(
      `SELECT id, status, total, created_at FROM orders
        WHERE customer_id = $1 ORDER BY created_at DESC LIMIT 20`,
      [id],
    );
    return { ...customer, orders };
  }

  listProducts() {
    return this.db.query(
      `SELECT id, name, category, price FROM products ORDER BY category, name`,
    );
  }

  listOrders(limit: number, region?: string) {
    return this.db.query(
      `SELECT o.id, o.status, o.total, o.created_at,
              c.id AS customer_id, c.name AS customer_name, c.region
         FROM orders o
         JOIN customers c ON c.id = o.customer_id
        WHERE ($2::text IS NULL OR c.region = $2)
        ORDER BY o.created_at DESC
        LIMIT $1`,
      [limit, region ?? null],
    );
  }

  /** Creates an order in one transaction; prices come from the catalogue, not the client. */
  async createOrder(input: NewOrder) {
    const status = input.status ?? 'pending';
    if (!Number.isInteger(input.customer_id)) throw new BadRequestException('customer_id must be an integer');
    if (!ORDER_STATUSES.includes(status)) throw new BadRequestException(`status must be one of ${ORDER_STATUSES.join(', ')}`);
    if (!Array.isArray(input.items) || input.items.length === 0) throw new BadRequestException('items must be a non-empty array');
    for (const item of input.items) {
      if (!Number.isInteger(item.product_id) || !Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > 100) {
        throw new BadRequestException('each item needs an integer product_id and a quantity of 1-100');
      }
    }

    return this.db.transaction(async (q) => {
      const [customer] = await q(`SELECT id FROM customers WHERE id = $1`, [input.customer_id]);
      if (!customer) throw new BadRequestException(`customer ${input.customer_id} does not exist`);

      const [order] = await q<{ id: number }>(
        `INSERT INTO orders (customer_id, status) VALUES ($1, $2) RETURNING id`,
        [input.customer_id, status],
      );
      for (const item of input.items) {
        const inserted = await q(
          `INSERT INTO order_items (order_id, product_id, quantity, unit_price)
           SELECT $1, id, $3, price FROM products WHERE id = $2
           RETURNING id`,
          [order!.id, item.product_id, item.quantity],
        );
        if (inserted.length === 0) throw new BadRequestException(`product ${item.product_id} does not exist`);
      }
      const [created] = await q(
        `UPDATE orders o
            SET total = (SELECT SUM(quantity * unit_price) FROM order_items WHERE order_id = o.id)
          WHERE o.id = $1
          RETURNING id, customer_id, status, total, created_at`,
        [order!.id],
      );
      return created;
    });
  }

  /** Demo helper: creates `count` random orders "now", so dashboards visibly move. */
  async simulateOrders(count: number) {
    const customers = await this.db.query<{ id: number }>(`SELECT id FROM customers`);
    const products = await this.db.query<{ id: number }>(`SELECT id FROM products`);
    const pick = <T>(xs: T[]) => xs[Math.floor(Math.random() * xs.length)]!;
    const statuses: OrderStatus[] = ['completed', 'completed', 'completed', 'shipped', 'pending'];

    const created = [];
    for (let i = 0; i < count; i++) {
      const lines = 1 + Math.floor(Math.random() * 3);
      const productIds = new Set(Array.from({ length: lines }, () => pick(products).id));
      created.push(
        await this.createOrder({
          customer_id: pick(customers).id,
          status: pick(statuses),
          items: [...productIds].map((product_id) => ({ product_id, quantity: 1 + Math.floor(Math.random() * 3) })),
        }),
      );
    }
    return created;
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
