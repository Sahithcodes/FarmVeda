import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    port: 3000,
  },
  configureServer(server) {
    server.middlewares.use((req, res, next) => {
      // Skip API routes, Vite internal modules, and static assets with extensions
      if (
        req.url?.startsWith('/api') ||
        req.url?.startsWith('/@') ||
        req.url?.includes('.')
      ) {
        return next();
      }
      // SPA fallback: serve index.html for all client-side routes
      req.url = '/index.html';
      next();
    });
  },
});

