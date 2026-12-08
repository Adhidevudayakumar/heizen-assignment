// End-to-end check of the ShopLens MCP server using the official MCP client.
//   pnpm --filter mcp smoke            (or: node scripts/smoke.mjs [url])
// Defaults to 127.0.0.1, not localhost: on some Windows/WSL setups ::1:8080 is
// held by wslrelay and resets connections.
// Connects like an AI client would, lists tools/resources/prompts, and calls every tool.
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

const url = new URL(process.argv[2] ?? 'http://127.0.0.1:8080/mcp');
const client = new Client({ name: 'shoplens-smoke', version: '1.0.0' });
await client.connect(new StreamableHTTPClientTransport(url));

const short = (s, n = 160) => (s.length > n ? `${s.slice(0, n)}…` : s).replace(/\s+/g, ' ');
let failures = 0;
async function call(name, args = {}) {
  const r = await client.callTool({ name, arguments: args });
  const text = r.content.map((c) => c.text ?? '').join('');
  if (r.isError) failures++;
  console.log(`${r.isError ? 'ERR' : 'ok '} ${name} ${JSON.stringify(args)}\n    ${short(text)}`);
  return r.isError ? null : JSON.parse(text);
}

const { tools } = await client.listTools();
console.log(`server: ${client.getServerVersion()?.name} · ${tools.length} tools: ${tools.map((t) => t.name + (t.annotations?.readOnlyHint ? '' : '(write)')).join(', ')}`);
console.log(`resources: ${(await client.listResources()).resources.map((r) => r.uri).join(', ')}`);
console.log(`prompts: ${(await client.listPrompts()).prompts.map((p) => p.name).join(', ')}\n`);

const before = await call('get_sales_summary', { days: 1 });
await call('list_orders', { limit: 3, region: 'West' });
await call('list_customers', { region: 'North' });
await call('get_customer', { customer_id: 7 });
const { products } = await call('list_products');
await call('describe_analytics_schema');
await call('query_analytics', { sql: "SELECT category, ROUND(SUM(revenue)) AS revenue FROM analytics.order_lines WHERE status <> 'cancelled' GROUP BY 1 ORDER BY 2 DESC" });
const dashboards = await call('list_dashboards');
await call('get_grafana_panel_data', { dashboard_uid: 'orders-overview', panel_id: 7, from: 'now-30d', region: 'West' });
const explorer = dashboards.metabase.find((d) => d.requiredContext.length === 0 && d.module === 'orders');
const c360 = dashboards.metabase.find((d) => d.requiredContext.includes('customer_id'));
await call('get_metabase_dashboard_data', { dashboard_id: explorer.id, region: 'East', days: 30 });
await call('get_metabase_dashboard_data', { dashboard_id: c360.id, customer_id: 7 });
const created = await call('create_order', { customer_id: 7, status: 'completed', items: [{ product_id: products[0].id, quantity: 1 }] });
const after = await call('get_sales_summary', { days: 1 });
console.log(`\nwrite flowed through: orders today ${before.orders} -> ${after.orders} (order #${created?.order.id})`);

console.log('\n-- guardrails (these SHOULD fail):');
await call('query_analytics', { sql: 'SELECT * FROM public.orders' });
await call('query_analytics', { sql: 'DELETE FROM analytics.orders' });
await call('query_analytics', { sql: 'SELECT 1; DROP TABLE orders' });
await call('query_analytics', { sql: 'SELECT pg_sleep(15)' });
await call('create_order', { customer_id: 9999, items: [{ product_id: 1, quantity: 1 }] });
await call('get_metabase_dashboard_data', { dashboard_id: c360.id });

const prompt = await client.getPrompt({ name: 'business_review', arguments: { days: '7', region: 'West' } });
console.log(`\nprompt business_review → ${short(prompt.messages[0].content.text, 120)}`);
const resource = await client.readResource({ uri: 'shoplens://analytics/schema' });
console.log(`resource analytics/schema → ${Object.keys(JSON.parse(resource.contents[0].text)).join(', ')}`);

await client.close();
console.log(`\n${failures} tool calls returned errors (6 expected from the guardrail checks)`);
