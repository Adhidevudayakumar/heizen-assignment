import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { analyticsDb, app, config, framesToRows, grafana, link, metabase, qs } from './backends.ts';

const REGIONS = ['North', 'South', 'East', 'West'] as const;
const STATUSES = ['pending', 'shipped', 'completed', 'cancelled'] as const;

/** Public catalogue of what this server offers (served at GET /mcp/info for the app's MCP page). */
export const catalog: { name: string; title: string; description: string; group: string; readOnly: boolean }[] = [];

const ok = (data: unknown) => ({ content: [{ type: 'text' as const, text: JSON.stringify(data, null, 2) }] });
const fail = (err: unknown) => ({ isError: true, content: [{ type: 'text' as const, text: `Error: ${(err as Error).message}` }] });
const quote = (v: string) => `'${v.replace(/'/g, "''")}'`;

/**
 * Builds one MCP server instance. The HTTP transport is stateless, so a fresh
 * instance is created per request; tool handlers hold no state.
 */
export function createServer() {
  const server = new McpServer(
    { name: 'shoplens', title: 'ShopLens', version: '1.0.0' },
    {
      instructions:
        'ShopLens is a shop app (customers, products, orders) with Grafana and Metabase analytics. ' +
        'Use the app tools for operational data, describe_analytics_schema + query_analytics for ad-hoc analysis, ' +
        'and the dashboard tools to read or link to existing dashboards. Revenue excludes cancelled orders. ' +
        'Results include in-app links (link / links fields): share them so the user can open the same view.',
    },
  );

  const tool = <S extends z.ZodRawShape>(
    name: string,
    meta: { title: string; description: string; group: string; readOnly: boolean },
    inputSchema: S,
    run: (args: z.infer<z.ZodObject<S>>) => Promise<unknown>,
  ) => {
    if (!catalog.some((t) => t.name === name)) catalog.push({ name, ...meta });
    server.registerTool(
      name,
      {
        title: meta.title,
        description: meta.description,
        inputSchema,
        annotations: { readOnlyHint: meta.readOnly, destructiveHint: false, openWorldHint: false },
      },
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (async (args: any) => {
        try {
          return ok(await run(args));
        } catch (err) {
          return fail(err);
        }
      }) as never,
    );
  };

  // ---------------------------------------------------------------- app
  tool(
    'get_sales_summary',
    { title: 'Sales summary', group: 'App', readOnly: true, description: 'Headline KPIs for the last N days: revenue (excl. cancelled), order count, average order value, active customers, top 5 products.' },
    { days: z.number().int().min(1).max(365).default(30).describe('Look-back window in days') },
    async ({ days }) => ({ ...(await app.get<object>(`/stats/summary${qs({ days })}`)), link: link("/") }),
  );

  tool(
    'list_orders',
    { title: 'List orders', group: 'App', readOnly: true, description: 'Most recent orders (newest first), optionally for one region.' },
    {
      limit: z.number().int().min(1).max(200).default(20),
      region: z.enum(REGIONS).optional(),
    },
    async ({ limit, region }) => ({
      orders: await app.get(`/orders${qs({ limit, region })}`),
      link: link(`/orders${region ? `?region=${region}` : ''}`),
    }),
  );

  tool(
    'list_customers',
    { title: 'List customers', group: 'App', readOnly: true, description: 'Customers with order count and last order date, optionally for one region.' },
    { region: z.enum(REGIONS).optional() },
    async ({ region }) => ({
      customers: await app.get(`/customers${qs({ region })}`),
      link: link(`/customers${region ? `?region=${region}` : ''}`),
    }),
  );

  tool(
    'get_customer',
    { title: 'Get customer', group: 'App', readOnly: true, description: 'One customer with their 20 most recent orders.' },
    { customer_id: z.number().int().positive() },
    async ({ customer_id }) => ({ ...(await app.get<object>(`/customers/${customer_id}`)), link: link(`/customers/${customer_id}`) }),
  );

  tool(
    'list_products',
    { title: 'List products', group: 'App', readOnly: true, description: 'The product catalogue with categories and prices (use product ids for create_order).' },
    {},
    async () => ({ products: await app.get('/products') }),
  );

  tool(
    'create_order',
    {
      title: 'Create order', group: 'App', readOnly: false,
      description:
        'Creates a real order in the app (WRITE). Goes through the app API: validated, transactional, prices taken from the catalogue. ' +
        'The order appears in Grafana and Metabase immediately.',
    },
    {
      customer_id: z.number().int().positive(),
      status: z.enum(STATUSES).default('pending'),
      items: z
        .array(z.object({ product_id: z.number().int().positive(), quantity: z.number().int().min(1).max(100) }))
        .min(1)
        .describe('Order lines; see list_products for ids'),
    },
    async (input) => {
      if (!config.allowWrites) throw new Error('Writes are disabled on this MCP server (MCP_ALLOW_WRITES=false).');
      const order = await app.post<{ id: number; customer_id: number }>('/orders', input);
      return { order, links: { customer: link(`/customers/${order.customer_id}`), orders: link('/orders') } };
    },
  );

  // ---------------------------------------------------------------- analytics (SQL)
  tool(
    'describe_analytics_schema',
    { title: 'Describe analytics schema', group: 'Analytics', readOnly: true, description: 'Lists the analytics.* views (one set per app module) and their columns. Call this before query_analytics.' },
    {},
    async () => ({
      views: await analyticsDb.schema(),
      notes: [
        'analytics.orders / order_lines: counts_as_revenue (or status <> \'cancelled\') defines revenue.',
        'analytics.customers: lifetime_value and order_count exclude cancelled orders.',
        'Timestamps are timestamptz; use now() - interval \'30 days\' for windows.',
      ],
    }),
  );

  tool(
    'query_analytics',
    {
      title: 'Query analytics (read-only SQL)', group: 'Analytics', readOnly: true,
      description:
        `Runs ONE read-only SELECT against the analytics.* views (Postgres). Uses the analytics_ro role (cannot see raw app tables), ` +
        `a read-only transaction, a ${config.statementTimeoutMs / 1000}s timeout and a ${config.maxRows}-row cap.`,
    },
    { sql: z.string().min(1).describe('A single SELECT or WITH … SELECT statement over analytics.* views') },
    async ({ sql }) => analyticsDb.select(sql),
  );

  // ---------------------------------------------------------------- dashboards (Grafana + Metabase)
  tool(
    'list_dashboards',
    {
      title: 'List dashboards', group: 'Dashboards', readOnly: true,
      description: 'All Grafana and Metabase dashboards, grouped by app module, with their filters and in-app links.',
    },
    {},
    async () => {
      const [g, m] = await Promise.all([
        grafana.search(),
        app.get<{ id: number; name: string; module: string; description: string | null; editableParams: string[]; lockedParams: string[] }[]>(
          '/analytics/metabase/dashboards',
        ),
      ]);
      const grafanaDashboards = await Promise.all(
        g
          .filter((d) => d.tags.some((t) => t.startsWith('module:')))
          .map(async (d) => {
            const full = await grafana.dashboard(d.uid);
            return {
              tool: 'grafana',
              uid: d.uid,
              title: d.title,
              module: d.tags.find((t) => t.startsWith('module:'))!.slice(7),
              variables: full.templating.list.map((v) => v.name),
              panels: full.panels.map((p) => ({ id: p.id, title: p.title, type: p.type })),
              link: link(`/analytics/grafana?d=${d.uid}`),
            };
          }),
      );
      const metabaseDashboards = m.map((d) => ({
        tool: 'metabase',
        id: d.id,
        title: d.name,
        module: d.module,
        description: d.description,
        filters: d.editableParams,
        requiredContext: d.lockedParams,
        link: d.lockedParams.includes('customer_id')
          ? `${link('/customers/')}{customer_id}`
          : link(`/analytics/metabase?d=${d.id}`),
      }));
      return { grafana: grafanaDashboards, metabase: metabaseDashboards };
    },
  );

  tool(
    'get_grafana_panel_data',
    {
      title: 'Get Grafana panel data', group: 'Dashboards', readOnly: true,
      description:
        "Runs a Grafana dashboard panel's own query (same SQL the chart uses) and returns the rows. " +
        'Use list_dashboards for dashboard uids and panel ids.',
    },
    {
      dashboard_uid: z.string().describe('e.g. orders-overview'),
      panel_id: z.number().int(),
      from: z.string().default('now-30d').describe('Grafana relative time, e.g. now-7d, now-90d'),
      region: z.enum(REGIONS).optional().describe('Dashboard variable; omit for all'),
      category: z.string().optional().describe('Dashboard variable (orders-overview only); omit for all'),
    },
    async ({ dashboard_uid, panel_id, from, region, category }) => {
      const dash = await grafana.dashboard(dashboard_uid);
      const panel = dash.panels.find((p) => p.id === panel_id);
      if (!panel?.targets?.length) throw new Error(`panel ${panel_id} not found on ${dashboard_uid}`);
      // Resolve dashboard variables the way Grafana would: a quoted list, "All" = every value.
      const allOf = async (column: string, view: string) =>
        (await analyticsDb.select(`SELECT DISTINCT ${column} AS v FROM analytics.${view}`)).rows.map((r) => String(r.v));
      const regionList = region ? [region] : await allOf('region', 'orders');
      const categoryList = category ? [category] : await allOf('category', 'order_lines');
      const queries = panel.targets.map((t) => ({
        ...t,
        rawSql: t.rawSql.replaceAll('$region', regionList.map(quote).join(',')).replaceAll('$category', categoryList.map(quote).join(',')),
        intervalMs: 3_600_000,
        maxDataPoints: 500,
      }));
      const res = await grafana.query({ from, to: 'now', queries });
      const result = Object.values(res.results)[0];
      if (result?.error) throw new Error(result.error);
      const vars = new URLSearchParams({ d: dashboard_uid, from, ...(region ? { region } : {}) });
      return { dashboard: dash.title, panel: panel.title, from, region: region ?? 'All', category: category ?? 'All', rows: framesToRows(result?.frames), link: link(`/analytics/grafana?${vars}`) };
    },
  );

  tool(
    'get_metabase_dashboard_data',
    {
      title: 'Get Metabase dashboard data', group: 'Dashboards', readOnly: true,
      description:
        'Returns every card of a Metabase dashboard with its current results, read through the app\'s signed-embed path ' +
        '(the same security as the in-app embeds). Pass filters such as region, days, category; dashboards with requiredContext ' +
        '(e.g. Customer 360) need customer_id.',
    },
    {
      dashboard_id: z.number().int().describe('From list_dashboards'),
      region: z.enum(REGIONS).optional(),
      days: z.number().int().min(1).max(365).optional(),
      category: z.string().optional(),
      customer_id: z.number().int().positive().optional(),
    },
    async ({ dashboard_id, ...params }) => {
      const data = await metabase.dashboardData(dashboard_id, params);
      const page = params.customer_id ? `/customers/${params.customer_id}` : `/analytics/metabase?d=${dashboard_id}${params.region ? `&region=${params.region}` : ''}`;
      return { ...data, link: link(page) };
    },
  );

  // ---------------------------------------------------------------- resource + prompt
  server.registerResource(
    'analytics-schema',
    'shoplens://analytics/schema',
    { title: 'Analytics schema', description: 'The analytics.* views and their columns', mimeType: 'application/json' },
    async (uri) => ({ contents: [{ uri: uri.href, mimeType: 'application/json', text: JSON.stringify(await analyticsDb.schema(), null, 2) }] }),
  );

  server.registerPrompt(
    'business_review',
    {
      title: 'Business review',
      description: 'A short business review of the shop over a period, using live data and dashboards.',
      argsSchema: { days: z.string().default('30').describe('Period in days'), region: z.string().optional().describe('Optional region') },
    },
    ({ days, region }) => ({
      messages: [
        {
          role: 'user',
          content: {
            type: 'text',
            text:
              `Write a concise business review of ShopLens for the last ${days} days${region ? ` in the ${region} region` : ''}. ` +
              'Use get_sales_summary for headline numbers, get_grafana_panel_data (orders-overview, Daily revenue / Revenue by category) for trends, ' +
              'and query_analytics for anything else you need. Cover revenue trend, best categories and products, cancellations, and one recommendation. ' +
              'Include the in-app links so the reader can open the dashboards.',
          },
        },
      ],
    }),
  );

  return server;
}
