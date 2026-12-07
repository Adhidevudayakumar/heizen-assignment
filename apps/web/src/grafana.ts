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

const params = (extra: Record<string, string | number>, range?: TimeRange) =>
  new URLSearchParams({
    orgId: '1',
    theme: 'light',
    ...(range ? { from: range.from, to: range.to ?? 'now' } : {}),
    ...Object.fromEntries(Object.entries(extra).map(([k, v]) => [k, String(v)])),
  }).toString();

/** Full dashboard, kiosk mode = Grafana's own chrome (nav, header) hidden. */
export const dashboardUrl = (uid: string, range?: TimeRange) =>
  `${GRAFANA_BASE}/d/${uid}?${params({}, range)}&kiosk`;

/** Single panel, for embedding a chart inside one of our own pages. */
export const panelUrl = (uid: string, panelId: number, range?: TimeRange) =>
  `${GRAFANA_BASE}/d-solo/${uid}?${params({ panelId }, range)}`;

/** Grafana itself, for users who want to explore/edit. */
export const openInGrafanaUrl = (uid: string, range?: TimeRange) =>
  `${GRAFANA_BASE}/d/${uid}?${params({}, range)}`;
