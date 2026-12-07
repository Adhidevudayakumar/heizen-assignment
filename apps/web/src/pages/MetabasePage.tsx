import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';
import { api, type MetabaseDashboard } from '../api';
import { MetabaseDashboardFrame } from '../components/MetabaseEmbed';
import { RegionSelect } from '../components/RegionSelect';

/**
 * Metabase microfrontend. Dashboards are discovered via our API (module
 * collections in Metabase) and embedded with tokens our API signs.
 * Dashboards that need a context (locked params, e.g. Customer 360) are not
 * listed here; they are embedded on the page that owns that context.
 */
export function MetabasePage() {
  const [dashboards, setDashboards] = useState<MetabaseDashboard[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useSearchParams();

  useEffect(() => {
    api.metabaseDashboards().then(
      (ds) => setDashboards(ds.filter((d) => d.lockedParams.length === 0)),
      (e: Error) => setError(e.message),
    );
  }, []);

  if (error) return <div className="error">Metabase is unreachable: {error}</div>;
  if (!dashboards) return <div className="muted">Loading dashboards…</div>;
  if (dashboards.length === 0) return <div className="muted">No module dashboards are provisioned in Metabase.</div>;

  const selected = dashboards.find((d) => String(d.id) === search.get('d')) ?? dashboards[0]!;
  const region = search.get('region') ?? '';
  const update = (patch: Record<string, string>) =>
    setSearch((prev) => {
      const next = { ...Object.fromEntries(prev), ...patch };
      if (!next.region) delete next.region;
      return next;
    }, { replace: true });

  const modules = [...new Set(dashboards.map((d) => d.module))];

  return (
    <div className="embed-page">
      <header className="page-header row">
        <div>
          <h1>{selected.name}</h1>
          <p className="muted">Metabase · module <strong>{selected.module}</strong> · {selected.description}</p>
        </div>
        <div className="toolbar">
          {selected.editableParams.includes('region') && <RegionSelect value={region} onChange={(r) => update({ region: r })} />}
          <a className="button" href={selected.appUrl} target="_blank" rel="noreferrer" title="Full Metabase: ask new questions, drill down (requires Metabase login)">
            Explore in Metabase ↗
          </a>
        </div>
      </header>

      <nav className="module-tabs">
        {modules.map((module) => (
          <div key={module} className="module-group">
            <span className="module-name">{module}</span>
            {dashboards.filter((d) => d.module === module).map((d) => (
              <button key={d.id} className={`tab ${d.id === selected.id ? 'active' : ''}`} onClick={() => update({ d: String(d.id) })}>
                {d.name}
              </button>
            ))}
          </div>
        ))}
      </nav>

      <MetabaseDashboardFrame className="fill" dashboardId={selected.id} params={{ region }} title={selected.name} />
    </div>
  );
}
