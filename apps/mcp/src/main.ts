// ShopLens MCP server — Streamable HTTP transport, stateless.
// Served behind the nginx gateway at http://localhost:8080/mcp
import express from 'express';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { catalog, createServer } from './server.ts';
import { config } from './backends.ts';

const app = express();
app.use(express.json({ limit: '1mb' }));

// Stateless mode: every POST gets a fresh server + transport, so the service
// can be scaled horizontally and restarted freely (no session affinity).
app.post('/mcp', async (req, res) => {
  const server = createServer();
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  res.on('close', () => {
    void transport.close();
    void server.close();
  });
  try {
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  } catch (err) {
    console.error('[mcp] request failed', err);
    if (!res.headersSent) res.status(500).json({ jsonrpc: '2.0', error: { code: -32603, message: 'Internal error' }, id: null });
  }
});

// No server-initiated streams or sessions in stateless mode.
const notAllowed = (_req: express.Request, res: express.Response) =>
  res.status(405).json({ jsonrpc: '2.0', error: { code: -32000, message: 'Method not allowed' }, id: null });
app.get('/mcp', notAllowed);
app.delete('/mcp', notAllowed);

// Plain-JSON description for the host app's "AI / MCP" page (not part of the MCP protocol).
app.get('/mcp/info', (_req, res) => {
  createServer(); // populates the catalogue
  res.json({
    name: 'shoplens',
    endpoint: `${config.publicUrl}/mcp`,
    transport: 'streamable-http',
    writesEnabled: config.allowWrites,
    tools: catalog,
    resources: ['shoplens://analytics/schema'],
    prompts: ['business_review'],
  });
});

app.get('/mcp/health', (_req, res) => res.json({ status: 'ok' }));

const port = Number(process.env.PORT ?? 3100);
app.listen(port, '0.0.0.0', () => console.log(`[mcp] listening on :${port} (writes ${config.allowWrites ? 'enabled' : 'disabled'})`));
