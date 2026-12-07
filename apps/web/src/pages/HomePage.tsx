import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { api, money, type Order, type Summary } from '../api';
import { GrafanaPanelFrame } from '../components/GrafanaEmbed';

export function HomePage() {
  const [summary, setSummary] = useState<Summary | null>(null);
  const [orders, setOrders] = useState<Order[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([api.summary(30), api.orders(10)])
      .then(([s, o]) => {
        setSummary(s);
        setOrders(o);
      })
      .catch((e: Error) => setError(e.message));
  }, []);

  if (error) return <div className="error">Could not load data: {error}</div>;
  if (!summary) return <div className="muted">Loading…</div>;

  const kpis = [
    { label: 'Revenue', value: money(summary.revenue) },
    { label: 'Orders', value: summary.orders.toLocaleString() },
    { label: 'Avg order value', value: money(summary.avg_order_value) },
    { label: 'Active customers', value: summary.customers.toLocaleString() },
  ];

  return (
    <>
      <header className="page-header">
        <h1>Overview</h1>
        <p className="muted">Last {summary.days} days · live from the application database</p>
      </header>

      <section className="kpis">
        {kpis.map((k) => (
          <div key={k.label} className="card kpi">
            <div className="kpi-label">{k.label}</div>
            <div className="kpi-value">{k.value}</div>
          </div>
        ))}
      </section>

      <section className="card embedded-chart">
        <div className="card-head">
          <h2>Daily revenue</h2>
          <Link to="/analytics/grafana?d=orders-overview&from=now-30d" className="muted small">
            Powered by Grafana · open dashboard →
          </Link>
        </div>
        {/* A single Grafana panel used as a native chart on our own page. */}
        <GrafanaPanelFrame uid="orders-overview" panelId={5} range={{ from: 'now-30d' }} title="Daily revenue" />
      </section>

      <section className="grid-2">
        <div className="card">
          <h2>Top products</h2>
          <table>
            <thead>
              <tr><th>Product</th><th>Category</th><th className="num">Units</th><th className="num">Revenue</th></tr>
            </thead>
            <tbody>
              {summary.topProducts.map((p) => (
                <tr key={p.id}>
                  <td>{p.name}</td>
                  <td className="muted">{p.category}</td>
                  <td className="num">{p.units}</td>
                  <td className="num">{money(p.revenue)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="card">
          <h2>Recent orders</h2>
          <table>
            <thead>
              <tr><th>#</th><th>Customer</th><th>Status</th><th className="num">Total</th></tr>
            </thead>
            <tbody>
              {orders.map((o) => (
                <tr key={o.id}>
                  <td className="muted">{o.id}</td>
                  <td>{o.customer_name}</td>
                  <td><span className={`badge ${o.status}`}>{o.status}</span></td>
                  <td className="num">{money(o.total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
