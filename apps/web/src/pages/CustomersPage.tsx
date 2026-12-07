import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { api, shortDate, type Customer } from '../api';
import { RegionSelect } from '../components/RegionSelect';

export function CustomersPage() {
  const [search, setSearch] = useSearchParams();
  const region = search.get('region') ?? '';
  const [customers, setCustomers] = useState<Customer[] | null>(null);

  useEffect(() => {
    setCustomers(null);
    api.customers(region || undefined).then(setCustomers);
  }, [region]);

  return (
    <>
      <header className="page-header row">
        <div>
          <h1>Customers</h1>
          <p className="muted">Open a customer to see their analytics (Metabase, scoped to that customer)</p>
        </div>
        <div className="toolbar">
          <RegionSelect value={region} onChange={(r) => setSearch(r ? { region: r } : {}, { replace: true })} />
        </div>
      </header>

      <div className="card">
        {!customers ? (
          <div className="muted">Loading…</div>
        ) : (
          <table>
            <thead>
              <tr><th>Name</th><th>Email</th><th>Region</th><th className="num">Orders</th><th>Last order</th></tr>
            </thead>
            <tbody>
              {customers.map((c) => (
                <tr key={c.id}>
                  <td><Link to={`/customers/${c.id}`}>{c.name}</Link></td>
                  <td className="muted">{c.email}</td>
                  <td>{c.region}</td>
                  <td className="num">{c.order_count}</td>
                  <td className="muted">{c.last_order_at ? shortDate(c.last_order_at) : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}
