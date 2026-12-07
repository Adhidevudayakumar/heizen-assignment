import { dashboardUrl, panelUrl, type GrafanaVars, type TimeRange } from '../grafana';
import { EmbedFrame } from './EmbedFrame';

/** A whole Grafana dashboard rendered inside the host app (kiosk mode). */
export function GrafanaDashboardFrame({
  uid,
  range,
  vars,
  title,
}: {
  uid: string;
  range?: TimeRange;
  vars?: GrafanaVars;
  title: string;
}) {
  return <EmbedFrame className="fill" src={dashboardUrl(uid, range, vars)} title={title} />;
}

/**
 * A single Grafana panel, used as a chart inside our own pages.
 * `vars` passes the page's context (e.g. the selected region) into the panel.
 * Changing `reloadKey` forces a reload (e.g. right after the user creates an order).
 */
export function GrafanaPanelFrame({
  uid,
  panelId,
  range,
  vars,
  title,
  height = 260,
  reloadKey,
}: {
  uid: string;
  panelId: number;
  range?: TimeRange;
  vars?: GrafanaVars;
  title: string;
  height?: number;
  reloadKey?: number;
}) {
  const src = panelUrl(uid, panelId, range, vars) + (reloadKey ? `&_r=${reloadKey}` : '');
  return <EmbedFrame src={src} title={title} height={height} />;
}
