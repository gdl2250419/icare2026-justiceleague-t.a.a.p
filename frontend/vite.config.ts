import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// base './' produces relative asset paths, so the built app also runs from a USB stick or file share.
export default defineConfig({
  base: './',
  plugins: [react()],
  build: {
    chunkSizeWarningLimit: 6000, // the Cesium chunk is large; it loads only for the landing map
    rollupOptions: { output: { manualChunks: { three: ['three'], cesium: ['cesium'] } } },
  },
  server: { port: 5173 },
  preview: { port: 4173 },
});
