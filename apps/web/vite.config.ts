import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// In dev, Vite proxies /api to the Nest server so the browser sees one origin,
// mirroring how nginx routes paths in the Docker setup.
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api': process.env.API_URL ?? 'http://localhost:3000',
      // Grafana, Metabase and the MCP server run in Docker; reach them through the nginx gateway.
      '/grafana': { target: process.env.GATEWAY_URL ?? 'http://localhost:8080', ws: true },
      '/metabase': process.env.GATEWAY_URL ?? 'http://localhost:8080',
      '/mcp': process.env.GATEWAY_URL ?? 'http://localhost:8080',
    },
  },
});
