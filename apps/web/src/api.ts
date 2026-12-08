// Same-origin API client: nginx (or the Vite dev proxy) routes /api to NestJS.

export const REGIONS = ['North', 'South', 'East', 'West'] as const;
export const ORDER_STATUSES = ['pending', 'shipped', 'completed', 'cancelled'] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export interface Summary {
  days: number;
  revenue: number;
  orders: number;
  avg_order_value: number;
  customers: number;
  topProducts: { id: number; name: string; category: string; units: number; revenue: number }[];
}

export interface Order {
  id: number;
  status: OrderStatus;
  total: number;
  created_at: string;
  customer_id: number;
  customer_name: string;
  region: string;
}

export interface Customer {
  id: number;
  name: string;
  email: string;
  region: string;
  created_at: string;
  order_count: number;
  last_order_at: string | null;
}

export interface CustomerDetail extends Omit<Customer, 'order_count' | 'last_order_at'> {
  orders: Pick<Order, 'id' | 'status' | 'total' | 'created_at'>[];
}

export interface Product {
  id: number;
  name: string;
  category: string;
  price: number;
}

export interface NewOrder {
  customer_id: number;
  status: OrderStatus;
  items: { product_id: number; quantity: number }[];
}

export interface MetabaseDashboard {
  id: number;
  name: string;
  description: string | null;
  module: string;
  editableParams: string[];
  lockedParams: string[];
  appUrl: string;
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(`/api${path}`, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) {
    const err = (await res.json().catch(() => null)) as { message?: string } | null;
    throw new Error(err?.message ?? `${res.status} ${res.statusText} — ${method} /api${path}`);
  }
  return res.json() as Promise<T>;
}

const qs = (params: Record<string, string | number | undefined>) => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== '') p.set(k, String(v));
  const s = p.toString();
  return s ? `?${s}` : '';
};

export const api = {
  health: () => request<{ status: string }>('GET', '/health'),
  summary: (days = 30) => request<Summary>('GET', `/stats/summary${qs({ days })}`),
  orders: (limit = 10, region?: string) => request<Order[]>('GET', `/orders${qs({ limit, region })}`),
  createOrder: (order: NewOrder) => request<Order>('POST', '/orders', order),
  simulateOrders: (count = 5) => request<Order[]>('POST', '/orders/simulate', { count }),
  customers: (region?: string) => request<Customer[]>('GET', `/customers${qs({ region })}`),
  customer: (id: number) => request<CustomerDetail>('GET', `/customers/${id}`),
  products: () => request<Product[]>('GET', '/products'),
  metabaseDashboards: () => request<MetabaseDashboard[]>('GET', '/analytics/metabase/dashboards'),
  metabaseEmbed: (id: number, params: Record<string, string | number | undefined>) =>
    request<{ url: string; expiresAt: string }>('GET', `/analytics/metabase/dashboards/${id}/embed${qs(params)}`),
};

export const money = (n: number) =>
  n.toLocaleString(undefined, { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });

export const shortDate = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });

// ---- MCP server (served by the mcp service at /mcp, not by the Nest API) ----
export interface McpTool {
  name: string;
  title: string;
  description: string;
  group: string;
  readOnly: boolean;
}
export interface McpInfo {
  name: string;
  endpoint: string;
  transport: string;
  writesEnabled: boolean;
  tools: McpTool[];
  resources: string[];
  prompts: string[];
}
export async function mcpInfo(): Promise<McpInfo> {
  const res = await fetch('/mcp/info');
  if (!res.ok) throw new Error(`MCP server returned ${res.status}`);
  return res.json() as Promise<McpInfo>;
}
