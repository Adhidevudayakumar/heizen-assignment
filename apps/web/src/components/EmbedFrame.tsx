import { useState } from 'react';

/**
 * iframe with a loading overlay, used for every embedded analytics view
 * (Grafana dashboards/panels, Metabase dashboards).
 */
export function EmbedFrame({
  src,
  title,
  height,
  className = '',
}: {
  src: string;
  title: string;
  height?: number;
  className?: string;
}) {
  const [loaded, setLoaded] = useState(false);
  return (
    <div className={`embed ${className}`} style={height ? { height } : undefined}>
      {!loaded && <div className="embed-loading">Loading {title}…</div>}
      <iframe key={src} src={src} title={title} onLoad={() => setLoaded(true)} />
    </div>
  );
}
