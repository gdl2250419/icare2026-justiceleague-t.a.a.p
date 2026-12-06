import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

// base './' produces relative asset paths, so the built app also runs from a USB stick or file share.
// /api is proxied to the backend's read-only API (python -m api.server), so the browser sees one
// origin in development. VITE_API_PROXY overrides the target; VITE_API_BASE (see .env.example) points
// a built app at a backend on another host instead.
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '.', '');
  const target = env.VITE_API_PROXY || `http://127.0.0.1:${env.ICARE_API_PORT || 8000}`;
  return {
    base: './',
    plugins: [react()],
    build: {
      chunkSizeWarningLimit: 6000, // the Cesium chunk is large; it loads only for the landing map
      rollupOptions: { output: { manualChunks: { cesium: ['cesium'] } } },
    },
    server: { port: 5173, proxy: { '/api': { target, changeOrigin: true } } },
    preview: { port: 4173, proxy: { '/api': { target, changeOrigin: true } } },
  };
});
