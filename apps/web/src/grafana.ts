// Grafana integration helpers.
//
// Grafana is served by nginx under /grafana on the SAME origin as this app, so:
//   * iframes are same-origin (no X-Frame / third-party-cookie issues), and
//   * we can call Grafana's HTTP API directly from the browser.

export const GRAFANA_BASE = '/grafana';

/** Dashboards are tagged `module:<name>` in their JSON — that's how modules are discovered. */
const MODULE_TAG = 'module:';

export interface GrafanaDashboard {
  uid: string;
  title: string;
  url: string; // e.g. /grafana/d/orders-overview/orders-overview
  module: string;
}

interface SearchHit {
  uid: string;
  title: string;
  url: string;
  tags: string[];
}

/** Lists provisioned dashboards, grouped by app module. Adding a module = adding a JSON file. */
export async function listModuleDashboards(): Promise<Map<string, GrafanaDashboard[]>> {
  const res = await fetch(`${GRAFANA_BASE}/api/search?type=dash-db`);
  if (!res.ok) throw new Error(`Grafana search failed: ${res.status}`);
  const hits = (await res.json()) as SearchHit[];

  const byModule = new Map<string, GrafanaDashboard[]>();
  for (const hit of hits) {
    const tag = hit.tags.find((t) => t.startsWith(MODULE_TAG));
    if (!tag) continue; // not an app-module dashboard
    const module = tag.slice(MODULE_TAG.length);
    const list = byModule.get(module) ?? [];
    list.push({ uid: hit.uid, title: hit.title, url: hit.url, module });
    byModule.set(module, list);
  }
  return new Map([...byModule.entries()].sort(([a], [b]) => a.localeCompare(b)));
}

export interface TimeRange {
  from: string; // Grafana relative time, e.g. now-30d
  to?: string;
}

/**
 * App context passed into dashboards as Grafana template variables
 * (e.g. { region: 'West' } → var-region=West). Empty values mean "All".
 */
export type GrafanaVars = Record<string, string | undefined>;

function params(range?: TimeRange, vars: GrafanaVars = {}, extra: Record<string, string | number> = {}) {
  const p = new URLSearchParams({ orgId: '1', theme: 'light', refresh: '30s' });
  if (range) {
    p.set('from', range.from);
    p.set('to', range.to ?? 'now');
  }
  for (const [k, v] of Object.entries(vars)) if (v) p.set(`var-${k}`, v);
  for (const [k, v] of Object.entries(extra)) p.set(k, String(v));
  return p.toString();
}

/** Full dashboard, kiosk mode = Grafana's own chrome (nav, header) hidden. */
export const dashboardUrl = (uid: string, range?: TimeRange, vars?: GrafanaVars) =>
  `${GRAFANA_BASE}/d/${uid}?${params(range, vars)}&kiosk`;

/** Single panel, for embedding a chart inside one of our own pages. */
export const panelUrl = (uid: string, panelId: number, range?: TimeRange, vars?: GrafanaVars) =>
  `${GRAFANA_BASE}/d-solo/${uid}?${params(range, vars, { panelId })}`;

/** Grafana itself, for users who want to explore/edit. */
export const openInGrafanaUrl = (uid: string, range?: TimeRange, vars?: GrafanaVars) =>
  `${GRAFANA_BASE}/d/${uid}?${params(range, vars)}`;
