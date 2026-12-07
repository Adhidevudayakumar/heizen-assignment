import { useEffect, useState, type FormEvent } from 'react';
import { api, money, ORDER_STATUSES, type Customer, type Order, type OrderStatus, type Product } from '../api';

interface Line {
  product_id: number;
  quantity: number;
}

/** Creates a real order through the app API — it then shows up in Grafana and Metabase. */
export function NewOrderForm({ region, onCreated }: { region: string; onCreated: (order: Order) => void }) {
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [customerId, setCustomerId] = useState<number | ''>('');
  const [status, setStatus] = useState<OrderStatus>('completed');
  const [lines, setLines] = useState<Line[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.customers(region || undefined).then((c) => {
      setCustomers(c);
      setCustomerId(c[0]?.id ?? '');
    });
  }, [region]);

  useEffect(() => {
    api.products().then((p) => {
      setProducts(p);
      if (p[0]) setLines([{ product_id: p[0].id, quantity: 1 }]);
    });
  }, []);

  const price = (id: number) => products.find((p) => p.id === id)?.price ?? 0;
  const total = lines.reduce((sum, l) => sum + price(l.product_id) * l.quantity, 0);
  const setLine = (i: number, patch: Partial<Line>) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)));

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (customerId === '') return;
    setBusy(true);
    setError(null);
    try {
      onCreated(await api.createOrder({ customer_id: customerId, status, items: lines }));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="card order-form" onSubmit={submit}>
      <h2>New order</h2>
      <label>
        Customer
        <select value={customerId} onChange={(e) => setCustomerId(Number(e.target.value))}>
          {customers.map((c) => (
            <option key={c.id} value={c.id}>{c.name} · {c.region}</option>
          ))}
        </select>
      </label>

      {lines.map((line, i) => (
        <div className="line" key={i}>
          <select value={line.product_id} onChange={(e) => setLine(i, { product_id: Number(e.target.value) })} aria-label="Product">
            {products.map((p) => (
              <option key={p.id} value={p.id}>{p.name} · {money(p.price)}</option>
            ))}
          </select>
          <input
            type="number" min={1} max={100} value={line.quantity} aria-label="Quantity"
            onChange={(e) => setLine(i, { quantity: Math.max(1, Number(e.target.value)) })}
          />
          {lines.length > 1 && (
            <button type="button" className="icon" onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))} aria-label="Remove line">×</button>
          )}
        </div>
      ))}
      <button type="button" className="link" onClick={() => setLines((ls) => [...ls, { product_id: products[0]!.id, quantity: 1 }])}>
        + Add product
      </button>

      <label>
        Status
        <select value={status} onChange={(e) => setStatus(e.target.value as OrderStatus)}>
          {ORDER_STATUSES.map((s) => (
            <option key={s} value={s}>{s}</option>
          ))}
        </select>
      </label>

      <div className="form-foot">
        <strong>{money(total)}</strong>
        <button className="primary" disabled={busy || customerId === '' || lines.length === 0}>
          {busy ? 'Creating…' : 'Create order'}
        </button>
      </div>
      {error && <div className="error small">{error}</div>}
    </form>
  );
}
