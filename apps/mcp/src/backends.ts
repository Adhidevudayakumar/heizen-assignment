// Clients for everything the MCP server talks to. The MCP server is a thin
// adapter: it never bypasses the app — writes go through the NestJS API (same
// validation as the UI) and analytics reads use the same read-only role/views
// as Grafana and Metabase.
import pg from 'pg';

export const config = {
  apiUrl: process.env.API_URL ?? 'http://localhost:8080/api',
  grafanaUrl: process.env.GRAFANA_URL ?? 'http://localhost:8080/grafana',
  metabaseUrl: process.env.METABASE_URL ?? 'http://localhost:8080/metabase',
  /** Where humans open the app — used to hand back clickable in-app links. */
  publicUrl: process.env.PUBLIC_URL ?? 'http://localhost:8080',
  analyticsDbUrl: process.env.ANALYTICS_DATABASE_URL ?? 'postgres://analytics_ro:analytics_ro@localhost:5432/shop',
  allowWrites: (process.env.MCP_ALLOW_WRITES ?? 'true') === 'true',
  maxRows: 500,
  statementTimeoutMs: 10_000,
};

export const link = (path: string) => `${config.publicUrl}${path}`;

async function http<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(30_000) });
  const text = await res.text();
  if (!res.ok) {
    let message = text.slice(0, 300);
    try {
      message = (JSON.parse(text) as { message?: string }).message ?? message;
    } catch {}
    throw new Error(`${res.status} from ${new URL(url).pathname}: ${message}`);
  }
  return JSON.parse(text) as T;
}

// ---- NestJS application API -------------------------------------------------
export const app = {
  get: <T>(path: string) => http<T>(`${config.apiUrl}${path}`),
  post: <T>(path: string, body: unknown) =>
    http<T>(`${config.apiUrl}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
};

export const qs = (params: Record<string, string | number | undefined>) => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== '') p.set(k, String(v));
  const s = p.toString();
  return s ? `?${s}` : '';
};

// ---- Grafana (anonymous viewer, same as the embedded dashboards) ----------------
export interface GrafanaPanel {
  id: number;
  title: string;
  type: string;
  targets?: { refId: string; datasource: unknown; rawSql: string; format?: string }[];
}
export interface GrafanaDashboardJson {
  uid: string;
  title: string;
  tags: string[];
  panels: GrafanaPanel[];
  templating: { list: { name: string }[] };
}

export const grafana = {
  search: () => http<{ uid: string; title: string; tags: string[] }[]>(`${config.grafanaUrl}/api/search?type=dash-db`),
  dashboard: (uid: string) =>
    http<{ dashboard: GrafanaDashboardJson }>(`${config.grafanaUrl}/api/dashboards/uid/${encodeURIComponent(uid)}`).then((r) => r.dashboard),
  query: (body: unknown) =>
    http<{ results: Record<string, { error?: string; frames?: GrafanaFrame[] }> }>(`${config.grafanaUrl}/api/ds/query`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
};

export interface GrafanaFrame {
  schema: { fields: { name: string; type: string }[] };
  data: { values: unknown[][] };
}

/** Grafana returns column-oriented frames; turn them into row objects (times → ISO strings). */
export function framesToRows(frames: GrafanaFrame[] = []) {
  return frames.flatMap((frame) => {
    const fields = frame.schema.fields;
    const length = frame.data.values[0]?.length ?? 0;
    return Array.from({ length }, (_, i) =>
      Object.fromEntries(
        fields.map((f, c) => {
          const v = frame.data.values[c]?.[i];
          return [f.name, f.type === 'time' && typeof v === 'number' ? new Date(v).toISOString() : v];
        }),
      ),
    );
  });
}

// ---- Metabase, through the app's signed-embed path ------------------------------
// The MCP server holds no Metabase credentials: it asks the app API for a signed
// embed (exactly like the browser does) and reads the public embed endpoints.
interface EmbedDashcard {
  id: number;
  card_id: number;
  card: { name: string; display: string };
}

export const metabase = {
  async dashboardData(dashboardId: number, params: Record<string, string | number | undefined>, maxRows = 20) {
    const { url } = await app.get<{ url: string }>(`/analytics/metabase/dashboards/${dashboardId}/embed${qs(params)}`);
    const token = url.match(/\/embed\/dashboard\/([^?#]+)/)?.[1];
    if (!token) throw new Error('unexpected embed URL from API');
    const query = url.includes('?') ? `?${url.split('?')[1]!.split('#')[0]}` : '';
    const dash = await http<{ name: string; dashcards: EmbedDashcard[] }>(`${config.metabaseUrl}/api/embed/dashboard/${token}`);
    const cards = await Promise.all(
      dash.dashcards.map(async (dc) => {
        const r = await http<{ data?: { cols: { display_name: string }[]; rows: unknown[][] }; error?: string }>(
          `${config.metabaseUrl}/api/embed/dashboard/${token}/dashcard/${dc.id}/card/${dc.card_id}${query}`,
        );
        if (r.error || !r.data) return { card: dc.card.name, error: r.error ?? 'no data' };
        const cols = r.data.cols.map((c) => c.display_name);
        return {
          card: dc.card.name,
          display: dc.card.display,
          rowCount: r.data.rows.length,
          rows: r.data.rows.slice(0, maxRows).map((row) => Object.fromEntries(cols.map((c, i) => [c, row[i]]))),
        };
      }),
    );
    return { dashboard: dash.name, cards };
  },
};

// ---- Postgres: analytics schema, read-only role -----------------------------------
pg.types.setTypeParser(pg.types.builtins.NUMERIC, (v) => Number(v));
pg.types.setTypeParser(pg.types.builtins.INT8, (v) => Number(v));
const pool = new pg.Pool({ connectionString: config.analyticsDbUrl, max: 5 });

export const analyticsDb = {
  async schema() {
    const { rows } = await pool.query<{ table_name: string; column_name: string; data_type: string }>(
      `SELECT table_name, column_name, data_type
         FROM information_schema.columns
        WHERE table_schema = 'analytics'
        ORDER BY table_name, ordinal_position`,
    );
    const views: Record<string, { column: string; type: string }[]> = {};
    for (const r of rows) (views[`analytics.${r.table_name}`] ??= []).push({ column: r.column_name, type: r.data_type });
    return views;
  },

  /**
   * Runs one read-only SELECT. Guardrails, layered:
   *  1. the analytics_ro role can only SELECT from analytics.* (enforced by Postgres)
   *  2. READ ONLY transaction + statement_timeout
   *  3. extended query protocol → a single statement only
   *  4. wrapped in a LIMIT so results stay small
   */
  async select(sql: string) {
    const trimmed = sql.trim().replace(/;+\s*$/, '');
    if (!/^(select|with)\b/i.test(trimmed)) throw new Error('Only a single SELECT (or WITH … SELECT) query is allowed.');
    const client = await pool.connect();
    try {
      await client.query('BEGIN READ ONLY');
      await client.query(`SET LOCAL statement_timeout = ${config.statementTimeoutMs}`);
      const result = await client.query({ text: `SELECT * FROM (${trimmed}) AS q LIMIT ${config.maxRows + 1}`, values: [] });
      await client.query('COMMIT');
      const truncated = result.rows.length > config.maxRows;
      return { rowCount: Math.min(result.rows.length, config.maxRows), truncated, rows: result.rows.slice(0, config.maxRows) };
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  },
};
