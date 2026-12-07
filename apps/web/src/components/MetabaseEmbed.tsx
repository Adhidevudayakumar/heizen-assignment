import { useEffect, useState } from 'react';
import { api } from '../api';
import { EmbedFrame } from './EmbedFrame';

const REFRESH_TOKEN_MS = 50 * 60 * 1000; // tokens live 60 min; re-sign before they expire

/**
 * A Metabase dashboard via static (signed) embedding.
 * The signed URL comes from OUR API, which holds the secret and decides which
 * filters are locked. `params` fill the filters (locked ones are enforced by the token).
 */
export function MetabaseDashboardFrame({
  dashboardId,
  params,
  title,
  height,
  className,
}: {
  dashboardId: number;
  params: Record<string, string | number | undefined>;
  title: string;
  height?: number;
  className?: string;
}) {
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const paramsKey = JSON.stringify(params);

  useEffect(() => {
    let cancelled = false;
    const load = () =>
      api.metabaseEmbed(dashboardId, JSON.parse(paramsKey)).then(
        (r) => !cancelled && (setUrl(r.url), setError(null)),
        (e: Error) => !cancelled && setError(e.message),
      );
    void load();
    const timer = setInterval(load, REFRESH_TOKEN_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [dashboardId, paramsKey]);

  if (error) return <div className="card error">Metabase is unavailable: {error}</div>;
  if (!url) return <div className="card muted">Signing embed…</div>;
  return <EmbedFrame src={url} title={title} height={height} className={className} />;
}
