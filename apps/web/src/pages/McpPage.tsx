import { useEffect, useState } from 'react';
import { mcpInfo, type McpInfo } from '../api';

const EXAMPLES = [
  'How did sales do in the West region this week, and which category drove it?',
  'Pull the Revenue by category panel from Grafana for the last 30 days.',
  'Show me Customer 360 for customer 7 and summarise their buying pattern.',
  'Which customers signed up in the last 60 days but have not ordered yet?',
  'Create a completed order for customer 7: one 27" monitor.',
];

/**
 * The MCP server is a separate service (apps/mcp) behind the same gateway.
 * This page only describes it and shows how to connect an AI client; the
 * catalogue comes live from GET /mcp/info so it never drifts from the code.
 */
export function McpPage() {
  const [info, setInfo] = useState<McpInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  useEffect(() => {
    mcpInfo().then(setInfo, (e: Error) => setError(e.message));
  }, []);

  const endpoint = info?.endpoint ?? `${window.location.origin}/mcp`;
  const snippets = [
    { label: 'Claude Code', code: `claude mcp add --transport http shoplens ${endpoint}` },
    {
      label: 'Claude Desktop / Cursor / other clients (JSON config)',
      code: JSON.stringify({ mcpServers: { shoplens: { type: 'http', url: endpoint } } }, null, 2),
    },
    { label: 'MCP Inspector (try tools in a browser)', code: `npx @modelcontextprotocol/inspector  # transport: Streamable HTTP, URL: ${endpoint}` },
  ];
  const copy = (code: string) =>
    navigator.clipboard?.writeText(code).then(() => {
      setCopied(code);
      setTimeout(() => setCopied(null), 1500);
    });

  const groups = info ? [...new Set(info.tools.map((t) => t.group))] : [];

  return (
    <div>
      <header className="page-header">
        <h1>AI assistant (MCP)</h1>
        <p className="muted">
          ShopLens exposes the app and its analytics to AI assistants over the Model Context Protocol. An assistant can
          read sales, customers and orders, query the analytics views, pull data from Grafana panels and Metabase
          dashboards, and create orders, using the same API, read-only role and dashboards as this app.
        </p>
      </header>

      {error && <div className="error card mcp-status">MCP server is unreachable ({error}). The rest of ShopLens keeps working.</div>}

      <section className="card mcp-connect">
        <div className="card-head">
          <h2>Connect an AI client</h2>
          {info && (
            <span className="muted small">
              <span className="dot ok inline" /> {info.transport} · {info.tools.length} tools · writes {info.writesEnabled ? 'enabled' : 'disabled'}
            </span>
          )}
        </div>
        {snippets.map((s) => (
          <div key={s.label} className="snippet">
            <div className="snippet-head">
              <span className="small muted">{s.label}</span>
              <button className="link-button small" onClick={() => copy(s.code)}>{copied === s.code ? 'Copied' : 'Copy'}</button>
            </div>
            <pre>{s.code}</pre>
          </div>
        ))}
      </section>

      <section className="card">
        <h2>Try asking</h2>
        <ul className="examples">
          {EXAMPLES.map((e) => <li key={e}>“{e}”</li>)}
        </ul>
      </section>

      {info && (
        <section className="card">
          <h2>What the assistant can do</h2>
          {groups.map((g) => (
            <div key={g} className="tool-group">
              <h3 className="module-name">{g}</h3>
              <table>
                <tbody>
                  {info.tools.filter((t) => t.group === g).map((t) => (
                    <tr key={t.name}>
                      <td className="tool-name"><code>{t.name}</code></td>
                      <td>
                        {t.description}
                        {!t.readOnly && <span className="badge write">writes data</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
          <p className="small muted">
            Also: resource <code>{info.resources.join(', ')}</code> · prompt <code>{info.prompts.join(', ')}</code>
          </p>
        </section>
      )}
    </div>
  );
}
