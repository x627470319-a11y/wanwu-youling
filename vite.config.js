import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { apiRequestHandler } from './server/http.js';

const appBasePath = process.env.VITE_BASE_PATH || '/wanwu-youling/';

export default defineConfig({
  base: appBasePath,
  plugins: [
    react(),
    {
      name: 'wanwu-youling-api',
      configureServer(server) {
        server.middlewares.use(async (req, res, next) => {
          const configuredBase = appBasePath;
          const normalizedBase = configuredBase.endsWith('/') ? configuredBase : `${configuredBase}/`;
          const baseApiPrefix = `${normalizedBase}api/`.replace(/\/+/g, '/');
          const originalUrl = req.url;

          if (req.url?.startsWith(baseApiPrefix)) {
            req.url = req.url.slice(normalizedBase.length - 1);
          }

          if (!req.url?.startsWith('/api/')) {
            req.url = originalUrl;
            next();
            return;
          }

          const handled = await apiRequestHandler(req, res);
          if (!handled && !res.writableEnded) {
            req.url = originalUrl;
            next();
          }
        });
      },
    },
  ],
  server: {
    host: '0.0.0.0',
    port: Number(process.env.VITE_PORT || 8787),
    allowedHosts: [
      'localhost',
      '127.0.0.1',
      '0.0.0.0',
      '111.229.138.244',
      'a716a69e-02f5-4569-83c7-f969dc7f4ddd.lovableproject.com',
    ],
  },
});
