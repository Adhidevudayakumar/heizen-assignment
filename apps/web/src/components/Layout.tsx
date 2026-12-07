import { useEffect, useState } from 'react';
import { NavLink, Outlet } from 'react-router';
import { api } from '../api';

const NAV = [
  { to: '/', label: 'Home', hint: 'App overview' },
  { to: '/analytics/grafana', label: 'Grafana', hint: 'Operational dashboards' },
  { to: '/analytics/metabase', label: 'Metabase', hint: 'Self-serve analytics' },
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
          {NAV.map((item) => (
            <NavLink key={item.to} to={item.to} end className="nav-item">
              <span className="nav-label">{item.label}</span>
              <span className="nav-hint">{item.hint}</span>
            </NavLink>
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
