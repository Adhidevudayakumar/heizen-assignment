import { BadRequestException, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { createHmac } from 'node:crypto';

/**
 * Metabase integration (static / "signed" embedding).
 *
 * The browser never talks to Metabase's admin API and never sees the embedding
 * secret. It asks THIS service for an embed URL; we decide which parameters are
 * locked (and to what value), sign a short-lived JWT, and return
 * /metabase/embed/dashboard/<token>. Metabase verifies the signature with the
 * same secret (MB_EMBEDDING_SECRET_KEY) and enforces the locked values.
 */

export interface MetabaseDashboard {
  id: number;
  name: string;
  description: string | null;
  module: string;
  /** Filters the viewer can change inside the embed. */
  editableParams: string[];
  /** Filters fixed by the server in the signed token; the dashboard needs this context. */
  lockedParams: string[];
}

interface Config {
  url: string;
  publicPath: string;
  email: string;
  password: string;
  secret: string;
}

const MODULE_MARKER = /^module:([\w-]+)/;
const CACHE_MS = 30_000;
const TOKEN_TTL_S = 60 * 60;

@Injectable()
export class MetabaseService {
  private readonly cfg: Config = {
    url: process.env.METABASE_URL ?? 'http://localhost:8080/metabase',
    publicPath: process.env.METABASE_PUBLIC_PATH ?? '/metabase',
    email: process.env.METABASE_ADMIN_EMAIL ?? 'admin@shoplens.local',
    password: process.env.METABASE_ADMIN_PASSWORD ?? 'Shoplens-admin-1',
    secret: process.env.METABASE_EMBED_SECRET ?? '4f1c2b7e9a0d3c6f8e1b5a7d2c4e6f809a1b3c5d7e9f1a2b4c6d8e0f2a4b6c8d',
  };
  private session: string | null = null;
  private cache: { at: number; dashboards: MetabaseDashboard[] } | null = null;

  /** Embeddable dashboards in module collections (collection description starts with "module:<name>"). */
  async listDashboards(): Promise<MetabaseDashboard[]> {
    if (this.cache && Date.now() - this.cache.at < CACHE_MS) return this.cache.dashboards;

    const collections = await this.api<{ id: number | string; description: string | null; archived?: boolean }[]>('/api/collection');
    const dashboards: MetabaseDashboard[] = [];
    for (const c of collections) {
      const module = c.description?.match(MODULE_MARKER)?.[1];
      if (!module || c.archived) continue;
      const items = await this.api<{ data: { id: number }[] }>(`/api/collection/${c.id}/items?models=dashboard`);
      for (const item of items.data) {
        const d = await this.api<{
          id: number; name: string; description: string | null; archived: boolean;
          enable_embedding: boolean; embedding_params: Record<string, string> | null;
        }>(`/api/dashboard/${item.id}`);
        if (d.archived || !d.enable_embedding) continue;
        const params = Object.entries(d.embedding_params ?? {});
        dashboards.push({
          id: d.id,
          name: d.name,
          description: d.description,
          module,
          editableParams: params.filter(([, v]) => v === 'enabled').map(([k]) => k),
          lockedParams: params.filter(([, v]) => v === 'locked').map(([k]) => k),
        });
      }
    }
    dashboards.sort((a, b) => a.module.localeCompare(b.module) || a.name.localeCompare(b.name));
    this.cache = { at: Date.now(), dashboards };
    return dashboards;
  }

  /**
   * Signed embed URL for a dashboard.
   * - locked params go INTO the token (viewer cannot change them)
   * - editable params are pre-filled via the URL query string (viewer can change them)
   *
   * POC note: locked values come from the request here. In production they must
   * come from the authenticated user (e.g. their tenant/region), never the client.
   */
  async embedUrl(dashboardId: number, values: Record<string, string>) {
    const dashboard = (await this.listDashboards()).find((d) => d.id === dashboardId);
    if (!dashboard) throw new NotFoundException(`dashboard ${dashboardId} is not an embeddable module dashboard`);

    const locked: Record<string, string | number> = {};
    for (const p of dashboard.lockedParams) {
      const v = values[p];
      if (v === undefined || v === '') throw new BadRequestException(`"${p}" is required for this dashboard`);
      locked[p] = /^\d+$/.test(v) ? Number(v) : v;
    }
    const editable = new URLSearchParams();
    for (const p of dashboard.editableParams) if (values[p]) editable.set(p, values[p]!);

    const exp = Math.floor(Date.now() / 1000) + TOKEN_TTL_S;
    const token = this.sign({ resource: { dashboard: dashboard.id }, params: locked, exp });
    const query = editable.toString();
    // Hash options are read by Metabase's embed page: no border/title (our page has its own), auto-refresh.
    const url = `${this.cfg.publicPath}/embed/dashboard/${token}${query ? `?${query}` : ''}#bordered=false&titled=false&refresh=60`;
    return { url, expiresAt: new Date(exp * 1000).toISOString(), dashboard };
  }

  /** "Open in Metabase" link for the full, self-serve UI (requires a Metabase login). */
  appUrl(dashboardId: number) {
    return `${this.cfg.publicPath}/dashboard/${dashboardId}`;
  }

  /** HS256 JWT, as Metabase expects for static embedding. */
  private sign(payload: object) {
    const enc = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
    const head = enc({ alg: 'HS256', typ: 'JWT' });
    const body = enc(payload);
    const sig = createHmac('sha256', this.cfg.secret).update(`${head}.${body}`).digest('base64url');
    return `${head}.${body}.${sig}`;
  }

  /** Admin API call with a cached session; re-authenticates once on 401. */
  private async api<T>(path: string, retry = true): Promise<T> {
    let res: Response;
    try {
      if (!this.session) await this.login();
      res = await fetch(this.cfg.url + path, {
        headers: { 'X-Metabase-Session': this.session! },
        signal: AbortSignal.timeout(15_000),
      });
    } catch (err) {
      throw new ServiceUnavailableException(`Metabase unreachable: ${(err as Error).message}`);
    }
    if (res.status === 401 && retry) {
      this.session = null;
      return this.api<T>(path, false);
    }
    if (!res.ok) throw new ServiceUnavailableException(`Metabase ${path} → ${res.status}`);
    return (await res.json()) as T;
  }

  private async login() {
    const res = await fetch(`${this.cfg.url}/api/session`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: this.cfg.email, password: this.cfg.password }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) throw new Error(`login failed (${res.status}) — has metabase-setup run?`);
    this.session = ((await res.json()) as { id: string }).id;
  }
}
