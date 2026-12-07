import { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { api, money, shortDate, type Order } from '../api';
import { GrafanaPanelFrame } from '../components/GrafanaEmbed';
import { NewOrderForm } from '../components/NewOrderForm';
import { RegionSelect } from '../components/RegionSelect';

/**
 * The app's own Orders screen. Analytics are part of the page, not a separate
 * product: the region chosen here is passed into the embedded Grafana panels,
 * and creating an order refreshes them immediately.
 */
export function OrdersPage() {
  const [search, setSearch] = useSearchParams();
  const region = search.get('region') ?? '';
  const [orders, setOrders] = useState<Order[]>([]);
  const [reloadKey, setReloadKey] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);
  const [simulating, setSimulating] = useState(false);

  const loadOrders = useCallback(() => api.orders(15, region || undefined).then(setOrders), [region]);
  useEffect(() => void loadOrders(), [loadOrders]);

  const afterWrite = (message: string) => {
    setNotice(message);
    setReloadKey(Date.now()); // reload embedded panels now instead of waiting for their 30s refresh
    void loadOrders();
  };

  async function simulate() {
    setSimulating(true);
    try {
      const created = await api.simulateOrders(5);
      afterWrite(`Simulated ${created.length} orders worth ${money(created.reduce((s, o) => s + o.total, 0))}.`);
    } finally {
      setSimulating(false);
    }
  }

  const vars = { region };
  const range = { from: 'now-30d' };

  return (
    <>
      <header className="page-header row">
        <div>
          <h1>Orders</h1>
          <p className="muted">{region ? `${region} region` : 'All regions'} · charts are live Grafana panels filtered to this view</p>
        </div>
        <div className="toolbar">
          <RegionSelect value={region} onChange={(r) => setSearch(r ? { region: r } : {}, { replace: true })} />
          <button className="button" onClick={simulate} disabled={simulating}>
            {simulating ? 'Simulating…' : 'Simulate 5 orders'}
          </button>
          <Link className="button" to={`/analytics/grafana?d=orders-overview${region ? `&region=${region}` : ''}`}>
            Full dashboard →
          </Link>
        </div>
      </header>

      {notice && <div className="notice">{notice} Charts refreshed.</div>}

      <section className="grid-2 charts">
        <div className="card">
          <h2>Daily revenue · last 30 days</h2>
          <GrafanaPanelFrame uid="orders-overview" panelId={5} range={range} vars={vars} title="Daily revenue" reloadKey={reloadKey} />
        </div>
        <div className="card">
          <h2>Revenue by category · last 30 days</h2>
          <GrafanaPanelFrame uid="orders-overview" panelId={7} range={range} vars={vars} title="Revenue by category" reloadKey={reloadKey} />
        </div>
      </section>

      <section className="orders-layout">
        <div className="card">
          <h2>Recent orders</h2>
          <table>
            <thead>
              <tr><th>#</th><th>When</th><th>Customer</th><th>Region</th><th>Status</th><th className="num">Total</th></tr>
            </thead>
            <tbody>
              {orders.map((o) => (
                <tr key={o.id}>
                  <td className="muted">{o.id}</td>
                  <td className="muted">{shortDate(o.created_at)}</td>
                  <td><Link to={`/customers/${o.customer_id}`}>{o.customer_name}</Link></td>
                  <td>{o.region}</td>
                  <td><span className={`badge ${o.status}`}>{o.status}</span></td>
                  <td className="num">{money(o.total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <NewOrderForm region={region} onCreated={(o) => afterWrite(`Order #${o.id} created (${money(o.total)}).`)} />
      </section>
    </>
  );
}
