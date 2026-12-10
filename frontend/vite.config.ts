import { defineConfig, loadEnv, type ProxyOptions } from 'vite';
import react from '@vitejs/plugin-react';

// base './' produces relative asset paths, so the built app also runs from a USB stick or file share.
// /api is proxied to the backend's read-only API (python -m api.server), so the browser sees one
// origin in development. VITE_API_PROXY overrides the target; VITE_API_BASE (see .env.example) points
// a built app at a backend on another host instead.
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '.', '');
  const target = env.VITE_API_PROXY || `http://127.0.0.1:${env.ICARE_API_PORT || 8000}`;
  // When the backend is not running, answer 503 with a reason the client understands (api_unreachable)
  // instead of Vite's bare 500. Vite still logs the proxy error in the terminal.
  type Res = { headersSent?: boolean; writeHead?: (code: number, headers: Record<string, string>) => unknown; end: (body: string) => unknown };
  const api: ProxyOptions = {
    target,
    changeOrigin: true,
    configure: (proxy) => {
      proxy.on('error', (_err, _req, res) => {
        const out = res as unknown as Res;
        if (out.headersSent || typeof out.writeHead !== 'function') return;
        out.writeHead(503, { 'Content-Type': 'application/json' });
        out.end(JSON.stringify({ error: 'api_unreachable', hint: 'Start the backend API: python -m api.server (or npm run dev from the repo root).' }));
      });
    },
  };
  return {
    base: './',
    plugins: [react()],
    build: {
      chunkSizeWarningLimit: 6000, // the Cesium chunk is large; it loads only for the landing map
      rollupOptions: { output: { manualChunks: { cesium: ['cesium'] } } },
    },
    server: { port: 5173, proxy: { '/api': api } },
    // allowedHosts: true lets a public tunnel (cloudflared, for live demos) reach the preview server.
    preview: { port: 4173, proxy: { '/api': api }, allowedHosts: true },
  };
});
