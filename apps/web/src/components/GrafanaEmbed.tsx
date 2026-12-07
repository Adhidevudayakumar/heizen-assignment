import { dashboardUrl, panelUrl, type TimeRange } from '../grafana';

/** A whole Grafana dashboard rendered inside the host app (kiosk mode). */
export function GrafanaDashboardFrame({ uid, range, title }: { uid: string; range?: TimeRange; title: string }) {
  return <iframe className="grafana-frame" src={dashboardUrl(uid, range)} title={title} />;
}

/** A single Grafana panel, for use as a chart inside our own pages. */
export function GrafanaPanelFrame({
  uid,
  panelId,
  range,
  title,
  height = 260,
}: {
  uid: string;
  panelId: number;
  range?: TimeRange;
  title: string;
  height?: number;
}) {
  return (
    <iframe
      className="grafana-panel"
      src={panelUrl(uid, panelId, range)}
      title={title}
      style={{ height }}
      loading="lazy"
    />
  );
}
