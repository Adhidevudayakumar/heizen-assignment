import { useEffect, useState } from 'react';
import { NavLink, Outlet } from 'react-router';
import { api } from '../api';

const NAV = [
  {
    section: 'App',
    items: [
      { to: '/', label: 'Home', hint: 'Overview' },
      { to: '/orders', label: 'Orders', hint: 'Create & track orders' },
      { to: '/customers', label: 'Customers', hint: 'Customer analytics' },
    ],
  },
  {
    section: 'Analytics',
    items: [
      { to: '/analytics/grafana', label: 'Grafana', hint: 'Operational dashboards' },
      { to: '/analytics/metabase', label: 'Metabase', hint: 'Interactive analytics' },
    ],
  },
  {
    section: 'AI',
    items: [{ to: '/ai', label: 'AI assistant', hint: 'MCP server & tools' }],
  },
];

export function Layout() {
  const [apiUp, setApiUp] = useState<boolean | null>(null);

  useEffect(() => {
    api.health().then(() => setApiUp(true), () => setApiUp(false));
  }, []);

  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand">
          <span className="brand-mark">◆</span> ShopLens
        </div>
        <nav>
          {NAV.map(({ section, items }) => (
            <div key={section} className="nav-section">
              <span className="nav-section-title">{section}</span>
              {items.map((item) => (
                <NavLink key={item.to} to={item.to} end={item.to === '/'} className="nav-item">
                  <span className="nav-label">{item.label}</span>
                  <span className="nav-hint">{item.hint}</span>
                </NavLink>
              ))}
            </div>
          ))}
        </nav>
        <div className="sidebar-footer">
          <span className={`dot ${apiUp === null ? '' : apiUp ? 'ok' : 'down'}`} />
          API {apiUp === null ? 'checking…' : apiUp ? 'connected' : 'unreachable'}
        </div>
      </aside>
      <main className="content">
        <Outlet />
      </main>
    </div>
  );
}
