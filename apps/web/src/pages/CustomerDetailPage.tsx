import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router';
import { api, money, shortDate, type CustomerDetail, type MetabaseDashboard } from '../api';
import { MetabaseDashboardFrame } from '../components/MetabaseEmbed';

/**
 * Customer page with contextual analytics: a Metabase dashboard whose
 * customer_id is LOCKED in a token signed by our API, so the embed can only
 * ever show this customer.
 */
export function CustomerDetailPage() {
  const id = Number(useParams().id);
  const [customer, setCustomer] = useState<CustomerDetail | null>(null);
  const [dashboard, setDashboard] = useState<MetabaseDashboard | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setCustomer(null);
    api.customer(id).then(setCustomer, (e: Error) => setError(e.message));
  }, [id]);

  useEffect(() => {
    // Discover the dashboard that takes a customer context, rather than hardcoding an id.
    api.metabaseDashboards().then(
      (ds) => setDashboard(ds.find((d) => d.lockedParams.includes('customer_id')) ?? null),
      () => setDashboard(null),
    );
  }, []);

  if (error) return <div className="error">{error}</div>;
  if (!customer) return <div className="muted">Loading…</div>;

  return (
    <>
      <header className="page-header">
        <Link to="/customers" className="muted small">← Customers</Link>
        <h1>{customer.name}</h1>
        <p className="muted">{customer.email} · {customer.region} · customer since {new Date(customer.created_at).toLocaleDateString()}</p>
      </header>

      <section className="card embedded-chart">
        <div className="card-head">
          <h2>Customer analytics</h2>
          <span className="muted small">Powered by Metabase · scoped to this customer by a signed token</span>
        </div>
        {dashboard === undefined && <div className="muted">Loading…</div>}
        {dashboard === null && <div className="muted">No customer dashboard is provisioned in Metabase.</div>}
        {dashboard && (
          <MetabaseDashboardFrame dashboardId={dashboard.id} params={{ customer_id: id }} title={`${customer.name} analytics`} height={620} />
        )}
      </section>

      <section className="card">
        <h2>Recent orders</h2>
        <table>
          <thead>
            <tr><th>#</th><th>When</th><th>Status</th><th className="num">Total</th></tr>
          </thead>
          <tbody>
            {customer.orders.map((o) => (
              <tr key={o.id}>
                <td className="muted">{o.id}</td>
                <td className="muted">{shortDate(o.created_at)}</td>
                <td><span className={`badge ${o.status}`}>{o.status}</span></td>
                <td className="num">{money(o.total)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </>
  );
}
