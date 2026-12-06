import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// base './' produces relative asset paths, so the built app also runs from a USB stick or file share.
export default defineConfig({
  base: './',
  plugins: [react()],
  build: {
    chunkSizeWarningLimit: 900,
    rollupOptions: { output: { manualChunks: { three: ['three'] } } },
  },
  server: { port: 5173 },
  preview: { port: 4173 },
});
