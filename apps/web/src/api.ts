// Same-origin API client: nginx (or the Vite dev proxy) routes /api to NestJS.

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
  status: 'pending' | 'shipped' | 'completed' | 'cancelled';
  total: number;
  created_at: string;
  customer_id: number;
  customer_name: string;
  region: string;
}

async function get<T>(path: string): Promise<T> {
  const res = await fetch(`/api${path}`);
  if (!res.ok) throw new Error(`${res.status} ${res.statusText} — GET /api${path}`);
  return res.json() as Promise<T>;
}

export const api = {
  health: () => get<{ status: string }>('/health'),
  summary: (days = 30) => get<Summary>(`/stats/summary?days=${days}`),
  orders: (limit = 10) => get<Order[]>(`/orders?limit=${limit}`),
};

export const money = (n: number) =>
  n.toLocaleString(undefined, { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
