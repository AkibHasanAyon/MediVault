import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Backend the dev/preview server forwards /api and /ws to. The browser tests (e2e/) point it at their
// own throwaway backend so they never touch the one you develop against on port 8000.
const API_HOST = process.env.MEDIVAULT_API_HOST || 'localhost:8000';

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react()],
  build: {
    rollupOptions: {
      output: {
        // Pages load on demand (routes/AppRoutes.tsx); fold tiny shared pieces (icons, API helpers)
        // into their neighbours instead of dozens of sub-1 kB requests.
        experimentalMinChunkSize: 8_000,
        // Icons are shared by nearly every page: one small file instead of one per icon.
        manualChunks: (id) => (id.includes('node_modules/lucide-react') ? 'icons' : undefined),
      },
    },
  },
  server: {
    port: 3000,
    proxy: {
      '/api': {
        target: `http://${API_HOST}`,
        changeOrigin: true,
      },
      '/ws': {
        target: `ws://${API_HOST}`,
        ws: true,
      },
    },
  },
});

