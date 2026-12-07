import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';
import { GrafanaDashboardFrame } from '../components/GrafanaEmbed';
import { RegionSelect } from '../components/RegionSelect';
import { listModuleDashboards, openInGrafanaUrl, type GrafanaDashboard } from '../grafana';

const RANGES = [
  { label: 'Last 7 days', from: 'now-7d' },
  { label: 'Last 30 days', from: 'now-30d' },
  { label: 'Last 90 days', from: 'now-90d' },
  { label: 'Last 6 months', from: 'now-180d' },
];

/**
 * Grafana microfrontend. Dashboards are discovered from Grafana at runtime and
 * grouped by app module, so nothing here changes when a module adds dashboards.
 * State lives in the URL (?d=<uid>&from=now-30d) so views are linkable.
 */
export function GrafanaPage() {
  const [modules, setModules] = useState<Map<string, GrafanaDashboard[]> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useSearchParams();

  useEffect(() => {
    listModuleDashboards().then(setModules, (e: Error) => setError(e.message));
  }, []);

  if (error) return <div className="error">Grafana is unreachable: {error}</div>;
  if (!modules) return <div className="muted">Loading dashboards…</div>;

  const all = [...modules.values()].flat();
  if (all.length === 0) return <div className="muted">No module dashboards are provisioned.</div>;

  const selected = all.find((d) => d.uid === search.get('d')) ?? all[0]!;
  const from = search.get('from') ?? 'now-30d';
  const region = search.get('region') ?? '';
  const vars = { region };
  const update = (patch: Record<string, string>) =>
    setSearch((prev) => {
      const next = { ...Object.fromEntries(prev), ...patch };
      if (!next.region) delete next.region;
      return next;
    }, { replace: true });

  return (
    <div className="embed-page">
      <header className="page-header row">
        <div>
          <h1>{selected.title}</h1>
          <p className="muted">Grafana · module <strong>{selected.module}</strong></p>
        </div>
        <div className="toolbar">
          <RegionSelect value={region} onChange={(r) => update({ region: r })} />
          <select value={from} onChange={(e) => update({ from: e.target.value })} aria-label="Time range">
            {RANGES.map((r) => (
              <option key={r.from} value={r.from}>{r.label}</option>
            ))}
          </select>
          <a className="button" href={openInGrafanaUrl(selected.uid, { from }, vars)} target="_blank" rel="noreferrer">
            Open in Grafana ↗
          </a>
        </div>
      </header>

      <nav className="module-tabs">
        {[...modules.entries()].map(([module, dashboards]) => (
          <div key={module} className="module-group">
            <span className="module-name">{module}</span>
            {dashboards.map((d) => (
              <button
                key={d.uid}
                className={`tab ${d.uid === selected.uid ? 'active' : ''}`}
                onClick={() => update({ d: d.uid })}
              >
                {d.title}
              </button>
            ))}
          </div>
        ))}
      </nav>

      <GrafanaDashboardFrame uid={selected.uid} range={{ from }} vars={vars} title={selected.title} />
    </div>
  );
}
